// Visible equipment: every slot is a layer of boxes on the hero's bones. Material tier sets the
// base colours (rusty iron → steel → blackened → rune steel, leather and cloth tiers), rarity adds
// trims and glowing gems (magic blue, rare gold, unique orange). Changing an item rebuilds only
// that slot's layer.

import * as THREE from 'three';
import { BASE_BY_ID, type Item, type Slot } from '../sim/items';
import { Layer, clearLayer, type AttackStyle, type Rig } from './parts';

const METAL = ['#7c5236', '#6f757b', '#aeb8bf', '#383a42', '#5d6d92'];
const METAL_HI = ['#9c6c46', '#8f969c', '#d8e0e5', '#56596a', '#8ea6d8'];
const LEATHER = ['#4e3524', '#6b4a2c', '#7d5a36', '#3b2a20', '#8a2e24'];
const CLOTH = ['#5e574a', '#4f5a6e', '#33467a', '#5a2f6a', '#d8d0b8'];
const WOOD = '#4a3320';
export const RARITY_COLORS = ['#c9c4b8', '#6f9cff', '#ffd25a', '#ff8c3a'];
const TRIM = [null, '#3f6fd8', '#d8a93a', '#e07a2a'];
const GLOW = ['#ffe8a0', '#6aa8ff', '#ffd860', '#ff7a2a'];

const SKIN = '#c99a70';
const TUNIC = '#6e5238';
const BELT = '#8c6a2e';

interface Look {
  main: THREE.Color;
  hi: THREE.Color;
  dark: THREE.Color;
  trim: THREE.Color | null;
  glow: string;
  rarity: number;
  tier: number;
}

function look(it: Item): Look {
  const b = BASE_BY_ID[it.base];
  const t = it.tier;
  const src = b.kind === 'metal' ? METAL : b.kind === 'leather' ? LEATHER : b.kind === 'cloth' ? CLOTH : METAL_HI;
  const main = new THREE.Color(src[t]);
  // Small per-item variation
  main.offsetHSL(((it.look % 7) - 3) * 0.006, 0, ((it.look % 5) - 2) * 0.01);
  const hi = new THREE.Color(b.kind === 'metal' ? METAL_HI[t] : src[t]).offsetHSL(0, 0, b.kind === 'metal' ? 0 : 0.07);
  const dark = main.clone().multiplyScalar(0.6);
  const trimHex = TRIM[it.rarity];
  return { main, hi, dark, trim: trimHex ? new THREE.Color(trimHex) : null, glow: GLOW[it.rarity], rarity: it.rarity, tier: t };
}

/** The attack style a weapon base asks for. */
export function weaponStyle(it?: Item): AttackStyle {
  if (!it) return 'stab';
  return ({ sword: 'slash', dagger: 'stab', axe: 'slash', mace: 'smash', staff: 'stab' } as Record<string, AttackStyle>)[it.base] ?? 'slash';
}

/**
 * Rebuild the meshes of one slot. `defaults` = draw the hero's plain clothes / hair / hands when
 * the slot is empty (monsters wear nothing by default).
 */
export function dress(r: Rig, slot: Slot, it: Item | undefined, defaults: boolean, hidden = false): void {
  clearLayer(r, slot);
  if (hidden) return;
  if (!it && !defaults) return;
  const L = new Layer(r, slot);
  const lk = it ? look(it) : undefined;
  switch (slot) {
    case 'helmet':
      helmet(r, L, it, lk);
      break;
    case 'chest':
      chest(r, L, it, lk);
      break;
    case 'gloves':
      gloves(r, L, it, lk);
      break;
    case 'boots':
      boots(r, L, it, lk);
      break;
    case 'weapon':
      if (it) weapon(r, L, it, lk!);
      break;
    case 'offhand':
      if (it) shield(r, L, it, lk!);
      break;
    case 'amulet':
      if (it && r.spine) {
        L.box(r.spine, [0.22, 0.03, 0.03], [0, 0.48, 0.18], '#b8963a');
        L.glowBox(r.spine, [0.07, 0.08, 0.04], [0, 0.38, 0.2], GLOW[it.rarity]);
      }
      break;
    case 'ring':
      break;
  }
  if (L.parts.length) L.commit();
}

