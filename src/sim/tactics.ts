// Tactics ("Taktik"): the player doesn't press buttons, he writes rules for the auto-pilot.
// An ordered list "Wenn <Bedingung> → <Aktion>" plus a basic stance. Every tick the rules are read
// top to bottom; per kind of action (skill, movement, target) the first rule that applies wins.
// Rules are plain JSON in the game state and only change through commands.

import { SKILL_IDS, SKILLS, type SkillId } from './skills';

export type Stance = 'hold' | 'push' | 'kite';
export const STANCES: Record<Stance, { name: string; desc: string }> = {
  push: { name: 'Durchbrechen', desc: 'Geht auf die Gegner los und kämpft sich nach vorn durch.' },
  hold: { name: 'Stellung halten', desc: 'Bleibt stehen und lässt die Gegner kommen (Schützen werden verfolgt).' },
  kite: { name: 'Umkreisen', desc: 'Hält Abstand, weicht im Kreis aus, schlägt zu, wenn einer nah ist.' },
};

export type CondId = 'always' | 'crowd' | 'surrounded' | 'life' | 'boss' | 'ranged' | 'danger' | 'swarm';
export const CONDS: Record<CondId, { name: string; label: (n: number) => string; options?: number[]; unit?: string }> = {
  always: { name: 'im Kampf (immer)', label: () => 'Immer im Kampf' },
  danger: { name: 'Geschoss / Bodenangriff droht', label: () => 'Geschoss oder Bodenangriff droht' },
  crowd: { name: 'Gegner in 3 m …', label: (n) => `≥ ${n} Gegner in 3 m`, options: [2, 3, 4, 5, 6, 8, 10], unit: 'Gegner' },
  surrounded: { name: 'umzingelt', label: () => 'Umzingelt' },
  life: { name: 'Leben unter …', label: (n) => `Leben unter ${n} %`, options: [20, 25, 30, 35, 40, 50, 60, 70, 80], unit: '%' },
  boss: { name: 'Boss / Elite in der Nähe', label: () => 'Boss oder Elite in der Nähe' },
  ranged: { name: 'Schützen in der Nähe', label: () => 'Schützen in der Nähe' },
  swarm: { name: 'Schwarm: Gegner insgesamt …', label: (n) => `Schwarm: ≥ ${n} Gegner`, options: [8, 12, 16, 20, 25, 30], unit: 'Gegner' },
};
export const COND_IDS = Object.keys(CONDS) as CondId[];

export type MoveAct = 'dodge' | 'retreat' | 'kite' | 'hold' | 'push';
export type TargetAct = 'focusRanged' | 'focusElite';
export type ActId = SkillId | 'auto' | MoveAct | TargetAct;
export const MOVE_ACTS: Record<MoveAct, string> = {
  dodge: 'Ausweichen (seitwärts)',
  retreat: 'Zurückweichen',
  kite: 'Umkreisen (Abstand)',
  hold: 'Stellung halten',
  push: 'Durchbrechen',
};
export const TARGET_ACTS: Record<TargetAct, string> = { focusRanged: 'Schützen zuerst angreifen', focusElite: 'Elite / Boss zuerst angreifen' };
export const ACT_IDS: readonly ActId[] = ['auto', ...SKILL_IDS, ...(Object.keys(MOVE_ACTS) as MoveAct[]), ...(Object.keys(TARGET_ACTS) as TargetAct[])];

export const actKind = (a: ActId): 'skill' | 'move' | 'target' => (a === 'auto' || a in SKILLS ? 'skill' : a in MOVE_ACTS ? 'move' : 'target');
export function actLabel(a: ActId): string {
  if (a === 'auto') return 'Übrige Fertigkeiten nach Gefühl';
  if (a in SKILLS) return SKILLS[a as SkillId].name;
  if (a in MOVE_ACTS) return MOVE_ACTS[a as MoveAct];
  return TARGET_ACTS[a as TargetAct];
}

export interface Rule {
  on: boolean;
  cond: CondId;
  /** Number of the condition (count, life %), ignored by the others. */
  n: number;
  act: ActId;
}

export interface Tactics {
  stance: Stance;
  rules: Rule[];
}

export const MAX_RULES = 12;

/** Sensible defaults: plays well untouched. */
export function defaultTactics(): Tactics {
  return {
    stance: 'push',
    rules: [
      { on: true, cond: 'danger', n: 0, act: 'dodge' },
      { on: true, cond: 'surrounded', n: 0, act: 'roll' },
      { on: true, cond: 'life', n: 35, act: 'ice' },
      { on: true, cond: 'life', n: 50, act: 'leech' },
      { on: true, cond: 'crowd', n: 4, act: 'whirl' },
      { on: true, cond: 'boss', n: 0, act: 'focusElite' },
      { on: true, cond: 'ranged', n: 0, act: 'focusRanged' },
      { on: true, cond: 'life', n: 25, act: 'retreat' },
      { on: true, cond: 'always', n: 0, act: 'auto' },
    ],
  };
}

/** A rule from untrusted input (menu, old saves), or null. */
export function validRule(r: Partial<Rule> | undefined): Rule | null {
  if (!r || !r.cond || !(r.cond in CONDS) || !r.act || !ACT_IDS.includes(r.act)) return null;
  const opts = CONDS[r.cond].options;
  const n = opts ? (opts.includes(Number(r.n)) ? Number(r.n) : opts[Math.floor(opts.length / 2)]) : 0;
  return { on: r.on !== false, cond: r.cond, n, act: r.act };
}
