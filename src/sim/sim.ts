// The simulation: a plain, serialisable state advanced in fixed ticks on a 2D ground plane (x, z).
// No DOM, no rendering – the view only reads the state and the returned events.

import { BALANCE, BOSS, MONSTER_BY_ID, SPELLS, STAGE, ZONES, curve, type BossSkill, type MonsterShape, type SpellId, type ZoneDef } from './data';
import { BASE_BY_ID, gearStats, isTwoHanded, makeItem, rollRarity, salvageValue, slotsFor, type Equipment, type Item, type Slot } from './items';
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
  /** Seconds since the last spell cast. */
  castTimer: number;
  castSpell: SpellId | '';
  cooldowns: Record<SpellId, number>;
  /** > 0 while dead: seconds until respawn. */
  respawn: number;
  /** Seconds since last hit taken (for flash / recoil). */
  hurt: number;
  /** Direction of the last hit taken (radians), for the recoil. */
  hurtDir: number;
  equipment: Equipment;
}

export interface Enemy {
  id: number;
  type: MonsterShape;
  level: number;
  champion: boolean;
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

export interface PendingSpell {
  spell: SpellId;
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
  | { kind: 'autoBoss'; on: boolean };

export interface GameState {
  version: 4;
  rng: number;
  time: number;
  hero: Hero;
  enemies: Enemy[];
  pending: PendingSpell[];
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
}

export type GameEvent =
  | { kind: 'hit'; target: 'hero' | number; amount: number; crit: boolean; spell?: SpellId; from?: number }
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
  | { kind: 'cast'; spell: SpellId; x: number; z: number }
  | { kind: 'impact'; spell: SpellId; x: number; z: number; radius: number }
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

/** Single number to compare loadouts: offence × effective life against the current danger. */
export function power(level: number, eq: Equipment, danger: number): number {
  const s = heroStats(level, eq);
  const hit = curve(M.damage, danger);
  const ehp = (s.maxLife + s.regen * 8) / (1 - s.armour / (s.armour + 5 * hit));
  const avg = (s.damageMin + s.damageMax) / 2;
  const spells = (avg * (SPELLS.meteor.mult / SPELLS.meteor.cooldown) * 2 + (avg * SPELLS.frost.mult) / SPELLS.frost.cooldown * 2) * (1 + s.spell);
  return (s.dps + spells) * ehp;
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
    castSpell: '',
    cooldowns: { meteor: 2, frost: 0 },
    respawn: 0,
    hurt: 9,
    hurtDir: 0,
    equipment: {},
  };
  const s: GameState = {
    version: 4,
    rng: seed | 0,
    time: 0,
    hero,
    enemies: [],
    pending: [],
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
  };
  hero.equipment.weapon = makeItem(s, 1, { base: 'sword', rarity: 0, tier: 0 });
  // Starter cloak from its own rng so the main sequence stays as before
  const kit = { rng: seed ^ 0x5eed, nextId: s.nextId };
  hero.equipment.cloak = makeItem(kit, 1, { base: 'travel', rarity: 0, tier: 0 });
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
const radiusOf = (e: Enemy): number => e.boss?.radius ?? MONSTER_BY_ID[e.type].radius;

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

function makeEnemy(s: GameState, type: MonsterShape, level: number, x: number, z: number, o: { champion?: boolean; add?: boolean; age?: number } = {}): Enemy {
  const t = MONSTER_BY_ID[type];
  const champion = o.champion ?? false;
  const life = curve(M.life, level) * t.life * (champion ? M.champion.life : 1);
  return {
    id: s.nextId++,
    type,
    level,
    champion,
    life,
    maxLife: life,
    damage: curve(M.damage, level) * t.damage * (champion ? M.champion.damage : 1),
    attackSpeed: t.attackSpeed,
    armour: curve(M.armour, level),
    moveSpeed: t.moveSpeed,
    x,
    z,
    facing: Math.atan2(s.hero.x - x, s.hero.z - z),
    attackTimer: rand(s) / t.attackSpeed,
    engaged: false,
    hurt: 9,
    age: o.age ?? 0,
    chill: 0,
    dead: 0,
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

function spawnPack(s: GameState, events: GameEvent[]): void {
  const pool = zoneDef(s.zone).pool;
  const extra = Math.floor((s.danger - 1) / W.packGrowth);
  const count = int(s, W.packMin, W.packMax) + extra;
  const champIndex = s.danger >= M.championMinDanger && chance(s, M.championChance) ? int(s, 0, count - 1) : -1;
  const a0 = rand(s) * Math.PI * 2;
  // Packs of one kind are more readable; mix in a second kind sometimes.
  const main = pickMonster(s, pool);
  for (let i = 0; i < count; i++) {
    const t = chance(s, 0.65) ? main : pickMonster(s, pool);
    // From all sides: spread evenly around the hero, with jitter
    const a = a0 + (i / count) * Math.PI * 2 + range(s, -0.4, 0.4);
    const r = range(s, W.spawnRadius[0], W.spawnRadius[1]);
    s.enemies.push(makeEnemy(s, t, s.danger, s.hero.x + Math.sin(a) * r, s.hero.z + Math.cos(a) * r, { champion: i === champIndex, age: -i * 0.15 }));
  }
  events.push({ kind: 'spawn', count, champion: champIndex >= 0 });
}

/** The zone's boss waits ahead on the road. */
function spawnBoss(s: GameState, events: GameEvent[]): void {
  const def = zoneDef(s.zone).boss;
  const level = s.danger;
  const x = s.hero.x + BOSS.ahead;
  const e = makeEnemy(s, def.shape, level, x, pathZ(x));
  e.life = e.maxLife = curve(M.life, level) * def.life;
  e.damage = curve(M.damage, level) * def.damage;
  e.attackSpeed = def.attackSpeed;
  e.moveSpeed = def.moveSpeed;
  e.armour = curve(M.armour, level) * 1.5;
  e.attackTimer = 0;
  e.boss = { zone: s.zone, radius: def.radius, skillT: BOSS.skillEvery * 0.6, skillIdx: 0, act: '', actT: 0, dx: 0, dz: 0, hit: false };
  s.enemies.push(e);
  s.bossId = e.id;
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

/** Damage the hero; returns true if he died. */
function hurtHero(s: GameState, raw: number, from: Enemy, armour: number, events: GameEvent[]): boolean {
  const h = s.hero;
  const amount = Math.max(1, Math.round(mitigate(raw, armour)));
  h.life -= amount;
  h.hurt = 0;
  h.hurtDir = Math.atan2(h.x - from.x, h.z - from.z);
  events.push({ kind: 'hit', target: 'hero', amount, crit: false, from: from.id });
  if (h.life > 0) return false;
  h.life = 0;
  h.respawn = H.respawnTime;
  h.target = 0;
  s.deaths++;
  events.push({ kind: 'death' });
  return true;
}

/**
 * Boss special attacks: slam (telegraphed area hit), summon (adds), charge (wind up, dash).
 * Returns true while the boss is busy (no walking / normal attacks this tick).
 */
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
    if (d <= BOSS.slam.radius + H.radius) hurtHero(s, e.damage * BOSS.slam.mult * range(s, 0.9, 1.1), e, armour, events);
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

/** Switch to a new equipment set (no bag handling). Gained max life is added, lost max life clamps. */
function wear(s: GameState, next: Equipment): void {
  const h = s.hero;
  const before = heroStats(h.level, h.equipment).maxLife;
  h.equipment = next;
  const after = heroStats(h.level, h.equipment).maxLife;
  h.life = Math.min(after, h.life + Math.max(0, after - before));
}

/** The equipment if `item` were worn in `slot` (a two-handed weapon pushes the offhand out and vice versa). */
export function withItem(eq: Equipment, slot: Slot, item: Item): Equipment {
  const out: Equipment = { ...eq, [slot]: item };
  if (slot === 'weapon' && isTwoHanded(item)) delete out.offhand;
  if (slot === 'offhand' && isTwoHanded(eq.weapon)) delete out.weapon;
  return out;
}

/** Best slot for an item and the power ratio it gives there (> 1 = upgrade). */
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
  const n = e.boss ? BOSS.drops : e.champion ? BALANCE.loot.championDrops : chance(s, BALANCE.loot.dropChance) ? 1 : 0;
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

/** Apply a player command from the equipment menu. Returns events (equip changes, salvage, refusals). */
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
  }
}

function killEnemy(s: GameState, e: Enemy, events: GameEvent[]): void {
  const t = MONSTER_BY_ID[e.type];
  e.dead = 1e-6;
  e.life = 0;
  const xp = Math.round(curve(M.xp, e.level) * t.xp * (e.boss ? BOSS.xp : e.champion ? M.champion.xp : 1));
  const gold = chance(s, e.champion || e.boss ? 1 : W.goldDropChance)
    ? Math.max(1, Math.round(curve(M.gold, e.level) * t.gold * range(s, 0.6, 1.4) * (e.boss ? BOSS.gold : e.champion ? M.champion.gold : 1)))
    : 0;
  s.kills++;
  s.gold += gold;
  events.push({ kind: 'kill', id: e.id, xp, gold, x: e.x, z: e.z });
  if (s.loot) dropLoot(s, e, events);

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
  } else if (!e.add && !inBossFight(s) && ++s.stageKills >= STAGE.kills) {
    if (s.stage < STAGE.perZone || s.autoBoss) setStage(s, s.zone, s.stage + 1, events);
    else {
      // Farming the last stage: start it over
      s.stageKills = 0;
      events.push({ kind: 'stage', zone: s.zone, stage: s.stage });
    }
  }
}

function damageEnemy(s: GameState, e: Enemy, raw: number, crit: boolean, events: GameEvent[], spell?: SpellId): void {
  const amount = Math.max(1, Math.round(mitigate(raw, e.armour)));
  e.life -= amount;
  e.hurt = 0;
  events.push({ kind: 'hit', target: e.id, amount, crit, spell });
  if (e.life <= 0) killEnemy(s, e, events);
}

const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

function castSpells(s: GameState, alive: Enemy[], stats: HeroStats, events: GameEvent[]): void {
  const h = s.hero;
  if (h.castTimer < 0.6) return;
  const avg = (stats.damageMin + stats.damageMax) / 2;
  const ready = alive.filter((e) => e.age >= M.emerge);
  // Frost nova: when crowded
  const fr = SPELLS.frost;
  if (h.level >= fr.unlock && h.cooldowns.frost <= 0) {
    const near = ready.filter((e) => dist(e.x, e.z, h.x, h.z) <= fr.radius);
    if (near.length >= 2 || near.some((e) => e.champion)) {
      h.cooldowns.frost = fr.cooldown;
      h.castTimer = 0;
      h.castSpell = 'frost';
      events.push({ kind: 'cast', spell: 'frost', x: h.x, z: h.z });
      events.push({ kind: 'impact', spell: 'frost', x: h.x, z: h.z, radius: fr.radius });
      for (const e of near) {
        e.chill = H.chill.time;
        damageEnemy(s, e, avg * fr.mult * (1 + stats.spell) * range(s, 0.9, 1.1), false, events, 'frost');
      }
      return;
    }
  }
  // Meteor: onto the densest group
  const me = SPELLS.meteor;
  if (h.level >= me.unlock && h.cooldowns.meteor <= 0 && ready.length) {
    let best: Enemy | undefined;
    let bestN = -1;
    for (const e of ready) {
      if (dist(e.x, e.z, h.x, h.z) > 9) continue;
      const n = ready.filter((o) => dist(o.x, o.z, e.x, e.z) <= me.radius).length + (e.champion ? 1 : 0);
      if (n > bestN) {
        bestN = n;
        best = e;
      }
    }
    if (best) {
      h.cooldowns.meteor = me.cooldown;
      h.castTimer = 0;
      h.castSpell = 'meteor';
      h.facing = Math.atan2(best.x - h.x, best.z - h.z);
      s.pending.push({ spell: 'meteor', x: best.x, z: best.z, t: me.delay, damage: avg * me.mult * (1 + stats.spell) });
      events.push({ kind: 'cast', spell: 'meteor', x: best.x, z: best.z });
    }
  }
}

function moveToward(o: { x: number; z: number }, tx: number, tz: number, d: number): number {
  const dx = tx - o.x;
  const dz = tz - o.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return 0;
  const k = Math.min(1, d / len);
  o.x += dx * k;
  o.z += dz * k;
  return len * k;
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
  h.cooldowns.meteor -= dt;
  h.cooldowns.frost -= dt;

  // Corpses shatter and vanish.
  for (const e of s.enemies) {
    e.hurt += dt;
    e.age += dt;
    if (e.chill > 0) e.chill -= dt;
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
      s.bossId = 0;
      // Defeat: back to the last stage (boss) or one stage back (never into the previous biome)
      setStage(s, s.zone, inBossFight(s) ? STAGE.perZone : Math.max(1, s.stage - 1), events);
      s.travel = 0;
      s.nextGap = W.gapMax;
      events.push({ kind: 'respawn', danger: s.danger });
    }
    return events;
  }