function helmet(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  const h = r.head!;
  if (!it || !k) {
    // Hair
    L.box(h, [0.3, 0.09, 0.3], [0, 0.31, 0.0], '#3b2616');
    L.box(h, [0.3, 0.2, 0.07], [0, 0.2, -0.13], '#3b2616');
    L.box(h, [0.05, 0.12, 0.14], [0.14, 0.22, -0.04], '#3b2616');
    L.box(h, [0.05, 0.12, 0.14], [-0.14, 0.22, -0.04], '#3b2616');
    return;
  }
  const m = k.main;
  switch (it.base) {
    case 'hood':
      L.box(h, [0.35, 0.11, 0.34], [0, 0.32, 0], m);
      L.box(h, [0.35, 0.32, 0.08], [0, 0.17, -0.15], m);
      L.box(h, [0.05, 0.3, 0.3], [0.17, 0.17, 0.0], m);
      L.box(h, [0.05, 0.3, 0.3], [-0.17, 0.17, 0.0], m);
      L.box(h, [0.14, 0.16, 0.14], [0, 0.3, -0.2], k.dark, [-0.8, 0, 0]);
      if (r.spine) L.box(r.spine, [0.52, 0.12, 0.36], [0, 0.52, -0.01], m);
      if (k.trim) L.box(h, [0.36, 0.03, 0.03], [0, 0.36, 0.16], k.trim);
      break;
    case 'cap':
      L.box(h, [0.32, 0.1, 0.32], [0, 0.31, 0.01], m);
      L.box(h, [0.35, 0.03, 0.35], [0, 0.26, 0.02], k.dark);
      L.box(h, [0.04, 0.14, 0.12], [0.16, 0.2, -0.02], m);
      L.box(h, [0.04, 0.14, 0.12], [-0.16, 0.2, -0.02], m);
      break;
    case 'helm':
    case 'horned':
      L.box(h, [0.33, 0.15, 0.33], [0, 0.32, 0.01], m);
      L.box(h, [0.34, 0.05, 0.34], [0, 0.25, 0.01], k.trim ?? k.hi);
      L.box(h, [0.04, 0.15, 0.03], [0, 0.18, 0.18], k.hi);
      L.box(h, [0.04, 0.15, 0.18], [0.16, 0.17, 0.06], m);
      L.box(h, [0.04, 0.15, 0.18], [-0.16, 0.17, 0.06], m);
      L.box(h, [0.3, 0.16, 0.05], [0, 0.17, -0.15], m);
      if (it.base === 'horned') {
        for (const s of [-1, 1]) {
          L.add(h, 'cone', [0.1, 0.28, 0.1], [s * 0.24, 0.36, 0], '#d8cfb4', [0, 0, -s * 1.15]);
          L.add(h, 'cone', [0.07, 0.18, 0.07], [s * 0.36, 0.48, 0], '#ece4cc', [0, 0, -s * 0.3]);
        }
      }
      break;
    case 'greathelm':
      L.box(h, [0.35, 0.37, 0.35], [0, 0.17, 0.02], m);
      L.box(h, [0.36, 0.05, 0.36], [0, 0.34, 0.02], k.trim ?? k.hi);
      L.box(h, [0.04, 0.3, 0.02], [0, 0.17, 0.2], k.hi);
      L.box(h, [0.26, 0.03, 0.02], [0, 0.2, 0.195], '#0a0a0c');
      if (k.rarity >= 2) L.glowBox(h, [0.22, 0.02, 0.02], [0, 0.2, 0.2], k.glow);
      break;
  }
  if (k.rarity >= 1 && it.base !== 'greathelm') L.glowBox(h, [0.05, 0.05, 0.03], [0, 0.3, 0.18], k.glow);
  if (k.rarity >= 3) L.add(h, 'cone4', [0.06, 0.2, 0.18], [0, 0.45, -0.02], k.glow, undefined, true);
}

