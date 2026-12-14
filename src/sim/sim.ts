// The simulation: a plain, serialisable state advanced in fixed ticks on a 2D ground plane (x, z).
// No DOM, no rendering – the view only reads the state and the returned events.

import { BALANCE, BOSS, ELITE, ELITE_FX, ENCOUNTERS, MONSTER_BY_ID, ROLES, STAGE, SWARM, ZONES, curve, type BossSkill, type EliteAffix, type EncounterType, type HitShape, type MonsterShape, type Role, type ZoneDef } from './data';
import { comboOf, heroTick } from './hero';
import { SKILL, SKILLS, type SkillId } from './skills';
import { MAX_RULES, defaultTactics, validRule, type Rule, type Stance, type Tactics } from './tactics';
import { BASE_BY_ID, activeSkills, gearStats, isTwoHanded, makeItem, rollRarity, salvageValue, slotsFor, type Equipment, type Item, type Slot } from './items';
import { chance, int, rand, range } from './rng';
import { pathZ, type Biome } from './world';

export interface HeroStats {
  maxLife: number;
  damageMin: number;
  damageMax: number;
  attackSpeed: number;
  armour: number;
  critChance: number;
  critMulti: number;
  /** Flat life per second (gear). */
  regen: number;
  /** Spell damage bonus (fraction). */
  spell: number;
  /** Movement speed (m/s). */
  moveSpeed: number;
  dps: number;
}

export interface Hero {
  level: number;
  xp: number;
  life: number;
  x: number;
  z: number;
  /** Facing angle (atan2(dx, dz)). */
  facing: number;
  /** Id of the current target (0 = none). */
  target: number;
  /** True while the target is in weapon reach (drives the attack animation). */
  engaged: boolean;
  /** Seconds since the last attack (drives attack timing + swing animation). */
  attackTimer: number;
  /** Seconds since the last skill cast, and which skill. */
  castTimer: number;
  castSkill: SkillId | '';
  /** Seconds until a skill is ready again (missing = ready). */
  cd: Partial<Record<SkillId, number>>;
  /** Running effects: whirlwind channel, dodge roll (and its direction), lifesteal, ice shield, retreat. */
  fx: HeroFx;
  /** > 0 while dead: seconds until respawn. */
  respawn: number;
  /** Seconds since last hit taken (for flash / recoil). */
  hurt: number;
  /** Direction of the last hit taken (radians), for the recoil. */
  hurtDir: number;
  equipment: Equipment;
  /** Next strike of the weapon combo, strike that was just made, seconds since the last swing. */
  combo: number;
  swing: number;
  comboIdle: number;
  /** > 0: invulnerable (dodge roll). */
  iframe: number;
  /** What the movement AI is doing (view + tests). */
  mode: HeroMode;
  /** Seconds without an enemy in reach (the "Halten" stance still chases after a while). */
  idle: number;
}

export type HeroMode = 'walk' | 'fight' | 'dodge' | 'kite' | 'retreat' | 'hold' | 'cast' | 'whirl' | 'roll';

export interface HeroFx {
  /** Whirlwind: seconds left, time to the next pulse. */
  whirl: number;
  pulse: number;
  /** Dodge roll: seconds left and direction. */
  roll: number;
  rdx: number;
  rdz: number;
  /** Lifesteal seconds left. */
  leech: number;
  /** Ice shield: life it still absorbs, seconds left. */
  shield: number;
  shieldT: number;
  /** Max life when the buffs were cast (cap for lifesteal). */
  cap: number;
  /** Seconds spent retreating (a budget: after a while the hero turns and fights again). */
  away: number;
}

export interface Enemy {
  id: number;
  type: MonsterShape;
  role: Role;
  level: number;
  champion: boolean;
  /** Champion modifier (Schnell, Gepanzert, Explosiv, Vampirisch). */
  affix?: EliteAffix;
  /** Member of a horde (weaker, counts less for the stage). */
  swarm?: boolean;
  /** Stage progress for killing it. */
  worth: number;
  life: number;
  maxLife: number;
  damage: number;
  attackSpeed: number;
  armour: number;
  moveSpeed: number;
  x: number;
  z: number;
  facing: number;
  attackTimer: number;
  engaged: boolean;
  hurt: number;
  /** Seconds since spawn (emerging from the ground first). */
  age: number;
  /** > 0 while slowed by frost. */
  chill: number;
  /** > 0: stunned (no moving, no attacking). */
  stun: number;
  /** > 0: running away in fear. */
  fear: number;
  /** > 0: shocked (lightning) – takes more critical hits. */
  shock: number;
  /** Knockback velocity (m/s), decays quickly. */
  kx: number;
  kz: number;
  /** Swarm: angle of its place on the ring around the hero (they flank and surround). */
  slot: number;
  /** Role special: '' | 'aim' (archer / caster wind-up) | 'wind' (charger crouch) | 'leap'. */
  act: '' | 'aim' | 'wind' | 'leap';
  actT: number;
  /** Leap direction (unit vector), cooldown of the special. */
  dx: number;
  dz: number;
  cd: number;
  /** > 0 once dead: seconds since death (corpse shatters, then removed). */
  dead: number;
  /** Boss of the zone (special attacks), see `BossState`. */
  boss?: BossState;
  /** Summoned by a boss: no stage progress, no loot; vanishes with the boss. */
  add?: boolean;
}

export interface BossState {
  /** Index into ZONES (which boss). */
  zone: number;
  radius: number;
  /** Seconds until the next special attack. */
  skillT: number;
  skillIdx: number;
  /** Running special attack ('' = none) and its timer. */
  act: '' | BossSkill;
  actT: number;
  /** Charge direction (unit vector). */
  dx: number;
  dz: number;
  /** Charge already hit. */
  hit: boolean;
}

/** A projectile: enemy arrows (dodgeable) or the hero's bolts / daggers (pierce). */
export interface Shot {
  id: number;
  hero: boolean;
  kind: 'arrow' | 'bolt' | 'dagger';
  x: number;
  z: number;
  /** Unit direction, speed (m/s), seconds left, age. */
  dx: number;
  dz: number;
  speed: number;
  t: number;
  age: number;
  damage: number;
  /** Hit radius (m). */
  r: number;
  /** Enemies it may still pass through (hero shots). */
  pierce: number;
  /** Ids already hit (hero shots). */
  hit: number[];
  crit: boolean;
  from: number;
  knock: number;
}

/** A telegraphed ground attack: a ring grows for `delay` seconds, then it goes off. */
export interface Hazard {
  id: number;
  kind: 'fire' | 'blast';
  x: number;
  z: number;
  r: number;
  t: number;
  delay: number;
  damage: number;
  from: number;
}

export interface PendingSpell {
  spell: SkillId;
  x: number;
  z: number;
  t: number;
  damage: number;
}

/** What happened to a drop: into the bag, worn (auto-equip), or salvaged (bag full / auto-equip). */
export type LootAction = 'bag' | 'equipped' | 'salvaged';

export interface LootEntry {
  item: Item;
  action: LootAction;
  /** Item that was salvaged to make room (bag full), if not the drop itself. */
  scrapped?: Item;
  gold: number;
  shards: number;
  time: number;
}

export const BAG_SIZE = 36;

