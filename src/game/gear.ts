// Visible equipment: every slot is a layer on the hero's bones. Cloth, leather and metal pieces
// are built from subdivided surfaces (cloth.ts) so procedural looks can cut holes, tear hems,
// dent and stain them. Material tier sets the base colours (rusty iron → steel → blackened →
// rune steel, leather and cloth tiers), rarity adds trims and glowing gems (magic blue, rare
// gold, unique orange). Changing an item rebuilds only that slot's layer.

import * as THREE from 'three';
import { BASE_BY_ID, type Item, type Slot } from '../sim/items';
import { appearance, type Appearance } from '../sim/looks';
import { lathe, noise3, sheet, type Surface, type SurfacePoint, type V3 } from './cloth';
import { Layer, clearLayer, type AttackStyle, type Rig } from './parts';

const METAL = ['#7c5236', '#6f757b', '#aeb8bf', '#383a42', '#5d6d92'];
const METAL_HI = ['#9c6c46', '#8f969c', '#d8e0e5', '#56596a', '#8ea6d8'];
const LEATHER = ['#4e3524', '#6b4a2c', '#7d5a36', '#3b2a20', '#8a2e24'];
const CLOTH = ['#5e574a', '#4f5a6e', '#33467a', '#5a2f6a', '#d8d0b8'];
/** Dyes for cloth per tier (picked by the item's look seed): drab → rich → noble. */
const DYES = [
  ['#5e574a', '#6a5a44', '#4e5448', '#5a4a3e'],
  ['#4f5a6e', '#5a6a44', '#7a4a3a', '#6a6250'],
  ['#33467a', '#7a2a2a', '#2f5a3a', '#6a4a7a'],
  ['#5a2f6a', '#2a2a36', '#6a1e2a', '#1e3a5a'],
  ['#d8d0b8', '#c8a84a', '#e0e4ec', '#7a1e1e'],
];
const LEATHERS = [
  ['#4e3524', '#5a4030', '#3e3026'],
  ['#6b4a2c', '#5e4a36', '#7a5232'],
  ['#7d5a36', '#5a3a26', '#8a6a42'],
  ['#3b2a20', '#2a2a2a', '#4a2a22'],
  ['#8a2e24', '#2a3a4a', '#5a4a2a'],
];
const JEWEL = ['#b87a4a', '#c8ccd2', '#e8b84a', '#9fe0ff', '#e0e8ff'];
const BONE = ['#a89c80', '#d9d3bf', '#cfc2a0', '#e8dcc0', '#b8b0d8'];
const WOOD = '#4a3320';
export const GOLD = '#e8b84a';
export const RARITY_COLORS = ['#c9c4b8', '#6f9cff', '#ffd25a', '#ff8c3a'];
const TRIM = [null, '#3f6fd8', '#d8a93a', '#e07a2a'];
const GLOW = ['#ffe8a0', '#6aa8ff', '#ffd860', '#ff7a2a'];
/** Aura colours per base type. */
export const AURA_COLORS: Record<string, string> = { ember: '#ff7a2a', frost: '#8fd8ff', shadow: '#a070ff', holy: '#ffe08a' };

export const SKIN = '#c99a70';
const LINEN = '#a8987a';

export interface Look {
  main: THREE.Color;
  hi: THREE.Color;
  dark: THREE.Color;
  /** Inner side (lining), seen through holes and under brims. */
  lining: THREE.Color;
  trim: THREE.Color | null;
  glow: string;
  rarity: number;
  tier: number;
  /** Procedural surface modifiers of this item. */
  sf: Surface;
  /** The item's procedural appearance (modifiers → holes, tatters, decorations …). */
  app: Appearance;
}

const PATCHES = ['#c8a066', '#7a9ac8', '#b8503a', '#8aa860'].map((c) => new THREE.Color(c));
const FROST_TINT = new THREE.Color('#bfe6ff');
const FLAME_TINT = new THREE.Color('#5a1a0e');

function look(it: Item): Look {
  const b = BASE_BY_ID[it.base];
  const t = it.tier;
  const src = b.kind === 'metal' ? METAL : b.kind === 'leather' ? LEATHER : b.kind === 'cloth' ? CLOTH : b.kind === 'bone' ? BONE : JEWEL;
  const dyes = b.kind === 'cloth' ? DYES[t] : b.kind === 'leather' ? LEATHERS[t] : null;
  const main = new THREE.Color(it.base === 'goldchain' ? GOLD : dyes ? dyes[Math.floor(it.look / 10) % dyes.length] : src[t]);
  // Small per-item variation
  main.offsetHSL(((it.look % 7) - 3) * 0.006, 0, ((it.look % 5) - 2) * 0.01);
  const hi = new THREE.Color(b.kind === 'metal' ? METAL_HI[t] : main).offsetHSL(0, 0, b.kind === 'metal' ? 0 : 0.07);
  const dark = main.clone().multiplyScalar(0.6);
  const trimHex = TRIM[it.rarity];
  const app = appearance(it);
  const sf: Surface = {
    seed: app.seed,
    holes: app.holes,
    tatter: app.tatter,
    jag: app.jag,
    dent: app.dent,
    rust: app.rust,
    char: app.char,
    patches: app.patches.map((p) => ({ ...p, color: main.clone().offsetHSL(0.15 + p.dye * 0.2, 0.08, 0.14).lerp(PATCHES[p.dye], 0.35) })),
    gild: app.gilded,
    tint: app.element === 'frost' ? FROST_TINT : app.element === 'flame' ? FLAME_TINT : undefined,
    tintK: app.element === 'frost' ? 0.4 : app.element === 'flame' ? 0.35 : 0,
    collect: [],
  };
  return {
    main,
    hi,
    dark,
    lining: main.clone().multiplyScalar(0.2),
    trim: app.gilded ? new THREE.Color(GOLD) : trimHex ? new THREE.Color(trimHex) : null,
    glow: GLOW[it.rarity],
    rarity: it.rarity,
    tier: t,
    sf,
    app,
  };
}

