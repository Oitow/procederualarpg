import { describe, expect, test } from 'vitest';
import { createGame, heroStats, mitigate, simulate, step } from '../src/sim/sim';
import { BALANCE } from '../src/sim/data';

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
    expect(s.hero.level).toBeGreaterThanOrEqual(6);
    expect(s.bestDanger).toBeGreaterThanOrEqual(6);
    expect(s.kills).toBeGreaterThan(80);
    expect(s.gold).toBeGreaterThan(0);
  });

  test('first minutes are safe, but the wall arrives (loot needed later)', () => {
    const s = createGame(3);
    simulate(s, 180);
    expect(s.deaths).toBe(0);
    simulate(s, 3420);
    expect(s.deaths).toBeGreaterThan(0);
    expect(s.bestDanger).toBeLessThan(25);
  });

  test('death respawns the hero one step back in danger', () => {
    const s = createGame(5);
    s.danger = 30; // hopeless
    let died = false;
    for (let i = 0; i < 20 * 60 && !died; i++) died = step(s).some((e) => e.kind === 'death');
    expect(died).toBe(true);
    simulate(s, BALANCE.hero.respawnTime + 0.1);
    expect(s.hero.respawn).toBe(0);
    expect(s.hero.life).toBe(heroStats(s.hero.level).maxLife);
    expect(s.danger).toBe(30 - BALANCE.world.dangerLossOnDeath);
  });

  test('armour mitigates more against small hits', () => {
    expect(mitigate(10, 0)).toBe(10);
    expect(mitigate(10, 10) / 10).toBeGreaterThan(mitigate(100, 10) / 100 - 1);
    expect(1 - mitigate(5, 10) / 5).toBeGreaterThan(1 - mitigate(50, 10) / 50);
  });
});
