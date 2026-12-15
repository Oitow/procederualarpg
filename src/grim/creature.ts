// One shared vertebrate body plan driven entirely by a phenotype (genome.ts).
// Body + neck + head + tail are ONE continuous tube through anatomical knots (Catmull-Rom, adaptive ring
// spacing) so any gene mix melts into a single smooth creature. Every other part grows continuously
// from its gene: legs (paw / hoof / bird foot / flipper, upright or sprawling), wings (feathers or
// membrane, folded or spread), ears, horns, antlers, trunk, tusks, shell, scutes, fins …
// Quadruped ↔ biped posture, and the gait (trot, hop, walk, swim, fly) are blended from the genes.
// One skinned draw call per creature.
import * as THREE from 'three';
import { MeshBuilder, rng, v3, type Ring, type V3 } from './builder';
import { Rig, assemble, keyed, addPose, tnoise, type BoneDef, type Character, type Pose } from './rig';
import type { Pheno } from './genome';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const sstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const LEGS = [
  { n: 'FL', front: true, side: 1, ph: 0 }, { n: 'FR', front: true, side: -1, ph: Math.PI },
  { n: 'HL', front: false, side: 1, ph: Math.PI }, { n: 'HR', front: false, side: -1, ph: 0 },
];
const CHAIN = ['head', 'neck2', 'neck', 'chest', 'spine', 'hips', 'tail0', 'tail1', 'tail2', 'tail3'];

export interface Creature extends Character { speed: number; footprint: number }
interface Knot { c: V3; rx: number; ry: number; bone: string }

/** Leg polyline relative to its joint: upper, lower, foot. Fin sweeps it back, splay turns it sideways. */
function legShape(len: number, crouch: number, front: boolean, fin: number, splay: number, side: number) {
  const seg = [0.42 * len, 0.38 * len, 0.2 * len * (front ? 1 : 1 + crouch * 1.3)];
  const a = front ? [-0.1, 0.05, 0.3] : [0.15 + 0.5 * crouch, -(0.25 + 0.9 * crouch), 0.1 + 1.3 * crouch * crouch];
  const spl = [fin + splay * 1.3, fin + splay * 0.15, fin];
  const pts = [v3()];
  seg.forEach((s, i) => {
    const ang = a[i] * (1 - fin) - fin, d = v3(0, -Math.cos(ang), Math.sin(ang)), q = spl[i] * side;
    pts.push(pts[i].clone().add(v3(d.x * Math.cos(q) - d.y * Math.sin(q), d.x * Math.sin(q) + d.y * Math.cos(q), d.z).multiplyScalar(s)));
  });
  return { pts, reach: -Math.min(...pts.map((p) => p.y)) };
}

/** 3D cellular noise → [f1, f2] (giraffe nets, shell seams, owl dots). */
function cells(x: number, y: number, z: number, seed: number): [number, number] {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const h = (a: number, b: number, c: number, k: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + seed * 13.1 + k * 53.3) * 43758.5453; return s - Math.floor(s); };
  let f1 = 9, f2 = 9;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
    const cx = ix + dx, cy = iy + dy, cz = iz + dz;
    const px = cx + h(cx, cy, cz, 1), py = cy + h(cx, cy, cz, 2), pz = cz + h(cx, cy, cz, 3);
    const d = Math.hypot(px - x, py - y, pz - z);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return [f1, f2];
}

