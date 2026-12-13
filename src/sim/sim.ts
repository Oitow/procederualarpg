// The simulation: a plain, serialisable state advanced in fixed ticks.
// No DOM, no rendering – the view only reads the state and the returned events.

import { BALANCE, MONSTERS, curve, type MonsterShape } from './data';
import { chance, int, pick, rand, range } from './rng';

export interface HeroStats {
  maxLife: number;
  damageMin: number;
  damageMax: number;
  attackSpeed: number;
  armour: number;
  critChance: number;
  critMulti: number;
  dps: number;
}

export interface Hero {
  level: number;
  xp: number;
  life: number;
  x: number;
  /** Seconds since the last attack (drives attack timing + swing animation). */
  attackTimer: number;
  /** > 0 while dead: seconds until respawn. */
  respawn: number;
  /** Seconds since last hit taken (for flash). */
  hurt: number;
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
  attackTimer: number;
  hurt: number;
  /** > 0 once dead: seconds since death (corpse fades, then removed). */
  dead: number;
}

export interface GameState {
  version: 1;
  rng: number;
  time: number;
  hero: Hero;
  enemies: Enemy[];
  nextId: number;
  /** Danger level = monster level. Rises with kills, drops on death. */
  danger: number;
  dangerKills: number;
  nextPackX: number;
  kills: number;
  gold: number;
  deaths: number;
  /** Highest danger reached. */
  bestDanger: number;
}

export type GameEvent =
  | { kind: 'hit'; target: 'hero' | number; amount: number; crit: boolean }
  | { kind: 'kill'; id: number; xp: number; gold: number }
  | { kind: 'levelup'; level: number }
  | { kind: 'death' }
  | { kind: 'respawn'; danger: number }
  | { kind: 'spawn'; count: number; champion: boolean }
  | { kind: 'danger'; level: number };

const H = BALANCE.hero;
const M = BALANCE.monster;
const W = BALANCE.world;
const CORPSE_TIME = 0.8;

export function heroStats(level: number): HeroStats {
  const l = level - 1;
  const damageMin = H.baseDamage[0] + H.damagePerLevel[0] * l;
  const damageMax = H.baseDamage[1] + H.damagePerLevel[1] * l;
  const s = {
    maxLife: Math.round(H.baseLife + H.lifePerLevel * l),
    damageMin,
    damageMax,
    attackSpeed: H.attackSpeed,
    armour: H.baseArmour + H.armourPerLevel * l,
    critChance: H.critChance,
    critMulti: H.critMulti,
    dps: 0,
  };
  s.dps = ((damageMin + damageMax) / 2) * s.attackSpeed * (1 + s.critChance * (s.critMulti - 1));
  return s;
}

export function createGame(seed: number): GameState {
  const hero: Hero = { level: 1, xp: 0, life: 0, x: 0, attackTimer: 0, respawn: 0, hurt: 9 };
  hero.life = heroStats(1).maxLife;
  return {
    version: 1,
    rng: seed | 0,
    time: 0,
    hero,
    enemies: [],
    nextId: 1,
    danger: 1,
    dangerKills: 0,
    nextPackX: 2,
    kills: 0,
    gold: 0,
    deaths: 0,
    bestDanger: 1,
  };
}

/** Armour reduces a hit by armour / (armour + 5 * hit). */
export function mitigate(hit: number, armour: number): number {
  return hit * (1 - armour / (armour + 5 * hit));
}

function spawnPack(s: GameState, events: GameEvent[]): void {
  const pool = MONSTERS.filter((m) => m.minLevel <= s.danger);
  const count = int(s, W.packMin, W.packMax);
  const champIndex = s.danger >= M.championMinDanger && chance(s, M.championChance) ? int(s, 0, count - 1) : -1;
  for (let i = 0; i < count; i++) {
    const t = pick(s, pool);
    const champion = i === champIndex;
    const level = s.danger;
    const life = curve(M.life, level) * t.life * (champion ? M.champion.life : 1);
    s.enemies.push({
      id: s.nextId++,
      type: t.id,
      level,
      champion,
      life,
      maxLife: life,
      damage: curve(M.damage, level) * t.damage * (champion ? M.champion.damage : 1),
      attackSpeed: t.attackSpeed,
      armour: curve(M.armour, level),
      moveSpeed: t.moveSpeed,
      x: s.hero.x + W.spawnAhead + i * 0.9 + rand(s) * 0.4,
      attackTimer: rand(s) / t.attackSpeed,
      hurt: 9,
      dead: 0,
    });
  }
  events.push({ kind: 'spawn', count, champion: champIndex >= 0 });
}

