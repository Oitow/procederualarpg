// Creature Breeder – father + mother on stage, offspring in front. Roll a child (Mendel + dominance dice),
// or drag the fuse slider to watch the two body plans melt into each other.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makeGrimMaterial } from './material';
import { MeshBuilder, rng, v3 } from './builder';
import { buildCreature, type Creature } from './creature';
import { SPECIES, SPECIES_COLOR, CONT, DISC, pureBred, breed, express, blendPheno, shares, ancestry, genotype, traitOn, type Genome } from './genome';

THREE.ColorManagement.enabled = false;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * 0.6);
renderer.setSize(innerWidth, innerHeight);
renderer.domElement.style.imageRendering = 'pixelated';
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0e12);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.52; controls.minDistance = 1; controls.maxDistance = 12;
const mat = makeGrimMaterial(), groundMat = makeGrimMaterial();
mat.uniforms.uRust.value = 0;
for (const m of [mat, groundMat]) { m.uniforms.uKeyCol.value.setRGB(0.72, 0.76, 0.86); m.uniforms.uAmb.value.setRGB(0.15, 0.16, 0.19); } groundMat.uniforms.uPixel.value = 9;
mat.uniforms.uTorchPos.value.set(1.5, 1.6, 2.2); groundMat.uniforms.uTorchPos.value.set(1.5, 1.6, 2.2);
{
  const gb = new MeshBuilder(rng(5), 1), N = 40, s = 0.75;
  for (let i = -N / 2; i < N / 2; i++) for (let j = -N / 2; j < N / 2; j++) {
    gb.set({ color: (i * 7 + j * 3) % 4 ? 0x22261f : 0x1c2023, jitter: 0.1 });
    const p = (a: number, c: number) => gb.vtx(v3(a * s, 0, c * s), 0, 0.8 + 0.2 * Math.abs(Math.sin(a * 2.3 + c * 1.1)));
    gb.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j));
  }
  scene.add(new THREE.Mesh(gb.build(), groundMat));
}
const tex = (stops: [number, string][]) => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};
const shadowTex = tex([[0, 'rgba(0,0,0,.7)'], [1, 'rgba(0,0,0,0)']]);
const glowTex = tex([[0, 'rgba(255,255,255,.9)'], [0.3, 'rgba(255,255,255,.3)'], [1, 'rgba(255,255,255,0)']]);

// ---- state ----
const stable: Genome[] = SPECIES.map((_, i) => pureBred(i));
let father = stable[0], mother = stable[1];
let child: Genome = breed(father, mother, 1000 + Math.floor(Math.random() * 1e6));
let fuse = -1; // −1 = show genetic child, 0..1 = morph preview
let anim = 'idle';

interface Slot { pos: V; ry: number; scale: number; c?: Creature; shadow: THREE.Mesh; glows: THREE.Sprite[] }
type V = THREE.Vector3;
const mkShadow = () => { const s = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); s.rotation.x = -Math.PI / 2; scene.add(s); return s; };
const slots: Record<'f' | 'm' | 'c', Slot> = {
  f: { pos: v3(-1.15, 0, -1.7), ry: 1.25, scale: 1, shadow: mkShadow(), glows: [] },
  m: { pos: v3(1.15, 0, -1.7), ry: -1.25, scale: 1, shadow: mkShadow(), glows: [] },
  c: { pos: v3(0, 0, 0.3), ry: 1.05, scale: 1, shadow: mkShadow(), glows: [] },
};

function place(slot: Slot, ph: ReturnType<typeof express>, seed: number, name: string) {
  if (slot.c) { scene.remove(slot.c.mesh); slot.c.mesh.geometry.dispose(); }
  const c = buildCreature(ph, mat, seed, name);
  c.mesh.position.copy(slot.pos);
  c.mesh.rotation.y = slot.ry;
  scene.add(c.mesh);
  slot.glows = c.lights.map((l) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: l.color, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.copy(l.off); s.scale.setScalar(l.size); c.rig.bones[c.rig.i(l.bone)].add(s); return s;
  });
  const p = c.pose(anim, 0);
  c.rig.follow(p.pose, p.hip, 0.016, true);
  slot.shadow.position.set(slot.pos.x, 0.01, slot.pos.z);
  slot.shadow.scale.set(c.footprint * 0.7, c.footprint * 1.1, 1);
  slot.shadow.rotation.z = slot.ry;
  slot.c = c;
}