/** The attack style a weapon base asks for. */
export function weaponStyle(it?: Item): AttackStyle {
  if (!it) return 'stab';
  return ({ sword: 'slash', dagger: 'stab', axe: 'slash', mace: 'smash', staff: 'stab' } as Record<string, AttackStyle>)[it.base] ?? 'slash';
}

/**
 * Rebuild the meshes of one slot. `defaults` = draw the hero's plain clothes / hair / bare hands
 * when the slot is empty (monsters wear nothing by default).
 */
export function dress(r: Rig, slot: Slot, it: Item | undefined, defaults: boolean, hidden = false): void {
  clearLayer(r, slot);
  if (hidden) return;
  if (!it && !defaults) return;
  const L = new Layer(r, slot);
  const k = it ? look(it) : undefined;
  switch (slot) {
    case 'head':
      if (it && k) head(r, L, it, k);
      break;
    case 'neck':
      if (it && k) neck(r, L, it, k);
      break;
    case 'ears':
      if (it && k) ears(r, L, it, k);
      break;
    case 'ring1':
    case 'ring2':
      if (it && k) ring(r, L, slot === 'ring1' ? 0 : 1, k);
      break;
    case 'chest':
      chest(r, L, it, k);
      break;
    case 'cloak':
      if (it && k) cloak(r, L, it, k);
      break;
    case 'gloves':
      gloves(r, L, it, k);
      break;
    case 'legs':
      legs(r, L, it, k);
      break;
    case 'feet':
      feet(r, L, it, k);
      break;
    case 'weapon':
      if (it && k) weapon(r, L, it, k);
      break;
    case 'offhand':
      if (it && k) offhand(r, L, it, k);
      break;
    case 'aura':
      if (it && k) aura(r, L, it, k);
      break;
  }
  if (it && k && slot !== 'aura') decorate(L, k);
  if (L.parts.length) L.commit();
}

// ------------------------------------------------------------------ procedural looks

const UP = new THREE.Vector3(0, 1, 0);
const QQ = new THREE.Quaternion();
const EE = new THREE.Euler();
/** Euler angles that turn local +Y onto `n`. */
function along(n: THREE.Vector3): V3 {
  EE.setFromQuaternion(QQ.setFromUnitVectors(UP, n.clone().normalize()));
  return [EE.x, EE.y, EE.z];
}
const RUST_C = [new THREE.Color('#8a4220'), new THREE.Color('#6a2e14')];
const CHAR_C = new THREE.Color('#1a1410');
const GEMS = ['#ff3a4a', '#4ad8ff', '#5aff7a', '#c05aff', '#ffd23a'];
const RUNE_C = { none: '#6ae0ff', frost: '#cff4ff', flame: '#ffb040' };

/**
 * Apply the item's appearance to the freshly built slot: colour noise on plain box parts
 * (weapons, trims), then decorations on the collected surface points (spikes, runes, gems,
 * bones, icicles, embers). Deterministic from the item's look seed.
 */
function decorate(L: Layer, k: Look): void {
  const a = k.app;
  const seed = a.seed;
  const pts = k.sf.collect ?? [];
  // Plain box parts (weapons, trims): stains and bends per part
  const boxes = L.parts.filter((p) => !p.raw && !p.glow);
  const v = new THREE.Vector3();
  for (const [i, p] of boxes.entries()) {
    v.setFromMatrixPosition(p.m);
    const n = noise3(v.x * 9 + i, v.y * 9, v.z * 9, seed);
    if (a.rust && n > 1 - a.rust * 0.8) p.color.copy(RUST_C[i % 2]);
    if (a.char) p.color.lerp(CHAR_C, Math.min(0.85, a.char * (0.4 + n)));
    if (a.element === 'frost') p.color.lerp(FROST_TINT, 0.35);
    if (a.element === 'flame') p.color.lerp(FLAME_TINT, 0.3);
    if (a.dent) {
      // Bent, crooked pieces
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((n - 0.5) * 0.25, 0, (noise3(i, 3, 7, seed) - 0.5) * 0.25));
      const pos = new THREE.Vector3();
      const rot = new THREE.Quaternion();
      const sc = new THREE.Vector3();
      p.m.decompose(pos, rot, sc);
      p.m.compose(pos, rot.premultiply(q), sc);
    }
  }
  // Decoration anchors: surface points if the item has surfaces, else the box parts
  const anchors: SurfacePoint[] = pts.length
    ? pts.filter((p) => p.v > 0.12 && p.v < 0.96)
    : boxes.map((b, i) => ({ bone: b.bone, p: new THREE.Vector3().setFromMatrixPosition(b.m), n: new THREE.Vector3(i % 2 ? 1 : -1, 0.4, 0).normalize(), u: i / boxes.length, v: 0.5 }));
  if (!anchors.length) return;
  let h = seed;
  const pickPt = (filter?: (p: SurfacePoint) => boolean) => {
    const list = filter ? anchors.filter(filter) : anchors;
    h = (Math.imul(h, 1103515245) + 12345) | 0;
    return list.length ? list[(h >>> 8) % list.length] : undefined;
  };
  const at = (p: SurfacePoint, out: number) => p.p.clone().addScaledVector(p.n, out).toArray() as V3;
  for (let i = 0; i < a.spikes; i++) {
    const p = pickPt();
    if (p) L.add(p.bone, 'cone4', [0.05, 0.11, 0.05], at(p, 0.05), i % 2 ? k.hi : '#d8d0bc', along(p.n));
  }
  for (let i = 0; i < a.runes; i++) {
    const p = pickPt();
    if (p) L.add(p.bone, 'box', [0.06, 0.014, 0.035], at(p, 0.008), RUNE_C[a.element ?? 'none'], along(p.n), true);
  }
  for (let i = 0; i < a.gems; i++) {
    const p = pickPt();
    if (p) L.add(p.bone, 'ico', [0.055, 0.055, 0.055], at(p, 0.015), GEMS[(seed + i) % GEMS.length], undefined, true);
  }
  for (let i = 0; i < a.bones; i++) {
    const p = pickPt();
    if (!p) continue;
    if (i % 2) L.add(p.bone, 'cone4', [0.035, 0.09, 0.035], at(p, 0.035), '#ece4cc', along(p.n));
    else L.add(p.bone, 'box', [0.03, 0.03, 0.1], at(p, 0.02), '#d9d3bf', along(p.n));
  }
  if (a.element === 'frost') {
    for (let i = 0; i < 5; i++) {
      const p = pickPt((q) => q.v < 0.35) ?? pickPt();
      if (p) L.add(p.bone, 'cone4', [0.035, 0.1, 0.035], at(p, 0.01).map((x, j) => (j === 1 ? x - 0.05 : x)) as V3, '#dff6ff', [Math.PI, 0, 0], true);
    }
  }
  const embers = (a.element === 'flame' ? 5 : 0) + (a.char ? 3 : 0);
  for (let i = 0; i < embers; i++) {
    const p = pickPt((q) => q.v < 0.5) ?? pickPt();
    if (p) L.add(p.bone, 'box', [0.03, 0.03, 0.03], at(p, 0.01), i % 2 ? '#ff7a2a' : '#ffcf6a', undefined, true);
  }
}