/** Player commands (equipment menu). Applied between ticks; deterministic, no rng. */
export type Command =
  | { kind: 'equip'; id: number; slot?: Slot }
  | { kind: 'unequip'; slot: Slot }
  | { kind: 'salvage'; id: number }
  | { kind: 'salvageWorse' }
  | { kind: 'seen' }
  | { kind: 'autoBoss'; on: boolean }
  | { kind: 'tactic'; index: number; rule: Rule }
  | { kind: 'tacticAdd' }
  | { kind: 'tacticDel'; index: number }
  | { kind: 'tacticMove'; index: number; dir: -1 | 1 }
  | { kind: 'tacticReset' }
  | { kind: 'stance'; stance: Stance };

export interface GameState {
  version: 5;
  rng: number;
  time: number;
  hero: Hero;
  enemies: Enemy[];
  pending: PendingSpell[];
  shots: Shot[];
  hazards: Hazard[];
  /** Current fight (what the road threw at the hero). */
  encounter: EncounterType;
  nextId: number;
  /** Danger level = monster level of the current stage (the boss: one more). */
  danger: number;
  /** Zone index along the road (biome = ZONES[zone % 4], act = zone / 4). */
  zone: number;
  /** Stage in the zone: 1..STAGE.perZone; perZone + 1 = boss fight. */
  stage: number;
  stageKills: number;
  /** Id of the living boss (0 = none). */
  bossId: number;
  /** true: fight the boss after the last stage; false: keep farming the last stage. */
  autoBoss: boolean;
  bossesKilled: number;
  /** X on the road where each zone begins (index = zone); the renderer turns it into biomes. */
  zoneX: number[];
  /** Distance walked since the last pack was cleared, and the distance to walk. */
  travel: number;
  nextGap: number;
  kills: number;
  gold: number;
  shards: number;
  deaths: number;
  /** Highest danger reached. */
  bestDanger: number;
  /** false: no item drops (balance baseline). */
  loot: boolean;
  /** true: drops are equipped automatically by power score (tests, balance, offline). */
  autoEquip: boolean;
  /** Unequipped items (manual play). */
  bag: Item[];
  /** Highest item id the player has looked at in the menu (for the "new upgrades" badge). */
  seenId: number;
  /** Last items found (newest first). */
  log: LootEntry[];
  /** The player's rules for the auto-pilot. */
  tactics: Tactics;
}

export type GameEvent =
  | { kind: 'hit'; target: 'hero' | number; amount: number; crit: boolean; spell?: SkillId | 'steam'; from?: number; x?: number; z?: number }
  | { kind: 'skill'; id: SkillId; x: number; z: number; tx: number; tz: number; facing: number }
  | { kind: 'chain'; points: [number, number][] }
  | { kind: 'steam'; x: number; z: number; radius: number }
  | { kind: 'pulse'; x: number; z: number; radius: number; n: number }
  | { kind: 'heal'; amount: number }
  | { kind: 'absorb'; amount: number }
  | { kind: 'attack'; weapon: string; hit: number; last: boolean; shape: HitShape; x: number; z: number; facing: number; range: number; width: number; n: number; ahead?: number; dash?: number }
  | { kind: 'dodged'; x: number; z: number }
  | { kind: 'encounter'; type: EncounterType; title: string; count: number; dirs: number[] }
  | { kind: 'shoot'; id: number; from: number; hero: boolean; shotKind: Shot['kind']; x: number; z: number }
  | { kind: 'aim'; id: number; role: Role }
  | { kind: 'hazard'; id: number; hazard: Hazard['kind']; x: number; z: number; radius: number; delay: number }
  | { kind: 'blast'; hazard: Hazard['kind']; x: number; z: number; radius: number }
  | { kind: 'leap'; id: number; x: number; z: number; dx: number; dz: number }
  | { kind: 'kill'; id: number; xp: number; gold: number; x: number; z: number }
  | { kind: 'levelup'; level: number }
  | { kind: 'death' }
  | { kind: 'respawn'; danger: number }
  | { kind: 'spawn'; count: number; champion: boolean }
  | { kind: 'danger'; level: number }
  | { kind: 'stage'; zone: number; stage: number }
  | { kind: 'boss'; id: number; name: string; zone: number }
  | { kind: 'bossSkill'; id: number; skill: BossSkill; x: number; z: number; radius: number; delay: number }
  | { kind: 'slam'; id: number; x: number; z: number; radius: number }
  | { kind: 'bossDown'; id: number; name: string; zone: number }
  | { kind: 'zone'; zone: number; biome: Biome }
  | { kind: 'cast'; spell: SkillId; x: number; z: number }
  | { kind: 'impact'; spell: SkillId; x: number; z: number; radius: number }
  | { kind: 'loot'; item: Item; action: LootAction; scrapped?: Item; gold: number; shards: number; x: number; z: number }
  | { kind: 'equip'; slot: Slot; item?: Item }
  | { kind: 'salvage'; items: Item[]; gold: number; shards: number }
  | { kind: 'refused'; reason: string };

const H = BALANCE.hero;
const M = BALANCE.monster;
const W = BALANCE.world;
const CORPSE_TIME = 0.6;
const LOG_SIZE = 12;

export function heroStats(level: number, eq: Equipment = {}): HeroStats {
  const l = level - 1;
  const g = gearStats(eq);
  const w = g.weapon;
  const wb = w ? BASE_BY_ID[w.base] : undefined;
  const baseMin = w?.dmg ? w.dmg[0] : H.fists[0];
  const baseMax = w?.dmg ? w.dmg[1] : H.fists[1];
  const k = 1 + g.dmgPct;
  const damageMin = (baseMin + H.damagePerLevel[0] * l + g.dmg) * k;
  const damageMax = (baseMax + H.damagePerLevel[1] * l + g.dmg) * k;
  const s: HeroStats = {
    maxLife: Math.round(H.baseLife + H.lifePerLevel * l + g.life),
    damageMin,
    damageMax,
    attackSpeed: H.attackSpeed * (wb?.aspd ?? 1) * (1 + g.aspd),
    armour: H.baseArmour + H.armourPerLevel * l + g.armourImplicit + g.armour,
    critChance: Math.min(0.75, H.critChance + (wb?.crit ?? 0) + g.crit),
    critMulti: H.critMulti + g.critDmg,
    regen: g.regen,
    spell: g.spell,
    moveSpeed: H.moveSpeed * (1 + Math.min(0.5, g.move)),
    dps: 0,
  };
  s.dps = ((damageMin + damageMax) / 2) * s.attackSpeed * (1 + s.critChance * (s.critMulti - 1));
  return s;
}

/** How many enemies a weapon's combo hits on average (cleaves, spins, piercing bolts). */
const COMBO_AOE: Record<string, number> = { fists: 1, sword: 1.35, axe: 1.45, mace: 1.4, dagger: 1.15, staff: 1.4 };

/** Single number to compare loadouts: offence × effective life against the current danger. */
export function power(level: number, eq: Equipment, danger: number): number {
  const s = heroStats(level, eq);
  const hit = curve(M.damage, danger);
  const ehp = (s.maxLife + s.regen * 8) / (1 - s.armour / (s.armour + 5 * hit));
  const avg = (s.damageMin + s.damageMax) / 2;
  let skillDps = 0;
  let guard = 1;
  for (const id of activeSkills(eq)) {
    const k = SKILLS[id];
    skillDps += avg * k.dps * (k.spell ? 1 + s.spell : 1 + s.critChance * (s.critMulti - 1));
    guard += k.ehp;
  }
  return (s.dps * (COMBO_AOE[eq.weapon?.base ?? 'fists'] ?? 1) + skillDps) * ehp * guard;
}

