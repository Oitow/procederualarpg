// Chunky box-built characters with bones (pivot groups) and procedural animation.
// Local space: Y up, facing +Z, right hand at −X. Pixelation turns the boxes into "sprites".

import * as THREE from 'three';
import { SLOTS, isTwoHanded, makeItem, type Item, type ModId, type Slot } from '../sim/items';
import { SKIN, dress, weaponStyle } from './gear';
import { Layer, newRig, pivot, type AttackStyle, type Kind, type Rig } from './parts';

export type { Rig, Kind } from './parts';

interface Humanoid {
  hipY: number;
  thigh: number;
  shin: number;
  shoulderX: number;
  shoulderY: number;
  upper: number;
  fore: number;
  headY: number;
}

/** Skeleton of bones for a two-legged character; meshes are added by the caller. */
function humanoidBones(r: Rig, p: Humanoid): void {
  r.hips.position.y = p.hipY;
  for (const s of [-1, 1]) {
    const thigh = pivot(r.hips, s * 0.12, -0.04, 0);
    const shin = pivot(thigh, 0, -p.thigh, 0);
    const foot = pivot(shin, 0, -p.shin, 0);
    r.thighs.push(thigh);
    r.shins.push(shin);
    r.feet.push(foot);
  }
  r.spine = pivot(r.hips, 0, 0.08, 0);
  r.head = pivot(r.spine, 0, p.headY, 0);
  for (const s of [-1, 1]) {
    const sh = pivot(r.spine, s * p.shoulderX, p.shoulderY, 0);
    const el = pivot(sh, 0, -p.upper, 0);
    const hand = pivot(el, 0, -p.fore, 0);
    r.shoulders.push(sh);
    r.elbows.push(el);
    r.hands.push(hand);
  }
}

/** Characters are a bit larger than the world props so equipment details read. */
export const CHAR_SCALE = 1.12;

export function buildHero(eq: Partial<Record<Slot, Item>>): Rig {
  const r = newRig('hero', 1.86 * CHAR_SCALE, 'slash');
  r.root.scale.setScalar(CHAR_SCALE);
  humanoidBones(r, { hipY: 0.92, thigh: 0.42, shin: 0.42, shoulderX: 0.28, shoulderY: 0.46, upper: 0.3, fore: 0.28, headY: 0.57 });
  const L = new Layer(r, 'body');
  // Underlayer: what shows when a slot is empty or through holes in the gear
  const under = '#4a3c2e';
  L.box(r.hips, [0.38, 0.18, 0.24], [0, -0.04, 0], under);
  L.box(r.spine!, [0.4, 0.56, 0.25], [0, 0.28, 0], under);
  for (let i = 0; i < 2; i++) {
    L.box(r.thighs[i], [0.16, 0.42, 0.18], [0, -0.21, 0], SKIN);
    L.box(r.shins[i], [0.14, 0.42, 0.16], [0, -0.2, 0], SKIN);
    L.box(r.shoulders[i], [0.12, 0.3, 0.13], [0, -0.15, 0], SKIN);
    L.box(r.elbows[i], [0.11, 0.28, 0.12], [0, -0.14, 0], SKIN);
  }
  // Neck (where the chain sits) and a readable face
  const h = r.head!;
  L.box(r.spine!, [0.13, 0.12, 0.13], [0, 0.57, 0.01], '#b88a62');
  L.box(h, [0.27, 0.28, 0.27], [0, 0.16, 0.02], '#d6a67c');
  L.box(h, [0.045, 0.04, 0.02], [0.062, 0.175, 0.16], '#1a120c');
  L.box(h, [0.045, 0.04, 0.02], [-0.062, 0.175, 0.16], '#1a120c');
  L.box(h, [0.04, 0.05, 0.04], [0, 0.13, 0.17], '#c08c62');
  L.box(h, [0.2, 0.06, 0.04], [0, 0.055, 0.155], '#6a4628'); // short beard
  for (const s of [-1, 1]) L.box(h, [0.03, 0.07, 0.05], [s * 0.145, 0.14, 0.0], '#b5845c'); // ears
  // Hair (hats cover the top)
  L.box(h, [0.29, 0.06, 0.29], [0, 0.3, 0.0], '#3b2616');
  L.box(h, [0.29, 0.2, 0.06], [0, 0.2, -0.13], '#3b2616');
  for (const s of [-1, 1]) L.box(h, [0.04, 0.12, 0.14], [s * 0.14, 0.23, -0.05], '#3b2616');
  // Cloak bone hangs from the shoulders; aura ring on the ground
  r.cloak = pivot(r.spine!, 0, 0.55, -0.2);
  r.aura = pivot(r.root, 0, 0, 0);
  // Lantern on the left hip
  L.box(r.hips, [0.04, 0.08, 0.04], [0.26, 0.0, 0.08], '#2a2018');
  L.add(r.hips, 'box', [0.11, 0.14, 0.11], [0.26, -0.1, 0.08], '#ffb35a', undefined, true);
  L.box(r.hips, [0.13, 0.03, 0.13], [0.26, -0.02, 0.08], '#3a2a18');
  L.commit();
  for (const slot of SLOTS) dressHero(r, slot, eq);
  return r;
}