function refresh(which: ('f' | 'm' | 'c')[] = ['f', 'm', 'c']) {
  if (which.includes('f')) place(slots.f, express(father), father.seed, father.name);
  if (which.includes('m')) place(slots.m, express(mother), mother.seed, mother.name);
  if (which.includes('c')) {
    if (fuse >= 0) place(slots.c, blendPheno(express(father), express(mother), fuse), 77, 'Verschmelzung');
    else place(slots.c, express(child), child.seed, child.name);
  }
  renderUI();
}

// ---- UI ----
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function fillSelects() {
  for (const [id, cur] of [['selF', father], ['selM', mother]] as const) {
    const sel = $<HTMLSelectElement>(id);
    sel.innerHTML = stable.map((g) => `<option value="${g.id}"${g.id === cur.id ? ' selected' : ''}>${esc(g.gen ? `${g.name} · Gen ${g.gen}` : g.name)}</option>`).join('');
  }
}
function bar(sh: Record<string, number>) {
  return Object.entries(sh).sort((a, b) => b[1] - a[1]).map(([s, w]) => `<i style="width:${(w * 100).toFixed(1)}%;background:${SPECIES_COLOR[s]}" title="${s} ${(w * 100).toFixed(0)}%"></i>`).join('');
}
function renderUI() {
  fillSelects();
  const g = child;
  const showing = fuse >= 0 ? `Verschmelzung ${Math.round(fuse * 100)} %` : g.name;
  $('childName').textContent = showing;
  $('lineage').textContent = fuse >= 0 ? `${father.name} → ${mother.name}` : `${father.name} × ${mother.name} · Generation ${g.gen}` + (g.mutations.length ? ` · Mutation: ${[...new Set(g.mutations)].join(', ')}` : '');
  $('nameF').textContent = father.name; $('nameM').textContent = mother.name;
  $('anc').innerHTML = bar(ancestry(g));
  const groups: Record<string, string[]> = {};
  const ph = express(g);
  const sw = (k: string, r: string, gg: string, bb: string) => `<div class="row"><span>${k}</span><b class="bar">${bar(shares(g, r))}</b><em><i class="sw" style="background:rgb(${[r, gg, bb].map((c) => Math.round(Math.min(1, ph[c] * 1.25) * 255)).join(',')})"></i></em></div>`;
  groups['Farbe'] = [sw('Fell vorne', 'fr', 'fg', 'fb'), sw('Fell hinten', 'rr', 'rg', 'rb')];
  for (const k in CONT) {
    const d = CONT[k], val = ph[k];
    if (d.hidden) continue;
    (groups[d.group] ??= []).push(`<div class="row"><span>${d.label}</span><b class="bar">${bar(shares(g, k))}</b><em>${val.toFixed(2)}</em></div>`);
  }
  const traits = Object.keys(DISC).map((k) => {
    const on = traitOn(g, k), gt = genotype(g, k), carrier = !on && g.disc[k].some((a) => a.on);
    return `<div class="row trait${on ? ' on' : ''}"><span>${DISC[k].label}</span><b>${on ? 'ja' : carrier ? 'Träger' : 'nein'}</b><em>${gt} · ${DISC[k].mode === 'dominant' ? 'dominant' : 'rezessiv'}</em></div>`;
  }).join('');
  $('genes').innerHTML = `<h3>Merkmale (Mendel)</h3>${traits}` + Object.entries(groups).map(([n, rows]) => `<h3>${n}</h3>${rows.join('')}`).join('') +
    `<p class="legend">${Object.entries(SPECIES_COLOR).map(([s, c]) => `<span><i style="background:${c}"></i>${s}</span>`).join('')}</p>`;
  document.querySelectorAll<HTMLButtonElement>('[data-anim]').forEach((b) => b.classList.toggle('on', b.dataset.anim === anim));
  $<HTMLInputElement>('fuse').value = String(fuse < 0 ? 50 : Math.round(fuse * 100));
  $('fuseVal').textContent = fuse < 0 ? 'aus' : `${Math.round(fuse * 100)} %`;
}

