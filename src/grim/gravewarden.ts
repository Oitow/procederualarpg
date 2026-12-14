// "The Gravewarden" – gaunt hooded revenant. Silhouette: huge spiked pauldron on the LEFT, drooping hood
// tip, rusted greatsword dragging on the RIGHT, torn cape, swinging grave lantern.
import * as THREE from 'three';
import { MeshBuilder, rng, v3, type Ring, type V3 } from './builder';
import { Rig, Chain, assemble, keyed, addPose, tnoise, type BoneDef, type Character, type Pose } from './rig';

const C = {
  cloth: 0x2a2622, clothDark: 0x1a1816, wine: 0x3a1418, leather: 0x3b2a1e, iron: 0x4b4d50, ironDark: 0x2c2d30,
  bone: 0x8c8574, bandage: 0x6d6655, skin: 0x5d5850, void: 0x060607, ember: 0xff7a1a, eye: 0x9fe8ff, rune: 0xff5a14,
};

function bones(): BoneDef[] {
  const d: BoneDef[] = [
    { name: 'root', parent: null, pos: v3() },
    { name: 'hips', parent: 'root', pos: v3(0, 0.98, 0), mass: 2 },
    { name: 'spine', parent: 'hips', pos: v3(0, 1.12, -0.01), mass: 1.6 },
    { name: 'chest', parent: 'spine', pos: v3(0, 1.32, -0.02), mass: 1.5 },
    { name: 'neck', parent: 'chest', pos: v3(0, 1.56, 0), mass: 1.2 },
    { name: 'head', parent: 'neck', pos: v3(0, 1.66, 0.02), mass: 1.4 },
  ];
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    d.push(
      { name: 'clav' + L, parent: 'chest', pos: v3(0.04 * s, 1.5, -0.01), mass: 1.3 },
      { name: 'arm' + L, parent: 'clav' + L, pos: v3(0.2 * s, 1.49, -0.03), mass: s > 0 ? 1.5 : 1.2 },
      { name: 'fore' + L, parent: 'arm' + L, pos: v3(0.235 * s, 1.21, -0.04), mass: 1 },
      { name: 'hand' + L, parent: 'fore' + L, pos: v3(0.27 * s, 0.97, -0.01), mass: s > 0 ? 0.8 : 1.3 },
      { name: 'thigh' + L, parent: 'hips', pos: v3(0.1 * s, 0.95, 0), mass: 1.1 },
      { name: 'shin' + L, parent: 'thigh' + L, pos: v3(0.11 * s, 0.53, 0.015), mass: 0.9 },
      { name: 'foot' + L, parent: 'shin' + L, pos: v3(0.115 * s, 0.09, -0.03), mass: 0.7 },
    );
  }
  // cloth chains (straight down at rest – the verlet solver drapes them)
  const capeX = [-0.15, -0.05, 0.05, 0.15];
  capeX.forEach((x, i) => {
    for (let k = 0; k < 4; k++) d.push({ name: `cape${i}_${k}`, parent: k ? `cape${i}_${k - 1}` : 'chest', pos: v3(x, 1.46 - k * 0.24, -0.15) });
  });
  [-0.055, 0.055].forEach((x, i) => {
    for (let k = 0; k < 3; k++) d.push({ name: `loin${i}_${k}`, parent: k ? `loin${i}_${k - 1}` : 'hips', pos: v3(x, 0.9 - k * 0.15, 0.13) });
  });
  d.push({ name: 'lant0', parent: 'hips', pos: v3(0.17, 0.93, -0.1) }, { name: 'lant1', parent: 'lant0', pos: v3(0.17, 0.83, -0.1) });
  return d;
}

