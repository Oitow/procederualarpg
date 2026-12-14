// Game data – tune balance here, not in the simulation code. Item tables live in items.ts.

import type { Biome } from './world';

export type MonsterShape = 'rat' | 'bat' | 'skeleton' | 'ghoul' | 'wolf' | 'bog';

export interface MonsterType {
  id: MonsterShape;
  name: string;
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
  { id: 'rat', name: 'Grubenratte', life: 0.6, damage: 0.6, attackSpeed: 1.6, moveSpeed: 3.2, xp: 0.7, gold: 0.6, minLevel: 1, radius: 0.32, color: '#8a7a68' },
  { id: 'bat', name: 'Aasflatterer', life: 0.5, damage: 0.75, attackSpeed: 1.9, moveSpeed: 4.0, xp: 0.8, gold: 0.7, minLevel: 2, radius: 0.3, color: '#5b4a6e' },
  { id: 'skeleton', name: 'Knochenwächter', life: 1.0, damage: 1.0, attackSpeed: 1.0, moveSpeed: 1.6, xp: 1.0, gold: 1.0, minLevel: 1, radius: 0.36, color: '#d6d0bd' },
  { id: 'wolf', name: 'Schattenwolf', life: 0.9, damage: 1.05, attackSpeed: 1.3, moveSpeed: 3.6, xp: 1.1, gold: 0.9, minLevel: 4, radius: 0.4, color: '#4a4f5a' },
  { id: 'ghoul', name: 'Moorghul', life: 1.9, damage: 1.4, attackSpeed: 0.7, moveSpeed: 1.2, xp: 1.7, gold: 1.5, minLevel: 6, radius: 0.45, color: '#5f7a4e' },
  { id: 'bog', name: 'Sumpfschlinger', life: 1.4, damage: 1.1, attackSpeed: 0.9, moveSpeed: 1.6, xp: 1.3, gold: 1.1, minLevel: 1, radius: 0.42, color: '#4a5a3a' },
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
  boss: BossDef;
}

/** The road runs through the biomes in this order, then again one act higher. */
export const ZONES: readonly ZoneDef[] = [
  {
    biome: 'pines',
    pool: [['rat', 3], ['bat', 2], ['skeleton', 1], ['wolf', 2]],
    boss: { name: 'Grimmfang der Rudelvater', shape: 'wolf', life: 11, damage: 1.5, attackSpeed: 1.1, moveSpeed: 3.2, radius: 0.8, skills: ['charge', 'summon'], adds: 'wolf' },
  },
  {
    biome: 'deadwood',
    pool: [['skeleton', 3], ['bat', 2], ['rat', 1], ['ghoul', 1]],
    boss: { name: 'Morgrath der Knochenfürst', shape: 'skeleton', life: 13, damage: 1.6, attackSpeed: 0.8, moveSpeed: 1.8, radius: 0.75, skills: ['summon', 'slam'], adds: 'skeleton' },
  },
  {
    biome: 'ruins',
    pool: [['skeleton', 2], ['ghoul', 2], ['wolf', 1], ['bat', 1]],
    boss: { name: 'Vargul der Grabschänder', shape: 'ghoul', life: 14, damage: 1.8, attackSpeed: 0.65, moveSpeed: 1.6, radius: 0.85, skills: ['slam', 'charge'], adds: 'ghoul' },
  },
  {
    biome: 'swamp',
    pool: [['bog', 3], ['ghoul', 2], ['rat', 1], ['bat', 1]],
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