// ------------------------------------------------------------------ helpers

const S2 = Math.SQRT1_2;
/**
 * Rounded body shell (torso, hips, hands, boots): an elliptic lathe of width w and depth d;
 * rings = [scale, y] from the hem up. u = 0 is the front centre, 0.5 the back.
 */
function boxTube(L: Layer, bone: THREE.Object3D, w: number, d: number, rings: [number, number][], color: THREE.Color | string, sf: Surface | undefined, o: { seg?: number; vsub?: number; lining?: THREE.Color | null; pos?: V3; tatterK?: number; paint?: (u: number, v: number, p: THREE.Vector3) => THREE.Color | null | undefined; uRange?: [number, number] } = {}) {
  return lathe(L, bone, {
    tatterK: o.tatterK ?? 0.5,
    seg: o.seg ?? 14,
    vsub: o.vsub ?? 2,
    rings: rings.map(([s, y]) => [s, y]),
    sx: w / 2,
    sz: d / 2,
    color: col(color),
    surface: sf,
    backColor: o.lining === undefined ? null : o.lining,
    pos: o.pos,
    paint: o.paint,
    uRange: o.uRange,
  });
}
/** Round belt / band around a bone. */
function band(L: Layer, bone: THREE.Object3D, w: number, d: number, y: number, h: number, color: THREE.Color | string, sf?: Surface) {
  boxTube(L, bone, w, d, [[1, y - h / 2], [1.02, y], [1, y + h / 2]], color, sf, { vsub: 1 });
}
/**
 * Skirt (robe, hauberk) as two halves on the skirt bones, so each half swings with its thigh.
 * rings = [radius, y] in hip space from the hem up.
 */
function skirt(r: Rig, L: Layer, rings: [number, number][], o: { color: THREE.Color; lining: THREE.Color; sf: Surface; sz?: number; vsub?: number; seg?: number; paint?: (u: number, v: number, p: THREE.Vector3) => THREE.Color | null | undefined }) {
  const bones = r.skirts ?? [r.hips, r.hips];
  const dy = r.skirts ? 0.04 : 0;
  for (let i = 0; i < 2; i++) {
    lathe(L, bones[i], {
      seg: o.seg ?? 16,
      vsub: o.vsub ?? 4,
      uRange: i === 1 ? [0, 0.5] : [0.5, 1],
      rings: rings.map(([rad, y]) => [rad, y + dy]),
      sz: o.sz ?? 0.8,
      color: o.color,
      backColor: o.lining,
      surface: o.sf,
      paint: o.paint && ((u, v, p) => o.paint!(i === 1 ? u * 0.5 : 0.5 + u * 0.5, v, p)),
    });
  }
}
/** Round tube (sleeves, trouser legs, boot shafts); rings = [radius, y] from the hem up. */
function tube(L: Layer, bone: THREE.Object3D, rings: [number, number][], color: THREE.Color | string, sf: Surface | undefined, o: { seg?: number; sub?: number; vsub?: number; sz?: number; lining?: THREE.Color | null; pos?: V3; tatterK?: number; paint?: (u: number, v: number, p: THREE.Vector3) => THREE.Color | null | undefined } = {}) {
  return lathe(L, bone, {
    tatterK: o.tatterK ?? 0.6,
    seg: o.seg ?? 6,
    sub: o.sub ?? 1,
    vsub: o.vsub ?? 2,
    rings,
    sz: o.sz,
    color: col(color),
    surface: sf,
    backColor: o.lining === undefined ? null : o.lining,
    pos: o.pos,
    paint: o.paint,
  });
}
const col = (c: THREE.Color | string) => (c instanceof THREE.Color ? c : new THREE.Color(c));
/** Horizontal stripe pattern (chain mail rows, wraps). */
const rows = (a: THREE.Color, b: THREE.Color, n: number) => (_u: number, v: number) => (Math.floor(v * n) % 2 ? b : a);

// ------------------------------------------------------------------ head

