// Loot (milestone 2): base types, materials, affixes, uniques and German name generation.
// Items are plain JSON objects; generation only uses the seeded rng in the game state.

import { chance, int, pick, rand, range, type HasRng } from './rng';
import { BASE_SKILL, SKILL_CHANCE, SKILL_ORDER, SKILL_SLOTS, SKILL_SOURCES, type SkillId } from './skills';

/** Where an item goes: rings fit both ring slots. */
export type ItemSlot = 'head' | 'neck' | 'ears' | 'ring' | 'chest' | 'cloak' | 'gloves' | 'legs' | 'feet' | 'weapon' | 'offhand' | 'aura';
/** Equipment slots of the hero. */
export type Slot = Exclude<ItemSlot, 'ring'> | 'ring1' | 'ring2';
export const SLOTS: readonly Slot[] = ['head', 'neck', 'ears', 'ring1', 'ring2', 'chest', 'cloak', 'gloves', 'legs', 'feet', 'weapon', 'offhand', 'aura'];
export const SLOT_NAMES: Record<Slot, string> = {
  head: 'Kopf',
  neck: 'Hals',
  ears: 'Ohrringe',
  ring1: 'Ring 1',
  ring2: 'Ring 2',
  chest: 'Oberkörper',
  cloak: 'Umhang',
  gloves: 'Handschuhe',
  legs: 'Hose',
  feet: 'Schuhe',
  weapon: 'Waffe',
  offhand: 'Nebenhand',
  aura: 'Aura',
};
export const ITEM_SLOT_NAMES: Record<ItemSlot, string> = { ...SLOT_NAMES, ring: 'Ring' } as Record<ItemSlot, string>;
/** Equipment slots an item of this kind can be worn in. */
export const slotsFor = (s: ItemSlot): Slot[] => (s === 'ring' ? ['ring1', 'ring2'] : [s]);
/** Relative drop frequency per item slot (before the base type weights). */
const SLOT_WEIGHT: Record<ItemSlot, number> = { weapon: 1.3, offhand: 0.8, head: 1, neck: 0.8, ears: 0.7, ring: 1.2, chest: 1, cloak: 0.9, gloves: 1, legs: 1, feet: 1, aura: 0.6 };

/** 0 normal, 1 magic, 2 rare, 3 unique */
export type Rarity = 0 | 1 | 2 | 3;
export const RARITY_NAMES = ['Gewöhnlich', 'Magisch', 'Selten', 'Einzigartig'] as const;

export type StatKey = 'dmg' | 'dmgPct' | 'aspd' | 'crit' | 'critDmg' | 'life' | 'armour' | 'regen' | 'spell' | 'move';
export const STAT_KEYS: readonly StatKey[] = ['dmg', 'dmgPct', 'aspd', 'crit', 'critDmg', 'life', 'armour', 'regen', 'spell', 'move'];

type Gender = 'm' | 'f' | 'n' | 'p';
export type Kind = 'metal' | 'leather' | 'cloth' | 'jewel' | 'bone' | 'rune';

export interface BaseType {
  id: string;
  slot: ItemSlot;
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
  /** Implicit stat: rolled like an affix of that key, times the factor (jewellery, auras). */
  imp?: [StatKey, number];
  /** Own material words instead of the kind's (e.g. the gold chain is always gold). */
  materials?: readonly string[];
  weight: number;
}

