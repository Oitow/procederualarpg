// Game data – tune balance here, not in the simulation code. Item tables live in items.ts.

import type { Biome } from './world';

export type MonsterShape = 'rat' | 'bat' | 'skeleton' | 'ghoul' | 'wolf' | 'bog' | 'spider' | 'archer' | 'cultist';

/**
 * How a monster fights: swarmers run in and spread around the hero, melee walk straight in,
 * bruisers hit hard and shrug off knockback, ranged keep their distance and shoot, casters drop
 * telegraphed fire on the ground, chargers leap at the hero.
 */
export type Role = 'swarm' | 'melee' | 'bruiser' | 'ranged' | 'caster' | 'charger';

export interface MonsterType {
  id: MonsterShape;
  name: string;
  role: Role;
  /** Multipliers on the level curves below. */
  life: number;
  damage: number;
  attackSpeed: number; // attacks per second
  moveSpeed: number; // m/s
  xp: number;
  gold: number;
  /** First danger level this monster can appear at. */
  minLevel: number;
  /** Body radius for crowding (m). */
  radius: number;
  color: string;
}

export const MONSTERS: readonly MonsterType[] = [
  { id: 'rat', name: 'Grubenratte', role: 'swarm', life: 0.6, damage: 0.6, attackSpeed: 1.6, moveSpeed: 3.2, xp: 0.7, gold: 0.6, minLevel: 1, radius: 0.32, color: '#8a7a68' },
  { id: 'bat', name: 'Aasflatterer', role: 'swarm', life: 0.5, damage: 0.75, attackSpeed: 1.9, moveSpeed: 4.0, xp: 0.8, gold: 0.7, minLevel: 2, radius: 0.3, color: '#5b4a6e' },
  { id: 'spider', name: 'Kriechspinne', role: 'swarm', life: 0.55, damage: 0.65, attackSpeed: 1.7, moveSpeed: 3.6, xp: 0.7, gold: 0.6, minLevel: 1, radius: 0.3, color: '#3a3040' },
  { id: 'skeleton', name: 'Knochenwächter', role: 'melee', life: 1.0, damage: 1.0, attackSpeed: 1.0, moveSpeed: 1.6, xp: 1.0, gold: 1.0, minLevel: 1, radius: 0.36, color: '#d6d0bd' },
  { id: 'wolf', name: 'Schattenwolf', role: 'charger', life: 0.9, damage: 1.05, attackSpeed: 1.3, moveSpeed: 3.6, xp: 1.1, gold: 0.9, minLevel: 4, radius: 0.4, color: '#4a4f5a' },
  { id: 'ghoul', name: 'Moorghul', role: 'bruiser', life: 1.9, damage: 1.4, attackSpeed: 0.7, moveSpeed: 1.2, xp: 1.7, gold: 1.5, minLevel: 6, radius: 0.45, color: '#5f7a4e' },
  { id: 'bog', name: 'Sumpfschlinger', role: 'bruiser', life: 1.4, damage: 1.1, attackSpeed: 0.9, moveSpeed: 1.6, xp: 1.3, gold: 1.1, minLevel: 1, radius: 0.42, color: '#4a5a3a' },
  { id: 'archer', name: 'Knochenschütze', role: 'ranged', life: 0.7, damage: 0.9, attackSpeed: 0.55, moveSpeed: 1.8, xp: 1.1, gold: 1.1, minLevel: 3, radius: 0.36, color: '#cfc8b0' },
  { id: 'cultist', name: 'Aschekultist', role: 'caster', life: 0.8, damage: 1.7, attackSpeed: 0.32, moveSpeed: 1.6, xp: 1.3, gold: 1.4, minLevel: 5, radius: 0.38, color: '#6a2a2a' },
];
export const MONSTER_BY_ID = Object.fromEntries(MONSTERS.map((m) => [m.id, m])) as Record<MonsterShape, MonsterType>;

// ------------------------------------------------------------------ world: zones, stages, bosses

export type BossSkill = 'slam' | 'summon' | 'charge';

export interface BossDef {
  name: string;
  shape: MonsterShape;
  /** Multipliers on the monster level curves (instead of the shape's own). */
  life: number;
  damage: number;
  attackSpeed: number;
  moveSpeed: number;
  radius: number;
  /** Special attacks, used in turn every `BOSS.skillEvery` seconds. */
  skills: BossSkill[];
  /** What `summon` calls in. */
  adds: MonsterShape;
}