export function buildGravewarden(mat: THREE.Material, seed = 7, detail = 1): Character {
  const rig = new Rig(bones());
  const b = (n: string) => rig.i(n);
  const r = rng(seed);
  const m = new MeshBuilder(r, detail);
  const R = (x: number, y: number, z: number, rx: number, rz: number, bone: string, o: Partial<Ring> = {}): Ring => ({ c: v3(x, y, z), rx, rz, bone: b(bone), ...o });
  const blend = (n: string, w = 0.5) => ({ bone2: b(n), w2: w });

  // ---- torso (gaunt waist, forward-hunched ribcage) ----
  m.set({ color: C.cloth, wear: 0.4, jitter: 0.1 });
  m.tube([
    R(0, 0.85, 0.0, 0.1, 0.085, 'hips', { shade: 0.6 }),
    R(0, 0.95, 0.0, 0.15, 0.105, 'hips'),
    R(0, 1.05, -0.005, 0.135, 0.095, 'hips', blend('spine')),
    R(0, 1.14, -0.01, 0.118, 0.088, 'spine'),
    R(0, 1.24, -0.005, 0.14, 0.1, 'spine', blend('chest')),
    R(0, 1.34, 0.0, 0.16, 0.115, 'chest'),
    R(0, 1.44, -0.01, 0.172, 0.11, 'chest'),
    R(0, 1.52, -0.02, 0.14, 0.085, 'chest', { shade: 0.8 }),
    R(0, 1.57, 0.0, 0.058, 0.058, 'neck', blend('chest', 0.3)),
    R(0, 1.65, 0.01, 0.05, 0.05, 'neck', { shade: 0.7 }),
  ], 10, { capStart: true });
  // cuirass – dented, asymmetric (left breast plate higher)
  m.set({ color: C.ironDark, metal: 1, wear: 0.85, jitter: 0.12 });
  m.tube([
    R(0, 1.1, -0.01, 0.13, 0.1, 'spine', { jitter: 0.04 }),
    R(0.005, 1.22, 0.0, 0.153, 0.115, 'spine', { ...blend('chest'), jitter: 0.05 }),
    R(0.01, 1.33, 0.012, 0.175, 0.13, 'chest', { jitter: 0.05 }),
    R(0.01, 1.43, 0.0, 0.185, 0.122, 'chest', { jitter: 0.04 }),
    R(0, 1.5, -0.015, 0.155, 0.095, 'chest', { shade: 0.85 }),
  ], 9);
  // belt + buckle + pouches
  m.set({ color: C.leather, wear: 0.5 });
  m.tube([R(0, 0.97, 0, 0.158, 0.112, 'hips'), R(0, 1.02, 0, 0.155, 0.11, 'hips')], 10);
  m.set({ color: C.iron, metal: 1, wear: 0.9 });
  m.blob(v3(0.03, 0.995, 0.115), v3(0, 1, 0), 0.06, 0.03, 0.01, b('hips'), 4, 3);
  m.set({ color: C.leather, wear: 0.6 });
  m.blob(v3(-0.13, 0.94, 0.06), v3(0, 1, 0), 0.1, 0.04, 0.03, b('hips'), 6, 4, { jitter: 0.15 });
  m.blob(v3(-0.15, 0.95, -0.03), v3(0, 1, 0), 0.08, 0.03, 0.03, b('hips'), 5, 3, { jitter: 0.15 });
  // diagonal baldric strap (right shoulder → left hip), front and back
  m.set({ color: C.leather, wear: 0.4 });
  const strap = (z: number) => m.tube([
    R(-0.13, 1.5, z * 0.7, 0.022, 0.006, 'chest'), R(-0.06, 1.38, z * 1.02, 0.022, 0.006, 'chest'),
    R(0.04, 1.24, z * 0.97, 0.022, 0.006, 'spine'), R(0.12, 1.08, z * 0.95, 0.022, 0.006, 'hips'),
  ], 4, { ref: v3(0, 0, Math.sign(z)) });
  strap(0.135); strap(-0.13);

  // ---- head: dark skull in the hood, asymmetric eyes, half mask ----
  m.set({ color: C.void, jitter: 0.02 });
  m.blob(v3(0, 1.75, 0.03), v3(0, 1, 0.15), 0.25, 0.08, 0.095, b('head'), 8, 6);
  m.set({ color: C.eye, emit: 1 });
  m.blob(v3(0.034, 1.765, 0.118), v3(1, 0.1, 0), 0.032, 0.009, 0.008, b('head'), 4, 3);
  m.set({ color: 0x6fb8d0, emit: 0.7 });
  m.blob(v3(-0.034, 1.755, 0.115), v3(1, -0.15, 0), 0.02, 0.005, 0.005, b('head'), 4, 3);
  m.set({ color: C.iron, metal: 1, wear: 0.9 }); // cracked half mask over the right eye
  m.tube([R(-0.02, 1.71, 0.05, 0.075, 0.08, 'head', { jitter: 0.05 }), R(-0.02, 1.8, 0.05, 0.07, 0.085, 'head')], 10, { arc: [1.75, 2.75] });
  // hood: open-front shell, crumpled, with a long drooping tip
  m.set({ color: C.clothDark, wear: 0.5, jitter: 0.14 });
  m.tube([
    R(0, 1.55, -0.02, 0.15, 0.13, 'neck', { jitter: 0.12, shade: 0.7 }),
    R(0, 1.64, -0.01, 0.125, 0.125, 'head', { jitter: 0.1, ...blend('neck', 0.3) }),
    R(0, 1.74, 0.0, 0.112, 0.13, 'head', { jitter: 0.1 }),
    R(0, 1.83, -0.015, 0.1, 0.12, 'head', { jitter: 0.08 }),
    R(0, 1.88, -0.04, 0.065, 0.085, 'head'),
  ], 12, { arc: [Math.PI / 2 + 0.75, Math.PI / 2 + 2 * Math.PI - 0.75] });
  m.spike(v3(0, 1.86, -0.06), v3(0.1, 0.2, -1), 0.3, 0.07, b('head'), { curl: v3(0.1, -1.3, 0), rings: 4, segs: 7 });
  // mantle / torn scarf over shoulders
  m.set({ color: C.wine, wear: 0.5, jitter: 0.12 });
  m.tube([
    R(0, 1.44, -0.01, 0.215, 0.145, 'chest', { jitter: 0.12, shade: 0.7 }),
    R(0, 1.52, -0.01, 0.185, 0.12, 'chest', { jitter: 0.1 }),
    R(0, 1.58, 0.0, 0.1, 0.09, 'neck', { jitter: 0.08 }),
  ], 12);

  // ---- arms ----
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    m.set({ color: s > 0 ? C.cloth : C.skin, wear: 0.3, jitter: 0.1 });
    m.tube([
      R(0.17 * s, 1.5, -0.025, 0.06, 0.06, 'clav' + L, blend('arm' + L, 0.5)),
      R(0.205 * s, 1.43, -0.03, 0.056, 0.06, 'arm' + L),
      R(0.218 * s, 1.33, -0.035, 0.048, 0.052, 'arm' + L, { jitter: 0.06 }),
      R(0.232 * s, 1.215, -0.045, 0.038, 0.04, 'arm' + L, { ...blend('fore' + L, 0.5), shade: 0.8 }),
      R(0.245 * s, 1.14, -0.03, 0.045, 0.042, 'fore' + L),
      R(0.262 * s, 1.03, -0.02, 0.033, 0.03, 'fore' + L),
      R(0.27 * s, 0.975, -0.012, 0.027, 0.022, 'hand' + L, { shade: 0.8 }),
    ], 8);
    // hand: palm + curled fingers + thumb
    const hb = b('hand' + L);
    m.set({ color: s > 0 ? C.ironDark : C.skin, metal: s > 0 ? 1 : 0, wear: 0.6 });
    m.blob(v3(0.275 * s, 0.925, 0.0), v3(0.05 * s, -1, 0.1), 0.1, 0.03, 0.019, hb, 6, 4);
    for (let f = 0; f < 4; f++) {
      const x = 0.275 * s + (s > 0 ? 0.015 : 0.0) * s, z = -0.012 + f * 0.012;
      const curl = s > 0 ? v3(0, -0.3, 0.9) : v3(-0.4 * s, 0.4, 1.6);
      m.spike(v3(x, 0.88, z), v3(0.1 * s, -1, 0.15), s > 0 ? 0.08 : 0.065, 0.008, hb, { curl, segs: 4, rings: 3 });
    }
    m.spike(v3(0.255 * s, 0.92, 0.025), v3(-0.3 * s, -0.6, 0.8), 0.05, 0.009, hb, { segs: 4 });
  }
  // left: layered spiked pauldron + vambrace + elbow cop
  {
    const ab = b('armL');
    m.set({ color: C.iron, metal: 1, wear: 0.85, jitter: 0.1 });
    const top = v3(0.18, 1.6, -0.03), ax = v3(0.6, -1, 0).normalize();
    const dome: Ring[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      dome.push({ c: top.clone().addScaledVector(ax, t * 0.16), rx: 0.02 + 0.13 * Math.sqrt(t), rz: 0.02 + 0.12 * Math.sqrt(t), bone: ab, bone2: b('clavL'), w2: 0.3 * (1 - t), jitter: 0.04 });
    }
    m.tube(dome, 12, { capStart: true, ref: v3(0, 0, 1) });
    for (let l = 0; l < 3; l++) { // overlapping lames, each one smaller and lower
      const c0 = top.clone().addScaledVector(ax, 0.17 + l * 0.05);
      m.set({ color: l % 2 ? C.ironDark : C.iron, metal: 1, wear: 0.9 });
      m.tube([
        { c: c0, rx: 0.145 - l * 0.012, rz: 0.13 - l * 0.012, bone: ab, jitter: 0.05 },
        { c: c0.clone().addScaledVector(ax, 0.045), rx: 0.15 - l * 0.014, rz: 0.135 - l * 0.014, bone: ab, jitter: 0.05, shade: 0.7 },
      ], 12, { arc: [-1.9, 1.6], ref: v3(0, 0, 1) });
    }
    m.set({ color: C.ironDark, metal: 1, wear: 0.95 });
    m.spike(v3(0.21, 1.6, -0.04), v3(0.25, 1, -0.35), 0.26, 0.035, ab, { curl: v3(0, -0.2, -0.6), rings: 4 });
    m.spike(v3(0.27, 1.57, 0.02), v3(0.8, 0.7, 0.2), 0.15, 0.025, ab, { curl: v3(0, 0.4, 0) });
    m.spike(v3(0.25, 1.56, -0.11), v3(0.4, 0.5, -1), 0.12, 0.022, ab);
    const fb = b('foreL');
    m.set({ color: C.iron, metal: 1, wear: 0.8 });
    m.tube([R(0.246, 1.15, -0.03, 0.053, 0.05, 'foreL', { jitter: 0.04 }), R(0.258, 1.08, -0.025, 0.05, 0.046, 'foreL'), R(0.266, 1.0, -0.016, 0.042, 0.036, 'foreL')], 8);
    m.blob(v3(0.24, 1.215, -0.06), v3(0, 1, 0.3), 0.08, 0.045, 0.03, fb, 6, 4);
    m.spike(v3(0.24, 1.215, -0.085), v3(0.1, 0.1, -1), 0.08, 0.015, fb);
  }
  // right: bandage wraps + small leather pad
  {
    m.set({ color: C.bandage, wear: 0.7, jitter: 0.18 });
    for (let i = 0; i < 7; i++) {
      const y = 1.42 - i * 0.065, bn = y > 1.22 ? 'armR' : 'foreR';
      const x = -(0.205 + (1.42 - y) * 0.13);
      m.tube([R(x, y, -0.03, 0.058 - i * 0.003, 0.06 - i * 0.003, bn, { jitter: 0.08 }), R(x - 0.004, y - 0.03, -0.03, 0.057 - i * 0.003, 0.059 - i * 0.003, bn, { jitter: 0.08, shade: 0.75 })], 7);
    }
    m.set({ color: C.leather, wear: 0.5 });
    m.tube([R(-0.17, 1.56, -0.03, 0.08, 0.075, 'armR'), R(-0.215, 1.47, -0.03, 0.085, 0.08, 'armR', { shade: 0.7 })], 9, { arc: [-1.3, 1.3], ref: v3(0, 0, 1) });
  }

  // ---- legs ----
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    m.set({ color: C.clothDark, wear: 0.4, jitter: 0.1 });
    m.tube([
      R(0.095 * s, 0.97, 0.0, 0.085, 0.09, 'thigh' + L, blend('hips', 0.4)),
      R(0.103 * s, 0.82, -0.005, 0.075, 0.082, 'thigh' + L),
      R(0.108 * s, 0.66, 0.008, 0.058, 0.062, 'thigh' + L),
      R(0.11 * s, 0.53, 0.015, 0.05, 0.052, 'shin' + L, { ...blend('thigh' + L, 0.5), shade: 0.8 }),
      R(0.112 * s, 0.42, -0.005, 0.052, 0.058, 'shin' + L),
      R(0.114 * s, 0.25, -0.012, 0.04, 0.042, 'shin' + L),
      R(0.115 * s, 0.11, -0.025, 0.034, 0.036, 'foot' + L, blend('shin' + L, 0.5)),
    ], 8);
    // boot
    m.set({ color: C.leather, wear: 0.7, jitter: 0.1 });
    m.tube([R(0.114 * s, 0.33, -0.01, 0.052, 0.054, 'shin' + L, { jitter: 0.06 }), R(0.115 * s, 0.2, -0.015, 0.046, 0.05, 'shin' + L), R(0.116 * s, 0.11, -0.025, 0.044, 0.047, 'foot' + L)], 8, { capStart: true });
    m.tube([
      R(0.116 * s, 0.06, -0.08, 0.038, 0.035, 'foot' + L), R(0.117 * s, 0.05, -0.02, 0.048, 0.05, 'foot' + L),
      R(0.12 * s, 0.035, 0.07, 0.045, 0.032, 'foot' + L), R(0.123 * s, 0.025, 0.15, 0.03, 0.02, 'foot' + L, { shade: 0.8 }),
    ], 7, { capStart: true, capEnd: true, ref: v3(0, 1, 0) });
  }
  // left greave + knee cop + spike, right leg wrapped in rags
  m.set({ color: C.iron, metal: 1, wear: 0.85 });
  m.tube([R(0.112, 0.46, 0.0, 0.06, 0.066, 'shinL'), R(0.114, 0.3, -0.008, 0.055, 0.06, 'shinL'), R(0.115, 0.17, -0.015, 0.05, 0.056, 'shinL', { shade: 0.7 })], 10, { arc: [0.2, 2.9] });
  m.blob(v3(0.11, 0.53, 0.055), v3(0, 1, 0.2), 0.1, 0.05, 0.03, b('shinL'), 6, 4);
  m.spike(v3(0.11, 0.53, 0.08), v3(0, 0.3, 1), 0.07, 0.018, b('shinL'));
  m.set({ color: C.bandage, wear: 0.8, jitter: 0.2 });
  for (let i = 0; i < 4; i++) m.tube([R(-0.112, 0.44 - i * 0.07, -0.005, 0.058, 0.062, 'shinR', { jitter: 0.1 }), R(-0.113, 0.41 - i * 0.07, -0.008, 0.056, 0.06, 'shinR', { jitter: 0.1, shade: 0.7 })], 7);

  // ---- rusted greatsword in the right hand (points down-forward, notched, ember runes) ----
  {
    const hb = b('handR');
    const grip = v3(-0.28, 0.9, 0.02), dir = v3(0, -0.93, 0.37).normalize();
    const along = (t: number) => grip.clone().addScaledVector(dir, t);
    m.set({ color: C.leather, wear: 0.5 });
    m.tube([{ c: along(-0.1), rx: 0.016, rz: 0.016, bone: hb }, { c: along(0.08), rx: 0.018, rz: 0.018, bone: hb }], 6);
    m.set({ color: C.iron, metal: 1, wear: 0.9 });
    m.blob(along(-0.12), dir, 0.05, 0.028, 0.022, hb, 6, 3);
    // crossguard: one arm bent down (asymmetric)
    const g0 = along(0.085);
    m.tube([
      { c: g0.clone().add(v3(-0.1, 0.05, 0)), rx: 0.01, rz: 0.012, bone: hb }, { c: g0.clone().add(v3(-0.06, 0, 0)), rx: 0.016, rz: 0.016, bone: hb },
      { c: g0.clone(), rx: 0.024, rz: 0.02, bone: hb }, { c: g0.clone().add(v3(0.07, 0.0, 0)), rx: 0.015, rz: 0.015, bone: hb },
      { c: g0.clone().add(v3(0.11, -0.05, 0.01)), rx: 0.008, rz: 0.008, bone: hb },
    ], 5, { capStart: true, capEnd: true, ref: v3(0, 0, 1) });
    m.set({ color: 0x5a5a58, metal: 1, wear: 1, jitter: 0.12 });
    const blade: Ring[] = [];
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const notch = i > 1 && i < n && r.next() < 0.3 ? r.range(0.55, 0.8) : 1;
      blade.push({ c: along(0.1 + t * 0.74), rx: (0.038 - 0.012 * t) * notch, rz: 0.007, bone: hb, rot: 0 });
    }
    m.tube(blade, 4);
    m.spike(along(0.84), dir, 0.07, 0.026, hb, { segs: 4 });
    m.set({ color: C.rune, emit: 0.9 });
    m.tube([{ c: along(0.14), rx: 0.004, rz: 0.0085, bone: hb }, { c: along(0.5), rx: 0.003, rz: 0.008, bone: hb }], 4);
  }

  // ---- cloth: cape strips, loin strips (ragged hem, chain-skinned) ----
  m.set({ color: C.wine, wear: 0.6, jitter: 0.14 });
  const capeLen = [0.18, 0.3, 0.22, 0.12];
  for (let i = 0; i < 4; i++) {
    const pts = [0, 1, 2, 3].map((k) => rig.rest[b(`cape${i}_${k}`)].clone());
    pts.push(pts[3].clone().add(v3(0, -capeLen[i], 0)));
    m.strip(pts, [0, 1, 2, 3].map((k) => b(`cape${i}_${k}`)), 0.125, v3(0, 0, -1), { ragged: 0.1, widthEnd: 0.1 });
  }
  m.set({ color: C.clothDark, wear: 0.5, jitter: 0.12 });
  for (let i = 0; i < 2; i++) {
    const pts = [0, 1, 2].map((k) => rig.rest[b(`loin${i}_${k}`)].clone());
    pts.push(pts[2].clone().add(v3(0, -0.12 - i * 0.06, 0)));
    m.strip(pts, [0, 1, 2].map((k) => b(`loin${i}_${k}`)), 0.1, v3(0, 0, 1), { ragged: 0.06, widthEnd: 0.075 });
  }
  // ---- grave lantern on a chain (pendulum) ----
  {
    const p0 = rig.rest[b('lant0')], p1 = rig.rest[b('lant1')];
    m.set({ color: C.ironDark, metal: 1, wear: 0.8 });
    for (let k = 0; k < 3; k++) m.blob(p0.clone().add(v3(0, -0.02 - k * 0.032, 0)), v3(0, 1, 0), 0.035, 0.008, 0.004, b('lant0'), 4, 3, { ref: v3(k % 2, 0, (k + 1) % 2) });
    const lb = b('lant1');
    m.spike(p1.clone().add(v3(0, -0.035, 0)), v3(0, 1, 0), 0.035, 0.04, lb, { segs: 6 });
    m.tube([{ c: p1.clone().add(v3(0, -0.04, 0)), rx: 0.042, rz: 0.042, bone: lb }, { c: p1.clone().add(v3(0, -0.055, 0)), rx: 0.042, rz: 0.042, bone: lb }], 6);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      const o = v3(Math.cos(a) * 0.035, 0, Math.sin(a) * 0.035);
      m.tube([{ c: p1.clone().add(o).add(v3(0, -0.05, 0)), rx: 0.004, rz: 0.004, bone: lb }, { c: p1.clone().add(o).add(v3(0, -0.15, 0)), rx: 0.004, rz: 0.004, bone: lb }], 3);
    }
    m.tube([{ c: p1.clone().add(v3(0, -0.15, 0)), rx: 0.04, rz: 0.04, bone: lb }, { c: p1.clone().add(v3(0, -0.165, 0)), rx: 0.03, rz: 0.03, bone: lb }], 6, { capEnd: true });
    m.set({ color: C.ember, emit: 1 });
    m.blob(p1.clone().add(v3(0, -0.1, 0)), v3(0, 1, 0), 0.07, 0.022, 0.022, lb, 5, 3);
  }

  const mesh = assemble(rig, m.build(), mat);
  const B = (n: string) => rig.bones[b(n)];
  const legCol = [
    { bone: B('hips'), r: 0.16, off: v3(0, -0.02, 0) },
    { bone: B('thighL'), r: 0.1, off: v3(0, -0.22, 0) }, { bone: B('thighR'), r: 0.1, off: v3(0, -0.22, 0) },
    { bone: B('shinL'), r: 0.075, off: v3(0, -0.12, 0) }, { bone: B('shinR'), r: 0.075, off: v3(0, -0.12, 0) },
  ];
  const chains: Chain[] = [];
  for (let i = 0; i < 4; i++) chains.push(new Chain([0, 1, 2, 3].map((k) => B(`cape${i}_${k}`)), capeLen[i] + 0.06, { colliders: [{ bone: B('chest'), r: 0.19, off: v3(0, 0.05, 0.01) }, ...legCol], drag: 0.08 }));
  for (let i = 0; i < 2; i++) chains.push(new Chain([0, 1, 2].map((k) => B(`loin${i}_${k}`)), 0.15, { colliders: legCol, drag: 0.09 }));
  chains.push(new Chain([B('lant0'), B('lant1')], 0.16, { colliders: [{ bone: B('thighL'), r: 0.1, off: v3(0, -0.1, 0) }, { bone: B('hips'), r: 0.15 }], drag: 0.02 }));

  return {
    name: 'The Gravewarden',
    mesh, rig, chains, height: 1.9,
    anims: ['idle', 'walk', 'attack', 'vigil'],
    lights: [{ bone: 'lant1', off: v3(0, -0.1, 0), color: 0xff8a2a, size: 0.55 }, { bone: 'head', off: v3(0.034, 0.105, 0.12), color: 0x9fe8ff, size: 0.12 }],
    pose: (anim, t) => gravewardenPose(anim, t),
  };
}

