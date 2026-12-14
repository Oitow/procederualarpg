// World layout shared by simulation and view: the winding road the hero follows and the biomes.
// Pure functions of (x, z) – no state, so the endless world needs no storage.

import { fbm } from './noise';

/** Z of the road's centre line at x. The road runs roughly along +X forever. */
export function pathZ(x: number): number {
  return (fbm(x * 0.022, 77) - fbm(0, 77)) * 26 + (fbm(x * 0.09, 78) - 0.5) * 3;
}

export function pathDist(x: number, z: number): number {
  return Math.abs(z - pathZ(x));
}

export type Biome = 'pines' | 'deadwood' | 'ruins' | 'swamp';
export const BIOMES: readonly Biome[] = ['pines', 'deadwood', 'ruins', 'swamp'];
export const BIOME_NAMES: Record<Biome, string> = {
  pines: 'Kiefernforst',
  deadwood: 'Totenhain',
  ruins: 'Alte Ruinen',
  swamp: 'Nebelmoor',
};

/** Biome weights at a point (sum 1). Biomes change along the road every ~60–120 m. */
export function biomeWeights(x: number, z: number): Record<Biome, number> {
  const u = fbm(x * 0.0065 + z * 0.002, 301, 2);
  const v = fbm(x * 0.0051 - z * 0.002 + 40, 302, 2);
  // Four soft cells in (u, v) space
  const w: Record<Biome, number> = {
    pines: soft(0.55 - u) * soft(0.55 - v),
    deadwood: soft(u - 0.45) * soft(0.55 - v),
    ruins: soft(0.55 - u) * soft(v - 0.45),
    swamp: soft(u - 0.45) * soft(v - 0.45),
  };
  // The start is always a calm pine forest.
  const start = Math.max(0, 1 - Math.abs(x) / 40);
  w.pines += start * 2;
  const sum = w.pines + w.deadwood + w.ruins + w.swamp || 1;
  for (const b of BIOMES) w[b] /= sum;
  return w;
}

export function biomeAt(x: number, z: number): Biome {
  const w = biomeWeights(x, z);
  let best: Biome = 'pines';
  for (const b of BIOMES) if (w[b] > w[best]) best = b;
  return best;
}

function soft(d: number): number {
  return Math.min(1, Math.max(0, 0.5 + d * 6));
}