export interface ZoneDef {
  biome: Biome;
  /** Monster pool with weights (still filtered by the monster's `minLevel`). */
  pool: [MonsterShape, number][];
  /** Swarm creatures of the biome (hordes). */
  swarm: MonsterShape[];
  /** Shooters / casters of the biome. */
  ranged: MonsterShape[];
  boss: BossDef;
}

/** The road runs through the biomes in this order, then again one act higher. */
export const ZONES: readonly ZoneDef[] = [
  {
    biome: 'pines',
    pool: [['skeleton', 2], ['rat', 2], ['bat', 1], ['wolf', 2]],
    swarm: ['rat', 'spider'],
    ranged: ['archer'],
    boss: { name: 'Grimmfang der Rudelvater', shape: 'wolf', life: 11, damage: 1.5, attackSpeed: 1.1, moveSpeed: 3.2, radius: 0.8, skills: ['charge', 'summon'], adds: 'wolf' },
  },
  {
    biome: 'deadwood',
    pool: [['skeleton', 3], ['bat', 1], ['ghoul', 1]],
    swarm: ['bat', 'rat'],
    ranged: ['archer', 'cultist'],
    boss: { name: 'Morgrath der Knochenfürst', shape: 'skeleton', life: 13, damage: 1.6, attackSpeed: 0.8, moveSpeed: 1.8, radius: 0.75, skills: ['summon', 'slam'], adds: 'skeleton' },
  },
  {
    biome: 'ruins',
    pool: [['skeleton', 2], ['ghoul', 2], ['wolf', 1]],
    swarm: ['spider', 'bat'],
    ranged: ['archer', 'cultist'],
    boss: { name: 'Vargul der Grabschänder', shape: 'ghoul', life: 14, damage: 1.8, attackSpeed: 0.65, moveSpeed: 1.6, radius: 0.85, skills: ['slam', 'charge'], adds: 'ghoul' },
  },
  {
    biome: 'swamp',
    pool: [['bog', 3], ['ghoul', 2], ['skeleton', 1]],
    swarm: ['spider', 'rat'],
    ranged: ['cultist'],
    boss: { name: 'Mutter Schlick', shape: 'bog', life: 15, damage: 1.7, attackSpeed: 0.75, moveSpeed: 1.4, radius: 0.95, skills: ['summon', 'slam'], adds: 'bog' },
  },
];

export const STAGE = {
  /** Stages per biome; after the last one comes the boss. */
  perZone: 5,
  /** Kills to clear a stage. */
  kills: 12,
  /** Monster level: 1 + zone * levelPerZone + (stage - 1). The boss is one level above the last stage. */
  levelPerZone: 6,
};

export const BOSS = {
  xp: 14,
  gold: 12,
  /** Guaranteed drops (rare or better), chance per drop to be unique. */
  drops: 2,
  uniqueChance: 0.25,
  /** Seconds between special attacks (first one a bit sooner). */
  skillEvery: 6.5,
  slam: { delay: 1.1, radius: 2.6, mult: 2.2 },
  charge: { wind: 0.7, speed: 9, time: 0.8, mult: 1.8 },
  summon: { min: 2, max: 3 },
  /** Distance ahead on the road where the boss waits. */
  ahead: 7,
  /** The next biome starts this far ahead of where the boss fell. */
  nextZoneAhead: 26,
};

// ------------------------------------------------------------------ encounters, roles, elites

/** Kinds of fights the road throws at the hero (weighted per stage, see `ENCOUNTERS`). */
export type EncounterType = 'pack' | 'swarm' | 'elite' | 'ranged' | 'chargers' | 'mixed';

export interface EncounterDef {
  type: EncounterType;
  /** Announcement (German) – empty: none. */
  title: string;
  weight: number;
  minDanger: number;
}

export const ENCOUNTERS: readonly EncounterDef[] = [
  { type: 'pack', title: '', weight: 3.2, minDanger: 1 },
  { type: 'swarm', title: 'Ein Schwarm naht!', weight: 2.2, minDanger: 2 },
  { type: 'elite', title: 'Elite', weight: 1.0, minDanger: 3 },
  { type: 'ranged', title: 'Schützen!', weight: 1.3, minDanger: 3 },
  { type: 'chargers', title: 'Das Rudel jagt!', weight: 1.0, minDanger: 4 },
  { type: 'mixed', title: 'Eine Welle rollt heran!', weight: 0.9, minDanger: 7 },
];

