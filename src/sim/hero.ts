// The hero's auto-pilot: spots danger (arrows, ground fire, slams, leaping wolves) and sidesteps,
// picks a target, closes in or keeps its distance, and fights with the combo of its weapon.
// Every combo strike has a real hit shape (cone / circle / line / piercing bolt) that is resolved
// against all enemies inside it.

import { BALANCE, BOLT_SPEED, BOSS, COMBO_RESET, COMBOS, SPELLS, type ComboHit } from './data';
import type { Item } from './items';
import { chance, range } from './rng';
import { addShot, castSpells, damageEnemy, dist, knock, moveToward, radiusOf, segDist, type Enemy, type GameEvent, type GameState, type HeroMode, type HeroStats } from './sim';
import { pathZ } from './world';

const H = BALANCE.hero;
const M = BALANCE.monster;

export const comboOf = (w?: Item) => COMBOS[w?.base ?? 'fists'] ?? COMBOS.fists;
export const weaponId = (w?: Item) => (w && COMBOS[w.base] ? w.base : 'fists');

/** Seconds before the hero reacts to a new projectile / telegraph. */
const REACT = 0.15;

/**
 * Escape direction (unit vector) from incoming danger, or null: arrows flying at the hero,
 * telegraphed ground fire / blasts he stands in, boss slams, charges and leaping wolves.
 */
export function threat(s: GameState): [number, number] | null {
  const h = s.hero;
  let ex = 0;
  let ez = 0;
  let n = 0;
  for (const p of s.shots) {
    if (p.hero || p.age < REACT) continue;
    const px = h.x - p.x;
    const pz = h.z - p.z;
    const along = px * p.dx + pz * p.dz;
    if (along < -0.2 || along > p.speed * 0.9) continue;
    const perp = px * p.dz - pz * p.dx;
    if (Math.abs(perp) > p.r + H.radius + 0.25) continue;
    const sgn = perp >= 0 ? 1 : -1;
    ex += p.dz * sgn;
    ez -= p.dx * sgn;
    n++;
  }
  for (const hz of s.hazards) {
    if (hz.delay - hz.t < REACT) continue;
    const d = dist(h.x, h.z, hz.x, hz.z);
    if (d > hz.r + H.radius + 0.15) continue;
    if (d < 0.01) ex += 1;
    else {
      ex += (h.x - hz.x) / d;
      ez += (h.z - hz.z) / d;
    }
    n++;
  }
  for (const e of s.enemies) {
    if (e.dead > 0) continue;
    const d = dist(h.x, h.z, e.x, e.z);
    if (d < 0.01 || d > 7) continue;
    const ux = (h.x - e.x) / d;
    const uz = (h.z - e.z) / d;
    if (e.boss?.act === 'slam' && d < BOSS.slam.radius + 0.6) {
      ex += ux;
      ez += uz;
      n++;
    } else if ((e.boss?.act === 'charge' && e.boss.actT > 0) || e.act === 'wind' || e.act === 'leap') {
      // Sidestep out of the line of the charge
      const sgn = e.id % 2 ? 1 : -1;
      ex += uz * sgn;
      ez -= ux * sgn;
      n++;
    }
  }
  if (!n) return null;
  const l = Math.hypot(ex, ez);
  return l < 1e-6 ? [1, 0] : [ex / l, ez / l];
}

/** Nearest enemy (sticky), enemies ahead on the road a bit preferred: the hero carves forward. */
function pickTarget(s: GameState, alive: Enemy[]): Enemy | undefined {
  const h = s.hero;
  let target: Enemy | undefined;
  let best = Infinity;
  for (const e of alive) {
    if (e.age < 0 || e.dead > 0) continue;
    const d = dist(e.x, e.z, h.x, h.z);
    const score = d - (e.id === h.target ? 0.5 : 0) - Math.max(-0.4, Math.min(0.4, (e.x - h.x) * 0.15));
    if (score < best) {
      best = score;
      target = e;
    }
  }
  return target;
}

