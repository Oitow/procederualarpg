import { describe, expect, test } from 'vitest';
import { addShot, createGame, makeEnemy, simulate, spawnEncounter, step, type Enemy, type GameEvent, type GameState } from '../src/sim/sim';
import { makeItem } from '../src/sim/items';

/** A quiet arena: no spawns, the hero stands at the origin facing +x. */
function arena(weapon = 'sword', seed = 1): GameState {
  const s = createGame(seed);
  s.hero.x = 0;
  s.hero.z = 0;
  s.hero.level = 20;
  s.hero.life = 1e6;
  s.travel = -1e9;
  delete s.hero.equipment.cloak;
  const g = { rng: 3, nextId: 5000 };
  s.hero.equipment.weapon = makeItem(g, 20, { base: weapon, rarity: 0, tier: 1 });
  delete s.hero.equipment.weapon.skill;
  return s;
}
function put(s: GameState, x: number, z: number, type: Enemy['type'] = 'skeleton'): Enemy {
  const e = makeEnemy(s, type, 1, x, z, { age: 5 });
  e.life = e.maxLife = 1e6;
  e.attackTimer = -99;
  e.moveSpeed = 0;
  s.enemies.push(e);
  return e;
}
const hitIds = (ev: GameEvent[]) => new Set(ev.filter((e) => e.kind === 'hit' && e.target !== 'hero').map((e) => (e as { target: number }).target));

describe('weapon combos', () => {
  test('sword: two cone slashes hit only in front, the third is a wide cleave', () => {
    const s = arena('sword');
    const front = put(s, 1.2, 0);
    const side = put(s, 0.4, 1.2);
    const back = put(s, -1.3, 0);
    s.hero.attackTimer = 9;
    const ev1 = step(s);
    const first = hitIds(ev1);
    expect(first.has(front.id)).toBe(true);
    expect(first.has(back.id)).toBe(false);
    expect(first.has(side.id)).toBe(false);
    expect(ev1.find((e) => e.kind === 'attack')).toMatchObject({ shape: 'cone', hit: 0, last: false });
    // Skip to the finisher
    s.hero.combo = 2;
    s.hero.comboIdle = 0;
    s.hero.attackTimer = 9;
    const ev3 = step(s);
    const third = hitIds(ev3);
    expect(third.has(front.id) && third.has(side.id)).toBe(true);
    expect(third.has(back.id)).toBe(false);
    expect(ev3.find((e) => e.kind === 'attack')).toMatchObject({ last: true, n: 2 });
  });

  test('axe: the third strike is a spin that hits all around', () => {
    const s = arena('axe');
    const a = put(s, 1.2, 0);
    const b = put(s, -1.2, 0.3);
    const c = put(s, 0, -1.3);
    s.hero.combo = 2;
    s.hero.comboIdle = 0;
    s.hero.attackTimer = 9;
    const ids = hitIds(step(s));
    expect([a, b, c].every((e) => ids.has(e.id))).toBe(true);
  });

  test('mace: the slam stuns and knocks back; dagger dashes through; staff bolts pierce', () => {
    const s = arena('mace');
    const a = put(s, 1.3, 0);
    a.moveSpeed = 1;
    s.hero.combo = 1;
    s.hero.comboIdle = 0;
    s.hero.attackTimer = 9;
    step(s);
    expect(a.stun).toBeGreaterThan(0.3);
    const x0 = a.x;
    step(s);
    expect(a.x).toBeGreaterThan(x0);

    const d = arena('dagger');
    const t = put(d, 1.4, 0);
    d.hero.combo = 2;
    d.hero.comboIdle = 0;
    d.hero.attackTimer = 9;
    expect(hitIds(step(d)).has(t.id)).toBe(true);
    expect(d.hero.x).toBeGreaterThan(t.x); // came out the other side

    const st = arena('staff');
    const row = [put(st, 3, 0), put(st, 4, 0.1), put(st, 5, -0.1)];
    st.hero.attackTimer = 9;
    const ev: GameEvent[] = [];
    for (let i = 0; i < 20; i++) ev.push(...step(st));
    expect(ev.some((e) => e.kind === 'shoot' && e.hero)).toBe(true);
    const ids = hitIds(ev);
    expect(row.filter((e) => ids.has(e.id)).length).toBeGreaterThanOrEqual(3);
  });
});