function head(r: Rig, L: Layer, it: Item, k: Look): void {
  const h = r.head!;
  const m = k.main;
  const trim = k.trim ?? k.dark;
  switch (it.base) {
    case 'hood': {
      lathe(L, h, {
        seg: 14,
        vsub: 3,
        uRange: [0.13, 0.87],
        rings: [[0.25, -0.06], [0.2, 0.08], [0.195, 0.2], [0.175, 0.3], [0.11, 0.38], [0.0, 0.41]],
        bend: (v) => [0, 0, -0.03 - 0.1 * v * v],
        color: m,
        backColor: k.lining,
        surface: k.sf,
        paint: (_u, v) => (v < 0.09 && k.trim ? k.trim : null),
      });
      if (r.spine) tube(L, r.spine, [[0.31, 0.4], [0.27, 0.5], [0.16, 0.58]], m, k.sf, { seg: 8, sz: 0.8, lining: k.lining });
      break;
    }
    case 'cap':
      lathe(L, h, { seg: 8, vsub: 2, rings: [[0.168, 0.2], [0.172, 0.27], [0.145, 0.33], [0.07, 0.37], [0, 0.38]], color: m, surface: k.sf, backColor: k.lining });
      lathe(L, h, { seg: 8, rings: [[0.182, 0.235], [0.182, 0.265]], color: trim, surface: k.sf });
      for (const s of [-1, 1]) L.box(h, [0.04, 0.13, 0.11], [s * 0.16, 0.16, -0.02], m);
      break;
    case 'wizard': {
      // Pointy wizard hat: wide brim, band, cone with a bent tip
      lathe(L, h, {
        seg: 14,
        vsub: 3,
        tatterK: 0.45,
        rings: [[0.3, 0.26], [0.25, 0.27], [0.165, 0.28], [0.16, 0.3], [0.13, 0.42], [0.095, 0.54], [0.06, 0.65], [0.03, 0.75], [0.0, 0.82]],
        bend: (v) => {
          const t = Math.max(0, (v - 0.4) / 0.6);
          return [0.04 * t * t, -0.07 * t * t * t, -0.3 * Math.pow(t, 2.2)];
        },
        color: m,
        backColor: k.lining,
        surface: k.sf,
        paint: (_u, v) => (v > 0.25 && v < 0.33 ? (k.trim ?? new THREE.Color('#2a1c12')) : null),
      });
      if (k.rarity >= 1) L.glowBox(h, [0.05, 0.05, 0.03], [0, 0.31, 0.165], k.glow);
      break;
    }
    case 'helm':
    case 'horned':
      lathe(L, h, { seg: 8, vsub: 2, rings: [[0.178, 0.16], [0.18, 0.25], [0.16, 0.33], [0.09, 0.385], [0, 0.4]], color: m, surface: k.sf, backColor: k.lining });
      lathe(L, h, { seg: 8, rings: [[0.188, 0.22], [0.188, 0.26]], color: k.trim ?? k.hi, surface: k.sf });
      L.box(h, [0.045, 0.17, 0.03], [0, 0.17, 0.185], k.hi);
      for (const s of [-1, 1]) L.box(h, [0.04, 0.17, 0.17], [s * 0.168, 0.12, 0.03], m);
      L.box(h, [0.3, 0.15, 0.05], [0, 0.13, -0.16], m);
      if (it.base === 'horned') {
        for (const s of [-1, 1]) {
          L.add(h, 'cone', [0.1, 0.28, 0.1], [s * 0.25, 0.38, 0], '#d8cfb4', [0, 0, -s * 1.15]);
          L.add(h, 'cone', [0.07, 0.18, 0.07], [s * 0.37, 0.5, 0], '#ece4cc', [0, 0, -s * 0.3]);
        }
      }
      break;
    case 'greathelm':
      lathe(L, h, {
        seg: 8,
        sub: 2,
        vsub: 3,
        rings: [[0.185, -0.01], [0.185, 0.33], [0.15, 0.38], [0, 0.39]],
        color: m,
        surface: k.sf,
        backColor: k.lining,
        paint: (u, v) => {
          const front = Math.abs(u - Math.round(u)) < 0.16;
          if (front && v > 0.36 && v < 0.46) return new THREE.Color('#0a0a0c'); // eye slit
          if (front && v < 0.25 && Math.floor(v * 30) % 2 === 0 && Math.abs(u - Math.round(u)) < 0.06) return new THREE.Color('#141416');
          if (v > 0.7 && v < 0.78) return k.trim ?? k.hi;
          return null;
        },
      });
      L.box(h, [0.04, 0.34, 0.02], [0, 0.16, 0.2], k.hi);
      if (k.rarity >= 2) L.glowBox(h, [0.22, 0.02, 0.02], [0, 0.2, 0.2], k.glow);
      break;
    case 'circlet':
      lathe(L, h, { seg: 12, rings: [[0.145, 0.235], [0.147, 0.27]], color: m, surface: k.sf });
      L.add(h, 'ico', [0.06, 0.06, 0.06], [0, 0.255, 0.16], k.rarity ? k.glow : '#9fe0ff', undefined, true);
      break;
    case 'crown':
      lathe(L, h, { seg: 12, rings: [[0.15, 0.25], [0.155, 0.31]], color: m, surface: k.sf, backColor: k.lining });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        L.add(h, 'cone4', [0.06, 0.12, 0.03], [Math.sin(a) * 0.16, 0.36, Math.cos(a) * 0.16], m, [0, a, 0]);
        L.glowBox(h, [0.03, 0.03, 0.03], [Math.sin(a) * 0.165, 0.28, Math.cos(a) * 0.165], i % 2 ? '#ff3a4a' : '#4ad8ff');
      }
      break;
  }
  if (k.rarity >= 3) L.add(h, 'cone4', [0.06, 0.2, 0.18], [0, 0.48, -0.02], k.glow, undefined, true);
}

// ------------------------------------------------------------------ jewellery

/** Necklace: points along a U over the chest (spine space). t in [-1, 1]. */
function chainPoint(t: number, drop = 0.18): V3 {
  return [0.135 * t, 0.35 + drop * t * t, 0.18 - 0.045 * t * t];
}

