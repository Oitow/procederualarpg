// Chunky box-built characters with bones (pivot groups) and procedural animation.
// Local space: Y up, facing +Z, right hand at −X. Pixelation turns the boxes into "sprites".

import * as THREE from 'three';
import { SLOTS, isTwoHanded, makeItem, type Item, type ModId, type Slot } from '../sim/items';
import { SKIN, dress, weaponStyle } from './gear';
import { lathe } from './cloth';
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
  // Skirt halves (robes, hauberks) pivot at the hip joints' height and follow the thighs
  r.skirts = [pivot(r.hips, 0, -0.04, 0), pivot(r.hips, 0, -0.04, 0)];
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
  const sp = r.spine!;
  L.ball(r.hips, [0.36, 0.24, 0.25], [0, -0.03, 0], under);
  L.ball(sp, [0.38, 0.6, 0.25], [0, 0.29, 0], under);
  for (let i = 0; i < 2; i++) {
    L.limb(r.thighs[i], 0.085, 0.068, 0.38, [0, -0.02, 0], SKIN);
    L.limb(r.shins[i], 0.066, 0.05, 0.38, [0, -0.02, 0], SKIN);
    L.ball(r.shoulders[i], [0.15, 0.15, 0.15], [0, -0.01, 0], SKIN);
    L.limb(r.shoulders[i], 0.064, 0.054, 0.27, [0, -0.02, 0], SKIN);
    L.limb(r.elbows[i], 0.054, 0.044, 0.25, [0, -0.01, 0], SKIN);
  }
  // Neck (where the chain sits) and a round head with a simple, readable face
  const h = r.head!;
  L.limb(sp, 0.062, 0.066, 0.12, [0, 0.67, 0.01], '#b88a62');
  const skin = '#d6a67c';
  L.ball(h, [0.27, 0.29, 0.27], [0, 0.165, 0.01], skin);
  L.ball(h, [0.21, 0.14, 0.2], [0, 0.075, 0.045], skin); // jaw + cheeks
  L.ball(h, [0.045, 0.05, 0.03], [0.058, 0.175, 0.128], '#1a120c');
  L.ball(h, [0.045, 0.05, 0.03], [-0.058, 0.175, 0.128], '#1a120c');
  L.ball(h, [0.045, 0.06, 0.05], [0, 0.135, 0.15], '#c08c62'); // nose
  L.ball(h, [0.19, 0.11, 0.09], [0, 0.055, 0.115], '#6a4628'); // short beard
  L.ball(h, [0.12, 0.035, 0.04], [0, 0.1, 0.14], '#6a4628'); // moustache
  for (const s of [-1, 1]) L.ball(h, [0.04, 0.075, 0.05], [s * 0.135, 0.14, 0.0], '#b5845c'); // ears
  // Hair: a cap over the top and back of the skull (hats cover the top)
  L.ball(h, [0.295, 0.23, 0.29], [0, 0.215, -0.028], '#3b2616');
  L.ball(h, [0.25, 0.18, 0.12], [0, 0.15, -0.095], '#3b2616');
  // Cloak bone hangs from the shoulders; aura ring on the ground
  r.cloak = pivot(sp, 0, 0.55, -0.2);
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

/** How much bigger bosses are than their kind. */
export const BOSS_SCALE = 1.9;

export function buildMonster(kind: Exclude<Kind, 'hero'>, champion: boolean, seed: number, boss?: number): Rig {
  const r =
    kind === 'rat' ? rat()
    : kind === 'bat' ? bat()
    : kind === 'skeleton' ? skeleton(champion, seed, boss !== undefined)
    : kind === 'wolf' ? wolf()
    : kind === 'bog' ? bog()
    : kind === 'spider' ? spider()
    : kind === 'archer' ? archer(champion, seed)
    : kind === 'cultist' ? cultist(seed)
    : ghoul();
  r.root.scale.setScalar(CHAR_SCALE);
  r.height *= CHAR_SCALE;
  if (boss !== undefined) {
    r.boss = boss;
    bossParts(r, boss);
    r.root.scale.setScalar(BOSS_SCALE * CHAR_SCALE);
    r.height *= BOSS_SCALE;
  } else if (champion) {
    r.root.scale.setScalar(1.3 * CHAR_SCALE);
    r.height *= 1.3;
    r.mat.color.set('#c8d4ff');
    r.mat.emissive.set('#16224a');
    r.mat.userData.baseEmissive = r.mat.emissive.clone();
  }
  return r;
}