  // Delayed spell impacts (meteor)
  for (const p of s.pending) {
    p.t -= dt;
    if (p.t > 0) continue;
    const sp = SPELLS[p.spell];
    events.push({ kind: 'impact', spell: p.spell, x: p.x, z: p.z, radius: sp.radius });
    for (const e of s.enemies) {
      if (e.dead === 0 && e.age >= 0 && dist(e.x, e.z, p.x, p.z) <= sp.radius) damageEnemy(s, e, p.damage * range(s, 0.9, 1.1), false, events, p.spell);
    }
  }
  s.pending = s.pending.filter((p) => p.t > 0);

  let alive = s.enemies.filter((e) => e.dead === 0);

  // Spawning: next pack once the hero has walked far enough since the last fight.
  if (alive.length === 0 && s.travel >= s.nextGap) {
    if (inBossFight(s)) spawnBoss(s, events);
    else spawnPack(s, events);
    s.travel = 0;
    s.nextGap = range(s, W.gapMin, W.gapMax);
    alive = s.enemies.filter((e) => e.dead === 0);
  }

  castSpells(s, alive, stats, events);
  alive = alive.filter((e) => e.dead === 0);

  // Hero: target the nearest enemy, close in and fight; otherwise follow the road.
  let target: Enemy | undefined;
  let best = Infinity;
  for (const e of alive) {
    if (e.age < 0) continue;
    const d = dist(e.x, e.z, h.x, h.z) - (e.id === h.target ? 0.5 : 0); // stick to the target a bit
    if (d < best) {
      best = d;
      target = e;
    }
  }
  h.target = target ? target.id : 0;
  const casting = h.castTimer < SPELLS[h.castSpell || 'meteor'].castTime;
  h.attackTimer += dt;
  h.engaged = false;
  let inCombat = false;
  if (target) {
    const d = dist(target.x, target.z, h.x, h.z);
    if (!casting) h.facing = Math.atan2(target.x - h.x, target.z - h.z);
    if (d <= H.range + radiusOf(target) * 0.5) {
      h.engaged = true;
      inCombat = true;
      if (!casting && h.attackTimer >= 1 / stats.attackSpeed) {
        h.attackTimer = 0;
        const crit = chance(s, stats.critChance);
        damageEnemy(s, target, range(s, stats.damageMin, stats.damageMax) * (crit ? stats.critMulti : 1), crit, events);
      }
    } else if (!casting) {
      moveToward(h, target.x, target.z, stats.moveSpeed * dt);
    }
  } else if (!casting) {
    // Walk along the winding road
    const ax = h.x + 3;
    const az = pathZ(ax);
    const before = { x: h.x, z: h.z };
    s.travel += moveToward(h, ax, az, stats.moveSpeed * dt);
    h.facing = Math.atan2(h.x - before.x, h.z - before.z);
  }
  inCombat ||= alive.length > 0;
  h.life = Math.min(stats.maxLife, h.life + (stats.maxLife * (inCombat ? H.regenCombat : H.regenTravel) + stats.regen) * dt);