export const BASES: readonly BaseType[] = [
  // Waffe
  { id: 'dagger', slot: 'weapon', name: 'Dolch', gender: 'm', kind: 'metal', minLevel: 1, dmg: 0.68, aspd: 1.3, crit: 0.06, weight: 1 },
  { id: 'sword', slot: 'weapon', name: 'Klinge', gender: 'f', kind: 'metal', minLevel: 1, dmg: 1, aspd: 1, weight: 1.2 },
  { id: 'axe', slot: 'weapon', name: 'Axt', gender: 'f', kind: 'metal', minLevel: 2, dmg: 1.3, aspd: 0.84, weight: 1 },
  { id: 'mace', slot: 'weapon', name: 'Streitkolben', gender: 'm', kind: 'metal', minLevel: 4, dmg: 1.18, aspd: 0.9, crit: 0.02, weight: 1 },
  { id: 'staff', slot: 'weapon', name: 'Stab', gender: 'm', kind: 'cloth', minLevel: 3, dmg: 1.05, aspd: 0.95, spell: 0.35, twoHanded: true, weight: 0.8 },
  // Nebenhand
  { id: 'buckler', slot: 'offhand', name: 'Faustschild', gender: 'm', kind: 'metal', minLevel: 1, armour: 0.6, weight: 1 },
  { id: 'round', slot: 'offhand', name: 'Rundschild', gender: 'm', kind: 'leather', minLevel: 4, armour: 1, weight: 1 },
  { id: 'tower', slot: 'offhand', name: 'Turmschild', gender: 'm', kind: 'metal', minLevel: 11, armour: 1.5, weight: 0.8 },
  { id: 'tome', slot: 'offhand', name: 'Zauberbuch', gender: 'n', kind: 'cloth', minLevel: 3, spell: 0.2, weight: 0.7 },
  // Kopf
  { id: 'hood', slot: 'head', name: 'Kapuze', gender: 'f', kind: 'cloth', minLevel: 1, armour: 0.3, spell: 0.06, weight: 1 },
  { id: 'cap', slot: 'head', name: 'Lederkappe', gender: 'f', kind: 'leather', minLevel: 1, armour: 0.5, weight: 1 },
  { id: 'wizard', slot: 'head', name: 'Spitzer Zauberhut', gender: 'm', kind: 'cloth', minLevel: 2, armour: 0.25, spell: 0.14, weight: 1 },
  { id: 'helm', slot: 'head', name: 'Helm', gender: 'm', kind: 'metal', minLevel: 4, armour: 0.8, weight: 1 },
  { id: 'greathelm', slot: 'head', name: 'Topfhelm', gender: 'm', kind: 'metal', minLevel: 10, armour: 1.05, weight: 0.8 },
  { id: 'horned', slot: 'head', name: 'Hörnerhelm', gender: 'm', kind: 'metal', minLevel: 16, armour: 1.2, weight: 0.6 },
  { id: 'circlet', slot: 'head', name: 'Reif', gender: 'm', kind: 'jewel', minLevel: 6, armour: 0.2, imp: ['spell', 0.6], weight: 0.6 },
  { id: 'crown', slot: 'head', name: 'Krone', gender: 'f', kind: 'jewel', minLevel: 14, armour: 0.35, imp: ['life', 0.8], weight: 0.4 },
  // Hals
  { id: 'goldchain', slot: 'neck', name: 'Goldkette', gender: 'f', kind: 'jewel', minLevel: 1, imp: ['life', 0.6], materials: ['Dünn', 'Schlicht', 'Schwer', 'Prunkvoll', 'Königlich'], weight: 1 },
  { id: 'amulet', slot: 'neck', name: 'Amulett', gender: 'n', kind: 'jewel', minLevel: 2, imp: ['spell', 0.6], weight: 1 },
  { id: 'bonechain', slot: 'neck', name: 'Knochenkette', gender: 'f', kind: 'bone', minLevel: 3, imp: ['critDmg', 0.6], weight: 0.8 },
  // Ohrringe
  { id: 'studs', slot: 'ears', name: 'Ohrstecker', gender: 'p', kind: 'jewel', minLevel: 2, imp: ['crit', 0.5], weight: 1 },
  { id: 'hoops', slot: 'ears', name: 'Kreolen', gender: 'p', kind: 'jewel', minLevel: 3, imp: ['aspd', 0.5], weight: 1 },
  { id: 'drops', slot: 'ears', name: 'Ohrgehänge', gender: 'n', kind: 'jewel', minLevel: 5, imp: ['spell', 0.5], weight: 0.8 },
  // Ring
  { id: 'ring', slot: 'ring', name: 'Ring', gender: 'm', kind: 'jewel', minLevel: 1, weight: 1 },
  { id: 'signet', slot: 'ring', name: 'Siegelring', gender: 'm', kind: 'jewel', minLevel: 4, imp: ['dmg', 0.5], weight: 0.7 },
  // Oberkörper
  { id: 'robe', slot: 'chest', name: 'Gewand', gender: 'n', kind: 'cloth', minLevel: 1, armour: 0.45, spell: 0.12, weight: 1 },
  { id: 'leather', slot: 'chest', name: 'Lederwams', gender: 'n', kind: 'leather', minLevel: 1, armour: 0.75, weight: 1 },
  { id: 'chain', slot: 'chest', name: 'Kettenhemd', gender: 'n', kind: 'metal', minLevel: 5, armour: 1.05, weight: 1 },
  { id: 'plate', slot: 'chest', name: 'Plattenpanzer', gender: 'm', kind: 'metal', minLevel: 12, armour: 1.4, weight: 0.8 },
  // Umhang
  { id: 'travel', slot: 'cloak', name: 'Reiseumhang', gender: 'm', kind: 'cloth', minLevel: 1, armour: 0.25, weight: 1 },
  { id: 'hooded', slot: 'cloak', name: 'Kapuzenmantel', gender: 'm', kind: 'cloth', minLevel: 3, armour: 0.3, spell: 0.05, weight: 1 },
  { id: 'fur', slot: 'cloak', name: 'Fellumhang', gender: 'm', kind: 'leather', minLevel: 5, armour: 0.45, weight: 0.9 },
  { id: 'rag', slot: 'cloak', name: 'Fetzenumhang', gender: 'm', kind: 'cloth', minLevel: 1, armour: 0.15, imp: ['regen', 0.6], weight: 0.7 },
  // Handschuhe
  { id: 'wraps', slot: 'gloves', name: 'Handwickel', gender: 'p', kind: 'cloth', minLevel: 1, armour: 0.2, imp: ['aspd', 0.3], weight: 0.8 },
  { id: 'gloves', slot: 'gloves', name: 'Handschuhe', gender: 'p', kind: 'leather', minLevel: 1, armour: 0.35, weight: 1 },
  { id: 'gauntlets', slot: 'gloves', name: 'Panzerhandschuhe', gender: 'p', kind: 'metal', minLevel: 6, armour: 0.55, weight: 1 },
  // Hose
  { id: 'trousers', slot: 'legs', name: 'Stoffhose', gender: 'f', kind: 'cloth', minLevel: 1, armour: 0.3, weight: 1 },
  { id: 'leggings', slot: 'legs', name: 'Lederhose', gender: 'f', kind: 'leather', minLevel: 1, armour: 0.45, weight: 1 },
  { id: 'chainlegs', slot: 'legs', name: 'Kettenbeinlinge', gender: 'p', kind: 'metal', minLevel: 5, armour: 0.7, weight: 1 },
  { id: 'platelegs', slot: 'legs', name: 'Plattenbeinschienen', gender: 'p', kind: 'metal', minLevel: 12, armour: 0.95, weight: 0.8 },
  // Schuhe
  { id: 'sandals', slot: 'feet', name: 'Sandalen', gender: 'p', kind: 'leather', minLevel: 1, armour: 0.2, imp: ['move', 0.6], weight: 0.8 },
  { id: 'boots', slot: 'feet', name: 'Stiefel', gender: 'p', kind: 'leather', minLevel: 1, armour: 0.35, weight: 1 },
  { id: 'greaves', slot: 'feet', name: 'Panzerstiefel', gender: 'p', kind: 'metal', minLevel: 6, armour: 0.55, weight: 1 },
  // Aura
  { id: 'ember', slot: 'aura', name: 'Glutaura', gender: 'f', kind: 'rune', minLevel: 3, imp: ['dmgPct', 1.2], weight: 1 },
  { id: 'frost', slot: 'aura', name: 'Frostaura', gender: 'f', kind: 'rune', minLevel: 3, imp: ['armour', 1.6], weight: 1 },
  { id: 'shadow', slot: 'aura', name: 'Schattenaura', gender: 'f', kind: 'rune', minLevel: 5, imp: ['crit', 1.2], weight: 1 },
  { id: 'holy', slot: 'aura', name: 'Lichtaura', gender: 'f', kind: 'rune', minLevel: 5, imp: ['regen', 1.6], weight: 1 },
];
export const BASE_BY_ID: Record<string, BaseType> = Object.fromEntries(BASES.map((b) => [b.id, b]));

