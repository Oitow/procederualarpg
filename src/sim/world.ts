// World layout shared by simulation and view: the winding road the hero follows and the biomes.
// Pure functions of (x, z) plus the route of zone borders (from the game state, see setRoute).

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

/**
 * The route: X on the road where each zone begins (state.zoneX), zone i = BIOMES[i % 4].
 * Set by the view from the game state; the sim itself never asks for biomes.
 */
let route: number[] = [-1e9];
export function setRoute(zoneX: readonly number[]): void {
  route = zoneX.length ? [...zoneX] : [-1e9];
}
export const routeBiome = (zone: number): Biome => BIOMES[((zone % BIOMES.length) + BIOMES.length) % BIOMES.length];
/** Zone index of the route at x. */
export function zoneAt(x: number): number {
  let i = 0;
  while (i + 1 < route.length && route[i + 1] <= x) i++;
  return i;
}
/** Metres over which one biome fades into the next at a zone border. */
const BLEND = 14;

/** Biome weights at a point (sum 1): the zone's biome along the route, a little noise variety. */
export function biomeWeights(x: number, z: number): Record<Biome, number> {
  const w: Record<Biome, number> = { pines: 0, deadwood: 0, ruins: 0, swamp: 0 };
  const i = zoneAt(x);
  // Fade from the previous zone's biome over BLEND metres after the border
  const t = i > 0 ? Math.min(1, (x - route[i]) / BLEND) : 1;
  const k = t * t * (3 - 2 * t);
  w[routeBiome(i)] += k;
  if (i > 0) w[routeBiome(i - 1)] += 1 - k;
  // A touch of the other biomes for variety (single props, patches of ground)
  const u = fbm(x * 0.0065 + z * 0.002, 301, 2);
  const v = fbm(x * 0.0051 - z * 0.002 + 40, 302, 2);
  const n: Record<Biome, number> = {
    pines: soft(0.55 - u) * soft(0.55 - v),
    deadwood: soft(u - 0.45) * soft(0.55 - v),
    ruins: soft(0.55 - u) * soft(v - 0.45),
    swamp: soft(u - 0.45) * soft(v - 0.45),
  };
  const ns = n.pines + n.deadwood + n.ruins + n.swamp || 1;
  for (const b of BIOMES) w[b] = w[b] * 0.88 + (n[b] / ns) * 0.12;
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