  // Enemies: emerge, approach, surround (separation), attack in reach. Bosses use special attacks.
  alive = alive.filter((e) => e.dead === 0);
  for (const e of alive) {
    if (e.age < M.emerge) continue;
    const rad = radiusOf(e);
    const slow = e.chill > 0 ? H.chill.slow : 1;
    if (e.boss && bossTick(s, e, slow, stats.armour, events)) {
      if (h.respawn > 0) break;
      continue;
    }
    const d = dist(e.x, e.z, h.x, h.z);
    e.facing = Math.atan2(h.x - e.x, h.z - e.z);
    const stop = H.radius + rad + 0.25;
    if (d > stop) moveToward(e, h.x, h.z, Math.min(d - stop, e.moveSpeed * slow * dt));
    // Crowd separation (bosses aren't pushed around; they push the others twice as hard)
    if (!e.boss) {
      for (const o of alive) {
        if (o === e || o.age < M.emerge) continue;
        const min = rad + radiusOf(o);
        const dd = dist(e.x, e.z, o.x, o.z);
        if (dd < min && dd > 1e-4) {
          const push = ((min - dd) / dd) * (o.boss ? 1 : 0.5);
          e.x += (e.x - o.x) * push;
          e.z += (e.z - o.z) * push;
        }
      }
    }
    e.attackTimer += dt * slow;
    e.engaged = dist(e.x, e.z, h.x, h.z) <= M.range + rad * 0.5;
    if (e.engaged && e.attackTimer >= 1 / e.attackSpeed) {
      e.attackTimer = 0;
      if (hurtHero(s, e.damage * range(s, 0.85, 1.15), e, stats.armour, events)) break;
    }
  }

  return events;
}

/** Run many ticks without collecting events (tests, offline progress). */
export function simulate(s: GameState, seconds: number): void {
  const n = Math.round(seconds / BALANCE.tick);
  for (let i = 0; i < n; i++) step(s);
}