/** Material adjective stems per tier (tier rises with item level). Also drive the colours in the view. */
export const MATERIALS: Record<Kind, readonly string[]> = {
  metal: ['Rostig', 'Eisern', 'Stählern', 'Geschwärzt', 'Runengeschmiedet'],
  leather: ['Rissig', 'Grob', 'Gegerbt', 'Gehärtet', 'Drachenledern'],
  cloth: ['Zerschlissen', 'Schlicht', 'Fein', 'Bestickt', 'Geweiht'],
  jewel: ['Kupfern', 'Silbern', 'Golden', 'Kristallen', 'Sternensilbern'],
  bone: ['Morsch', 'Bleich', 'Geschnitzt', 'Uralt', 'Verflucht'],
  rune: ['Schwach', 'Matt', 'Klar', 'Strahlend', 'Gleißend'],
};
export const TIERS = 5;

interface AffixDef {
  key: StatKey;
  prefix: boolean;
  /** Adjective stems (prefix) or genitive phrases (suffix), weaker → stronger roll. */
  names: readonly string[];
  slots: readonly ItemSlot[];
  base: number;
  perLevel: number;
}

const ARMOUR_SLOTS: ItemSlot[] = ['offhand', 'head', 'chest', 'cloak', 'gloves', 'legs', 'feet'];
export const AFFIXES: readonly AffixDef[] = [
  { key: 'dmg', prefix: true, names: ['Scharf', 'Grausam', 'Mörderisch'], slots: ['weapon', 'gloves', 'ring'], base: 1, perLevel: 0.42 },
  { key: 'dmgPct', prefix: true, names: ['Wütend', 'Blutrünstig', 'Rasend'], slots: ['weapon', 'neck', 'ring', 'gloves', 'aura'], base: 0.08, perLevel: 0.006 },
  { key: 'spell', prefix: true, names: ['Glühend', 'Arkan', 'Sternenhell'], slots: ['weapon', 'head', 'neck', 'ears', 'ring', 'offhand', 'aura'], base: 0.1, perLevel: 0.008 },
  { key: 'armour', prefix: true, names: ['Robust', 'Unbeugsam', 'Felsenfest'], slots: ARMOUR_SLOTS, base: 2, perLevel: 0.9 },
  { key: 'life', prefix: false, names: ['des Fuchses', 'des Bären', 'des Wals'], slots: [...ARMOUR_SLOTS, 'neck', 'ring', 'ears'], base: 6, perLevel: 2.2 },
  { key: 'aspd', prefix: false, names: ['der Eile', 'des Sturms', 'des Wirbelwinds'], slots: ['weapon', 'gloves', 'ring', 'ears'], base: 0.05, perLevel: 0.0022 },
  { key: 'crit', prefix: false, names: ['der Präzision', 'des Falken', 'des Adlerauges'], slots: ['weapon', 'gloves', 'neck', 'head', 'ears'], base: 0.02, perLevel: 0.0008 },
  { key: 'critDmg', prefix: false, names: ['der Grausamkeit', 'des Henkers', 'des Schlächters'], slots: ['weapon', 'neck', 'ring'], base: 0.15, perLevel: 0.01 },
  { key: 'regen', prefix: false, names: ['der Heilung', 'des Trolls', 'der Ewigkeit'], slots: ['chest', 'head', 'neck', 'ring', 'feet', 'cloak', 'aura'], base: 0.6, perLevel: 0.12 },
  { key: 'move', prefix: false, names: ['der Wanderschaft', 'des Hirsches', 'des Windes'], slots: ['feet', 'cloak', 'legs'], base: 0.04, perLevel: 0.0012 },
];
const AFFIX_BY_KEY = Object.fromEntries(AFFIXES.map((a) => [a.key, a])) as Record<StatKey, AffixDef>;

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
  move: (v) => `+${pct(v)} % Bewegungstempo`,
};
const fmt = (v: number) => String(Math.round(v));
const pct = (v: number, d = 0) => (v * 100).toFixed(d).replace('.', ',');

