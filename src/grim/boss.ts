// "Vorgath, the Antlered Abbot" – hunched 3 m abomination. Silhouette: colossal LEFT arm dragging its
// knuckles, withered right arm swinging a censer, branching antlers (one side broken), spine ridge,
// glowing ribcage, tattered robe skirt.
import * as THREE from 'three';
import { MeshBuilder, rng, v3, type Ring, type V3 } from './builder';
import { Rig, Chain, assemble, keyed, addPose, tnoise, type BoneDef, type Character, type Pose } from './rig';

const C = {
  flesh: 0x5b5f4e, fleshDark: 0x343628, rot: 0x3a2a24, bone: 0x9c927a, boneDark: 0x6b6352, robe: 0x221c1c,
  robeRed: 0x3d1212, iron: 0x47484a, core: 0xff3c12, eye: 0xff5a1e, censer: 0x7dff5a,
};
const SKIRT = 9;

function bones(): BoneDef[] {
  const d: BoneDef[] = [
    { name: 'root', parent: null, pos: v3() },
    { name: 'hips', parent: 'root', pos: v3(0, 1.45, -0.15), mass: 3.5 },
    { name: 'spine', parent: 'hips', pos: v3(0, 1.75, -0.12), mass: 3 },
    { name: 'chest', parent: 'spine', pos: v3(0, 2.1, 0.05), mass: 3 },
    { name: 'neck', parent: 'chest', pos: v3(0, 2.3, 0.35), mass: 2.5 },
    { name: 'head', parent: 'neck', pos: v3(0, 2.3, 0.55), mass: 2.2 },
    { name: 'jaw', parent: 'head', pos: v3(0, 2.22, 0.6), mass: 0.8 },
    { name: 'clavL', parent: 'chest', pos: v3(0.15, 2.35, 0.1), mass: 3 },
    { name: 'armL', parent: 'clavL', pos: v3(0.55, 2.4, 0.05), mass: 3.6 },
    { name: 'foreL', parent: 'armL', pos: v3(0.74, 1.82, 0.2), mass: 3.2 },
    { name: 'handL', parent: 'foreL', pos: v3(0.85, 0.8, 0.45), mass: 2.5 },
    { name: 'clavR', parent: 'chest', pos: v3(-0.15, 2.25, 0.1), mass: 2 },
    { name: 'armR', parent: 'clavR', pos: v3(-0.42, 2.25, 0.08), mass: 1.5 },
    { name: 'foreR', parent: 'armR', pos: v3(-0.52, 1.8, 0.22), mass: 1.2 },
    { name: 'handR', parent: 'foreR', pos: v3(-0.5, 1.42, 0.42), mass: 1 },
    { name: 'cens0', parent: 'handR', pos: v3(-0.5, 1.33, 0.44) },
    { name: 'cens1', parent: 'cens0', pos: v3(-0.5, 1.15, 0.44) },
    { name: 'cens2', parent: 'cens1', pos: v3(-0.5, 0.97, 0.44) },
  ];
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    d.push(
      { name: 'thigh' + L, parent: 'hips', pos: v3(0.26 * s, 1.38, -0.15), mass: 2.6 },
      { name: 'shin' + L, parent: 'thigh' + L, pos: v3(0.36 * s, 0.78, 0.12), mass: 2.2 },
      { name: 'foot' + L, parent: 'shin' + L, pos: v3(0.4 * s, 0.14, -0.05), mass: 1.6 },
    );
  }
  for (let i = 0; i < SKIRT; i++) {
    const a = (i / SKIRT) * Math.PI * 2 + 0.2;
    const x = Math.sin(a) * 0.4, z = -0.15 + Math.cos(a) * 0.34;
    for (let k = 0; k < 3; k++) d.push({ name: `sk${i}_${k}`, parent: k ? `sk${i}_${k - 1}` : 'hips', pos: v3(x, 1.32 - k * 0.27, z) });
  }
  return d;
}