/** (Re)build one equipment slot of the hero (a two-handed weapon hides the offhand). */
export function dressHero(r: Rig, slot: Slot, eq: Partial<Record<Slot, Item>>): void {
  const twoHanded = isTwoHanded(eq.weapon);
  dress(r, slot, eq[slot], true, slot === 'offhand' && twoHanded);
  if (slot === 'weapon') {
    r.style = weaponStyle(eq.weapon);
    if (eq.offhand) dress(r, 'offhand', eq.offhand, true, twoHanded);
  }
}

// ------------------------------------------------------------------ monsters

let monsterGear = { rng: 1234567, nextId: 1 };

export function buildMonster(kind: Exclude<Kind, 'hero'>, champion: boolean, seed: number): Rig {
  const r = kind === 'rat' ? rat() : kind === 'bat' ? bat() : kind === 'skeleton' ? skeleton(champion, seed) : kind === 'wolf' ? wolf() : ghoul();
  r.root.scale.setScalar(CHAR_SCALE);
  r.height *= CHAR_SCALE;
  if (champion) {
    r.root.scale.setScalar(1.3 * CHAR_SCALE);
    r.height *= 1.3;
    r.mat.color.set('#c8d4ff');
    r.mat.emissive.set('#16224a');
    r.mat.userData.baseEmissive = r.mat.emissive.clone();
  }
  return r;
}

function skeleton(champion: boolean, seed: number): Rig {
  const r = newRig('skeleton', 1.8, 'slash');
  humanoidBones(r, { hipY: 0.86, thigh: 0.4, shin: 0.42, shoulderX: 0.22, shoulderY: 0.48, upper: 0.3, fore: 0.28, headY: 0.58 });
  const L = new Layer(r, 'body');
  const bone = '#d9d3bf';
  const dark = '#a49c86';
  L.box(r.hips, [0.3, 0.1, 0.16], [0, -0.02, 0], bone);
  for (let i = 0; i < 2; i++) {
    L.box(r.thighs[i], [0.07, 0.4, 0.07], [0, -0.2, 0], bone);
    L.box(r.thighs[i], [0.1, 0.07, 0.1], [0, -0.4, 0], dark);
    L.box(r.shins[i], [0.06, 0.42, 0.06], [0, -0.21, 0], bone);
    L.box(r.feet[i], [0.1, 0.05, 0.2], [0, -0.02, 0.05], bone);
    L.box(r.shoulders[i], [0.06, 0.3, 0.06], [0, -0.15, 0], bone);
    L.box(r.elbows[i], [0.05, 0.28, 0.05], [0, -0.14, 0], bone);
    L.box(r.hands[i], [0.08, 0.1, 0.06], [0, -0.04, 0], bone);
  }
  const sp = r.spine!;
  L.box(sp, [0.07, 0.5, 0.07], [0, 0.22, -0.06], bone);
  for (let i = 0; i < 4; i++) L.box(sp, [0.38 - i * 0.04, 0.045, 0.24 - i * 0.02], [0, 0.46 - i * 0.09, 0.0], i % 2 ? dark : bone);
  L.box(sp, [0.42, 0.06, 0.12], [0, 0.5, -0.02], bone);
  const h = r.head!;
  L.box(h, [0.26, 0.24, 0.27], [0, 0.15, 0.01], bone);
  L.box(h, [0.2, 0.05, 0.02], [0, 0.05, 0.14], dark);
  L.glowBox(h, [0.065, 0.055, 0.02], [0.065, 0.16, 0.145], '#ff3322');
  L.glowBox(h, [0.065, 0.055, 0.02], [-0.065, 0.16, 0.145], '#ff3322');
  r.jaw = pivot(h, 0, 0.04, 0.04);
  L.box(r.jaw, [0.2, 0.06, 0.16], [0, -0.03, 0.04], bone);
  L.commit();
  // Rusty gear; champions are better armed
  const g = monsterGear;
  g.rng = (seed * 2654435761) | 0;
  // Rusty, dented gear from the grave; champions carry spiked, rune-marked steel
  const mods = (alt: ModId[]): ModId[] => (champion ? ['spiked', 'runes'] : seed % 2 ? ['rust', 'dented'] : alt);
  const wpn = makeItem(g, 5, { base: ['sword', 'axe', 'mace'][seed % 3], rarity: champion ? 2 : 0, tier: champion ? 2 : 0, mods: mods(['rust']) });
  dress(r, 'weapon', wpn, false);
  r.style = weaponStyle(wpn);
  if (champion || seed % 4 === 0) dress(r, 'head', makeItem(g, 5, { base: champion ? 'horned' : 'helm', rarity: champion ? 2 : 0, tier: champion ? 3 : 0, mods: mods(['dented']) }), false);
  if (champion || seed % 3 === 0) dress(r, 'offhand', makeItem(g, 5, { base: champion ? 'tower' : 'buckler', rarity: champion ? 2 : 0, tier: champion ? 3 : 0, mods: mods(['rust', 'dented']) }), false);
  return r;
}