interface UniqueDef {
  name: string;
  base: string;
  affixes: [StatKey, number][]; // multipliers on the normal affix roll
  /** Fixed signature look. */
  mods: ModId[];
  /** Granted skill (otherwise the base type's). */
  skill?: SkillId;
}
export const UNIQUES: readonly UniqueDef[] = [
  { name: 'Grabesruh', base: 'sword', affixes: [['dmgPct', 2.2], ['life', 1.2], ['crit', 1.5]], mods: ['runes', 'frost'], skill: 'whirl' },
  { name: 'Wächterhammer', base: 'mace', affixes: [['dmg', 1.8], ['armour', 2], ['regen', 1.6]], mods: ['gilded', 'spiked'], skill: 'shout' },
  { name: 'Mondsichel', base: 'staff', affixes: [['spell', 2.4], ['aspd', 1.5], ['life', 1]], mods: ['runes', 'gems'], skill: 'chain' },
  { name: 'Krone der Asche', base: 'horned', affixes: [['spell', 1.5], ['life', 1.6], ['critDmg', 1.6]], mods: ['charred', 'flame'], skill: 'meteor' },
  { name: 'Hautwandler', base: 'leather', affixes: [['life', 2.5], ['regen', 2], ['aspd', 1.2]], mods: ['patched', 'bone'], skill: 'leech' },
  { name: 'Blutschwur', base: 'ring', affixes: [['dmg', 1.6], ['critDmg', 2], ['life', 1]], mods: ['gems'], skill: 'leech' },
  { name: 'Sternenhut', base: 'wizard', affixes: [['spell', 2.2], ['crit', 1.4], ['life', 1]], mods: ['runes', 'gems', 'holes'], skill: 'nova' },
  { name: 'Mantel der Gehenkten', base: 'rag', affixes: [['life', 1.8], ['move', 2], ['regen', 1.5]], mods: ['tattered', 'holes', 'charred'], skill: 'roll' },
  { name: 'Herz der Glut', base: 'ember', affixes: [['dmgPct', 1.6], ['spell', 1.6], ['life', 1]], mods: ['flame'] },
];