function neck(r: Rig, L: Layer, it: Item, k: Look): void {
  const sp = r.spine;
  if (!sp) return;
  switch (it.base) {
    case 'goldchain': {
      // Big, clearly gold links alternating bright / deep so the chain reads at pixel scale
      const n = 9;
      const bright = new THREE.Color('#ffe07a');
      const deep = new THREE.Color('#c08a26');
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1)) * 2 - 1;
        const [x, y, z] = chainPoint(t);
        // Links are unlit-bright on one side so the gold glints against any armour
        L.add(sp, 'box', [0.075, 0.075, 0.045], [x, y, z], i % 2 ? deep : bright, [0, 0, Math.PI / 4], i % 2 === 0);
      }
      L.add(sp, 'ico', [0.1, 0.1, 0.07], [0, 0.29, 0.19], k.rarity ? k.glow : bright, undefined, true);
      break;
    }
    case 'amulet': {
      for (let i = 0; i < 9; i++) {
        const t = (i / 8) * 2 - 1;
        L.box(sp, [0.03, 0.03, 0.03], chainPoint(t, 0.13), '#2a1e14');
      }
      L.box(sp, [0.12, 0.13, 0.04], [0, 0.31, 0.18], k.main);
      L.add(sp, 'ico', [0.07, 0.07, 0.05], [0, 0.31, 0.2], k.rarity ? k.glow : '#4ad8ff', undefined, true);
      break;
    }
    case 'bonechain': {
      for (let i = 0; i < 9; i++) {
        const t = (i / 8) * 2 - 1;
        const [x, y, z] = chainPoint(t, 0.14);
        L.add(sp, 'cone4', [0.05, 0.09, 0.04], [x, y - 0.03, z], i % 2 ? k.main : k.hi, [Math.PI, 0, 0]);
      }
      L.box(sp, [0.1, 0.09, 0.07], [0, 0.31, 0.185], k.hi);
      L.glowBox(sp, [0.025, 0.02, 0.01], [0.022, 0.32, 0.222], '#ff3322');
      L.glowBox(sp, [0.025, 0.02, 0.01], [-0.022, 0.32, 0.222], '#ff3322');
      break;
    }
  }
}

function ears(r: Rig, L: Layer, it: Item, k: Look): void {
  const h = r.head!;
  const gem = k.rarity ? k.glow : '#9fe0ff';
  for (const s of [-1, 1]) {
    const x = s * 0.15;
    if (it.base === 'hoops') {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        L.glowBox(h, [0.025, 0.025, 0.025], [x + s * 0.01, 0.06 + Math.cos(a) * 0.04, 0.02 + Math.sin(a) * 0.04], k.main);
      }
    } else if (it.base === 'drops') {
      L.glowBox(h, [0.025, 0.03, 0.025], [x, 0.09, 0.02], k.main);
      L.glowBox(h, [0.04, 0.06, 0.04], [x, 0.04, 0.02], gem);
    } else {
      L.glowBox(h, [0.04, 0.04, 0.04], [x, 0.1, 0.02], gem);
    }
  }
}

function ring(r: Rig, L: Layer, side: number, k: Look): void {
  const hand = r.hands[side];
  if (!hand) return;
  L.glowBox(hand, [0.12, 0.03, 0.03], [0, -0.09, 0.05], k.main);
  L.glowBox(hand, [0.035, 0.035, 0.035], [side ? 0.04 : -0.04, -0.09, 0.07], k.rarity ? k.glow : '#ffffff');
}

// ------------------------------------------------------------------ body armour

function chest(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  const sp = r.spine!;
  const [shR, shL] = r.shoulders;
  // Torso profile: [scale, y] from the hem up to the shoulders, then in towards the neck
  const torso: [number, number][] = [[1.0, -0.05], [0.95, 0.16], [1.04, 0.38], [1.05, 0.5], [0.88, 0.6], [0.5, 0.65]];
  if (!it || !k) {
    // Linen shirt with short sleeves
    boxTube(L, sp, 0.42, 0.28, torso, LINEN, undefined, { vsub: 1 });
    for (const s of [shR, shL]) tube(L, s, [[0.08, -0.16], [0.085, 0.04]], LINEN, undefined, { vsub: 1 });
    return;
  }
  const m = k.main;
  const trim = k.trim;
  const sleeve = (rings: [number, number][], c: THREE.Color, paint?: (u: number, v: number) => THREE.Color | null) => {
    for (const s of [shR, shL]) tube(L, s, rings, c, k.sf, { lining: k.lining, paint });
  };
  switch (it.base) {
    case 'robe': {
      boxTube(L, sp, 0.44, 0.3, torso, m, k.sf, { vsub: 4, lining: k.lining, paint: (u, v) => (Math.abs(u - Math.round(u)) < 0.04 && v > 0.1 ? (trim ?? k.hi) : null) });
      // Long skirt over the legs (two halves that swing with the thighs), wide sleeves
      skirt(r, L, [[0.31, -0.62], [0.26, -0.3], [0.23, 0.04]], { vsub: 5, color: m, lining: k.lining, sf: k.sf, paint: (_u, v) => (v < 0.08 ? (trim ?? k.dark) : null) });
      band(L, r.hips, 0.48, 0.34, 0.04, 0.07, trim ?? k.dark);
      sleeve([[0.13, -0.3], [0.1, -0.1], [0.085, 0.05]], m, (_u, v) => (v < 0.15 ? (trim ?? k.dark) : null));
      break;
    }
    case 'leather': {
      boxTube(L, sp, 0.45, 0.31, torso, m, k.sf, { vsub: 4, lining: k.lining, paint: (u, v) => (Math.abs(u - 0.05) < 0.025 && v > 0.15 && v < 0.85 ? k.dark : null) });
      band(L, r.hips, 0.47, 0.33, 0.04, 0.09, k.dark);
      L.box(r.hips, [0.08, 0.07, 0.03], [0, 0.04, 0.17], trim ?? '#b89a5a');
      sleeve([[0.085, -0.17], [0.09, 0.04]], new THREE.Color(LINEN));
      for (const s of [shR, shL]) L.ball(s, [0.21, 0.13, 0.21], [0, 0.03, 0], k.dark);
      if (k.tier >= 2) for (const y of [0.28, 0.42]) for (const x of [-0.13, 0.13]) L.ball(sp, [0.04, 0.04, 0.03], [x, y, 0.16], METAL_HI[2]);
      break;
    }
    case 'chain': {
      const ring = rows(m, k.dark, 14);
      boxTube(L, sp, 0.46, 0.32, torso, m, k.sf, { vsub: 4, lining: k.lining, paint: ring });
      skirt(r, L, [[0.28, -0.28], [0.25, 0.02]], { vsub: 2, sz: 0.75, color: m, lining: k.lining, sf: k.sf, paint: ring });
      // Tabard in the cloth colour of the tier
      const tab = trim ?? new THREE.Color(CLOTH[Math.min(4, k.tier)]);
      L.box(sp, [0.22, 0.5, 0.02], [0, 0.22, 0.17], tab);
      L.box(r.hips, [0.22, 0.3, 0.02], [0, -0.1, 0.19], tab);
      sleeve([[0.09, -0.2], [0.095, 0.04]], m, (_u, v) => (Math.floor(v * 8) % 2 ? k.dark : null));
      for (const s of [shR, shL]) L.ball(s, [0.22, 0.14, 0.22], [0, 0.03, 0], k.hi);
      break;
    }
    case 'plate': {
      boxTube(L, sp, 0.48, 0.34, torso, k.hi, k.sf, { vsub: 4, lining: k.lining, paint: (_u, v) => (v < 0.12 ? m : v > 0.3 && v < 0.36 ? (trim ?? m) : null) });
      L.ball(sp, [0.32, 0.24, 0.06], [0, 0.4, 0.165], m);
      band(L, r.hips, 0.48, 0.34, 0.04, 0.1, k.dark);
      for (const t of r.thighs) L.ball(t, [0.22, 0.22, 0.24], [0, -0.08, 0.01], m);
      sleeve([[0.09, -0.2], [0.095, 0.04]], m);
      for (const [i, s] of [shR, shL].entries()) {
        const sx = i === 0 ? -1 : 1;
        lathe(L, s, { seg: 8, vsub: 2, rings: [[0.16, -0.08], [0.15, 0.04], [0.08, 0.1]], pos: [sx * 0.03, 0, 0], color: k.hi, surface: k.sf, backColor: k.lining });
        if (trim) lathe(L, s, { seg: 10, rings: [[0.165, -0.09], [0.165, -0.06]], pos: [sx * 0.03, 0, 0], color: trim });
      }
      break;
    }
  }
  if (k.rarity >= 1) L.ball(sp, [0.06, 0.06, 0.04], [0, 0.46, 0.175], k.glow, undefined, true);
}