function ghoul(): Rig {
  const r = newRig('ghoul', 1.5, 'claw');
  humanoidBones(r, { hipY: 0.66, thigh: 0.32, shin: 0.32, shoulderX: 0.34, shoulderY: 0.5, upper: 0.42, fore: 0.42, headY: 0.6 });
  r.spine!.rotation.x = 0.5;
  const L = new Layer(r, 'body');
  const skin = '#5c7a4a';
  const dark = '#3d5231';
  L.box(r.hips, [0.42, 0.2, 0.3], [0, 0, 0], '#3a3326');
  for (let i = 0; i < 2; i++) {
    L.box(r.thighs[i], [0.18, 0.34, 0.2], [0, -0.16, 0], dark);
    L.box(r.shins[i], [0.15, 0.32, 0.16], [0, -0.16, 0], skin);
    L.box(r.feet[i], [0.18, 0.08, 0.28], [0, -0.02, 0.06], dark);
    L.box(r.shoulders[i], [0.14, 0.42, 0.15], [0, -0.2, 0], skin);
    L.box(r.elbows[i], [0.12, 0.42, 0.13], [0, -0.2, 0], '#526e42');
    for (const cx of [-0.04, 0.04]) L.box(r.hands[i], [0.035, 0.16, 0.04], [cx, -0.08, 0.05], '#cfc8a8', [0.4, 0, 0]);
    L.box(r.hands[i], [0.14, 0.1, 0.14], [0, -0.02, 0], skin);
  }
  const sp = r.spine!;
  L.box(sp, [0.6, 0.62, 0.42], [0, 0.3, 0], skin);
  L.box(sp, [0.22, 0.12, 0.36], [0, 0.62, -0.08], dark);
  for (let i = 0; i < 3; i++) L.box(sp, [0.08, 0.08, 0.08], [0, 0.2 + i * 0.16, -0.22], '#cfc8a8');
  const h = r.head!;
  r.head!.rotation.x = -0.5;
  L.box(h, [0.3, 0.27, 0.32], [0, 0.12, 0.12], skin);
  L.glowBox(h, [0.055, 0.05, 0.02], [0.075, 0.16, 0.285], '#ffd23a');
  L.glowBox(h, [0.055, 0.05, 0.02], [-0.075, 0.16, 0.285], '#ffd23a');
  r.jaw = pivot(h, 0, 0.02, 0.12);
  L.box(r.jaw, [0.26, 0.08, 0.26], [0, -0.03, 0.06], dark);
  L.box(r.jaw, [0.2, 0.04, 0.02], [0, 0.02, 0.19], '#e8e0c0');
  L.commit();
  return r;
}

