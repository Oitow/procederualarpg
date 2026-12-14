# CLAUDE.md – project memory

## Vision
Idle / auto-battler ARPG in the spirit of Diablo 2 / Path of Exile. Everything is a simple deterministic
*simulation* (character, world, enemies, items as numbers) on a 2D ground plane, rendered as **isometric 3D pixel
art** with three.js (all procedural: no image/model files). Fully automatic play. The owner writes in German; answer in German. UI text is German.
The old 3D prototype (procedural meshes, three.js) lives on branch `claude/arpg-character-system-nusu0m`.

## Milestones
1. ✅ Combat loop – hero stats, packs from all sides, auto-fight, XP/levels, gold, danger level, death/respawn
2. ✅ Loot – items (rarity incl. a few uniques, base types, material tiers, affixes, German names),
   salvage into gold + shards; visible on the hero. Spells: meteor, frost nova
2b. ✅ Equipment – 13 slots (Kopf, Hals, Ohrringe, Ring 1/2, Oberkörper, Umhang, Handschuhe, Hose, Schuhe, Waffe,
   Nebenhand, Aura), MANUAL equipping from a bag (36) via sim commands, equipment menu; hero ~50–60 art px tall
2c. ✅ Procedural looks – appearance modifiers (Zerlumpt, Löchrig, Geflickt, Rostig, Verbeult, Verkohlt, Vergoldet,
   Stachelig, Runenbesetzt, Juwelenbesetzt, Knochenbesetzt, Frostig, Flammend) in the name and on the model
3. ✅ World – zones (biome cycle, acts) of 5 stages with level + monster pool, boss per biome (slam / summon /
   charge, boss bar, guaranteed rare+ loot), biome change along the road, defeat → back to the last stage,
   toggle „Boss: auto / farmen“ (push vs. farm). Round character models (ellipsoids + capsules)
4. ✅ Kampfsystem (no classes) – weapon combos with hit shapes, up to 4 skills granted by items, Taktik gambits
   („Wenn … dann …“ + stance), encounter types (pack / horde 10–40 / elite affixes / archers / chargers / mixed),
   enemy roles, dodgeable shots + telegraphs, synergies. Concept + open ideas: `docs/kampfsystem.md`
5. Idle – offline progress (`simulate`), prestige
6. Depth – crafting, uniques, elements/resists, elites