export function createGame(seed: number, opts: { loot?: boolean; autoEquip?: boolean } = {}): GameState {
  const hero: Hero = {
    level: 1,
    xp: 0,
    life: 0,
    x: 0,
    z: pathZ(0),
    facing: Math.PI / 2,
    target: 0,
    engaged: false,
    attackTimer: 0,
    castTimer: 9,
    castSkill: '',
    cd: {},
    fx: { whirl: 0, pulse: 0, roll: 0, rdx: 0, rdz: 0, leech: 0, shield: 0, shieldT: 0, cap: 0, away: 0 },
    respawn: 0,
    hurt: 9,
    hurtDir: 0,
    equipment: {},
    combo: 0,
    swing: 0,
    comboIdle: 9,
    iframe: 0,
    mode: 'walk',
    idle: 0,
  };
  const s: GameState = {
    version: 5,
    rng: seed | 0,
    time: 0,
    hero,
    enemies: [],
    pending: [],
    shots: [],
    hazards: [],
    encounter: 'pack',
    nextId: 1,
    danger: 1,
    zone: 0,
    stage: 1,
    stageKills: 0,
    bossId: 0,
    autoBoss: true,
    bossesKilled: 0,
    zoneX: [-1e9],
    travel: 0,
    nextGap: 4,
    kills: 0,
    gold: 0,
    shards: 0,
    deaths: 0,
    bestDanger: 1,
    loot: opts.loot ?? true,
    autoEquip: opts.autoEquip ?? false,
    bag: [],
    seenId: 0,
    log: [],
    tactics: defaultTactics(),
  };
  hero.equipment.weapon = makeItem(s, 1, { base: 'sword', rarity: 0, tier: 0 });
  // Starter cloak from its own rng so the main sequence stays as before
  const kit = { rng: seed ^ 0x5eed, nextId: s.nextId };
  hero.equipment.cloak = makeItem(kit, 1, { base: 'travel', rarity: 0, tier: 0 });
  // The starter cloak teaches the dodge roll
  hero.equipment.cloak.skill = 'roll';
  s.nextId = kit.nextId;
  hero.life = heroStats(1, hero.equipment).maxLife;
  return s;
}

/** Armour reduces a hit by armour / (armour + 5 * hit). */
export function mitigate(hit: number, armour: number): number {
  return hit * (1 - armour / (armour + 5 * hit));
}

// ------------------------------------------------------------------ zones, stages, bosses

export const zoneDef = (zone: number): ZoneDef => ZONES[zone % ZONES.length];
/** 0-based act: every pass through all biomes is one act. */
export const actOf = (zone: number): number => Math.floor(zone / ZONES.length);
export const inBossFight = (s: GameState): boolean => s.stage > STAGE.perZone;
/** Monster level of a stage (stage perZone + 1 = the boss). */
export function stageLevel(zone: number, stage: number): number {
  return 1 + zone * STAGE.levelPerZone + Math.min(stage, STAGE.perZone) - 1 + (stage > STAGE.perZone ? 1 : 0);
}
export const radiusOf = (e: Enemy): number => e.boss?.radius ?? MONSTER_BY_ID[e.type].radius;

function setStage(s: GameState, zone: number, stage: number, events: GameEvent[]): void {
  s.zone = zone;
  s.stage = stage;
  s.stageKills = 0;
  const level = stageLevel(zone, stage);
  if (level !== s.danger) {
    s.danger = level;
    events.push({ kind: 'danger', level });
  }
  s.bestDanger = Math.max(s.bestDanger, s.danger);
  events.push({ kind: 'stage', zone, stage });
}

interface SpawnOpts {
  champion?: boolean;
  affix?: EliteAffix;
  add?: boolean;
  swarm?: boolean;
  age?: number;
  slot?: number;
}

export function makeEnemy(s: GameState, type: MonsterShape, level: number, x: number, z: number, o: SpawnOpts = {}): Enemy {
  const t = MONSTER_BY_ID[type];
  const champion = o.champion ?? false;
  const sw = o.swarm ?? false;
  let life = curve(M.life, level) * t.life * (champion ? M.champion.life : 1) * (sw ? SWARM.life : 1);
  let armour = curve(M.armour, level);
  let moveSpeed = t.moveSpeed;
  let attackSpeed = t.attackSpeed;
  if (o.affix === 'armored') {
    life *= ELITE_FX.armored.life;
    armour *= ELITE_FX.armored.armour;
  }
  if (o.affix === 'fast') {
    moveSpeed *= ELITE_FX.fast.move;
    attackSpeed *= ELITE_FX.fast.aspd;
  }
  return {
    id: s.nextId++,
    type,
    role: t.role,
    level,
    champion,
    ...(o.affix ? { affix: o.affix } : {}),
    ...(sw ? { swarm: true } : {}),
    worth: sw ? SWARM.worth : 1,
    life,
    maxLife: life,
    damage: curve(M.damage, level) * t.damage * (champion ? M.champion.damage : 1) * (sw ? SWARM.damage : 1),
    attackSpeed,
    armour,
    moveSpeed,
    x,
    z,
    facing: Math.atan2(s.hero.x - x, s.hero.z - z),
    attackTimer: rand(s) / attackSpeed,
    engaged: false,
    hurt: 9,
    age: o.age ?? 0,
    chill: 0,
    dead: 0,
    stun: 0,
    fear: 0,
    shock: 0,
    kx: 0,
    kz: 0,
    slot: o.slot ?? Math.atan2(x - s.hero.x, z - s.hero.z),
    act: '',
    actT: 0,
    dx: 0,
    dz: 0,
    cd: range(s, 0.5, 2),
    ...(o.add ? { add: true } : {}),
  };
}

/** Weighted pick from the zone's pool (monsters above the level are left out). */
function pickMonster(s: GameState, pool: [MonsterShape, number][]): MonsterShape {
  let ok = pool.filter(([id]) => MONSTER_BY_ID[id].minLevel <= s.danger);
  if (!ok.length) ok = pool;
  const sum = ok.reduce((a, [, w]) => a + w, 0);
  let r = rand(s) * sum;
  for (const [id, w] of ok) if ((r -= w) <= 0) return id;
  return ok[ok.length - 1][0];
}
const pickOf = (s: GameState, list: MonsterShape[]): MonsterShape => pickMonster(s, list.map((id) => [id, 1]));

const AFFIXES: EliteAffix[] = ['fast', 'armored', 'explosive', 'vampiric'];

/** Which fight comes next: weighted by the stage's danger (the first stage of the road: packs only). */
function pickEncounter(s: GameState): EncounterType {
  const ok = ENCOUNTERS.filter((e) => e.minDanger <= s.danger);
  let r = rand(s) * ok.reduce((a, e) => a + e.weight, 0);
  for (const e of ok) if ((r -= e.weight) <= 0) return e.type;
  return 'pack';
}

/** Point at distance r from the hero in direction a. */
const around = (s: GameState, a: number, r: number): [number, number] => [s.hero.x + Math.sin(a) * r, s.hero.z + Math.cos(a) * r];