function rat(): Rig {
  const r = newRig('rat', 0.55, 'bite');
  r.hips.position.y = 0.24;
  const L = new Layer(r, 'body');
  const fur = '#6f6052';
  L.box(r.hips, [0.34, 0.26, 0.36], [0, 0, -0.08], fur);
  r.spine = pivot(r.hips, 0, 0.02, 0.1);
  L.box(r.spine, [0.3, 0.24, 0.3], [0, 0, 0.08], '#7d6c5c');
  r.head = pivot(r.spine, 0, 0.04, 0.26);
  L.box(r.head, [0.22, 0.18, 0.22], [0, 0, 0.06], '#7d6c5c');
  L.box(r.head, [0.12, 0.1, 0.14], [0, -0.03, 0.2], '#8c7a6a');
  L.box(r.head, [0.05, 0.04, 0.03], [0, -0.01, 0.28], '#d09a9a');
  L.box(r.head, [0.09, 0.1, 0.03], [0.08, 0.13, 0.0], '#a8857a');
  L.box(r.head, [0.09, 0.1, 0.03], [-0.08, 0.13, 0.0], '#a8857a');
  L.glowBox(r.head, [0.05, 0.05, 0.03], [0.07, 0.04, 0.15], '#ff3322');
  L.glowBox(r.head, [0.05, 0.05, 0.03], [-0.07, 0.04, 0.15], '#ff3322');
  L.box(r.head, [0.03, 0.05, 0.02], [0.03, -0.09, 0.25], '#efe6d0');
  L.box(r.head, [0.03, 0.05, 0.02], [-0.03, -0.09, 0.25], '#efe6d0');
  for (const [x, z, parent] of [[-0.13, 0.12, r.spine], [0.13, 0.12, r.spine], [-0.13, -0.14, r.hips], [0.13, -0.14, r.hips]] as const) {
    const leg = pivot(parent, x, -0.08, z);
    L.box(leg, [0.07, 0.16, 0.08], [0, -0.07, 0], '#4f443a');
    L.box(leg, [0.08, 0.03, 0.1], [0, -0.15, 0.02], '#c8a090');
    r.thighs.push(leg);
  }
  r.tail = [];
  let parent: THREE.Object3D = r.hips;
  for (let i = 0; i < 4; i++) {
    const seg = pivot(parent, 0, i === 0 ? 0.02 : 0, i === 0 ? -0.26 : -0.17);
    L.box(seg, [0.045 - i * 0.006, 0.045 - i * 0.006, 0.18], [0, 0, -0.09], '#b08a7e');
    r.tail.push(seg);
    parent = seg;
  }
  L.commit();
  return r;
}

function wolf(): Rig {
  const r = newRig('wolf', 0.95, 'bite');
  r.hips.position.y = 0.56;
  const L = new Layer(r, 'body');
  const fur = '#4a4f5a';
  const dark = '#30333b';
  L.box(r.hips, [0.34, 0.32, 0.46], [0, 0, -0.12], fur);
  r.spine = pivot(r.hips, 0, 0.03, 0.1);
  L.box(r.spine, [0.4, 0.4, 0.42], [0, 0.02, 0.12], fur);
  L.box(r.spine, [0.3, 0.12, 0.5], [0, 0.23, 0.0], dark);
  r.head = pivot(r.spine, 0, 0.16, 0.36);
  L.box(r.head, [0.26, 0.24, 0.24], [0, 0.02, 0.06], fur);
  L.box(r.head, [0.14, 0.12, 0.2], [0, -0.03, 0.26], '#5a606c');
  L.box(r.head, [0.06, 0.05, 0.04], [0, 0.0, 0.37], '#111');
  L.add(r.head, 'cone4', [0.08, 0.14, 0.06], [0.08, 0.2, 0.0], dark);
  L.add(r.head, 'cone4', [0.08, 0.14, 0.06], [-0.08, 0.2, 0.0], dark);
  L.glowBox(r.head, [0.05, 0.04, 0.02], [0.07, 0.07, 0.18], '#9ad8ff');
  L.glowBox(r.head, [0.05, 0.04, 0.02], [-0.07, 0.07, 0.18], '#9ad8ff');
  r.jaw = pivot(r.head, 0, -0.08, 0.16);
  L.box(r.jaw, [0.12, 0.05, 0.18], [0, -0.02, 0.08], '#3a3e48');
  L.box(r.jaw, [0.1, 0.03, 0.02], [0, 0.01, 0.16], '#efe6d0');
  for (const [x, z, parent] of [[-0.13, 0.18, r.spine], [0.13, 0.18, r.spine], [-0.12, -0.24, r.hips], [0.12, -0.24, r.hips]] as const) {
    const leg = pivot(parent, x, -0.08, z);
    L.box(leg, [0.11, 0.28, 0.13], [0, -0.12, 0], fur);
    const low = pivot(leg, 0, -0.26, 0);
    L.box(low, [0.08, 0.24, 0.09], [0, -0.1, 0], dark);
    L.box(low, [0.1, 0.05, 0.13], [0, -0.22, 0.03], dark);
    r.thighs.push(leg);
    r.shins.push(low);
  }
  r.tail = [];
  let parent: THREE.Object3D = r.hips;
  for (let i = 0; i < 2; i++) {
    const seg = pivot(parent, 0, i === 0 ? 0.1 : 0, i === 0 ? -0.34 : -0.24);
    L.box(seg, [0.1 - i * 0.02, 0.1 - i * 0.02, 0.26], [0, 0, -0.12], i ? dark : fur);
    r.tail.push(seg);
    parent = seg;
  }
  L.commit();
  return r;
}

