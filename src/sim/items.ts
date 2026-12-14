// Loot (milestone 2): base types, materials, affixes, uniques and German name generation.
// Items are plain JSON objects; generation only uses the seeded rng in the game state.

import { chance, int, pick, rand, range, type HasRng } from './rng';

export type Slot = 'weapon' | 'offhand' | 'helmet' | 'chest' | 'gloves' | 'boots' | 'amulet' | 'ring';
export const SLOTS: readonly Slot[] = ['weapon', 'offhand', 'helmet', 'chest', 'gloves', 'boots', 'amulet', 'ring'];
export const SLOT_NAMES: Record<Slot, string> = {
  weapon: 'Waffe',
  offhand: 'Schild',
  helmet: 'Helm',
  chest: 'Rüstung',
  gloves: 'Handschuhe',
  boots: 'Stiefel',
  amulet: 'Amulett',
  ring: 'Ring',
};

/** 0 normal, 1 magic, 2 rare, 3 unique */
export type Rarity = 0 | 1 | 2 | 3;
export const RARITY_NAMES = ['Gewöhnlich', 'Magisch', 'Selten', 'Einzigartig'] as const;

export type StatKey = 'dmg' | 'dmgPct' | 'aspd' | 'crit' | 'critDmg' | 'life' | 'armour' | 'regen' | 'spell';

type Gender = 'm' | 'f' | 'n' | 'p';
type Kind = 'metal' | 'leather' | 'cloth' | 'jewel';

export interface BaseType {
  id: string;
  slot: Slot;
  name: string;
  gender: Gender;
  kind: Kind;
  minLevel: number;
  /** Weapons: damage multiplier, attack speed multiplier, bonus crit, two-handed. */
  dmg?: number;
  aspd?: number;
  crit?: number;
  twoHanded?: boolean;
  /** Armour multiplier of the implicit armour roll. */
  armour?: number;
  /** Implicit spell damage (fraction). */
  spell?: number;
  weight: number;
}

export const BASES: readonly BaseType[] = [
  { id: 'dagger', slot: 'weapon', name: 'Dolch', gender: 'm', kind: 'metal', minLevel: 1, dmg: 0.68, aspd: 1.3, crit: 0.06, weight: 1 },
  { id: 'sword', slot: 'weapon', name: 'Klinge', gender: 'f', kind: 'metal', minLevel: 1, dmg: 1, aspd: 1, weight: 1.2 },
  { id: 'axe', slot: 'weapon', name: 'Axt', gender: 'f', kind: 'metal', minLevel: 2, dmg: 1.3, aspd: 0.84, weight: 1 },
  { id: 'mace', slot: 'weapon', name: 'Streitkolben', gender: 'm', kind: 'metal', minLevel: 4, dmg: 1.18, aspd: 0.9, crit: 0.02, weight: 1 },
  { id: 'staff', slot: 'weapon', name: 'Stab', gender: 'm', kind: 'cloth', minLevel: 3, dmg: 1.05, aspd: 0.95, spell: 0.35, twoHanded: true, weight: 0.8 },
  { id: 'buckler', slot: 'offhand', name: 'Faustschild', gender: 'm', kind: 'metal', minLevel: 1, armour: 0.6, weight: 1 },
  { id: 'round', slot: 'offhand', name: 'Rundschild', gender: 'm', kind: 'leather', minLevel: 4, armour: 1, weight: 1 },
  { id: 'tower', slot: 'offhand', name: 'Turmschild', gender: 'm', kind: 'metal', minLevel: 11, armour: 1.5, weight: 0.8 },
  { id: 'hood', slot: 'helmet', name: 'Kapuze', gender: 'f', kind: 'cloth', minLevel: 1, armour: 0.3, spell: 0.08, weight: 1 },
  { id: 'cap', slot: 'helmet', name: 'Lederkappe', gender: 'f', kind: 'leather', minLevel: 1, armour: 0.5, weight: 1 },
  { id: 'helm', slot: 'helmet', name: 'Helm', gender: 'm', kind: 'metal', minLevel: 4, armour: 0.8, weight: 1 },
  { id: 'greathelm', slot: 'helmet', name: 'Topfhelm', gender: 'm', kind: 'metal', minLevel: 10, armour: 1.05, weight: 0.8 },
  { id: 'horned', slot: 'helmet', name: 'Hörnerhelm', gender: 'm', kind: 'metal', minLevel: 16, armour: 1.2, weight: 0.6 },
  { id: 'robe', slot: 'chest', name: 'Gewand', gender: 'n', kind: 'cloth', minLevel: 1, armour: 0.45, spell: 0.12, weight: 1 },
  { id: 'leather', slot: 'chest', name: 'Lederwams', gender: 'n', kind: 'leather', minLevel: 1, armour: 0.75, weight: 1 },
  { id: 'chain', slot: 'chest', name: 'Kettenhemd', gender: 'n', kind: 'metal', minLevel: 5, armour: 1.05, weight: 1 },
  { id: 'plate', slot: 'chest', name: 'Plattenpanzer', gender: 'm', kind: 'metal', minLevel: 12, armour: 1.4, weight: 0.8 },
  { id: 'gloves', slot: 'gloves', name: 'Handschuhe', gender: 'p', kind: 'leather', minLevel: 1, armour: 0.35, weight: 1 },
  { id: 'gauntlets', slot: 'gloves', name: 'Panzerhandschuhe', gender: 'p', kind: 'metal', minLevel: 6, armour: 0.55, weight: 1 },
  { id: 'boots', slot: 'boots', name: 'Stiefel', gender: 'p', kind: 'leather', minLevel: 1, armour: 0.35, weight: 1 },
  { id: 'greaves', slot: 'boots', name: 'Panzerstiefel', gender: 'p', kind: 'metal', minLevel: 6, armour: 0.55, weight: 1 },
  { id: 'amulet', slot: 'amulet', name: 'Amulett', gender: 'n', kind: 'jewel', minLevel: 2, weight: 0.7 },
  { id: 'ring', slot: 'ring', name: 'Ring', gender: 'm', kind: 'jewel', minLevel: 2, weight: 0.8 },
];
export const BASE_BY_ID: Record<string, BaseType> = Object.fromEntries(BASES.map((b) => [b.id, b]));