export function buildBoss(mat: THREE.Material, seed = 13, detail = 1): Character {
  const rig = new Rig(bones());
  const b = (n: string) => rig.i(n);
  const r = rng(seed);
  const m = new MeshBuilder(r, detail);
  const R = (x: number, y: number, z: number, rx: number, rz: number, bone: string, o: Partial<Ring> = {}): Ring => ({ c: v3(x, y, z), rx, rz, bone: b(bone), ...o });
  const blend = (n: string, w = 0.5) => ({ bone2: b(n), w2: w });

  // ---- hunched torso with a massive hump (left side heavier) ----
  const torso: Ring[] = [
    R(0, 1.22, -0.15, 0.26, 0.22, 'hips', { shade: 0.5 }),
    R(0, 1.42, -0.18, 0.36, 0.3, 'hips', { jitter: 0.04 }),
    R(0.01, 1.64, -0.17, 0.34, 0.31, 'spine', { ...blend('hips', 0.3), jitter: 0.05 }),
    R(0.03, 1.86, -0.1, 0.42, 0.37, 'spine', { ...blend('chest'), jitter: 0.05 }),
    R(0.05, 2.06, 0.0, 0.5, 0.42, 'chest', { jitter: 0.06 }),
    R(0.05, 2.24, 0.12, 0.46, 0.36, 'chest', { jitter: 0.05 }),
    R(0.03, 2.36, 0.26, 0.3, 0.24, 'chest', { ...blend('neck', 0.3), shade: 0.8 }),
    R(0, 2.37, 0.42, 0.15, 0.15, 'neck', { shade: 0.7 }),
    R(0, 2.34, 0.52, 0.11, 0.12, 'head', { shade: 0.6 }),
  ];
  m.set({ color: C.flesh, wear: 0.6, jitter: 0.14 });
  m.tube(torso, 14, { capStart: true });
  // shoulder masses + rotten patches
  m.blob(v3(0.4, 2.33, 0.05), v3(1, -0.3, 0), 0.5, 0.26, 0.24, b('clavL'), 10, 6, { jitter: 0.08 });
  m.set({ color: C.fleshDark, wear: 0.7, jitter: 0.2 });
  m.blob(v3(-0.3, 2.22, 0.08), v3(1, -0.2, 0), 0.3, 0.14, 0.13, b('clavR'), 8, 5, { jitter: 0.1 });
  m.set({ color: C.rot, wear: 0.9, jitter: 0.2 });
  m.blob(v3(-0.2, 1.75, -0.38), v3(0, 1, -0.3), 0.3, 0.12, 0.05, b('spine'), 7, 4, { jitter: 0.25 });

  // ---- glowing core under exposed ribs ----
  m.set({ color: C.core, emit: 1 });
  m.blob(v3(0.03, 1.93, 0.28), v3(0, 1, 0.4), 0.34, 0.18, 0.13, b('chest'), 8, 5, { jitter: 0.15 });
  m.set({ color: C.bone, wear: 0.5, jitter: 0.1 });
  for (let i = 0; i < 5; i++) {
    const y = 1.78 + i * 0.075, k = 0.2 + i * 0.25;
    const tr = torso[3], tr2 = torso[4];
    const c = tr.c.clone().lerp(tr2.c, Math.min(1, k)), rx = (tr.rx + (tr2.rx - tr.rx) * k) * 1.04, rz = (tr.rz + (tr2.rz - tr.rz) * k) * 1.08;
    c.y = y;
    const bn = i < 2 ? 'spine' : 'chest';
    m.tube([R(c.x, y, c.z, rx, rz, bn), R(c.x, y + 0.03, c.z + 0.01, rx * 1.01, rz * 1.02, bn)], 16, { arc: [Math.PI / 2 - 1.15 + i * 0.05, Math.PI / 2 + 1.05 - i * 0.08] });
  }
  // sternum
  m.blob(v3(0.03, 1.98, 0.44), v3(0, 1, 0.5), 0.32, 0.035, 0.025, b('chest'), 5, 4);

  // ---- spine ridge: row of bone spikes, peaking on the hump ----
  m.set({ color: C.boneDark, wear: 0.6, jitter: 0.12 });
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const y = 1.4 + t * 0.95, z = -0.42 + Math.sin(t * Math.PI) * 0.02 + t * 0.48;
    const sz = Math.sin(Math.PI * (0.15 + t * 0.75)) ** 1.5;
    const bn = t < 0.3 ? 'hips' : t < 0.55 ? 'spine' : 'chest';
    const back = v3(r.range(-0.15, 0.15), 0.35 + t * 0.6, -1).normalize();
    m.spike(v3(0.02, y, z - 0.03 * sz), back, 0.12 + 0.3 * sz, 0.035 + 0.05 * sz, b(bn), { curl: v3(0, 0.6, 0), rings: 3, segs: 5 });
  }
  // tattered cowl over the hump
  m.set({ color: C.robe, wear: 0.5, jitter: 0.15 });
  m.tube([
    R(0.04, 2.0, -0.02, 0.54, 0.45, 'chest', { jitter: 0.12, shade: 0.6 }),
    R(0.05, 2.18, 0.08, 0.5, 0.4, 'chest', { jitter: 0.1 }),
    R(0.03, 2.33, 0.22, 0.34, 0.28, 'chest', { jitter: 0.08 }),
    R(0, 2.4, 0.36, 0.2, 0.2, 'neck', { jitter: 0.06 }),
  ], 14, { arc: [Math.PI / 2 + 0.95, Math.PI / 2 + 2 * Math.PI - 0.95] });

  // ---- head: long bone mask, three asymmetric eyes, hanging jaw, antlers ----
  m.set({ color: C.bone, wear: 0.4, jitter: 0.1 });
  m.blob(v3(0, 2.33, 0.64), v3(0, -0.25, 1), 0.42, 0.13, 0.12, b('head'), 9, 6, { jitter: 0.05, ref: v3(0, 1, 0) });
  m.set({ color: C.boneDark, wear: 0.5 });
  m.blob(v3(0, 2.4, 0.56), v3(0, 0.2, 1), 0.26, 0.15, 0.1, b('head'), 8, 5, { ref: v3(0, 1, 0) });
  m.set({ color: C.eye, emit: 1 });
  m.blob(v3(0.06, 2.37, 0.79), v3(1, 0.3, 0), 0.05, 0.016, 0.012, b('head'), 4, 3);
  m.blob(v3(0.1, 2.33, 0.75), v3(1, 0.4, 0), 0.03, 0.01, 0.01, b('head'), 4, 3);
  m.blob(v3(-0.065, 2.35, 0.78), v3(1, -0.3, 0), 0.04, 0.012, 0.012, b('head'), 4, 3);
  m.set({ color: C.boneDark, wear: 0.5 });
  m.tube([R(0, 2.22, 0.6, 0.09, 0.05, 'jaw', { shade: 0.6 }), R(0, 2.17, 0.76, 0.08, 0.045, 'jaw'), R(0.01, 2.14, 0.86, 0.05, 0.03, 'jaw')], 7, { capEnd: true, ref: v3(0, 1, 0) });
  m.set({ color: C.bone, wear: 0.3 });
  for (let k = 0; k < 6; k++) {
    const x = (k / 5 - 0.5) * 0.12;
    m.spike(v3(x, 2.19, 0.78 + (1 - Math.abs(x) * 6) * 0.05), v3(0, 1, 0.1), 0.04 + r.range(0, 0.04), 0.009, b('jaw'), { segs: 3 });
  }
  // antlers: full branching crown on the left, broken stump + one short tine on the right
  m.set({ color: C.boneDark, wear: 0.5, jitter: 0.1 });
  m.branch(v3(0.09, 2.45, 0.55), v3(0.7, 0.8, -0.2), 0.3, 0.04, 3, b('head'), 0.75);
  m.branch(v3(-0.09, 2.44, 0.55), v3(-0.8, 0.6, -0.1), 0.2, 0.038, 1, b('head'), 0.5);

  // ---- colossal left arm ----
  m.set({ color: C.flesh, wear: 0.6, jitter: 0.12 });
  m.tube([
    R(0.42, 2.42, 0.05, 0.22, 0.2, 'clavL', blend('armL', 0.6)),
    R(0.6, 2.18, 0.1, 0.2, 0.18, 'armL', { jitter: 0.05 }),
    R(0.7, 1.92, 0.16, 0.15, 0.14, 'armL', { shade: 0.8 }),
    R(0.75, 1.78, 0.21, 0.15, 0.14, 'foreL', blend('armL', 0.5)),
    R(0.78, 1.55, 0.27, 0.22, 0.19, 'foreL', { jitter: 0.06 }),
    R(0.81, 1.2, 0.35, 0.19, 0.16, 'foreL', { jitter: 0.05 }),
    R(0.84, 0.88, 0.43, 0.12, 0.1, 'foreL', { ...blend('handL', 0.4), shade: 0.8 }),
  ], 12);
  m.set({ color: C.boneDark, wear: 0.6 });
  for (let k = 0; k < 4; k++) m.branch(v3(0.86 + 0.06 * (k % 2), 1.6 - k * 0.17, 0.15 + 0.02 * k), v3(0.6, 0.5, -0.7 + k * 0.1), 0.12 + 0.05 * (k % 2), 0.035, k === 1 ? 1 : 0, b('foreL'), 0.4);
  m.set({ color: C.iron, metal: 1, wear: 1, jitter: 0.1 });
  for (let k = 0; k < 3; k++) {
    const y = 1.42 - k * 0.12, c = v3(0.795 + k * 0.01, y, 0.3 + k * 0.025);
    m.tube([{ c, rx: 0.215 - k * 0.012, rz: 0.185 - k * 0.012, bone: b('foreL'), jitter: 0.03 }, { c: c.clone().add(v3(0, -0.04, 0)), rx: 0.215 - k * 0.012, rz: 0.185 - k * 0.012, bone: b('foreL'), shade: 0.6 }], 12);
  }
  // broken shackle chain dangling from the wrist
  for (let k = 0; k < 5; k++) m.blob(v3(0.98, 0.98 - k * 0.07, 0.4 + k * 0.01), v3(0, 1, 0), 0.075, 0.02, 0.009, b('handL'), 5, 3, { ref: v3(k % 2, 0, (k + 1) % 2) });
  // hand: knuckles to the ground, three huge claws
  m.set({ color: C.fleshDark, wear: 0.6, jitter: 0.12 });
  m.blob(v3(0.86, 0.62, 0.48), v3(0.05, -1, 0.15), 0.38, 0.15, 0.085, b('handL'), 9, 5, { jitter: 0.06 });
  m.set({ color: C.boneDark, wear: 0.7 });
  for (let f = 0; f < 3; f++) {
    const x = 0.76 + f * 0.1;
    m.spike(v3(x, 0.48, 0.52), v3((f - 1) * 0.2, -0.7, 0.8), 0.42 - Math.abs(f - 1) * 0.08, 0.05, b('handL'), { curl: v3(0, -1.8, -0.4), rings: 5, segs: 6 });
  }
  m.spike(v3(0.72, 0.62, 0.48), v3(-0.6, -0.5, 0.6), 0.22, 0.04, b('handL'), { curl: v3(0, -1, 0), rings: 3 });

  // ---- withered right arm with censer ----
  m.set({ color: C.fleshDark, wear: 0.5, jitter: 0.14 });
  m.tube([
    R(-0.33, 2.26, 0.08, 0.1, 0.1, 'clavR', blend('armR', 0.5)),
    R(-0.45, 2.1, 0.12, 0.075, 0.07, 'armR', { jitter: 0.1 }),
    R(-0.51, 1.82, 0.21, 0.05, 0.05, 'foreR', { ...blend('armR'), shade: 0.8 }),
    R(-0.52, 1.65, 0.3, 0.06, 0.055, 'foreR', { jitter: 0.1 }),
    R(-0.505, 1.46, 0.4, 0.04, 0.035, 'handR', blend('foreR', 0.5)),
  ], 8);
  m.set({ color: C.bone, wear: 0.4 });
  m.spike(v3(-0.5, 1.83, 0.17), v3(-0.1, 0.4, -1), 0.12, 0.02, b('foreR'));
  m.set({ color: C.fleshDark, wear: 0.5 });
  m.blob(v3(-0.5, 1.39, 0.43), v3(0, -1, 0.2), 0.12, 0.045, 0.03, b('handR'), 6, 4);
  for (let f = 0; f < 4; f++) m.spike(v3(-0.53 + f * 0.02, 1.35, 0.4 + f * 0.012), v3(0.2, -0.5, 1), 0.09, 0.009, b('handR'), { curl: v3(0, -1.2, -1.2), segs: 4 });
  m.set({ color: C.iron, metal: 1, wear: 0.9 });
  for (const n of ['cens0', 'cens1']) {
    const p = rig.rest[b(n)];
    for (let k = 0; k < 4; k++) m.blob(p.clone().add(v3(0, -0.02 - k * 0.045, 0)), v3(0, 1, 0), 0.05, 0.014, 0.006, b(n), 4, 3, { ref: v3(k % 2, 0, (k + 1) % 2) });
  }
  {
    const p = rig.rest[b('cens2')], cb = b('cens2');
    m.spike(p.clone().add(v3(0, -0.06, 0)), v3(0, 1, 0), 0.07, 0.07, cb, { segs: 6 });
    m.tube([
      { c: p.clone().add(v3(0, -0.06, 0)), rx: 0.09, rz: 0.09, bone: cb, jitter: 0.05 },
      { c: p.clone().add(v3(0, -0.14, 0)), rx: 0.105, rz: 0.105, bone: cb, jitter: 0.05 },
      { c: p.clone().add(v3(0, -0.22, 0)), rx: 0.06, rz: 0.06, bone: cb },
    ], 6, { arc: [0.3, 5.2], capEnd: false });
    m.spike(p.clone().add(v3(0, -0.21, 0)), v3(0, -1, 0), 0.08, 0.05, cb, { segs: 6 });
    m.set({ color: C.censer, emit: 1 });
    m.blob(p.clone().add(v3(0, -0.14, 0)), v3(0, 1, 0), 0.14, 0.075, 0.075, cb, 6, 4, { jitter: 0.2 });
  }

  // ---- legs: thick, bent, clawed feet; rusted plate on the left knee, chains on the right ----
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    m.set({ color: C.flesh, wear: 0.7, jitter: 0.12 });
    m.tube([
      R(0.24 * s, 1.4, -0.15, 0.2, 0.22, 'thigh' + L, blend('hips', 0.4)),
      R(0.3 * s, 1.1, -0.03, 0.19, 0.2, 'thigh' + L, { jitter: 0.05 }),
      R(0.35 * s, 0.8, 0.1, 0.13, 0.13, 'shin' + L, { ...blend('thigh' + L), shade: 0.8 }),
      R(0.37 * s, 0.55, 0.04, 0.14, 0.15, 'shin' + L, { jitter: 0.05 }),
      R(0.39 * s, 0.3, -0.02, 0.1, 0.1, 'shin' + L),
      R(0.4 * s, 0.15, -0.05, 0.085, 0.085, 'foot' + L, blend('shin' + L, 0.5)),
    ], 10);
    m.set({ color: C.fleshDark, wear: 0.8, jitter: 0.12 });
    m.tube([
      R(0.4 * s, 0.1, -0.18, 0.08, 0.07, 'foot' + L), R(0.4 * s, 0.09, -0.05, 0.12, 0.09, 'foot' + L),
      R(0.41 * s, 0.07, 0.1, 0.13, 0.065, 'foot' + L), R(0.42 * s, 0.05, 0.2, 0.1, 0.045, 'foot' + L, { shade: 0.8 }),
    ], 8, { capStart: true, ref: v3(0, 1, 0) });
    m.set({ color: C.boneDark, wear: 0.6 });
    for (let f = 0; f < 3; f++) m.spike(v3(0.42 * s + (f - 1) * 0.06, 0.05, 0.2), v3((f - 1) * 0.3, -0.2, 1), 0.14, 0.03, b('foot' + L), { curl: v3(0, -1.5, 0) });
  }
  m.set({ color: C.iron, metal: 1, wear: 1 });
  m.blob(v3(0.36, 0.8, 0.22), v3(0, 1, 0.3), 0.26, 0.14, 0.06, b('shinL'), 8, 5, { jitter: 0.05 });
  m.spike(v3(0.38, 0.82, 0.26), v3(0.4, 0.2, 1), 0.12, 0.03, b('shinL'));
  for (let k = 0; k < 2; k++) m.tube([R(-0.37, 0.6 - k * 0.12, 0.05, 0.155, 0.165, 'shinR'), R(-0.37, 0.57 - k * 0.12, 0.045, 0.15, 0.16, 'shinR', { shade: 0.6 })], 10);

  // ---- robe skirt strips ----
  const skLen: number[] = [];
  for (let i = 0; i < SKIRT; i++) {
    const a = (i / SKIRT) * Math.PI * 2 + 0.2;
    const pts = [0, 1, 2].map((k) => rig.rest[b(`sk${i}_${k}`)].clone());
    const tip = r.range(0.12, 0.38);
    skLen.push(tip);
    pts.push(pts[2].clone().add(v3(0, -tip, 0)));
    m.set({ color: i % 3 === 0 ? C.robeRed : C.robe, wear: 0.6, jitter: 0.15 });
    m.strip(pts, [0, 1, 2].map((k) => b(`sk${i}_${k}`)), 0.3, v3(Math.sin(a), 0, Math.cos(a)), { ragged: 0.12, widthEnd: 0.22 });
  }
  // rope belt with dangling bones
  m.set({ color: C.robeRed, wear: 0.5, jitter: 0.15 });
  m.tube([R(0, 1.3, -0.15, 0.42, 0.36, 'hips', { jitter: 0.04 }), R(0, 1.37, -0.16, 0.41, 0.35, 'hips', { jitter: 0.04 })], 14);

  const mesh = assemble(rig, m.build(), mat);
  const B = (n: string) => rig.bones[b(n)];
  const col = [
    { bone: B('hips'), r: 0.33, off: v3(0, -0.12, 0) },
    { bone: B('thighL'), r: 0.22, off: v3(0, -0.3, 0) }, { bone: B('thighR'), r: 0.22, off: v3(0, -0.3, 0) },
    { bone: B('shinL'), r: 0.16, off: v3(0, -0.2, 0) }, { bone: B('shinR'), r: 0.16, off: v3(0, -0.2, 0) },
  ];
  const chains: Chain[] = [];
  for (let i = 0; i < SKIRT; i++) chains.push(new Chain([0, 1, 2].map((k) => B(`sk${i}_${k}`)), skLen[i] + 0.05, { colliders: col, drag: 0.1 }));
  chains.push(new Chain([B('cens0'), B('cens1'), B('cens2')], 0.22, { colliders: [{ bone: B('shinR'), r: 0.18, off: v3(0, -0.2, 0) }, { bone: B('thighR'), r: 0.24, off: v3(0, -0.3, 0) }], drag: 0.015 }));

  return {
    name: 'Vorgath, the Antlered Abbot',
    mesh, rig, chains, height: 3.2,
    anims: ['idle', 'walk', 'slam', 'roar'],
    lights: [
      { bone: 'chest', off: v3(0.03, -0.17, 0.33), color: 0xff3c12, size: 1.1 },
      { bone: 'cens2', off: v3(0, -0.14, 0), color: 0x7dff5a, size: 0.7 },
      { bone: 'head', off: v3(0.06, 0.07, 0.24), color: 0xff5a1e, size: 0.18 },
    ],
    pose: (anim, t) => bossPose(anim, t),
  };
}