function bat(): Rig {
  const r = newRig('bat', 1.5, 'swoop');
  r.hips.position.y = 1.25;
  const L = new Layer(r, 'body');
  const fur = '#4b3c5c';
  L.box(r.hips, [0.2, 0.26, 0.22], [0, 0, 0], fur);
  r.head = pivot(r.hips, 0, 0.16, 0.04);
  L.box(r.head, [0.18, 0.15, 0.16], [0, 0.03, 0.02], fur);
  L.add(r.head, 'cone4', [0.07, 0.14, 0.05], [0.06, 0.16, 0.0], fur);
  L.add(r.head, 'cone4', [0.07, 0.14, 0.05], [-0.06, 0.16, 0.0], fur);
  L.glowBox(r.head, [0.04, 0.04, 0.02], [0.045, 0.05, 0.11], '#ff4433');
  L.glowBox(r.head, [0.04, 0.04, 0.02], [-0.045, 0.05, 0.11], '#ff4433');
  L.box(r.head, [0.03, 0.04, 0.02], [0.025, -0.04, 0.1], '#efe6d0');
  L.box(r.head, [0.03, 0.04, 0.02], [-0.025, -0.04, 0.1], '#efe6d0');
  r.wings = [];
  r.wingTips = [];
  for (const s of [-1, 1]) {
    const w = pivot(r.hips, s * 0.1, 0.06, 0);
    L.box(w, [0.32, 0.03, 0.3], [s * 0.16, 0, -0.03], '#362a44');
    L.box(w, [0.32, 0.04, 0.04], [s * 0.16, 0.01, 0.11], '#2a2036');
    const tip = pivot(w, s * 0.32, 0, 0);
    L.box(tip, [0.3, 0.025, 0.26], [s * 0.15, 0, -0.06], '#3e3050');
    L.box(tip, [0.3, 0.035, 0.035], [s * 0.15, 0.01, 0.07], '#2a2036');
    r.wings.push(w);
    r.wingTips.push(tip);
  }
  for (const s of [-1, 1]) L.box(r.hips, [0.04, 0.1, 0.04], [s * 0.05, -0.17, 0], '#2a2036');
  L.commit();
  return r;
}

// ------------------------------------------------------------------ animation

export interface Pose {
  t: number;
  /** Walk cycle angle (advances with distance). */
  phase: number;
  /** 0..1 blend between idle and walking. */
  speed: number;
  /** Attack windup 0..1 (−1: none) and strike/follow-through 0..1 (−1: none). */
  wind: number;
  strike: number;
  /** Alternating attack variant. */
  variant: number;
  /** Spell cast 0..1 (−1: none). */
  cast: number;
  /** Hit recoil strength 0..1. */
  hurt: number;
  /** Death fall 0..1. */
  dead: number;
  /** Ground offsets under the right/left foot relative to the root (foot placement). */
  feet?: [number, number];
  /** Has a shield in the left hand. */
  shield?: boolean;
}