/** Angle difference in (-π, π]. */
function angDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** One strike of the weapon combo: resolve its hit shape against every enemy inside. */
function swing(s: GameState, target: Enemy, stats: HeroStats, events: GameEvent[]): void {
  const h = s.hero;
  const combo = comboOf(h.equipment.weapon);
  const idx = h.combo % combo.hits.length;
  const hit: ComboHit = combo.hits[idx];
  h.attackTimer = 0;
  h.comboIdle = 0;
  h.swing = idx;
  h.combo = (idx + 1) % combo.hits.length;
  h.facing = Math.atan2(target.x - h.x, target.z - h.z);
  const fx = Math.sin(h.facing);
  const fz = Math.cos(h.facing);
  const x0 = h.x;
  const z0 = h.z;
  let n = 0;
  const roll = () => range(s, stats.damageMin, stats.damageMax) * hit.mult;
  const strike = (e: Enemy, ox: number, oz: number) => {
    const crit = chance(s, Math.min(0.95, stats.critChance + (hit.crit ?? 0) + (e.shock > 0 ? 0.25 : 0)));
    damageEnemy(s, e, roll() * (crit ? stats.critMulti : 1), crit, events);
    if (hit.knock) knock(e, ox, oz, hit.knock);
    if (hit.stun && e.dead === 0) e.stun = Math.max(e.stun, hit.stun * (e.boss ? 0.3 : 1));
    n++;
  };
  const targets = s.enemies.filter((e) => e.dead === 0 && e.age >= 0);
  switch (hit.shape) {
    case 'bolt': {
      const crit = chance(s, stats.critChance + (hit.crit ?? 0));
      addShot(s, { hero: true, kind: 'bolt', x: x0 + fx * 0.5, z: z0 + fz * 0.5, dx: fx, dz: fz, speed: BOLT_SPEED, t: hit.range / BOLT_SPEED, damage: roll() * (crit ? stats.critMulti : 1), r: hit.width, pierce: hit.pierce ?? 0, crit, from: 0, knock: hit.knock ?? 0 }, events);
      n = 1;
      break;
    }
    case 'cone':
      for (const e of targets) {
        const d = dist(e.x, e.z, x0, z0);
        const rad = radiusOf(e);
        if (d > hit.range + rad) continue;
        if (d > rad + 0.45 && Math.abs(angDiff(Math.atan2(e.x - x0, e.z - z0), h.facing)) > hit.width / 2) continue;
        strike(e, x0, z0);
      }
      break;
    case 'circle': {
      const cx = x0 + fx * (hit.ahead ?? 0);
      const cz = z0 + fz * (hit.ahead ?? 0);
      for (const e of targets) if (dist(e.x, e.z, cx, cz) <= hit.range + radiusOf(e)) strike(e, cx, cz);
      break;
    }
    case 'line': {
      let len = hit.range;
      if (hit.dash) {
        // Dash-stab: through the target and out the other side
        const d = dist(target.x, target.z, x0, z0);
        const go = Math.min(hit.dash, d + 0.9);
        h.x += fx * go;
        h.z += fz * go;
        h.iframe = Math.max(h.iframe, 0.12);
        len = go + 0.4;
      }
      for (const e of targets) if (segDist(e.x, e.z, x0, z0, x0 + fx * len, z0 + fz * len) <= hit.width / 2 + radiusOf(e)) strike(e, x0, z0);
      break;
    }
  }
  events.push({ kind: 'attack', weapon: weaponId(h.equipment.weapon), hit: idx, last: idx === combo.hits.length - 1 && combo.hits.length > 1, shape: hit.shape, x: x0, z: z0, facing: h.facing, range: hit.range, width: hit.width, n, ahead: hit.ahead, dash: hit.dash });
}

/** Push the hero out of monster bodies: a ring of monsters can pin him down (overrun). */
function bodyBlock(s: GameState, alive: Enemy[]): void {
  const h = s.hero;
  for (const e of alive) {
    if (e.age < M.emerge || e.dead > 0) continue;
    const min = H.radius + radiusOf(e) * 0.9;
    const dx = h.x - e.x;
    const dz = h.z - e.z;
    if (dx > min || dx < -min || dz > min || dz < -min) continue;
    const d = Math.hypot(dx, dz);
    if (d >= min || d < 1e-4) continue;
    const push = ((min - d) / d) * 0.5;
    h.x += dx * push;
    h.z += dz * push;
    if (!e.boss) {
      e.x -= dx * push;
      e.z -= dz * push;
    }
  }
}

/**
 * The hero's tick: spells, danger avoidance, targeting, movement and the weapon combo.
 * Returns true while in combat (slower regeneration).
 */
export function heroTick(s: GameState, alive: Enemy[], stats: HeroStats, events: GameEvent[]): boolean {
  const h = s.hero;
  const dt = BALANCE.tick;
  h.attackTimer += dt;
  h.comboIdle += dt;
  if (h.comboIdle > COMBO_RESET) h.combo = 0;
  h.engaged = false;
  const inCombat = alive.length > 0;

  castSpells(s, alive, stats, events);
  alive = alive.filter((e) => e.dead === 0);
  if (h.castTimer < SPELLS[h.castSpell || 'meteor'].castTime) {
    h.mode = 'cast';
    return inCombat;
  }

  const target = pickTarget(s, alive);
  h.target = target ? target.id : 0;
  const esc = threat(s);
  const combo = comboOf(h.equipment.weapon);
  const hit = combo.hits[h.combo % combo.hits.length];
  const ranged = hit.shape === 'bolt';
  const speed = stats.moveSpeed * dt;
  let mode: HeroMode = 'walk';
  let mx = 0;
  let mz = 0;

  if (target) {
    const d = dist(target.x, target.z, h.x, h.z);
    const reach = ranged ? hit.range * 0.8 : hit.range * 0.85 + radiusOf(target) * 0.6;
    const inReach = d <= reach;
    h.idle = inReach ? 0 : h.idle + dt;
    h.facing = Math.atan2(target.x - h.x, target.z - h.z);
    mode = 'fight';
    if (esc) {
      mode = 'dodge';
      [mx, mz] = esc;
    } else if (!inReach && d > 0.01) {
      mx = (target.x - h.x) / d;
      mz = (target.z - h.z) / d;
    }
    if (inReach) {
      h.engaged = true;
      if (h.attackTimer >= hit.time / stats.attackSpeed) swing(s, target, stats, events);
    }
  } else if (esc) {
    mode = 'dodge';
    [mx, mz] = esc;
  }

  if (mode === 'walk' && !inCombat) {
    // Walk along the winding road
    const ax = h.x + 3;
    const az = pathZ(ax);
    const bx = h.x;
    const bz = h.z;
    s.travel += moveToward(h, ax, az, speed);
    h.facing = Math.atan2(h.x - bx, h.z - bz);
  } else if (mx || mz) {
    h.x += mx * speed;
    h.z += mz * speed;
    if (mode === 'dodge' && !target) h.facing = Math.atan2(mx, mz);
  }
  if (h.iframe <= 0) bodyBlock(s, alive);
  h.mode = mode;
  return inCombat;
}
