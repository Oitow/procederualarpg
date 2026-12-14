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
3. World – zones with level, monster pool, boss; push vs. farm
4. Classes & skills – 3 classes, auto-cast skills, small passive tree
5. Idle – offline progress (`simulate`), prestige
6. Depth – crafting, uniques, elements/resists, elites

## Layout
- `src/sim/` – **pure simulation, no DOM.** `data.ts` = balance numbers, monster table, spells (tune here),
  `items.ts` = slots (`ItemSlot` where an item goes – `ring` fits `ring1`/`ring2` – vs. equipment `Slot`), base types
  (incl. implicit stats for jewellery/auras), materials, affixes, uniques, name generation, `gearStats`, `salvageValue`,
  `sim.ts` = `createGame(seed, {loot, autoEquip})`, `step(state)` (fixed 0.05 s tick, returns `GameEvent[]`),
  `simulate(state, sec)`, `command(state, cmd)` (equip / unequip / salvage / salvageWorse / seen – the menu's only way
  to change gear; deterministic, no rng), `heroStats(level, equipment)`, `power()` + `upgrade()` (score, best slot),
  `withItem()` (two-handed weapon ↔ offhand). Drops go to `state.bag` (36); full bag → the weakest of bag + drop is
  salvaged. `autoEquip: true` (tests, balance, later offline) equips by power instead.
  Item looks: `items.ts` `MODS` / `rollMods` (rolled from the item's own `look` seed – never the game rng, so looks
  can't change balance; tier-0 metal is always rusty, the Fetzenumhang always tattered; uniques have fixed mods),
  `namedMods` (words in the name), `looks.ts` `appearance(item)` = deterministic plain descriptor (holes in (u, v),
  tatter depth, dents, rust, char, patches, decoration counts, element) that the renderer turns into geometry. Positions are (x, z); the hero follows the road
  (`world.ts`: `pathZ(x)`, biomes) between fights, packs spawn on a ring around him and surround him (separation).
  State is plain JSON (localStorage `gloomvale-idle.save.v3`, keep compatible or bump `version`).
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
  `Layer.raw` takes pre-built triangles), `models.ts` rigs (hero, rat, bat, skeleton, ghoul, wolf) + procedural
  animation (`animate(rig, pose)`); characters are scaled by `CHAR_SCALE` (1.12) against the world,
  `cloth.ts` subdivided gear surfaces: `lathe` (polygon cross-section × profile, u = 0 front, v = 0 hem/edge, `bend`
  for bent tips) and two-sided `sheet` (cloaks) built from cells → per-cell skip/colour, per-vertex displacement,
  `gear.ts` visible equipment per slot (`dress`, standard look per base type), colours by material tier (+ dye per
  item seed) + rarity; `look()` maps `appearance()` onto a `Surface` (cut cells for holes/tatters with pale frayed
  rims and a dark lining behind, noise dents, rust/char/patch colours, gold seams) and `decorate()` adds spikes,
  runes, gems, bones, icicles, embers on the collected surface points (box parts of weapons get stains/bends);
  skeletons reuse it (rusty, dented gear). The aura is a ground ring on `rig.aura` + sparks from `main.ts`,
  frost/flame gear sheds particles,
  `fx.ts` particles via 2 instanced meshes, meteor, rings, flash light, swoosh, `hud.ts` DOM HUD + panel + floating
  numbers + equipment menu (tabs Held / Tasche / Werte, sticky item card with comparison, upgrade badge),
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
- Balance with 13 slots: affix rolls × `AFFIX_K` 0.8, implicits × 0.5, drop chance 0.12 → loot+auto best danger 27–29.