type Key = [number, number, number, number, number, number]; // shoulderX, shoulderZ, elbow, spineY, spineX, lunge
const READY: Key = [-0.45, 0.05, -0.5, 0, 0.04, 0];
const KEYS: Record<string, [Key, Key]> = {
  slash0: [[-2.3, -1.0, -0.6, -0.6, -0.1, 0], [-1.0, 0.75, -0.1, 0.55, 0.15, 0.14]],
  slash1: [[-1.5, 0.9, -1.3, 0.5, 0, 0], [-1.25, -0.95, -0.1, -0.5, 0.1, 0.12]],
  smash0: [[-3.0, -0.2, -1.3, -0.2, -0.3, -0.05], [-0.7, 0.05, -0.05, 0.1, 0.45, 0.2]],
  stab0: [[-0.9, -0.15, -1.9, -0.4, -0.05, -0.06], [-1.6, 0.05, 0.0, 0.3, 0.12, 0.28]],
  claw0: [[-2.4, -0.5, -0.4, -0.3, -0.2, 0], [-0.6, 0.45, -0.2, 0.3, 0.4, 0.18]],
};

const easeOut = (x: number) => 1 - (1 - x) * (1 - x);
const easeIn = (x: number) => x * x;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const mix = (a: Key, b: Key, k: number): Key => a.map((v, i) => lerp(v, b[i], k)) as Key;

function attackKey(r: Rig, p: Pose): Key | null {
  if (p.wind < 0 && p.strike < 0) return null;
  let name = 'slash0';
  if (r.style === 'slash') name = p.variant % 2 ? 'slash1' : 'slash0';
  else if (r.style === 'smash') name = 'smash0';
  else if (r.style === 'stab') name = p.variant % 3 === 2 && r.kind === 'hero' ? 'slash0' : 'stab0';
  else if (r.style === 'claw') name = 'claw0';
  const [wind, hit] = KEYS[name];
  if (p.wind >= 0) return mix(READY, wind, easeOut(p.wind));
  if (p.strike < 0.3) return mix(wind, hit, easeIn(p.strike / 0.3));
  return mix(hit, READY, (p.strike - 0.3) / 0.7);
}

export function animate(r: Rig, p: Pose): void {
  r.body.position.set(0, 0, 0);
  r.body.rotation.set(0, 0, 0);
  if (r.kind === 'rat' || r.kind === 'wolf') quadruped(r, p);
  else if (r.kind === 'bat') batAnim(r, p);
  else humanoid(r, p);
  // Hit recoil: lean back and slide a little
  if (p.hurt > 0) {
    r.body.position.z -= 0.12 * p.hurt;
    r.body.rotation.x -= 0.22 * p.hurt;
  }
  // Death: fall backwards and sink
  if (p.dead > 0) {
    const k = easeOut(Math.min(1, p.dead * 2.2));
    r.body.rotation.x = -1.45 * k;
    r.body.position.y = -0.4 * Math.max(0, p.dead - 0.6);
  }
}

