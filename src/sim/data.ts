// Game data – tune balance here, not in the simulation code.

export type MonsterShape = 'rat' | 'bat' | 'skeleton' | 'ghoul';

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
  color: string;
}

export const MONSTERS: readonly MonsterType[] = [
  { id: 'rat', name: 'Grubenratte', life: 0.6, damage: 0.6, attackSpeed: 1.6, moveSpeed: 3.2, xp: 0.7, gold: 0.6, minLevel: 1, color: '#8a7a68' },
  { id: 'bat', name: 'Aasflatterer', life: 0.5, damage: 0.75, attackSpeed: 1.9, moveSpeed: 4.0, xp: 0.8, gold: 0.7, minLevel: 2, color: '#5b4a6e' },
  { id: 'skeleton', name: 'Knochenwächter', life: 1.0, damage: 1.0, attackSpeed: 1.0, moveSpeed: 1.6, xp: 1.0, gold: 1.0, minLevel: 1, color: '#d6d0bd' },
  { id: 'ghoul', name: 'Moorghul', life: 1.9, damage: 1.4, attackSpeed: 0.7, moveSpeed: 1.2, xp: 1.7, gold: 1.5, minLevel: 6, color: '#5f7a4e' },
];

export const BALANCE = {
  tick: 0.05, // seconds per simulation step (20 Hz)

  hero: {
    moveSpeed: 2.6,
    range: 1.3,
    baseLife: 80,
    lifePerLevel: 14,
    baseDamage: [3, 6] as const,
    damagePerLevel: [1.6, 2.4] as const,
    attackSpeed: 1.25,
    baseArmour: 3,
    armourPerLevel: 2,
    critChance: 0.05,
    critMulti: 1.75,
    regenCombat: 0.015, // fraction of max life per second
    regenTravel: 0.08,
    respawnTime: 3,
  },

  monster: {
    // Level curves: base * (1 + linear*(l-1)) * growth^(l-1)
    life: { base: 20, linear: 0.3, growth: 1.06 },
    damage: { base: 3.5, linear: 0.24, growth: 1.05 },
    armour: { base: 1, linear: 0.5, growth: 1.0 },
    xp: { base: 5, linear: 0.6, growth: 1.03 },
    gold: { base: 2, linear: 0.5, growth: 1.02 },
    range: 1.4,
    championChance: 0.12,
    championMinDanger: 3,
    champion: { life: 2.6, damage: 1.4, xp: 3, gold: 3 },
  },

  world: {
    spawnAhead: 8, // pack appears this far in front of the hero
    gapMin: 3, // walking distance between packs
    gapMax: 7,
    packMin: 1,
    packMax: 3,
    killsPerDanger: 10, // danger level rises after this many kills
    dangerLossOnDeath: 2,
    goldDropChance: 0.6,
  },

  xpToLevel: (level: number) => Math.round(30 * level * Math.pow(1.17, level - 1)),
};

export function curve(c: { base: number; linear: number; growth: number }, level: number): number {
  return c.base * (1 + c.linear * (level - 1)) * Math.pow(c.growth, level - 1);
}