const RARE_WORDS = ['Wolfszahn', 'Grabesruf', 'Blutmond', 'Aschenwind', 'Knochenbrecher', 'Sturmkrähe', 'Nachtschatten', 'Totenglocke', 'Eisenwurz', 'Rabenschrei', 'Moorlicht', 'Dornenherz', 'Schädelsang', 'Frostbiss'];

export interface Item {
  id: number;
  slot: ItemSlot;
  base: string;
  rarity: Rarity;
  level: number;
  tier: number;
  name: string;
  /** Weapon damage range (implicit). */
  dmg?: [number, number];
  /** Implicit armour. */
  armour?: number;
  /** Implicit stat of the base type (jewellery, auras). */
  implicit?: [StatKey, number];
  affixes: [StatKey, number][];
  /** Seed for visual variations (colours, gem placement, procedural looks). */
  look: number;
  /** Appearance modifiers (procedural look, named in the item name). */
  mods?: ModId[];
  /** Skill the item grants while worn ("Gewährt: …"). */
  skill?: SkillId;
}

// ------------------------------------------------------------------ appearance modifiers

export type ModId = 'tattered' | 'holes' | 'rust' | 'dented' | 'patched' | 'charred' | 'gilded' | 'spiked' | 'runes' | 'gems' | 'bone' | 'frost' | 'flame';