function idle(t: number): { pose: Pose; hip: V3 } {
  const br = Math.sin((t * Math.PI * 2) / 3.4);
  const sh = Math.sin((t * Math.PI * 2) / 9);
  const look = tnoise(t * 0.25, 5);
  return {
    hip: v3(0.03 * sh, -0.02 + 0.015 * br, 0),
    pose: {
      hips: [0, 0.04 * sh, 0.03 * sh],
      spine: [0.02 * br, 0, -0.02 * sh], chest: [-0.05 * br, 0.04 * look, -0.03 * sh],
      neck: [0.03 * br, 0.3 * look, 0], head: [0.05 * tnoise(t * 0.6, 1), 0.35 * look, 0.12 * look], jaw: [0.08 + 0.06 * Math.max(0, br), 0, 0],
      clavL: [0, 0, 0.04 * br], clavR: [0, 0, -0.05 * br],
      armL: [0.02 * br, 0, -0.02 * br], foreL: [0, 0, 0], handL: [0, 0, 0],
      armR: [-0.1 + 0.03 * br, 0, 0], foreR: [-0.2, 0, 0],
      thighL: [0, 0, -0.03 * sh - 0.03 * sh], footL: [0, 0, 0.03 * sh],
      thighR: [-0.1 * Math.max(0, sh), 0, -0.06 * sh], shinR: [0.15 * Math.max(0, sh), 0, 0], footR: [-0.05 * Math.max(0, sh), 0, 0.03 * sh],
    },
  };
}