function chest(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  const sp = r.spine!;
  const [shR, shL] = r.shoulders;
  if (!it || !k) {
    L.box(sp, [0.4, 0.24, 0.26], [0, 0.1, 0], TUNIC);
    L.box(sp, [0.5, 0.34, 0.31], [0, 0.37, 0], TUNIC);
    L.box(sp, [0.14, 0.12, 0.02], [0, 0.42, 0.16], '#4a3826');
    L.box(r.hips, [0.44, 0.08, 0.29], [0, 0.04, 0], BELT);
    L.box(r.hips, [0.08, 0.07, 0.02], [0, 0.04, 0.15], '#c8a24a');
    for (const s of [shR, shL]) L.box(s, [0.16, 0.18, 0.17], [0, -0.07, 0], TUNIC);
    return;
  }
  const m = k.main;
  const trim = k.trim;
  switch (it.base) {
    case 'robe': {
      L.box(sp, [0.42, 0.26, 0.28], [0, 0.1, 0], m);
      L.box(sp, [0.5, 0.35, 0.32], [0, 0.37, 0], m);
      L.box(sp, [0.08, 0.5, 0.02], [0, 0.27, 0.165], trim ?? k.hi);
      L.box(r.hips, [0.46, 0.22, 0.31], [0, -0.07, 0], m);
      L.box(r.hips, [0.47, 0.07, 0.32], [0, 0.04, 0], trim ?? k.dark);
      for (const t of r.thighs) L.box(t, [0.22, 0.46, 0.24], [0, -0.22, 0], m);
      for (const s of [shR, shL]) L.box(s, [0.18, 0.22, 0.19], [0, -0.1, 0], m);
      for (const e of r.elbows) L.box(e, [0.19, 0.12, 0.2], [0, -0.2, 0], trim ?? k.dark);
      break;
    }
    case 'leather': {
      L.box(sp, [0.42, 0.25, 0.28], [0, 0.1, 0], m);
      L.box(sp, [0.52, 0.35, 0.33], [0, 0.37, 0], m);
      L.box(sp, [0.03, 0.3, 0.02], [0.06, 0.3, 0.17], k.dark);
      L.box(r.hips, [0.46, 0.09, 0.31], [0, 0.04, 0], k.dark);
      L.box(r.hips, [0.08, 0.07, 0.02], [0, 0.04, 0.165], trim ?? '#b89a5a');
      for (const s of [shR, shL]) {
        L.box(s, [0.16, 0.18, 0.17], [0, -0.07, 0], TUNIC);
        L.box(s, [0.2, 0.09, 0.21], [0, 0.02, 0], k.dark);
      }
      if (k.tier >= 2) for (const y of [0.28, 0.42]) for (const x of [-0.16, 0.16]) L.box(sp, [0.04, 0.04, 0.02], [x, y, 0.17], METAL_HI[2]);
      break;
    }
    case 'chain': {
      L.box(sp, [0.42, 0.26, 0.28], [0, 0.1, 0], k.dark);
      L.box(sp, [0.52, 0.36, 0.33], [0, 0.37, 0], m);
      for (let i = 0; i < 3; i++) L.box(sp, [0.53, 0.025, 0.34], [0, 0.26 + i * 0.1, 0], k.dark);
      L.box(r.hips, [0.47, 0.24, 0.32], [0, -0.07, 0], m);
      L.box(sp, [0.24, 0.52, 0.02], [0, 0.2, 0.175], trim ?? CLOTH[Math.min(4, k.tier)]);
      L.box(r.hips, [0.24, 0.28, 0.02], [0, -0.1, 0.17], trim ?? CLOTH[Math.min(4, k.tier)]);
      for (const s of [shR, shL]) {
        L.box(s, [0.17, 0.2, 0.18], [0, -0.08, 0], m);
        L.box(s, [0.21, 0.1, 0.22], [0, 0.02, 0], k.hi);
      }
      break;
    }
    case 'plate': {
      L.box(sp, [0.44, 0.1, 0.29], [0, 0.04, 0], m);
      L.box(sp, [0.45, 0.1, 0.3], [0, 0.14, 0], k.hi);
      L.box(sp, [0.55, 0.37, 0.35], [0, 0.38, 0], k.hi);
      L.box(sp, [0.3, 0.2, 0.02], [0, 0.4, 0.18], m);
      L.box(sp, [0.3, 0.08, 0.3], [0, 0.57, 0], m);
      if (trim) {
        L.box(sp, [0.56, 0.03, 0.36], [0, 0.22, 0], trim);
        L.box(sp, [0.03, 0.34, 0.02], [0, 0.38, 0.185], trim);
      }
      L.box(r.hips, [0.47, 0.1, 0.32], [0, 0.04, 0], k.dark);
      for (const t of r.thighs) L.box(t, [0.21, 0.2, 0.23], [0, -0.09, 0.01], m);
      for (const [i, s] of [shR, shL].entries()) {
        const sx = i === 0 ? -1 : 1;
        L.box(s, [0.17, 0.2, 0.18], [0, -0.08, 0], m);
        L.box(s, [0.26, 0.14, 0.28], [sx * 0.03, 0.04, 0], k.hi);
        L.box(s, [0.24, 0.08, 0.26], [sx * 0.04, -0.06, 0], m);
        if (trim) L.box(s, [0.27, 0.03, 0.29], [sx * 0.03, 0.1, 0], trim);
      }
      break;
    }
  }
  if (k.rarity >= 1) L.glowBox(sp, [0.06, 0.06, 0.03], [0, 0.42, 0.19], k.glow);
}