## Layout
- `src/sim/` – **pure simulation, no DOM.** `data.ts` = balance numbers, monster table (+ `role`), `ROLES`, `ENCOUNTERS`, `SWARM`, `ELITE` affixes,
  `COMBOS` (weapon → hits: cone/circle/line/bolt), `ZONES` (biome, weighted monster pool + `swarm`/`ranged` lists, `BossDef`: name, shape, multipliers, skills, adds), `STAGE` (5 stages × 12 kills, level =
  1 + zone·6 + stage−1, boss +1), `BOSS` (skill timings, drops) – tune here,
  `items.ts` = slots (`ItemSlot` where an item goes – `ring` fits `ring1`/`ring2` – vs. equipment `Slot`), base types
  (incl. implicit stats for jewellery/auras), materials, affixes, uniques, name generation, `gearStats`, `salvageValue`,
  `skills.ts` = `SKILLS` (10 skills: id, German name, cooldown, mult, radius, colour), `BASE_SKILL` (base type →
  fixed skill), `SKILL_CHANCE` per rarity; `items.ts` `activeSkills(eq)` (≤ 4, slot order, no dupes),
  `tactics.ts` = stances, `CONDS`, actions, `defaultTactics()`, `validRule`; `hero.ts` = hero brain
  (`heroTick`: rules → skill / move / target, `threat()` dodge, combo `swing()` with hit shapes, `cast()`),
  `sim.ts` = `createGame(seed, {loot, autoEquip})`, `step(state)` (fixed 0.05 s tick, returns `GameEvent[]`),
  `simulate(state, sec)`, `command(state, cmd)` (equip / unequip / salvage / salvageWorse / seen / autoBoss / tactic /
  tacticAdd / tacticDel / tacticMove / tacticReset / stance – the menu's only way to change gear and tactics; deterministic, no rng), stage flow: `state.zone/stage/stageKills/bossId/zoneX`
  (`danger` = stage level; `stage = perZone + 1` = boss fight, the boss spawns `BOSS.ahead` m up the road;
  `bossTick` runs slam/summon/charge; boss down → `zoneX[next] = x + 26`, events `stage/boss/bossSkill/slam/
  bossDown/zone`; death → one stage back, at the boss → last stage), `heroStats(level, equipment)`, `power()` + `upgrade()` (score, best slot),
  `withItem()` (two-handed weapon ↔ offhand). Drops go to `state.bag` (36); full bag → the weakest of bag + drop is
  salvaged. `autoEquip: true` (tests, balance, later offline) equips by power instead.
  Item looks: `items.ts` `MODS` / `rollMods` (rolled from the item's own `look` seed – never the game rng, so looks
  can't change balance; tier-0 metal is always rusty, the Fetzenumhang always tattered; uniques have fixed mods),
  `namedMods` (words in the name), `looks.ts` `appearance(item)` = deterministic plain descriptor (holes in (u, v),
  tatter depth, dents, rust, char, patches, decoration counts, element) that the renderer turns into geometry. Positions are (x, z); the hero follows the road
  (`world.ts`: `pathZ(x)`, biomes follow the route of zone borders: `setRoute(state.zoneX)` from the view,
  `zoneAt(x)`, 14 m blend + 12 % noise variety) between fights, packs spawn on a ring around him and surround him (separation).
  Enemies by role in `enemyTick` (swarm ring slots, archers aim → `state.shots`, casters → `state.hazards`
  with warning time, chargers wind up → leap), `spawnEncounter`.
  State is plain JSON (localStorage `gloomvale-idle.save.v5`, `version: 5`; keep compatible or bump `version`).
  `rng.ts` = mulberry32, state in `state.rng` → deterministic. `noise.ts` = hash/value noise (1D + 2D).
- `src/game/` – the renderer (reads state + events only):
  `pixel.ts` low-res colour+depth target + normal pass → nearest upscale, depth outlines, normal creases, grade,
  Bayer dither, quantisation; ortho camera snapped to the texel grid, sub-texel remainder as shader offset.
  Zoom = `setViewSize` (world units per art pixel change, art pixel size stays). Layer 1 = glow/no outline
  (fireflies, flames, particles, slash, rings), layer 2 = props with the dithered "cutout" near the hero
  (own normal pass with the same discard). `project()` maps world → CSS px for the DOM overlay.
  `terrain.ts` streamed 16 m chunks (ground mesh + one merged vertex-coloured props mesh + swamp water),
  `groundHeight(x,z)` incl. craters (everything stands on it), `addCrater` rebuilds affected chunks, light sources.
  `parts.ts` rig/bone/layer system (one merged mesh per bone and layer, one material per rig → cheap hit flash;
  `Layer.ball` = ellipsoid, `Layer.limb` = tapered round-ended capsule (cached `capsule()` templates), `Layer.raw`
  takes pre-built triangles), `models.ts` round rigs (hero, rat, bat, skeleton, ghoul, wolf, bog) + `bossParts`
  (per-zone crown/horns/armour/mushrooms, tint, `BOSS_SCALE` 1.9) + procedural animation (`animate(rig, pose)`;
  `rig.skirts` = robe/hauberk halves that follow the thighs); characters are scaled by `CHAR_SCALE` (1.12),
  `cloth.ts` subdivided gear surfaces: `lathe` (polygon cross-section × profile, u = 0 front, v = 0 hem/edge, `bend`
  for bent tips) and two-sided `sheet` (cloaks) built from cells → per-cell skip/colour, per-vertex displacement,
  `gear.ts` visible equipment per slot (`dress`, standard look per base type; body shells are elliptic lathes
  `boxTube`, `band` = round belt, `skirt` = split skirt), colours by material tier (+ dye per
  item seed) + rarity; `look()` maps `appearance()` onto a `Surface` (cut cells for holes/tatters with pale frayed
  rims and a dark lining behind, noise dents, rust/char/patch colours, gold seams) and `decorate()` adds spikes,
  runes, gems, bones, icicles, embers on the collected surface points (box parts of weapons get stains/bends);
  skeletons reuse it (rusty, dented gear). The aura is a ground ring on `rig.aura` + sparks from `main.ts`,
  frost/flame gear sheds particles,
  `crowd.ts` instanced swarm monsters (one template rig per kind+pose key, `InstancedMesh` per mesh, tint per
  instance; non-champion rat/bat/spider/wolf/bog), `fx.ts` particles via 2 instanced meshes, combo arcs `strike()`,
  projectiles, lightning, steam, shout, blasts/warn rings, meteor, rings, boss `telegraph` (growing red ring) + `slam`, flash light,
  swoosh, `hud.ts` DOM HUD (stage line + auto-boss switch, boss bar, `banner()` for new biome / boss / victory) +
  panel + floating numbers + equipment menu (tabs Held / Tasche / Taktik / Werte, 4-slot skill bar, sticky item card with comparison, upgrade badge),
  `main.ts` loop (interpolation, speed 1×/2×/4×, events → visuals, camera/zoom input, pooled lights, save,
  `syncGear` rebuilds only slots whose item id changed).
- Portrait phone first: full-screen view, compact overlay; equipment menu is a bottom sheet (side sheet in landscape).
- Scale: `pixelSize` 2 (CSS px per art pixel), default zoom 5.6 world units across the short side (8.5 on big
  screens), zoom 3.2–14. Low-res target ≈ 208×460 on a 412×915 phone.

## Commands
- `npm run dev`, `npm test` (Vitest, sim tests incl. balance guards), `npm run typecheck`
- `npm run build:artifact` → `dist-artifact/gloomvale.html` (one page; three.js from jsDelivr via import map)
- Old style probe (folded into the game, source removed): https://claude.ai/artifact/4bFneTkBdxCYu22b9XPRVW
- Live page (claude.ai artifact): https://claude.ai/artifact/GToUtq5u2dV5aZBXWRHb3H (slug 7d371014-211d-40a9-99f4-df0402457cec) — republish `dist-artifact/gloomvale.html` as index.html with that slug.

## Workflow
- Work on the `claude/...` branch; `main` only after the owner approves. Owner tests on the phone (portrait + touch).
- Keep self-testing short (max ~3 checks), be token-efficient.
- Balance check: run `simulate` for 60 min over a few seeds and print level/danger/deaths (see tests/sim.test.ts).
  Targets: no deaths in the first 3 min; without loot (`createGame(seed, {loot:false})`) the wall is around danger
  12–15 after 60 min; with loot ~22–28.
- Visual check: Playwright + Chromium (`--use-gl=angle --use-angle=swiftshader`), Pixel 7 viewport, block Google Fonts,
  route `cdn.jsdelivr.net/npm/three@0.186.1/*` to `node_modules/three/` (no CDN in sandbox). Hooks: `window.game.state`,
  `.fastForward(sec)`, `.zoom(viewSize)`, `.setSpeed(x)`, `.info()` (draw calls/frame, chunks), `.command(cmd)`,
  `.menu(open)`, `.kit(['wizard','goldchain',…], rarity, tier, seed)` (dress the hero), `.loot(n)` (fill the bag),
  `.pose(0.785)` (freeze, face the camera), `.heroScreen()` (hero feet/head in CSS px → height in art px).

## Lessons
- No EffectComposer (rendered black in headless tests) – keep the manual pipeline in `pixel.ts`.
- Merge per bone / per chunk with vertex colours; draw calls ~200–300 per frame incl. shadow + normal passes.
- Flat shading uses derivatives → merged geometry needs no normals; crater edits only touch positions + colours.
- Hills make low spots everywhere: water only where the swamp weight is high.
- The moon must light from screen-left/front, otherwise the hero is a silhouette.
- Details must be ≥ 2 art pixels: chain links 0.075 m, earrings/rings as unlit glow boxes; hats shadow the face, so
  keep the face simple (eyes + beard, light skin). Cloth colours vary per item (dyes) or a full set looks monochrome.
- Holes only read if something contrasting is behind them: shells get a dark reversed lining (`backColor`), the body
  a dark underlayer, cut edges a pale fray. Ragged hems need `tatterK` per surface (a brim is only ~25 % of the hat
  profile). Exaggerate: hole radius 0.12–0.2 of the surface height.
- Keep the lantern light where it is (moving it towards the hero's front blows out the colours); a weak `fill` light
  from the camera side lights faces.
- Balance with 13 slots + skills: affix rolls × `AFFIX_K` 0.75, implicits × 0.5, drop chance 0.12.
- Stages (60 min, seeds 1–5, Kampfsystem): no loot → boss 1 at 11–21 min, wall at boss 2 (danger 12); loot+auto →
  4–5 bosses (3–9 / 7–15 / 12–33 / 25–40 min), best danger 30–34. No deaths in the first 3 min.
- Hard encounters need a minimum danger or early runs die: swarm ≥ 3, ranged ≥ 5, elite/chargers ≥ 6, mixed ≥ 7.
- The hero's retreat needs a budget (`RETREAT_MAX` / `RETREAT_PAUSE`) or a fast elite stalls him forever.
- Pop classes share the namespace with HUD widgets (`.spell`) – scope widget CSS (`.spells > .spell`).
- Hordes: ~40 enemies ≈ 200–220 draw calls thanks to `crowd.ts` instancing (swiftshader ~20 fps).
- Round shapes: sphere template 10×7, capsules 8 segments – reads round at ~50 art px; ~2.5k triangles per character
  (×3 passes). Gear shells must stay a bit outside the body ellipsoids or the body pokes through.
- Fireflies: `THREE.Points` size 1 art px, dim additive vertex colours that pulse – size 2 / full colour looked like
  big bright squares. Keep glow particles ≤ 0.035 m and below full brightness.
- Debug monsters with `moveSpeed: 0` → guard divisions in the view (NaN poses make rigs vanish silently).