function spawnPack(s: GameState, count: number, a0: number, spread: number, champIndex: number): void {
  const pool = zoneDef(s.zone).pool;
  const main = pickMonster(s, pool);
  for (let i = 0; i < count; i++) {
    const t = chance(s, 0.65) ? main : pickMonster(s, pool);
    const a = a0 + (i / count) * spread + range(s, -0.4, 0.4);
    const [x, z] = around(s, a, range(s, W.spawnRadius[0], W.spawnRadius[1]));
    const champ = i === champIndex;
    s.enemies.push(makeEnemy(s, t, s.danger, x, z, { champion: champ, affix: champ ? AFFIXES[int(s, 0, 3)] : undefined, age: -i * 0.15 }));
  }
}

/** A horde: weak, fast creatures run in from 1–3 sides in visible columns and spread around the hero. */
function spawnSwarm(s: GameState, count: number): number[] {
  const z = zoneDef(s.zone);
  const type = pickOf(s, z.swarm);
  const streams = int(s, 1, 3);
  const a0 = rand(s) * Math.PI * 2;
  const dirs = Array.from({ length: streams }, (_, k) => a0 + (k / streams) * Math.PI * 2 + range(s, -0.5, 0.5));
  const slot0 = rand(s) * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const k = i % streams;
    const row = Math.floor(i / streams);
    const a = dirs[k] + range(s, -0.22, 0.22);
    const [x, zz] = around(s, a, range(s, SWARM.spawn[0], SWARM.spawn[1]) + row * 0.45);
    const slot = slot0 + (i / count) * Math.PI * 2;
    s.enemies.push(makeEnemy(s, chance(s, 0.85) ? type : pickOf(s, z.swarm), s.danger, x, zz, { swarm: true, age: M.emerge, slot }));
  }
  return dirs;
}

function spawnRanged(s: GameState, count: number, a0: number): void {
  const z = zoneDef(s.zone);
  const list = z.ranged.filter((id) => MONSTER_BY_ID[id].minLevel <= s.danger);
  const pool = list.length ? list : (['archer'] as MonsterShape[]);
  for (let i = 0; i < count; i++) {
    const a = a0 + (i - (count - 1) / 2) * 0.45 + range(s, -0.1, 0.1);
    const [x, zz] = around(s, a, range(s, 8.5, 10));
    s.enemies.push(makeEnemy(s, pickOf(s, pool), s.danger, x, zz, { age: -i * 0.2 }));
  }
}

/** Next fight: a pack, a horde, an elite with escort, shooters, chargers or a mixed wave. */
export function spawnEncounter(s: GameState, events: GameEvent[], forced?: EncounterType): void {
  const type = forced ?? pickEncounter(s);
  const before = s.enemies.length;
  const extra = Math.floor((s.danger - 1) / W.packGrowth);
  const a0 = rand(s) * Math.PI * 2;
  let dirs = [a0];
  let title = ENCOUNTERS.find((e) => e.type === type)!.title;
  switch (type) {
    case 'pack': {
      const count = int(s, W.packMin, W.packMax) + extra;
      const champIndex = s.danger >= M.championMinDanger && chance(s, M.championChance) ? int(s, 0, count - 1) : -1;
      spawnPack(s, count, a0, Math.PI * 2, champIndex);
      break;
    }
    case 'swarm':
      dirs = spawnSwarm(s, Math.min(SWARM.max, Math.round(SWARM.base + SWARM.perLevel * s.danger)));
      break;
    case 'elite': {
      const count = int(s, 2, 3) + extra;
      spawnPack(s, count + 1, a0, Math.PI * 0.8, 0);
      const champ = s.enemies[before];
      title = `Elite: ${ELITE[champ.affix!].name}`;
      break;
    }
    case 'ranged':
      spawnRanged(s, int(s, 3, 4) + extra, a0);
      spawnPack(s, int(s, 1, 2), a0 + Math.PI, Math.PI * 0.6, -1);
      break;
    case 'chargers': {
      const n = int(s, 3, 4) + extra;
      for (let i = 0; i < n; i++) {
        const [x, z] = around(s, a0 + (i / n) * Math.PI * 1.2, range(s, 8, 9.5));
        s.enemies.push(makeEnemy(s, 'wolf', s.danger, x, z, { age: -i * 0.15 }));
      }
      break;
    }
    case 'mixed':
      spawnPack(s, 2 + extra, a0, Math.PI, -1);
      spawnRanged(s, 2, a0 + Math.PI);
      dirs = [a0, ...spawnSwarm(s, Math.min(SWARM.max, Math.round((SWARM.base + SWARM.perLevel * s.danger) * 0.6)))];
      break;
  }
  s.encounter = type;
  const count = s.enemies.length - before;
  events.push({ kind: 'spawn', count, champion: s.enemies.slice(before).some((e) => e.champion) });
  events.push({ kind: 'encounter', type, title, count, dirs });
}

/** The zone's boss waits ahead on the road. */
function spawnBoss(s: GameState, events: GameEvent[]): void {
  const def = zoneDef(s.zone).boss;
  const level = s.danger;
  const x = s.hero.x + BOSS.ahead;
  const e = makeEnemy(s, def.shape, level, x, pathZ(x));
  e.role = 'melee';
  e.life = e.maxLife = curve(M.life, level) * def.life;
  e.damage = curve(M.damage, level) * def.damage;
  e.attackSpeed = def.attackSpeed;
  e.moveSpeed = def.moveSpeed;
  e.armour = curve(M.armour, level) * 1.5;
  e.attackTimer = 0;
  e.boss = { zone: s.zone, radius: def.radius, skillT: BOSS.skillEvery * 0.6, skillIdx: 0, act: '', actT: 0, dx: 0, dz: 0, hit: false };
  s.enemies.push(e);
  s.bossId = e.id;
  s.encounter = 'pack';
  events.push({ kind: 'boss', id: e.id, name: def.name, zone: s.zone });
}

function summonAdds(s: GameState, boss: Enemy, events: GameEvent[]): void {
  const def = zoneDef(boss.boss!.zone).boss;
  const n = int(s, BOSS.summon.min, BOSS.summon.max);
  const a0 = rand(s) * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2;
    s.enemies.push(makeEnemy(s, def.adds, Math.max(1, boss.level - 1), boss.x + Math.sin(a) * 1.8, boss.z + Math.cos(a) * 1.8, { add: true, age: -i * 0.2 }));
  }
  events.push({ kind: 'spawn', count: n, champion: false });
}

/** Where a hit came from (an enemy, a projectile or a ground blast). */
type Source = { id: number; x: number; z: number };

/** Damage the hero; returns true if he died. Dodge rolls (i-frames) avoid it. */
export function hurtHero(s: GameState, raw: number, from: Source, armour: number, events: GameEvent[]): boolean {
  const h = s.hero;
  if (h.respawn > 0) return false;
  if (h.iframe > 0) {
    events.push({ kind: 'dodged', x: h.x, z: h.z });
    return false;
  }
  let amount = Math.max(1, Math.round(mitigate(raw, armour)));
  h.hurtDir = Math.atan2(h.x - from.x, h.z - from.z);
  // Ice shield swallows damage first
  if (h.fx.shield > 0) {
    const a = Math.min(h.fx.shield, amount);
    h.fx.shield -= a;
    amount -= a;
    events.push({ kind: 'absorb', amount: a });
    if (amount <= 0) return false;
  }
  h.life -= amount;
  h.hurt = 0;
  events.push({ kind: 'hit', target: 'hero', amount, crit: false, from: from.id });
  const e = from as Partial<Enemy>;
  if (e.affix === 'vampiric' && e.dead === 0 && e.life !== undefined) {
    const self = e as Enemy;
    self.life = Math.min(self.maxLife, self.life + amount * ELITE_FX.vampiric.leech * 3);
  }
  if (h.life > 0) return false;
  h.life = 0;
  h.respawn = H.respawnTime;
  h.target = 0;
  s.deaths++;
  events.push({ kind: 'death' });
  return true;
}

