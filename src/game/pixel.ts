// "3D pixel art" pipeline: render the scene into a low-resolution target (colour + depth),
// render view-space normals into a second one, then upscale with nearest sampling and add
// depth outlines, normal-crease highlights, ordered dither + colour quantisation.
// The orthographic camera is snapped to the texel grid; the sub-texel remainder is applied
// as a screen offset, so scrolling stays smooth without the pixel shimmer.
// Zoom changes the world units per art pixel (viewSize), never the art pixel size.
// Objects on layer 2 ("cutout") fade with a dither pattern where they hide the hero; they get
// their own normal pass with the same discard so the outline/crease pass stays consistent.

import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform vec2 lowRes;
uniform float block;
uniform vec2 offset;
uniform vec2 screenRes;
uniform float levels;
uniform float dither;

float bayer(vec2 p) {
  vec2 c = mod(p, 4.0);
  int i = int(c.x) + int(c.y) * 4;
  float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  for (int k = 0; k < 16; k++) if (k == i) return m[k] / 16.0;
  return 0.0;
}
float depthAt(vec2 cell) { return texture2D(tDepth, (cell + 0.5) / lowRes).r; }
vec3 normalAt(vec2 cell) { return texture2D(tNormal, (cell + 0.5) / lowRes).rgb * 2.0 - 1.0; }
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 lowPx = gl_FragCoord.xy / block + 1.0 + offset;
  vec2 cell = floor(lowPx);
  vec3 col = texture2D(tColor, (cell + 0.5) / lowRes).rgb;

  float d = depthAt(cell);
  vec3 n = normalAt(cell);
  vec2 nb[4] = vec2[4](vec2(1., 0.), vec2(-1., 0.), vec2(0., 1.), vec2(0., -1.));
  float depthEdge = 0.0;
  float crease = 0.0;
  for (int i = 0; i < 4; i++) {
    float dn = depthAt(cell + nb[i]);
    depthEdge += clamp(dn - d, 0.0, 1.0);
    if (dn - d > -0.0015) crease += clamp(1.0 - dot(n, normalAt(cell + nb[i])), 0.0, 1.0);
  }
  float outline = step(0.0025, depthEdge) * step(d, 0.999);
  float hl = step(0.35, crease) * (1.0 - outline) * clamp(dot(n, normalize(vec3(-0.4, 0.8, 0.45))), 0.0, 1.0);

  col = toSRGB(clamp(col * 1.35, 0.0, 1.0));
  float g = dot(col, vec3(0.299, 0.587, 0.114));
  col = clamp(mix(vec3(g), col, 1.25), 0.0, 1.0);
  col *= mix(1.0, 0.32, outline);
  col = mix(col, col * 1.45 + 0.03, hl);

  // Grade: cold shadows, warm lights
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col + vec3(-0.01, 0.0, 0.03), col * vec3(1.06, 1.0, 0.92), smoothstep(0.15, 0.6, lum));

  // Ordered dither + quantisation
  col += (bayer(cell) - 0.5) * dither / levels;
  col = floor(col * levels + 0.5) / levels;

  // Vignette
  vec2 q = gl_FragCoord.xy / screenRes - 0.5;
  col *= 1.0 - 0.55 * dot(q, q);

  gl_FragColor = vec4(col, 1.0);
}
`;

export class PixelPipeline {
  enabled = true;
  /** Size of one art pixel in CSS px. */
  pixelSize = 3;
  /** World units covered by the shorter screen side. */
  viewSize = 10;
  texelWorld = 0.1;

  private color: THREE.WebGLRenderTarget;
  private normal: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private normalMat = new THREE.MeshNormalMaterial({ flatShading: true });
  private cutoutNormalMat = cutout(new THREE.MeshNormalMaterial({ flatShading: true }));
  private lowW = 1;
  private lowH = 1;
  private block = 1;
  private devW = 1;
  private devH = 1;
  private dpr = 1;
  private cssH = 1;
  private pv = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, private camera: THREE.OrthographicCamera) {
    const opts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType };
    this.color = new THREE.WebGLRenderTarget(1, 1, opts);
    this.color.depthTexture = new THREE.DepthTexture(1, 1);
    this.color.depthTexture.type = THREE.FloatType;
    this.normal = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tColor: { value: this.color.texture },
        tDepth: { value: this.color.depthTexture },
        tNormal: { value: this.normal.texture },
        lowRes: { value: new THREE.Vector2() },
        block: { value: 1 },
        offset: { value: new THREE.Vector2() },
        screenRes: { value: new THREE.Vector2() },
        levels: { value: 16 },
        dither: { value: 0.55 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quadScene.add(this.quad);
  }

  setSize(cssW: number, cssH: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.dpr = dpr;
    this.cssH = cssH;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cssW, cssH, false);
    this.devW = Math.round(cssW * dpr);
    this.devH = Math.round(cssH * dpr);
    this.block = Math.max(1, Math.round(this.pixelSize * dpr));
    this.lowW = Math.ceil(this.devW / this.block) + 2;
    this.lowH = Math.ceil(this.devH / this.block) + 2;
    this.color.setSize(this.lowW, this.lowH);
    this.normal.setSize(this.lowW, this.lowH);
    const u = this.mat.uniforms;
    u.lowRes.value.set(this.lowW, this.lowH);
    u.block.value = this.block;
    u.screenRes.value.set(this.devW, this.devH);
    this.updateFrustum();
  }

  private updateFrustum(): void {
    const cam = this.camera;
    if (this.enabled) {
      const shortLow = Math.min(this.devW, this.devH) / this.block;
      this.texelWorld = this.viewSize / shortLow;
      cam.left = (-this.lowW / 2) * this.texelWorld;
      cam.right = (this.lowW / 2) * this.texelWorld;
      cam.top = (this.lowH / 2) * this.texelWorld;
      cam.bottom = (-this.lowH / 2) * this.texelWorld;
    } else {
      const k = this.viewSize / Math.min(this.devW, this.devH);
      this.texelWorld = k;
      cam.left = (-this.devW / 2) * k;
      cam.right = (this.devW / 2) * k;
      cam.top = (this.devH / 2) * k;
      cam.bottom = (-this.devH / 2) * k;
    }
    cam.updateProjectionMatrix();
  }

  /** World point → CSS pixel position on the canvas (matches the low-res offset of the shader). */
  project(x: number, y: number, z: number): { x: number; y: number } {
    const v = this.pv.set(x, y, z).project(this.camera);
    if (!this.enabled) return { x: (v.x * 0.5 + 0.5) * (this.devW / this.dpr), y: (-v.y * 0.5 + 0.5) * this.cssH };
    const o = this.mat.uniforms.offset.value as THREE.Vector2;
    const lx = (v.x * 0.5 + 0.5) * this.lowW - 1 - o.x;
    const ly = (v.y * 0.5 + 0.5) * this.lowH - 1 - o.y;
    return { x: (lx * this.block) / this.dpr, y: this.cssH - (ly * this.block) / this.dpr };
  }

  /** Change the zoom (world units across the shorter screen side). Cheap: no target resize. */
  setViewSize(v: number): void {
    if (Math.abs(v - this.viewSize) < 1e-6) return;
    this.viewSize = v;
    this.updateFrustum();
  }

  /**
   * Places the camera looking at `target` along `dir` (unit vector from target to camera),
   * snapped to the texel grid. Returns nothing; stores the sub-texel remainder for the shader.
   */
  follow(target: THREE.Vector3, dir: THREE.Vector3, distance: number): void {
    const cam = this.camera;
    cam.position.copy(target).addScaledVector(dir, distance);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    if (!this.enabled) return;
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const tr = target.dot(right) / this.texelWorld;
    const tu = target.dot(up) / this.texelWorld;
    const rr = tr - Math.round(tr);
    const ru = tu - Math.round(tu);
    cam.position.addScaledVector(right, -rr * this.texelWorld).addScaledVector(up, -ru * this.texelWorld);
    cam.updateMatrixWorld();
    this.mat.uniforms.offset.value.set(rr, ru);
  }

  render(scene: THREE.Scene): void {
    const { renderer, camera } = this;
    renderer.shadowMap.needsUpdate = true;
    if (!this.enabled) {
      camera.layers.enableAll();
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    camera.layers.enableAll();
    renderer.setRenderTarget(this.color);
    renderer.render(scene, camera);

    // Normals: opaque geometry only (layer 0), no shadow re-render
    const bg = scene.background;
    const fog = scene.fog;
    scene.background = null;
    scene.fog = null;
    scene.overrideMaterial = this.normalMat;
    renderer.setClearColor(0x8080ff, 1);
    renderer.setRenderTarget(this.normal);
    renderer.clear();
    camera.layers.set(0);
    renderer.render(scene, camera);
    // Cutout objects (layer 2 only) with the dithered discard
    camera.layers.set(2);
    scene.overrideMaterial = this.cutoutNormalMat;
    const ac = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = ac;
    scene.overrideMaterial = null;
    scene.background = bg;
    scene.fog = fog;
    camera.layers.enableAll();

    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCam);
  }
}

/** Shared uniforms of the occluder cutout (updated by the game every frame). */
export const CUTOUT = {
  uHero: { value: new THREE.Vector3() },
  uCamDir: { value: new THREE.Vector3(0, 1, 0) },
  uCutR: { value: 1.9 },
};

/** Inject the dithered "see-through near the hero" discard into a material. */
export function cutout<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, CUTOUT);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying vec3 vCutWorld;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vCutWorld;
uniform vec3 uHero; uniform vec3 uCamDir; uniform float uCutR;
float cutBayer(vec2 p) {
  vec2 c = mod(floor(p), 4.0);
  int i = int(c.x) + int(c.y) * 4;
  float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  for (int k = 0; k < 16; k++) if (k == i) return (m[k] + 0.5) / 16.0;
  return 0.0;
}
void main() {
  {
    vec3 dd = vCutWorld - uHero;
    float along = dot(dd, uCamDir);
    float pr = length(dd - along * uCamDir);
    if (along > 0.3 && vCutWorld.y > uHero.y - 0.6) {
      float k = 1.0 - smoothstep(uCutR * 0.55, uCutR, pr);
      if (k * 0.85 > cutBayer(gl_FragCoord.xy)) discard;
    }
  }`,
      );
  };
  mat.customProgramCacheKey = () => 'cutout';
  return mat;
}