function idle(t: number): { pose: Pose; hip: V3 } {
  const br = Math.sin((t * Math.PI * 2) / 4.2);
  const sh = Math.sin((t * Math.PI * 2) / 7.5);
  const look = tnoise(t * 0.35, 3);
  const dx = 0.025 * sh, hipsRz = 0.035 * sh;
  const legRz = -dx / 0.9 - hipsRz;
  const relaxR = Math.max(0, sh), relaxL = Math.max(0, -sh);
  return {
    hip: v3(dx, -0.012 - 0.012 * Math.abs(sh) + 0.004 * br, 0),
    pose: {
      hips: [0.02, 0.05 * sh, hipsRz],
      spine: [0.06 + 0.012 * br, 0, -0.03 * sh],
      chest: [0.05 - 0.025 * br, 0.03 * look, -0.02 * sh],
      neck: [0.1, 0.25 * look, 0], head: [0.14 + 0.03 * tnoise(t * 0.5, 9), 0.4 * look, 0.06 * look],
      clavL: [0, 0, 0.03 * br], clavR: [0, 0, -0.03 * br],
      armL: [0.06, 0, 0.12 + 0.015 * br], foreL: [-0.3, 0, 0], handL: [-0.15, 0, 0],
      armR: [-0.04, 0.0, -0.07], foreR: [-0.35, 0.25, 0], handR: [0.1, 0, 0],
      thighL: [-0.03 - 0.12 * relaxL, 0, legRz + 0.02], shinL: [0.06 + 0.25 * relaxL, 0, 0], footL: [-0.03 - 0.13 * relaxL, 0, -legRz],
      thighR: [-0.03 - 0.12 * relaxR, 0, legRz - 0.02], shinR: [0.06 + 0.25 * relaxR, 0, 0], footR: [-0.03 - 0.13 * relaxR, 0, -legRz],
    },
  };
}