function killEnemy(s: GameState, e: Enemy, events: GameEvent[]): void {
  const t = MONSTERS.find((m) => m.id === e.type)!;
  e.dead = 1e-6;
  const xp = Math.round(curve(M.xp, e.level) * t.xp * (e.champion ? M.champion.xp : 1));
  const gold = chance(s, e.champion ? 1 : W.goldDropChance)
    ? Math.max(1, Math.round(curve(M.gold, e.level) * t.gold * range(s, 0.6, 1.4) * (e.champion ? M.champion.gold : 1)))
    : 0;
  s.kills++;
  s.gold += gold;
  events.push({ kind: 'kill', id: e.id, xp, gold });

  const h = s.hero;
  h.xp += xp;
  while (h.xp >= BALANCE.xpToLevel(h.level)) {
    h.xp -= BALANCE.xpToLevel(h.level);
    h.level++;
    h.life = heroStats(h.level).maxLife; // level-up heals fully
    events.push({ kind: 'levelup', level: h.level });
  }

  if (++s.dangerKills >= W.killsPerDanger) {
    s.dangerKills = 0;
    s.danger++;
    s.bestDanger = Math.max(s.bestDanger, s.danger);
    events.push({ kind: 'danger', level: s.danger });
  }
}

/** Advance one fixed tick. Returns what happened (for floating numbers, sounds, log). */
export function step(s: GameState): GameEvent[] {
  const dt = BALANCE.tick;
  const events: GameEvent[] = [];
  const h = s.hero;
  const stats = heroStats(h.level);
  s.time += dt;
  h.hurt += dt;

  // Corpses fade out.
  for (const e of s.enemies) {
    e.hurt += dt;
    if (e.dead > 0) e.dead += dt;
  }
  s.enemies = s.enemies.filter((e) => e.dead === 0 || e.dead < CORPSE_TIME);
  const alive = s.enemies.filter((e) => e.dead === 0).sort((a, b) => a.x - b.x);

  // Dead hero: wait, then respawn one step back in danger.
  if (h.respawn > 0) {
    h.respawn -= dt;
    if (h.respawn <= 0) {
      h.respawn = 0;
      h.life = stats.maxLife;
      s.enemies = [];
      s.danger = Math.max(1, s.danger - W.dangerLossOnDeath);
      s.dangerKills = 0;
      s.nextPackX = h.x + W.gapMax;
      events.push({ kind: 'respawn', danger: s.danger });
    }
    return events;
  }

  // Spawning: next pack once the road ahead is clear.
  if (alive.length === 0 && h.x >= s.nextPackX) {
    spawnPack(s, events);
    s.nextPackX = Infinity; // set again when the pack is cleared
  }

  // Hero: fight the nearest enemy in range, otherwise walk on.
  const target = alive[0];
  const inCombat = target !== undefined && target.x - h.x <= H.range;
  h.attackTimer += dt;
  if (inCombat) {
    if (h.attackTimer >= 1 / stats.attackSpeed) {
      h.attackTimer = 0;
      const crit = chance(s, stats.critChance);
      const raw = range(s, stats.damageMin, stats.damageMax) * (crit ? stats.critMulti : 1);
      const amount = Math.max(1, Math.round(mitigate(raw, target.armour)));
      target.life -= amount;
      target.hurt = 0;
      events.push({ kind: 'hit', target: target.id, amount, crit });
      if (target.life <= 0) {
        target.life = 0;
        killEnemy(s, target, events);
        if (alive.every((e) => e.dead > 0)) {
          s.nextPackX = h.x + range(s, W.gapMin, W.gapMax);
        }
      }
    }
  } else if (!target || target.x - h.x > H.range) {
    h.x += H.moveSpeed * dt;
  }
  h.life = Math.min(stats.maxLife, h.life + stats.maxLife * (inCombat ? H.regenCombat : H.regenTravel) * dt);

  // Enemies: approach (queueing behind each other), attack when in range.
  let slot = 0;
  for (const e of alive) {
    if (e.dead > 0) continue;
    const stopAt = h.x + 1.0 + slot * 0.55;
    slot++;
    if (e.x > stopAt) e.x = Math.max(stopAt, e.x - e.moveSpeed * dt);
    e.attackTimer += dt;
    if (e.x - h.x <= M.range && e.attackTimer >= 1 / e.attackSpeed) {
      e.attackTimer = 0;
      const amount = Math.max(1, Math.round(mitigate(e.damage * range(s, 0.85, 1.15), stats.armour)));
      h.life -= amount;
      h.hurt = 0;
      events.push({ kind: 'hit', target: 'hero', amount, crit: false });
      if (h.life <= 0) {
        h.life = 0;
        h.respawn = H.respawnTime;
        s.deaths++;
        events.push({ kind: 'death' });
        break;
      }
    }
  }

  return events;
}

/** Run many ticks without collecting events (tests, later: offline progress). */
export function simulate(s: GameState, seconds: number): void {
  const n = Math.round(seconds / BALANCE.tick);
  for (let i = 0; i < n; i++) step(s);
}