/** Hordes: many weak, fast monsters that stream in from one to three sides and surround the hero. */
export const SWARM = {
  /** Count = base + perLevel × danger (capped). */
  base: 9,
  perLevel: 0.9,
  max: 40,
  /** Multipliers for horde members (weaker than the same monster in a pack). */
  life: 0.4,
  damage: 0.42,
  xp: 0.4,
  /** Stage progress per kill (a normal monster counts 1). */
  worth: 0.34,
  lootChance: 0.3,
  /** Spawn distance (beyond the screen edge, they run in visibly). */
  spawn: [10, 13] as const,
};

/** Monster behaviour per role. */
export const ROLES = {
  ranged: { near: 4.2, far: 7.2, reach: 8.5, aim: 0.5, shotSpeed: 8, shotLife: 1.5, shotRadius: 0.28 },
  caster: { near: 4.5, far: 7.5, reach: 9, delay: 1.25, radius: 1.5 },
  charger: { min: 2.4, max: 6.5, wind: 0.45, speed: 9.5, time: 0.6, mult: 1.6, cooldown: 4.5 },
  /** Knockback taken (bruisers stand firm). */
  knock: { swarm: 1.3, melee: 1, bruiser: 0.35, ranged: 1, caster: 1, charger: 1 } as Record<Role, number>,
};

export type EliteAffix = 'fast' | 'armored' | 'explosive' | 'vampiric';
export const ELITE: Record<EliteAffix, { name: string; color: string }> = {
  fast: { name: 'Schnell', color: '#7ad8ff' },
  armored: { name: 'Gepanzert', color: '#c8c8d8' },
  explosive: { name: 'Explosiv', color: '#ff7a2a' },
  vampiric: { name: 'Vampirisch', color: '#e0304a' },
};
export const ELITE_FX = {
  fast: { move: 1.6, aspd: 1.35 },
  armored: { armour: 4, life: 1.25 },
  explosive: { delay: 1.0, radius: 2.2, mult: 2.2 },
  vampiric: { leech: 0.6 },
};

// ------------------------------------------------------------------ hero: weapon combos

/** Hit shapes of combo strikes, resolved against every enemy inside. */
export type HitShape = 'cone' | 'circle' | 'line' | 'bolt';

export interface ComboHit {
  shape: HitShape;
  /** Reach (m): cone/circle radius, line length, bolt travel distance. */
  range: number;
  /** Cone: full opening angle (radians). Line / bolt: width (m). */
  width: number;
  /** Damage multiplier. */
  mult: number;
  /** Duration in attack periods (heavy finishers take longer). */
  time: number;
  /** Knockback (m/s impulse), stun (s), bonus crit chance. */
  knock?: number;
  stun?: number;
  crit?: number;
  /** Line: the hero dashes along it. Circle: centre this far in front of the hero (ground slam). */
  dash?: number;
  ahead?: number;
  /** Bolt: number of enemies it passes through. */
  pierce?: number;
}

