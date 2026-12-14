// Endless streamed terrain: square chunks around the hero with gentle hills and hollows (noise),
// the winding road from the sim, four biomes (pine forest, dead forest with graves, ruins, swamp
// with water in the hollows) and props merged into one vertex-coloured mesh per chunk.
// Spell impacts dig craters: vertices sink, a rim rises, colours scorch or frost; props in the
// crater are blown away. Craters live as long as their chunk stays loaded.

import * as THREE from 'three';
import { fbm2, hash2 } from '../sim/noise';
import { BIOMES, biomeWeights, pathZ, type Biome } from '../sim/world';
import { cutout } from './pixel';

export const CHUNK = 16;
const RES = 32;
const STEP = CHUNK / RES;
export const WATER_Y = -0.6;

export interface Crater {
  x: number;
  z: number;
  r: number;
  depth: number;
  kind: 'fire' | 'frost';
}

export interface LightSource {
  x: number;
  y: number;
  z: number;
  color: string;
  /** brazier: big flames; lantern: small glow */
  kind: 'brazier' | 'lantern' | 'wisp';
}

const craters: Crater[] = [];

const smooth01 = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

function craterOffset(x: number, z: number): number {
  let o = 0;
  for (const c of craters) {
    const dx = x - c.x;
    const dz = z - c.z;
    const d2 = (dx * dx + dz * dz) / (c.r * c.r);
    if (d2 > 2.6) continue;
    const d = Math.sqrt(d2);
    if (d < 1) o -= c.depth * Math.pow(1 - d2, 1.4);
    const rim = (d - 1.0) * 3.2;
    o += c.depth * 0.38 * Math.exp(-rim * rim);
  }
  return o;
}

/** Terrain height without craters. */
export function baseHeight(x: number, z: number, w = biomeWeights(x, z)): number {
  const pz = pathZ(x);
  const pd = Math.abs(z - pz);
  const hills = (fbm2(x * 0.04, z * 0.04, 11) - 0.5) * 6.5;
  const roadH = (fbm2(x * 0.04, pz * 0.04, 11) - 0.5) * 6.5;
  const off = smooth01((pd - 1.2) / 4.5);
  let h = roadH + (hills - roadH) * off;
  h += (fbm2(x * 0.35, z * 0.35, 12, 2) - 0.5) * 0.24 * (0.3 + 0.7 * off);
  if (w.swamp > 0.001) {
    let marsh = WATER_Y + 0.22 + (fbm2(x * 0.12, z * 0.12, 13, 2) - 0.52) * 1.6;
    const roadLift = smooth01((2.2 - pd) / 0.9);
    marsh += Math.max(0, WATER_Y + 0.22 - marsh) * roadLift;
    h += (marsh - h) * w.swamp;
  }
  return h;
}

/** Ground height including craters – characters, props and particles stand on this. */
export function groundHeight(x: number, z: number): number {
  return baseHeight(x, z) + (craters.length ? craterOffset(x, z) : 0);
}

// ------------------------------------------------------------------ colours

const C = (h: string) => new THREE.Color(h);
interface Palette {
  a: THREE.Color;
  b: THREE.Color;
  patch: THREE.Color;
  road: THREE.Color;
  road2: THREE.Color;
  grass: [number, number, number]; // hsl base
}
const PAL: Record<Biome, Palette> = {
  pines: { a: C('#2e4026'), b: C('#22301c'), patch: C('#4b3a20'), road: C('#5e4c34'), road2: C('#4b3e2c'), grass: [0.24, 0.35, 0.17] },
  deadwood: { a: C('#3a382b'), b: C('#2b2a22'), patch: C('#5a4c30'), road: C('#4e4436'), road2: C('#3d352b'), grass: [0.13, 0.3, 0.22] },
  ruins: { a: C('#34412c'), b: C('#273222'), patch: C('#4c4c44'), road: C('#5f5b54'), road2: C('#47443f'), grass: [0.21, 0.3, 0.18] },
  swamp: { a: C('#25322a'), b: C('#1b261f'), patch: C('#393a24'), road: C('#4c402e'), road2: C('#3b3226'), grass: [0.3, 0.3, 0.16] },
};
const MUD = C('#1d2019');
const SCORCH = C('#17120f');
const EMBER = C('#5a2412');
const FROST = C('#b8d8e8');
const tmpC = new THREE.Color();
const tmpC2 = new THREE.Color();