/** Material adjective stems per tier (tier rises with item level). Also drive the colours in the view. */
export const MATERIALS: Record<Kind, readonly string[]> = {
  metal: ['Rostig', 'Eisern', 'Stählern', 'Geschwärzt', 'Runengeschmiedet'],
  leather: ['Rissig', 'Grob', 'Gegerbt', 'Gehärtet', 'Drachenledern'],
  cloth: ['Zerschlissen', 'Schlicht', 'Fein', 'Bestickt', 'Geweiht'],
  jewel: ['Kupfern', 'Silbern', 'Golden', 'Kristallen', 'Sternensilbern'],
};
export const TIERS = 5;

interface AffixDef {
  key: StatKey;
  prefix: boolean;
  /** Adjective stems (prefix) or genitive phrases (suffix), weaker → stronger roll. */
  names: readonly string[];
  slots: readonly Slot[];
  base: number;
  perLevel: number;
}

const ARMOUR_SLOTS: Slot[] = ['offhand', 'helmet', 'chest', 'gloves', 'boots'];
export const AFFIXES: readonly AffixDef[] = [
  { key: 'dmg', prefix: true, names: ['Scharf', 'Grausam', 'Mörderisch'], slots: ['weapon', 'gloves', 'ring'], base: 1, perLevel: 0.42 },
  { key: 'dmgPct', prefix: true, names: ['Wütend', 'Blutrünstig', 'Rasend'], slots: ['weapon', 'amulet', 'ring', 'gloves'], base: 0.08, perLevel: 0.006 },
  { key: 'spell', prefix: true, names: ['Glühend', 'Arkan', 'Sternenhell'], slots: ['weapon', 'helmet', 'amulet', 'ring', 'offhand'], base: 0.1, perLevel: 0.008 },
  { key: 'armour', prefix: true, names: ['Robust', 'Unbeugsam', 'Felsenfest'], slots: ARMOUR_SLOTS, base: 2, perLevel: 0.9 },
  { key: 'life', prefix: false, names: ['des Fuchses', 'des Bären', 'des Wals'], slots: [...ARMOUR_SLOTS, 'amulet', 'ring'], base: 6, perLevel: 2.2 },
  { key: 'aspd', prefix: false, names: ['der Eile', 'des Sturms', 'des Wirbelwinds'], slots: ['weapon', 'gloves', 'ring'], base: 0.05, perLevel: 0.0022 },
  { key: 'crit', prefix: false, names: ['der Präzision', 'des Falken', 'des Adlerauges'], slots: ['weapon', 'gloves', 'amulet', 'helmet'], base: 0.02, perLevel: 0.0008 },
  { key: 'critDmg', prefix: false, names: ['der Grausamkeit', 'des Henkers', 'des Schlächters'], slots: ['weapon', 'amulet', 'ring'], base: 0.15, perLevel: 0.01 },
  { key: 'regen', prefix: false, names: ['der Heilung', 'des Trolls', 'der Ewigkeit'], slots: ['chest', 'helmet', 'amulet', 'ring', 'boots'], base: 0.6, perLevel: 0.12 },
];

