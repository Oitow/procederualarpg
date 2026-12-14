// Tiny deterministic noise helpers (world layout in the sim, terrain + props in the view).

export function hash(i: number, seed = 0): number {
  let h = Math.imul((i | 0) ^ Math.imul(seed, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  return hash(i, seed) + (hash(i + 1, seed) - hash(i, seed)) * smooth(f);
}

export function fbm(x: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, seed + o * 17);
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / (1 - Math.pow(0.5, octaves));
}

/** Hash of a 2D integer lattice point. */
export function hash2(x: number, z: number, seed = 0): number {
  return hash((x | 0) * 73856093 + Math.imul(z | 0, 19349663), seed);
}

/** Smooth 2D value noise in [0, 1). */
export function noise2(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export function fbm2(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise2(x * freq, z * freq, seed + o * 31);
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / (1 - Math.pow(0.5, octaves));
}
