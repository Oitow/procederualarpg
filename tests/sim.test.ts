import { describe, expect, test } from 'vitest';
import { BAG_SIZE, command, createGame, heroStats, mitigate, simulate, stageLevel, step, zoneDef, type GameEvent, type GameState } from '../src/sim/sim';
import { BALANCE, STAGE, ZONES } from '../src/sim/data';
import { BASES, MODS, SLOTS, SLOT_NAMES, gearStats, makeItem, namedMods, slotsFor } from '../src/sim/items';
import { appearance } from '../src/sim/looks';

describe('simulation', () => {
  test('is deterministic for a seed', () => {
    const a = createGame(42, { autoEquip: true });
    const b = createGame(42, { autoEquip: true });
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
    expect(s.bestDanger).toBeGreaterThanOrEqual(6);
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
      const a = createGame(seed, { loot: true, autoEquip: true });
      const b = createGame(seed, { loot: false });
      simulate(a, 3600);
      simulate(b, 3600);
      with_ += a.bestDanger;
      without += b.bestDanger;
      expect(Object.keys(a.hero.equipment).length).toBeGreaterThanOrEqual(10);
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

  test('death in a stage sends the hero one stage back', () => {
    const s = createGame(5);
    s.stage = 3;
    s.danger = 30; // hopeless monsters
    let died = false;
    for (let i = 0; i < 20 * 60 && !died; i++) died = step(s).some((e) => e.kind === 'death');
    expect(died).toBe(true);
    simulate(s, BALANCE.hero.respawnTime + 0.1);
    expect(s.hero.respawn).toBe(0);
    expect(s.hero.life).toBe(heroStats(s.hero.level, s.hero.equipment).maxLife);
    expect(s.stage).toBe(2);
    expect(s.danger).toBe(stageLevel(0, 2));
  });

  test('armour mitigates more against small hits', () => {
    expect(mitigate(10, 0)).toBe(10);
    expect(1 - mitigate(5, 10) / 5).toBeGreaterThan(1 - mitigate(50, 10) / 50);
  });
});

describe('stages and bosses', () => {
  /** Run until an event of `kind` shows up (or the time runs out). */
  const until = (s: GameState, kind: GameEvent['kind'], sec = 600): GameEvent[] => {
    for (let i = 0; i < sec * 20; i++) {
      const ev = step(s);
      if (ev.some((e) => e.kind === kind)) return ev;
    }
    return [];
  };
  /** Make the hero strong enough to win anything (tests of the flow, not of balance). */
  const godMode = (s: GameState) => {
    s.hero.level = 60;
    s.hero.life = heroStats(60, s.hero.equipment).maxLife;
  };

  test('stages advance every STAGE.kills kills and raise the monster level', () => {
    const s = createGame(8);
    expect([s.zone, s.stage, s.danger]).toEqual([0, 1, 1]);
    const ev = until(s, 'stage');
    expect(ev.some((e) => e.kind === 'stage' && e.stage === 2)).toBe(true);
    expect(s.kills).toBeGreaterThanOrEqual(STAGE.kills);
    expect(s.danger).toBe(stageLevel(0, 2));
    expect(zoneDef(0).biome).toBe('pines');
    expect(ZONES.map((z) => z.biome)).toEqual(['pines', 'deadwood', 'ruins', 'swamp']);
  });

  test('the boss appears after the last stage; beating it opens the next biome', () => {
    const s = createGame(9, { autoEquip: true });
    godMode(s);
    s.stage = STAGE.perZone;
    s.stageKills = STAGE.kills - 1;
    const ev = until(s, 'boss');
    const boss = ev.find((e) => e.kind === 'boss');
    expect(boss).toMatchObject({ kind: 'boss', name: ZONES[0].boss.name, zone: 0 });
    const e = s.enemies.find((x) => x.boss)!;
    expect(e.maxLife).toBeGreaterThan(5 * s.enemies.filter((x) => !x.boss)[0]?.maxLife || 100);
    expect(s.danger).toBe(stageLevel(0, STAGE.perZone) + 1);
    const log = s.log.length;
    const down = until(s, 'bossDown', 300);
    expect(down.some((x) => x.kind === 'zone' && x.zone === 1 && x.biome === 'deadwood')).toBe(true);
    expect([s.zone, s.stage, s.bossesKilled, s.bossId]).toEqual([1, 1, 1, 0]);
    expect(s.zoneX[1]).toBeGreaterThan(s.hero.x);
    expect(s.danger).toBe(stageLevel(1, 1));
    // Boss loot: rare or better
    const drops = down.filter((x) => x.kind === 'loot');
    expect(drops.length).toBe(2);
    for (const d of drops) if (d.kind === 'loot') expect(d.item.rarity).toBeGreaterThanOrEqual(2);
    expect(s.log.length).toBeGreaterThan(log);
  });

  test('bosses use special attacks', () => {
    const s = createGame(10);
    godMode(s);
    s.zone = 1; // Morgrath: summon + slam
    s.stage = STAGE.perZone + 1;
    s.danger = stageLevel(1, s.stage);
    s.travel = 99;
    expect(until(s, 'boss', 5).length).toBeGreaterThan(0);
    const boss = s.enemies.find((e) => e.boss)!;
    boss.life = boss.maxLife = 1e9;
    const seen = new Set<string>();
    for (let i = 0; i < 20 * 40; i++) for (const e of step(s)) if (e.kind === 'bossSkill' || e.kind === 'slam') seen.add(e.kind === 'slam' ? 'slam!' : e.skill);
    expect([...seen].sort()).toEqual(['slam', 'slam!', 'summon']);
  });

  test('defeat at the boss: back to the last stage, no boss until it is cleared again', () => {
    const s = createGame(11);
    s.stage = STAGE.perZone + 1;
    s.danger = 40; // hopeless
    s.travel = 99;
    expect(until(s, 'death').length).toBeGreaterThan(0);
    simulate(s, BALANCE.hero.respawnTime + 0.1);
    expect(s.stage).toBe(STAGE.perZone);
    expect(s.bossId).toBe(0);
    expect(s.enemies.some((e) => e.boss)).toBe(false);
  });

  test('"Boss automatisch angreifen" off: the last stage is farmed again', () => {
    const s = createGame(12);
    godMode(s);
    command(s, { kind: 'autoBoss', on: false });
    s.stage = STAGE.perZone;
    s.stageKills = STAGE.kills - 1;
    simulate(s, 120);
    expect(s.stage).toBe(STAGE.perZone);
    expect(s.bossesKilled).toBe(0);
    expect(s.enemies.some((e) => e.boss)).toBe(false);
    command(s, { kind: 'autoBoss', on: true });
    expect(until(s, 'boss', 300).length).toBeGreaterThan(0);
  });

  test('boss runs are deterministic and survive a JSON round trip', () => {
    const a = createGame(13, { autoEquip: true });
    simulate(a, 400);
    expect(a.bossesKilled + a.deaths).toBeGreaterThan(0);
    const b = JSON.parse(JSON.stringify(a)) as GameState;
    simulate(a, 300);
    simulate(b, 300);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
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

  test('13 slots with German names; every item slot has base types', () => {
    expect(SLOTS.length).toBe(13);
    expect(SLOTS.map((x) => SLOT_NAMES[x])).toEqual(['Kopf', 'Hals', 'Ohrringe', 'Ring 1', 'Ring 2', 'Oberkörper', 'Umhang', 'Handschuhe', 'Hose', 'Schuhe', 'Waffe', 'Nebenhand', 'Aura']);
    for (const slot of SLOTS) expect(BASES.some((b) => slotsFor(b.slot).includes(slot))).toBe(true);
    expect(BASES.find((b) => b.id === 'wizard')?.name).toBe('Spitzer Zauberhut');
    const s = { rng: 3, nextId: 1 };
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) seen.add(makeItem(s, 30).slot);
    expect(seen.size).toBe(12);
  });
});

describe('manual equipment', () => {
  const withBag = (seed = 9) => {
    const s = createGame(seed);
    const g = { rng: 77, nextId: s.nextId };
    s.bag.push(makeItem(g, 8, { base: 'wizard', rarity: 1 }), makeItem(g, 8, { base: 'ring', rarity: 2 }), makeItem(g, 8, { base: 'ring', rarity: 1 }));
    s.bag.push(makeItem(g, 8, { base: 'staff', rarity: 1 }), makeItem(g, 8, { base: 'round', rarity: 1 }), makeItem(g, 8, { base: 'ember', rarity: 0 }));
    s.nextId = g.nextId;
    return s;
  };

  test('drops go into the bag by default, auto-equip only as an option', () => {
    const s = createGame(1);
    simulate(s, 600);
    expect(s.autoEquip).toBe(false);
    expect(s.bag.length).toBeGreaterThan(3);
    expect(Object.keys(s.hero.equipment).sort()).toEqual(['cloak', 'weapon']);
    const a = createGame(1, { autoEquip: true });
    simulate(a, 600);
    expect(a.bag.length).toBe(0);
    expect(Object.keys(a.hero.equipment).length).toBeGreaterThan(4);
  });

  test('equip, unequip and salvage are commands; rings fit both ring slots', () => {
    const s = withBag();
    const [hat, ringA, ringB] = s.bag;
    command(s, { kind: 'equip', id: hat.id });
    expect(s.hero.equipment.head?.id).toBe(hat.id);
    expect(s.bag.some((x) => x.id === hat.id)).toBe(false);
    command(s, { kind: 'equip', id: ringA.id });
    command(s, { kind: 'equip', id: ringB.id });
    expect(s.hero.equipment.ring1?.id).toBe(ringA.id);
    expect(s.hero.equipment.ring2?.id).toBe(ringB.id);
    command(s, { kind: 'equip', id: s.bag[0].id, slot: 'ring2' }); // not a ring → ignored slot hint
    const ev = command(s, { kind: 'unequip', slot: 'head' });
    expect(ev[0]).toMatchObject({ kind: 'equip', slot: 'head' });
    expect(s.hero.equipment.head).toBeUndefined();
    const gold = s.gold;
    const n = s.bag.length;
    command(s, { kind: 'salvage', id: hat.id });
    expect(s.bag.length).toBe(n - 1);
    expect(s.gold).toBeGreaterThan(gold);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  test('a two-handed weapon pushes the offhand into the bag and back', () => {
    const s = withBag();
    const staff = s.bag.find((x) => x.base === 'staff')!;
    const shield = s.bag.find((x) => x.base === 'round')!;
    command(s, { kind: 'equip', id: shield.id });
    expect(s.hero.equipment.offhand?.id).toBe(shield.id);
    command(s, { kind: 'equip', id: staff.id });
    expect(s.hero.equipment.weapon?.id).toBe(staff.id);
    expect(s.hero.equipment.offhand).toBeUndefined();
    expect(s.bag.some((x) => x.id === shield.id)).toBe(true);
    command(s, { kind: 'equip', id: shield.id });
    expect(s.hero.equipment.offhand?.id).toBe(shield.id);
    expect(s.hero.equipment.weapon).toBeUndefined();
    expect(s.bag.some((x) => x.id === staff.id)).toBe(true);
  });

  test('full bag: the weakest of bag + drop is salvaged automatically', () => {
    const s = createGame(2);
    const g = { rng: 5, nextId: 10000 };
    while (s.bag.length < BAG_SIZE) s.bag.push(makeItem(g, 1, { base: 'cap', rarity: 0, tier: 0 }));
    const gold = s.gold;
    let loot: GameEvent[] = [];
    for (let i = 0; i < 20 * 600 && !loot.length; i++) loot = step(s).filter((e) => e.kind === 'loot');
    expect(loot.length).toBeGreaterThan(0);
    expect(s.bag.length).toBe(BAG_SIZE);
    const e = loot[0] as Extract<GameEvent, { kind: 'loot' }>;
    expect(e.action === 'salvaged' || !!e.scrapped).toBe(true);
    expect(s.gold).toBeGreaterThan(gold);
  });

  test('"Schlechteres zerlegen" keeps upgrades and uniques', () => {
    const s = withBag();
    const g = { rng: 8, nextId: 20000 };
    s.bag.push(makeItem(g, 1, { base: 'cap', rarity: 0, tier: 0 }), makeItem(g, 9, { rarity: 3 }));
    command(s, { kind: 'equip', id: s.bag.find((x) => x.base === 'wizard')!.id });
    command(s, { kind: 'equip', id: s.bag.find((x) => x.base === 'cap')!.id, slot: 'head' });
    // the cap replaced the better hat: the hat is an upgrade again, the cap is not
    command(s, { kind: 'salvageWorse' });
    expect(s.bag.some((x) => x.base === 'wizard')).toBe(true);
    expect(s.bag.some((x) => x.rarity === 3)).toBe(true);
  });

  test('commands keep the run deterministic', () => {
    const run = () => {
      const s = createGame(21);
      for (let k = 0; k < 6; k++) {
        simulate(s, 120);
        for (const it of [...s.bag]) command(s, { kind: 'equip', id: it.id });
        command(s, { kind: 'salvageWorse' });
      }
      return JSON.stringify(s);
    };
    expect(run()).toBe(run());
  });
});

describe('procedural looks', () => {
  test('same item seed → same modifiers and appearance', () => {
    const roll = () => {
      const s = { rng: 1234, nextId: 1 };
      return Array.from({ length: 60 }, (_, i) => makeItem(s, 5 + (i % 25), { rarity: (i % 3) as 0 | 1 | 2 }));
    };
    const a = roll();
    const b = roll();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a.map(appearance))).toBe(JSON.stringify(b.map(appearance)));
    expect(a.some((it) => it.mods?.length)).toBe(true);
  });

  test('looks never touch the game rng (balance unchanged)', () => {
    const a = { rng: 99, nextId: 1 };
    const b = { rng: 99, nextId: 1 };
    makeItem(a, 12, { base: 'robe', rarity: 1 });
    makeItem(b, 12, { base: 'robe', rarity: 1, mods: ['holes', 'tattered'] });
    expect(a.rng).toBe(b.rng);
  });

  test('names carry the modifier words; modifiers fit the material', () => {
    const s = { rng: 4321, nextId: 1 };
    let named = 0;
    for (let i = 0; i < 800; i++) {
      const it = makeItem(s, 1 + (i % 40), { rarity: (i % 3) as 0 | 1 | 2 });
      const b = BASES.find((x) => x.id === it.base)!;
      for (const m of it.mods ?? []) expect(MODS[m].kinds).toContain(b.kind);
      const words = namedMods(it).map((m) => MODS[m].word.toLowerCase());
      if (!words.length) continue;
      named++;
      const lower = it.name.toLowerCase();
      expect(lower).toContain(words[0]);
      if (it.rarity === 0) for (const w of words.slice(0, 2)) expect(lower).toContain(w);
      expect(it.name).toMatch(/^[A-ZÄÖÜ][\wäöüßÄÖÜ -]+$/);
    }
    expect(named).toBeGreaterThan(100);
    const g = { rng: 1, nextId: 1 };
    expect(makeItem(g, 10, { base: 'wizard', mods: ['holes'] }).name).toBe('Löchriger Spitzer Zauberhut');
    expect(makeItem(g, 10, { base: 'rag', mods: ['tattered', 'holes'] }).name).toBe('Löchriger Fetzenumhang');
    expect(makeItem(g, 10, { base: 'helm', tier: 0 }).mods).toContain('rust');
  });

  test('appearance follows the modifiers; uniques have signature looks', () => {
    const g = { rng: 2, nextId: 1 };
    const holey = appearance(makeItem(g, 10, { base: 'travel', mods: ['holes', 'tattered'] }));
    expect(holey.holes.length).toBeGreaterThanOrEqual(3);
    expect(holey.tatter).toBeGreaterThan(0.2);
    const dented = appearance(makeItem(g, 10, { base: 'helm', mods: ['rust', 'dented'] }));
    expect(dented.rust).toBeGreaterThan(0.4);
    expect(dented.dent).toBeGreaterThan(0.02);
    expect(dented.holes.length).toBe(0);
    const plain = appearance(makeItem(g, 10, { base: 'robe', mods: [] }));
    expect(plain.holes.length + plain.tatter + plain.rust + plain.spikes).toBe(0);
    for (let i = 0; i < 30; i++) {
      const u = makeItem(g, 30, { rarity: 3 });
      expect(u.mods?.length).toBeGreaterThan(0);
    }
  });
});