export const STAT_LABELS: Record<StatKey, (v: number) => string> = {
  dmg: (v) => `+${fmt(v)} Schaden`,
  dmgPct: (v) => `+${pct(v)} % Schaden`,
  aspd: (v) => `+${pct(v)} % Angriffstempo`,
  crit: (v) => `+${pct(v, 1)} % Kritische Trefferchance`,
  critDmg: (v) => `+${pct(v)} % Kritischer Schaden`,
  life: (v) => `+${fmt(v)} Leben`,
  armour: (v) => `+${fmt(v)} Rüstung`,
  regen: (v) => `+${v.toFixed(1).replace('.', ',')} Leben pro Sekunde`,
  spell: (v) => `+${pct(v)} % Zauberschaden`,
};
const fmt = (v: number) => String(Math.round(v));
const pct = (v: number, d = 0) => (v * 100).toFixed(d).replace('.', ',');

interface UniqueDef {
  name: string;
  base: string;
  affixes: [StatKey, number][]; // multipliers on the normal affix roll
}
export const UNIQUES: readonly UniqueDef[] = [
  { name: 'Grabesruh', base: 'sword', affixes: [['dmgPct', 2.2], ['life', 1.2], ['crit', 1.5]] },
  { name: 'Wächterhammer', base: 'mace', affixes: [['dmg', 1.8], ['armour', 2], ['regen', 1.6]] },
  { name: 'Mondsichel', base: 'staff', affixes: [['spell', 2.4], ['aspd', 1.5], ['life', 1]] },
  { name: 'Krone der Asche', base: 'horned', affixes: [['spell', 1.5], ['life', 1.6], ['critDmg', 1.6]] },
  { name: 'Hautwandler', base: 'leather', affixes: [['life', 2.5], ['regen', 2], ['aspd', 1.2]] },
  { name: 'Blutschwur', base: 'ring', affixes: [['dmg', 1.6], ['critDmg', 2], ['life', 1]] },
];

const RARE_WORDS = ['Wolfszahn', 'Grabesruf', 'Blutmond', 'Aschenwind', 'Knochenbrecher', 'Sturmkrähe', 'Nachtschatten', 'Totenglocke', 'Eisenwurz', 'Rabenschrei', 'Moorlicht', 'Dornenherz', 'Schädelsang', 'Frostbiss'];

export interface Item {
  id: number;
  slot: Slot;
  base: string;
  rarity: Rarity;
  level: number;
  tier: number;
  name: string;
  /** Weapon damage range (implicit). */
  dmg?: [number, number];
  /** Implicit armour. */
  armour?: number;
  affixes: [StatKey, number][];
  /** Seed for small visual variations (colours, gem placement). */
  look: number;
}

const ENDINGS: Record<Gender, string> = { m: 'er', f: 'e', n: 'es', p: 'e' };
export const adj = (stem: string, g: Gender) => stem + ENDINGS[g];

function affixValue(a: AffixDef, level: number, q: number): number {
  const v = (a.base + a.perLevel * level) * q;
  return a.key === 'dmg' || a.key === 'life' || a.key === 'armour' ? Math.max(1, Math.round(v)) : Math.round(v * 1000) / 1000;
}

function implicits(item: Item, b: BaseType): void {
  const L = item.level;
  const tierK = 1 + item.tier * 0.06;
  if (b.dmg) {
    const avg = (3 + L * 1.25) * b.dmg * tierK;
    item.dmg = [Math.max(1, Math.round(avg * 0.7)), Math.max(2, Math.round(avg * 1.3))];
  }
  if (b.armour) item.armour = Math.max(1, Math.round((2 + L * 1.0) * b.armour * tierK));
}

export interface MakeOpts {
  slot?: Slot;
  base?: string;
  rarity?: Rarity;
  tier?: number;
}