function skeleton(champion: boolean, seed: number, boss = false): Rig {
  const r = newRig('skeleton', 1.8, 'slash');
  humanoidBones(r, { hipY: 0.86, thigh: 0.4, shin: 0.42, shoulderX: 0.22, shoulderY: 0.48, upper: 0.3, fore: 0.28, headY: 0.58 });
  const L = new Layer(r, 'body');
  const bone = '#d9d3bf';
  const dark = '#a49c86';
  const hole = '#1c1612';
  L.ball(r.hips, [0.3, 0.13, 0.17], [0, -0.02, 0], bone);
  for (let i = 0; i < 2; i++) {
    L.limb(r.thighs[i], 0.036, 0.03, 0.37, [0, -0.01, 0], bone, undefined, { seg: 6 });
    L.ball(r.shins[i], [0.085, 0.08, 0.085], [0, 0, 0], dark);
    L.limb(r.shins[i], 0.03, 0.026, 0.38, [0, -0.02, 0], bone, undefined, { seg: 6 });
    L.ball(r.feet[i], [0.09, 0.05, 0.19], [0, -0.025, 0.05], bone);
    L.ball(r.shoulders[i], [0.09, 0.09, 0.09], [0, 0, 0], dark);
    L.limb(r.shoulders[i], 0.03, 0.026, 0.28, [0, -0.01, 0], bone, undefined, { seg: 6 });
    L.limb(r.elbows[i], 0.026, 0.022, 0.26, [0, -0.01, 0], bone, undefined, { seg: 6 });
    L.ball(r.hands[i], [0.08, 0.1, 0.06], [0, -0.04, 0], bone);
  }
  const sp = r.spine!;
  // Spine of round vertebrae, a curved rib cage, collar bones
  for (let i = 0; i < 6; i++) L.ball(sp, [0.065, 0.06, 0.065], [0, 0.03 + i * 0.085, -0.07], i % 2 ? dark : bone);
  for (let i = 0; i < 4; i++) {
    const y = 0.43 - i * 0.085;
    lathe(L, sp, { seg: 12, uRange: [0.62, 1.38], rings: [[1, y], [1, y + 0.04]], sx: 0.18 - i * 0.012, sz: 0.13 - i * 0.01, pos: [0, 0, -0.02], color: new THREE.Color(i % 2 ? dark : bone), backColor: new THREE.Color(dark) });
  }
  L.ball(sp, [0.1, 0.16, 0.05], [0, 0.36, 0.1], bone); // sternum
  L.limb(sp, 0.026, 0.026, 0.42, [-0.21, 0.5, -0.01], bone, [0, 0, Math.PI / 2], { seg: 6 });
  const h = r.head!;
  // Round skull, cheek bones, dark sockets with glowing eyes
  L.ball(h, [0.25, 0.25, 0.27], [0, 0.175, -0.005], bone);
  L.ball(h, [0.19, 0.11, 0.17], [0, 0.085, 0.045], bone);
  for (const sx of [-1, 1]) {
    L.ball(h, [0.075, 0.07, 0.04], [sx * 0.056, 0.15, 0.11], hole);
    L.ball(h, [0.035, 0.035, 0.02], [sx * 0.056, 0.15, 0.128], '#ff3322', undefined, true);
  }
  L.ball(h, [0.03, 0.04, 0.02], [0, 0.1, 0.13], hole); // nose hole
  L.box(h, [0.13, 0.03, 0.02], [0, 0.05, 0.12], '#efe8d4'); // upper teeth
  r.jaw = pivot(h, 0, 0.05, 0.04);
  L.ball(r.jaw, [0.17, 0.05, 0.14], [0, -0.03, 0.035], bone);
  L.box(r.jaw, [0.12, 0.025, 0.02], [0, -0.005, 0.095], '#efe8d4');
  L.commit();
  if (boss) return r;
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

/** Skeleton archer: bare bones, a bent bow in the left hand, a quiver on the back. */
function archer(champion: boolean, seed: number): Rig {
  const r = skeleton(champion, seed * 2 + 1, true);
  r.kind = 'archer';
  r.style = 'bow';
  const L = new Layer(r, 'weapon');
  const wood = '#5a3a20';
  const hand = r.hands[1];
  // Bow: an arc of short capsules in the hand's local YZ plane, string as a thin pale box
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = -0.95 + (i / (n - 1)) * 1.9;
    const y = Math.sin(a) * 0.5;
    const z = Math.cos(a) * 0.22 - 0.05;
    L.limb(hand, 0.022, 0.018, 0.18, [0.02, -0.06 + y, 0.08 + z], wood, [a, 0, 0], { seg: 5 });
  }
  L.box(hand, [0.012, 0.82, 0.012], [0.02, -0.06, 0.03], '#d8d0b0');
  const sp = r.spine!;
  L.limb(sp, 0.07, 0.06, 0.42, [0.1, 0.62, -0.16], '#4a3020', [0.35, 0, 0.3]);
  for (let i = 0; i < 3; i++) L.box(sp, [0.015, 0.16, 0.015], [0.08 + i * 0.03, 0.72, -0.12], '#e8e0c8', [0.35, 0, 0.3]);
  L.commit();
  return r;
}