function gloves(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  for (let i = 0; i < 2; i++) {
    const hand = r.hands[i];
    const fore = r.elbows[i];
    if (!it || !k) {
      L.box(hand, [0.12, 0.12, 0.12], [0, -0.05, 0], SKIN);
      continue;
    }
    if (it.base === 'gauntlets') {
      L.box(hand, [0.14, 0.13, 0.14], [0, -0.05, 0], k.main);
      L.box(hand, [0.15, 0.04, 0.05], [0, -0.03, 0.06], k.hi);
      L.box(fore, [0.18, 0.14, 0.19], [0, -0.21, 0], k.hi);
      if (k.trim) L.box(fore, [0.19, 0.03, 0.2], [0, -0.15, 0], k.trim);
    } else {
      L.box(hand, [0.135, 0.13, 0.135], [0, -0.05, 0], k.main);
      L.box(fore, [0.155, 0.1, 0.165], [0, -0.22, 0], k.dark);
      if (k.trim) L.box(fore, [0.16, 0.025, 0.17], [0, -0.17, 0], k.trim);
    }
  }
}

function boots(r: Rig, L: Layer, it: Item | undefined, k: Look | undefined): void {
  for (let i = 0; i < 2; i++) {
    const foot = r.feet[i];
    const shin = r.shins[i];
    if (!it || !k) {
      L.box(foot, [0.16, 0.1, 0.27], [0, -0.03, 0.05], '#2a1f16');
      continue;
    }
    L.box(foot, [0.18, 0.11, 0.3], [0, -0.03, 0.05], k.main);
    if (it.base === 'greaves') {
      L.box(shin, [0.18, 0.36, 0.2], [0, -0.21, 0.01], k.hi);
      L.box(shin, [0.14, 0.1, 0.06], [0, -0.02, 0.1], k.main);
      L.box(foot, [0.17, 0.05, 0.12], [0, 0.03, 0.14], k.hi);
    } else {
      L.box(shin, [0.17, 0.22, 0.19], [0, -0.3, 0], k.main);
      L.box(shin, [0.19, 0.05, 0.21], [0, -0.18, 0], k.dark);
    }
    if (k.trim) L.box(shin, [0.19, 0.025, 0.21], [0, -0.34, 0], k.trim);
  }
}