const D = Math.PI / 180;
/** Fighting style per weapon base: a 2–3 hit combo with its own shapes. */
export const COMBOS: Record<string, { name: string; hits: ComboHit[] }> = {
  fists: { name: 'Faustkampf', hits: [{ shape: 'cone', range: 1.3, width: 60 * D, mult: 1, time: 1 }] },
  sword: {
    name: 'Klingentanz',
    hits: [
      { shape: 'cone', range: 1.6, width: 80 * D, mult: 1, time: 1 },
      { shape: 'cone', range: 1.6, width: 80 * D, mult: 1, time: 1 },
      { shape: 'cone', range: 2.0, width: 160 * D, mult: 1.35, time: 1.25, knock: 3 },
    ],
  },
  axe: {
    name: 'Holzfäller',
    hits: [
      { shape: 'cone', range: 1.65, width: 70 * D, mult: 1.1, time: 1 },
      { shape: 'cone', range: 1.65, width: 70 * D, mult: 1.1, time: 1 },
      { shape: 'circle', range: 2.0, width: 0, mult: 1.15, time: 1.3, knock: 2.5 },
    ],
  },
  mace: {
    name: 'Erdbrecher',
    hits: [
      { shape: 'cone', range: 1.55, width: 60 * D, mult: 1.1, time: 1 },
      { shape: 'circle', range: 1.9, width: 0, mult: 1.5, time: 1.4, ahead: 1.1, knock: 4, stun: 0.9 },
    ],
  },
  dagger: {
    name: 'Schattenstich',
    hits: [
      { shape: 'line', range: 1.55, width: 0.6, mult: 1, time: 1 },
      { shape: 'line', range: 1.55, width: 0.6, mult: 1, time: 1 },
      { shape: 'line', range: 2.6, width: 0.9, mult: 1.5, time: 1.1, dash: 2.4, crit: 0.25 },
    ],
  },
  staff: {
    name: 'Arkane Geschosse',
    hits: [
      { shape: 'bolt', range: 7.5, width: 0.32, mult: 0.9, time: 1, pierce: 2 },
      { shape: 'bolt', range: 7.5, width: 0.32, mult: 0.9, time: 1, pierce: 2 },
      { shape: 'bolt', range: 8.5, width: 0.5, mult: 1.25, time: 1.25, pierce: 5, knock: 2 },
    ],
  },
};
/** Seconds without a swing before the combo starts over. */
export const COMBO_RESET = 1.6;
/** Hero projectile speed (staff bolts, daggers). */
export const BOLT_SPEED = 12;

export const ACT_NAMES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

export type SpellId = 'meteor' | 'frost';

export interface SpellDef {
  id: SpellId;
  name: string;
  unlock: number; // hero level
  cooldown: number; // s
  /** Damage = average weapon hit × mult × (1 + spell damage). */
  mult: number;
  radius: number;
  /** Seconds between cast and impact. */
  delay: number;
  castTime: number;
}

export const SPELLS: Record<SpellId, SpellDef> = {
  meteor: { id: 'meteor', name: 'Meteor', unlock: 3, cooldown: 7, mult: 2.2, radius: 2.2, delay: 0.7, castTime: 0.45 },
  frost: { id: 'frost', name: 'Frostnova', unlock: 6, cooldown: 10, mult: 1.0, radius: 2.8, delay: 0, castTime: 0.35 },
};

export const BALANCE = {
  tick: 0.05, // seconds per simulation step (20 Hz)

  hero: {
    moveSpeed: 2.7,
    range: 1.35,
    radius: 0.4,
    baseLife: 80,
    lifePerLevel: 14,
    /** Innate damage growth per level on top of the weapon. */
    damagePerLevel: [1.6, 2.4] as const,
    fists: [2, 4] as const,
    attackSpeed: 1.25,
    baseArmour: 3,
    armourPerLevel: 2,
    critChance: 0.05,
    critMulti: 1.75,
    regenCombat: 0.012, // fraction of max life per second
    regenTravel: 0.08,
    respawnTime: 3,
    chill: { time: 3, slow: 0.5 },
  },

  monster: {
    // Level curves: base * (1 + linear*(l-1)) * growth^(l-1)
    life: { base: 20, linear: 0.3, growth: 1.06 },
    damage: { base: 2.6, linear: 0.22, growth: 1.05 },
    armour: { base: 1, linear: 0.5, growth: 1.0 },
    xp: { base: 5, linear: 0.6, growth: 1.03 },
    gold: { base: 2, linear: 0.5, growth: 1.02 },
    range: 1.45,
    /** Seconds a fresh monster needs to climb out of the ground. */
    emerge: 0.7,
    championChance: 0.12,
    championMinDanger: 3,
    champion: { life: 2.6, damage: 1.4, xp: 3, gold: 3 },
  },

  world: {
    spawnRadius: [7, 9] as const, // packs appear around the hero, from all sides
    gapMin: 3, // walking distance between packs
    gapMax: 7,
    packMin: 2,
    packMax: 3,
    /** One more monster per pack every N danger levels. */
    packGrowth: 8,
    goldDropChance: 0.6,
  },

  loot: {
    dropChance: 0.12,
    championDrops: 1,
  },

  xpToLevel: (level: number) => Math.round(30 * level * Math.pow(1.17, level - 1)),
};

export function curve(c: { base: number; linear: number; growth: number }, level: number): number {
  return c.base * (1 + c.linear * (level - 1)) * Math.pow(c.growth, level - 1);
}
