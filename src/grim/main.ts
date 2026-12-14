// Grim Model Viewer – orbit camera, animation picker, silhouette test, LOD + retro settings.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import GUI from 'lil-gui';
import { makeGrimMaterial } from './material';
import { MeshBuilder, rng, v3 } from './builder';
import { buildGravewarden } from './gravewarden';
import { buildBoss } from './boss';
import type { Character } from './rig';

// raw (non-colour-managed) colours: the GLSL shader works in display space, fog == background exactly
THREE.ColorManagement.enabled = false;
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.domElement.style.imageRendering = 'pixelated';
app.appendChild(renderer.domElement);

const BG = new THREE.Color(0x0b0e12), SIL_BG = new THREE.Color(0x9a9890);
const scene = new THREE.Scene();
scene.background = BG.clone();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.05, 60);
camera.position.set(2.6, 2.0, 4.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 1.2;
controls.maxDistance = 14;
controls.maxPolarAngle = Math.PI * 0.53;

const charMat = makeGrimMaterial(); // shared by every character
const groundMat = makeGrimMaterial();
groundMat.uniforms.uPixel.value = 9;

// ground: rough flagstone disc (same shader, not skinned)
{
  const gb = new MeshBuilder(rng(99), 1);
  const N = 44, S = 0.75;
  const h = (i: number, j: number) => (Math.sin(i * 12.9898 + j * 78.233) * 43758.5453 % 1) * 0.02;
  for (let i = -N / 2; i < N / 2; i++) for (let j = -N / 2; j < N / 2; j++) {
    const shade = 0.75 + 0.25 * Math.abs(Math.sin(i * 3.1 + j * 1.7));
    gb.set({ color: (i + j) % 3 ? 0x23271f : 0x1d2124, jitter: 0.1 });
    const p = (a: number, b: number) => gb.vtx(v3(a * S, h(a, b), b * S), 0, shade);
    gb.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j));
  }
  scene.add(new THREE.Mesh(gb.build(), groundMat));
}
// blob shadow
const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012;
scene.add(shadow);
// additive glow halos for emissive parts (no post-processing, see CLAUDE.md)
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

const BUILDERS: Record<string, (seed: number, detail: number) => Character> = {
  'The Gravewarden (Held)': (s, d) => buildGravewarden(charMat, s, d),
  'Vorgath (Boss)': (s, d) => buildBoss(charMat, s, d),
};
const WALK_SPEED: Record<string, number> = { 'The Gravewarden': 1.0, 'Vorgath, the Antlered Abbot': 0.75 };
const LOD: Record<string, number> = { 'Hoch (LOD0)': 1, 'Mittel (LOD1)': 0.7, 'Niedrig (LOD2)': 0.45 };
const RES: Record<string, number> = { 'Voll': 1, 'Retro': 0.5, 'PS1-Grob': 0.33 };

const state = {
  character: 'The Gravewarden (Held)', animation: 'idle', speed: 1, silhouette: false, ps1Snap: false,
  rust: 0.7, pixelNoise: 42, lod: 'Hoch (LOD0)', resolution: 'Retro', seed: 7, autoRotate: false,
};

let ch: Character;
let glows: THREE.Sprite[] = [];
let animTime = 0, walkOffset = 0, prevAnim = '';
let glowSmooth = 0;

function load() {
  if (ch) { scene.remove(ch.mesh); ch.mesh.geometry.dispose(); }
  ch = BUILDERS[state.character](state.seed, LOD[state.lod]);
  scene.add(ch.mesh);
  glows = ch.lights.map((l) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: l.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.position.copy(l.off); s.scale.setScalar(l.size);
    s.userData.size = l.size;
    ch.rig.bones[ch.rig.i(l.bone)].add(s);
    return s;
  });
  if (!ch.anims.includes(state.animation)) state.animation = 'idle';
  animCtl.options(ch.anims).setValue(state.animation);
  const p = ch.pose(state.animation, 0);
  ch.rig.follow(p.pose, p.hip, 0.016, true);
  ch.mesh.updateMatrixWorld(true);
  ch.chains.forEach((c) => c.reset());
  controls.target.set(0, ch.height * 0.5, 0);
  camera.position.set(ch.height * 1.3, ch.height * 0.9, ch.height * 2.1);
  shadow.scale.setScalar(ch.height * 0.55);
  applyVisuals();
}

