// One shared quadruped/fish body plan driven entirely by a phenotype (see genome.ts).
// Body, neck, head and tail are ONE continuous tube (Catmull-Rom through anatomical knots), so mixed
// genes always melt into a single smooth creature. Legs morph from paws to flippers; ears, horns,
// fins, mane and spikes grow with their gene values. One skinned draw call per creature.
import * as THREE from 'three';
import { MeshBuilder, rng, v3, type Ring, type V3 } from './builder';
import { Rig, assemble, keyed, addPose, tnoise, type BoneDef, type Character, type Pose } from './rig';
import type { Pheno } from './genome';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const sstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const LEGS = [
  { n: 'FL', front: true, side: 1, ph: 0 }, { n: 'FR', front: true, side: -1, ph: Math.PI },
  { n: 'HL', front: false, side: 1, ph: Math.PI }, { n: 'HR', front: false, side: -1, ph: 0 },
];
const CHAIN = ['head', 'neck', 'chest', 'spine', 'hips', 'tail0', 'tail1', 'tail2', 'tail3'];

interface Knot { c: V3; rx: number; ry: number; bone: string }

export interface Creature extends Character { speed: number; footprint: number }

/** Leg polyline (relative to its hip/shoulder joint): upper, lower, foot. Fin genes splay + sweep it back. */
function legShape(len: number, crouch: number, front: boolean, fin: number, side: number) {
  const u = 0.42 * len, l = 0.38 * len, f = 0.2 * len * (front ? 1 : 1 + crouch * 1.3);
  const a = front ? [-0.1, 0.05, 0.3] : [0.15 + 0.5 * crouch, -(0.25 + 0.9 * crouch), 0.1 + 1.3 * crouch * crouch];
  const sweep = -fin * 1.0, splay = fin * 1.0 * side;
  const pts = [v3()];
  [u, l, f].forEach((s, i) => {
    const ang = a[i] * (1 - fin) + sweep;
    const d = v3(0, -Math.cos(ang), Math.sin(ang));
    const x = d.x * Math.cos(splay) - d.y * Math.sin(splay), y = d.x * Math.sin(splay) + d.y * Math.cos(splay);
    pts.push(pts[i].clone().add(v3(x, y, d.z).multiplyScalar(s)));
  });
  return { pts, reach: -Math.min(...pts.map((p) => p.y)) };
}

