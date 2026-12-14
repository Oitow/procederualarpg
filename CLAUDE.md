# CLAUDE.md – project memory

## Vision
Idle / auto-battler ARPG in the spirit of Diablo 2 / Path of Exile. Everything is a simple deterministic
*simulation* (character, world, enemies, items as numbers) on a 2D ground plane, rendered as **isometric 3D pixel
art** with three.js (all procedural: no image/model files). Fully automatic play. The owner writes in German; answer in German. UI text is German.
The old 3D prototype (procedural meshes, three.js) lives on branch `claude/arpg-character-system-nusu0m`.

## Milestones
1. ✅ Combat loop – hero stats, packs from all sides, auto-fight, XP/levels, gold, danger level, death/respawn
2. ✅ Loot – items (rarity incl. a few uniques, base types, material tiers, affixes, 8 slots, German names),
   auto-equip by power score, auto-salvage into gold + shards; visible on the hero. Spells: meteor, frost nova
3. World – zones with level, monster pool, boss; push vs. farm
4. Classes & skills – 3 classes, auto-cast skills, small passive tree
5. Idle – offline progress (`simulate`), prestige
6. Depth – crafting, uniques, elements/resists, elites

## Layout
- `src/sim/` – **pure simulation, no DOM.** `data.ts` = balance numbers, monster table, spells (tune here),
  `items.ts` = base types, materials, affixes, uniques, name generation, `gearStats`, `salvageValue`,
  `sim.ts` = `createGame(seed, {loot})`, `step(state)` (fixed 0.05 s tick, returns `GameEvent[]`), `simulate(state, sec)`,
  `heroStats(level, equipment)`, `power()` (auto-equip score). Positions are (x, z); the hero follows the road
  (`world.ts`: `pathZ(x)`, biomes) between fights, packs spawn on a ring around him and surround him (separation).
  State is plain JSON (localStorage `gloomvale-idle.save.v2`, keep compatible or bump `version`).
  `rng.ts` = mulberry32, state in `state.rng` → deterministic. `noise.ts` = hash/value noise (1D + 2D).
- `src/game/` – the renderer (reads state + events only):
  `pixel.ts` low-res colour+depth target + normal pass → nearest upscale, depth outlines, normal creases, grade,
  Bayer dither, quantisation; ortho camera snapped to the texel grid, sub-texel remainder as shader offset.
  Zoom = `setViewSize` (world units per art pixel change, art pixel size stays). Layer 1 = glow/no outline
  (fireflies, flames, particles, slash, rings), layer 2 = props with the dithered "cutout" near the hero
  (own normal pass with the same discard). `project()` maps world → CSS px for the DOM overlay.
  `terrain.ts` streamed 16 m chunks (ground mesh + one merged vertex-coloured props mesh + swamp water),
  `groundHeight(x,z)` incl. craters (everything stands on it), `addCrater` rebuilds affected chunks, light sources.
  `parts.ts` rig/bone/layer system (one merged mesh per bone and layer, one material per rig → cheap hit flash),
  `models.ts` rigs (hero, rat, bat, skeleton, ghoul, wolf) + procedural animation (`animate(rig, pose)`),
  `gear.ts` visible equipment per slot (`dress`), colours by material tier + rarity,
  `fx.ts` particles via 2 instanced meshes, meteor, rings, flash light, swoosh, `hud.ts` DOM HUD + panel + floating
  numbers, `main.ts` loop (interpolation, speed 1×/2×/4×, events → visuals, camera/zoom input, pooled lights, save).
- Portrait phone first: full-screen view, compact overlay; equipment panel is a bottom sheet (side sheet in landscape).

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
  `.fastForward(sec)`, `.zoom(viewSize)`, `.setSpeed(x)`, `.info()` (draw calls/frame, chunks).

## Lessons
- No EffectComposer (rendered black in headless tests) – keep the manual pipeline in `pixel.ts`.
- Merge per bone / per chunk with vertex colours; draw calls ~200–300 per frame incl. shadow + normal passes.
- Flat shading uses derivatives → merged geometry needs no normals; crater edits only touch positions + colours.
- Hills make low spots everywhere: water only where the swamp weight is high.
- The moon must light from screen-left/front, otherwise the hero is a silhouette.