interface ModDef {
  /** Adjective stem for the name. */
  word: string;
  /** German label for the item card. */
  label: string;
  kinds: readonly Kind[];
  /** Wear and tear (common on plain drops) vs. ornament (common on magic and better). */
  worn: boolean;
}

const SOFT: Kind[] = ['cloth', 'leather'];
export const MODS: Record<ModId, ModDef> = {
  tattered: { word: 'Zerlumpt', label: 'Zerlumpt – ausgefranste Ränder', kinds: SOFT, worn: true },
  holes: { word: 'Löchrig', label: 'Löchrig – Löcher im Stoff', kinds: SOFT, worn: true },
  patched: { word: 'Geflickt', label: 'Geflickt – Flicken in anderer Farbe', kinds: SOFT, worn: true },
  rust: { word: 'Rostig', label: 'Rostig – Rostflecken', kinds: ['metal'], worn: true },
  dented: { word: 'Verbeult', label: 'Verbeult – Dellen und Scharten', kinds: ['metal'], worn: true },
  charred: { word: 'Verkohlt', label: 'Verkohlt – angesengt, glimmend', kinds: ['cloth', 'leather', 'metal'], worn: true },
  gilded: { word: 'Vergoldet', label: 'Vergoldet – goldene Säume', kinds: ['cloth', 'leather', 'metal'], worn: false },
  spiked: { word: 'Stachelig', label: 'Stachelig – Dornen', kinds: ['leather', 'metal'], worn: false },
  runes: { word: 'Runenbesetzt', label: 'Runenbesetzt – leuchtende Runen', kinds: ['cloth', 'leather', 'metal'], worn: false },
  gems: { word: 'Juwelenbesetzt', label: 'Juwelenbesetzt – Edelsteine', kinds: ['cloth', 'leather', 'metal', 'jewel'], worn: false },
  bone: { word: 'Knochenbesetzt', label: 'Knochenbesetzt – Knochen und Zähne', kinds: ['cloth', 'leather', 'metal'], worn: false },
  frost: { word: 'Frostig', label: 'Frostig – Reif und Eiszapfen', kinds: ['cloth', 'leather', 'metal'], worn: false },
  flame: { word: 'Flammend', label: 'Flammend – Glut und Funken', kinds: ['cloth', 'leather', 'metal'], worn: false },
};
const MOD_IDS = Object.keys(MODS) as ModId[];
/** Slots whose look follows the modifiers (jewellery and auras keep their standard look). */
const MOD_SLOTS: ItemSlot[] = ['head', 'chest', 'cloak', 'gloves', 'legs', 'feet', 'weapon', 'offhand'];
const EXCLUSIVE: [ModId, ModId][] = [['frost', 'flame'], ['frost', 'charred'], ['rust', 'gilded'], ['tattered', 'gilded']];

/** Modifiers forced by the base or material (not repeated in the name). */
function forcedMods(b: BaseType, tier: number): ModId[] {
  if (b.id === 'rag') return ['tattered'];
  if (b.kind === 'metal' && tier === 0) return ['rust']; // "Rostig" is already the material word
  return [];
}

/**
 * Roll the appearance modifiers of an item from its own look seed (the game rng is not touched,
 * so looks never change the balance). Rarity adds more and nicer ones.
 */