function humanoid(r: Rig, p: Pose): void {
  const sp = p.speed;
  const stiff = r.kind === 'skeleton';
  const lurch = r.kind === 'ghoul';
  const ph = stiff ? Math.round(p.phase / (Math.PI / 4)) * (Math.PI / 4) : p.phase;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const ampR = lurch ? 0.38 : stiff ? 0.5 : 0.62;
  const ampL = lurch ? 0.75 : ampR;
  const kneeK = stiff ? 0.35 : 1.15;
  const [tR, tL] = r.thighs;
  const [kR, kL] = r.shins;
  tR.rotation.set(s * ampR * sp, 0, 0);
  tL.rotation.set(-s * ampL * sp, 0, 0);
  kR.rotation.x = Math.max(0, -c) * kneeK * sp + 0.05;
  kL.rotation.x = Math.max(0, c) * kneeK * sp * (lurch ? 0.4 : 1) + 0.05;
  r.feet[0].rotation.x = -tR.rotation.x * 0.3 - kR.rotation.x * 0.4;
  r.feet[1].rotation.x = -tL.rotation.x * 0.3 - kL.rotation.x * 0.4;
  const breathe = Math.sin(p.t * 1.9);
  r.hips.position.y = (r.kind === 'hero' ? 0.92 : r.kind === 'ghoul' ? 0.66 : 0.86) + Math.abs(c) * 0.045 * sp - 0.03 * sp;
  r.hips.rotation.set(0, s * 0.14 * sp, c * 0.05 * sp + (lurch ? Math.sin(ph) * 0.14 * sp : 0));
  const spine = r.spine!;
  const baseX = lurch ? 0.5 : stiff ? 0.02 : 0.03;
  spine.rotation.set(baseX + breathe * 0.025 * (1 - sp) + 0.08 * sp, -s * 0.24 * sp, lurch ? -Math.sin(ph) * 0.1 * sp : 0);
  const head = r.head!;
  head.rotation.set(lurch ? -0.5 : 0, Math.sin(p.t * 0.43) * 0.35 * (1 - sp), stiff ? Math.sin(p.t * 3.1) * 0.06 : 0);
  if (r.jaw) r.jaw.rotation.x = stiff ? Math.max(0, Math.sin(p.t * 7)) * 0.25 : lurch ? 0.15 + Math.sin(p.t * 2) * 0.1 : 0;

  // Foot placement on uneven ground: lower the hips to the lower foot, bend the higher leg
  if (p.feet) {
    const lo = Math.min(p.feet[0], p.feet[1], 0);
    r.hips.position.y += Math.max(-0.25, lo);
    for (let i = 0; i < 2; i++) {
      const extra = Math.min(0.3, p.feet[i] - lo);
      r.thighs[i].rotation.x -= extra * 1.4;
      r.shins[i].rotation.x += extra * 2.8;
      r.feet[i].rotation.x -= extra * 1.4;
    }
  }

  // Arms: counter swing, idle hang, attack keys on the weapon arm
  const [sR, sL] = r.shoulders;
  const [eR, eL] = r.elbows;
  const idleOut = 0.07 + breathe * 0.015;
  const lurchArms = lurch ? -0.35 : 0;
  sR.rotation.set(-s * 0.55 * sp + lurchArms, 0, -idleOut);
  sL.rotation.set(s * 0.55 * sp + lurchArms, 0, idleOut);
  eR.rotation.x = -0.18 - Math.max(0, -s) * 0.45 * sp;
  eL.rotation.x = -0.18 - Math.max(0, s) * 0.45 * sp;
  if (r.cloak) {
    r.cloak.rotation.x = 0.06 + sp * 0.3 + Math.sin(p.t * 2.3 + p.phase) * 0.05 + (1 - sp) * breathe * 0.02;
    r.cloak.rotation.z = Math.sin(p.t * 1.7 + p.phase * 0.5) * 0.04 * (0.4 + sp);
  }

  const k = attackKey(r, p);
  const fight = k !== null;
  if (fight) {
    sR.rotation.x = k[0];
    sR.rotation.z = -k[1];
    eR.rotation.x = k[2];
    spine.rotation.y += k[3];
    spine.rotation.x += k[4];
    r.body.position.z += k[5];
    if (r.style === 'claw') {
      sL.rotation.x = k[0];
      sL.rotation.z = k[1];
      eL.rotation.x = k[2];
    } else if (p.shield) {
      sL.rotation.x = -0.75;
      sL.rotation.z = 0.25;
      eL.rotation.x = -1.0;
    } else {
      sL.rotation.x = -0.3 - k[4];
      sL.rotation.z = 0.25;
    }
    // Wide fighting stance
    if (sp < 0.5) {
      tR.rotation.x += 0.25;
      tL.rotation.x -= 0.3;
      kR.rotation.x += 0.25;
    }
  } else if (p.shield) {
    sL.rotation.x += -0.2;
    eL.rotation.x = -0.7;
  }
  // Spell: both hands up, then thrust forward
  if (p.cast >= 0) {
    const up = p.cast < 0.45 ? easeOut(p.cast / 0.45) : 1 - easeIn((p.cast - 0.45) / 0.55);
    const fwd = p.cast < 0.45 ? 0 : Math.sin(((p.cast - 0.45) / 0.55) * Math.PI);
    sR.rotation.x = lerp(sR.rotation.x, -2.7, up) - fwd * 1.3;
    sL.rotation.x = lerp(sL.rotation.x, -2.7, up) - fwd * 1.3;
    sR.rotation.z = lerp(sR.rotation.z, -0.35, up);
    sL.rotation.z = lerp(sL.rotation.z, 0.35, up);
    eR.rotation.x = lerp(eR.rotation.x, -0.2, up);
    eL.rotation.x = lerp(eL.rotation.x, -0.2, up);
    spine.rotation.x += -0.18 * up + 0.2 * fwd;
    head.rotation.x -= 0.25 * up;
  }
}

