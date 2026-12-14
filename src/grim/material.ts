// Grim module – one reusable GLSL material for every character (and the ground).
// Flat normals from screen derivatives, vertex colours, object-space pixel noise, rust/grime,
// scratches on metal, wrapped key light + cold fill, rim light, pulsing emissive, PS1 vertex snap,
// 15-bit colour quantisation with ordered dither. Works with SkinnedMesh via three's skinning chunks.
import * as THREE from 'three';

const vert = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec3 aMat;
varying vec3 vWorld;
varying vec3 vObj;
varying vec3 vCol;
varying vec3 vMat;
uniform float uSnap;
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vObj = position;
  vCol = color;
  vMat = aMat;
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWorld = wp.xyz;
  vec4 clip = projectionMatrix * viewMatrix * wp;
  if (uSnap > 0.0) { // PS1-style vertex jitter: snap to a coarse screen grid
    vec2 g = vec2(uSnap, uSnap * 0.75);
    clip.xy = floor(clip.xy / clip.w * g + 0.5) / g * clip.w;
  }
  gl_Position = clip;
}`;

const frag = /* glsl */ `
varying vec3 vWorld;
varying vec3 vObj;
varying vec3 vCol;
varying vec3 vMat;
uniform vec3 uKeyDir; uniform vec3 uKeyCol;
uniform vec3 uFillDir; uniform vec3 uFillCol;
uniform vec3 uRimCol; uniform vec3 uAmb;
uniform vec3 uTorchPos; uniform vec3 uTorchCol;
uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar;
uniform float uTime; uniform float uPixel; uniform float uRust; uniform float uGlow;
uniform float uSilhouette; uniform vec3 uNoiseOffset;

float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float bayer4(vec2 p) {
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y * 4;
  int m[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
  return float(m[i]) / 16.0 - 0.5;
}
void main() {
  if (uSilhouette > 0.5) { gl_FragColor = vec4(0.02, 0.02, 0.025, 1.0); return; }
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 o = vObj + uNoiseOffset;
  float wear = vMat.x, emit = vMat.y, metal = vMat.z;

  // procedural pixel noise: object-space cells, so it sticks to the (skinned) surface
  float px = h13(floor(o * uPixel));
  float big = vnoise(o * 7.0) * 0.65 + vnoise(o * 23.0) * 0.35;
  vec3 base = vCol * (0.8 + 0.34 * px);

  // weathering: rust blooms where wear is high, grime collects low on the body
  float rust = smoothstep(0.55, 0.85, big * 0.75 + wear * 0.55 + px * 0.12) * uRust * step(0.01, wear);
  vec3 rustCol = mix(vec3(0.33, 0.13, 0.05), vec3(0.52, 0.24, 0.08), px);
  base = mix(base, rustCol * (0.6 + 0.6 * vnoise(o * 41.0)), rust * mix(0.5, 1.0, metal));
  float grime = smoothstep(0.9, 0.0, vObj.y) * 0.35 * wear;
  base *= 1.0 - grime;

  // scratches: thin streaks in a warped stripe field, only on metal
  float st = abs(fract(dot(o, vec3(17.0, 5.0, 11.0)) + vnoise(o * 4.0) * 3.0) - 0.5);
  float scratch = smoothstep(0.035, 0.0, st) * step(0.6, vnoise(o * 9.0)) * metal * (1.0 - rust);
  base += scratch * 0.22;

  // lighting: wrapped key (moon), cold fill, warm torch, hemispheric ambient
  float kd = max(dot(n, uKeyDir) * 0.8 + 0.2, 0.0);
  kd = floor(kd * 5.0 + 0.5) / 5.0 * 0.6 + kd * 0.4; // soft banding
  float fd = max(dot(n, uFillDir), 0.0);
  vec3 tl = uTorchPos - vWorld; float td = length(tl);
  float tdiff = max(dot(n, tl / td), 0.0) / (1.0 + td * td * 0.6);
  vec3 amb = mix(uAmb * 0.55, uAmb, n.y * 0.5 + 0.5);
  vec3 light = amb + uKeyCol * kd + uFillCol * fd + uTorchCol * tdiff;
  vec3 H = normalize(uKeyDir + V);
  float spec = pow(max(dot(n, H), 0.0), 24.0) * metal * (1.0 - rust) * 0.9;
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0) * (0.6 + 0.4 * max(dot(n, -uKeyDir), 0.0));
  vec3 col = base * light + uKeyCol * spec + uRimCol * rim * 0.55;

  // emissive: embers flicker in cells
  float flick = 0.75 + 0.25 * sin(uTime * 7.0 + px * 6.28) * sin(uTime * 2.3 + big * 9.0);
  col = mix(col, vCol * (1.6 + 1.2 * uGlow) * flick, clamp(emit, 0.0, 1.0));

  // fog, 15-bit colour + ordered dither
  float fog = smoothstep(uFogNear, uFogFar, length(cameraPosition - vWorld));
  col = floor(col * 31.0 + 0.5 + bayer4(gl_FragCoord.xy)) / 31.0;
  col = mix(col, uFogCol, fog);
  gl_FragColor = vec4(col, 1.0);
}`;

export function makeGrimMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    vertexColors: true,
    side: THREE.DoubleSide, // derivative normals always face the camera → shells need no inner wall
    uniforms: {
      uKeyDir: { value: new THREE.Vector3(-0.5, 0.75, 0.45).normalize() },
      uKeyCol: { value: new THREE.Color(0x8fa3c4) },
      uFillDir: { value: new THREE.Vector3(0.7, 0.2, -0.6).normalize() },
      uFillCol: { value: new THREE.Color(0x1d3340) },
      uRimCol: { value: new THREE.Color(0x6f8fb0) },
      uAmb: { value: new THREE.Color(0x1a2026) },
      uTorchPos: { value: new THREE.Vector3(1.2, 1.4, 1.2) },
      uTorchCol: { value: new THREE.Color(0xd07a2a) },
      uFogCol: { value: new THREE.Color(0x0b0e12) },
      uFogNear: { value: 6 },
      uFogFar: { value: 18 },
      uTime: { value: 0 },
      uPixel: { value: 42 },
      uRust: { value: 1 },
      uGlow: { value: 0 },
      uSnap: { value: 0 },
      uSilhouette: { value: 0 },
      uNoiseOffset: { value: new THREE.Vector3() },
    },
  });
}