export function rollMods(b: BaseType, rarity: Rarity, tier: number, look: number): ModId[] {
  const forced = forcedMods(b, tier);
  if (!MOD_SLOTS.includes(b.slot)) return [];
  const r = { rng: (look * 7919 + 13) | 0 };
  const [p1, p2] = [[0.42, 0.12], [0.55, 0.2], [0.75, 0.4], [0, 0]][rarity];
  const n = (chance(r, p1) ? 1 : 0) + (chance(r, p2) ? 1 : 0);
  const out = [...forced];
  for (let i = 0; i < n; i++) {
    const options = MOD_IDS.filter((m) => MODS[m].kinds.includes(b.kind) && !out.includes(m) && !EXCLUSIVE.some(([a, c]) => (a === m && out.includes(c)) || (c === m && out.includes(a))));
    if (!options.length) break;
    const w = (m: ModId) => (MODS[m].worn ? [3, 1.3, 0.6][rarity] * (tier <= 1 ? 1.4 : 0.8) : [0.35, 1, 1.6][rarity]);
    let q = rand(r) * options.reduce((a, m) => a + w(m), 0);
    let chosen = options[options.length - 1];
    for (const m of options) {
      q -= w(m);
      if (q <= 0) {
        chosen = m;
        break;
      }
    }
    out.push(chosen);
  }
  return out;
}

/** Modifier words shown in the name (forced ones are already said by base / material). */
export function namedMods(it: Item): ModId[] {
  const b = BASE_BY_ID[it.base];
  const forced = forcedMods(b, it.tier);
  return (it.mods ?? []).filter((m) => !forced.includes(m));
}

const ENDINGS: Record<Gender, string> = { m: 'er', f: 'e', n: 'es', p: 'e' };
export const adj = (stem: string, g: Gender) => stem + ENDINGS[g];

/** 13 slots instead of 8: every roll is a bit weaker so the balance targets hold. */
export const AFFIX_K = 0.75;

function affixValue(a: AffixDef, level: number, q: number): number {
  const v = (a.base + a.perLevel * level) * q * AFFIX_K;
  return a.key === 'dmg' || a.key === 'life' || a.key === 'armour' ? Math.max(1, Math.round(v)) : Math.round(v * 1000) / 1000;
}

/** Implicit stats are weaker than a full affix roll. */
const IMPLICIT_K = 0.5;

function implicits(item: Item, b: BaseType): void {
  const L = item.level;
  const tierK = 1 + item.tier * 0.06;
  if (b.dmg) {
    const avg = (3 + L * 1.25) * b.dmg * tierK;
    item.dmg = [Math.max(1, Math.round(avg * 0.7)), Math.max(2, Math.round(avg * 1.3))];
  }
  if (b.armour) item.armour = Math.max(1, Math.round((2 + L * 1.0) * b.armour * tierK));
  if (b.imp) item.implicit = [b.imp[0], affixValue(AFFIX_BY_KEY[b.imp[0]], L, b.imp[1] * tierK * IMPLICIT_K)];
}

export interface MakeOpts {
  slot?: ItemSlot;
  base?: string;
  rarity?: Rarity;
  tier?: number;
  /** Fixed appearance modifiers (monster gear, tests) instead of rolling them. */
  mods?: ModId[];
}

function pickBase(s: HasRng, level: number, slot?: ItemSlot): BaseType {
  const pool = BASES.filter((x) => x.minLevel <= level && (!slot || x.slot === slot));
  // Two stages: slot first (so slots with many base types are not over-represented), then base.
  const bySlot = new Map<ItemSlot, BaseType[]>();
  for (const b of pool) bySlot.set(b.slot, [...(bySlot.get(b.slot) ?? []), b]);
  const slots = [...bySlot.keys()];
  let r = rand(s) * slots.reduce((a, k) => a + SLOT_WEIGHT[k], 0);
  let chosen = slots[slots.length - 1];
  for (const k of slots) {
    r -= SLOT_WEIGHT[k];
    if (r <= 0) {
      chosen = k;
      break;
    }
  }
  const list = bySlot.get(chosen)!;
  let q = rand(s) * list.reduce((a, x) => a + x.weight, 0);
  for (const x of list) {
    q -= x.weight;
    if (q <= 0) return x;
  }
  return list[list.length - 1];
}

/** Material word of an item (tier), declined for the base type. */
export function materialName(b: BaseType, tier: number): string {
  return adj((b.materials ?? MATERIALS[b.kind])[tier], b.gender);
}