function bossTick(s: GameState, e: Enemy, slow: number, armour: number, events: GameEvent[]): boolean {
  const b = e.boss!;
  const h = s.hero;
  const dt = BALANCE.tick;
  const def = zoneDef(b.zone).boss;
  const d = dist(e.x, e.z, h.x, h.z);
  if (b.act === '') {
    b.skillT -= dt * slow;
    if (b.skillT > 0) return false;
    const skill = def.skills[b.skillIdx % def.skills.length];
    b.skillIdx++;
    b.skillT = BOSS.skillEvery;
    if (skill === 'summon') {
      events.push({ kind: 'bossSkill', id: e.id, skill, x: e.x, z: e.z, radius: 1.8, delay: 0 });
      summonAdds(s, e, events);
      return false;
    }
    b.act = skill;
    b.actT = skill === 'slam' ? BOSS.slam.delay : BOSS.charge.wind;
    b.hit = false;
    events.push({ kind: 'bossSkill', id: e.id, skill, x: e.x, z: e.z, radius: skill === 'slam' ? BOSS.slam.radius : d, delay: b.actT });
    e.engaged = false;
    return true;
  }
  e.engaged = false;
  b.actT -= dt * slow;
  if (b.act === 'slam') {
    if (b.actT > 0) return true;
    b.act = '';
    events.push({ kind: 'slam', id: e.id, x: e.x, z: e.z, radius: BOSS.slam.radius });
    if (d <= BOSS.slam.radius + H.radius * 0.5) hurtHero(s, e.damage * BOSS.slam.mult * range(s, 0.9, 1.1), e, armour, events);
    return true;
  }
  // Charge: aim during the wind-up, then dash in a straight line
  if (b.actT > 0) {
    e.facing = Math.atan2(h.x - e.x, h.z - e.z);
    b.dx = Math.sin(e.facing);
    b.dz = Math.cos(e.facing);
    return true;
  }
  const step_ = BOSS.charge.speed * dt * slow;
  e.x += b.dx * step_;
  e.z += b.dz * step_;
  if (!b.hit && dist(e.x, e.z, h.x, h.z) <= H.radius + b.radius + 0.3) {
    b.hit = true;
    b.act = '';
    hurtHero(s, e.damage * BOSS.charge.mult * range(s, 0.9, 1.1), e, armour, events);
  } else if (b.actT < -BOSS.charge.time) b.act = '';
  return true;
}
function wear(s: GameState, next: Equipment): void {
  const h = s.hero;
  const before = heroStats(h.level, h.equipment).maxLife;
  h.equipment = next;
  const after = heroStats(h.level, h.equipment).maxLife;
  h.life = Math.min(after, h.life + Math.max(0, after - before));
}
export function withItem(eq: Equipment, slot: Slot, item: Item): Equipment {
  const out: Equipment = { ...eq, [slot]: item };
  if (slot === 'weapon' && isTwoHanded(item)) delete out.offhand;
  if (slot === 'offhand' && isTwoHanded(eq.weapon)) delete out.weapon;
  return out;
}
export function upgrade(s: GameState, item: Item): { slot: Slot; ratio: number } {
  const h = s.hero;
  const base = power(h.level, h.equipment, s.danger);
  let best = { slot: slotsFor(item.slot)[0], ratio: -1 };
  for (const slot of slotsFor(item.slot)) {
    const ratio = power(h.level, withItem(h.equipment, slot, item), s.danger) / base;
    // Prefer an empty ring slot on ties
    if (ratio > best.ratio + 1e-9) best = { slot, ratio };
  }
  return best;
}
function scrap(s: GameState, items: Item[]): { gold: number; shards: number } {
  let gold = 0;
  let shards = 0;
  for (const it of items) {
    const v = salvageValue(it);
    gold += v.gold;
    shards += v.shards;
  }
  s.gold += gold;
  s.shards += shards;
  return { gold, shards };
}
function dropLoot(s: GameState, e: Enemy, events: GameEvent[]): void {
  if (e.add) return;
  const n = e.boss ? BOSS.drops : e.champion ? BALANCE.loot.championDrops : chance(s, BALANCE.loot.dropChance * (e.swarm ? SWARM.lootChance : 1)) ? 1 : 0;
  for (let i = 0; i < n; i++) {
    // Bosses: guaranteed rare or better, a fair chance for a unique
    const rarity = e.boss ? (chance(s, BOSS.uniqueChance) ? 3 : (Math.max(2, rollRarity(s, e.level, true)) as 2 | 3)) : rollRarity(s, e.level, e.champion);
    const item = makeItem(s, e.level, { rarity });
    const h = s.hero;
    let action: LootAction = 'bag';
    let scrapped: Item | undefined;
    let value = { gold: 0, shards: 0 };
    if (s.autoEquip) {
      const up = upgrade(s, item);
      if (up.ratio > 1.0001) {
        action = 'equipped';
        const next = withItem(h.equipment, up.slot, item);
        const out = Object.values(h.equipment).filter((it) => !Object.values(next).includes(it));
        wear(s, next);
        value = scrap(s, out);
      } else {
        action = 'salvaged';
        value = scrap(s, [item]);
      }
    } else if (s.bag.length < BAG_SIZE) {
      s.bag.push(item);
    } else {
      // Bag full: salvage the weakest of the bag and the new drop (uniques are kept if possible).
      const score = (it: Item) => upgrade(s, it).ratio + (it.rarity === 3 ? 10 : 0);
      let worst = item;
      let worstScore = score(item);
      for (const it of s.bag) {
        const sc = score(it);
        if (sc < worstScore) {
          worst = it;
          worstScore = sc;
        }
      }
      if (worst === item) action = 'salvaged';
      else {
        s.bag.splice(s.bag.indexOf(worst), 1);
        s.bag.push(item);
        scrapped = worst;
      }
      value = scrap(s, [worst]);
    }
    s.log.unshift({ item, action, scrapped, gold: value.gold, shards: value.shards, time: s.time });
    if (s.log.length > LOG_SIZE) s.log.length = LOG_SIZE;
    events.push({ kind: 'loot', item, action, scrapped, gold: value.gold, shards: value.shards, x: e.x, z: e.z });
  }
}

