// The hero's auto-pilot. Every tick it reads the player's tactics rules (top to bottom, first
// match per kind wins): which skill to use, how to move (dodge, retreat, kite, hold, push) and whom
// to attack first. It spots danger (arrows, ground fire, slams, leaping wolves), picks a target and
// fights with the combo of its weapon. Every combo strike has a real hit shape (cone / circle /
// line / piercing bolt) that is resolved against all enemies inside it.

import { BALANCE, BOLT_SPEED, BOSS, COMBO_RESET, COMBOS, type ComboHit } from './data';
import { activeSkills, type Item } from './items';
import { chance, range } from './rng';
import { addShot, damageEnemy, dist, knock, moveToward, radiusOf, segDist, type Enemy, type GameEvent, type GameState, type HeroMode, type HeroStats } from './sim';
import { SKILL, SKILLS, type SkillId } from './skills';
import { actKind, type ActId, type Rule, type Stance } from './tactics';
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

/**
 * Nearest enemy (sticky), enemies ahead on the road a bit preferred: the hero carves forward.
 * Focus rules move shooters or elites to the front of the queue.
 */
function pickTarget(s: GameState, alive: Enemy[], focus: ActId | null): Enemy | undefined {
  const h = s.hero;
  let target: Enemy | undefined;
  let best = Infinity;
  for (const e of alive) {
    if (e.age < 0 || e.dead > 0) continue;
    const d = dist(e.x, e.z, h.x, h.z);
    let score = d - (e.id === h.target ? 0.5 : 0) - Math.max(-0.4, Math.min(0.4, (e.x - h.x) * 0.15));
    if (focus === 'focusRanged' && (e.role === 'ranged' || e.role === 'caster') && d < 12) score -= 6;
    if (focus === 'focusElite' && (e.champion || e.boss) && d < 12) score -= 6;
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

// ------------------------------------------------------------------ tactics

/** What the rules can ask about the fight. */
export interface Ctx {
  /** Enemies within 3 m, all living enemies. */
  near3: number;
  total: number;
  surrounded: boolean;
  /** Life in percent. */
  life: number;
  boss: boolean;
  ranged: boolean;
  /** Escape direction from incoming danger. */
  danger: [number, number] | null;
}

/** Monsters within reach that count (risen from the ground). */
const within = (s: GameState, alive: Enemy[], r: number) => alive.filter((e) => e.age >= M.emerge && e.dead === 0 && dist(e.x, e.z, s.hero.x, s.hero.z) <= r + radiusOf(e));

export function context(s: GameState, alive: Enemy[], stats: HeroStats): Ctx {
  const h = s.hero;
  const near = within(s, alive, 3);
  // Surrounded: at least three monsters close by and no gap wider than 150° between them
  const close = near.filter((e) => dist(e.x, e.z, h.x, h.z) <= 2.3 + radiusOf(e));
  let surrounded = false;
  if (close.length >= 3) {
    const ang = close.map((e) => Math.atan2(e.x - h.x, e.z - h.z)).sort((a, b) => a - b);
    let gap = ang[0] + Math.PI * 2 - ang[ang.length - 1];
    for (let i = 1; i < ang.length; i++) gap = Math.max(gap, ang[i] - ang[i - 1]);
    surrounded = gap < (150 * Math.PI) / 180;
  }
  return {
    near3: near.length,
    total: alive.length,
    surrounded,
    life: (h.life / stats.maxLife) * 100,
    boss: alive.some((e) => (e.boss || e.champion) && e.age >= 0 && dist(e.x, e.z, h.x, h.z) < 9),
    ranged: alive.some((e) => (e.role === 'ranged' || e.role === 'caster') && e.age >= 0 && dist(e.x, e.z, h.x, h.z) < 11),
    danger: threat(s),
  };
}

export function condHolds(r: Rule, c: Ctx): boolean {
  switch (r.cond) {
    case 'always':
      return c.total > 0;
    case 'danger':
      return !!c.danger;
    case 'crowd':
      return c.near3 >= r.n;
    case 'surrounded':
      return c.surrounded;
    case 'life':
      return c.life < r.n && c.total > 0;
    case 'boss':
      return c.boss;
    case 'ranged':
      return c.ranged;
    case 'swarm':
      return c.total >= r.n;
  }
}

// ------------------------------------------------------------------ skills

/** Can the skill do anything right now (a target in reach)? */
function usable(s: GameState, id: SkillId, alive: Enemy[], c: Ctx): boolean {
  const h = s.hero;
  switch (id) {
    case 'whirl':
      return within(s, alive, 2.4).length > 0;
    case 'meteor':
      return within(s, alive, 9).length > 0;
    case 'nova':
      return within(s, alive, SKILLS.nova.radius).length > 0;
    case 'chain':
      return within(s, alive, SKILL.chain.reach).length > 0;
    case 'bash':
      return within(s, alive, SKILLS.bash.radius).length > 0;
    case 'fan':
      return within(s, alive, SKILLS.fan.radius).length > 0;
    case 'shout':
      return within(s, alive, SKILLS.shout.radius).some((e) => !e.boss);
    case 'leech':
      return h.fx.leech <= 0 && within(s, alive, 3).length > 0;
    case 'ice':
      return h.fx.shield <= 0 && (c.total > 0 || !!c.danger);
    case 'roll':
      return c.total > 0 || !!c.danger;
  }
}

/** "Nach Gefühl": the skill's own sensible condition (rule action "auto"). */
function wants(s: GameState, id: SkillId, alive: Enemy[], c: Ctx): boolean {
  switch (id) {
    case 'whirl':
      return within(s, alive, 2.4).length >= 3;
    case 'meteor':
    case 'chain':
      return true;
    case 'nova':
      return within(s, alive, SKILLS.nova.radius).length >= 2 || within(s, alive, SKILLS.nova.radius).some((e) => e.champion || e.boss);
    case 'roll':
      return c.surrounded || !!(c.danger && c.life < 50) || (c.life < 40 && c.near3 >= 2);
    case 'bash':
      return within(s, alive, SKILLS.bash.radius).length >= 2 || within(s, alive, SKILLS.bash.radius).some((e) => e.champion || e.boss);
    case 'fan':
      return within(s, alive, SKILLS.fan.radius).length >= 3;
    case 'shout':
      return within(s, alive, SKILLS.shout.radius).filter((e) => !e.boss).length >= 4;
    case 'leech':
      return c.life < 70;
    case 'ice':
      return c.life < 60 || (c.near3 >= 4 && c.life < 85);
  }
}

const nearest = (s: GameState, list: Enemy[]) => {
  let best: Enemy | undefined;
  let bd = Infinity;
  for (const e of list) {
    const d = dist(e.x, e.z, s.hero.x, s.hero.z);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return best;
};

/** Use a skill now (cooldown starts). */
function cast(s: GameState, id: SkillId, alive: Enemy[], c: Ctx, stats: HeroStats, events: GameEvent[]): void {
  const h = s.hero;
  const def = SKILLS[id];
  const avg = (stats.damageMin + stats.damageMax) / 2;
  const power = avg * def.mult * (def.spell ? 1 + stats.spell : 1);
  const critRoll = (e?: Enemy) => chance(s, Math.min(0.95, stats.critChance + (e && e.shock > 0 ? SKILL.shockCrit : 0)));
  h.cd[id] = def.cooldown;
  let tx = h.x;
  let tz = h.z;
  const lock = () => {
    h.castTimer = 0;
    h.castSkill = id;
  };
  switch (id) {
    case 'whirl':
      h.fx.whirl = SKILL.whirl.time;
      h.fx.pulse = 0;
      h.castSkill = id;
      break;
    case 'meteor': {
      // Onto the densest group (elites count double)
      const ready = within(s, alive, 9);
      let best = ready[0];
      let bestN = -1;
      for (const e of ready) {
        const n = ready.filter((o) => dist(o.x, o.z, e.x, e.z) <= def.radius).length + (e.champion || e.boss ? 1 : 0);
        if (n > bestN) {
          bestN = n;
          best = e;
        }
      }
      tx = best.x;
      tz = best.z;
      lock();
      h.facing = Math.atan2(tx - h.x, tz - h.z);
      s.pending.push({ spell: 'meteor', x: tx, z: tz, t: SKILL.meteor.delay, damage: power });
      events.push({ kind: 'cast', spell: 'meteor', x: tx, z: tz });
      break;
    }
    case 'nova': {
      lock();
      events.push({ kind: 'cast', spell: 'nova', x: h.x, z: h.z });
      events.push({ kind: 'impact', spell: 'nova', x: h.x, z: h.z, radius: def.radius });
      for (const e of within(s, alive, def.radius)) {
        e.chill = SKILL.nova.chill;
        damageEnemy(s, e, power * range(s, 0.9, 1.1), false, events, 'nova');
        knock(e, h.x, h.z, 1.5);
      }
      break;
    }
    case 'chain': {
      lock();
      let from = nearest(s, within(s, alive, SKILL.chain.reach))!;
      const points: [number, number][] = [[h.x, h.z]];
      const hit: Enemy[] = [];
      let k = 1;
      for (let j = 0; j < SKILL.chain.jumps && from; j++) {
        hit.push(from);
        points.push([from.x, from.z]);
        const crit = critRoll(from);
        from.shock = SKILL.chain.shock;
        damageEnemy(s, from, power * k * range(s, 0.9, 1.1) * (crit ? stats.critMulti : 1), crit, events, 'chain');
        k *= SKILL.chain.falloff;
        const src = from;
        from = nearest({ ...s, hero: { ...h, x: src.x, z: src.z } } as GameState, alive.filter((e) => e.dead === 0 && e.age >= 0 && !hit.includes(e) && dist(e.x, e.z, src.x, src.z) <= def.radius))!;
      }
      tx = points[1][0];
      tz = points[1][1];
      h.facing = Math.atan2(tx - h.x, tz - h.z);
      events.push({ kind: 'chain', points });
      break;
    }
    case 'roll': {
      // Roll toward open ground: away from danger, out of the ring
      let bx = 0;
      let bz = 0;
      let best = Infinity;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const dx = Math.sin(a);
        const dz = Math.cos(a);
        const px = h.x + dx * def.radius;
        const pz = h.z + dz * def.radius;
        let score = 0;
        for (const e of alive) if (e.dead === 0 && e.age >= 0) score += 1 / Math.max(0.4, dist(px, pz, e.x, e.z));
        for (const hz of s.hazards) if (dist(px, pz, hz.x, hz.z) < hz.r + 0.5) score += 5;
        if (c.danger) score -= (dx * c.danger[0] + dz * c.danger[1]) * 0.8;
        if (score < best) {
          best = score;
          bx = dx;
          bz = dz;
        }
      }
      h.fx.roll = SKILL.roll.time;
      h.fx.rdx = bx;
      h.fx.rdz = bz;
      h.iframe = Math.max(h.iframe, SKILL.roll.iframe);
      h.castSkill = id;
      tx = h.x + bx * def.radius;
      tz = h.z + bz * def.radius;
      break;
    }
    case 'bash': {
      const t = nearest(s, within(s, alive, def.radius))!;
      h.facing = Math.atan2(t.x - h.x, t.z - h.z);
      lock();
      for (const e of within(s, alive, def.radius)) {
        const d = dist(e.x, e.z, h.x, h.z);
        if (d > radiusOf(e) + 0.5 && Math.abs(angDiff(Math.atan2(e.x - h.x, e.z - h.z), h.facing)) > SKILL.bash.angle / 2) continue;
        const crit = critRoll(e);
        damageEnemy(s, e, power * range(s, 0.9, 1.1) * (crit ? stats.critMulti : 1), crit, events, 'bash');
        knock(e, h.x, h.z, SKILL.bash.knock);
        if (e.dead === 0) e.stun = Math.max(e.stun, SKILL.bash.stun * (e.boss ? 0.25 : 1));
      }
      break;
    }
    case 'fan': {
      const t = nearest(s, within(s, alive, def.radius))!;
      const f0 = Math.atan2(t.x - h.x, t.z - h.z);
      h.facing = f0;
      lock();
      const n = SKILL.fan.count;
      for (let i = 0; i < n; i++) {
        const a = f0 + (i / (n - 1) - 0.5) * SKILL.fan.spread;
        const crit = critRoll();
        addShot(s, { hero: true, kind: 'dagger', x: h.x + Math.sin(a) * 0.4, z: h.z + Math.cos(a) * 0.4, dx: Math.sin(a), dz: Math.cos(a), speed: SKILL.fan.speed, t: def.radius / SKILL.fan.speed, damage: power * (crit ? stats.critMulti : 1), r: 0.2, pierce: SKILL.fan.pierce, crit, from: 0, knock: 1 }, events);
      }
      break;
    }
    case 'shout':
      lock();
      for (const e of within(s, alive, def.radius)) {
        if (e.boss) continue;
        e.fear = SKILL.shout.fear * (e.champion ? 0.5 : 1);
        e.act = '';
      }
      break;
    case 'leech':
      lock();
      h.fx.leech = SKILL.leech.time;
      h.fx.cap = stats.maxLife;
      break;
    case 'ice':
      lock();
      h.fx.shield = stats.maxLife * SKILL.ice.share;
      h.fx.shieldT = SKILL.ice.time;
      break;
  }
  events.push({ kind: 'skill', id, x: h.x, z: h.z, tx, tz, facing: h.facing });
}

/** Whirlwind pulse: hit everything around. */
function whirlPulse(s: GameState, alive: Enemy[], stats: HeroStats, events: GameEvent[]): void {
  const h = s.hero;
  const def = SKILLS.whirl;
  const avg = (stats.damageMin + stats.damageMax) / 2;
  let n = 0;
  for (const e of within(s, alive, def.radius)) {
    const crit = chance(s, Math.min(0.95, stats.critChance + (e.shock > 0 ? SKILL.shockCrit : 0)));
    damageEnemy(s, e, avg * def.mult * range(s, 0.9, 1.1) * (crit ? stats.critMulti : 1), crit, events, 'whirl');
    knock(e, h.x, h.z, 1.2);
    n++;
  }
  events.push({ kind: 'pulse', x: h.x, z: h.z, radius: def.radius, n });
}

// ------------------------------------------------------------------ the tick

const RETREAT_MAX = 2.5;
const RETREAT_PAUSE = 6;

/** Unit vector away from the enemies around (centroid within r), or null. */
function away(s: GameState, alive: Enemy[], r: number): [number, number] | null {
  const h = s.hero;
  let cx = 0;
  let cz = 0;
  let n = 0;
  for (const e of within(s, alive, r)) {
    cx += e.x;
    cz += e.z;
    n++;
  }
  if (!n) return null;
  const dx = h.x - cx / n;
  const dz = h.z - cz / n;
  const l = Math.hypot(dx, dz);
  return l < 1e-3 ? [Math.sin(h.facing + Math.PI), Math.cos(h.facing + Math.PI)] : [dx / l, dz / l];
}

/**
 * The hero's tick: tactics rules (skills, movement, focus), danger avoidance, targeting, movement
 * and the weapon combo. Returns true while in combat (slower regeneration).
 */
export function heroTick(s: GameState, alive: Enemy[], stats: HeroStats, events: GameEvent[]): boolean {
  const h = s.hero;
  const dt = BALANCE.tick;
  h.attackTimer += dt;
  h.comboIdle += dt;
  if (h.comboIdle > COMBO_RESET) h.combo = 0;
  h.engaged = false;
  const inCombat = alive.length > 0;
  const speed = stats.moveSpeed * dt;
  const f = h.fx;

  // Dodge roll in progress: tumble, nothing else
  if (f.roll > 0) {
    f.roll -= dt;
    const v = (SKILLS.roll.radius / SKILL.roll.time) * dt;
    h.x += f.rdx * v;
    h.z += f.rdz * v;
    h.facing = Math.atan2(f.rdx, f.rdz);
    h.mode = 'roll';
    return inCombat;
  }

  // Rules: top to bottom, the first match of each kind wins
  const c = context(s, alive, stats);
  const skills = activeSkills(h.equipment);
  const busy = h.castTimer < SKILL.castTime || f.whirl > 0;
  let move: ActId | null = null;
  let focus: ActId | null = null;
  let casted = false;
  const named = new Set<string>(s.tactics.rules.filter((r) => r.on).map((r) => r.act));
  for (const r of s.tactics.rules) {
    if (!r.on) continue;
    const kind = actKind(r.act);
    if (kind === 'move' ? move : kind === 'target' ? focus : casted || busy) continue;
    if (!condHolds(r, c)) continue;
    if (kind === 'move') {
      if (r.act === 'dodge' && !c.danger) continue;
      move = r.act;
    } else if (kind === 'target') focus = r.act;
    else if (r.act === 'auto') {
      const id = skills.find((k) => !named.has(k) && !h.cd[k] && usable(s, k, alive, c) && wants(s, k, alive, c));
      if (id) {
        cast(s, id, alive, c, stats, events);
        casted = true;
      }
    } else {
      const id = r.act as SkillId;
      if (skills.includes(id) && !h.cd[id] && usable(s, id, alive, c)) {
        cast(s, id, alive, c, stats, events);
        casted = true;
      }
    }
  }
  if (f.roll > 0) {
    h.mode = 'roll';
    return inCombat;
  }
  alive = alive.filter((e) => e.dead === 0);
  const target = pickTarget(s, alive, focus);
  h.target = target ? target.id : 0;

  // Whirlwind: spin toward the target (or out of danger), pulses hit all around
  if (f.whirl > 0) {
    f.whirl -= dt;
    f.pulse -= dt;
    if (f.pulse <= 0) {
      f.pulse += SKILL.whirl.pulse;
      whirlPulse(s, alive, stats, events);
    }
    const dir = move === 'dodge' && c.danger ? c.danger : target ? [target.x - h.x, target.z - h.z] : null;
    if (dir) {
      const l = Math.hypot(dir[0], dir[1]);
      if (l > 0.6) {
        h.x += (dir[0] / l) * speed * SKILL.whirl.move;
        h.z += (dir[1] / l) * speed * SKILL.whirl.move;
      }
    }
    if (f.whirl <= 0) h.castSkill = '';
    bodyBlock(s, alive);
    h.mode = 'whirl';
    return inCombat;
  }
  if (h.castTimer < SKILL.castTime) {
    h.mode = 'cast';
    return inCombat;
  }

  const combo = comboOf(h.equipment.weapon);
  const hit = combo.hits[h.combo % combo.hits.length];
  const ranged = hit.shape === 'bolt';
  const stance: Stance = s.tactics.stance;
  const how: ActId = move ?? stance;
  let mode: HeroMode = 'walk';
  let mx = 0;
  let mz = 0;

  if (how === 'dodge' && c.danger) {
    mode = 'dodge';
    [mx, mz] = c.danger;
  } else if (how === 'retreat' && inCombat && f.away < RETREAT_MAX) {
    const a = away(s, alive, 5);
    if (a) {
      mode = 'retreat';
      [mx, mz] = a;
    }
  }
  // Retreat budget: 2.5 s of running, then it has to recover before the next retreat
  f.away = mode === 'retreat' ? f.away + dt : f.away >= RETREAT_MAX ? (f.away + dt >= RETREAT_MAX + RETREAT_PAUSE ? 0 : f.away + dt) : Math.max(0, f.away - dt);
  if (target) {
    const d = dist(target.x, target.z, h.x, h.z);
    const reach = ranged ? hit.range * 0.8 : hit.range * 0.85 + radiusOf(target) * 0.6;
    const inReach = d <= reach;
    h.idle = inReach ? 0 : h.idle + dt;
    h.facing = Math.atan2(target.x - h.x, target.z - h.z);
    if (mode === 'walk') {
      mode = 'fight';
      if (how === 'kite') {
        // Keep the crowd at arm's length: back off in a circle, hit whoever comes close
        const a = away(s, alive, ranged ? 4 : 2.1);
        const crowd = within(s, alive, ranged ? 4 : 2.1).length;
        if (a && crowd >= (ranged ? 1 : 2)) {
          const side = Math.floor(s.time / 7) % 2 ? 1 : -1;
          const vx = a[0] * 0.75 + a[1] * 0.65 * side;
          const vz = a[1] * 0.75 - a[0] * 0.65 * side;
          const l = Math.hypot(vx, vz);
          mode = 'kite';
          mx = vx / l;
          mz = vz / l;
        }
      }
      const chase = how !== 'hold' || target.role === 'ranged' || target.role === 'caster' || !!target.boss || h.idle > 2.5;
      if (mode === 'fight' && !inReach && d > 0.01) {
        if (chase) {
          mx = (target.x - h.x) / d;
          mz = (target.z - h.z) / d;
        } else mode = 'hold';
      }
    }
    if (inReach && mode !== 'retreat') {
      h.engaged = true;
      if (h.attackTimer >= hit.time / stats.attackSpeed) swing(s, target, stats, events);
    }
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
    if (!target || mode === 'retreat') h.facing = Math.atan2(mx, mz);
  }
  if (h.iframe <= 0) bodyBlock(s, alive);
  h.mode = mode;
  return inCombat;
}
