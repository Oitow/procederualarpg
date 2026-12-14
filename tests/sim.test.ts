import { describe, expect, test } from 'vitest';
import { createGame, heroStats, mitigate, simulate, step, type GameEvent } from '../src/sim/sim';
import { BALANCE } from '../src/sim/data';
import { gearStats, makeItem } from '../src/sim/items';

describe('simulation', () => {
  test('is deterministic for a seed', () => {
    const a = createGame(42);
    const b = createGame(42);
    simulate(a, 300);
    simulate(b, 300);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  test('state survives a JSON round trip mid-run', () => {
    const a = createGame(7);
    simulate(a, 120);
    const b = JSON.parse(JSON.stringify(a));
    simulate(a, 120);
    simulate(b, 120);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  test('hero progresses: levels, kills and gold after 10 minutes', () => {
    const s = createGame(1);
    simulate(s, 600);
    expect(s.hero.level).toBeGreaterThanOrEqual(8);
    expect(s.bestDanger).toBeGreaterThanOrEqual(8);
    expect(s.kills).toBeGreaterThan(120);
    expect(s.gold).toBeGreaterThan(0);
  });

  test('packs come from all sides and surround the hero', () => {
    const s = createGame(11);
    let spawned = false;
    for (let i = 0; i < 400 && !spawned; i++) spawned = step(s).some((e) => e.kind === 'spawn');
    expect(spawned).toBe(true);
    const h = s.hero;
    const angles = s.enemies.map((e) => Math.atan2(e.x - h.x, e.z - h.z));
    const spread = Math.max(...angles) - Math.min(...angles);
    expect(s.enemies.length).toBeGreaterThanOrEqual(2);
    expect(spread).toBeGreaterThan(1.5);
    for (const e of s.enemies) expect(Math.hypot(e.x - h.x, e.z - h.z)).toBeGreaterThan(5);
  });

  test('without loot: first minutes are safe, the wall arrives around danger 12', () => {
    const s = createGame(3, { loot: false });
    simulate(s, 180);
    expect(s.deaths).toBe(0);
    simulate(s, 3420);
    expect(s.deaths).toBeGreaterThan(0);
    expect(s.bestDanger).toBeGreaterThanOrEqual(10);
    expect(s.bestDanger).toBeLessThanOrEqual(17);
  });

  test('loot breaks the wall', () => {
    let with_ = 0;
    let without = 0;
    for (const seed of [1, 2, 3]) {
      const a = createGame(seed, { loot: true });
      const b = createGame(seed, { loot: false });
      simulate(a, 3600);
      simulate(b, 3600);
      with_ += a.bestDanger;
      without += b.bestDanger;
      expect(Object.keys(a.hero.equipment).length).toBeGreaterThanOrEqual(5);
    }
    expect(with_ / 3).toBeGreaterThan(without / 3 + 5);
  });

  test('spells: meteor unlocks, impacts later and damages a group', () => {
    const s = createGame(4);
    s.hero.level = 6;
    const seen: GameEvent[] = [];
    for (let i = 0; i < 20 * 90; i++) seen.push(...step(s));
    const casts = seen.filter((e) => e.kind === 'cast');
    expect(casts.some((e) => e.kind === 'cast' && e.spell === 'meteor')).toBe(true);
    expect(seen.some((e) => e.kind === 'impact' && e.spell === 'meteor')).toBe(true);
    expect(seen.some((e) => e.kind === 'hit' && e.spell === 'meteor')).toBe(true);
  });

  test('death respawns the hero one step back in danger', () => {
    const s = createGame(5);
    s.danger = 30; // hopeless
    let died = false;
    for (let i = 0; i < 20 * 60 && !died; i++) died = step(s).some((e) => e.kind === 'death');
    expect(died).toBe(true);
    simulate(s, BALANCE.hero.respawnTime + 0.1);
    expect(s.hero.respawn).toBe(0);
    expect(s.hero.life).toBe(heroStats(s.hero.level, s.hero.equipment).maxLife);
    expect(s.danger).toBe(30 - BALANCE.world.dangerLossOnDeath);
  });

  test('armour mitigates more against small hits', () => {
    expect(mitigate(10, 0)).toBe(10);
    expect(1 - mitigate(5, 10) / 5).toBeGreaterThan(1 - mitigate(50, 10) / 50);
  });
});

describe('items', () => {
  test('generation is deterministic and named in German', () => {
    const roll = () => {
      const s = { rng: 99, nextId: 1 };
      return [0, 1, 2, 3].map((r) => makeItem(s, 14, { rarity: r as 0 | 1 | 2 | 3 }));
    };
    const a = roll();
    expect(JSON.stringify(a)).toBe(JSON.stringify(roll()));
    expect(a[0].affixes.length).toBe(0);
    expect(a[1].affixes.length).toBeGreaterThanOrEqual(1);
    expect(a[1].affixes.length).toBeLessThanOrEqual(2);
    expect(a[2].affixes.length).toBeGreaterThanOrEqual(3);
    expect(a[2].name).toContain('-');
    for (const it of a) expect(it.name).toMatch(/^[A-ZÄÖÜ][\wäöüßÄÖÜ -]+$/);
  });

  test('starter weapon is a rusty blade', () => {
    const s = createGame(1);
    expect(s.hero.equipment.weapon?.name).toBe('Rostige Klinge');
  });

  test('item level scales stats; two-handed staff ignores the shield', () => {
    const s = { rng: 5, nextId: 1 };
    const low = makeItem(s, 2, { base: 'axe' });
    const high = makeItem(s, 30, { base: 'axe' });
    expect(high.dmg![1]).toBeGreaterThan(low.dmg![1] * 3);
    const shield = makeItem(s, 10, { base: 'round' });
    const sword = makeItem(s, 10, { base: 'sword' });
    const staff = makeItem(s, 10, { base: 'staff' });
    expect(gearStats({ weapon: sword, offhand: shield }).armourImplicit).toBe(shield.armour);
    expect(gearStats({ weapon: staff, offhand: shield }).armourImplicit).toBe(0);
  });
});