function applyVisuals() {
  for (const m of [charMat, groundMat]) {
    m.uniforms.uSilhouette.value = state.silhouette ? 1 : 0;
    m.uniforms.uSnap.value = state.ps1Snap ? 160 : 0;
    m.uniforms.uRust.value = state.rust;
  }
  charMat.uniforms.uPixel.value = state.pixelNoise;
  scene.background = state.silhouette ? SIL_BG : BG;
  glows.forEach((g) => (g.visible = !state.silhouette));
  shadow.visible = !state.silhouette;
  scene.children.forEach((o) => { if ((o as THREE.Mesh).material === groundMat) o.visible = !state.silhouette; });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * RES[state.resolution]);
  renderer.setSize(innerWidth, innerHeight);
}

const gui = new GUI({ title: 'Grim Forge' });
gui.add(state, 'character', Object.keys(BUILDERS)).name('Figur').onChange(() => { state.seed = state.character.startsWith('Vorgath') ? 13 : 7; seedCtl.updateDisplay(); load(); });
const animCtl = gui.add(state, 'animation', ['idle']).name('Animation');
gui.add(state, 'speed', 0, 2, 0.05).name('Tempo');
gui.add(state, 'silhouette').name('Silhouetten-Test').onChange(applyVisuals);
const look = gui.addFolder('Look');
look.add(state, 'resolution', Object.keys(RES)).name('Auflösung').onChange(applyVisuals);
look.add(state, 'ps1Snap').name('PS1 Vertex-Snap').onChange(applyVisuals);
look.add(state, 'rust', 0, 1.5, 0.05).name('Rost / Verwitterung').onChange(applyVisuals);
look.add(state, 'pixelNoise', 8, 120, 1).name('Pixel-Noise Dichte').onChange(applyVisuals);
const geo = gui.addFolder('Geometrie');
geo.add(state, 'lod', Object.keys(LOD)).name('LOD').onChange(load);
const seedCtl = geo.add(state, 'seed', 1, 999, 1).name('Variation (Seed)').onFinishChange(load);
gui.add(state, 'autoRotate').name('Auto-Rotation').onChange((v: boolean) => (controls.autoRotate = v));
if (innerWidth < 700) gui.close();

const stats = document.getElementById('stats')!;
const title = document.getElementById('name')!;
const clock = new THREE.Clock();
const tmp = new THREE.Vector3();
let fps = 60, statT = 0;

function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  if (state.animation !== prevAnim) { animTime = 0; prevAnim = state.animation; }
  animTime += dt * state.speed;
  const sdt = dt * state.speed;
  const res = ch.pose(state.animation, animTime);
  ch.rig.follow(res.pose, res.hip, sdt);
  ch.mesh.updateMatrixWorld(true);
  const wind = res.wind ?? 0;
  const ws = WALK_SPEED[ch.name] ?? 1;
  const windV = v3(Math.sin(animTime * 1.3) * 0.6, 0, -wind * 9 * ws + Math.sin(animTime * 0.7) * 0.4);
  for (const c of ch.chains) c.update(sdt, windV);
  if (wind) { walkOffset += sdt * ws; groundMat.uniforms.uNoiseOffset.value.set(0, 0, walkOffset); }

  glowSmooth += (res.glow - glowSmooth) * Math.min(1, dt * 8);
  charMat.uniforms.uGlow.value = glowSmooth;
  const t = clock.elapsedTime;
  charMat.uniforms.uTime.value = t;
  glows.forEach((g, i) => g.scale.setScalar(g.userData.size * (1 + 0.6 * glowSmooth) * (0.92 + 0.08 * Math.sin(t * (7 + i) + i))));
  // the warm torch term follows the character's main light source
  glows[0]?.getWorldPosition(tmp);
  for (const m of [charMat, groundMat]) m.uniforms.uTorchPos.value.copy(tmp);
  const torchK = 0.8 + 0.12 * Math.sin(t * 11) * Math.sin(t * 3.7) + glowSmooth * 0.8;
  const tc = new THREE.Color(ch.lights[0].color).multiplyScalar(torchK);
  for (const m of [charMat, groundMat]) m.uniforms.uTorchCol.value.copy(tc);

  controls.update();
  const shake = (res.shake ?? 0) * 0.02;
  const cs = camera.position.clone();
  if (shake) camera.position.add(v3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0));
  renderer.render(scene, camera);
  camera.position.copy(cs);

  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  if ((statT += dt) > 0.4) {
    statT = 0;
    const info = renderer.info.render;
    stats.textContent = `${(ch.mesh.geometry.attributes.position.count / 3).toLocaleString('de')} Dreiecke · ${info.calls} Draw Calls\n${ch.rig.bones.length} Knochen · ${ch.chains.length} Sekundär-Ketten · ${fps.toFixed(0)} fps`;
    title.textContent = ch.name;
  }
  requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
load();
frame();
(window as unknown as { grim: unknown }).grim = { state, load, applyVisuals, gui, get ch() { return ch; } };