function cloak(r: Rig, L: Layer, it: Item, k: Look): void {
  const c = r.cloak;
  if (!c) return;
  const m = k.main;
  const sf = it.base === 'rag' ? { ...k.sf, tatter: Math.max(k.sf.tatter ?? 0, 0.32), jag: 0.8 } : k.sf;
  const base = { nu: 12, nv: 18, wTop: 0.44, wBottom: 0.6, length: 0.95, curve: 0.07, flare: -0.07, color: m, backColor: k.lining, surface: sf, backOffset: 0.025 };
  switch (it.base) {
    case 'travel':
      sheet(L, c, { ...base, paint: (_u, v) => (v < 0.06 && k.trim ? k.trim : null) });
      L.box(c, [0.48, 0.07, 0.09], [0, 0, 0.03], k.dark);
      break;
    case 'hooded':
      sheet(L, c, { ...base, length: 1.0, paint: (_u, v) => (v < 0.06 && k.trim ? k.trim : null) });
      // Hood lying on the shoulders behind the head
      lathe(L, c, { seg: 8, vsub: 2, uRange: [0.3, 0.7], rings: [[0.2, -0.05], [0.18, 0.08], [0.08, 0.16], [0, 0.18]], sz: 0.7, pos: [0, 0.02, 0.06], color: m, backColor: k.lining, surface: k.sf });
      break;
    case 'fur':
      sheet(L, c, { ...base, length: 0.8, wBottom: 0.56, color: m, paint: (u, v) => (v < 0.1 && Math.floor(u * 9) % 2 ? k.dark : null) });
      // Thick fur collar
      for (let i = 0; i < 9; i++) {
        const a = (i / 8 - 0.5) * 2.6;
        L.box(c, [0.12, 0.11, 0.12], [Math.sin(a) * 0.27, 0.03, Math.cos(a) * 0.12 + 0.02], i % 2 ? '#8a7458' : '#6a5640', [0, a, 0.3]);
      }
      break;
    case 'rag':
      sheet(L, c, { ...base, length: 1.0, wBottom: 0.62 });
      L.box(c, [0.46, 0.06, 0.08], [0, 0, 0.03], k.dark);
      break;
  }
  if (k.rarity >= 1) L.glowBox(c, [0.06, 0.06, 0.04], [0.2, -0.02, 0.09], k.glow);
}

function gloves(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  for (let i = 0; i < 2; i++) {
    const hand = r.hands[i];
    const fore = r.elbows[i];
    if (!it || !k) {
      L.ball(hand, [0.105, 0.13, 0.1], [0, -0.055, 0.005], SKIN);
      L.ball(hand, [0.04, 0.065, 0.04], [i ? -0.045 : 0.045, -0.04, 0.045], SKIN);
      continue;
    }
    switch (it.base) {
      case 'gauntlets':
        boxTube(L, hand, 0.14, 0.13, [[0.45, -0.135], [0.95, -0.1], [1, -0.02], [0.9, 0.02]], k.main, k.sf, { seg: 10 });
        L.ball(hand, [0.15, 0.05, 0.06], [0, -0.045, 0.055], k.hi);
        tube(L, fore, [[0.1, -0.28], [0.085, -0.12]], k.hi, k.sf, { lining: k.lining });
        if (k.trim) band(L, fore, 0.2, 0.2, -0.14, 0.03, k.trim);
        break;
      case 'wraps':
        boxTube(L, hand, 0.125, 0.12, [[0.45, -0.125], [0.95, -0.09], [1, -0.02], [0.9, 0.02]], k.main, k.sf, { seg: 10, vsub: 2, paint: rows(k.main, k.dark, 6) });
        tube(L, fore, [[0.072, -0.28], [0.068, -0.1]], k.main, k.sf, { paint: rows(k.main, k.dark, 5) });
        break;
      default:
        boxTube(L, hand, 0.13, 0.125, [[0.45, -0.13], [0.95, -0.095], [1, -0.02], [0.9, 0.02]], k.main, k.sf, { seg: 10 });
        tube(L, fore, [[0.09, -0.28], [0.075, -0.16]], k.dark, k.sf, { lining: k.lining });
        if (k.trim) band(L, fore, 0.165, 0.165, -0.17, 0.025, k.trim);
    }
    L.ball(hand, [0.045, 0.07, 0.045], [i ? -0.05 : 0.05, -0.04, 0.045], k.main);
  }
}