function bossPose(anim: string, t: number) {
  if (anim === 'walk') {
    const p = t * Math.PI * 2 * 0.55, s = Math.sin(p), c = Math.cos(p);
    const tl = -0.4 * s - 0.05, tr = 0.4 * s - 0.05;
    const kl = 0.1 + 0.6 * Math.max(0, c), kr = 0.1 + 0.6 * Math.max(0, -c);
    return {
      hip: v3(0.05 * s, -0.06 * Math.abs(c), 0), glow: 0, wind: 0.6,
      pose: {
        hips: [0.04, -0.1 * s, 0.09 * s], spine: [0.08, 0.05 * s, -0.04 * s], chest: [0.08 + 0.04 * Math.abs(s), 0.14 * s, -0.06 * s],
        neck: [0, -0.08 * s, 0.04 * s], head: [0.1 * Math.abs(c), -0.06 * s, 0.05 * s], jaw: [0.15, 0, 0],
        armL: [0.35 * s, 0, 0.08 - 0.05 * s], foreL: [-0.15 - 0.2 * Math.max(0, s), 0, 0], handL: [0.3 * Math.max(0, -s), 0, 0],
        armR: [-0.25 * s - 0.15, 0, -0.05], foreR: [-0.3, 0, 0],
        thighL: [tl, 0, 0.03], shinL: [kl, 0, 0], footL: [-(tl + kl) * 0.6, 0, 0],
        thighR: [tr, 0, -0.03], shinR: [kr, 0, 0], footR: [-(tr + kr) * 0.6, 0, 0],
      } as Pose,
    };
  }
  const base = idle(t);
  if (anim === 'slam') {
    const dur = 3.0, u = (t % dur) / dur;
    const up: Pose = {
      armL: [-2.3, 0.3, 0.55], foreL: [-0.7, 0, 0], handL: [-0.5, 0, 0], clavL: [0, 0, 0.35],
      chest: [-0.4, 0.25, 0.1], spine: [-0.25, 0.1, 0], hips: [-0.1, 0, 0], neck: [-0.25, 0, 0], head: [-0.3, 0.1, 0], jaw: [0.5, 0, 0],
      armR: [-0.6, 0, -0.5], thighL: [-0.25, 0, 0], shinL: [0.25, 0, 0], thighR: [0.1, 0, 0],
    };
    const down: Pose = {
      armL: [-0.15, 0.1, 0.05], foreL: [-0.05, 0, 0], handL: [0.2, 0, 0], clavL: [0, 0, -0.1],
      chest: [0.45, -0.1, -0.05], spine: [0.3, 0, 0], hips: [0.15, 0, 0], neck: [0.1, 0, 0], head: [0.25, 0, 0], jaw: [0.3, 0, 0],
      armR: [0.2, 0, -0.3], thighL: [-0.5, 0, 0], shinL: [0.6, 0, 0], footL: [-0.1, 0, 0], thighR: [0.1, 0, 0], shinR: [0.35, 0, 0], footR: [-0.4, 0, 0],
    };
    const pose = keyed(u, [[0, base.pose], [0.35, up], [0.42, up], [0.5, down], [0.75, down], [1, base.pose]]);
    const h = keyed(u, [[0, { h: [0, 0, 0] }], [0.35, { h: [0, 0.12, -0.08] }], [0.42, { h: [0, 0.14, -0.1] }], [0.5, { h: [0, -0.22, 0.18] }], [0.75, { h: [0, -0.2, 0.16] }], [1, { h: [0, 0, 0] }]]).h;
    const imp = u > 0.48 && u < 0.62 ? 1 - (u - 0.48) / 0.14 : 0;
    return { pose, hip: v3(h[0], h[1], h[2]), glow: Math.max(imp, u > 0.3 && u < 0.48 ? 0.4 : 0), shake: u > 0.49 && u < 0.56 ? 1.6 : 0 };
  }
  if (anim === 'roar') {
    const dur = 4.5, u = (t % dur) / dur;
    const tr = (k: number) => 0.035 * tnoise(t * 14, k);
    const roar: Pose = {
      chest: [-0.45 + tr(1), tr(2), 0], spine: [-0.2, 0, 0], neck: [-0.35, 0, 0], head: [-0.5 + tr(3), tr(4), tr(5)], jaw: [0.85, 0, 0],
      armL: [-0.5, 0, 0.55 + tr(6)], foreL: [-0.4, 0, 0], handL: [-0.4, 0, 0],
      armR: [-0.9, 0, -0.9 + tr(7)], foreR: [-0.7, 0, 0], clavL: [0, 0, 0.3], clavR: [0, 0, -0.3],
    };
    const pose = keyed(u, [[0, base.pose], [0.18, addPose(base.pose, { chest: [0.25, 0, 0], head: [0.3, 0, 0], jaw: [-0.08, 0, 0] })], [0.3, roar], [0.75, roar], [1, base.pose]]);
    const g = u > 0.27 && u < 0.8 ? 1 : 0;
    return { pose, hip: v3(0, u > 0.27 && u < 0.78 ? 0.08 : 0, 0), glow: g, shake: g * 0.35 };
  }
  return { ...base, glow: 0 };
}