function quadruped(r: Rig, p: Pose): void {
  const wolf = r.kind === 'wolf';
  const sp = p.speed;
  const f = wolf ? 1 : 1.6;
  const ph = p.phase * f;
  // Trot: diagonal pairs (front-right with back-left)
  const legs = r.thighs;
  const offs = [0, Math.PI, Math.PI, 0];
  legs.forEach((l, i) => {
    l.rotation.x = Math.sin(ph + offs[i]) * (wolf ? 0.7 : 0.9) * sp;
  });
  r.shins.forEach((l, i) => (l.rotation.x = Math.max(0, Math.cos(ph + offs[i])) * 0.9 * sp * (i < 2 ? -1 : 1)));
  const base = wolf ? 0.56 : 0.24;
  r.hips.position.y = base + Math.abs(Math.sin(ph)) * (wolf ? 0.05 : 0.025) * sp + Math.sin(p.t * 2) * 0.006;
  r.hips.rotation.x = Math.sin(ph * 2) * 0.05 * sp;
  r.spine!.rotation.set(Math.sin(ph) * 0.06 * sp, Math.sin(ph) * 0.1 * sp, 0);
  const head = r.head!;
  head.rotation.set(Math.sin(p.t * 3 + 1) * 0.06 + Math.sin(ph * 2) * 0.05 * sp, Math.sin(p.t * 0.9) * 0.2 * (1 - sp), 0);
  r.tail?.forEach((t, i) => {
    t.rotation.y = Math.sin(p.t * (wolf ? 4 : 7) - i * 0.9) * (wolf ? 0.3 : 0.45);
    t.rotation.x = wolf ? 0.25 - i * 0.1 + Math.sin(ph) * 0.1 * sp : 0.1;
  });
  if (r.jaw) r.jaw.rotation.x = 0.05;
  // Bite: crouch back, lunge forward with the head
  if (p.wind >= 0 || p.strike >= 0) {
    const w = p.wind >= 0 ? easeOut(p.wind) : 0;
    const st = p.strike >= 0 ? Math.sin(Math.min(1, p.strike / 0.6) * Math.PI) : 0;
    r.body.position.z += -0.12 * w + (wolf ? 0.45 : 0.3) * st;
    r.body.position.y += (wolf ? 0.18 : 0.06) * st;
    r.hips.rotation.x += 0.15 * w - 0.12 * st;
    head.rotation.x += -0.35 * w + 0.4 * st;
    if (r.jaw) r.jaw.rotation.x = 0.6 * w + 0.1;
  }
}

function batAnim(r: Rig, p: Pose): void {
  const flap = Math.sin(p.t * 17);
  const [wR, wL] = r.wings!;
  const [tR, tL] = r.wingTips!;
  wR.rotation.z = flap * 0.85;
  wL.rotation.z = -flap * 0.85;
  tR.rotation.z = Math.sin(p.t * 17 - 0.9) * 0.6;
  tL.rotation.z = -Math.sin(p.t * 17 - 0.9) * 0.6;
  r.hips.position.y = 1.25 + Math.sin(p.t * 3.1) * 0.12 - flap * 0.04;
  r.hips.rotation.set(0.15 * p.speed, 0, Math.sin(p.t * 1.7) * 0.15);
  r.head!.rotation.set(0, Math.sin(p.t * 2.2) * 0.3, 0);
  // Swoop: rise during windup, dive in on the strike
  if (p.wind >= 0 || p.strike >= 0) {
    const w = p.wind >= 0 ? easeOut(p.wind) : 0;
    const st = p.strike >= 0 ? Math.sin(Math.min(1, p.strike / 0.7) * Math.PI) : 0;
    r.body.position.y += 0.3 * w - 0.6 * st;
    r.body.position.z += -0.2 * w + 0.55 * st;
    r.hips.rotation.x += -0.4 * w + 0.7 * st;
  }
}

/** White hit flash (one material per rig). */
export function flash(r: Rig, amount: number): void {
  const m = r.mat;
  if (!m.userData.baseEmissive) m.userData.baseEmissive = m.emissive.clone();
  if (amount > 0) {
    m.emissive.setRGB(amount, amount, amount);
  } else m.emissive.copy(m.userData.baseEmissive);
}

export type { AttackStyle };
