// Creature Breeder – father + mother on stage, offspring in front. Roll a child (linked genes,
// crossover, heritable dominance, mutations) or drag the fuse slider to morph one body plan into the
// other. Any result can be saved to the stable (localStorage) and bred further.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makeGrimMaterial } from './material';
import { MeshBuilder, rng, v3 } from './builder';
import { buildCreature, type Creature } from './creature';
import { SPECIES, SPECIES_COLOR, CONT, DISC, pureBred, breed, blendGenome, express, shares, ancestry, genotype, traitOn, makeName, serialize, deserialize, type Genome, type Pheno } from './genome';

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
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 80);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.52; controls.minDistance = 0.8; controls.maxDistance = 16;
const mat = makeGrimMaterial(), groundMat = makeGrimMaterial();
mat.uniforms.uRust.value = 0; groundMat.uniforms.uPixel.value = 9;
for (const m of [mat, groundMat]) { m.uniforms.uKeyCol.value.setRGB(0.72, 0.76, 0.86); m.uniforms.uAmb.value.setRGB(0.15, 0.16, 0.19); m.uniforms.uTorchPos.value.set(1.5, 1.8, 2.4); m.uniforms.uFogFar.value = 24; }
{
  const gb = new MeshBuilder(rng(5), 1), N = 48, s = 0.75;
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
  stops.forEach(([o, cl]) => gr.addColorStop(o, cl)); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};
const shadowTex = tex([[0, 'rgba(0,0,0,.7)'], [1, 'rgba(0,0,0,0)']]);
const glowTex = tex([[0, 'rgba(255,255,255,.9)'], [0.3, 'rgba(255,255,255,.3)'], [1, 'rgba(255,255,255,0)']]);

// ---- stable: species + saved creatures (localStorage) ----
const KEY = 'grim.breeder.stable.v1';
const species: Genome[] = SPECIES.map((s) => pureBred(s));
let saved: Genome[] = [];
try { const j = localStorage.getItem(KEY); if (j) saved = deserialize(j); } catch { saved = []; }
const persist = () => { try { localStorage.setItem(KEY, serialize(saved)); } catch { /* storage unavailable */ } };
const all = () => [...species, ...saved];
const byId = (id: number) => all().find((g) => g.id === id)!;
const rnd = () => Math.floor(Math.random() * 1e9);

let father = species[SPECIES.indexOf('Tiger')], mother = species[SPECIES.indexOf('Storch')];
let mutation = 0.04;
let child: Genome = breed(father, mother, rnd(), mutation);
let fuse = -1; // −1 = genetic child, 0..1 = morph preview
let anim = 'idle';
const current = () => (fuse >= 0 ? blendGenome(father, mother, fuse, 77) : child);