function groundColor(x: number, z: number, h: number, w: Record<Biome, number>, out: THREE.Color): THREE.Color {
  const pd = Math.abs(z - pathZ(x));
  const n = fbm2(x * 0.4, z * 0.4, 5, 2);
  const patch = fbm2(x * 0.13 + 40, z * 0.13 - 40, 8, 2);
  out.setRGB(0, 0, 0);
  for (const b of BIOMES) {
    if (w[b] < 0.001) continue;
    const p = PAL[b];
    tmpC.copy(p.a).lerp(p.b, n);
    if (patch > 0.55) tmpC.lerp(p.patch, Math.min(1, (patch - 0.55) * 5));
    if (pd < 1.5) {
      let k = hash2(Math.floor(x * 2), Math.floor(z * 2), 9);
      if (b === 'ruins') k = hash2(Math.floor(x / 0.9), Math.floor(z / 0.9), 10) * 0.8 + ((x * 1.11) % 1 < 0.12 ? 0.2 : 0);
      tmpC2.copy(p.road).lerp(p.road2, k * 0.7);
      tmpC.lerp(tmpC2, smooth01((1.5 - pd) / 0.4));
    }
    out.r += tmpC.r * w[b];
    out.g += tmpC.g * w[b];
    out.b += tmpC.b * w[b];
  }
  if (h < WATER_Y + 0.08 && w.swamp > 0.3) out.lerp(MUD, 0.7);
  if (hash2(Math.floor(x * 3), Math.floor(z * 3), 4) > 0.985) out.lerp(C('#3a3c38'), 0.8);
  // Craters: scorch / frost
  for (const c of craters) {
    const d = Math.hypot(x - c.x, z - c.z) / c.r;
    if (d > 1.35) continue;
    const k = smooth01((1.35 - d) / 0.5);
    if (c.kind === 'fire') {
      out.lerp(SCORCH, k * 0.9);
      if (d < 0.45) out.lerp(EMBER, (0.45 - d) * 1.6);
    } else out.lerp(FROST, k * 0.75);
  }
  return out;
}

// ------------------------------------------------------------------ prop builder

function tpl(g: THREE.BufferGeometry): Float32Array {
  return (g.index ? g.toNonIndexed() : g).attributes.position.array as Float32Array;
}
const T = {
  box: tpl(new THREE.BoxGeometry(1, 1, 1)),
  cone7: tpl(new THREE.ConeGeometry(1, 1, 7)),
  cone5: tpl(new THREE.ConeGeometry(1, 1, 5)),
  cone3: tpl(new THREE.ConeGeometry(1, 1, 3)),
  cyl6: tpl(new THREE.CylinderGeometry(1, 1, 1, 6)),
  cyl6t: tpl(new THREE.CylinderGeometry(0.75, 1, 1, 6)),
  bowl: tpl(new THREE.CylinderGeometry(1, 0.6, 1, 7)),
  ico: tpl(new THREE.IcosahedronGeometry(1, 0)),
};

