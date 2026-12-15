// Creature genetics. Every species is just a set of gene values on ONE shared body plan, so any two
// creatures can be mixed and the geometry blends smoothly.
// Diploid: each gene has two alleles (one from each parent). Continuous genes: expressed value =
// dominance-weighted mix of both alleles (dominance is re-rolled per child → siblings differ).
// Discrete traits (horns, mane …): Mendelian dominant / recessive, with hidden carriers and mutations.
import { rng } from './builder';

export const SPECIES = ['Tiger', 'Hase', 'Delfin', 'Steinbock'] as const;
export const SPECIES_COLOR: Record<string, string> = { Tiger: '#d9822b', Hase: '#c2b08f', Delfin: '#4f8fc8', Steinbock: '#8f8478', Mutation: '#c060e0' };
type Q = [number, number, number, number]; // values for Tiger, Hase, Delfin, Steinbock

export const CONT: Record<string, { label: string; group: string; v: Q; min: number; max: number; hidden?: boolean }> = {
  size: { label: 'Größe', group: 'Körper', v: [1.0, 0.45, 1.15, 0.85], min: 0.3, max: 1.4 },
  bodyLen: { label: 'Rumpflänge', group: 'Körper', v: [1.25, 0.6, 1.25, 0.75], min: 0.4, max: 1.4 },
  chest: { label: 'Brust', group: 'Körper', v: [0.24, 0.17, 0.27, 0.2], min: 0.1, max: 0.32 },
  waist: { label: 'Taille', group: 'Körper', v: [0.17, 0.16, 0.25, 0.16], min: 0.08, max: 0.3 },
  hip: { label: 'Hüfte', group: 'Körper', v: [0.2, 0.22, 0.2, 0.17], min: 0.1, max: 0.3 },
  depth: { label: 'Rumpfhöhe', group: 'Körper', v: [1.2, 1.05, 1.0, 1.3], min: 0.8, max: 1.5 },
  neckLen: { label: 'Halslänge', group: 'Kopf', v: [0.1, 0.05, 0.02, 0.24], min: 0.01, max: 0.35 },
  neckRaise: { label: 'Halshaltung', group: 'Kopf', v: [0.1, 0.45, 0.0, 0.75], min: -0.2, max: 1.0 },
  neckGirth: { label: 'Halsdicke', group: 'Kopf', v: [0.14, 0.11, 0.25, 0.1], min: 0.06, max: 0.3 },
  headSize: { label: 'Kopfgröße', group: 'Kopf', v: [0.185, 0.13, 0.15, 0.11], min: 0.07, max: 0.24 },
  snoutLen: { label: 'Schnauze', group: 'Kopf', v: [0.06, 0.07, 0.3, 0.15], min: 0.02, max: 0.4 },
  snoutTaper: { label: 'Schnauzenspitze', group: 'Kopf', v: [0.1, 0.4, 0.8, 0.5], min: 0, max: 0.85 },
  headWidth: { label: 'Kopfbreite', group: 'Kopf', v: [1.15, 1.0, 1.0, 0.85], min: 0.7, max: 1.5 },
  ruff: { label: 'Backenbart', group: 'Kopf', v: [0.7, 0.15, 0, 0], min: 0, max: 1 },
  melon: { label: 'Stirnwulst', group: 'Kopf', v: [0, 0, 0.85, 0], min: 0, max: 1 },
  eyeSize: { label: 'Augengröße', group: 'Kopf', v: [0.9, 1.6, 0.7, 1.0], min: 0.5, max: 2 },
  eyeAmber: { label: 'Bernsteinaugen', group: 'Kopf', v: [1, 0.1, 0, 0.9], min: 0, max: 1 },
  earRound: { label: 'Runde Ohren', group: 'Kopf', v: [1, 0.15, 0, 0.1], min: 0, max: 1 },
  fangs: { label: 'Reißzähne', group: 'Kopf', v: [0.7, 0.0, 0.0, 0.0], min: 0, max: 1 },
  earLen: { label: 'Ohrlänge', group: 'Kopf', v: [0.085, 0.34, 0.0, 0.1], min: 0, max: 0.45 },
  earWidth: { label: 'Ohrbreite', group: 'Kopf', v: [0.075, 0.065, 0.0, 0.035], min: 0, max: 0.1 },
  earUp: { label: 'Ohrstellung', group: 'Kopf', v: [0.9, 0.85, 0.5, 0.15], min: 0, max: 1 },
  hornLen: { label: 'Hornlänge', group: 'Kopf', v: [0.18, 0.14, 0.12, 0.5], min: 0.05, max: 0.7 },
  hornCurl: { label: 'Hornkrümmung', group: 'Kopf', v: [0.4, 0.2, 0.6, 1.3], min: 0, max: 1.8 },
  frontLeg: { label: 'Vorderbeine', group: 'Glieder', v: [0.5, 0.3, 0.22, 0.7], min: 0, max: 0.9 },
  hindLeg: { label: 'Hinterbeine', group: 'Glieder', v: [0.55, 0.72, 0.0, 0.75], min: 0, max: 0.95 },
  legThick: { label: 'Beindicke', group: 'Glieder', v: [0.085, 0.04, 0.055, 0.038], min: 0.025, max: 0.09 },
  shoulder: { label: 'Schulterblätter', group: 'Glieder', v: [0.6, 0.1, 0, 0.3], min: 0, max: 1 },
  crouch: { label: 'Sprungbeine', group: 'Glieder', v: [0.3, 0.9, 0.0, 0.15], min: 0, max: 1 },
  paw: { label: 'Pfoten', group: 'Glieder', v: [0.12, 0.1, 0.0, 0.035], min: 0, max: 0.13 },
  fin: { label: 'Flossenform', group: 'Glieder', v: [0, 0, 1, 0], min: 0, max: 1 },
  tailLen: { label: 'Schwanzlänge', group: 'Schwanz', v: [1.0, 0.06, 0.8, 0.1], min: 0.03, max: 1.1 },
  tailHook: { label: 'Schwanzhaken', group: 'Schwanz', v: [0.75, 0, 0, 0], min: 0, max: 1 },
  tailThick: { label: 'Schwanzdicke', group: 'Schwanz', v: [0.05, 0.05, 0.12, 0.035], min: 0.02, max: 0.15 },
  tailCurve: { label: 'Schwanzbogen', group: 'Schwanz', v: [0.45, -0.6, 0.0, -0.4], min: -0.8, max: 0.9 },
  fluke: { label: 'Fluke', group: 'Schwanz', v: [0, 0, 0.38, 0], min: 0, max: 0.5 },
  puff: { label: 'Puschel', group: 'Schwanz', v: [0.0, 0.09, 0, 0.03], min: 0, max: 0.14 },
  dorsal: { label: 'Rückenflosse', group: 'Schwanz', v: [0, 0, 0.2, 0], min: 0, max: 0.3 },
  fur: { label: 'Fell', group: 'Haut', v: [0.7, 1.0, 0.0, 0.85], min: 0, max: 1 },
  // colour is inherited as RGB (front = head/neck/forelegs, rear = back/tail/hind legs) → mixes stay natural
  fr: { label: 'Farbe vorne R', group: 'Farbe', v: [0.8, 0.47, 0.33, 0.36], min: 0.04, max: 0.95, hidden: true },
  fg: { label: 'Farbe vorne G', group: 'Farbe', v: [0.4, 0.38, 0.4, 0.31], min: 0.04, max: 0.95, hidden: true },
  fb: { label: 'Farbe vorne B', group: 'Farbe', v: [0.1, 0.29, 0.47, 0.26], min: 0.04, max: 0.95, hidden: true },
  rr: { label: 'Farbe hinten R', group: 'Farbe', v: [0.8, 0.47, 0.33, 0.36], min: 0.04, max: 0.95, hidden: true },
  rg: { label: 'Farbe hinten G', group: 'Farbe', v: [0.4, 0.38, 0.4, 0.31], min: 0.04, max: 0.95, hidden: true },
  rb: { label: 'Farbe hinten B', group: 'Farbe', v: [0.1, 0.29, 0.47, 0.26], min: 0.04, max: 0.95, hidden: true },
  faceMask: { label: 'Gesichtsmaske', group: 'Haut', v: [0.9, 0.3, 0.0, 0.35], min: 0, max: 1 },
  tailTip: { label: 'Dunkle Schwanzspitze', group: 'Haut', v: [1, 0, 0, 0.3], min: 0, max: 1 },
  earTip: { label: 'Dunkle Ohren', group: 'Haut', v: [0.9, 0.6, 0, 0.2], min: 0, max: 1 },
  belly: { label: 'Bauchaufhellung', group: 'Haut', v: [0.9, 0.85, 0.9, 0.45], min: 0, max: 1 },
  stripes: { label: 'Streifen', group: 'Haut', v: [1.0, 0.0, 0.0, 0.1], min: 0, max: 1 },
  stripeFreq: { label: 'Streifendichte', group: 'Haut', v: [26, 8, 8, 6], min: 4, max: 22 },
};

