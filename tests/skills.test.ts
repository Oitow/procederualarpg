import { describe, expect, test } from 'vitest';
import { command, createGame, makeEnemy, simulate, spawnEncounter, step, type Enemy, type GameEvent, type GameState } from '../src/sim/sim';
import { activeSkills, makeItem, type Slot } from '../src/sim/items';
import { BASE_SKILL, SKILLS, type SkillId } from '../src/sim/skills';
import { defaultTactics, type Rule } from '../src/sim/tactics';

const g = { rng: 11, nextId: 90000 };
/** An item of the given base that grants `skill`. */
function giver(base: string, skill?: SkillId) {
  const it = makeItem(g, 20, { base, rarity: 1, tier: 1 });
  if (skill) it.skill = skill;
  else if (!(base in BASE_SKILL)) delete it.skill;
  return it;
}

/** Quiet arena with the given skills on the hero (no spawns). */
function arena(skills: SkillId[], rules?: Rule[], seed = 1): GameState {
  const s = createGame(seed);
  s.hero.x = 0;
  s.hero.z = 0;
  s.hero.level = 20;
  s.hero.life = 1e6;
  s.travel = -1e9;
  const slots: [Slot, string][] = [['gloves', 'gloves'], ['head', 'hood'], ['neck', 'amulet'], ['feet', 'boots']];
  s.hero.equipment = { weapon: giver('sword') };
  skills.forEach((k, i) => (s.hero.equipment[slots[i][0]] = giver(slots[i][1], k)));
  if (rules) s.tactics.rules = rules;
  return s;
}
function put(s: GameState, x: number, z: number, life = 1e6): Enemy {
  const e = makeEnemy(s, 'skeleton', 10, x, z, { age: 5 });
  e.life = e.maxLife = life;
  e.moveSpeed = 0;
  e.attackTimer = -99;
  s.enemies.push(e);
  return e;
}
const casts = (ev: GameEvent[]) => ev.filter((e) => e.kind === 'skill').map((e) => (e as { id: SkillId }).id);
const run = (s: GameState, sec: number) => {
  const ev: GameEvent[] = [];
  for (let i = 0; i < sec * 20; i++) ev.push(...step(s));
  return ev;
};

describe('skills from items', () => {
  test('up to four skills, filled from the worn items in slot order', () => {
    const eq = { weapon: giver('axe', 'whirl'), offhand: giver('round'), aura: giver('ember'), gloves: giver('gloves', 'fan'), head: giver('hood', 'shout'), cloak: giver('travel', 'roll') };
    expect(activeSkills(eq)).toEqual(['whirl', 'bash', 'meteor', 'fan']);
    // A two-handed staff blocks the shield and its skill
    expect(activeSkills({ ...eq, weapon: giver('staff', 'chain') })).toEqual(['chain', 'meteor', 'fan', 'shout']);
    // Duplicates count once
    expect(activeSkills({ gloves: giver('gloves', 'fan'), head: giver('hood', 'fan') })).toEqual(['fan']);
    expect(Object.keys(SKILLS).length).toBe(10);
  });

  test('cooldowns: a skill fires, waits its cooldown, fires again', () => {
    const s = arena(['chain'], [{ on: true, cond: 'always', n: 0, act: 'chain' }]);
    put(s, 4, 0);
    const ev = run(s, SKILLS.chain.cooldown * 2 + 0.5);
    const times: number[] = [];
    let t = 0;
    for (const e of ev) {
      if (e.kind === 'skill') times.push(t);
      if (e.kind === 'chain') expect(e.points.length).toBeGreaterThanOrEqual(2);
      t++;
    }
    expect(times.length).toBe(3);
    expect(s.hero.cd.chain).toBeGreaterThan(0);
  });

  test('chain lightning jumps and shocks; frost nova chills; meteor on a frozen enemy makes steam', () => {
    const s = arena(['chain', 'nova', 'meteor'], [
      { on: true, cond: 'always', n: 0, act: 'nova' },
      { on: true, cond: 'always', n: 0, act: 'meteor' },
      { on: true, cond: 'always', n: 0, act: 'chain' },
    ]);
    const a = put(s, 1.2, 0);
    const b = put(s, 1.4, 1.2);
    put(s, 2.5, -1);
    const ev = run(s, 3);
    expect(casts(ev).slice(0, 3)).toEqual(['nova', 'meteor', 'chain']);
    expect(a.shock > 0 || b.shock > 0).toBe(true);
    expect(ev.some((e) => e.kind === 'steam')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.spell === 'steam')).toBe(true);
  });

  test('dodge roll: i-frames, rolls out of the ring', () => {
    const s = arena(['roll'], [{ on: true, cond: 'surrounded', n: 0, act: 'roll' }]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const e = put(s, Math.sin(a) * 1.1, Math.cos(a) * 1.1);
      e.attackTimer = 0;
    }
    const ev = run(s, 0.3);
    expect(casts(ev)).toContain('roll');
    expect(s.hero.iframe).toBeGreaterThan(0);
    run(s, 0.2);
    expect(Math.hypot(s.hero.x, s.hero.z)).toBeGreaterThan(2);
  });

  test('whirlwind, shield bash, dagger fan, war cry, lifesteal and ice armour all work', () => {
    const s = arena(['whirl', 'bash', 'fan', 'shout']);
    s.hero.equipment.offhand = giver('round');
    s.tactics.rules = (['whirl', 'bash', 'fan', 'shout'] as SkillId[]).map((act) => ({ on: true, cond: 'always', n: 0, act }));
    for (let i = 0; i < 5; i++) put(s, 1 + i * 0.2, (i - 2) * 0.5, 1e6);
    const ev = run(s, 8);
    const used = new Set(casts(ev));
    for (const k of ['whirl', 'bash', 'fan', 'shout']) expect(used.has(k as SkillId)).toBe(true);
    expect(ev.some((e) => e.kind === 'pulse')).toBe(true);
    expect(ev.some((e) => e.kind === 'shoot' && e.shotKind === 'dagger')).toBe(true);

    const t = arena(['leech', 'ice'], [
      { on: true, cond: 'always', n: 0, act: 'ice' },
      { on: true, cond: 'always', n: 0, act: 'leech' },
    ]);
    t.hero.life = 50;
    const foe = put(t, 1.2, 0);
    foe.attackTimer = 0;
    const ev2 = run(t, 2);
    expect(casts(ev2)).toEqual(['ice', 'leech']);
    expect(ev2.some((e) => e.kind === 'heal')).toBe(true);
    expect(t.hero.fx.shieldT).toBeGreaterThan(0);
  });
});

