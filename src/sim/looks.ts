// Procedural item looks: a plain, deterministic description of how an item should look,
// derived only from the item (base, tier, rarity, modifiers, look seed). The renderer turns it
// into geometry and vertex colours (cut holes, ragged hems, dents, stains, decorations).

import { BASE_BY_ID, type Item, type ModId } from './items';
import { rand, range, type HasRng } from './rng';

export interface Appearance {
  mods: ModId[];
  /** Seed for noise patterns. */
  seed: number;
  /** Holes in surface (u, v) space, radius in v units. */
  holes: { u: number; v: number; r: number }[];
  /** Ragged edge depth at the hem (0 = clean). */
  tatter: number;
  /** Uneven cut of the edge row. */
  jag: number;
  /** Dent depth in metres. */
  dent: number;
  /** Rust coverage 0..1. */
  rust: number;
  /** Charring 0..1. */
  char: number;
  /** Patches in (u, v) space with a dye index. */
  patches: { u: number; v: number; w: number; h: number; dye: number }[];
  gilded: boolean;
  /** Number of decorations of each kind. */
  spikes: number;
  runes: number;
  gems: number;
  bones: number;
  element: 'frost' | 'flame' | null;
}

/** Deterministic appearance of an item: same item → same description. */
export function appearance(it: Item): Appearance {
  const mods = it.mods ?? [];
  const has = (m: ModId) => mods.includes(m);
  const r: HasRng = { rng: (it.look * 2654435761 + 977) | 0 };
  const b = BASE_BY_ID[it.base];
  const big = b.slot === 'cloak' || b.slot === 'chest';
  const a: Appearance = {
    mods: [...mods],
    seed: it.look * 7 + 1,
    holes: [],
    tatter: 0,
    jag: 0,
    dent: 0,
    rust: 0,
    char: 0,
    patches: [],
    gilded: has('gilded'),
    spikes: 0,
    runes: 0,
    gems: 0,
    bones: 0,
    element: has('frost') ? 'frost' : has('flame') ? 'flame' : null,
  };
  // Exaggerated on purpose: details must survive the pixel-art resolution.
  if (has('holes')) {
    const n = big ? 3 + Math.floor(rand(r) * 3) : 2 + Math.floor(rand(r) * 2);
    for (let i = 0; i < n; i++) a.holes.push({ u: rand(r), v: range(r, 0.25, 0.85), r: range(r, 0.12, 0.19) * (big ? 1 : 1.2) });
  }
  if (has('tattered')) {
    a.tatter = range(r, 0.3, 0.45);
    a.jag = range(r, 0.6, 1);
  }
  if (has('dented')) a.dent = range(r, 0.035, 0.055);
  if (has('rust')) a.rust = range(r, 0.55, 0.85);
  if (has('charred')) a.char = range(r, 0.55, 0.85);
  if (has('patched')) {
    const n = 2 + Math.floor(rand(r) * 2);
    for (let i = 0; i < n; i++) a.patches.push({ u: rand(r), v: range(r, 0.2, 0.8), w: range(r, 0.2, 0.3), h: range(r, 0.22, 0.32), dye: Math.floor(rand(r) * 4) });
  }
  if (has('spiked')) a.spikes = 4 + Math.floor(rand(r) * 4);
  if (has('runes')) a.runes = 3 + Math.floor(rand(r) * 3);
  if (has('gems')) a.gems = 2 + Math.floor(rand(r) * 3);
  if (has('bone')) a.bones = 3 + Math.floor(rand(r) * 3);
  return a;
}