export function buildCreature(ph: Pheno, mat: THREE.Material, seed: number, name: string, detail = 1): Creature {
  const S = ph.size, BL = ph.bodyLen * S;
  const r = rng(seed);
  const hip = ph.hip * S, chest = ph.chest * S, waist = ph.waist * S, depth = ph.depth;
  const wingMode = ph.wings >= 0.5, wingF = sstep(0.5, 1, ph.wings);
  const LF = ph.frontLeg * S * (1 - sstep(0.15, 0.5, ph.wings)), LH = ph.hindLeg * S;
  const bip = clamp01(ph.biped);
  const legPres = clamp01(Math.max(LF * (1 - bip), LH) / (0.28 * S));
  const footMode = ph.talons > 0.5 ? 'talon' : ph.hoof > 0.5 ? 'hoof' : 'paw';
  const pawR = footMode === 'paw' ? ph.paw * S * 0.5 * (1 - ph.fin) : 0.012 * S;
  const hindL = legShape(LH, ph.crouch, false, ph.fin, ph.splay, 1), frontL = legShape(LF, 0, true, ph.fin, ph.splay, 1);
  const floatH = 0.42 * S * (1 - legPres) + 0.04 * S;
  const hipY = Math.max(hindL.reach + pawR * 0.5, floatH), shYq = Math.max(frontL.reach + pawR * 0.5, floatH);
  // quadruped body line vs. biped body pivoting over the hind legs
  const hipQ = v3(0, hipY + hip * depth * 0.45, -BL * 0.42), shQ = v3(0, shYq + chest * depth * 0.45, BL * 0.38);
  const th = 0.12 + ph.upright * 1.1, A = v3(0, Math.sin(th), Math.cos(th));
  const pivot = v3(0, hipY + hip * depth * 0.35, 0);
  const hipB = pivot.clone().addScaledVector(A, -BL * 0.4), shB = pivot.clone().addScaledVector(A, BL * 0.6);
  hipB.y = Math.max(hipB.y, hip * depth + 0.02 * S);
  const hipC = hipQ.clone().lerp(hipB, bip), shC = shQ.clone().lerp(shB, bip);
  const D = shC.clone().sub(hipC).normalize();
  const along = (f: number) => hipC.clone().lerp(shC, f).add(v3(0, Math.sin(Math.PI * f) * 0.03 * S, 0));

  // ---- tail path (continues the body line, droops by tailCurve, hooks at the end) ----
  const TL = Math.max(ph.tailLen * S, 0.03 * S);
  const tb = hipC.clone().addScaledVector(D, -hip * 0.85).add(v3(0, hip * depth * 0.12, 0));
  const tail = [tb];
  let ang = Math.atan2(D.y, D.z);
  for (let k = 1; k <= 3; k++) {
    ang += ph.tailCurve * 0.5 - (k === 3 ? ph.tailHook * 1.5 : k === 2 ? ph.tailHook * 0.35 : 0);
    tail.push(tail[k - 1].clone().add(v3(0, -Math.sin(ang), -Math.cos(ang)).multiplyScalar(TL / 3)));
  }
  const bush = (t: number) => 1 + ph.tailBush * 1.6 * Math.sin(Math.PI * Math.min(1, t * 1.1));
  const tt = ph.tailThick * S;

  // ---- neck (gentle forward arc) and head frame ----
  const nr = ph.neckRaise, n = v3(0, Math.sin(nr), Math.cos(nr));
  const NL = Math.max(ph.neckLen * S, 0.01 * S), ng = ph.neckGirth * S;
  const nb = shC.clone().addScaledVector(n, chest * 0.55);
  const nm = nb.clone().addScaledVector(n, NL * 0.5).add(v3(0, 0, NL * 0.08));
  const ne = nb.clone().addScaledVector(n, NL);
  const hs = ph.headSize * S, hw = ph.headWidth, mel = ph.melon, flat = ph.snoutFlat;
  const ax = v3(0, 0.1 * Math.sin(nr) - 0.18, 1).normalize();
  const side0 = v3(1, 0, 0), up0 = new THREE.Vector3().crossVectors(ax, side0).normalize();
  const hb = ne.clone().addScaledVector(ax, hs * 0.3);
  const Hc = hb.clone().addScaledVector(ax, hs * 0.7);
  const sb = Hc.clone().addScaledVector(ax, hs * (0.5 + 0.25 * mel)).addScaledVector(up0, -hs * 0.15 * flat);
  const st = sb.clone().addScaledVector(ax, Math.max(ph.snoutLen * S, 0.012 * S));
  const snoutR = hs * 0.68 * (0.65 + 0.35 * hw) * (1 - 0.45 * mel), tipR = snoutR * (1 - ph.snoutTaper) * 0.8 + 0.006 * S;

  const raw: Knot[] = [
    { c: tail[3], rx: tt * 0.35 * bush(1) + 0.004 * S, ry: tt * 0.35 * bush(1) + 0.004 * S, bone: 'tail3' },
    { c: tail[2], rx: tt * 0.65 * bush(0.67), ry: tt * 0.7 * bush(0.67), bone: 'tail2' },
    { c: tail[1], rx: tt * 0.9 * bush(0.33), ry: tt * 0.95 * bush(0.33), bone: 'tail1' },
    { c: tb, rx: Math.max(tt, hip * 0.45), ry: Math.max(tt, hip * 0.45 * depth), bone: 'tail0' },
    { c: hipC.clone().addScaledVector(D, -hip * 0.45), rx: hip * 0.85, ry: hip * 0.85 * depth, bone: 'hips' },
    { c: hipC, rx: hip, ry: hip * depth, bone: 'hips' },
    { c: along(0.5).add(v3(0, -ph.bellySag * waist * 0.3, 0)), rx: waist * (1 + 0.1 * ph.bellySag), ry: waist * depth * (1 + 0.25 * ph.bellySag), bone: 'spine' },
    { c: along(0.8).add(v3(0, (ph.shoulder * 0.22 + ph.hump * 0.4) * chest, 0)), rx: chest, ry: chest * depth * (1.05 + 0.12 * ph.shoulder + 0.3 * ph.hump), bone: 'chest' },
    { c: shC.clone().add(v3(0, ph.hump * chest * 0.25, 0)), rx: chest * 0.9, ry: chest * depth * (0.95 + 0.2 * ph.hump), bone: 'chest' },
    { c: nb, rx: Math.min(Math.max(ng * 1.05, hs * 0.8), chest * 0.86), ry: Math.min(Math.max(ng * 1.1, hs * 0.85), chest * depth * 0.9), bone: 'neck' },
    { c: nm, rx: Math.min(Math.max(ng, hs * 0.7), chest * 0.84), ry: Math.min(Math.max(ng, hs * 0.75), chest * depth * 0.88), bone: 'neck2' },
    { c: hb.clone().add(v3(0, hs * 0.12 * mel, 0)), rx: Math.max(hs * 0.95 * hw, ng * 0.85), ry: Math.max(hs * (0.9 + 0.3 * mel) * (1 - 0.3 * flat), ng * 0.9), bone: 'head' },
    { c: Hc.clone().add(v3(0, hs * 0.18 * mel, 0)), rx: Math.max(hs * 1.02 * hw, ng * 0.62), ry: Math.max(hs * (0.92 + 0.35 * mel) * (1 - 0.35 * flat), ng * 0.7), bone: 'head' },
    { c: sb, rx: snoutR, ry: snoutR * 0.85 * (1 - 0.55 * flat), bone: 'head' },
    { c: sb.clone().lerp(st, 0.55), rx: (snoutR + tipR) / 2, ry: (snoutR + tipR) * 0.4 * (1 - 0.5 * flat), bone: 'head' },
    { c: st, rx: tipR, ry: tipR * 0.75 * (1 - 0.4 * flat), bone: 'head' },
  ];
  const knots: Knot[] = [];
  for (const k of raw) {
    const prev = knots[knots.length - 1];
    if (prev && k !== raw[raw.length - 1] && prev.c.distanceTo(k.c) < 0.045 * S) { prev.rx = Math.max(prev.rx, k.rx); prev.ry = Math.max(prev.ry, k.ry); continue; }
    knots.push({ ...k, c: k.c.clone() });
  }

  // ---- skeleton ----
  const earBase = (s: number) => ph.earUp > 0.45 ? Hc.clone().add(v3(s * hs * 0.5 * hw, hs * 0.62, -hs * 0.25)) : Hc.clone().add(v3(s * hs * 0.78 * hw, hs * 0.3, -hs * 0.3));
  const jawP = Hc.clone().addScaledVector(up0, -hs * 0.42).addScaledVector(ax, -hs * 0.2);
  const trunkLen = ph.trunk * S * 0.75;
  const trunkPts: V3[] = [st.clone()];
  for (let i = 1; i <= 5; i++) {
    const t = i / 5, a = 0.35 + 1.5 * t + (t > 0.8 ? 0.8 * (t - 0.8) * 5 : 0);
    trunkPts.push(trunkPts[i - 1].clone().add(v3(0, -Math.sin(a), Math.cos(a)).multiplyScalar(Math.max(trunkLen, 0.01 * S) / 5)));
  }
  const defs: BoneDef[] = [
    { name: 'root', parent: null, pos: v3() },
    { name: 'hips', parent: 'root', pos: hipC, mass: 2 },
    { name: 'spine', parent: 'hips', pos: along(0.5), mass: 1.7 },
    { name: 'chest', parent: 'spine', pos: along(0.8), mass: 1.6 },
    { name: 'neck', parent: 'chest', pos: nb, mass: 1.3 },
    { name: 'neck2', parent: 'neck', pos: nm, mass: 1.2 },
    { name: 'head', parent: 'neck2', pos: hb, mass: 1.1 },
    { name: 'jaw', parent: 'head', pos: jawP, mass: 0.5 },
    { name: 'trunk0', parent: 'head', pos: trunkPts[0], mass: 0.5 },
    { name: 'trunk1', parent: 'trunk0', pos: trunkPts[3], mass: 0.35 },
    { name: 'tail0', parent: 'hips', pos: tail[0], mass: 0.8 },
    { name: 'tail1', parent: 'tail0', pos: tail[1], mass: 0.6 },
    { name: 'tail2', parent: 'tail1', pos: tail[2], mass: 0.5 },
    { name: 'tail3', parent: 'tail2', pos: tail[3], mass: 0.4 },
    { name: 'earL', parent: 'head', pos: earBase(1), mass: 0.35 },
    { name: 'earR', parent: 'head', pos: earBase(-1), mass: 0.35 },
  ];
  const span = ph.wingSpan * S * 0.9 * wingF;
  const legJ: Record<string, V3[]> = {};
  const hindZ = lerp(hipQ.z + 0.02 * S, pivot.z, bip);
  for (const L of LEGS) {
    if (L.front && wingMode) {
      const j0 = v3(L.side * chest * 0.7, shC.y + chest * depth * 0.45, shC.z - chest * 0.25);
      const sp = Math.max(span, 0.05 * S);
      legJ[L.n] = [j0, j0.clone().add(v3(L.side * sp * 0.33, 0.02 * S, 0)), j0.clone().add(v3(L.side * sp * 0.63, 0.01 * S, 0)), j0.clone().add(v3(L.side * sp, 0, 0))];
    } else {
      const shape = L.front ? legShape(LF, 0, true, ph.fin, ph.splay, L.side) : legShape(LH, ph.crouch, false, ph.fin, ph.splay, L.side);
      const j0 = L.front ? v3(L.side * chest * 0.5, shC.y - chest * depth * 0.45 + (shYq - shQ.y + chest * depth * 0.45) * 0, shC.z - 0.03 * S)
        : v3(L.side * hip * 0.55, hipY, hindZ);
      if (L.front) j0.y = shC.y - chest * depth * 0.45;
      legJ[L.n] = shape.pts.map((p) => p.clone().add(j0));
    }
    const parent = L.front ? 'chest' : 'hips';
    defs.push(
      { name: L.n + '0', parent, pos: legJ[L.n][0], mass: 1 },
      { name: L.n + '1', parent: L.n + '0', pos: legJ[L.n][1], mass: 0.8 },
      { name: L.n + '2', parent: L.n + '1', pos: legJ[L.n][2], mass: 0.6 },
    );
  }
  const rig = new Rig(defs);
  const b = (nm2: string) => rig.i(nm2);
  if (wingMode) for (const n2 of ['FL0', 'FL1', 'FL2', 'FR0', 'FR1', 'FR2']) rig.bones[b(n2)].rotation.order = 'YXZ'; // flap → roll → sweep
  const m = new MeshBuilder(r, detail);

  // ---- colour: front/rear coat, belly, stripes, cellular spots, face mask, beak, dark tips ----
  const front = new THREE.Color(ph.fr, ph.fg, ph.fb), rear = new THREE.Color(ph.rr, ph.rg, ph.rb);
  const base = front.clone().lerp(rear, 0.5);
  const cream = new THREE.Color(0.86, 0.82, 0.72), ink = new THREE.Color(0.045, 0.035, 0.03);
  const beakC = ph.beakCol < 0.5 ? new THREE.Color(0.12, 0.11, 0.1).lerp(new THREE.Color(0.85, 0.66, 0.16), ph.beakCol * 2) : new THREE.Color(0.85, 0.66, 0.16).lerp(new THREE.Color(0.82, 0.22, 0.07), (ph.beakCol - 0.5) * 2);
  const sPhase = r.range(0, 6.28), sf = ph.stripeFreq / S, cs = 1 / (ph.spotSize * S), cseed = r.range(0, 99);
  const coat = (p: V3, out: THREE.Color) => out.copy(rear).lerp(front, sstep(hipC.z + BL * 0.1, shC.z - BL * 0.05, p.z));
  const paint = (p: V3, c: V3, out: THREE.Color, t: V3) => {
    const d = p.clone().sub(c), len = d.length() || 1;
    const bel = sstep(-0.05, -0.75, d.y / len);
    coat(p, out);
    out.lerp(out.clone().lerp(cream, 0.8), bel * ph.belly);
    if (ph.stripes > 0.02) {
      const u = p.dot(t) * sf + 0.9 * Math.sin(p.y * 9 / S + p.x * 7 / S) + 0.5 * Math.sin(p.z * 23 / S) + sPhase;
      out.lerp(ink, sstep(0.5, 0.78, Math.sin(u)) * ph.stripes * (1 - bel * 0.85) * 0.92);
    }
    if (ph.spots > 0.02) {
      const [f1, f2] = cells(p.x * cs, p.y * cs, p.z * cs, cseed);
      const patch = sstep(0.06, 0.16, f2 - f1) * sstep(0.9, 0.55, f1);
      out.lerp(out.clone().multiplyScalar(0.32).lerp(new THREE.Color(0.25, 0.12, 0.05), 0.4), patch * ph.spots * (1 - bel * 0.7));
    }
    const q = p.clone().sub(Hc);
    if (q.length() < hs * 2.6 + ph.snoutLen * S) {
      const fw = q.dot(ax), upq = q.dot(up0), sx = Math.abs(q.x);
      const muzzle = sstep(hs * 0.15, hs * 0.45, fw) * sstep(hs * 0.15, -hs * 0.1, upq);
      const cheek = sstep(hs * 0.5, hs * 0.85, sx) * sstep(hs * 0.05, -hs * 0.2, upq) * sstep(-hs * 0.7, -hs * 0.3, fw);
      const brow = sstep(hs * 0.22, hs * 0.36, upq) * sstep(0.15, 0.3, sx / hs) * sstep(0.7, 0.5, sx / hs) * sstep(0, hs * 0.2, fw);
      out.lerp(cream, Math.min(1, muzzle + cheek + brow) * ph.faceMask);
      out.lerp(beakC, sstep(hs * (0.35 + 0.25 * mel), hs * (0.5 + 0.25 * mel), fw) * ph.beak);
    }
    out.lerp(ink, sstep(TL * 0.3, TL * 0.12, p.distanceTo(tail[3])) * ph.tailTip);
  };
  const fur = ph.fur;
  const skin = { wear: 0, metal: 0.25 * (1 - fur) + 0.3 * ph.scutes, jitter: 0.05 + fur * 0.12, paint };
  m.set({ color: base, ...skin });

  // ---- body tube ----
  const step = 0.03 * S * (detail >= 1 ? 1 : 1.7);
  const rings: Ring[] = [];
  const cr = (p0: V3, p1: V3, p2: V3, p3: V3, t: number) => {
    const t2 = t * t, t3 = t2 * t;
    return p1.clone().multiplyScalar(2).add(p2.clone().sub(p0).multiplyScalar(t))
      .add(p0.clone().multiplyScalar(2).sub(p1.clone().multiplyScalar(5)).add(p2.clone().multiplyScalar(4)).sub(p3).multiplyScalar(t2))
      .add(p1.clone().multiplyScalar(3).sub(p0).sub(p2.clone().multiplyScalar(3)).add(p3).multiplyScalar(t3)).multiplyScalar(0.5);
  };
  for (let i = 0; i < knots.length - 1; i++) {
    const k0 = knots[Math.max(0, i - 1)], k1 = knots[i], k2 = knots[i + 1], k3 = knots[Math.min(knots.length - 1, i + 2)];
    const sub = Math.max(2, Math.ceil(k1.c.distanceTo(k2.c) / step));
    for (let s = 0; s < sub; s++) {
      const t = s / sub, u = t * t * (3 - 2 * t);
      rings.push({ c: cr(k0.c, k1.c, k2.c, k3.c, t), rx: lerp(k1.rx, k2.rx, u), rz: lerp(k1.ry, k2.ry, u), bone: b(k1.bone), bone2: b(k2.bone), w2: k1.bone === k2.bone ? 0 : u, jitter: fur * 0.035 + ph.tailBush * 0.02 });
    }
  }
  const last = knots[knots.length - 1];
  rings.push({ c: last.c, rx: last.rx, rz: last.ry, bone: b(last.bone) });
  m.tube(rings, 14, { capStart: true, capEnd: true, ref: v3(0, 1, 0) });
  const bodyRings = rings.filter((g) => g.c.z > tail[3].z - 1 && (g.bone === b('hips') || g.bone === b('spine') || g.bone === b('chest') || g.bone2 === b('spine')));

  // ---- skull volumes: cranium, cheeks, chin on the jaw bone ----
  if (mel < 0.6) {
    const k = 1 - mel / 0.6, crW = hs * 1.08 * hw, crH = hs * (0.95 + 0.3 * mel) * (1 - 0.35 * flat);
    m.blob(Hc.clone().addScaledVector(up0, hs * (0.12 - 0.1 * flat)).addScaledVector(ax, -hs * 0.1), ax, hs * 1.7 * k, crW * (0.8 + 0.2 * k), crH * (0.8 + 0.2 * k), b('head'), 12, 6, { ref: v3(0, 1, 0) });
    if (ph.headWidth > 1.05) for (const s of [1, -1]) m.blob(Hc.clone().addScaledVector(side0, s * hs * 0.55).addScaledVector(up0, -hs * 0.2), v3(s * 0.3, -0.2, 1), hs * 1.1, hs * 0.45 * (ph.headWidth - 0.8), hs * 0.45, b('head'), 8, 4);
  }
  if (ph.beak < 0.6) m.blob(Hc.clone().addScaledVector(up0, -hs * 0.45).addScaledVector(ax, hs * 0.25 + ph.snoutLen * S * 0.3), ax, hs * 1.1 + ph.snoutLen * S * 0.9, snoutR * 0.75, hs * 0.28 * (1 - 0.4 * flat), b('jaw'), 8, 4, { ref: v3(0, 1, 0) });

  // ---- legs: paw / hoof / bird foot / flipper ----
  const legColor = footMode === 'talon' ? beakC : base;
  for (const L of LEGS) {
    if (L.front && wingMode) continue;
    const len = L.front ? LF : LH;
    if (len < 0.04 * S) continue;
    const J = legJ[L.n], rt = ph.legThick * S * Math.min(1, len / (0.3 * S) + 0.3);
    const fl = ph.fin, body = L.front ? 'chest' : 'hips';
    const prof = [1.7, 1.3, 0.85, 0.72, 0.6, 0.5 + fl * 0.3];
    const pts = [J[0], J[0].clone().lerp(J[1], 0.5), J[1], J[1].clone().lerp(J[2], 0.5), J[2], J[3]];
    const bn = [L.n + '0', L.n + '0', L.n + '1', L.n + '1', L.n + '2', L.n + '2'];
    const lr: Ring[] = pts.map((c, i) => ({
      c, rx: rt * prof[i] * (1 - 0.7 * fl), rz: rt * prof[i] * (1 + 1.8 * fl * Math.sin(Math.PI * (0.2 + i / 6))), bone: b(bn[i]),
      ...(i === 0 ? { bone2: b(body), w2: 0.4 } : i === 2 ? { bone2: b(L.n + '0'), w2: 0.4 } : i === 4 ? { bone2: b(L.n + '1'), w2: 0.4 } : {}), jitter: fur * 0.03,
    }));
    if (fl > 0.4) lr.push({ c: J[3].clone().add(J[3].clone().sub(J[2]).multiplyScalar(0.6)), rx: 0.004 * S, rz: rt * 0.6 * fl, bone: b(L.n + '2') });
    m.set(footMode === 'talon' ? { color: legColor, jitter: 0.06, metal: 0.2 } : { color: base, ...skin });
    m.tube(lr, 8, { capEnd: true, ref: v3(0, 0, 1) });
    const fb = b(L.n + '2'), ft = J[3];
    if (fl > 0.5) { /* flipper: no foot */ } else if (footMode === 'talon') {
      m.set({ color: legColor.clone().multiplyScalar(0.9), jitter: 0.05 });
      const tl = Math.max(0.05 * S, len * 0.14);
      for (const a of [-0.45, 0, 0.45]) m.spike(ft.clone(), v3(Math.sin(a), -0.1, Math.cos(a)), tl, rt * 0.7, fb, { segs: 4, curl: v3(0, -0.4, 0) });
      m.spike(ft.clone(), v3(0, -0.1, -1), tl * 0.5, rt * 0.6, fb, { segs: 4 });
    } else if (footMode === 'hoof') {
      m.set({ color: 0x15120f, metal: 0.4, jitter: 0.05 });
      const hr = rt * 0.75;
      m.tube([{ c: ft.clone().add(v3(0, hr * 0.9, 0)), rx: hr * 0.85, rz: hr * 0.9, bone: fb }, { c: ft.clone().add(v3(0, -hr * 0.2, hr * 0.15)), rx: hr * 1.05, rz: hr * 1.15, bone: fb }], 8, { capEnd: true });
    } else if (pawR > 0.008 * S) {
      m.set({ color: base, ...skin });
      m.blob(ft.clone().add(v3(0, pawR * 0.1, pawR * 0.5)), v3(0, 0, 1), pawR * 2.6, pawR * 0.95, pawR * 0.6, fb, 7, 4, { ref: v3(0, 1, 0) });
      if (ph.paw > 0.07) for (let k = 0; k < 4; k++) m.blob(ft.clone().add(v3((k - 1.5) * pawR * 0.5, -pawR * 0.05, pawR * 1.55)), v3(0, 0, 1), pawR * 0.8, pawR * 0.28, pawR * 0.3, fb, 5, 3);
    }
  }

  // ---- wings: feathered (stork, owl) ↔ membrane (bat); built spread, folded by the rig ----
  if (wingMode && span > 0.03 * S) {
    for (const s of [1, -1]) {
      const L = s > 0 ? 'FL' : 'FR', J = legJ[L];
      const N = detail >= 1 ? 10 : 6, mem = ph.membrane;
      const st2 = (t: number) => { const sg = Math.min(2, Math.floor(t * 3 + 1e-6)), u = Math.min(1, t * 3 - sg); return { p: J[sg].clone().lerp(J[sg + 1], u), bone: b(L + sg) }; };
      const rows: { p: V3; bone: number; t: number; row: number }[][] = [];
      for (let k = 0; k <= N; k++) {
        const t = k / N, { p, bone } = st2(t);
        const cf = span * (0.42 - 0.12 * t) * (t < 0.8 ? 1 : sstep(1.08, 0.8, t) * 0.7 + 0.3);
        const cm = span * 0.6 * (1 - 0.5 * t) * (t > 0.3 ? 1 - 0.32 * Math.abs(Math.sin(Math.PI * (t - 0.3) / 0.7 * 3)) : 1);
        const c = lerp(cf, cm, mem);
        rows.push([0, 0.45, 1].map((row) => ({ p: p.clone().add(v3(0, (row === 0.45 ? 0.025 : -0.015 * row) * S * (1 - t * 0.5), -c * row)), bone, t, row })));
      }
      const vc = (q: { p: V3; bone: number; t: number; row: number }) => {
        const v = m.vtx(q.p, q.bone, 0.75 + 0.25 * (1 - q.row));
        v.col = new THREE.Color(); coat(q.p, v.col);
        v.col.lerp(ink, ph.wingTip * sstep(0.45, 0.75, Math.max(q.t, q.row * 0.75)) * (1 - mem));
        v.col.multiplyScalar(1 - 0.4 * mem);
        return v;
      };
      m.set({ color: base, jitter: 0.06 + 0.08 * (1 - mem) });
      for (let k = 0; k < N; k++) for (let j = 0; j < 2; j++) m.quad(vc(rows[k][j]), vc(rows[k + 1][j]), vc(rows[k + 1][j + 1]), vc(rows[k][j + 1]));
      m.set({ color: base, ...skin, paint: undefined });
      m.tube([0, 0.33, 0.63, 1].map((t, i) => ({ c: st2(t).p, rx: 0.02 * S * (1 - 0.6 * t), rz: 0.025 * S * (1 - 0.6 * t), bone: b(L + Math.min(2, i)) })), 6, { capEnd: true, ref: v3(0, 1, 0) });
      if (mem < 0.5) { // primary feathers fanning from the hand
        m.set({ color: base.clone().lerp(ink, ph.wingTip * 0.9), jitter: 0.1 });
        for (let f = 0; f < 6; f++) {
          const t = 0.62 + f * 0.075, { p, bone } = st2(Math.min(1, t));
          const dir = v3(s * (0.3 + f * 0.13), -0.03, -1).normalize(), fl2 = span * (0.38 + f * 0.03);
          m.tube([{ c: p.clone(), rx: span * 0.05, rz: 0.004 * S, bone }, { c: p.clone().addScaledVector(dir, fl2 * 0.6), rx: span * 0.045, rz: 0.003 * S, bone }, { c: p.clone().addScaledVector(dir, fl2), rx: span * 0.008, rz: 0.002 * S, bone }], 4, { ref: v3(0, 1, 0) });
        }
      } else { // finger bones through the membrane
        m.set({ color: ink.clone().lerp(base, 0.3), jitter: 0.04 });
        for (const t of [0.48, 0.7, 0.9]) { const p0 = J[2], p1 = rows[Math.round(t * N)][2].p; m.spike(p0.clone(), p1.clone().sub(p0), p1.distanceTo(p0), 0.007 * S, b(L + '2'), { segs: 4 }); }
      }
    }
  } else if (ph.wings > 0.15) { // vestigial feather tufts on the shoulders
    m.set({ color: base.clone().lerp(cream, 0.3), jitter: 0.15 });
    for (const s of [1, -1]) for (let f = 0; f < 4; f++) m.spike(shC.clone().add(v3(s * chest * 0.8, chest * depth * 0.4, -f * 0.03 * S)), v3(s * 0.5, 0.2, -1), ph.wings * 0.25 * S, 0.015 * S, b('chest'), { segs: 3 });
  }

  // ---- ears: upright leaves or hanging flaps, darker tips ----
  if (ph.earLen > 0.015) {
    for (const s of [1, -1]) {
      const eb = b(s > 0 ? 'earL' : 'earR'), base0 = earBase(s), up = ph.earUp, droop = up < 0.45;
      const dir = droop ? v3(s * (0.3 + up * 0.8), -0.75 + up, -0.45).normalize() : v3(s * (0.2 + (1 - up) * 0.9), up - (1 - up) * 0.35, -0.25).normalize();
      const EL = ph.earLen * S, EW = Math.max(ph.earWidth * S, 0.01 * S);
      const er: Ring[] = [], ir: Ring[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        const pointed = Math.pow(Math.sin(Math.PI * (0.18 + 0.8 * t)), 0.7), round = Math.sqrt(Math.max(0, 1 - Math.pow(t, 3))) * (0.75 + 0.25 * (1 - t));
        const w = EW * (pointed * (1 - ph.earRound) + round * ph.earRound) + 0.002 * S;
        const c = base0.clone().addScaledVector(dir, EL * t).add(v3(0, 0, -Math.sin(t * 3) * 0.02 * S));
        er.push({ c, rx: w, rz: w * 0.22, bone: eb });
        ir.push({ c: c.clone().add(droop ? v3(-s * w * 0.18, 0, 0) : v3(0, 0, w * 0.2)), rx: w * 0.7, rz: w * 0.08, bone: eb });
      }
      const eb0 = base0.clone(), ref = droop ? v3(1, 0, 0) : v3(0, 0, 1);
      m.set({ ...skin, color: base, paint: (p, c, out, t) => { paint(p, c, out, t); out.lerp(ink, sstep(0.35, 0.95, p.distanceTo(eb0) / EL) * ph.earTip); } });
      m.tube(er, 7, { capStart: true, capEnd: true, ref });
      m.set({ color: new THREE.Color(0x4a2a2a).lerp(base, 0.35), jitter: 0.05 });
      m.tube(ir, 6, { capEnd: true, ref });
    }
  }
  // ---- eyes, nostril, fangs, teeth ----
  const ef = ph.eyeFront, eyeR = hs * 0.13 * ph.eyeSize, glow = ph.glow;
  const eyePos = (s: number) => Hc.clone().addScaledVector(ax, hs * (0.38 + 0.4 * ef)).addScaledVector(side0, s * hs * 0.74 * (1 - 0.5 * ef) * (0.75 + 0.25 * hw)).addScaledVector(up0, hs * (0.22 + 0.1 * mel + 0.1 * flat));
  for (const s of [1, -1]) {
    const iris = new THREE.Color(0x0b0a08).lerp(new THREE.Color(0xd49a22), ph.eyeAmber);
    const eAx = ax.clone().lerp(side0.clone().multiplyScalar(s), 0.5 * (1 - ef)).normalize();
    m.set({ color: glow > 0.5 ? new THREE.Color(0xffa030) : iris, emit: glow > 0.5 ? 1 : ph.eyeAmber * 0.25, metal: glow > 0.5 ? 0 : 1, jitter: 0.02 });
    m.blob(eyePos(s), eAx, eyeR * (1.6 - 0.8 * ef), eyeR, eyeR * 0.9, b('head'), 7, 4);
    if (ph.eyeAmber > 0.3 && glow < 0.5) { m.set({ color: 0x050403, metal: 1, jitter: 0 }); m.blob(eyePos(s).addScaledVector(eAx, eyeR * 0.5), eAx, eyeR * 0.6, eyeR * 0.45, eyeR * 0.45, b('head'), 5, 3); }
  }
  if (ph.beak < 0.5 && ph.trunk < 0.3) { m.set({ color: 0x14100e, metal: 0.6, jitter: 0.04 }); m.blob(st.clone().addScaledVector(up0, tipR * 0.35), side0, tipR * 1.6, tipR * 0.5, tipR * 0.45, b('head'), 5, 3); }
  if (ph.fangs > 0.15) {
    m.set({ color: 0xcfc4a8, jitter: 0.05 });
    for (const s of [1, -1]) m.spike(sb.clone().addScaledVector(side0, s * snoutR * 0.45).addScaledVector(up0, -snoutR * 0.55).addScaledVector(ax, hs * 0.1), v3(0, -1, 0.15), ph.fangs * hs * 0.55, hs * 0.07, b('head'), { segs: 4 });
  }
  if (ph.teeth > 0.1 && ph.snoutLen > 0.05) {
    m.set({ color: 0xd8ceb0, jitter: 0.08 });
    const nT = Math.min(12, 4 + Math.round(ph.snoutLen * S / (0.035 * S)));
    for (let i = 0; i < nT; i++) for (const s of [1, -1]) {
      const t = 0.05 + 0.9 * (i / (nT - 1)), rr = lerp(snoutR, tipR, t) * 0.85;
      const p = sb.clone().lerp(st, t).addScaledVector(side0, s * rr).addScaledVector(up0, -rr * 0.45 * (1 - 0.5 * flat));
      m.spike(p, v3(s * 0.15, -1, 0.1), ph.teeth * 0.035 * S * (0.7 + 0.5 * r.next()), 0.007 * S, b(i % 2 ? 'head' : 'jaw'), { segs: 3 });
    }
  }
  // ---- trunk, tusks, nose horn ----
  if (ph.trunk > 0.05) {
    m.set({ color: base, ...skin });
    m.tube(trunkPts.map((c, i) => ({ c, rx: lerp(snoutR * 0.7, 0.018 * S, i / 5), rz: lerp(snoutR * 0.6, 0.016 * S, i / 5), bone: b(i < 3 ? 'trunk0' : 'trunk1'), ...(i === 3 ? { bone2: b('trunk0'), w2: 0.4 } : {}), jitter: 0.03 })), 9, { capEnd: true, ref: v3(0, 1, 0) });
  }
  if (ph.tusks > 0.05) {
    m.set({ color: 0xd8cdb0, jitter: 0.05, metal: 0.3 });
    for (const s of [1, -1]) m.spike(sb.clone().addScaledVector(side0, s * snoutR * 0.65).addScaledVector(up0, -snoutR * 0.5), v3(s * 0.2, -0.7, 1), ph.tusks * 0.55 * S, ph.tusks * 0.045 * S, b('head'), { curl: v3(s * 0.2, 1.6, 0.3), rings: 6, segs: 6 });
  }
  if (ph.noseHorn > 0.05) {
    m.set({ color: 0x5c564c, jitter: 0.1 });
    m.spike(sb.clone().lerp(st, 0.65).addScaledVector(up0, snoutR * 0.55), v3(0, 1, 0.45), ph.noseHorn * 0.36 * S, ph.noseHorn * 0.07 * S, b('head'), { curl: v3(0, 0, -1.1), rings: 5, segs: 7 });
    m.spike(sb.clone().lerp(st, 0.15).addScaledVector(up0, snoutR * 0.75), v3(0, 1, 0.2), ph.noseHorn * 0.15 * S, ph.noseHorn * 0.045 * S, b('head'), { curl: v3(0, 0, -0.6), segs: 6 });
  }
  // ---- cheek ruff, horns, antlers ----
  if (ph.ruff > 0.05) {
    m.set({ color: cream.clone().lerp(base, 0.25), jitter: 0.15 });
    for (const s of [1, -1]) for (let k = 0; k < 4; k++) {
      const p0 = Hc.clone().addScaledVector(side0, s * hs * 0.8 * hw).addScaledVector(up0, -hs * (0.05 + k * 0.14)).addScaledVector(ax, -hs * 0.15 * k);
      m.spike(p0, v3(s * 0.9, -0.25 - 0.2 * k, -0.6), ph.ruff * hs * (0.75 - k * 0.1), hs * 0.12, b('head'), { segs: 4, curl: v3(0, -0.4, -0.3) });
    }
  }
  if (ph.horns > 0.02) {
    m.set({ color: 0x7d735f, wear: 0.3, jitter: 0.12 });
    const HLn = ph.hornLen * S * ph.horns, c = ph.hornCurl, spr = ph.hornSpread;
    for (const s of [1, -1]) {
      const p0 = Hc.clone().addScaledVector(side0, s * hs * (0.38 + 0.25 * spr) * hw).addScaledVector(up0, hs * (0.72 - 0.2 * spr)).addScaledVector(ax, hs * 0.1);
      const dir = v3(s * (0.35 + spr * 1.1), 1 - spr * 0.75, -0.35 + 0.35 * spr);
      const curl = c >= 0 ? v3(s * 0.4 * c, -0.9 * c, -0.7 * c) : v3(-s * 0.9, 1.1, 0.7).multiplyScalar(-c);
      m.spike(p0, dir, HLn, hs * 0.2 * Math.sqrt(ph.horns) * (1 + 0.4 * spr), b('head'), { curl, rings: 7, segs: 6 });
    }
  }
  if (ph.antlers > 0.1) {
    m.set({ color: 0x6e5a44, jitter: 0.1 });
    const keep = m.r;
    for (const s of [1, -1]) {
      m.r = rng(seed * 3 + 7);
      m.branch(Hc.clone().addScaledVector(side0, s * hs * 0.35).addScaledVector(up0, hs * 0.85), v3(s * 0.55, 1, -0.35), ph.antlers * 0.22 * S, 0.022 * S, ph.antlers > 0.6 ? 3 : ph.antlers > 0.3 ? 2 : 1, b('head'), 0.6);
    }
    m.r = keep;
  }
  // ---- mane, spikes, scutes, fur tufts (placed on the real body rings) ----
  if (ph.mane > 0.02) {
    m.set({ color: base.clone().multiplyScalar(0.35), jitter: 0.2 });
    const tufts = Math.round(14 * Math.min(1, detail + 0.2));
    for (let i = 0; i < tufts; i++) {
      const t = i / (tufts - 1), sd = (i % 3) - 1;
      const c = nb.clone().lerp(ne, t).add(v3(sd * ng * 0.7, ng * (sd === 0 ? 0.95 : 0.4), 0));
      m.spike(c, v3(sd * 0.8, sd === 0 ? 0.7 : -0.2, -1), ph.mane * (0.12 + 0.08 * r.next()) * S, ng * 0.35 + 0.01 * S, b(t < 0.5 ? 'neck' : 'neck2'), { curl: v3(0, -0.8, 0), segs: 4 });
    }
    if (ph.beak < 0.5) m.spike(sb.clone().addScaledVector(up0, -snoutR * 0.8), v3(0, -1, -0.3), ph.mane * 0.14 * S, snoutR * 0.35, b('jaw'), { segs: 5 });
  }
  const topOf = (g: Ring) => g.c.clone().add(v3(0, g.rz * 0.95, 0));
  if (ph.spikes > 0.02) {
    m.set({ color: 0x3b3530, wear: 0.2, jitter: 0.1 });
    bodyRings.filter((_, i) => i % 3 === 0).forEach((g, i, arr) => m.spike(topOf(g), v3(0, 1, -0.6), ph.spikes * (0.06 + 0.07 * Math.sin(Math.PI * i / arr.length)) * S, 0.022 * S, g.bone, { curl: v3(0, 0, -0.6) }));
  }
  if (ph.scutes > 0.05) {
    m.set({ color: base.clone().multiplyScalar(0.6), metal: 0.3, jitter: 0.12 });
    rings.filter((g, i) => i % 2 === 0 && g.c.z < shC.z + chest * 0.3 && g.c.z > tail[3].z - 1).forEach((g) => {
      const tailR = g.bone >= b('tail0') && g.bone <= b('tail3');
      for (const x of tailR ? [0] : [-0.28, 0.28]) m.blob(topOf(g).add(v3(x * g.rx, 0, 0)), v3(0, 0.3, -1), ph.scutes * 0.05 * S, ph.scutes * 0.018 * S, ph.scutes * 0.02 * S * (tailR ? 1.4 : 1), g.bone, 4, 3);
    });
  }
  if (fur > 0.75 && detail >= 0.7) {
    m.set({ color: base.clone().multiplyScalar(0.8), jitter: 0.2 });
    rings.filter((_, i) => i % 3 === 1).forEach((g) => { if (g.rx > 0.03 * S && g.bone !== b('head')) m.spike(topOf(g), v3(r.range(-0.4, 0.4), 0.5, -1), (fur - 0.7) * 0.12 * S, g.rx * 0.18, g.bone, { segs: 3 }); });
  }
  // ---- shell (dome over the back, seams from cellular noise) ----
  if (ph.shell > 0.05) {
    const shs = ph.shell, W = Math.max(chest, hip, waist) * 1.35 * shs, H = Math.max(chest, hip, waist) * depth * 1.25 * shs;
    const shellCol = rear.clone().lerp(new THREE.Color(0.35, 0.3, 0.14), 0.4);
    m.set({ color: shellCol, metal: 0.35, jitter: 0.06, paint: (p, _c, out) => { out.copy(shellCol); const [f1, f2] = cells(p.x * 9 / S, p.y * 9 / S, p.z * 9 / S, 3); out.multiplyScalar(0.55 + 0.45 * sstep(0.04, 0.12, f2 - f1) + 0.2 * f1); } });
    const sr: Ring[] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8 * 2 - 1, f = (u + 1) / 2, e = Math.sqrt(Math.max(0, 1 - u * u * 0.96));
      const c = hipC.clone().addScaledVector(D, -hip * 0.8).lerp(shC.clone().addScaledVector(D, chest * 0.45), f).add(v3(0, -H * 0.25, 0));
      sr.push({ c, rx: W * e + 0.01 * S, rz: H * e + 0.005 * S, bone: b(f < 0.35 ? 'hips' : f < 0.7 ? 'spine' : 'chest'), jitter: 0.02 });
    }
    m.tube(sr, 16, { arc: [-0.12, Math.PI + 0.12], ref: v3(0, 1, 0) });
  }
  // ---- fins, fluke, caudal fin, tail feathers, puff ----
  m.set({ color: base.clone().multiplyScalar(0.85), ...skin, paint: undefined });
  if (ph.dorsal > 0.02) {
    const c = along(0.45), top = c.clone().add(v3(0, waist * depth * 0.9, 0)), Dd = ph.dorsal * S;
    m.tube([{ c: top, rx: 0.012 * S, rz: Dd * 0.55, bone: b('spine') }, { c: top.clone().add(v3(0, Dd * 0.5, -Dd * 0.3)), rx: 0.008 * S, rz: Dd * 0.3, bone: b('spine') }, { c: top.clone().add(v3(0, Dd, -Dd * 0.75)), rx: 0.003 * S, rz: Dd * 0.04, bone: b('spine') }], 6, { capEnd: true, ref: v3(0, 0, 1) });
  }
  const tp = tail[3], tb3 = b('tail3');
  if (ph.fluke > 0.02) {
    const W = ph.fluke * S;
    m.tube([[-1, 0.55, 0.05, 0.004], [-0.5, 0.22, 0.28, 0.01], [0, 0.05, 0.32, 0.02], [0.5, 0.22, 0.28, 0.01], [1, 0.55, 0.05, 0.004]].map(([x, z, rx, rz]) => ({ c: tp.clone().add(v3(x * W, 0, -z * W)), rx: W * rx, rz: rz * S, bone: tb3 })), 6, { capStart: true, capEnd: true, ref: v3(0, 1, 0) });
  }
  if (ph.caudal > 0.02) {
    const W = ph.caudal * S;
    m.tube([[-0.6, 0.35, 0.05], [-0.3, 0.12, 0.25], [0, 0.02, 0.3], [0.5, 0.3, 0.25], [1, 0.75, 0.05]].map(([y, z, ch]) => ({ c: tp.clone().add(v3(0, y * W, -z * W)), rx: 0.008 * S, rz: W * ch, bone: tb3 })), 6, { capStart: true, capEnd: true, ref: v3(0, 0, 1) });
  }
  if (ph.tailFeathers > 0.05) {
    m.set({ color: rear.clone().lerp(ink, ph.wingTip * 0.6), jitter: 0.1 });
    const Dt = tail[1].clone().sub(tail[0]).normalize();
    for (let f = -3; f <= 3; f++) {
      const dir = Dt.clone().add(v3(f * 0.13, 0, 0)).normalize(), fl2 = ph.tailFeathers * 0.32 * S * (1 - Math.abs(f) * 0.06);
      m.tube([{ c: tail[0].clone(), rx: 0.02 * S, rz: 0.004 * S, bone: b('tail0') }, { c: tail[0].clone().addScaledVector(dir, fl2), rx: 0.03 * S * ph.tailFeathers, rz: 0.003 * S, bone: b('tail1') }], 4, { capEnd: true, ref: v3(0, 1, 0) });
    }
  }
  if (ph.puff > 0.01) {
    m.set({ color: cream.clone().lerp(base, ph.tailTip > 0.5 ? 0 : 0.2), jitter: 0.2 });
    m.blob(tp, v3(0, 1, -0.3), ph.puff * S * 2, ph.puff * S, ph.puff * S, tb3, 8, 5, { jitter: 0.25 });
  }

  const mesh = assemble(rig, m.build(), mat);
  const footprint = Math.max(BL + TL * 0.6 + hs * 2, 0.4, span * 1.4 * ph.wingSpread);

  // ================= procedural motion: gait weights from the genes =================
  const flyW = wingMode ? wingF * sstep(0.35, 0.8, ph.wingSpan) * (1 - sstep(0.45, 0.85, ph.hindLeg)) : 0;
  const bipW = bip * legPres * (1 - flyW);
  const hopW = sstep(0.45, 0.8, ph.crouch) * legPres * (ph.hindLeg > ph.frontLeg ? 1 : 0.3) * (1 - bip) * (1 - flyW);
  const trotW = Math.max(0, legPres * (1 - bip) * (1 - flyW) - hopW);
  const swimW = (1 - legPres) * (1 - flyW);
  const rate = 1 / Math.sqrt(S);
  const lookAmp = 0.3 + ef * 0.9;
  const fwdLegs = LEGS.filter((L) => !(L.front && wingMode));
  const wingPose = (fold: number, flap = 0, p = 0): Pose => {
    if (!wingMode) return {};
    const o: Pose = {};
    for (const L of LEGS.filter((l) => l.front)) {
      const s = L.side;
      o[L.n + '0'] = [-1.45 * fold, s * 1.3 * fold, s * (-0.08 * fold + flap * Math.sin(p))]; // roll the wing plane vertical, sweep it back
      o[L.n + '1'] = [0, -s * 0.15 * fold, s * flap * 0.45 * Math.sin(p - 0.7)];
      o[L.n + '2'] = [0, s * 0.1 * fold, s * flap * 0.35 * Math.sin(p - 1.3)];
    }
    return o;
  };
  const tailWave = (t: number, amp: number, lag = 0.7): Pose => {
    const o: Pose = {};
    ['tail0', 'tail1', 'tail2', 'tail3'].forEach((k, i) => (o[k] = [0.08 * Math.sin(t * 0.9 - i), amp * Math.sin(t * 1.4 - i * lag) * (0.5 + i * 0.25), 0]));
    return o;
  };
  const swim = (p: number, amp: number): Pose => {
    const o: Pose = {};
    CHAIN.forEach((k, i) => (o[k] = [amp * [0.04, 0.05, 0.05, 0.06, 0.08, 0.1, 0.18, 0.25, 0.3, 0.35][i] * Math.sin(p - i * 0.7) * (i < 6 ? -1 : 1), 0, 0]));
    for (const L of fwdLegs) o[L.n + '0'] = [0.1 * Math.sin(p), 0, L.side * (0.25 + 0.3 * Math.sin(p + 1)) * amp];
    return o;
  };
  const trot = (p: number): { pose: Pose; hip: V3 } => {
    const o: Pose = {};
    for (const L of fwdLegs) {
      const s = Math.sin(p + L.ph), c = Math.max(0, Math.cos(p + L.ph));
      o[L.n + '0'] = [-0.45 * s * (1 - 0.5 * ph.splay), ph.splay * 0.4 * s * L.side, 0];
      o[L.n + '1'] = [L.front ? 0.8 * c : 0.5 * c, 0, 0];
      o[L.n + '2'] = [L.front ? 0.4 * c : -0.6 * c, 0, 0];
    }
    o.hips = [0, 0.05 * Math.sin(p) + ph.splay * 0.15 * Math.sin(p), 0.04 * Math.sin(p)]; o.spine = [0, -0.05 * Math.sin(p) - ph.splay * 0.15 * Math.sin(p), 0];
    o.neck = [0.05, 0.04 * Math.sin(p), 0]; o.head = [0.03 * Math.cos(2 * p), -0.06 * Math.sin(p), 0];
    o.earL = [-0.15, 0, 0]; o.earR = [-0.15, 0, 0];
    return { pose: addPose(o, tailWave(p, 0.25 + ph.splay * 0.3)), hip: v3(0, -0.012 * S * Math.abs(Math.cos(2 * p)), 0) };
  };
  const hop = (p: number): { pose: Pose; hip: V3 } => {
    const q = Math.max(0, Math.sin(p)), g = Math.max(0, -Math.sin(p));
    const o: Pose = { hips: [-0.25 * Math.cos(p), 0, 0], spine: [0.1 * g, 0, 0], neck: [0.15 * q, 0, 0], head: [-0.1 * q, 0, 0], earL: [-0.6 * q, 0, 0], earR: [-0.6 * q, 0, 0] };
    for (const L of fwdLegs) {
      if (L.front) { o[L.n + '0'] = [-0.6 * q + 0.2 * g, 0, 0]; o[L.n + '1'] = [0.3 * g, 0, 0]; }
      else { o[L.n + '0'] = [0.7 * q - 0.2 * g, 0, 0]; o[L.n + '1'] = [0.3 * q, 0, 0]; o[L.n + '2'] = [0.9 * q, 0, 0]; }
    }
    return { pose: addPose(o, tailWave(p, 0.1)), hip: v3(0, 0.25 * LH * q, 0) };
  };
  const walk2 = (p: number): { pose: Pose; hip: V3 } => { // biped stride + neck pumping
    const o: Pose = {};
    for (const L of LEGS.filter((l) => !l.front)) {
      const s = Math.sin(p + L.ph), c = Math.max(0, Math.cos(p + L.ph));
      o[L.n + '0'] = [-0.5 * s, 0, 0]; o[L.n + '1'] = [0.85 * c, 0, 0]; o[L.n + '2'] = [-0.7 * c, 0, 0];
    }
    o.hips = [0, 0.06 * Math.sin(p), 0.06 * Math.sin(p)];
    o.neck = [0.12 * Math.sin(2 * p), 0, 0]; o.neck2 = [0.08 * Math.sin(2 * p - 0.5), 0, 0]; o.head = [-0.15 * Math.sin(2 * p - 0.8), 0, 0];
    return { pose: addPose(o, tailWave(p, 0.15)), hip: v3(0.015 * S * Math.sin(p), -0.015 * S * Math.abs(Math.cos(p)), 0) };
  };
  const flyP = (p: number): { pose: Pose; hip: V3 } => {
    const o: Pose = addPose(wingPose(0, 0.85, p), { spine: [0.05 * Math.sin(p), 0, 0], head: [-0.05 * Math.sin(p), 0, 0], neck: [-0.1, 0, 0] });
    for (const L of LEGS.filter((l) => !l.front)) { o[L.n + '0'] = [0.9, 0, 0]; o[L.n + '1'] = [0.6, 0, 0]; o[L.n + '2'] = [0.8, 0, 0]; }
    return { pose: o, hip: v3(0, S * 0.55 + 0.05 * S * Math.sin(p + 1.5), 0) };
  };
  const idle = (t: number): { pose: Pose; hip: V3 } => {
    const br = Math.sin(t * 2.4 * rate);
    const tw = (k: number) => Math.pow(Math.max(0, tnoise(t * 1.7, k)), 4) * 1.5;
    const ls = Math.sin(t * 0.6) * bip;
    let o: Pose = {
      spine: [0.015 * br, 0, 0], chest: [-0.02 * br, 0, 0],
      neck: [0.08 * tnoise(t * 0.35, 2), 0.25 * tnoise(t * 0.3, 3), 0],
      head: [0.1 * tnoise(t * 0.45, 4), lookAmp * tnoise(t * 0.3, 5), 0.1 * tnoise(t * 0.4, 6)],
      earL: [-tw(7) * 0.4, 0, tw(7) * 0.5], earR: [-tw(8) * 0.4, 0, -tw(8) * 0.5],
      trunk0: [0.15 * Math.sin(t * 0.9), 0.2 * Math.sin(t * 0.7), 0], trunk1: [0.25 * Math.sin(t * 0.9 - 0.8), 0.2 * Math.sin(t * 0.7 - 0.9), 0],
      hips: [0, 0, 0.03 * ls], HL0: [0, 0, -0.03 * ls], HR0: [0, 0, -0.03 * ls],
    };
    o = addPose(o, tailWave(t * rate, 0.3, 0.8));
    o = addPose(o, wingPose(1 - ph.wingSpread));
    o = addPose(o, swim(t * 1.6 * rate, 0.35), swimW);
    return { pose: o, hip: v3(0.01 * S * ls, 0.004 * S * br + swimW * 0.03 * S * Math.sin(t * 1.6 * rate), 0) };
  };

  const pose = (anim: string, t: number) => {
    if (anim === 'move') {
      const tr = trot(t * Math.PI * 2 * 1.5 * rate), hp = hop(t * Math.PI * 2 * 1.2 * rate), w2 = walk2(t * Math.PI * 2 * 1.1 * rate), fl = flyP(t * Math.PI * 2 * 2.4 * rate);
      const sw = swim(t * Math.PI * 2 * 0.8 * rate, 1);
      let o: Pose = {};
      o = addPose(o, tr.pose, trotW); o = addPose(o, hp.pose, hopW); o = addPose(o, w2.pose, bipW); o = addPose(o, sw, swimW); o = addPose(o, fl.pose, flyW);
      if (flyW < 0.5) o = addPose(o, wingPose(1 - ph.wingSpread * 0.5, 0.08, t * 6), 1 - flyW);
      const hipO = tr.hip.multiplyScalar(trotW).add(hp.hip.multiplyScalar(hopW)).add(w2.hip.multiplyScalar(bipW)).add(fl.hip.multiplyScalar(flyW)).add(v3(0, 0.04 * S * Math.sin(t * 5 * rate) * swimW, 0));
      return { pose: o, hip: hipO, glow: 0, wind: 1 };
    }
    const base2 = idle(t);
    if (anim === 'call') {
      const u = (t % 3.6) / 3.6;
      const call: Pose = addPose({ neck: [-0.4, 0, 0], neck2: [-0.2, 0, 0], head: [-0.45, 0, 0], jaw: [0.55, 0, 0], chest: [-0.12, 0, 0], spine: [-0.08, 0, 0], earL: [-0.7, 0, 0.3], earR: [-0.7, 0, -0.3], tail0: [0.4, 0, 0], tail1: [0.3, 0, 0], trunk0: [-1.1, 0, 0], trunk1: [-0.9, 0, 0] }, wingPose(0, 0.35, t * 5));
      const pz = keyed(u, [[0, base2.pose], [0.15, addPose(base2.pose, { neck: [0.3, 0, 0], head: [0.2, 0, 0] })], [0.3, call], [0.7, call], [1, base2.pose]]);
      return { pose: pz, hip: v3(0, u > 0.3 && u < 0.7 ? 0.02 * S : 0, 0), glow: u > 0.3 && u < 0.7 ? 1 : 0 };
    }
    return { ...base2, glow: 0 };
  };

  const eyeOff = eyePos(1).sub(hb);
  return {
    name, mesh, rig, chains: [], anims: ['idle', 'move', 'call'], height: Hc.y + hs, pose,
    lights: glow > 0.5 ? [{ bone: 'head', off: eyeOff, color: 0xffa030, size: hs * 0.9 }, { bone: 'head', off: eyeOff.clone().setX(-eyeOff.x), color: 0xffa030, size: hs * 0.9 }] : [],
    speed: (trotW * 1.2 + hopW + bipW * 0.8 + swimW * 0.9 + flyW * 1.5) * S, footprint,
  };
}