type B = [0 | 1, 0 | 1];
export const DISC: Record<string, { label: string; mode: 'dominant' | 'recessive'; v: [B, B, B, B]; sym: string }> = {
  horns: { label: 'Hörner', mode: 'recessive', v: [[1, 0], [1, 0], [0, 0], [1, 1]], sym: 'h' },
  mane: { label: 'Mähne / Bart', mode: 'dominant', v: [[0, 0], [0, 0], [0, 0], [1, 0]], sym: 'M' },
  glow: { label: 'Glutaugen', mode: 'recessive', v: [[0, 1], [0, 0], [1, 0], [0, 0]], sym: 'g' },
  spikes: { label: 'Stachelrücken', mode: 'dominant', v: [[0, 0], [0, 0], [0, 0], [0, 0]], sym: 'S' },
};

export interface Allele { v: number; d: number; src: string }
export interface DAllele { on: boolean; src: string }
export interface Genome {
  id: number; name: string; gen: number; seed: number;
  cont: Record<string, [Allele, Allele]>;
  disc: Record<string, [DAllele, DAllele]>;
  parents?: [string, string];
  mutations: string[];
}
export type Pheno = Record<string, number>;

let nextId = 1;
export function pureBred(i: number): Genome {
  const sp = SPECIES[i];
  const cont: Genome['cont'] = {}, disc: Genome['disc'] = {};
  for (const k in CONT) cont[k] = [{ v: CONT[k].v[i], d: 0.5, src: sp }, { v: CONT[k].v[i], d: 0.5, src: sp }];
  for (const k in DISC) disc[k] = [{ on: !!DISC[k].v[i][0], src: sp }, { on: !!DISC[k].v[i][1], src: sp }];
  return { id: nextId++, name: sp, gen: 0, seed: 11 + i * 17, cont, disc, mutations: [] };
}