/** Ash cultist: hooded dark-red robe, a shadowed face with ember eyes, fire in the hand. */
function cultist(seed: number): Rig {
  const r = newRig('cultist', 1.8, 'cast');
  humanoidBones(r, { hipY: 0.9, thigh: 0.4, shin: 0.42, shoulderX: 0.25, shoulderY: 0.46, upper: 0.3, fore: 0.28, headY: 0.57 });
  const L = new Layer(r, 'body');
  const dark = '#1a1214';
  const sp = r.spine!;
  L.ball(r.hips, [0.34, 0.22, 0.24], [0, -0.03, 0], dark);
  L.ball(sp, [0.36, 0.58, 0.24], [0, 0.29, 0], dark);
  for (let i = 0; i < 2; i++) {
    L.limb(r.thighs[i], 0.08, 0.065, 0.38, [0, -0.02, 0], dark);
    L.limb(r.shins[i], 0.062, 0.05, 0.38, [0, -0.02, 0], dark);
    L.ball(r.feet[i], [0.1, 0.06, 0.2], [0, -0.03, 0.04], '#2a1a14');
    L.ball(r.shoulders[i], [0.14, 0.14, 0.14], [0, -0.01, 0], dark);
    L.limb(r.shoulders[i], 0.06, 0.05, 0.27, [0, -0.02, 0], dark);
    L.limb(r.elbows[i], 0.05, 0.04, 0.25, [0, -0.01, 0], '#8a6a5a');
  }
  const h = r.head!;
  L.ball(h, [0.24, 0.26, 0.24], [0, 0.16, 0.0], '#0c0808');
  for (const sx of [-1, 1]) L.ball(h, [0.045, 0.03, 0.02], [sx * 0.055, 0.16, 0.115], '#ff8a2a', undefined, true);
  // Fire in the right hand
  L.add(r.hands[0], 'ico', [0.11, 0.11, 0.11], [0, -0.06, 0.05], '#ff7a2a', undefined, true);
  L.commit();
  const g = { rng: (seed * 2654435761) | 0, nextId: 1 };
  const robe = makeItem(g, 8, { base: 'robe', rarity: 0, tier: 3, mods: seed % 2 ? ['tattered'] : ['charred'] });
  robe.look = 20 + (seed % 10);
  const hood = makeItem(g, 8, { base: 'hood', rarity: 0, tier: 3, mods: ['tattered'] });
  hood.look = 20 + (seed % 10);
  dress(r, 'chest', robe, false);
  dress(r, 'head', hood, false);
  return r;
}

/** Crawling spider: round abdomen, small head with a cluster of red eyes, eight jointed legs. */
function spider(): Rig {
  const r = newRig('spider', 0.5, 'bite');
  r.hips.position.y = r.hipY = 0.26;
  const L = new Layer(r, 'body');
  const body = '#2e2834';
  const dark = '#1c1820';
  const mark = '#7a2a2a';
  L.ball(r.hips, [0.42, 0.34, 0.5], [0, 0.06, -0.22], body);
  L.ball(r.hips, [0.16, 0.05, 0.22], [0, 0.22, -0.24], mark); // red hourglass mark
  r.spine = pivot(r.hips, 0, 0, 0.04);
  L.ball(r.spine, [0.26, 0.2, 0.26], [0, 0, 0.05], dark);
  r.head = pivot(r.spine, 0, 0.02, 0.18);
  L.ball(r.head, [0.17, 0.13, 0.15], [0, 0, 0.02], body);
  for (const [x, y] of [[-0.04, 0.04], [0.04, 0.04], [-0.07, 0.0], [0.07, 0.0]] as const) L.ball(r.head, [0.035, 0.035, 0.02], [x, y, 0.09], '#ff3a2a', undefined, true);
  for (const sx of [-1, 1]) L.add(r.head, 'cone4', [0.03, 0.08, 0.03], [sx * 0.03, -0.06, 0.08], '#c8c0a0', [Math.PI - 0.4, 0, 0]);
  // Legs: four per side, splayed out, knee up
  for (let i = 0; i < 8; i++) {
    const sx = i % 2 ? 1 : -1;
    const k = Math.floor(i / 2);
    const leg = pivot(r.spine, sx * 0.1, 0, 0.12 - k * 0.08);
    leg.rotation.y = sx * (0.9 - k * 0.45) * (k < 2 ? 1 : 1) + (k >= 2 ? sx * 0.0 : 0);
    L.limb(leg, 0.03, 0.022, 0.24, [0, 0, 0], body, [0, 0, -sx * 2.1], { seg: 5 });
    const low = pivot(leg, sx * 0.2, 0.12, 0);
    L.limb(low, 0.022, 0.012, 0.34, [0, 0, 0], dark, [0, 0, -sx * 0.45], { seg: 5 });
    r.thighs.push(leg);
    r.shins.push(low);
  }
  L.commit();
  return r;
}