export class GeoBuilder {
  pos: number[] = [];
  col: number[] = [];
  add(t: Float32Array, m: THREE.Matrix4, c: THREE.Color): void {
    const e = m.elements;
    for (let i = 0; i < t.length; i += 3) {
      const x = t[i];
      const y = t[i + 1];
      const z = t[i + 2];
      this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      this.col.push(c.r, c.g, c.b);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const M4 = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const S = new THREE.Vector3();
function mat(x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  E.set(rx, ry, rz);
  Q.setFromEuler(E);
  return M4.compose(V.set(x, y, z), Q, S.set(sx, sy, sz));
}
const hsl = (h: number, s: number, l: number) => tmpC.setHSL(h, s, l);
const hex = (h: string) => tmpC.set(h);

function pickBiome(w: Record<Biome, number>, r: number): Biome {
  for (const b of BIOMES) {
    r -= w[b];
    if (r <= 0) return b;
  }
  return 'pines';
}

const inCrater = (x: number, z: number, k = 0.85) => craters.some((c) => Math.hypot(x - c.x, z - c.z) < c.r * k);

function pine(b: GeoBuilder, x: number, y: number, z: number, s: number, seed: number): void {
  b.add(T.cyl6t, mat(x, y + 0.4 * s, z, 0.12 * s, 0.8 * s, 0.12 * s), hex('#2a1f17'));
  const tiers = [
    [0.95, 1.3, 1.0, '#1c2e22'],
    [0.75, 1.1, 1.75, '#20352a'],
    [0.5, 0.95, 2.4, '#25402f'],
  ] as const;
  const tint = (hash2(seed, 3, 33) - 0.5) * 0.04;
  for (const [r, h, ty, col] of tiers) {
    tmpC.set(col).offsetHSL(tint, 0, tint);
    b.add(T.cone7, mat(x, y + ty * s, z, r * s, h * s, r * s, 0, seed, 0), tmpC);
  }
}

function deadTree(b: GeoBuilder, x: number, y: number, z: number, seed: number, color: string): void {
  const c = new THREE.Color(color);
  const grow = (m: THREE.Matrix4, len: number, thick: number, depth: number, sd: number) => {
    const seg = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, len / 2, 0)).multiply(new THREE.Matrix4().makeScale(thick, len, thick));
    b.add(T.box, seg, c);
    if (depth === 0) return;
    const n = 2 + (hash2(sd, 1, 61) > 0.6 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const child = m
        .clone()
        .multiply(new THREE.Matrix4().makeTranslation(0, len * (0.7 + 0.3 * hash2(sd + i, 2, 62)), 0))
        .multiply(new THREE.Matrix4().makeRotationY(hash2(sd + i, 3, 63) * 6.28))
        .multiply(new THREE.Matrix4().makeRotationZ(0.4 + hash2(sd + i, 4, 64) * 0.6));
      grow(child, len * 0.62, thick * 0.6, depth - 1, sd * 3 + i + 1);
    }
  };
  const m = new THREE.Matrix4().makeTranslation(x, y - 0.1, z).multiply(new THREE.Matrix4().makeRotationZ((hash2(seed, 5, 71) - 0.5) * 0.3));
  grow(m, 1.3 + hash2(seed, 6, 72) * 1.1, 0.2, 3, seed);
}

function grave(b: GeoBuilder, x: number, y: number, z: number, seed: number): void {
  const ry = hash2(seed, 1, 82) * 6.28;
  const tilt = (hash2(seed, 2, 83) - 0.5) * 0.35;
  const stone = hsl(0.1, 0.03, 0.27 + hash2(seed, 3, 84) * 0.06).clone();
  if (hash2(seed, 4, 81) > 0.55) {
    const wood = hex('#3b2c1e').clone();
    b.add(T.box, mat(x, y + 0.4, z, 0.12, 0.8, 0.12, 0, ry, tilt), wood);
    b.add(T.box, mat(x, y + 0.58, z, 0.45, 0.1, 0.1, 0, ry, tilt), wood);
  } else {
    b.add(T.box, mat(x, y + 0.3, z, 0.45, 0.6, 0.12, 0, ry, tilt), stone);
    b.add(T.box, mat(x, y + 0.63, z, 0.32, 0.1, 0.12, 0, ry, tilt), stone);
  }
  // Mound
  b.add(T.box, mat(x + Math.sin(ry) * 0.5, y + 0.02, z + Math.cos(ry) * 0.5, 0.5, 0.14, 0.9, 0, ry, 0), hex('#3a3024'));
}

function pillar(b: GeoBuilder, x: number, y: number, z: number, seed: number): void {
  const h = 0.8 + hash2(seed, 1, 91) * 2.4;
  const c = hsl(0.1, 0.04, 0.3 + hash2(seed, 2, 92) * 0.06).clone();
  b.add(T.box, mat(x, y + 0.1, z, 0.95, 0.24, 0.95), c);
  b.add(T.cyl6, mat(x, y + h / 2 + 0.2, z, 0.32, h, 0.32, 0, seed, 0), c);
  if (h > 2.4) b.add(T.box, mat(x, y + h + 0.3, z, 0.85, 0.22, 0.85, 0, seed, 0), c);
  else b.add(T.box, mat(x + 0.4, y + 0.12, z + 0.2, 0.3, 0.24, 0.3, 0.3, seed, 0.4), c); // fallen chunk
}

function wall(b: GeoBuilder, x: number, y: number, z: number, seed: number): void {
  const ry = hash2(seed, 1, 93) * 3.14;
  const n = 3 + Math.floor(hash2(seed, 2, 94) * 3);
  const rows = 1 + Math.floor(hash2(seed, 3, 95) * 4);
  const dx = Math.cos(ry);
  const dz = -Math.sin(ry);
  for (let i = 0; i < n; i++) {
    const top = Math.max(1, rows - Math.floor(Math.abs(i - n / 2) * hash2(seed + i, 4, 96) * 1.6));
    for (let r = 0; r < top; r++) {
      const off = (i - (n - 1) / 2) * 0.82 + (r % 2) * 0.2;
      const c = hsl(0.09, 0.05, 0.26 + hash2(seed + i * 7 + r, 5, 97) * 0.1).clone();
      b.add(T.box, mat(x + dx * off, y + 0.22 + r * 0.42, z + dz * off, 0.8, 0.42, 0.5, 0, ry, 0), c);
    }
  }
}

function rock(b: GeoBuilder, x: number, y: number, z: number, seed: number, big = 1): void {
  const s = (0.3 + hash2(seed, 1, 43) * 0.9) * big;
  b.add(T.ico, mat(x, y + 0.08 * s, z, s * (0.7 + hash2(seed, 2, 44) * 0.6) * 0.45, s * 0.3, s * 0.45, hash2(seed, 3, 41) * 3, hash2(seed, 4, 42) * 3, 0), hsl(0.25 + hash2(seed, 5, 45) * 0.1, 0.06, 0.2 + hash2(seed, 6, 46) * 0.08));
}

function bush(b: GeoBuilder, x: number, y: number, z: number, seed: number, dead: boolean): void {
  const s = 0.5 + hash2(seed, 1, 47) * 0.5;
  const c = dead ? hsl(0.08, 0.25, 0.2) : hsl(0.28 + hash2(seed, 2, 48) * 0.06, 0.35, 0.15 + hash2(seed, 3, 49) * 0.05);
  const cc = c.clone();
  b.add(T.ico, mat(x, y + 0.25 * s, z, 0.55 * s, 0.42 * s, 0.55 * s, 0, seed, 0), cc);
  b.add(T.ico, mat(x + 0.3 * s, y + 0.18 * s, z + 0.15 * s, 0.35 * s, 0.3 * s, 0.35 * s, 1, seed, 0), cc.offsetHSL(0, 0, 0.03));
}

function mushrooms(b: GeoBuilder, x: number, y: number, z: number, seed: number): void {
  for (let i = 0; i < 3; i++) {
    const ox = (hash2(seed + i, 1, 50) - 0.5) * 0.6;
    const oz = (hash2(seed + i, 2, 51) - 0.5) * 0.6;
    const s = 0.6 + hash2(seed + i, 3, 52) * 0.7;
    b.add(T.box, mat(x + ox, y + 0.1 * s, z + oz, 0.05 * s, 0.2 * s, 0.05 * s), hex('#c9c2a8'));
    b.add(T.cone5, mat(x + ox, y + 0.23 * s, z + oz, 0.14 * s, 0.1 * s, 0.14 * s), hex(i === 1 ? '#8a3a2a' : '#7a8a5a'));
  }
}

// ------------------------------------------------------------------ chunks

export interface Chunk {
  cx: number;
  cz: number;
  ground: THREE.Mesh;
  props: THREE.Mesh;
  water?: THREE.Mesh;
  lights: LightSource[];
}

const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
const propMat = cutout(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
const waterMat = new THREE.MeshStandardMaterial({ color: '#1b3032', roughness: 0.55, metalness: 0.05, emissive: '#06100f', flatShading: true });

const key = (cx: number, cz: number) => `${cx},${cz}`;

export class Terrain {
  chunks = new Map<string, Chunk>();
  private group = new THREE.Group();

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
  }

  /** Load chunks within `radius` of (x, z), unload far ones. `budget` = max chunks built now. */
  update(x: number, z: number, radius: number, budget = 1): void {
    const need: [number, number, number][] = [];
    const r = Math.ceil(radius / CHUNK) + 1;
    const hx = Math.floor(x / CHUNK);
    const hz = Math.floor(z / CHUNK);
    for (let cx = hx - r; cx <= hx + r; cx++)
      for (let cz = hz - r; cz <= hz + r; cz++) {
        const d = Math.hypot((cx + 0.5) * CHUNK - x, (cz + 0.5) * CHUNK - z);
        if (d < radius + CHUNK * 0.72 && !this.chunks.has(key(cx, cz))) need.push([d, cx, cz]);
      }
    need.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(budget, need.length); i++) this.build(need[i][1], need[i][2]);
    for (const [k, c] of this.chunks) {
      const d = Math.hypot((c.cx + 0.5) * CHUNK - x, (c.cz + 0.5) * CHUNK - z);
      if (d > radius + CHUNK * 1.6) {
        this.dispose(c);
        this.chunks.delete(k);
        // Craters only live while their chunk is loaded
        for (let i = craters.length - 1; i >= 0; i--) {
          const q = craters[i];
          if (Math.floor(q.x / CHUNK) === c.cx && Math.floor(q.z / CHUNK) === c.cz) craters.splice(i, 1);
        }
      }
    }
  }