export function command(s: GameState, c: Command): GameEvent[] {
  const h = s.hero;
  const events: GameEvent[] = [];
  const refuse = (reason: string) => (events.push({ kind: 'refused', reason }), events);
  switch (c.kind) {
    case 'equip': {
      const idx = s.bag.findIndex((it) => it.id === c.id);
      if (idx < 0) return refuse('Gegenstand nicht in der Tasche.');
      const item = s.bag[idx];
      const slots = slotsFor(item.slot);
      const slot = c.slot && slots.includes(c.slot) ? c.slot : slots.find((x) => !h.equipment[x]) ?? upgrade(s, item).slot;
      const next = withItem(h.equipment, slot, item);
      const out = Object.values(h.equipment).filter((it) => !Object.values(next).includes(it)) as Item[];
      if (s.bag.length - 1 + out.length > BAG_SIZE) return refuse('Die Tasche ist voll.');
      s.bag.splice(idx, 1);
      const changed = (Object.keys({ ...h.equipment, ...next }) as Slot[]).filter((k) => h.equipment[k] !== next[k]);
      wear(s, next);
      s.bag.push(...out);
      for (const k of changed) events.push({ kind: 'equip', slot: k, item: next[k] });
      return events;
    }
    case 'unequip': {
      const it = h.equipment[c.slot];
      if (!it) return events;
      if (s.bag.length >= BAG_SIZE) return refuse('Die Tasche ist voll.');
      const next = { ...h.equipment };
      delete next[c.slot];
      wear(s, next);
      s.bag.push(it);
      events.push({ kind: 'equip', slot: c.slot });
      return events;
    }
    case 'salvage': {
      const idx = s.bag.findIndex((it) => it.id === c.id);
      if (idx < 0) return refuse('Gegenstand nicht in der Tasche.');
      const [it] = s.bag.splice(idx, 1);
      events.push({ kind: 'salvage', items: [it], ...scrap(s, [it]) });
      return events;
    }
    case 'salvageWorse': {
      const worse = s.bag.filter((it) => it.rarity < 3 && upgrade(s, it).ratio <= 1.0001);
      if (!worse.length) return events;
      s.bag = s.bag.filter((it) => !worse.includes(it));
      events.push({ kind: 'salvage', items: worse, ...scrap(s, worse) });
      return events;
    }
    case 'seen':
      s.seenId = Math.max(s.seenId, ...s.bag.map((it) => it.id), 0);
      return events;
    case 'autoBoss':
      s.autoBoss = c.on;
      // Waiting for the boss but no longer wanted: back to farming the last stage
      if (!c.on && inBossFight(s) && !s.bossId) setStage(s, s.zone, STAGE.perZone, events);
      return events;
    case 'tactic': {
      const r = validRule(c.rule);
      if (!r || !s.tactics.rules[c.index]) return refuse('Ungültige Regel.');
      s.tactics.rules[c.index] = r;
      return events;
    }
    case 'tacticAdd':
      if (s.tactics.rules.length >= MAX_RULES) return refuse(`Höchstens ${MAX_RULES} Regeln.`);
      s.tactics.rules.push({ on: true, cond: 'always', n: 0, act: 'auto' });
      return events;
    case 'tacticDel':
      if (s.tactics.rules[c.index]) s.tactics.rules.splice(c.index, 1);
      return events;
    case 'tacticMove': {
      const j = c.index + c.dir;
      const r = s.tactics.rules;
      if (!r[c.index] || !r[j]) return events;
      [r[c.index], r[j]] = [r[j], r[c.index]];
      return events;
    }
    case 'tacticReset':
      s.tactics = defaultTactics();
      return events;
    case 'stance':
      if (c.stance === 'hold' || c.stance === 'push' || c.stance === 'kite') s.tactics.stance = c.stance;
      return events;
  }
}

export function killEnemy(s: GameState, e: Enemy, events: GameEvent[]): void {
  const t = MONSTER_BY_ID[e.type];
  e.dead = 1e-6;
  e.life = 0;
  const xp = Math.round(curve(M.xp, e.level) * t.xp * (e.boss ? BOSS.xp : e.champion ? M.champion.xp : 1) * (e.swarm ? SWARM.xp : 1));
  const gold = chance(s, e.champion || e.boss ? 1 : W.goldDropChance * (e.swarm ? 0.4 : 1))
    ? Math.max(1, Math.round(curve(M.gold, e.level) * t.gold * range(s, 0.6, 1.4) * (e.boss ? BOSS.gold : e.champion ? M.champion.gold : 1)))
    : 0;
  s.kills++;
  s.gold += gold;
  events.push({ kind: 'kill', id: e.id, xp, gold, x: e.x, z: e.z });
  if (s.loot) dropLoot(s, e, events);
  // Explosive champions go off a moment after death
  if (e.affix === 'explosive') addHazard(s, 'blast', e.x, e.z, ELITE_FX.explosive.radius, ELITE_FX.explosive.delay, e.damage * ELITE_FX.explosive.mult, e.id, events);

  const h = s.hero;
  h.xp += xp;
  while (h.xp >= BALANCE.xpToLevel(h.level)) {
    h.xp -= BALANCE.xpToLevel(h.level);
    h.level++;
    h.life = heroStats(h.level, h.equipment).maxLife; // level-up heals fully
    events.push({ kind: 'levelup', level: h.level });
  }

  if (e.boss) {
    // Boss down: its adds crumble, the road leads into the next biome
    s.bossesKilled++;
    s.bossId = 0;
    for (const o of s.enemies) {
      if (!o.add || o.dead > 0) continue;
      o.dead = 1e-6;
      o.life = 0;
      events.push({ kind: 'kill', id: o.id, xp: 0, gold: 0, x: o.x, z: o.z });
    }
    events.push({ kind: 'bossDown', id: e.id, name: zoneDef(e.boss.zone).boss.name, zone: e.boss.zone });
    const next = e.boss.zone + 1;
    s.zoneX[next] = h.x + BOSS.nextZoneAhead;
    s.zoneX.length = next + 1;
    setStage(s, next, 1, events);
    events.push({ kind: 'zone', zone: next, biome: zoneDef(next).biome });
    // Walk into the new biome before the first pack
    s.travel = 0;
    s.nextGap = BOSS.nextZoneAhead;
    s.hazards = [];
    s.shots = s.shots.filter((x) => x.hero);
  } else if (!e.add && !inBossFight(s)) {
    s.stageKills = Math.round((s.stageKills + e.worth) * 100) / 100;
    if (s.stageKills >= STAGE.kills - 1e-6) {
      if (s.stage < STAGE.perZone || s.autoBoss) setStage(s, s.zone, s.stage + 1, events);
      else {
        // Farming the last stage: start it over
        s.stageKills = 0;
        events.push({ kind: 'stage', zone: s.zone, stage: s.stage });
      }
    }
  }
}

/** Hurt an enemy (armour applies). Knockback / stun are applied by the caller. */
export function damageEnemy(s: GameState, e: Enemy, raw: number, crit: boolean, events: GameEvent[], spell?: SkillId | 'steam'): void {
  if (e.dead > 0) return;
  const amount = Math.max(1, Math.round(mitigate(raw, e.armour)));
  e.life -= amount;
  e.hurt = 0;
  events.push({ kind: 'hit', target: e.id, amount, crit, spell, x: e.x, z: e.z });
  const h = s.hero;
  if (h.fx.leech > 0 && h.life < h.fx.cap) {
    const heal = Math.min(h.fx.cap - h.life, Math.min(amount, e.maxLife) * SKILL.leech.rate);
    h.life += heal;
    if (heal >= 1) events.push({ kind: 'heal', amount: Math.round(heal) });
  }
  if (e.life <= 0) killEnemy(s, e, events);
}

/** Push an enemy away from (fx, fz) with an impulse (m/s); bruisers and bosses stand firm. */
export function knock(e: Enemy, fx: number, fz: number, impulse: number): void {
  if (e.dead > 0 || impulse <= 0) return;
  const k = impulse * (e.boss ? 0.1 : ROLES.knock[e.role]) * (e.champion ? 0.6 : 1);
  const dx = e.x - fx;
  const dz = e.z - fz;
  const len = Math.hypot(dx, dz) || 1;
  e.kx += (dx / len) * k;
  e.kz += (dz / len) * k;
}

export const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

