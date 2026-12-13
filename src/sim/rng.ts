// Deterministic PRNG (mulberry32). The state is a plain number so it can live
// inside the serialisable game state.

export interface HasRng {
  rng: number;
}

/** Next float in [0, 1); advances `s.rng`. */
export function rand(s: HasRng): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function range(s: HasRng, min: number, max: number): number {
  return min + (max - min) * rand(s);
}

export function int(s: HasRng, min: number, maxInclusive: number): number {
  return Math.floor(range(s, min, maxInclusive + 1));
}

export function chance(s: HasRng, p: number): boolean {
  return rand(s) < p;
}

export function pick<T>(s: HasRng, list: readonly T[]): T {
  return list[Math.floor(rand(s) * list.length)];
}