function ghoul(): Rig {
  const r = newRig('ghoul', 1.5, 'claw');
  humanoidBones(r, { hipY: 0.66, thigh: 0.32, shin: 0.32, shoulderX: 0.34, shoulderY: 0.5, upper: 0.42, fore: 0.42, headY: 0.6 });
  r.spine!.rotation.x = 0.5;
  const L = new Layer(r, 'body');
  const skin = '#5c7a4a';
  const dark = '#3d5231';
  const claw = '#cfc8a8';
  L.ball(r.hips, [0.42, 0.26, 0.32], [0, 0, 0], '#3a3326');
  for (let i = 0; i < 2; i++) {
    L.limb(r.thighs[i], 0.1, 0.075, 0.28, [0, -0.01, 0], dark);
    L.limb(r.shins[i], 0.075, 0.058, 0.28, [0, -0.01, 0], skin);
    L.ball(r.feet[i], [0.17, 0.08, 0.27], [0, -0.03, 0.06], dark);
    L.ball(r.shoulders[i], [0.19, 0.19, 0.19], [0, -0.01, 0], skin);
    L.limb(r.shoulders[i], 0.08, 0.065, 0.4, [0, -0.02, 0], skin);
    L.limb(r.elbows[i], 0.065, 0.05, 0.38, [0, -0.01, 0], '#526e42');
    L.ball(r.hands[i], [0.14, 0.11, 0.14], [0, -0.03, 0], skin);
    for (const cx of [-0.045, 0, 0.045]) L.add(r.hands[i], 'cone', [0.035, 0.13, 0.035], [cx, -0.11, 0.04], claw, [Math.PI - 0.4, 0, 0]);
  }
  const sp = r.spine!;
  L.ball(sp, [0.58, 0.66, 0.44], [0, 0.32, 0], skin);
  L.ball(sp, [0.4, 0.3, 0.34], [0, 0.56, -0.08], dark); // hunched back
  L.ball(sp, [0.36, 0.2, 0.12], [0, 0.18, 0.17], '#6a8a56'); // belly
  for (let i = 0; i < 4; i++) L.ball(sp, [0.07, 0.07, 0.07], [0, 0.16 + i * 0.14, -0.22 - Math.sin(i * 0.9) * 0.03], claw);
  const h = r.head!;
  r.head!.rotation.x = -0.5;
  L.ball(h, [0.3, 0.27, 0.33], [0, 0.12, 0.1], skin);
  L.ball(h, [0.27, 0.07, 0.12], [0, 0.2, 0.21], dark); // brow ridge
  for (const sx of [-1, 1]) L.ball(h, [0.05, 0.045, 0.03], [sx * 0.07, 0.16, 0.255], '#ffd23a', undefined, true);
  for (const sx of [-1, 1]) L.ball(h, [0.05, 0.1, 0.04], [sx * 0.15, 0.18, 0.04], dark, [0, 0, sx * 0.6]); // ragged ears
  r.jaw = pivot(h, 0, 0.02, 0.12);
  L.ball(r.jaw, [0.25, 0.09, 0.25], [0, -0.03, 0.06], dark);
  for (const tx of [-0.07, -0.025, 0.025, 0.07]) L.add(r.jaw, 'cone4', [0.025, 0.05, 0.02], [tx, 0.025, 0.17], '#e8e0c0');
  L.commit();
  return r;
}

function rat(): Rig {
  const r = newRig('rat', 0.55, 'bite');
  r.hips.position.y = r.hipY = 0.24;
  const L = new Layer(r, 'body');
  const fur = '#6f6052';
  const fur2 = '#7d6c5c';
  const fwd: [number, number, number] = [-Math.PI / 2, 0, 0];
  const back: [number, number, number] = [Math.PI / 2, 0, 0];
  L.ball(r.hips, [0.34, 0.28, 0.42], [0, 0, -0.08], fur);
  r.spine = pivot(r.hips, 0, 0.02, 0.1);
  L.ball(r.spine, [0.3, 0.25, 0.32], [0, 0, 0.07], fur2);
  r.head = pivot(r.spine, 0, 0.04, 0.26);
  L.ball(r.head, [0.21, 0.18, 0.22], [0, 0, 0.04], fur2);
  L.limb(r.head, 0.075, 0.03, 0.13, [0, -0.025, 0.11], '#8c7a6a', fwd); // snout
  L.ball(r.head, [0.05, 0.04, 0.04], [0, -0.01, 0.27], '#d09a9a');
  for (const sx of [-1, 1]) {
    L.ball(r.head, [0.1, 0.11, 0.03], [sx * 0.08, 0.12, -0.01], '#a8857a', [0, sx * 0.3, 0]);
    L.ball(r.head, [0.045, 0.045, 0.03], [sx * 0.065, 0.04, 0.13], '#ff3322', undefined, true);
    L.box(r.head, [0.025, 0.05, 0.02], [sx * 0.022, -0.085, 0.22], '#efe6d0');
  }
  for (const [x, z, parent] of [[-0.13, 0.12, r.spine], [0.13, 0.12, r.spine], [-0.13, -0.14, r.hips], [0.13, -0.14, r.hips]] as const) {
    const leg = pivot(parent, x, -0.08, z);
    L.limb(leg, 0.042, 0.026, 0.13, [0, 0, 0], '#4f443a', undefined, { seg: 6 });
    L.ball(leg, [0.075, 0.035, 0.1], [0, -0.15, 0.02], '#c8a090');
    r.thighs.push(leg);
  }
  r.tail = [];
  let parent: THREE.Object3D = r.hips;
  for (let i = 0; i < 4; i++) {
    const seg = pivot(parent, 0, i === 0 ? 0.02 : 0, i === 0 ? -0.26 : -0.17);
    const rad = 0.028 - i * 0.005;
    L.limb(seg, rad, rad * 0.8, 0.17, [0, 0, 0], '#b08a7e', back, { seg: 6 });
    r.tail.push(seg);
    parent = seg;
  }
  L.commit();
  return r;
}