function legs(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  if (!it || !k) {
    // Short linen braies, bare shins
    boxTube(L, r.hips, 0.4, 0.27, [[0.95, -0.14], [1, -0.04], [1, 0.04]], LINEN, undefined);
    for (const t of r.thighs) tube(L, t, [[0.1, -0.26], [0.105, 0.02]], LINEN, undefined);
    return;
  }
  const m = k.main;
  const paint = it.base === 'chainlegs' ? rows(m, k.dark, 10) : undefined;
  boxTube(L, r.hips, 0.42, 0.29, [[0.95, -0.16], [1, -0.05], [1, 0.05]], m, k.sf, { paint });
  for (let i = 0; i < 2; i++) {
    const t = r.thighs[i];
    const s = r.shins[i];
    tube(L, t, [[0.1, -0.44], [0.11, -0.2], [0.115, 0.02]], m, k.sf, { vsub: 3, lining: k.lining, paint });
    tube(L, s, [[it.base === 'trousers' ? 0.1 : 0.092, -0.38], [0.095, -0.2], [0.1, 0.02]], m, k.sf, { vsub: 3, lining: k.lining, paint });
    switch (it.base) {
      case 'leggings':
        L.ball(s, [0.15, 0.12, 0.06], [0, -0.02, 0.085], k.dark); // knee patch
        L.box(t, [0.03, 0.36, 0.02], [0.08 * (i ? 1 : -1), -0.22, 0.09], k.dark); // seam
        break;
      case 'chainlegs':
        L.ball(s, [0.13, 0.12, 0.12], [0, 0, 0.06], k.hi);
        break;
      case 'platelegs':
        L.box(t, [0.2, 0.34, 0.06], [0, -0.22, 0.1], k.hi);
        L.ball(s, [0.15, 0.14, 0.14], [0, 0, 0.07], k.hi);
        L.box(s, [0.17, 0.3, 0.06], [0, -0.2, 0.08], k.hi);
        if (k.trim) L.box(t, [0.21, 0.03, 0.07], [0, -0.06, 0.1], k.trim);
        break;
    }
  }
  if (k.trim && it.base !== 'platelegs') for (const s of r.shins) band(L, s, 0.2, 0.2, -0.37, 0.03, k.trim);
}

function feet(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  for (let i = 0; i < 2; i++) {
    const foot = r.feet[i];
    const shin = r.shins[i];
    if (!it || !k) {
      L.ball(foot, [0.12, 0.085, 0.25], [0, -0.04, 0.05], SKIN);
      continue;
    }
    switch (it.base) {
      case 'sandals':
        L.ball(foot, [0.12, 0.08, 0.25], [0, -0.035, 0.05], SKIN);
        L.ball(foot, [0.15, 0.035, 0.29], [0, -0.075, 0.05], k.dark);
        for (const z of [0.0, 0.1]) L.box(foot, [0.15, 0.03, 0.04], [0, -0.01, z], k.main);
        tube(L, shin, [[0.08, -0.42], [0.08, -0.36]], k.main, undefined, { vsub: 1 });
        break;
      case 'greaves':
        boxTube(L, foot, 0.17, 0.3, [[0.85, -0.085], [1, -0.06], [1, 0.0], [0.8, 0.035]], k.main, k.sf, { pos: [0, 0, 0.05] });
        L.ball(foot, [0.15, 0.06, 0.26], [0, 0.01, 0.06], k.main); // closed top
        tube(L, shin, [[0.105, -0.43], [0.1, -0.25], [0.11, -0.12]], k.hi, k.sf, { lining: k.lining });
        L.ball(foot, [0.15, 0.07, 0.14], [0, 0.03, 0.14], k.hi);
        if (k.trim) band(L, shin, 0.23, 0.23, -0.13, 0.03, k.trim);
        break;
      default:
        boxTube(L, foot, 0.16, 0.29, [[0.85, -0.085], [1, -0.06], [1, 0.0], [0.8, 0.035]], k.main, k.sf, { pos: [0, 0, 0.05] });
        L.ball(foot, [0.14, 0.06, 0.25], [0, 0.01, 0.06], k.main); // closed top
        tube(L, shin, [[0.1, -0.43], [0.1, -0.24]], k.main, k.sf, { lining: k.lining });
        band(L, shin, 0.22, 0.22, -0.23, 0.05, k.dark);
        if (k.trim) band(L, shin, 0.22, 0.22, -0.3, 0.025, k.trim);
    }
  }
}

// ------------------------------------------------------------------ weapons + offhand