describe('hordes and monster roles', () => {
  test('a swarm streams in from outside the screen and surrounds the hero', () => {
    const s = createGame(17);
    s.danger = 10;
    s.hero.level = 30;
    s.hero.life = 1e6;
    const ev: GameEvent[] = [];
    spawnEncounter(s, ev, 'swarm');
    const enc = ev.find((e) => e.kind === 'encounter');
    expect(enc).toMatchObject({ type: 'swarm' });
    const swarm = s.enemies.filter((e) => e.swarm);
    expect(swarm.length).toBeGreaterThanOrEqual(15);
    expect(swarm.length).toBeLessThanOrEqual(40);
    const h = s.hero;
    for (const e of swarm) expect(Math.hypot(e.x - h.x, e.z - h.z)).toBeGreaterThan(9);
    for (const e of swarm) e.life = e.maxLife = 1e6;
    simulate(s, 8);
    const near = s.enemies.filter((e) => Math.hypot(e.x - h.x, e.z - h.z) < 2.2);
    expect(near.length).toBeGreaterThanOrEqual(8);
    // Surrounded: monsters in every quarter around the hero
    const quarters = new Set(near.map((e) => Math.floor(((Math.atan2(e.x - h.x, e.z - h.z) + Math.PI) / (Math.PI * 2)) * 4) % 4));
    expect(quarters.size).toBe(4);
  });

  test('every encounter type spawns; horde members count less for the stage', () => {
    for (const type of ['pack', 'swarm', 'elite', 'ranged', 'chargers', 'mixed'] as const) {
      const s = createGame(3);
      s.danger = 12;
      const ev: GameEvent[] = [];
      spawnEncounter(s, ev, type);
      expect(s.enemies.length).toBeGreaterThan(1);
      if (type === 'elite') expect(s.enemies.some((e) => e.champion && e.affix)).toBe(true);
      if (type === 'ranged') expect(s.enemies.some((e) => e.role === 'ranged' || e.role === 'caster')).toBe(true);
      if (type === 'chargers') expect(s.enemies.every((e) => e.role === 'charger')).toBe(true);
    }
    const s = createGame(4);
    spawnEncounter(s, [], 'swarm');
    expect(s.enemies[0].worth).toBeLessThan(0.5);
  });

  test('archers keep their distance and shoot arrows; wolves leap', () => {
    const s = arena('sword', 5);
    s.hero.equipment.weapon = undefined;
    const a = makeEnemy(s, 'archer', 5, 3, 0, { age: 5 });
    a.life = a.maxLife = 1e6;
    s.enemies.push(a);
    const ev: GameEvent[] = [];
    for (let i = 0; i < 10; i++) ev.push(...step(s));
    expect(a.x).toBeGreaterThan(3.2); // backs off
    for (let i = 0; i < 20 * 6; i++) ev.push(...step(s));
    expect(ev.some((e) => e.kind === 'shoot' && !e.hero)).toBe(true);

    const w = arena('sword', 6);
    const wolf = makeEnemy(w, 'wolf', 5, 5, 0, { age: 5 });
    wolf.cd = 0;
    w.enemies.push(wolf);
    const ev2: GameEvent[] = [];
    for (let i = 0; i < 20 * 2; i++) ev2.push(...step(w));
    expect(ev2.some((e) => e.kind === 'leap')).toBe(true);
  });

  test('the hero sidesteps an arrow he sees coming; a point-blank arrow hits', () => {
    const shoot = (from: number) => {
      const s = arena('sword', 7);
      s.enemies = [];
      s.hero.life = 100;
      // Arrow from the side, aimed at the hero
      addShot(s, { hero: false, kind: 'arrow', x: 0, z: from, dx: 0, dz: -1, speed: 8, t: 2, damage: 30, r: 0.28, pierce: 0, crit: false, from: 0, knock: 0 }, []);
      let dodged = false;
      let hit = false;
      for (let i = 0; i < 30; i++) {
        hit ||= step(s).some((e) => e.kind === 'hit' && e.target === 'hero');
        dodged ||= s.hero.mode === 'dodge';
      }
      return { hit, dodged };
    };
    const far = shoot(6);
    expect(far.dodged).toBe(true);
    expect(far.hit).toBe(false);
    expect(shoot(0.5).hit).toBe(true);
  });

  test('the hero steps out of telegraphed ground fire', () => {
    const s = arena('sword', 8);
    s.hero.life = 100;
    const c = makeEnemy(s, 'cultist', 5, 6, 0, { age: 5 });
    c.life = c.maxLife = 1e6;
    c.attackTimer = 99;
    s.enemies.push(c);
    let fired = false;
    let hurt = false;
    for (let i = 0; i < 20 * 3; i++) {
      for (const e of step(s)) {
        if (e.kind === 'hazard') fired = true;
        if (e.kind === 'hit' && e.target === 'hero') hurt = true;
      }
    }
    expect(fired).toBe(true);
    expect(hurt).toBe(false);
  });

  test('encounter runs stay deterministic through a JSON round trip', () => {
    const a = createGame(23, { autoEquip: true });
    simulate(a, 500);
    const b = JSON.parse(JSON.stringify(a)) as GameState;
    simulate(a, 200);
    simulate(b, 200);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