  /** The route changed (new zone border at `x`): drop chunks that reach past it, streaming rebuilds them. */
  refreshFrom(x: number): void {
    for (const [k, c] of this.chunks) {
      if ((c.cx + 1) * CHUNK < x - 1) continue;
      this.dispose(c);
      this.chunks.delete(k);
    }
  }

  lightsNear(x: number, z: number, max: number): LightSource[] {
    const all: LightSource[] = [];
    for (const c of this.chunks.values()) all.push(...c.lights);
    return all.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, max);
  }

  /** Dig a crater and update the affected chunks. */
  addCrater(c: Crater): void {
    craters.push(c);
    if (craters.length > 80) craters.shift();
    const reach = c.r * 1.7;
    for (const ch of this.chunks.values()) {
      const x0 = ch.cx * CHUNK;
      const z0 = ch.cz * CHUNK;
      if (c.x + reach < x0 || c.x - reach > x0 + CHUNK || c.z + reach < z0 || c.z - reach > z0 + CHUNK) continue;
      this.fillGround(ch.ground.geometry, ch.cx, ch.cz, c.x - reach, c.z - reach, c.x + reach, c.z + reach);
      ch.lights.length = 0;
      ch.props.geometry.dispose();
      ch.props.geometry = this.buildProps(ch.cx, ch.cz, ch.lights);
    }
  }

  private dispose(c: Chunk): void {
    for (const m of [c.ground, c.props, c.water]) {
      if (!m) continue;
      this.group.remove(m);
      m.geometry.dispose();
    }
  }

  private build(cx: number, cz: number): void {
    const n = RES + 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
    const idx: number[] = [];
    for (let j = 0; j < RES; j++)
      for (let i = 0; i < RES; i++) {
        const a = j * n + i;
        // Alternate the diagonal for a less regular faceting
        if ((i + j) % 2) idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
        else idx.push(a, a + n, a + n + 1, a, a + n + 1, a + 1);
      }
    g.setIndex(idx);
    this.fillGround(g, cx, cz);
    const ground = new THREE.Mesh(g, groundMat);
    ground.receiveShadow = true;

    const lights: LightSource[] = [];
    const props = new THREE.Mesh(this.buildProps(cx, cz, lights), propMat);
    props.castShadow = props.receiveShadow = true;
    props.layers.set(2);

    // Water: quads of the marsh cells that dip below the water line
    let water: THREE.Mesh | undefined;
    const wb: number[] = [];
    const WS = 1;
    for (let j = 0; j < CHUNK / WS; j++)
      for (let i = 0; i < CHUNK / WS; i++) {
        const x = cx * CHUNK + i * WS;
        const z = cz * CHUNK + j * WS;
        let low = false;
        if (biomeWeights(x + WS / 2, z + WS / 2).swamp < 0.3) continue;
        for (const [ox, oz] of [[0, 0], [WS, 0], [0, WS], [WS, WS], [WS / 2, WS / 2]]) {
          if (groundHeight(x + ox, z + oz) < WATER_Y) low = true;
        }
        if (!low) continue;
        const y = WATER_Y;
        wb.push(x, y, z, x, y, z + WS, x + WS, y, z, x + WS, y, z, x, y, z + WS, x + WS, y, z + WS);
      }
    if (wb.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wb, 3));
      wg.computeBoundingSphere();
      water = new THREE.Mesh(wg, waterMat);
      water.receiveShadow = true;
      this.group.add(water);
    }
    this.group.add(ground, props);
    this.chunks.set(key(cx, cz), { cx, cz, ground, props, water, lights });
  }

  private fillGround(g: THREE.BufferGeometry, cx: number, cz: number, x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity): void {
    const n = RES + 1;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const col = g.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = cx * CHUNK + i * STEP;
        const z = cz * CHUNK + j * STEP;
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        const w = biomeWeights(x, z);
        const h = baseHeight(x, z, w) + (craters.length ? craterOffset(x, z) : 0);
        const k = j * n + i;
        pos.setXYZ(k, x, h, z);
        groundColor(x, z, h, w, c);
        col.setXYZ(k, c.r, c.g, c.b);
      }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    g.computeBoundingSphere();
  }

  private buildProps(cx: number, cz: number, lights: LightSource[]): THREE.BufferGeometry {
    const b = new GeoBuilder();
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    // Big props on a jittered 2 m grid
    const CELL = 2;
    for (let j = 0; j < CHUNK / CELL; j++)
      for (let i = 0; i < CHUNK / CELL; i++) {
        const gx = cx * (CHUNK / CELL) + i;
        const gz = cz * (CHUNK / CELL) + j;
        const x = x0 + (i + 0.15 + hash2(gx, gz, 21) * 0.7) * CELL;
        const z = z0 + (j + 0.15 + hash2(gx, gz, 22) * 0.7) * CELL;
        const pd = Math.abs(z - pathZ(x));
        if (pd < 2.2 || inCrater(x, z)) continue;
        const w = biomeWeights(x, z);
        const biome = pickBiome(w, hash2(gx, gz, 23));
        const r = hash2(gx, gz, 24);
        const y = groundHeight(x, z);
        const wet = y < WATER_Y + 0.02 && w.swamp > 0.3;
        const seed = gx * 7919 + gz;
        const tall = pd > 3.4;
        if (wet) {
          if (r < 0.5) for (let k = 0; k < 4; k++) b.add(T.box, mat(x + (hash2(seed, k, 25) - 0.5) * 0.8, WATER_Y + 0.25, z + (hash2(seed, k, 26) - 0.5) * 0.8, 0.04, 0.6 + hash2(seed, k, 27) * 0.5, 0.04, (hash2(seed, k, 28) - 0.5) * 0.4, 0, (hash2(seed, k, 29) - 0.5) * 0.4), hsl(0.17, 0.35, 0.22));
          continue;
        }
        if (biome === 'pines') {
          if (r < 0.42 && tall) pine(b, x, y, z, 0.8 + hash2(gx, gz, 31) * 0.8, seed);
          else if (r < 0.55) bush(b, x, y, z, seed, false);
          else if (r < 0.65) rock(b, x, y, z, seed);
        } else if (biome === 'deadwood') {
          if (r < 0.2 && tall) deadTree(b, x, y, z, seed, '#2b2520');
          else if (r < 0.36) grave(b, x, y, z, seed);
          else if (r < 0.44) rock(b, x, y, z, seed);
          else if (r < 0.52) bush(b, x, y, z, seed, true);
          else if (r < 0.56 && tall) pine(b, x, y, z, 0.7 + hash2(gx, gz, 31) * 0.5, seed);
        } else if (biome === 'ruins') {
          if (r < 0.12 && tall) pillar(b, x, y, z, seed);
          else if (r < 0.26) wall(b, x, y, z, seed);
          else if (r < 0.36 && tall) pine(b, x, y, z, 0.8 + hash2(gx, gz, 31) * 0.6, seed);
          else if (r < 0.48) rock(b, x, y, z, seed, 0.8);
          else if (r < 0.54) grave(b, x, y, z, seed);
        } else {
          if (r < 0.14 && tall) deadTree(b, x, y, z, seed, '#2a2a20');
          else if (r < 0.3) bush(b, x, y, z, seed, false);
          else if (r < 0.4) mushrooms(b, x, y, z, seed);
          else if (r < 0.46) rock(b, x, y, z, seed);
        }
      }

    // Grass tufts on a fine grid
    const FINE = 0.8;
    for (let j = 0; j < CHUNK / FINE; j++)
      for (let i = 0; i < CHUNK / FINE; i++) {
        const gx = Math.round((x0 + i * FINE) / FINE);
        const gz = Math.round((z0 + j * FINE) / FINE);
        if (hash2(gx, gz, 53) > 0.55) continue;
        const x = x0 + (i + hash2(gx, gz, 51)) * FINE;
        const z = z0 + (j + hash2(gx, gz, 52)) * FINE;
        const pd = Math.abs(z - pathZ(x));
        if (pd < 1.4 || inCrater(x, z, 1.05)) continue;
        const y = groundHeight(x, z);
        const w = biomeWeights(x, z);
        if (y < WATER_Y + 0.03 && w.swamp > 0.3) continue;
        const g = PAL[pickBiome(w, hash2(gx, gz, 54))].grass;
        const s = 0.7 + hash2(gx, gz, 55) * 0.9;
        b.add(T.cone3, mat(x, y + 0.14 * s, z, 0.07 * s, 0.34 * s, 0.07 * s, (hash2(gx, gz, 56) - 0.5) * 0.5, hash2(gx, gz, 57) * 3, (hash2(gx, gz, 58) - 0.5) * 0.5), hsl(g[0] + hash2(gx, gz, 59) * 0.06, g[1], g[2] + hash2(gx, gz, 60) * 0.08));
      }

    // Light sources along the road: lantern posts, braziers in graveyards/ruins, wisps over the marsh
    const SP = 22;
    for (let k = Math.floor(x0 / SP); k * SP < x0 + CHUNK; k++) {
      const lx = k * SP + 3;
      if (lx < x0 || lx >= x0 + CHUNK) continue;
      const side = hash2(k, 0, 71) > 0.5 ? 1 : -1;
      const lz = pathZ(lx) + side * 2.5;
      if (lz < z0 || lz >= z0 + CHUNK || hash2(k, 1, 72) > 0.8) continue;
      const y = groundHeight(lx, lz);
      const w = biomeWeights(lx, lz);
      const biome = pickBiome(w, 0.5);
      if (biome === 'swamp') {
        lights.push({ x: lx, y: Math.max(y, WATER_Y) + 1.2, z: lz, color: '#7affc8', kind: 'wisp' });
      } else if (biome === 'pines') {
        const wood = hex('#3a2a1c').clone();
        b.add(T.box, mat(lx, y + 1.0, lz, 0.14, 2.0, 0.14), wood);
        b.add(T.box, mat(lx, y + 1.95, lz - side * 0.25, 0.1, 0.1, 0.6), wood);
        b.add(T.box, mat(lx, y + 1.72, lz - side * 0.5, 0.2, 0.26, 0.2), hex('#2a2620'));
        lights.push({ x: lx, y: y + 1.72, z: lz - side * 0.5, color: '#ffb46a', kind: 'lantern' });
      } else {
        b.add(T.cyl6t, mat(lx, y + 0.45, lz, 0.1, 0.9, 0.1), hex('#2a2622'));
        b.add(T.bowl, mat(lx, y + 0.95, lz, 0.34, 0.22, 0.34), hex('#3a332b'));
        lights.push({ x: lx, y: y + 1.1, z: lz, color: '#ff8a3a', kind: 'brazier' });
      }
    }
    if (!b.pos.length) b.add(T.box, mat(x0, -50, z0, 0.01, 0.01, 0.01), tmpC.set('#000'));
    return b.geometry();
  }
}