function gravewardenPose(anim: string, t: number) {
  if (anim === 'walk') {
    const p = t * Math.PI * 2 * 0.9, s = Math.sin(p), c = Math.cos(p);
    const tl = -0.55 * s - 0.08, tr = 0.55 * s - 0.08;
    const kl = 0.12 + 0.95 * Math.max(0, c), kr = 0.12 + 0.95 * Math.max(0, -c);
    return {
      hip: v3(0.012 * s, -0.03 - 0.025 * Math.abs(c), 0), glow: 0, wind: 1,
      pose: {
        hips: [0.05, -0.13 * s, 0.05 * s], spine: [0.1, 0.04 * s, -0.02 * s], chest: [0.06, 0.12 * s, -0.03 * s],
        neck: [0.08, -0.05 * s, 0], head: [0.1, 0.03 * s, 0.02 * s],
        armL: [0.3 * s + 0.05, 0, 0.13], foreL: [-0.4 - 0.15 * Math.max(0, -s), 0, 0],
        armR: [-0.15 * s - 0.05, 0, -0.08], foreR: [-0.4, 0.25, 0], handR: [0.1, 0, 0],
        thighL: [tl, 0, 0.02], shinL: [kl, 0, 0], footL: [-(tl + kl) * 0.6 + 0.1 * Math.max(0, -c), 0, 0],
        thighR: [tr, 0, -0.02], shinR: [kr, 0, 0], footR: [-(tr + kr) * 0.6 + 0.1 * Math.max(0, c), 0, 0],
      } as Pose,
    };
  }
  const base = idle(t);
  if (anim === 'attack') {
    const dur = 2.0, u = (t % dur) / dur;
    const wind: Pose = {
      armR: [-2.5, 0.3, -0.5], foreR: [-1.1, 0, 0], handR: [-0.6, 0, 0], clavR: [0, 0, -0.25],
      chest: [-0.12, -0.5, 0.05], spine: [-0.06, -0.25, 0], hips: [0, -0.15, 0], head: [0.1, 0.35, 0],
      armL: [-0.5, 0, 0.45], foreL: [-0.7, 0, 0],
      thighL: [-0.35, 0, 0.05], shinL: [0.45, 0, 0], footL: [-0.1, 0, 0], thighR: [0.15, 0, -0.05], shinR: [0.15, 0, 0],
    };
    const strike: Pose = {
      armR: [-0.4, 0.2, 0.45], foreR: [-0.15, 0, 0], handR: [0.5, 0, 0], clavR: [0, 0, 0.1],
      chest: [0.35, 0.55, -0.05], spine: [0.3, 0.25, 0], hips: [0.1, 0.25, 0], head: [-0.1, -0.3, 0],
      armL: [0.4, 0, 0.6], foreL: [-0.4, 0, 0],
      thighL: [-0.75, 0, 0.05], shinL: [0.65, 0, 0], footL: [0.1, 0, 0], thighR: [0.35, 0, -0.05], shinR: [0.35, 0, 0], footR: [-0.3, 0, 0],
    };
    const follow: Pose = { ...strike, armR: [0.15, 0.3, 0.75], chest: [0.4, 0.75, -0.05], handR: [0.7, 0, 0] };
    const rest = base.pose;
    const pose = keyed(u, [[0, rest], [0.32, wind], [0.4, wind], [0.47, strike], [0.58, follow], [0.72, follow], [1, rest]]);
    const lunge = keyed(u, [[0, { h: [0, 0, 0] }], [0.32, { h: [0, -0.02, -0.06] }], [0.47, { h: [0, -0.12, 0.14] }], [0.72, { h: [0, -0.12, 0.14] }], [1, { h: [0, 0, 0] }]]).h;
    const hit = u > 0.44 && u < 0.62 ? 1 - Math.abs(u - 0.5) / 0.12 : 0;
    return { pose, hip: v3(lunge[0], lunge[1], lunge[2]), glow: Math.max(0, hit), shake: u > 0.46 && u < 0.5 ? 0.6 : 0 };
  }
  if (anim === 'vigil') {
    const dur = 6, u = (t % dur) / dur;
    const raised: Pose = {
      armR: [-1.15, -0.35, 0.3], foreR: [-1.7, 0.2, 0], handR: [-1.25, 0, -0.2],
      armL: [-0.6, 0.4, -0.1], foreL: [-1.6, 0, 0], handL: [-0.3, 0, 0],
      head: [0.5, 0, 0], neck: [0.2, 0, 0], chest: [0.1, 0, 0],
    };
    const pose = keyed(u, [[0, base.pose], [0.25, addPose(base.pose, raised)], [0.8, addPose(base.pose, raised)], [1, base.pose]]);
    const g = u > 0.3 && u < 0.8 ? Math.sin(((u - 0.3) / 0.5) * Math.PI) : 0;
    return { pose, hip: base.hip, glow: g };
  }
  return { ...base, glow: 0 };
}