describe('tactics', () => {
  test('rules are read top to bottom: the first matching skill rule wins, disabled rules are skipped', () => {
    const order = (rules: Rule[]) => {
      const s = arena(['chain', 'nova'], rules);
      put(s, 1.5, 0);
      return casts(run(s, 0.2))[0];
    };
    const chain: Rule = { on: true, cond: 'always', n: 0, act: 'chain' };
    const nova: Rule = { on: true, cond: 'always', n: 0, act: 'nova' };
    expect(order([chain, nova])).toBe('chain');
    expect(order([nova, chain])).toBe('nova');
    expect(order([{ ...nova, on: false }, chain])).toBe('chain');
    // A condition that does not hold lets the next rule through
    expect(order([{ on: true, cond: 'crowd', n: 5, act: 'nova' }, chain])).toBe('chain');
    expect(order([{ on: true, cond: 'life', n: 50, act: 'nova' }, chain])).toBe('chain');
  });

  test('movement rules: retreat beats a later rule; stance "hold" waits; "kite" keeps distance', () => {
    const s = arena([], [{ on: true, cond: 'always', n: 0, act: 'retreat' }]);
    put(s, 1.5, 0);
    run(s, 0.5);
    expect(s.hero.mode).toBe('retreat');
    expect(s.hero.x).toBeLessThan(-0.5);

    const h = arena([], []);
    command(h, { kind: 'stance', stance: 'hold' });
    put(h, 4, 0);
    run(h, 1);
    expect(h.hero.mode).toBe('hold');
    expect(Math.abs(h.hero.x)).toBeLessThan(0.1);

    const k = arena([], []);
    command(k, { kind: 'stance', stance: 'kite' });
    const a = put(k, 1.2, 0.3);
    const b = put(k, 1.2, -0.3);
    a.moveSpeed = b.moveSpeed = 0;
    run(k, 0.5);
    expect(k.hero.mode).toBe('kite');
  });

  test('focus rule: shooters first', () => {
    const s = arena([], [{ on: true, cond: 'ranged', n: 0, act: 'focusRanged' }]);
    put(s, 1.5, 0);
    const archer = makeEnemy(s, 'archer', 5, -6, 0, { age: 5 });
    archer.life = archer.maxLife = 1e6;
    s.enemies.push(archer);
    run(s, 0.1);
    expect(s.hero.target).toBe(archer.id);
  });

  test('rules change only through validated commands and survive JSON', () => {
    const s = createGame(3);
    const n = s.tactics.rules.length;
    command(s, { kind: 'tacticAdd' });
    expect(s.tactics.rules.length).toBe(n + 1);
    command(s, { kind: 'tactic', index: n, rule: { on: true, cond: 'crowd', n: 6, act: 'whirl' } });
    expect(s.tactics.rules[n]).toEqual({ on: true, cond: 'crowd', n: 6, act: 'whirl' });
    expect(command(s, { kind: 'tactic', index: n, rule: { on: true, cond: 'nope' as 'always', n: 0, act: 'whirl' } })[0].kind).toBe('refused');
    command(s, { kind: 'tacticMove', index: n, dir: -1 });
    expect(s.tactics.rules[n - 1].act).toBe('whirl');
    command(s, { kind: 'tacticDel', index: n - 1 });
    expect(s.tactics.rules.length).toBe(n);
    command(s, { kind: 'stance', stance: 'kite' });
    expect(s.tactics.stance).toBe('kite');
    command(s, { kind: 'tacticReset' });
    expect(s.tactics).toEqual(defaultTactics());
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('hordes vs builds', () => {
  /** Life lost against the same horde: plain dagger vs axe with whirlwind + frost nova. */
  const lost = (weapon: string, skills: SkillId[]) => {
    const s = arena(skills, defaultTactics().rules, 31);
    s.hero.equipment.weapon = giver(weapon);
    s.hero.level = 12;
    s.danger = 14;
    spawnEncounter(s, [], 'swarm');
    let t = 0;
    let lost = 0;
    while (s.enemies.some((e) => e.dead === 0) && t < 60) {
      s.hero.life = 1e6; // never dies: measure the damage taken
      for (const e of step(s)) if (e.kind === 'hit' && e.target === 'hero') lost += e.amount;
      t += 0.05;
    }
    return { lost, t };
  };
  test('a horde overruns a single-target build but not an AoE build', () => {
    const single = lost('dagger', []);
    const aoe = lost('axe', ['whirl', 'nova']);
    expect(single.lost).toBeGreaterThan(aoe.lost * 2);
    expect(single.t).toBeGreaterThan(aoe.t);
  });

  test('auto-equip fills skill slots', () => {
    const s = createGame(2, { autoEquip: true });
    simulate(s, 1500);
    expect(activeSkills(s.hero.equipment).length).toBeGreaterThanOrEqual(2);
  }, 30000);
});