function weapon(r: Rig, L: Layer, it: Item, k: Look): void {
  const h = r.hands[0];
  const y = -0.06;
  const pommel = (z: number) => {
    if (k.rarity >= 1) L.glowBox(h, [0.07, 0.07, 0.07], [0, y, z], k.glow);
    else L.box(h, [0.07, 0.07, 0.07], [0, y, z], k.dark);
  };
  /** Blade from segments (so stains can vary along it). */
  const blade = (w: number, len: number, z0: number, n: number) => {
    for (let i = 0; i < n; i++) L.box(h, [w, 0.025, len / n + 0.002], [0, y, z0 + (i + 0.5) * (len / n)], k.hi);
    L.box(h, [0.03, 0.03, len * 0.75], [0, y, z0 + len * 0.4], k.main);
  };
  switch (it.base) {
    case 'sword':
      L.box(h, [0.05, 0.05, 0.18], [0, y, 0.03], '#3a2a1a');
      L.box(h, [0.3, 0.05, 0.06], [0, y, 0.14], k.trim ?? k.main);
      blade(0.075, 0.8, 0.17, 5);
      L.add(h, 'cone4', [0.075, 0.12, 0.03], [0, y, 1.02], k.hi, [Math.PI / 2, 0, 0]);
      pommel(-0.08);
      if (k.rarity >= 3) L.glowBox(h, [0.02, 0.035, 0.66], [0, y, 0.55], k.glow);
      break;
    case 'dagger':
      L.box(h, [0.045, 0.045, 0.13], [0, y, 0.02], '#3a2a1a');
      L.box(h, [0.17, 0.04, 0.05], [0, y, 0.1], k.trim ?? k.main);
      blade(0.06, 0.36, 0.12, 3);
      L.add(h, 'cone4', [0.06, 0.1, 0.02], [0, y, 0.53], k.hi, [Math.PI / 2, 0, 0]);
      pommel(-0.06);
      break;
    case 'axe':
      L.box(h, [0.05, 0.05, 0.92], [0, y, 0.3], WOOD);
      for (let i = 0; i < 3; i++) L.box(h, [0.045, 0.08, 0.17 + i * 0.02], [0, y - 0.04 - i * 0.08, 0.66], k.main);
      L.box(h, [0.05, 0.32, 0.05], [0, y - 0.16, 0.76], k.hi);
      L.box(h, [0.04, 0.08, 0.08], [0, y + 0.06, 0.66], k.dark);
      if (k.trim) L.box(h, [0.055, 0.04, 0.18], [0, y, 0.66], k.trim);
      pommel(-0.17);
      break;
    case 'mace':
      L.box(h, [0.05, 0.05, 0.64], [0, y, 0.2], k.rarity ? k.dark : WOOD);
      L.box(h, [0.15, 0.15, 0.18], [0, y, 0.6], k.main);
      L.box(h, [0.03, 0.26, 0.13], [0, y, 0.6], k.hi);
      L.box(h, [0.26, 0.03, 0.13], [0, y, 0.6], k.hi);
      L.add(h, 'cone4', [0.06, 0.1, 0.06], [0, y, 0.73], k.hi, [Math.PI / 2, 0, 0]);
      if (k.trim) L.box(h, [0.16, 0.16, 0.03], [0, y, 0.5], k.trim);
      pommel(-0.12);
      break;
    case 'staff': {
      const z = 0.09;
      L.box(h, [0.055, 1.7, 0.055], [0, 0.38, z], WOOD);
      L.box(h, [0.08, 0.08, 0.08], [0, 0.05, z], k.trim ?? '#6a4a2a');
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        L.box(h, [0.03, 0.2, 0.03], [Math.sin(a) * 0.07, 1.3, z + Math.cos(a) * 0.07], k.trim ?? METAL_HI[k.tier], [Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3]);
      }
      L.add(h, 'ico', [0.13, 0.13, 0.13], [0, 1.32, z], k.rarity ? k.glow : '#9fd8ff', undefined, true);
      break;
    }
  }
}

function offhand(r: Rig, L: Layer, it: Item, k: Look): void {
  const f = r.elbows[1];
  const paint = k.trim ?? new THREE.Color(CLOTH[k.tier]);
  const x = 0.1;
  // Shields face sideways (+x) on the forearm: lathe discs around the local X axis
  const disc = (rad: number, thick: number, c: THREE.Color, y: number) =>
    lathe(L, f, { seg: 10, vsub: 3, rings: [[rad, 0], [rad, thick], [rad * 0.55, thick + 0.012], [0, thick + 0.02]], rot: [0, 0, -Math.PI / 2], pos: [x - thick / 2, y, 0.02], color: c, surface: k.sf, backColor: k.lining });
  switch (it.base) {
    case 'buckler':
      disc(0.2, 0.04, k.main, -0.15);
      L.add(f, 'ico', [0.1, 0.1, 0.1], [x + 0.04, -0.15, 0.02], k.hi);
      break;
    case 'round':
      disc(0.32, 0.05, k.main, -0.14);
      L.box(f, [0.02, 0.5, 0.1], [x + 0.045, -0.14, 0.02], paint);
      L.add(f, 'ico', [0.13, 0.13, 0.13], [x + 0.06, -0.14, 0.02], METAL_HI[Math.min(4, k.tier + 1)]);
      break;
    case 'tower':
      lathe(L, f, { seg: 4, phase: Math.PI / 4, sub: 4, vsub: 6, rings: [[1, -0.45], [1, 0.45]], sx: 0.06 * S2, sz: 0.52 * S2, pos: [x, -0.1, 0.02], color: k.main, surface: k.sf, backColor: k.lining });
      L.box(f, [0.02, 0.5, 0.09], [x + 0.035, -0.08, 0.02], paint);
      L.box(f, [0.02, 0.09, 0.32], [x + 0.035, 0.02, 0.02], paint);
      break;
    case 'tome':
      L.box(r.hands[1], [0.06, 0.26, 0.2], [0.02, -0.1, 0.08], k.main);
      L.box(r.hands[1], [0.05, 0.24, 0.18], [0.05, -0.1, 0.08], '#e8dcc0');
      L.box(r.hands[1], [0.015, 0.26, 0.2], [0.085, -0.1, 0.08], k.dark);
      L.glowBox(r.hands[1], [0.01, 0.08, 0.08], [0.095, -0.1, 0.08], k.rarity ? k.glow : '#9fd8ff');
      return;
  }
  if (k.rarity >= 1) L.glowBox(f, [0.03, 0.07, 0.07], [x + 0.07, -0.14, 0.02], k.glow);
}

function aura(r: Rig, L: Layer, it: Item, k: Look): void {
  const a = r.aura;
  if (!a) return;
  const c = new THREE.Color(AURA_COLORS[it.base] ?? '#ffffff');
  const n = 18;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const long = i % 3 === 0;
    L.glowBox(a, [long ? 0.1 : 0.06, 0.02, 0.03], [Math.sin(t) * 0.62, 0.02, Math.cos(t) * 0.62], c.clone().multiplyScalar(long ? 1 : 0.7));
  }
  // Rune marks on an inner ring
  for (let i = 0; i < 4 + k.tier; i++) {
    const t = (i / (4 + k.tier)) * Math.PI * 2 + 0.3;
    L.glowBox(a, [0.05, 0.02, 0.09], [Math.sin(t) * 0.44, 0.02, Math.cos(t) * 0.44], c);
  }
}