function wolf(): Rig {
  const r = newRig('wolf', 0.95, 'bite');
  r.hips.position.y = r.hipY = 0.56;
  const L = new Layer(r, 'body');
  const fur = '#4a4f5a';
  const dark = '#30333b';
  const light = '#5a606c';
  const fwd: [number, number, number] = [-Math.PI / 2, 0, 0];
  L.ball(r.hips, [0.32, 0.32, 0.5], [0, 0, -0.12], fur);
  r.spine = pivot(r.hips, 0, 0.03, 0.1);
  L.ball(r.spine, [0.4, 0.42, 0.46], [0, 0.02, 0.12], fur);
  L.ball(r.spine, [0.3, 0.2, 0.52], [0, 0.17, 0.02], dark); // mane along the back
  L.ball(r.spine, [0.26, 0.22, 0.2], [0, -0.06, 0.26], light); // chest ruff
  r.head = pivot(r.spine, 0, 0.16, 0.36);
  L.ball(r.head, [0.26, 0.23, 0.25], [0, 0.02, 0.04], fur);
  L.limb(r.head, 0.08, 0.045, 0.2, [0, -0.02, 0.12], light, fwd); // muzzle
  L.ball(r.head, [0.06, 0.05, 0.05], [0, 0.0, 0.36], '#111');
  L.add(r.head, 'cone', [0.09, 0.15, 0.07], [0.08, 0.19, -0.01], dark, [-0.15, 0, -0.2]);
  L.add(r.head, 'cone', [0.09, 0.15, 0.07], [-0.08, 0.19, -0.01], dark, [-0.15, 0, 0.2]);
  L.ball(r.head, [0.045, 0.035, 0.02], [0.07, 0.07, 0.16], '#9ad8ff', undefined, true);
  L.ball(r.head, [0.045, 0.035, 0.02], [-0.07, 0.07, 0.16], '#9ad8ff', undefined, true);
  r.jaw = pivot(r.head, 0, -0.07, 0.14);
  L.limb(r.jaw, 0.05, 0.03, 0.17, [0, -0.015, 0.0], '#3a3e48', fwd, { seg: 6 });
  L.box(r.jaw, [0.08, 0.03, 0.02], [0, 0.015, 0.15], '#efe6d0');
  for (const [x, z, parent] of [[-0.13, 0.18, r.spine], [0.13, 0.18, r.spine], [-0.12, -0.24, r.hips], [0.12, -0.24, r.hips]] as const) {
    const leg = pivot(parent, x, -0.08, z);
    L.limb(leg, 0.07, 0.048, 0.25, [0, 0, 0], fur);
    const low = pivot(leg, 0, -0.26, 0);
    L.limb(low, 0.045, 0.036, 0.2, [0, 0, 0], dark, undefined, { seg: 6 });
    L.ball(low, [0.09, 0.05, 0.13], [0, -0.22, 0.03], dark);
    r.thighs.push(leg);
    r.shins.push(low);
  }
  r.tail = [];
  let parent: THREE.Object3D = r.hips;
  for (let i = 0; i < 2; i++) {
    const seg = pivot(parent, 0, i === 0 ? 0.1 : 0, i === 0 ? -0.34 : -0.24);
    L.limb(seg, 0.065 - i * 0.012, 0.055 - i * 0.02, 0.24, [0, 0, 0], i ? dark : fur, [Math.PI / 2, 0, 0]);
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
  L.ball(r.hips, [0.21, 0.27, 0.22], [0, 0, 0], fur);
  r.head = pivot(r.hips, 0, 0.16, 0.04);
  L.ball(r.head, [0.18, 0.16, 0.17], [0, 0.03, 0.02], fur);
  L.add(r.head, 'cone', [0.07, 0.15, 0.05], [0.06, 0.16, 0.0], fur, [0, 0, -0.2]);
  L.add(r.head, 'cone', [0.07, 0.15, 0.05], [-0.06, 0.16, 0.0], fur, [0, 0, 0.2]);
  L.ball(r.head, [0.04, 0.04, 0.02], [0.045, 0.05, 0.1], '#ff4433', undefined, true);
  L.ball(r.head, [0.04, 0.04, 0.02], [-0.045, 0.05, 0.1], '#ff4433', undefined, true);
  L.add(r.head, 'cone4', [0.025, 0.05, 0.02], [0.025, -0.035, 0.09], '#efe6d0', [Math.PI, 0, 0]);
  L.add(r.head, 'cone4', [0.025, 0.05, 0.02], [-0.025, -0.035, 0.09], '#efe6d0', [Math.PI, 0, 0]);
  r.wings = [];
  r.wingTips = [];
  const side: [number, number, number] = [0, 0, Math.PI / 2];
  for (const s of [-1, 1]) {
    const w = pivot(r.hips, s * 0.1, 0.06, 0);
    const sideRot: [number, number, number] = [0, 0, s * side[2]];
    L.box(w, [0.32, 0.025, 0.28], [s * 0.16, 0, -0.04], '#362a44');
    L.limb(w, 0.025, 0.02, 0.32, [0, 0.01, 0.1], '#2a2036', sideRot, { seg: 6 });
    const tip = pivot(w, s * 0.32, 0, 0);
    // Scalloped membrane: a few rounded lobes along the trailing edge
    L.box(tip, [0.3, 0.02, 0.2], [s * 0.15, 0, -0.03], '#3e3050');
    for (let k = 0; k < 3; k++) L.ball(tip, [0.1, 0.02, 0.1], [s * (0.05 + k * 0.1), 0, -0.13], '#3e3050');
    L.limb(tip, 0.02, 0.012, 0.3, [0, 0.01, 0.07], '#2a2036', sideRot, { seg: 6 });
    r.wings.push(w);
    r.wingTips.push(tip);
  }
  for (const s of [-1, 1]) L.limb(r.hips, 0.022, 0.016, 0.1, [s * 0.05, -0.12, 0], '#2a2036', undefined, { seg: 6 });
  L.commit();
  return r;
}

function bog(): Rig {
  const r = newRig('bog', 0.85, 'bite');
  r.hips.position.y = r.hipY = 0.3;
  const L = new Layer(r, 'body');
  const skin = '#4a5a3a';
  const dark = '#33402a';
  const belly = '#7a7a52';
  // Round, squat body with a pale belly and mossy lumps; reeds grow out of its back
  L.ball(r.hips, [0.66, 0.5, 0.64], [0, 0.06, -0.04], skin);
  L.ball(r.hips, [0.5, 0.3, 0.42], [0, -0.07, 0.1], belly);
  for (const [x, y, z, d] of [[0.16, 0.27, -0.1, 0.16], [-0.14, 0.26, 0.02, 0.14], [0.02, 0.3, -0.2, 0.15], [-0.2, 0.18, -0.22, 0.12]] as const) L.ball(r.hips, [d, d * 0.7, d], [x, y, z], dark);
  for (const [x, z, a] of [[0.08, -0.12, 0.2], [-0.06, -0.16, -0.25], [0.0, -0.05, 0.05]] as const) {
    L.limb(r.hips, 0.012, 0.01, 0.34, [x, 0.6, z], '#6a5a32', [0, 0, a], { seg: 5 });
    L.ball(r.hips, [0.035, 0.08, 0.035], [x - Math.sin(a) * 0.0, 0.62, z], '#4a3420');
  }
  r.spine = pivot(r.hips, 0, 0.04, 0.2);
  r.head = pivot(r.spine, 0, 0.04, 0.12);
  L.ball(r.head, [0.5, 0.26, 0.34], [0, 0.02, 0.06], skin);
  for (const sx of [-1, 1]) {
    L.ball(r.head, [0.12, 0.12, 0.12], [sx * 0.13, 0.15, 0.06], '#b8b060');
    L.ball(r.head, [0.05, 0.06, 0.03], [sx * 0.135, 0.16, 0.115], '#ffd23a', undefined, true);
  }
  r.jaw = pivot(r.head, 0, -0.06, -0.02);
  L.ball(r.jaw, [0.46, 0.1, 0.34], [0, -0.03, 0.1], dark);
  for (let i = 0; i < 5; i++) L.add(r.jaw, 'cone4', [0.025, 0.05, 0.02], [-0.12 + i * 0.06, 0.03, 0.24 - Math.abs(i - 2) * 0.02], '#e0d8b0');
  for (const [x, z, parent] of [[-0.24, 0.04, r.spine], [0.24, 0.04, r.spine], [-0.26, -0.2, r.hips], [0.26, -0.2, r.hips]] as const) {
    const leg = pivot(parent, x, -0.12, z);
    L.limb(leg, 0.075, 0.05, 0.12, [0, 0, 0], skin, [0, 0, -Math.sign(x) * 0.4]);
    L.ball(leg, [0.13, 0.05, 0.16], [Math.sign(x) * 0.05, -0.15, 0.03], dark);
    r.thighs.push(leg);
  }
  L.commit();
  return r;
}

/** Boss extras per zone: crowns, horns, armour, glowing marks; recoloured body. */
function bossParts(r: Rig, zone: number): void {
  const L = new Layer(r, 'boss');
  const g = { rng: 4242 + zone, nextId: 1 };
  const bone = '#e8dcc0';
  const gold = '#e8b84a';
  switch (zone % 4) {
    case 0: {
      // Grimmfang: bone spikes along the back, horns, burning red eyes, dark fur
      r.mat.color.set('#b8a8c8');
      for (let i = 0; i < 5; i++) L.add(i < 3 ? r.spine! : r.hips, 'cone', [0.07, 0.2 - i * 0.02, 0.07], [0, 0.26 - i * 0.02, i < 3 ? 0.18 - i * 0.12 : 0.02 - (i - 3) * 0.16], bone, [-0.5, 0, 0]);
      for (const sx of [-1, 1]) {
        L.add(r.head!, 'cone', [0.07, 0.22, 0.07], [sx * 0.1, 0.17, -0.06], bone, [-0.9, 0, -sx * 0.5]);
        L.ball(r.head!, [0.06, 0.045, 0.02], [sx * 0.07, 0.07, 0.165], '#ff3322', undefined, true);
      }
      break;
    }
    case 1: {
      // Morgrath: golden crown, rune axe, tattered cape, violet eyes
      r.cloak = pivot(r.spine!, 0, 0.52, -0.12);
      dress(r, 'head', makeItem(g, 20, { base: 'crown', rarity: 2, tier: 4, mods: ['gems'] }), false);
      dress(r, 'weapon', makeItem(g, 20, { base: 'axe', rarity: 2, tier: 3, mods: ['runes', 'spiked'] }), false);
      dress(r, 'cloak', makeItem(g, 20, { base: 'rag', rarity: 0, tier: 3, mods: ['tattered', 'holes'] }), false);
      r.style = 'slash';
      for (const sx of [-1, 1]) {
        L.ball(r.head!, [0.04, 0.04, 0.02], [sx * 0.056, 0.15, 0.13], '#c070ff', undefined, true);
        L.add(r.shoulders[sx < 0 ? 0 : 1], 'cone', [0.06, 0.16, 0.06], [sx * 0.04, 0.08, 0], bone, [0, 0, -sx * 0.4]);
        L.ball(r.shoulders[sx < 0 ? 0 : 1], [0.15, 0.1, 0.15], [0, 0.02, 0], '#3a3442');
      }
      break;
    }
    case 2: {
      // Vargul: great horns, iron shoulder plates with spikes, a heavy belt, reddish skin
      r.mat.color.set('#d8a8a0');
      for (const sx of [-1, 1]) {
        L.add(r.head!, 'cone', [0.09, 0.3, 0.09], [sx * 0.14, 0.24, 0.05], bone, [-0.3, 0, -sx * 0.7]);
        const sh = r.shoulders[sx < 0 ? 0 : 1];
        L.ball(sh, [0.27, 0.17, 0.25], [sx * 0.02, 0.05, 0], '#5a5e66');
        for (let k = 0; k < 3; k++) L.add(sh, 'cone4', [0.05, 0.13, 0.05], [sx * 0.04, 0.14, -0.08 + k * 0.08], '#aeb8bf', [0, 0, -sx * 0.3]);
        L.ball(r.head!, [0.065, 0.055, 0.02], [sx * 0.07, 0.16, 0.265], '#ff7a1a', undefined, true);
      }
      lathe(L, r.hips, { seg: 14, rings: [[0.23, -0.04], [0.235, 0.02], [0.23, 0.08]], sz: 0.8, color: new THREE.Color('#3a2a1a') });
      L.ball(r.hips, [0.12, 0.1, 0.04], [0, 0.02, 0.2], gold);
      break;
    }
    default: {
      // Mutter Schlick: crown of glowing mushrooms, pustules, slimy green
      r.mat.color.set('#a8c8a0');
      for (let i = 0; i < 5; i++) {
        const a = -1 + i * 0.5;
        const x = Math.sin(a) * 0.2;
        const z = -0.08 + Math.cos(a) * 0.06;
        L.limb(r.hips, 0.025, 0.02, 0.1, [x, 0.38, z], '#d8d0b0', [Math.PI, 0, 0], { seg: 6 });
        L.ball(r.hips, [0.13, 0.06, 0.13], [x, 0.49, z], i % 2 ? '#c84a3a' : '#d8a04a');
      }
      for (const [x, y, z] of [[0.24, 0.12, 0.05], [-0.22, 0.2, -0.1], [0.1, 0.24, -0.25], [-0.26, 0.02, 0.1]] as const) L.ball(r.hips, [0.06, 0.06, 0.06], [x, y, z], '#9aff6a', undefined, true);
    }
  }
  if (L.parts.length) L.commit();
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
  /** Hero combo finisher shape ('circle' spin, 'line' lunge, 'smash', 'cone' wide cleave). */
  finisher?: string;
  /** Extra body turn (whirlwind / spin finisher), radians. */
  spin?: number;
  /** Dodge roll progress 0..1 (−1: none). */
  roll?: number;
}

type Key = [number, number, number, number, number, number]; // shoulderX, shoulderZ, elbow, spineY, spineX, lunge
const READY: Key = [-0.45, 0.05, -0.5, 0, 0.04, 0];
const KEYS: Record<string, [Key, Key]> = {
  slash0: [[-2.3, -1.0, -0.6, -0.6, -0.1, 0], [-1.0, 0.75, -0.1, 0.55, 0.15, 0.14]],
  slash1: [[-1.5, 0.9, -1.3, 0.5, 0, 0], [-1.25, -0.95, -0.1, -0.5, 0.1, 0.12]],
  smash0: [[-3.0, -0.2, -1.3, -0.2, -0.3, -0.05], [-0.7, 0.05, -0.05, 0.1, 0.45, 0.2]],
  stab0: [[-0.9, -0.15, -1.9, -0.4, -0.05, -0.06], [-1.6, 0.05, 0.0, 0.3, 0.12, 0.28]],
  claw0: [[-2.4, -0.5, -0.4, -0.3, -0.2, 0], [-0.6, 0.45, -0.2, 0.3, 0.4, 0.18]],
  bow0: [[-1.55, 0.35, -1.9, -0.5, 0, -0.04], [-1.5, 0.25, -0.6, -0.45, 0, 0]],
  cast0: [[-2.6, -0.3, -0.4, -0.1, -0.15, -0.04], [-1.4, 0.1, -0.1, 0.1, 0.25, 0.1]],
  spin0: [[-1.6, 1.2, -0.2, -1.2, 0.05, 0], [-1.6, -1.2, -0.2, 1.4, 0.1, 0.05]],
  thrust0: [[-0.7, -0.2, -2.0, -0.6, -0.05, -0.1], [-1.65, 0.05, 0.0, 0.45, 0.15, 0.45]],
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
  else if (r.style === 'bow') name = 'bow0';
  else if (r.style === 'cast') name = 'cast0';
  // Hero combo finishers: spin (axe), overhead smash (mace), lunge (dagger)
  if (r.kind === 'hero' && p.finisher) name = p.finisher === 'circle' ? 'spin0' : p.finisher === 'line' ? 'thrust0' : p.finisher === 'smash' ? 'smash0' : 'slash1';
  const [wind, hit] = KEYS[name];
  if (p.wind >= 0) return mix(READY, wind, easeOut(p.wind));
  if (p.strike < 0.3) return mix(wind, hit, easeIn(p.strike / 0.3));
  return mix(hit, READY, (p.strike - 0.3) / 0.7);
}

export function animate(r: Rig, p: Pose): void {
  r.body.position.set(0, 0, 0);
  r.body.rotation.set(0, 0, 0);
  if (r.kind === 'spider') spiderAnim(r, p);
  else if (r.kind === 'rat' || r.kind === 'wolf' || r.kind === 'bog') quadruped(r, p);
  else if (r.kind === 'bat') batAnim(r, p);
  else humanoid(r, p);
  if (p.spin) r.body.rotation.y = p.spin;
  if (p.roll !== undefined && p.roll >= 0) {
    // Dodge roll: tuck and tumble forward
    const k = Math.sin(p.roll * Math.PI);
    r.body.rotation.x = p.roll * Math.PI * 2;
    r.body.position.y = 0.55 * k;
    r.body.position.z = 0.1 * k;
  }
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
  const stiff = r.kind === 'skeleton' || r.kind === 'archer';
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
  r.hips.position.y = (r.kind === 'hero' ? 0.92 : r.kind === 'ghoul' ? 0.66 : r.kind === 'cultist' ? 0.9 : 0.86) + Math.abs(c) * 0.045 * sp - 0.03 * sp;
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
    if (r.style === 'bow') {
      // Bow arm stretched toward the target, the right hand draws the string
      sL.rotation.x = -1.55;
      sL.rotation.z = -0.2;
      eL.rotation.x = 0;
    } else if (r.style === 'claw' || r.style === 'cast') {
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
  // Skirt halves follow the thighs (most of the way) so legs don't poke through robes
  if (r.skirts) for (let i = 0; i < 2; i++) r.skirts[i].rotation.x = r.thighs[i].rotation.x * 0.8;
}

function quadruped(r: Rig, p: Pose): void {
  const wolf = r.kind === 'wolf';
  const bogK = r.kind === 'bog';
  const sp = p.speed;
  const f = wolf ? 1 : bogK ? 1.2 : 1.6;
  const ph = p.phase * f;
  // Trot: diagonal pairs (front-right with back-left)
  const legs = r.thighs;
  const offs = [0, Math.PI, Math.PI, 0];
  legs.forEach((l, i) => {
    l.rotation.x = Math.sin(ph + offs[i]) * (wolf ? 0.7 : 0.9) * sp;
  });
  r.shins.forEach((l, i) => (l.rotation.x = Math.max(0, Math.cos(ph + offs[i])) * 0.9 * sp * (i < 2 ? -1 : 1)));
  const base = r.hipY ?? 0.24;
  // The bog creature waddles and breathes with its whole body
  r.hips.position.y = base + Math.abs(Math.sin(ph)) * (wolf ? 0.05 : bogK ? 0.07 : 0.025) * sp + Math.sin(p.t * 2) * (bogK ? 0.02 : 0.006);
  if (bogK) r.hips.scale.set(1 + Math.sin(p.t * 2) * 0.03, 1 - Math.sin(p.t * 2) * 0.03, 1);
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

function spiderAnim(r: Rig, p: Pose): void {
  const sp = p.speed;
  const ph = p.phase * 2.2;
  r.thighs.forEach((l, i) => {
    const sx = i % 2 ? 1 : -1;
    const k = Math.floor(i / 2);
    const off = (k + (i % 2)) % 2 ? Math.PI : 0;
    l.rotation.x = Math.sin(ph + off) * 0.35 * sp;
    l.rotation.z = Math.max(0, Math.cos(ph + off)) * 0.35 * sp * sx;
    l.rotation.y = sx * (0.9 - k * 0.45) + Math.sin(ph + off) * 0.25 * sp;
  });
  r.hips.position.y = (r.hipY ?? 0.26) + Math.abs(Math.sin(ph)) * 0.02 * sp + Math.sin(p.t * 5) * 0.006;
  r.head!.rotation.set(Math.sin(p.t * 4) * 0.05, Math.sin(p.t * 1.3) * 0.15, 0);
  if (p.wind >= 0 || p.strike >= 0) {
    const w = p.wind >= 0 ? easeOut(p.wind) : 0;
    const st = p.strike >= 0 ? Math.sin(Math.min(1, p.strike / 0.6) * Math.PI) : 0;
    r.body.position.z += -0.1 * w + 0.32 * st;
    r.body.position.y += 0.12 * st;
    r.hips.rotation.x = 0.25 * w - 0.2 * st;
  } else r.hips.rotation.x = 0;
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