export function moveToward(o: { x: number; z: number }, tx: number, tz: number, d: number): number {
  const dx = tx - o.x;
  const dz = tz - o.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return 0;
  const k = Math.min(1, d / len);
  o.x += dx * k;
  o.z += dz * k;
  return len * k;
}

// ------------------------------------------------------------------ projectiles + ground attacks

export function addShot(s: GameState, o: Omit<Shot, 'id' | 'age' | 'hit'>, events: GameEvent[]): Shot {
  const shot: Shot = { id: s.nextId++, age: 0, hit: [], ...o };
  s.shots.push(shot);
  events.push({ kind: 'shoot', id: shot.id, from: o.from, hero: o.hero, shotKind: o.kind, x: o.x, z: o.z });
  return shot;
}

export function addHazard(s: GameState, kind: Hazard['kind'], x: number, z: number, r: number, delay: number, damage: number, from: number, events: GameEvent[]): void {
  const hz: Hazard = { id: s.nextId++, kind, x, z, r, t: delay, delay, damage, from };
  s.hazards.push(hz);
  events.push({ kind: 'hazard', id: hz.id, hazard: kind, x, z, radius: r, delay });
}

/** Distance from point (px, pz) to the segment a→b. */
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

function shotsTick(s: GameState, stats: HeroStats, events: GameEvent[]): void {
  const dt = BALANCE.tick;
  const h = s.hero;
  for (const p of s.shots) {
    const ax = p.x;
    const az = p.z;
    p.x += p.dx * p.speed * dt;
    p.z += p.dz * p.speed * dt;
    p.t -= dt;
    p.age += dt;
    if (p.hero) {
      for (const e of s.enemies) {
        if (p.pierce < 0) break;
        if (e.dead > 0 || e.age < 0 || p.hit.includes(e.id)) continue;
        if (segDist(e.x, e.z, ax, az, p.x, p.z) > p.r + radiusOf(e)) continue;
        p.hit.push(e.id);
        p.pierce--;
        const crit = p.crit || (e.shock > 0 && chance(s, 0.25));
        damageEnemy(s, e, p.damage * (crit && !p.crit ? stats.critMulti : 1), crit, events);
        knock(e, ax, az, p.knock);
      }
      if (p.pierce < 0) p.t = 0;
    } else if (h.respawn <= 0 && segDist(h.x, h.z, ax, az, p.x, p.z) <= p.r + H.radius) {
      p.t = 0;
      if (h.iframe > 0) events.push({ kind: 'dodged', x: h.x, z: h.z });
      else hurtHero(s, p.damage, { id: p.from, x: ax, z: az }, stats.armour, events);
    }
  }
  s.shots = s.shots.filter((p) => p.t > 0);
}

function hazardsTick(s: GameState, stats: HeroStats, events: GameEvent[]): void {
  const h = s.hero;
  for (const hz of s.hazards) {
    hz.t -= BALANCE.tick;
    if (hz.t > 0) continue;
    events.push({ kind: 'blast', hazard: hz.kind, x: hz.x, z: hz.z, radius: hz.r });
    if (dist(h.x, h.z, hz.x, hz.z) <= hz.r + H.radius * 0.5) hurtHero(s, hz.damage * range(s, 0.9, 1.1), hz, stats.armour, events);
  }
  s.hazards = s.hazards.filter((hz) => hz.t > 0);
}

// ------------------------------------------------------------------ monsters

/** Walk an enemy toward a point (stops `stop` short of it); returns the distance left. */
function approach(e: Enemy, tx: number, tz: number, stop: number, speed: number): number {
  const d = dist(e.x, e.z, tx, tz);
  if (d > stop) moveToward(e, tx, tz, Math.min(d - stop, speed * BALANCE.tick));
  return d;
}

/** Role behaviour of one monster this tick. Returns true when the hero died. */
function enemyTick(s: GameState, e: Enemy, alive: Enemy[], stats: HeroStats, events: GameEvent[]): boolean {
  const dt = BALANCE.tick;
  const h = s.hero;
  const rad = radiusOf(e);
  const slow = e.chill > 0 ? H.chill.slow : 1;
  // Knockback slides first (also while stunned)
  if (Math.abs(e.kx) + Math.abs(e.kz) > 0.05) {
    e.x += e.kx * dt;
    e.z += e.kz * dt;
    const f = Math.pow(0.02, dt);
    e.kx *= f;
    e.kz *= f;
  } else e.kx = e.kz = 0;
  if (e.stun > 0) {
    e.stun -= dt;
    e.engaged = false;
    e.act = '';
    return false;
  }
  if (e.boss && bossTick(s, e, slow, stats.armour, events)) return h.respawn > 0;
  const d = dist(e.x, e.z, h.x, h.z);
  const speed = e.moveSpeed * slow;
  e.cd -= dt * slow;
  if (e.fear > 0) {
    // Run away from the hero
    e.fear -= dt;
    e.act = '';
    e.engaged = false;
    e.facing = Math.atan2(e.x - h.x, e.z - h.z);
    moveToward(e, e.x + Math.sin(e.facing) * 3, e.z + Math.cos(e.facing) * 3, speed * 0.8 * dt);
    return false;
  }
  e.facing = Math.atan2(h.x - e.x, h.z - e.z);
  const stop = H.radius + rad + 0.25;
  e.attackTimer += dt * slow;

  switch (e.role) {
    case 'ranged':
    case 'caster': {
      const R = e.role === 'ranged' ? ROLES.ranged : ROLES.caster;
      if (e.act === 'aim') {
        e.actT -= dt * slow;
        if (e.actT > 0) return false;
        e.act = '';
        e.attackTimer = 0;
        if (e.role === 'ranged') {
          const len = d || 1;
          addShot(s, { hero: false, kind: 'arrow', x: e.x, z: e.z, dx: (h.x - e.x) / len, dz: (h.z - e.z) / len, speed: ROLES.ranged.shotSpeed, t: ROLES.ranged.shotLife, damage: e.damage * range(s, 0.85, 1.15), r: ROLES.ranged.shotRadius, pierce: 0, crit: false, from: e.id, knock: 0 }, events);
        } else addHazard(s, 'fire', h.x, h.z, ROLES.caster.radius, ROLES.caster.delay, e.damage, e.id, events);
        return false;
      }
      // Keep the distance: close in when far, back off when the hero comes near
      if (d > R.far) approach(e, h.x, h.z, R.far - 0.3, speed);
      else if (d < R.near) moveToward(e, e.x - (h.x - e.x), e.z - (h.z - e.z), speed * 0.85 * dt);
      if (d <= R.reach && e.attackTimer >= 1 / e.attackSpeed && e.age >= M.emerge + 0.3) {
        e.act = 'aim';
        e.actT = e.role === 'ranged' ? ROLES.ranged.aim : 0.6;
        events.push({ kind: 'aim', id: e.id, role: e.role });
      }
      e.engaged = false;
      return false;
    }
    case 'charger': {
      const C = ROLES.charger;
      if (e.act === 'wind') {
        e.actT -= dt * slow;
        e.dx = (h.x - e.x) / (d || 1);
        e.dz = (h.z - e.z) / (d || 1);
        if (e.actT <= 0) {
          e.act = 'leap';
          e.actT = C.time;
        }
        return false;
      }
      if (e.act === 'leap') {
        e.actT -= dt;
        e.x += e.dx * C.speed * dt * slow;
        e.z += e.dz * C.speed * dt * slow;
        e.facing = Math.atan2(e.dx, e.dz);
        if (dist(e.x, e.z, h.x, h.z) <= H.radius + rad + 0.25) {
          e.act = '';
          e.cd = C.cooldown;
          e.attackTimer = 0;
          return hurtHero(s, e.damage * C.mult * range(s, 0.9, 1.1), e, stats.armour, events);
        }
        if (e.actT <= 0) {
          e.act = '';
          e.cd = C.cooldown;
        }
        return false;
      }
      if (e.cd <= 0 && d >= C.min && d <= C.max) {
        e.act = 'wind';
        e.actT = C.wind;
        events.push({ kind: 'leap', id: e.id, x: e.x, z: e.z, dx: (h.x - e.x) / d, dz: (h.z - e.z) / d });
        return false;
      }
      approach(e, h.x, h.z, stop, speed);
      break;
    }
    case 'swarm': {
      // Run to its own place on the ring around the hero: the horde flanks and surrounds
      const ring = stop + 0.1;
      const tx = h.x + Math.sin(e.slot) * ring;
      const tz = h.z + Math.cos(e.slot) * ring;
      if (d > ring + 2.5) approach(e, (tx + h.x) / 2, (tz + h.z) / 2, 0, speed);
      else approach(e, tx, tz, 0.05, speed);
      // Never stand inside the hero
      if (dist(e.x, e.z, h.x, h.z) < stop - 0.1) moveToward(e, e.x + (e.x - h.x), e.z + (e.z - h.z), 0.05);
      break;
    }
    default:
      approach(e, h.x, h.z, stop, speed);
  }

  // Crowd separation (bosses aren't pushed around; they push the others twice as hard)
  if (!e.boss) {
    for (const o of alive) {
      if (o === e || o.age < M.emerge || o.dead > 0) continue;
      const min = (rad + radiusOf(o)) * (e.swarm && o.swarm ? 0.85 : 1);
      const dx = e.x - o.x;
      if (dx > min || dx < -min) continue;
      const dd = dist(e.x, e.z, o.x, o.z);
      if (dd < min && dd > 1e-4) {
        const push = ((min - dd) / dd) * (o.boss ? 1 : 0.5);
        e.x += (e.x - o.x) * push;
        e.z += (e.z - o.z) * push;
      }
    }
  }
  e.engaged = dist(e.x, e.z, h.x, h.z) <= M.range + rad * 0.5;
  if (e.engaged && e.attackTimer >= 1 / e.attackSpeed) {
    e.attackTimer = 0;
    return hurtHero(s, e.damage * range(s, 0.85, 1.15), e, stats.armour, events);
  }
  return false;
}

