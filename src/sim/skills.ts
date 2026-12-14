// Skills come from items ("Gewährt: Wirbelwind"): shields, auras, spell books and some other
// pieces carry one. The hero uses up to four of them (SKILL_SLOTS), the tactics rules decide when.

import type { ItemSlot } from './items';

export type SkillId = 'whirl' | 'meteor' | 'nova' | 'chain' | 'roll' | 'bash' | 'fan' | 'shout' | 'leech' | 'ice';
export const SKILL_IDS: readonly SkillId[] = ['whirl', 'meteor', 'nova', 'chain', 'roll', 'bash', 'fan', 'shout', 'leech', 'ice'];

export interface SkillDef {
  id: SkillId;
  name: string;
  /** Short label for the skill bar. */
  short: string;
  /** One line for item cards and the tactics tab. */
  desc: string;
  cooldown: number;
  /** Fächer: Flächenschaden, Einzelziel, Bewegung, Schutz. */
  kind: 'aoe' | 'single' | 'move' | 'guard';
  /** Scales with spell damage (otherwise with the weapon like a strike). */
  spell: boolean;
  /** Damage multiplier on an average weapon hit (per hit / pulse / dagger). */
  mult: number;
  radius: number;
  color: string;
  /** For the power score (auto-equip): average weapon hits per second it adds, and extra effective life. */
  dps: number;
  ehp: number;
}

export const SKILLS: Record<SkillId, SkillDef> = {
  whirl: { id: 'whirl', name: 'Wirbelwind', short: 'Wirbel', desc: 'Dreht sich 2 s lang mit der Waffe und trifft alles im Umkreis.', cooldown: 9, kind: 'aoe', spell: false, mult: 0.4, radius: 1.9, color: '#d8c8a8', dps: 1.3, ehp: 0 },
  meteor: { id: 'meteor', name: 'Meteor', short: 'Meteor', desc: 'Ein Feuerbrocken schlägt in die dichteste Gruppe ein.', cooldown: 7, kind: 'aoe', spell: true, mult: 1.9, radius: 2.2, color: '#ff7a2a', dps: 1.0, ehp: 0 },
  nova: { id: 'nova', name: 'Frostnova', short: 'Nova', desc: 'Eisring um den Helden: Schaden und 3 s Verlangsamung.', cooldown: 9, kind: 'aoe', spell: true, mult: 0.8, radius: 2.8, color: '#8fd8ff', dps: 0.35, ehp: 0.1 },
  chain: { id: 'chain', name: 'Kettenblitz', short: 'Blitz', desc: 'Blitz springt über bis zu 5 Gegner und schockt sie (mehr kritische Treffer).', cooldown: 4.5, kind: 'single', spell: true, mult: 0.85, radius: 3.5, color: '#b8c8ff', dps: 0.9, ehp: 0 },
  roll: { id: 'roll', name: 'Ausweichrolle', short: 'Rolle', desc: 'Rolle aus der Umzingelung, kurz unverwundbar.', cooldown: 5, kind: 'move', spell: false, mult: 0, radius: 3.2, color: '#c8b890', dps: 0, ehp: 0.12 },
  bash: { id: 'bash', name: 'Schildstoß', short: 'Stoß', desc: 'Stößt alles vor dem Helden weg und betäubt es.', cooldown: 7, kind: 'aoe', spell: false, mult: 1.3, radius: 2.4, color: '#e0d0a0', dps: 0.45, ehp: 0.08 },
  fan: { id: 'fan', name: 'Dolchfächer', short: 'Fächer', desc: 'Wirft 9 Dolche im Fächer, jeder durchbohrt einen Gegner.', cooldown: 6, kind: 'aoe', spell: false, mult: 0.45, radius: 6.5, color: '#c8d0dc', dps: 0.5, ehp: 0 },
  shout: { id: 'shout', name: 'Kriegsschrei', short: 'Schrei', desc: 'Gegner im Umkreis fliehen 2,5 s in Angst.', cooldown: 14, kind: 'guard', spell: false, mult: 0, radius: 4.5, color: '#ff6a4a', dps: 0, ehp: 0.12 },
  leech: { id: 'leech', name: 'Blutsauger', short: 'Blut', desc: '6 s lang heilt jeder Treffer um 30 % des Schadens.', cooldown: 16, kind: 'guard', spell: false, mult: 0, radius: 0, color: '#d8303a', dps: 0, ehp: 0.15 },
  ice: { id: 'ice', name: 'Eisrüstung', short: 'Eis', desc: 'Eisschild schluckt 30 % des Lebens an Schaden, 8 s.', cooldown: 18, kind: 'guard', spell: true, mult: 0, radius: 0, color: '#9fe0ff', dps: 0, ehp: 0.2 },
};

export const SKILL_SLOTS = 4;

/** Skill tuning beyond the table above. */
export const SKILL = {
  whirl: { time: 2.0, pulse: 0.25, move: 0.65 },
  meteor: { delay: 0.7 },
  nova: { chill: 3 },
  chain: { jumps: 5, reach: 7, falloff: 0.85, shock: 3 },
  roll: { time: 0.35, iframe: 0.5 },
  bash: { angle: (110 * Math.PI) / 180, knock: 6, stun: 1.2 },
  fan: { count: 9, spread: (100 * Math.PI) / 180, speed: 11, pierce: 1 },
  shout: { fear: 2.5 },
  leech: { time: 6, rate: 0.3 },
  ice: { time: 8, share: 0.3 },
  /** Element synergy: fire (meteor) on a frozen enemy → steam explosion. */
  steam: { radius: 1.7, mult: 1.0 },
  /** Shocked enemies take more critical hits. */
  shockCrit: 0.25,
  /** Hero is busy (no strikes) for this long after a cast. */
  castTime: 0.4,
};

/** Base types that always grant a skill (auras, shields). */
export const BASE_SKILL: Record<string, SkillId> = { ember: 'meteor', frost: 'nova', shadow: 'leech', holy: 'ice', buckler: 'bash', round: 'bash', tower: 'bash' };
/** Skills that can roll on other items, per slot. */
export const SKILL_SOURCES: Partial<Record<ItemSlot, SkillId[]>> = {
  weapon: ['whirl', 'fan', 'chain', 'meteor'],
  offhand: ['chain', 'meteor', 'nova'], // spell books
  gloves: ['whirl', 'fan', 'leech'],
  head: ['shout', 'nova', 'ice'],
  chest: ['ice', 'shout', 'leech'],
  cloak: ['roll', 'shout'],
  feet: ['roll'],
  neck: ['chain', 'meteor', 'nova', 'leech'],
  ring: ['chain', 'meteor', 'leech'],
  ears: ['chain', 'nova'],
};
/** Chance of a skill on an item without a fixed one, by rarity. */
export const SKILL_CHANCE = [0.1, 0.25, 0.45, 1];
/** Order in which equipped items fill the four skill slots. */
export const SKILL_ORDER = ['weapon', 'offhand', 'aura', 'gloves', 'head', 'chest', 'cloak', 'feet', 'neck', 'ring1', 'ring2', 'ears', 'legs'] as const;