interface Slot { pos: THREE.Vector3; ry: number; c?: Creature; shadow: THREE.Mesh; glows: THREE.Sprite[] }
const mkShadow = () => { const s = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); s.rotation.x = -Math.PI / 2; scene.add(s); return s; };
const slots: Record<'f' | 'm' | 'c', Slot> = {
  f: { pos: v3(-1.3, 0, -1.9), ry: 1.25, shadow: mkShadow(), glows: [] },
  m: { pos: v3(1.3, 0, -1.9), ry: -1.25, shadow: mkShadow(), glows: [] },
  c: { pos: v3(0, 0, 0.3), ry: 1.05, shadow: mkShadow(), glows: [] },
};
function place(slot: Slot, ph: Pheno, seed: number, name: string) {
  if (slot.c) { scene.remove(slot.c.mesh); slot.c.mesh.geometry.dispose(); }
  const c = buildCreature(ph, mat, seed, name);
  c.mesh.position.copy(slot.pos); c.mesh.rotation.y = slot.ry;
  scene.add(c.mesh);
  slot.glows = c.lights.map((l) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: l.color, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.copy(l.off); s.scale.setScalar(l.size); s.userData.base = l.size; c.rig.bones[c.rig.i(l.bone)].add(s); return s;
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
  if (which.includes('c')) { const g = current(); place(slots.c, express(g), g.seed, g.name); }
  renderUI();
}

// ---- UI ----
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const label = (g: Genome) => (g.gen ? `${g.name} · Gen ${g.gen}` : g.name);
function fillSelects() {
  for (const [id, cur] of [['selF', father], ['selM', mother]] as const) {
    const opt = (g: Genome) => `<option value="${g.id}"${g.id === cur.id ? ' selected' : ''}>${esc(label(g))}</option>`;
    $<HTMLSelectElement>(id).innerHTML = `<optgroup label="Arten">${species.map(opt).join('')}</optgroup>` + (saved.length ? `<optgroup label="Stall">${saved.map(opt).join('')}</optgroup>` : '');
  }
}
const bar = (sh: Record<string, number>) => Object.entries(sh).sort((a, b) => b[1] - a[1]).map(([s, w]) => `<i style="width:${(w * 100).toFixed(1)}%;background:${SPECIES_COLOR[s] ?? '#888'}" title="${esc(s)} ${(w * 100).toFixed(0)}%"></i>`).join('');
function renderUI() {
  fillSelects();
  const g = current(), ph = express(g);
  $('childName').textContent = fuse >= 0 ? `${g.name} · ${Math.round(fuse * 100)} %` : g.name;
  $('lineage').textContent = `${father.name} × ${mother.name} · Generation ${g.gen}` + (g.mutations.length ? ` · Mutation: ${[...new Set(g.mutations)].join(', ')}` : '');
  $('nameF').textContent = father.name; $('nameM').textContent = mother.name;
  $('anc').innerHTML = bar(ancestry(g));
  const top = Object.entries(ancestry(g)).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s, w]) => `${esc(s)} ${Math.round(w * 100)} %`).join(' · ');
  $<HTMLInputElement>('saveName').value = g.name;
  const sw = (k: string, r: string, gg: string, bb: string) => `<div class="row"><span>${k}</span><b class="bar">${bar(shares(g, r))}</b><em><i class="sw" style="background:rgb(${[r, gg, bb].map((c) => Math.round(Math.min(1, ph[c] * 1.25) * 255)).join(',')})"></i></em></div>`;
  const groups: Record<string, string[]> = { Farbe: [sw('Fell vorne', 'fr', 'fg', 'fb'), sw('Fell hinten', 'rr', 'rg', 'rb')] };
  for (const k in CONT) {
    const d = CONT[k];
    if (d.hidden) continue;
    (groups[d.group] ??= []).push(`<div class="row"><span>${d.label}</span><b class="bar">${bar(shares(g, k))}</b><em>${ph[k].toFixed(2)}</em></div>`);
  }
  const traits = Object.keys(DISC).map((k) => {
    const on = traitOn(g, k), carrier = !on && g.disc[k].some((a) => a.on);
    return `<div class="row trait${on ? ' on' : ''}"><span>${DISC[k].label}</span><b>${on ? 'ja' : carrier ? 'Träger' : 'nein'}</b><em>${genotype(g, k)} · ${DISC[k].mode === 'dominant' ? 'dominant' : 'rezessiv'}</em></div>`;
  }).join('');
  const stall = saved.length ? saved.map((s) => `<div class="row stall"><span>${esc(label(s))}</span><button data-del="${s.id}" aria-label="${esc(s.name)} löschen">Löschen</button></div>`).join('') : '<p class="dim">Noch leer – speichere ein Kind oder eine Verschmelzung.</p>';
  $('geneBody').innerHTML = `<p class="dim">Abstammung: ${top}</p><h3>Merkmale (Mendel)</h3>${traits}` + Object.entries(groups).map(([n, rows]) => `<h3>${n}</h3>${rows.join('')}`).join('') +
    `<h3>Stall (${saved.length})</h3>${stall}<p class="legend">${Object.entries(SPECIES_COLOR).map(([s, c]) => `<span><i style="background:${c}"></i>${esc(s)}</span>`).join('')}</p>`;
  document.querySelectorAll<HTMLButtonElement>('[data-anim]').forEach((b) => b.classList.toggle('on', b.dataset.anim === anim));
  $<HTMLInputElement>('fuse').value = String(fuse < 0 ? 50 : Math.round(fuse * 100));
  $('fuseVal').textContent = fuse < 0 ? 'aus' : `${Math.round(fuse * 100)} %`;
  $('mutVal').textContent = `${Math.round(mutation * 100)} %`;
}
function toast(msg: string) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 1800); }