/** Roll a new item of the given item level. Deterministic for the rng state. */
export function makeItem(s: HasRng & { nextId: number }, level: number, opts: MakeOpts = {}): Item {
  let b: BaseType;
  if (opts.base) b = BASE_BY_ID[opts.base];
  else {
    const pool = BASES.filter((x) => x.minLevel <= level && (!opts.slot || x.slot === opts.slot));
    const total = pool.reduce((a, x) => a + x.weight * (x.slot === 'weapon' ? 1.1 : 1), 0);
    let r = rand(s) * total;
    b = pool[pool.length - 1];
    for (const x of pool) {
      r -= x.weight * (x.slot === 'weapon' ? 1.1 : 1);
      if (r <= 0) {
        b = x;
        break;
      }
    }
  }
  const rarity: Rarity = opts.rarity ?? 0;
  const tier = opts.tier ?? Math.min(TIERS - 1, Math.max(0, Math.floor((level - 1) / 8) - (chance(s, 0.25) ? 1 : 0)));
  const item: Item = { id: s.nextId++, slot: b.slot, base: b.id, rarity, level, tier, name: '', affixes: [], look: int(s, 0, 9999) };

  if (rarity === 3) {
    const options = UNIQUES.filter((u) => BASE_BY_ID[u.base].minLevel <= level);
    const u = pick(s, options.length ? options : UNIQUES);
    const ub = BASE_BY_ID[u.base];
    item.slot = ub.slot;
    item.base = ub.id;
    item.tier = Math.min(TIERS - 1, item.tier + 1);
    item.name = u.name;
    implicits(item, ub);
    for (const [key, k] of u.affixes) {
      const a = AFFIXES.find((x) => x.key === key)!;
      item.affixes.push([key, affixValue(a, level, k * range(s, 0.85, 1))]);
    }
    return item;
  }

  implicits(item, b);
  const material = adj(MATERIALS[b.kind][tier], b.gender);
  if (rarity === 0) {
    item.name = `${material} ${b.name}`;
    return item;
  }
  const want = rarity === 1 ? int(s, 1, 2) : int(s, 3, 4);
  const maxEach = rarity === 1 ? 1 : 2;
  const avail = AFFIXES.filter((a) => a.slots.includes(b.slot));
  let prefixes = 0;
  let suffixes = 0;
  let prefixName = '';
  let suffixName = '';
  for (let tries = 0; item.affixes.length < want && tries < 30; tries++) {
    const a = pick(s, avail);
    if (item.affixes.some(([k]) => k === a.key)) continue;
    if (a.prefix ? prefixes >= maxEach : suffixes >= maxEach) continue;
    const q = range(s, 0.55, 1);
    item.affixes.push([a.key, affixValue(a, level, q * (rarity === 2 ? 1.1 : 1))]);
    const nm = a.names[Math.min(a.names.length - 1, Math.floor(((level / 30) * 0.7 + q * 0.5) * a.names.length * 0.8))];
    if (a.prefix) {
      if (!prefixes) prefixName = adj(nm, b.gender);
      prefixes++;
    } else {
      if (!suffixes) suffixName = nm;
      suffixes++;
    }
  }
  if (rarity === 1) item.name = [prefixName, b.name, suffixName].filter(Boolean).join(' ');
  else item.name = `${pick(s, RARE_WORDS)}-${b.name}`;
  return item;
}

/** Roll the rarity of a drop. */
export function rollRarity(s: HasRng, level: number, champion: boolean): Rarity {
  const r = rand(s);
  if (level >= 5 && r < (champion ? 0.035 : 0.004)) return 3;
  if (r < (champion ? 0.3 : 0.07)) return 2;
  if (r < (champion ? 0.8 : 0.36)) return 1;
  return 0;
}

export type Equipment = Partial<Record<Slot, Item>>;

/** Summed affix + implicit stats of the worn gear (two-handed weapon disables the offhand). */
export function gearStats(eq: Equipment): Record<StatKey, number> & { weapon?: Item; armourImplicit: number } {
  const out = { dmg: 0, dmgPct: 0, aspd: 0, crit: 0, critDmg: 0, life: 0, armour: 0, regen: 0, spell: 0, armourImplicit: 0 } as Record<StatKey, number> & {
    weapon?: Item;
    armourImplicit: number;
  };
  const twoHanded = eq.weapon ? BASE_BY_ID[eq.weapon.base].twoHanded : false;
  for (const slot of SLOTS) {
    const it = eq[slot];
    if (!it || (slot === 'offhand' && twoHanded)) continue;
    const b = BASE_BY_ID[it.base];
    if (it.armour) out.armourImplicit += it.armour;
    if (b.spell) out.spell += b.spell;
    for (const [k, v] of it.affixes) out[k] += v;
  }
  out.weapon = eq.weapon;
  return out;
}

/** Gold and shards for salvaging an item. */
export function salvageValue(it: Item): { gold: number; shards: number } {
  return { gold: Math.round((2 + it.level * 0.8) * [1, 2.5, 6, 12][it.rarity]), shards: [1, 2, 5, 12][it.rarity] };
}
