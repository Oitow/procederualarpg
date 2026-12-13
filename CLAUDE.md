# CLAUDE.md – project memory

## Vision
Idle / auto-battler ARPG in the spirit of Diablo 2 / Path of Exile. **Fresh start (Dec 2026):** everything is a
simple *simulation* (character, world, enemies, items as numbers) with a simple procedural 2D side view.
Fully automatic play. The owner writes in German; answer in German. UI text is German.
The old 3D prototype (procedural meshes, three.js) lives on branch `claude/arpg-character-system-nusu0m`.

## Milestones
1. ✅ Combat loop – hero stats, packs of monsters, auto-fight, XP/levels, gold, danger level, death/respawn
2. Loot – items (rarity, base type, affixes, slots), auto-equip if better, auto-salvage
3. World – zones with level, monster pool, boss; push vs. farm
4. Classes & skills – 3 classes, auto-cast skills, small passive tree
5. Idle – offline progress (`simulate`), prestige
6. Depth – crafting, uniques, elements/resists, elites

## Layout
- `src/sim/` – **pure simulation, no DOM.** `data.ts` = all balance numbers + monster table (tune here),
  `sim.ts` = `createGame(seed)`, `step(state)` (fixed 0.05 s tick, returns `GameEvent[]`), `simulate(state, sec)`,
  `heroStats(level)`. State is plain JSON (saved to localStorage `gloomvale-idle.save.v1`, keep compatible or bump `version`).
  `rng.ts` = mulberry32, state stored in `state.rng` → deterministic.
- `src/view/scene.ts` – canvas 2D side view (parallax backdrop, procedurally drawn hero/monsters, floating numbers);
  only reads state + events. `hud.ts` – DOM panel. `src/main.ts` – loop with interpolation, speed 1×/2×/4×, save.
- Portrait: scene top 50 dvh, panel below. Landscape ≥700 px: panel right.
- **Style probe** (`probe.html`, `src/probe/`): isometric 3D pixel art with three.js. `pixel.ts` = low-res colour+depth
  target + normal pass → nearest upscale, depth outlines, normal-crease highlights, exposure/saturation, Bayer dither,
  quantisation; ortho camera snapped to the texel grid, sub-texel remainder as shader offset (smooth scrolling).
  `models.ts` box-built hero/rat/bat/skeleton/ghoul + procedural animation, `world.ts` clearing (instanced pines,
  grass, rocks, merged dead trees, graves, braziers). Objects on layer 1 (fireflies, slash) skip the outline pass.
  Combat there is a local mock; if approved, the sim becomes 2D (x,z) and the game switches to this renderer.

## Commands
- `npm run dev`, `npm test` (Vitest, sim tests incl. balance guards), `npm run typecheck`
- `npm run build:artifact` → `dist-artifact/gloomvale.html` (one self-contained page)
- Style probe live: https://claude.ai/artifact/4bFneTkBdxCYu22b9XPRVW (slug 1d13d125-06db-4906-b555-974093c26225,
  publish `dist-artifact/probe.html` as index.html)
- Live page (claude.ai artifact): https://claude.ai/artifact/GToUtq5u2dV5aZBXWRHb3H (slug 7d371014-211d-40a9-99f4-df0402457cec) — republish `dist-artifact/gloomvale.html` as index.html with that slug.

## Workflow
- Work on the `claude/...` branch; `main` only after the owner approves. Owner tests on the phone (portrait + touch).
- Keep self-testing short (max ~3 checks), be token-efficient.
- Balance check: run `simulate` for 60 min over a few seeds and print level/danger/deaths (see tests/sim.test.ts).
  Current target: no deaths in the first 3 min, wall around danger 12 after 60 min (to be broken by loot).
- Visual check: Playwright + Chromium (`--use-gl=angle --use-angle=swiftshader`), Pixel 7 viewport, block Google Fonts
  (no CDN in sandbox), `window.game.state` hook.