export function buildCreature(ph: Pheno, mat: THREE.Material, seed: number, name: string, detail = 1): Creature {
  const S = ph.size, BL = ph.bodyLen * S;
  const r = rng(seed);
  const hip = ph.hip * S, chest = ph.chest * S, waist = ph.waist * S, depth = ph.depth;
  const legPres = clamp01(Math.max(ph.frontLeg, ph.hindLeg) / 0.35);
  const pawR = ph.paw * S * 0.5 * (1 - ph.fin);
  const LH = ph.hindLeg * S, LF = ph.frontLeg * S;
  const hindL = legShape(LH, ph.crouch, false, ph.fin, 1), frontL = legShape(LF, 0, true, ph.fin, 1);
  const floatH = 0.42 * S * (1 - legPres) + 0.04 * S;
  const hipY = Math.max(hindL.reach + pawR * 0.5, floatH), shY = Math.max(frontL.reach + pawR * 0.5, floatH);
  const hipC = v3(0, hipY + hip * depth * 0.45, -BL * 0.42), shC = v3(0, shY + chest * depth * 0.45, BL * 0.38);
  const along = (f: number) => hipC.clone().lerp(shC, f).add(v3(0, Math.sin(Math.PI * f) * 0.03 * S, 0));

  // ---- anatomical knots: tail tip → rump → chest → neck → head → nose ----
  const TL = Math.max(ph.tailLen * S, 0.03 * S);
  const tb = hipC.clone().add(v3(0, hip * depth * 0.15, -hip * 0.85));
  const tail = [tb];
  let ang = 0;
  for (let k = 1; k <= 3; k++) {
    ang += ph.tailCurve * 0.55 - (k === 3 ? ph.tailHook * 1.5 : k === 2 ? ph.tailHook * 0.35 : 0);
    tail.push(tail[k - 1].clone().add(v3(0, -Math.sin(ang), -Math.cos(ang)).multiplyScalar(TL / 3)));
  }
  const tt = ph.tailThick * S;
  const nr = ph.neckRaise, n = v3(0, Math.sin(nr), Math.cos(nr));
  const NL = Math.max(ph.neckLen * S, 0.01 * S);
  const nb = shC.clone().addScaledVector(n, chest * 0.55);
  const hs = ph.headSize * S;
  const hw = ph.headWidth, mel = ph.melon;
  const ax = v3(0, Math.sin(nr) * 0.3 - 0.15, 1).normalize();
  const hb = nb.clone().addScaledVector(n, NL).addScaledVector(ax, hs * 0.3);
  const Hc = hb.clone().addScaledVector(ax, hs * 0.7);
  const sb = Hc.clone().addScaledVector(ax, hs * (0.5 + 0.25 * mel));
  const st = sb.clone().addScaledVector(ax, Math.max(ph.snoutLen * S, 0.012 * S));
  const snoutR = hs * 0.68 * (0.65 + 0.35 * hw) * (1 - 0.45 * mel), tipR = snoutR * (1 - ph.snoutTaper) * 0.8 + 0.008 * S;
  const ng = ph.neckGirth * S;
  const rawKnots: Knot[] = [
    { c: tail[3], rx: tt * 0.35 + 0.004 * S, ry: tt * 0.35 + 0.004 * S, bone: 'tail3' },
    { c: tail[2], rx: tt * 0.65, ry: tt * 0.7, bone: 'tail2' },
    { c: tail[1], rx: tt * 0.9, ry: tt * 0.95, bone: 'tail1' },
    { c: tb, rx: Math.max(tt, hip * 0.45), ry: Math.max(tt, hip * 0.45 * depth), bone: 'tail0' },
    { c: hipC.clone().add(v3(0, 0, -hip * 0.45)), rx: hip * 0.85, ry: hip * 0.85 * depth, bone: 'hips' },
    { c: hipC, rx: hip, ry: hip * depth, bone: 'hips' },
    { c: along(0.5), rx: waist, ry: waist * depth, bone: 'spine' },
    { c: along(0.8).add(v3(0, ph.shoulder * chest * 0.22, 0)), rx: chest, ry: chest * depth * (1.05 + 0.12 * ph.shoulder), bone: 'chest' },
    { c: shC, rx: chest * 0.9, ry: chest * depth * 0.95, bone: 'chest' },
    { c: nb, rx: Math.min(Math.max(ng * 1.05, hs * 0.8), chest * 0.86), ry: Math.min(Math.max(ng * 1.1, hs * 0.85), chest * depth * 0.9), bone: 'neck' },
    { c: nb.clone().addScaledVector(n, NL * 0.6), rx: Math.min(Math.max(ng, hs * 0.75), chest * 0.84), ry: Math.min(Math.max(ng, hs * 0.8), chest * depth * 0.88), bone: 'neck' },
    { c: hb.clone().add(v3(0, hs * 0.12 * mel, 0)), rx: Math.max(hs * 0.95 * hw, ng * 0.85), ry: Math.max(hs * (0.9 + 0.3 * mel), ng * 0.9), bone: 'head' },
    { c: Hc.clone().add(v3(0, hs * 0.18 * mel, 0)), rx: Math.max(hs * 1.02 * hw, ng * 0.62), ry: Math.max(hs * (0.92 + 0.35 * mel), ng * 0.7), bone: 'head' },
    { c: sb, rx: snoutR, ry: snoutR * 0.85, bone: 'head' },
    { c: sb.clone().lerp(st, 0.55), rx: (snoutR + tipR) / 2, ry: (snoutR + tipR) * 0.4, bone: 'head' },
    { c: st, rx: tipR, ry: tipR * 0.75, bone: 'head' },
  ];

  // drop knots that nearly coincide (short necks/snouts) – they would crease the surface
  const knots: Knot[] = [];
  for (const k of rawKnots) {
    const prev = knots[knots.length - 1];
    if (prev && k !== rawKnots[rawKnots.length - 1] && prev.c.distanceTo(k.c) < 0.05 * S) { prev.rx = Math.max(prev.rx, k.rx); prev.ry = Math.max(prev.ry, k.ry); continue; }
    knots.push({ ...k, c: k.c.clone() });
  }
  // ---- skeleton ----
  const earBase = (s: number) => Hc.clone().add(v3(s * hs * 0.5, hs * 0.62, -hs * 0.25));
  const defs: BoneDef[] = [
    { name: 'root', parent: null, pos: v3() },
    { name: 'hips', parent: 'root', pos: hipC, mass: 2 },
    { name: 'spine', parent: 'hips', pos: along(0.5), mass: 1.7 },
    { name: 'chest', parent: 'spine', pos: along(0.8), mass: 1.6 },
    { name: 'neck', parent: 'chest', pos: nb, mass: 1.3 },
    { name: 'head', parent: 'neck', pos: hb, mass: 1.1 },
    { name: 'tail0', parent: 'hips', pos: tail[0], mass: 0.8 },
    { name: 'tail1', parent: 'tail0', pos: tail[1], mass: 0.6 },
    { name: 'tail2', parent: 'tail1', pos: tail[2], mass: 0.5 },
    { name: 'tail3', parent: 'tail2', pos: tail[3], mass: 0.4 },
    { name: 'earL', parent: 'head', pos: earBase(1), mass: 0.35 },
    { name: 'earR', parent: 'head', pos: earBase(-1), mass: 0.35 },
  ];
  const legJ: Record<string, V3[]> = {};
  for (const L of LEGS) {
    const shape = L.front ? legShape(LF, 0, true, ph.fin, L.side) : legShape(LH, ph.crouch, false, ph.fin, L.side);
    const j0 = L.front ? v3(L.side * chest * 0.5, shY, shC.z - 0.03 * S) : v3(L.side * hip * 0.55, hipY, hipC.z + 0.02 * S);
    legJ[L.n] = shape.pts.map((p) => p.clone().add(j0));
    const parent = L.front ? 'chest' : 'hips';
    defs.push(
      { name: L.n + '0', parent, pos: legJ[L.n][0], mass: 1 },
      { name: L.n + '1', parent: L.n + '0', pos: legJ[L.n][1], mass: 0.8 },
      { name: L.n + '2', parent: L.n + '1', pos: legJ[L.n][2], mass: 0.6 },
    );
  }
  const rig = new Rig(defs);
  const b = (nm: string) => rig.i(nm);
  const m = new MeshBuilder(r, detail);

  // ---- colours: front/rear coat blended along the body, lighter belly, stripes, face mask, tail tip ----
  const front = new THREE.Color(ph.fr, ph.fg, ph.fb), rear = new THREE.Color(ph.rr, ph.rg, ph.rb);
  const base = front.clone().lerp(rear, 0.5);
  const cream = new THREE.Color(0.86, 0.82, 0.72), ink = new THREE.Color(0.045, 0.035, 0.03);
  const sPhase = r.range(0, 6.28), sf = ph.stripeFreq / S;
  const side0 = v3(1, 0, 0), up0 = new THREE.Vector3().crossVectors(ax, side0).normalize();
  const coat = (p: V3, out: THREE.Color) => out.copy(rear).lerp(front, sstep(hipC.z + BL * 0.1, shC.z - BL * 0.05, p.z));
  const paint = (p: V3, c: V3, out: THREE.Color, t: V3) => {
    const d = p.clone().sub(c), len = d.length() || 1;
    const bel = sstep(-0.05, -0.75, d.y / len);
    coat(p, out);
    const bc = out.clone().lerp(cream, 0.8);
    out.lerp(bc, bel * ph.belly);
    // stripes run across each limb/tube: coordinate along the local tangent, wobbled
    const u = p.dot(t) * sf + 0.9 * Math.sin(p.y * 9 / S + p.x * 7 / S) + 0.5 * Math.sin(p.z * 23 / S) + sPhase;
    const stripe = sstep(0.5, 0.78, Math.sin(u)) * ph.stripes * (1 - bel * 0.85);
    out.lerp(ink, stripe * 0.92);
    // face: pale muzzle, cheeks and brow spots
    const q = p.clone().sub(Hc);
    if (q.length() < hs * 2.4 + ph.snoutLen * S) {
      const fw = q.dot(ax), upq = q.dot(up0), sx = Math.abs(q.x);
      const muzzle = sstep(hs * 0.15, hs * 0.45, fw) * sstep(hs * 0.15, -hs * 0.1, upq);
      const cheek = sstep(hs * 0.5, hs * 0.85, sx) * sstep(hs * 0.05, -hs * 0.2, upq) * sstep(-hs * 0.7, -hs * 0.3, fw);
      const brow = sstep(hs * 0.22, hs * 0.36, upq) * sstep(0.15, 0.3, sx / hs) * sstep(0.7, 0.5, sx / hs) * sstep(0, hs * 0.2, fw);
      out.lerp(cream, Math.min(1, muzzle + cheek + brow) * ph.faceMask);
    }
    const tipD = p.distanceTo(tail[3]);
    out.lerp(ink, sstep(TL * 0.3, TL * 0.12, tipD) * ph.tailTip);
  };
  const fur = ph.fur, furJ = 0.05 + fur * 0.12, skin = { wear: 0, metal: 0.25 * (1 - fur), jitter: furJ, paint };
  m.set({ color: base, ...skin });

  // ---- body tube: Catmull-Rom through knots, skin weights blend between knot bones ----
  const step = 0.032 * S * (detail >= 1 ? 1 : 1.7); // fine rings along the body → crisp stripes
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
      rings.push({
        c: cr(k0.c, k1.c, k2.c, k3.c, t), rx: k1.rx + (k2.rx - k1.rx) * u, rz: k1.ry + (k2.ry - k1.ry) * u,
        bone: b(k1.bone), bone2: b(k2.bone), w2: k1.bone === k2.bone ? 0 : u, jitter: fur * 0.035,
      });
    }
  }
  const last = knots[knots.length - 1];
  rings.push({ c: last.c, rx: last.rx, rz: last.ry, bone: b(last.bone) });
  m.tube(rings, 12, { capStart: true, capEnd: true, ref: v3(0, 1, 0) });

  // ---- skull volumes: round cranium, cheeks and chin make the head read as a head, not a tube end ----
  if (mel < 0.6) {
    const k = 1 - mel / 0.6;
    const crW = hs * 1.08 * hw * (0.85 + 0.15 * k), crH = hs * (0.95 + 0.3 * mel);
    m.blob(Hc.clone().addScaledVector(up0, hs * (0.12 + 0.15 * mel)).addScaledVector(ax, -hs * 0.1), ax, hs * 1.7 * k, crW * (0.8 + 0.2 * k), crH * (0.8 + 0.2 * k), b('head'), 12, 6, { ref: v3(0, 1, 0) });
    m.blob(Hc.clone().addScaledVector(up0, -hs * 0.45).addScaledVector(ax, hs * 0.25), ax, hs * (1.1 + ph.snoutLen * 2), snoutR * 0.75, hs * 0.3, b('head'), 8, 4, { ref: v3(0, 1, 0) });
    if (ph.headWidth > 1.05) for (const s of [1, -1]) m.blob(Hc.clone().addScaledVector(side0, s * hs * 0.55).addScaledVector(up0, -hs * 0.2), v3(s * 0.3, -0.2, 1), hs * 1.1, hs * 0.45 * (ph.headWidth - 0.8), hs * 0.45, b('head'), 8, 4);
  }
  // ---- legs: paw ↔ flipper ----
  for (const L of LEGS) {
    const len = L.front ? LF : LH;
    if (len < 0.04 * S) continue;
    const J = legJ[L.n], rt = ph.legThick * S * Math.min(1, len / (0.3 * S) + 0.3);
    const fl = ph.fin, body = L.front ? 'chest' : 'hips';
    const prof = [1.6, 1.25, 0.85, 0.72, 0.6, 0.5 + fl * 0.3];
    const pts = [J[0], J[0].clone().lerp(J[1], 0.5), J[1], J[1].clone().lerp(J[2], 0.5), J[2], J[3]];
    const bn = [L.n + '0', L.n + '0', L.n + '1', L.n + '1', L.n + '2', L.n + '2'];
    const lr: Ring[] = pts.map((c, i) => ({
      c, rx: rt * prof[i] * (1 - 0.7 * fl), rz: rt * prof[i] * (1 + 1.8 * fl * Math.sin(Math.PI * (0.2 + i / 6))), bone: b(bn[i]),
      ...(i === 0 ? { bone2: b(body), w2: 0.4 } : i === 2 ? { bone2: b(L.n + '0'), w2: 0.4 } : i === 4 ? { bone2: b(L.n + '1'), w2: 0.4 } : {}),
      jitter: fur * 0.03,
    }));
    if (fl > 0.4) lr.push({ c: J[3].clone().add(J[3].clone().sub(J[2]).multiplyScalar(0.6)), rx: 0.004 * S, rz: rt * 0.6 * fl, bone: b(L.n + '2') });
    m.tube(lr, 8, { capEnd: true, ref: v3(0, 0, 1) });
    if (pawR > 0.008 * S) {
      m.set({ color: ph.paw < 0.05 ? 0x1c1a18 : base, ...skin, paint: ph.paw < 0.05 ? undefined : paint });
      m.blob(J[3].clone().add(v3(0, pawR * 0.1, pawR * 0.5)), v3(0, 0, 1), pawR * 2.6, pawR * 0.95, pawR * 0.6, b(L.n + '2'), 7, 4, { ref: v3(0, 1, 0) });
      if (ph.paw > 0.07) for (let k = 0; k < 4; k++) m.blob(J[3].clone().add(v3((k - 1.5) * pawR * 0.5, -pawR * 0.05, pawR * 1.55)), v3(0, 0, 1), pawR * 0.8, pawR * 0.28, pawR * 0.3, b(L.n + '2'), 5, 3);
      m.set({ color: base, ...skin });
    }
  }

  // ---- ears (leaf shells with darker inner face) ----
  if (ph.earLen > 0.015) {
    for (const s of [1, -1]) {
      const eb = b(s > 0 ? 'earL' : 'earR'), base0 = earBase(s), up = ph.earUp;
      const dir = v3(s * (0.2 + (1 - up) * 0.9), up * 1.0 - (1 - up) * 0.35, -0.25).normalize();
      const EL = ph.earLen * S, EW = Math.max(ph.earWidth * S, 0.01 * S);
      const er: Ring[] = [], ir: Ring[] = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const pointed = Math.pow(Math.sin(Math.PI * (0.18 + 0.8 * t)), 0.7), round = Math.sqrt(Math.max(0, 1 - Math.pow(t, 3))) * (0.75 + 0.25 * (1 - t));
        const w = EW * (pointed * (1 - ph.earRound) + round * ph.earRound) + 0.002 * S;
        const c = base0.clone().addScaledVector(dir, EL * t).add(v3(0, 0, -Math.sin(t * 3) * 0.02 * S));
        er.push({ c, rx: w, rz: w * 0.28, bone: eb });
        ir.push({ c: c.clone().add(v3(0, 0, w * 0.22)), rx: w * 0.7, rz: w * 0.1, bone: eb });
      }
      const eb0 = base0.clone();
      m.set({ ...skin, color: base, paint: (p, c, out, t) => { paint(p, c, out, t); out.lerp(ink, sstep(0.35, 0.95, p.distanceTo(eb0) / EL) * ph.earTip); } });
      m.tube(er, 7, { capStart: true, capEnd: true, ref: v3(0, 0, 1) });
      m.set({ color: new THREE.Color(0x4a2a2a).lerp(base, 0.3), jitter: 0.05 });
      m.tube(ir, 6, { capEnd: true, ref: v3(0, 0, 1) });
      m.set({ color: base, ...skin });
    }
  }
  // ---- eyes, nose, fangs ----
  const side = side0, upv = up0;
  const eyeR = hs * 0.13 * ph.eyeSize;
  const glow = ph.glow;
  const eyePos = (s: number) => Hc.clone().addScaledVector(ax, hs * 0.38).addScaledVector(side, s * hs * 0.74 * (0.75 + 0.25 * hw)).addScaledVector(upv, hs * (0.22 + 0.1 * mel));
  for (const s of [1, -1]) {
    const iris = new THREE.Color(0x0b0a08).lerp(new THREE.Color(0xd49a22), ph.eyeAmber);
    m.set({ color: glow > 0.5 ? new THREE.Color(0xffa030) : iris, emit: glow > 0.5 ? 1 : ph.eyeAmber * 0.25, metal: glow > 0.5 ? 0 : 1, jitter: 0.02 });
    m.blob(eyePos(s), ax, eyeR * 1.6, eyeR, eyeR * 0.9, b('head'), 6, 4);
    if (ph.eyeAmber > 0.3 && glow < 0.5) { m.set({ color: 0x050403, metal: 1, jitter: 0 }); m.blob(eyePos(s).addScaledVector(side, s * eyeR * 0.55).addScaledVector(ax, eyeR * 0.3), ax, eyeR * 1.0, eyeR * 0.45, eyeR * 0.25, b('head'), 4, 3); }
  }
  m.set({ color: 0x14100e, metal: 0.6, jitter: 0.04 });
  m.blob(st.clone().addScaledVector(upv, tipR * 0.35), side, tipR * 1.6, tipR * 0.5, tipR * 0.45, b('head'), 5, 3);
  if (ph.fangs > 0.15) {
    m.set({ color: 0xcfc4a8, jitter: 0.05 });
    for (const s of [1, -1]) m.spike(sb.clone().addScaledVector(side, s * snoutR * 0.45).addScaledVector(upv, -snoutR * 0.55).addScaledVector(ax, hs * 0.1), v3(0, -1, 0.15), ph.fangs * hs * 0.55, hs * 0.07, b('head'), { segs: 4 });
  }
  // ---- cheek ruff (big cats) ----
  if (ph.ruff > 0.05) {
    m.set({ color: cream.clone().lerp(base, 0.25), jitter: 0.15 });
    for (const s of [1, -1]) for (let k = 0; k < 4; k++) {
      const p0 = Hc.clone().addScaledVector(side, s * hs * 0.8 * hw).addScaledVector(upv, -hs * (0.05 + k * 0.14)).addScaledVector(ax, -hs * 0.15 * k);
      m.spike(p0, v3(s * 0.9, -0.25 - 0.2 * k, -0.6), ph.ruff * hs * (0.75 - k * 0.1), hs * 0.12, b('head'), { segs: 4, curl: v3(0, -0.4, -0.3) });
    }
  }
  // ---- horns (grow with the trait value, curl from the hornCurl gene) ----
  if (ph.horns > 0.02) {
    m.set({ color: 0x7d735f, wear: 0.3, jitter: 0.12 });
    const HL = ph.hornLen * S * ph.horns, c = ph.hornCurl;
    for (const s of [1, -1]) {
      const p0 = Hc.clone().addScaledVector(side, s * hs * 0.38).addScaledVector(upv, hs * 0.72).addScaledVector(ax, hs * 0.1);
      m.spike(p0, v3(s * 0.35, 1, -0.35), HL, hs * 0.2 * Math.sqrt(ph.horns), b('head'), { curl: v3(s * 0.4 * c, -0.9 * c, -0.7 * c), rings: 7, segs: 6 });
    }
  }
  // ---- mane / beard: tufts along neck ----
  if (ph.mane > 0.02) {
    m.set({ color: base.clone().multiplyScalar(0.35), jitter: 0.2 });
    const tufts = Math.round(14 * Math.min(1, detail + 0.2));
    for (let i = 0; i < tufts; i++) {
      const t = i / (tufts - 1), sd = (i % 3) - 1;
      const c = nb.clone().addScaledVector(n, NL * t).add(v3(sd * ng * 0.7, ng * (sd === 0 ? 0.95 : 0.4), 0));
      m.spike(c, v3(sd * 0.8, sd === 0 ? 0.7 : -0.2, -1), ph.mane * (0.12 + 0.08 * r.next()) * S, ng * 0.35, b(t < 0.5 ? 'neck' : 'head'), { curl: v3(0, -0.8, 0), segs: 4 });
    }
    m.spike(sb.clone().addScaledVector(upv, -snoutR * 0.8), v3(0, -1, -0.3), ph.mane * 0.14 * S, snoutR * 0.35, b('head'), { segs: 5 }); // beard
  }
  // ---- spine spikes ----
  if (ph.spikes > 0.02) {
    m.set({ color: 0x3b3530, wear: 0.2, jitter: 0.1 });
    for (let i = 0; i < 8; i++) {
      const f = i / 7, c = along(f);
      const rr = (hip + (chest - hip) * f) * depth * 0.95;
      m.spike(c.clone().add(v3(0, rr, 0)), v3(0, 1, -0.6), ph.spikes * (0.06 + 0.07 * Math.sin(Math.PI * f)) * S, 0.022 * S, b(f < 0.35 ? 'hips' : f < 0.7 ? 'spine' : 'chest'), { curl: v3(0, 0, -0.6) });
    }
  }
  // ---- dorsal fin, tail fluke, tail puff ----
  m.set({ color: base.clone().multiplyScalar(0.85), ...skin, paint: undefined });
  if (ph.dorsal > 0.02) {
    const c = along(0.45), top = c.clone().add(v3(0, waist * depth * 0.9, 0)), D = ph.dorsal * S;
    m.tube([
      { c: top, rx: 0.012 * S, rz: D * 0.55, bone: b('spine') },
      { c: top.clone().add(v3(0, D * 0.5, -D * 0.3)), rx: 0.008 * S, rz: D * 0.3, bone: b('spine') },
      { c: top.clone().add(v3(0, D, -D * 0.75)), rx: 0.003 * S, rz: D * 0.04, bone: b('spine') },
    ], 6, { capEnd: true, ref: v3(0, 0, 1) });
  }
  if (ph.fluke > 0.02) {
    const W = ph.fluke * S, tp = tail[3], tb3 = b('tail3');
    m.tube([
      { c: tp.clone().add(v3(-W, 0, -W * 0.55)), rx: W * 0.05, rz: 0.004 * S, bone: tb3 },
      { c: tp.clone().add(v3(-W * 0.5, 0, -W * 0.22)), rx: W * 0.28, rz: 0.01 * S, bone: tb3 },
      { c: tp.clone().add(v3(0, 0, -W * 0.05)), rx: W * 0.32, rz: 0.02 * S, bone: tb3 },
      { c: tp.clone().add(v3(W * 0.5, 0, -W * 0.22)), rx: W * 0.28, rz: 0.01 * S, bone: tb3 },
      { c: tp.clone().add(v3(W, 0, -W * 0.55)), rx: W * 0.05, rz: 0.004 * S, bone: tb3 },
    ], 6, { capStart: true, capEnd: true, ref: v3(0, 1, 0) });
  }
  if (ph.puff > 0.01) {
    m.set({ color: cream.clone().lerp(new THREE.Color(0xe8e0d0), 0.5), jitter: 0.2 });
    m.blob(tail[3], v3(0, 1, -0.3), ph.puff * S * 2, ph.puff * S, ph.puff * S, b('tail3'), 8, 5, { jitter: 0.25 });
  }

  const mesh = assemble(rig, m.build(), mat);
  const height = Math.max(Hc.y + hs, hipC.y + hip, ...(ph.horns > 0.02 ? [Hc.y + hs + ph.hornLen * S * 0.6] : []));
  const footprint = Math.max(BL + TL * 0.6 + hs * 2, 0.4);

  // ---- procedural motion: gait weights come from the genes ----
  const hopW = sstep(0.45, 0.8, ph.crouch) * legPres * (ph.hindLeg > ph.frontLeg ? 1 : 0.3);
  const trotW = legPres - hopW, swimW = 1 - legPres;
  const rate = 1 / Math.sqrt(S);
  const tailWave = (t: number, amp: number, lag = 0.7): Pose => {
    const o: Pose = {};
    ['tail0', 'tail1', 'tail2', 'tail3'].forEach((k, i) => (o[k] = [0.08 * Math.sin(t * 0.9 - i), amp * Math.sin(t * 1.4 - i * lag) * (0.5 + i * 0.25), 0]));
    return o;
  };
  const swim = (p: number, amp: number): Pose => {
    const o: Pose = {};
    CHAIN.forEach((k, i) => (o[k] = [amp * [0.05, 0.06, 0.06, 0.08, 0.1, 0.18, 0.25, 0.3, 0.35][i] * Math.sin(p - i * 0.75) * (i < 5 ? -1 : 1), 0, 0]));
    for (const L of LEGS) o[L.n + '0'] = [0.1 * Math.sin(p), 0, L.side * (0.25 + 0.3 * Math.sin(p + 1)) * amp];
    return o;
  };
  const trot = (p: number): { pose: Pose; hip: V3 } => {
    const o: Pose = {};
    for (const L of LEGS) {
      const s = Math.sin(p + L.ph), c = Math.max(0, Math.cos(p + L.ph));
      o[L.n + '0'] = [-0.45 * s, 0, 0];
      o[L.n + '1'] = [L.front ? 0.8 * c : 0.5 * c, 0, 0];
      o[L.n + '2'] = [L.front ? 0.4 * c : -0.6 * c, 0, 0];
    }
    o.hips = [0, 0.05 * Math.sin(p), 0.04 * Math.sin(p)]; o.spine = [0, -0.05 * Math.sin(p), 0];
    o.neck = [0.05, 0.04 * Math.sin(p), 0]; o.head = [0.03 * Math.cos(2 * p), -0.06 * Math.sin(p), 0];
    o.earL = [-0.15, 0, 0]; o.earR = [-0.15, 0, 0];
    return { pose: addPose(o, tailWave(p, 0.25)), hip: v3(0, -0.012 * S * Math.abs(Math.cos(2 * p)), 0) };
  };
  const hop = (p: number): { pose: Pose; hip: V3 } => {
    const q = Math.max(0, Math.sin(p)), g = Math.max(0, -Math.sin(p));
    const o: Pose = { hips: [-0.25 * Math.cos(p), 0, 0], spine: [0.1 * g, 0, 0], neck: [0.15 * q, 0, 0], head: [-0.1 * q, 0, 0], earL: [-0.6 * q, 0, 0], earR: [-0.6 * q, 0, 0] };
    for (const L of LEGS) {
      if (L.front) { o[L.n + '0'] = [-0.6 * q + 0.2 * g, 0, 0]; o[L.n + '1'] = [0.3 * g, 0, 0]; }
      else { o[L.n + '0'] = [0.7 * q - 0.2 * g, 0, 0]; o[L.n + '1'] = [0.3 * q, 0, 0]; o[L.n + '2'] = [0.9 * q, 0, 0]; }
    }
    return { pose: addPose(o, tailWave(p, 0.1)), hip: v3(0, 0.25 * LH * q, 0) };
  };
  const idle = (t: number): { pose: Pose; hip: V3 } => {
    const br = Math.sin(t * 2.4 * rate);
    const tw = (k: number) => Math.pow(Math.max(0, tnoise(t * 1.7, k)), 4) * 1.5;
    let o: Pose = {
      spine: [0.015 * br, 0, 0], chest: [-0.02 * br, 0, 0],
      neck: [0.08 * tnoise(t * 0.35, 2), 0.25 * tnoise(t * 0.3, 3), 0],
      head: [0.1 * tnoise(t * 0.45, 4), 0.35 * tnoise(t * 0.3, 5), 0.1 * tnoise(t * 0.4, 6)],
      earL: [-tw(7) * 0.4, 0, tw(7) * 0.5], earR: [-tw(8) * 0.4, 0, -tw(8) * 0.5],
    };
    o = addPose(o, tailWave(t * rate, 0.3, 0.8));
    o = addPose(o, swim(t * 1.6 * rate, 0.35), swimW);
    return { pose: o, hip: v3(0, 0.004 * S * br + swimW * 0.03 * S * Math.sin(t * 1.6 * rate), 0) };
  };

  const pose = (anim: string, t: number) => {
    if (anim === 'move') {
      const a = trot(t * Math.PI * 2 * 1.5 * rate), h = hop(t * Math.PI * 2 * 1.2 * rate), sw = swim(t * Math.PI * 2 * 0.8 * rate, 1);
      let o: Pose = {};
      o = addPose(o, a.pose, trotW); o = addPose(o, h.pose, hopW); o = addPose(o, sw, swimW);
      const hipO = a.hip.multiplyScalar(trotW).add(h.hip.multiplyScalar(hopW)).add(v3(0, 0.04 * S * Math.sin(t * 5 * rate) * swimW, 0));
      return { pose: o, hip: hipO, glow: 0, wind: 1 };
    }
    const base = idle(t);
    if (anim === 'call') {
      const u = (t % 3.6) / 3.6;
      const call: Pose = { neck: [-0.55, 0, 0], head: [-0.45, 0, 0], chest: [-0.12, 0, 0], spine: [-0.08, 0, 0], earL: [-0.7, 0, 0.3], earR: [-0.7, 0, -0.3], tail0: [0.4, 0, 0], tail1: [0.3, 0, 0] };
      const pz = keyed(u, [[0, base.pose], [0.15, addPose(base.pose, { neck: [0.3, 0, 0], head: [0.2, 0, 0] })], [0.3, call], [0.7, call], [1, base.pose]]);
      return { pose: pz, hip: v3(0, u > 0.3 && u < 0.7 ? 0.02 * S : 0, 0), glow: u > 0.3 && u < 0.7 ? 1 : 0 };
    }
    return { ...base, glow: 0 };
  };

  const eyeOff = eyePos(1).sub(hb);
  return {
    name, mesh, rig, chains: [], anims: ['idle', 'move', 'call'], height, pose,
    lights: glow > 0.5 ? [{ bone: 'head', off: eyeOff, color: 0xffa030, size: hs * 0.9 }, { bone: 'head', off: eyeOff.clone().setX(-eyeOff.x), color: 0xffa030, size: hs * 0.9 }] : [],
    speed: (trotW * 1.2 + hopW * 1.0 + swimW * 0.9) * S, footprint,
  };
}