export function breed(f: Genome, m: Genome, seed: number, mutationRate = 0.035): Genome {
  const r = rng(seed);
  const gauss = () => (r.next() + r.next() + r.next() - 1.5) * 1.15;
  const cont: Genome['cont'] = {}, disc: Genome['disc'] = {};
  const mutations: string[] = [];
  const pick = <T>(pair: [T, T]) => pair[r.next() < 0.5 ? 0 : 1];
  for (const k in CONT) {
    const def = CONT[k];
    const child = [pick(f.cont[k]), pick(m.cont[k])].map((a) => {
      let v = a.v + gauss() * 0.03 * (def.max - def.min), src = a.src;
      if (r.next() < mutationRate * 0.5) { v += gauss() * 0.25 * (def.max - def.min); src = 'Mutation'; mutations.push(def.label); }
      return { v: Math.min(def.max, Math.max(def.min, v)), d: r.range(0.1, 1), src };
    }) as [Allele, Allele];
    cont[k] = child;
  }
  for (const k in DISC) {
    disc[k] = [pick(f.disc[k]), pick(m.disc[k])].map((a) => {
      if (r.next() < mutationRate) { mutations.push(DISC[k].label); return { on: !a.on, src: 'Mutation' }; }
      return { ...a };
    }) as [DAllele, DAllele];
  }
  const g: Genome = { id: nextId++, name: '', gen: Math.max(f.gen, m.gen) + 1, seed, cont, disc, parents: [f.name, m.name], mutations };
  g.name = makeName(g);
  return g;
}

export function traitOn(g: Genome, k: string) {
  const [a, b] = g.disc[k];
  return DISC[k].mode === 'dominant' ? a.on || b.on : a.on && b.on;
}
export function genotype(g: Genome, k: string) {
  const s = DISC[k].sym, up = s.toUpperCase(), lo = s.toLowerCase();
  // the letter that causes the trait: dominant → upper case, recessive → lower case
  const causing = DISC[k].mode === 'dominant' ? up : lo, other = causing === up ? lo : up;
  const al = g.disc[k].map((a) => (a.on ? causing : other));
  return al.sort((x, y) => (x === up ? -1 : y === up ? 1 : 0)).join('');
}

export function express(g: Genome): Pheno {
  const p: Pheno = {};
  for (const k in CONT) { const [a, b] = g.cont[k]; p[k] = (a.v * a.d + b.v * b.d) / (a.d + b.d); }
  for (const k in DISC) p[k] = traitOn(g, k) ? 1 : 0;
  return p;
}
/** Smooth morph between two phenotypes (discrete traits fade in/out as sizes). */
export function blendPheno(a: Pheno, b: Pheno, t: number): Pheno {
  const p: Pheno = {};
  for (const k in a) p[k] = a[k] + (b[k] - a[k]) * t;
  return p;
}
/** Expressed share of each source species per gene and overall. */
export function shares(g: Genome, k: string): Record<string, number> {
  const out: Record<string, number> = {};
  const [a, b] = g.cont[k], s = a.d + b.d;
  out[a.src] = (out[a.src] ?? 0) + a.d / s;
  out[b.src] = (out[b.src] ?? 0) + b.d / s;
  return out;
}
export function ancestry(g: Genome): Record<string, number> {
  const out: Record<string, number> = {};
  const keys = Object.keys(CONT);
  for (const k of keys) for (const [s, w] of Object.entries(shares(g, k))) out[s] = (out[s] ?? 0) + w / keys.length;
  return out;
}
const PRE: Record<string, string> = { Tiger: 'Tig', Hase: 'Has', Delfin: 'Del', Steinbock: 'Stein', Mutation: 'Mor' };
const SUF: Record<string, string> = { Tiger: 'ger', Hase: 'ase', Delfin: 'fin', Steinbock: 'bock', Mutation: 'oth' };
export function makeName(g: Genome) {
  const a = Object.entries(ancestry(g)).sort((x, y) => y[1] - x[1]);
  let n = a[0][1] > 0.86 || a.length < 2 ? a[0][0] + 'ling' : PRE[a[0][0]] + SUF[a[1][0]];
  const tags = [traitOn(g, 'horns') && 'gehörnt', traitOn(g, 'glow') && 'glutäugig', traitOn(g, 'spikes') && 'stachlig', traitOn(g, 'mane') && 'bemähnt'].filter(Boolean);
  if (tags.length) n += ' (' + tags.join(', ') + ')';
  return n;
}