/** Roll a new item of the given item level. Deterministic for the rng state. */
export function makeItem(s: HasRng & { nextId: number }, level: number, opts: MakeOpts = {}): Item {
  const b = opts.base ? BASE_BY_ID[opts.base] : pickBase(s, level, opts.slot);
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
    item.mods = [...u.mods];
    implicits(item, ub);
    const sk = u.skill ?? BASE_SKILL[ub.id];
    if (sk) item.skill = sk;
    for (const [key, k] of u.affixes) item.affixes.push([key, affixValue(AFFIX_BY_KEY[key], level, k * range(s, 0.85, 1))]);
    return item;
  }

  implicits(item, b);
  // Skills: fixed on auras and shields, a chance on other carriers (more on better items)
  const fixed = BASE_SKILL[b.id];
  const pool = b.id === 'tome' || b.slot !== 'offhand' ? SKILL_SOURCES[b.slot] : undefined;
  const roll = rand(s);
  if (fixed) item.skill = fixed;
  else if (pool && roll < SKILL_CHANCE[rarity]) item.skill = pool[Math.floor(rand(s) * pool.length)];
  const mods = opts.mods ?? rollMods(b, rarity, tier, item.look);
  if (mods.length) item.mods = mods;
  const words = namedMods(item).map((m) => adj(MODS[m].word, b.gender));
  const lower = (w: string) => w.charAt(0).toLowerCase() + w.slice(1);
  if (rarity === 0) {
    const named = words.slice(0, 2);
    item.name = named.length ? `${named.map((w, i) => (i ? lower(w) : w)).join(' ')} ${b.name}` : `${materialName(b, tier)} ${b.name}`;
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
  if (rarity === 1) {
    const first = [words[0], prefixName].filter(Boolean).map((w, i) => (i ? lower(w) : w));
    item.name = [...first, b.name, suffixName].filter(Boolean).join(' ');
  } else item.name = [words[0], `${pick(s, RARE_WORDS)}-${b.name.split(' ').pop()}`].filter(Boolean).join(' ');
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

export const isTwoHanded = (it?: Item) => !!it && !!BASE_BY_ID[it.base].twoHanded;

export type GearStats = Record<StatKey, number> & { weapon?: Item; armourImplicit: number };

/** Summed affix + implicit stats of the worn gear (a two-handed weapon disables the offhand). */
export function gearStats(eq: Equipment): GearStats {
  const out = { dmg: 0, dmgPct: 0, aspd: 0, crit: 0, critDmg: 0, life: 0, armour: 0, regen: 0, spell: 0, move: 0, armourImplicit: 0 } as GearStats;
  const twoHanded = isTwoHanded(eq.weapon);
  for (const slot of SLOTS) {
    const it = eq[slot];
    if (!it || (slot === 'offhand' && twoHanded)) continue;
    const b = BASE_BY_ID[it.base];
    if (it.armour) out.armourImplicit += it.armour;
    if (b.spell) out.spell += b.spell;
    if (it.implicit) out[it.implicit[0]] += it.implicit[1];
    for (const [k, v] of it.affixes) out[k] += v;
  }
  out.weapon = eq.weapon;
  return out;
}

/** Gold and shards for salvaging an item. */
export function salvageValue(it: Item): { gold: number; shards: number } {
  return { gold: Math.round((2 + it.level * 0.8) * [1, 2.5, 6, 12][it.rarity]), shards: [1, 2, 5, 12][it.rarity] };
}

/** The hero's skills: distinct skills of the worn items in slot order, at most four. */
export function activeSkills(eq: Equipment): SkillId[] {
  const out: SkillId[] = [];
  const two = isTwoHanded(eq.weapon);
  for (const slot of SKILL_ORDER) {
    const it = eq[slot];
    if (!it?.skill || (slot === 'offhand' && two) || out.includes(it.skill)) continue;
    out.push(it.skill);
    if (out.length >= SKILL_SLOTS) break;
  }
  return out;
}