function weapon(r: Rig, L: Layer, it: Item, k: Look): void {
  const h = r.hands[0];
  const y = -0.06;
  const pommel = (z: number) => {
    if (k.rarity >= 1) L.glowBox(h, [0.07, 0.07, 0.07], [0, y, z], k.glow);
    else L.box(h, [0.07, 0.07, 0.07], [0, y, z], k.dark);
  };
  switch (it.base) {
    case 'sword':
      L.box(h, [0.05, 0.05, 0.18], [0, y, 0.03], '#3a2a1a');
      L.box(h, [0.3, 0.05, 0.06], [0, y, 0.14], k.trim ?? k.main);
      L.box(h, [0.075, 0.025, 0.8], [0, y, 0.57], k.hi);
      L.box(h, [0.03, 0.03, 0.6], [0, y, 0.5], k.main);
      L.add(h, 'cone4', [0.075, 0.12, 0.03], [0, y, 1.02], k.hi, [Math.PI / 2, 0, 0]);
      pommel(-0.08);
      if (k.rarity >= 3) L.glowBox(h, [0.02, 0.035, 0.66], [0, y, 0.55], k.glow);
      break;
    case 'dagger':
      L.box(h, [0.045, 0.045, 0.13], [0, y, 0.02], '#3a2a1a');
      L.box(h, [0.17, 0.04, 0.05], [0, y, 0.1], k.trim ?? k.main);
      L.box(h, [0.06, 0.02, 0.36], [0, y, 0.3], k.hi);
      L.add(h, 'cone4', [0.06, 0.1, 0.02], [0, y, 0.53], k.hi, [Math.PI / 2, 0, 0]);
      pommel(-0.06);
      break;
    case 'axe':
      L.box(h, [0.05, 0.05, 0.92], [0, y, 0.3], WOOD);
      L.box(h, [0.045, 0.24, 0.17], [0, y - 0.12, 0.66], k.main);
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

function shield(r: Rig, L: Layer, it: Item, k: Look): void {
  const f = r.elbows[1];
  const paint = k.trim ?? new THREE.Color(CLOTH[k.tier]);
  const x = 0.1;
  switch (it.base) {
    case 'buckler':
      L.add(f, 'cyl', [0.4, 0.05, 0.4], [x, -0.15, 0.02], k.main, [0, 0, Math.PI / 2]);
      L.add(f, 'ico', [0.12, 0.12, 0.12], [x + 0.03, -0.15, 0.02], k.hi);
      break;
    case 'round':
      L.add(f, 'cyl', [0.64, 0.06, 0.64], [x, -0.14, 0.02], k.main, [0, 0, Math.PI / 2]);
      L.add(f, 'cyl', [0.66, 0.04, 0.66], [x - 0.01, -0.14, 0.02], k.dark, [0, 0, Math.PI / 2]);
      L.box(f, [0.02, 0.5, 0.1], [x + 0.035, -0.14, 0.02], paint);
      L.add(f, 'ico', [0.14, 0.14, 0.14], [x + 0.05, -0.14, 0.02], METAL_HI[Math.min(4, k.tier + 1)]);
      break;
    case 'tower':
      L.box(f, [0.06, 0.86, 0.52], [x, -0.1, 0.02], k.main);
      L.box(f, [0.065, 0.88, 0.04], [x, -0.1, 0.27], k.hi);
      L.box(f, [0.065, 0.88, 0.04], [x, -0.1, -0.23], k.hi);
      L.box(f, [0.02, 0.5, 0.09], [x + 0.035, -0.08, 0.02], paint);
      L.box(f, [0.02, 0.09, 0.32], [x + 0.035, 0.02, 0.02], paint);
      break;
  }
  if (k.rarity >= 1) L.glowBox(f, [0.03, 0.07, 0.07], [x + 0.06, -0.14, 0.02], k.glow);
}