function saveCurrent(nameOverride?: string): Genome {
  const g = fuse >= 0 ? blendGenome(father, mother, fuse, rnd()) : child;
  if (fuse >= 0) child = g;
  const nm = (nameOverride ?? '').trim();
  if (nm) g.name = nm.slice(0, 40);
  if (!saved.includes(g)) { g.saved = true; saved.push(g); if (saved.length > 40) saved.shift(); persist(); }
  fuse = -1;
  return g;
}
const newChild = () => { fuse = -1; child = breed(father, mother, rnd(), mutation); };
$('roll').addEventListener('click', () => { newChild(); refresh(['c']); });
$('save').addEventListener('click', () => { const g = saveCurrent($<HTMLInputElement>('saveName').value); refresh(['c']); toast(`„${g.name}“ im Stall gespeichert`); });
$('saveName').addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') $('save').click(); });
const adopt = (as: 'f' | 'm') => {
  const g = saveCurrent($<HTMLInputElement>('saveName').value);
  if (as === 'f') father = g; else mother = g;
  newChild(); refresh(); toast(`„${g.name}“ ist jetzt ${as === 'f' ? 'Vater' : 'Mutter'}`);
};
$('asF').addEventListener('click', () => adopt('f'));
$('asM').addEventListener('click', () => adopt('m'));
$<HTMLSelectElement>('selF').addEventListener('change', (e) => { father = byId(+(e.target as HTMLSelectElement).value); newChild(); refresh(); });
$<HTMLSelectElement>('selM').addEventListener('change', (e) => { mother = byId(+(e.target as HTMLSelectElement).value); newChild(); refresh(); });
$('rand').addEventListener('click', () => {
  const pool = all(), a = pool[Math.floor(Math.random() * pool.length)];
  let b2 = pool[Math.floor(Math.random() * pool.length)];
  while (pool.length > 1 && b2 === a) b2 = pool[Math.floor(Math.random() * pool.length)];
  father = a; mother = b2; newChild(); refresh();
});
let fusePending = false;
$<HTMLInputElement>('fuse').addEventListener('input', (e) => {
  fuse = +(e.target as HTMLInputElement).value / 100;
  if (!fusePending) { fusePending = true; requestAnimationFrame(() => { fusePending = false; refresh(['c']); }); }
});
$<HTMLInputElement>('mut').addEventListener('input', (e) => { mutation = +(e.target as HTMLInputElement).value / 100; $('mutVal').textContent = `${Math.round(mutation * 100)} %`; });
$('geneBody').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).dataset.del;
  if (!id) return;
  const g = saved.find((s) => s.id === +id);
  if (!g) return;
  saved = saved.filter((s) => s !== g); persist();
  if (father === g) father = species[0];
  if (mother === g) mother = species[1];
  refresh(); toast(`„${g.name}“ gelöscht`);
});
document.querySelectorAll<HTMLButtonElement>('[data-anim]').forEach((b) => b.addEventListener('click', () => { anim = b.dataset.anim!; renderUI(); }));
$('genesBtn').addEventListener('click', () => document.body.classList.toggle('show-genes'));
$('closeGenes').addEventListener('click', () => document.body.classList.remove('show-genes'));

// ---- loop ----
camera.position.set(1.0, 1.9, 4.2);
controls.target.set(0, 0.45, -0.6);
if (innerWidth < innerHeight) { camera.fov = 54; camera.position.set(1.0, 2.5, 5.6); }
camera.updateProjectionMatrix();
const clock = new THREE.Clock();
let t = 0, groundOff = 0;
function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  t += dt;
  for (const s of Object.values(slots)) {
    const c = s.c!, p = c.pose(anim, t + s.pos.x);
    c.rig.follow(p.pose, p.hip, dt);
    s.glows.forEach((g, i) => g.scale.setScalar(g.userData.base * (0.9 + 0.1 * Math.sin(t * 9 + i))));
    if (s === slots.c) mat.uniforms.uGlow.value = 0.4 + 0.6 * (p.glow ?? 0);
  }
  if (anim === 'move') { groundOff += dt * (slots.c.c!.speed || 1); groundMat.uniforms.uNoiseOffset.value.set(0, 0, groundOff); }
  mat.uniforms.uTime.value = t;
  const tk = 0.85 + 0.1 * Math.sin(t * 11) * Math.sin(t * 3.7);
  for (const m of [mat, groundMat]) m.uniforms.uTorchCol.value.setRGB(0.82 * tk, 0.48 * tk, 0.17 * tk);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
refresh();
frame();
void makeName;
(window as unknown as { breed: unknown }).breed = {
  get child() { return child; }, slots, setAnim: (a: string) => { anim = a; }, setFuse: (f: number) => { fuse = f; refresh(['c']); },
  pick: (f: string, m: string, seed = 4242) => { fuse = -1; father = species[SPECIES.indexOf(f)]; mother = species[SPECIES.indexOf(m)]; child = breed(father, mother, seed, mutation); refresh(); },
  gallery: (list: string[] = SPECIES, cols = 6, gap = 2.6, cam = 1) => { // debug lineup of species
    for (const sl of Object.values(slots)) if (sl.c) sl.c.mesh.visible = false;
    list.forEach((sp, i) => { const c = buildCreature(express(pureBred(sp)), mat, 5 + i, sp); c.mesh.position.set((i % cols - (cols - 1) / 2) * gap, 0, -Math.floor(i / cols) * gap * 1.1); c.mesh.rotation.y = 1.25; scene.add(c.mesh); const p = c.pose('idle', 0); c.rig.follow(p.pose, p.hip, 0.016, true); });
    controls.target.set(0, 0.6 * cam, -gap * 0.6); camera.position.set(1 * cam, 4.5 * cam, 7 * cam); camera.fov = 45; camera.updateProjectionMatrix();
  },
  look: (k: 'f' | 'm' | 'c', d: number) => { const p = slots[k].pos; controls.target.set(p.x, 0.4 + d * 0.08, p.z); camera.position.set(p.x + d * 0.3, d * 0.45, p.z + d); },
};