/** Advance one fixed tick. Returns what happened (for floating numbers, effects, log). */
export function step(s: GameState): GameEvent[] {
  const dt = BALANCE.tick;
  const events: GameEvent[] = [];
  const h = s.hero;
  const stats = heroStats(h.level, h.equipment);
  s.time += dt;
  h.hurt += dt;
  h.castTimer += dt;
  for (const k in h.cd) {
    const id = k as SkillId;
    const v = (h.cd[id] ?? 0) - dt;
    if (v <= 0) delete h.cd[id];
    else h.cd[id] = v;
  }
  if (h.iframe > 0) h.iframe -= dt;
  const f = h.fx;
  if (f.leech > 0) f.leech -= dt;
  if (f.shieldT > 0 && (f.shieldT -= dt) <= 0) f.shield = 0;

  // Corpses shatter and vanish.
  for (const e of s.enemies) {
    e.hurt += dt;
    e.age += dt;
    if (e.chill > 0) e.chill -= dt;
    if (e.shock > 0) e.shock -= dt;
    if (e.dead > 0) e.dead += dt;
  }
  s.enemies = s.enemies.filter((e) => e.dead === 0 || e.dead < CORPSE_TIME);

  // Dead hero: wait, then respawn one step back in danger.
  if (h.respawn > 0) {
    h.respawn -= dt;
    h.engaged = false;
    if (h.respawn <= 0) {
      h.respawn = 0;
      h.life = stats.maxLife;
      s.enemies = [];
      s.pending = [];
      s.shots = [];
      s.hazards = [];
      s.bossId = 0;
      h.fx = { whirl: 0, pulse: 0, roll: 0, rdx: 0, rdz: 0, leech: 0, shield: 0, shieldT: 0, cap: 0, away: 0 };
      // Defeat: back to the last stage (boss) or one stage back (never into the previous biome)
      setStage(s, s.zone, inBossFight(s) ? STAGE.perZone : Math.max(1, s.stage - 1), events);
      s.travel = 0;
      s.nextGap = W.gapMax;
      events.push({ kind: 'respawn', danger: s.danger });
    }
    return events;
  }

  // Delayed spell impacts (meteor). Fire on a frozen enemy: steam explosion.
  for (const p of s.pending) {
    p.t -= dt;
    if (p.t > 0) continue;
    const sp = SKILLS[p.spell];
    events.push({ kind: 'impact', spell: p.spell, x: p.x, z: p.z, radius: sp.radius });
    let steam: Enemy | undefined;
    for (const e of s.enemies) {
      if (e.dead === 0 && e.age >= 0 && dist(e.x, e.z, p.x, p.z) <= sp.radius) {
        if (!steam && e.chill > 0) steam = e;
        damageEnemy(s, e, p.damage * range(s, 0.9, 1.1), false, events, p.spell);
        knock(e, p.x, p.z, 3);
      }
    }
    if (steam) {
      const R = SKILL.steam.radius;
      events.push({ kind: 'steam', x: steam.x, z: steam.z, radius: R });
      for (const e of s.enemies) {
        if (e.dead > 0 || e.age < 0 || dist(e.x, e.z, steam.x, steam.z) > R + radiusOf(e)) continue;
        e.chill = 0;
        damageEnemy(s, e, p.damage * (SKILL.steam.mult / sp.mult) * range(s, 0.9, 1.1), false, events, 'steam');
        knock(e, steam.x, steam.z, 4);
      }
    }
  }
  s.pending = s.pending.filter((p) => p.t > 0);
  hazardsTick(s, stats, events);
  if (h.respawn > 0) return events;
  shotsTick(s, stats, events);
  if (h.respawn > 0) return events;

  let alive = s.enemies.filter((e) => e.dead === 0);

  // Spawning: next fight once the hero has walked far enough since the last one.
  if (alive.length === 0 && s.travel >= s.nextGap && !s.hazards.length) {
    if (inBossFight(s)) spawnBoss(s, events);
    else spawnEncounter(s, events);
    s.travel = 0;
    s.nextGap = range(s, W.gapMin, W.gapMax);
    alive = s.enemies.filter((e) => e.dead === 0);
  }

  const inCombat = heroTick(s, alive, stats, events);
  h.life = Math.min(stats.maxLife, h.life + (stats.maxLife * (inCombat ? H.regenCombat : H.regenTravel) + stats.regen) * dt);

  // Enemies: emerge, then fight by role. Bosses use special attacks.
  alive = s.enemies.filter((e) => e.dead === 0);
  for (const e of alive) {
    if (e.age < M.emerge || e.dead > 0) continue;
    if (enemyTick(s, e, alive, stats, events)) break;
  }
  return events;
}

/** Run many ticks without collecting events (tests, offline progress). */
export function simulate(s: GameState, seconds: number): void {
  const n = Math.round(seconds / BALANCE.tick);
  for (let i = 0; i < n; i++) step(s);
}

export { comboOf };