$('roll').addEventListener('click', () => { fuse = -1; child = breed(father, mother, Math.floor(Math.random() * 1e9)); refresh(['c']); });
$<HTMLSelectElement>('selF').addEventListener('change', (e) => { father = stable.find((g) => g.id === +(e.target as HTMLSelectElement).value)!; child = breed(father, mother, Math.floor(Math.random() * 1e9)); refresh(); });
$<HTMLSelectElement>('selM').addEventListener('change', (e) => { mother = stable.find((g) => g.id === +(e.target as HTMLSelectElement).value)!; child = breed(father, mother, Math.floor(Math.random() * 1e9)); refresh(); });
let fusePending = false;
$<HTMLInputElement>('fuse').addEventListener('input', (e) => {
  fuse = +(e.target as HTMLInputElement).value / 100;
  if (!fusePending) { fusePending = true; requestAnimationFrame(() => { fusePending = false; refresh(['c']); }); }
});
const adopt = (as: 'f' | 'm') => {
  if (fuse >= 0) return;
  if (!stable.includes(child)) { stable.push(child); if (stable.length > 16) stable.splice(4, 1); }
  if (as === 'f') father = child; else mother = child;
  child = breed(father, mother, Math.floor(Math.random() * 1e9));
  refresh();
};
$('asF').addEventListener('click', () => adopt('f'));
$('asM').addEventListener('click', () => adopt('m'));
document.querySelectorAll<HTMLButtonElement>('[data-anim]').forEach((b) => b.addEventListener('click', () => { anim = b.dataset.anim!; renderUI(); }));
$('genesBtn').addEventListener('click', () => document.body.classList.toggle('show-genes'));

// ---- loop ----
camera.position.set(0.9, 1.7, 3.6);
controls.target.set(0, 0.35, -0.5);
const clock = new THREE.Clock();
let t = 0, groundOff = 0;
const tmp = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  t += dt;
  for (const s of Object.values(slots)) {
    const c = s.c!; const p = c.pose(anim, t + s.pos.x);
    c.rig.follow(p.pose, p.hip, dt);
    s.glows.forEach((g, i) => g.scale.setScalar((g.userData.base ??= g.scale.x) * (0.9 + 0.1 * Math.sin(t * 9 + i))));
    if (s === slots.c) { const k = 0.4 + 0.6 * (p.glow ?? 0); mat.uniforms.uGlow.value = k; }
  }
  if (anim === 'move') { groundOff += dt * (slots.c.c!.speed || 1); groundMat.uniforms.uNoiseOffset.value.set(0, 0, groundOff); }
  mat.uniforms.uTime.value = t;
  const tk = 0.85 + 0.1 * Math.sin(t * 11) * Math.sin(t * 3.7);
  for (const m of [mat, groundMat]) m.uniforms.uTorchCol.value.setRGB(0.82 * tk, 0.48 * tk, 0.17 * tk);
  slots.c.c!.mesh.getWorldPosition(tmp);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
if (innerWidth < innerHeight) { camera.fov = 52; camera.position.set(0.9, 2.2, 4.8); camera.updateProjectionMatrix(); }
refresh();
frame();
(window as unknown as { breed: unknown }).breed = { get child() { return child; }, slots, setAnim: (a: string) => { anim = a; }, setFuse: (f: number) => { fuse = f; refresh(['c']); }, pick: (f: number, m: number) => { fuse = -1; father = stable[f]; mother = stable[m]; child = breed(father, mother, 4242); refresh(); }, roll: () => $('roll').click(), look: (k: 'f' | 'm' | 'c', d: number) => { const p = slots[k].pos; controls.target.set(p.x, 0.4, p.z); camera.position.set(p.x + d * 0.3, d * 0.45, p.z + d); } };
