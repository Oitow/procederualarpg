// Subdivided surfaces for gear: every cloth / leather / metal piece that should be able to show
// procedural damage is built from small cells (a lathe around an axis, or a two-sided sheet).
// Per cell we decide: skip it (holes, ragged hem), its colour (rust, char, patches, bands) and
// per vertex the displacement (dents, uneven cut). Vertices are computed from positions, so
// neighbouring cells agree and the surface stays closed where it should.

import * as THREE from 'three';
import { hash } from '../sim/noise';
import type { Layer } from './parts';

export type V3 = [number, number, number];

/** Procedural damage / decoration of a surface (see `lookOf` in the gear builder). */
export interface Surface {
  seed: number;
  /** Holes in (u, v) space, radius in v units (u is scaled to keep them round-ish). */
  holes?: { u: number; v: number; r: number }[];
  /** Ragged edge at v = 0: how far up the tatters reach (0..0.6). */
  tatter?: number;
  /** Uneven cut: jitter of the edge row (fraction of a cell). */
  jag?: number;
  /** Dents: inward displacement in metres. */
  dent?: number;
  /** Rust coverage 0..1. */
  rust?: number;
  /** Charring 0..1 (dark gradient from the edge up + noise). */
  char?: number;
  /** Patches in (u, v) space. */
  patches?: { u: number; v: number; w: number; h: number; color: THREE.Color }[];
  /** Element tint: colour + strength. */
  tint?: THREE.Color;
  tintK?: number;
  /** Gold seams along the edges. */
  gild?: boolean;
  /** Collects the kept cells of every surface built with this Surface (for decorations). */
  collect?: SurfacePoint[];
}

export interface SurfacePoint {
  bone: THREE.Object3D;
  p: THREE.Vector3;
  n: THREE.Vector3;
  u: number;
  v: number;
}

export interface GridOut {
  /** Bone-local centres + outward normals of the kept cells (for spikes, gems, runes, embers). */
  points: { p: THREE.Vector3; n: THREE.Vector3; u: number; v: number }[];
}

// ------------------------------------------------------------------ noise

const smooth = (t: number) => t * t * (3 - 2 * t);
function h3(x: number, y: number, z: number, seed: number): number {
  return hash(Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791), seed);
}
/** Smooth 3D value noise in [0, 1). */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => h3(ix + dx, iy + dy, iz + dz, seed);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy),
    l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

const GILD = new THREE.Color('#e8b84a');
const FRAY = new THREE.Color('#d8c8a0');
const RUST = [new THREE.Color('#8a4220'), new THREE.Color('#6a2e14'), new THREE.Color('#a8622a')];
const CHAR = new THREE.Color('#16110d');
const tmp = new THREE.Color();

/** Colour of one cell after the surface modifiers. */
function shade(base: THREE.Color, sf: Surface | undefined, u: number, v: number, p: THREE.Vector3, out: THREE.Color): THREE.Color {
  out.copy(base);
  const seed = sf?.seed ?? 0;
  // Subtle per-cell variation keeps big panels alive
  const n0 = noise3(p.x * 14, p.y * 14, p.z * 14, seed + 3);
  out.offsetHSL(0, 0, (n0 - 0.5) * 0.05);
  if (!sf) return out;
  if (sf.tint && sf.tintK) out.lerp(sf.tint, sf.tintK * (0.6 + 0.4 * n0));
  if (sf.patches) {
    for (const pt of sf.patches) {
      const du = Math.abs(wrap(u - pt.u));
      const dv = Math.abs(v - pt.v);
      if (du < pt.w / 2 && dv < pt.h / 2) {
        const edge = du > pt.w / 2 - 0.06 || dv > pt.h / 2 - 0.06;
        out.copy(pt.color);
        if (edge) out.multiplyScalar(0.55); // stitches
        break;
      }
    }
  }
  if (sf.rust) {
    const n = noise3(p.x * 9, p.y * 9, p.z * 9, seed + 11);
    const thr = 1 - sf.rust * 0.75;
    if (n > thr) out.copy(RUST[Math.floor(noise3(p.x * 23, p.y * 23, p.z * 23, seed + 5) * 2.99)]);
    else if (n > thr - 0.08) out.lerp(RUST[1], 0.45);
  }
  if (sf.char) {
    const n = noise3(p.x * 7, p.y * 7, p.z * 7, seed + 17);
    const k = Math.min(1, Math.max(0, sf.char * (1.25 - v * 1.1) + (n - 0.5) * 0.7));
    out.lerp(CHAR, k * 0.92);
  }
  if (sf.gild && (v < 0.09 || v > 0.94)) out.copy(GILD).offsetHSL(0, 0, (n0 - 0.5) * 0.12);
  return out;
}

const wrap = (d: number) => d - Math.round(d);

export interface GridOpts {
  nu: number;
  nv: number;
  /** Closed in u (lathe): u wraps for holes and noise. */
  closed?: boolean;
  color: THREE.Color;
  surface?: Surface;
  /** Per-cell colour override (bands, stripes, chain pattern). */
  paint?: (u: number, v: number, p: THREE.Vector3) => THREE.Color | null | undefined;
  /** Draw the back side too (in `backColor`): cloaks, brims, lining seen through holes. */
  backColor?: THREE.Color | null;
  /** Second side offset along the normal (sheet thickness, < 0 = inwards). */
  backOffset?: number;
  /** Holes and tatters only (skip the cell), no colour change: e.g. for decor. */
  noDamage?: boolean;
  /** Ratio u-length / v-length of the surface, to keep holes round. */
  aspect?: number;
  pos?: V3;
  rot?: V3;
  glow?: boolean;
  /** Reverse the winding (the surface faces the other way). */
  flip?: boolean;
  /** How much of the ragged hem this surface takes (short profiles / brims < 1). */
  tatterK?: number;
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const ONE = new THREE.Vector3(1, 1, 1);

/**
 * Generic subdivided surface: `point(u, v)` gives the undisplaced bone-local position,
 * `normal(u, v)` the outward direction (for dents and decorations).
 */
export function grid(L: Layer, bone: THREE.Object3D, o: GridOpts, point: (u: number, v: number) => THREE.Vector3, normal: (u: number, v: number) => THREE.Vector3): GridOut {
  const sf = o.noDamage ? undefined : o.surface;
  const seed = o.surface?.seed ?? 0;
  const { nu, nv } = o;
  const aspect = o.aspect ?? 1;
  M.compose(new THREE.Vector3(...(o.pos ?? [0, 0, 0])), Q.setFromEuler(E.set(...(o.rot ?? [0, 0, 0]))), ONE);
  const nm = new THREE.Matrix3().getNormalMatrix(M);
  // Vertices (with dents + ragged edge jitter)
  const P: THREE.Vector3[][] = [];
  const N: THREE.Vector3[][] = [];
  for (let i = 0; i <= nu; i++) {
    P.push([]);
    N.push([]);
    for (let j = 0; j <= nv; j++) {
      const u = i / nu;
      const v = j / nv;
      const ui = o.closed && i === nu ? 0 : u;
      const p = point(ui, v);
      const n = normal(ui, v).normalize();
      if (o.surface?.dent) {
        const d = noise3(p.x * 6, p.y * 6, p.z * 6, seed + 29);
        p.addScaledVector(n, -o.surface.dent * Math.max(0, d - 0.35) * 1.6);
      }
      if (o.surface?.jag && j === 0) {
        const q = point(ui, 1 / nv);
        p.lerp(q, o.surface.jag * hash(Math.round(ui * nu * 7), seed + 41));
      }
      P[i].push(p);
      N[i].push(n);
    }
  }
  const out: GridOut = { points: [] };
  const pos: number[] = [];
  const col: number[] = [];
  const back: number[] = [];
  const backCol: number[] = [];
  const c = new THREE.Color();
  const center = new THREE.Vector3();
  const push = (arr: number[], v: THREE.Vector3, off: THREE.Vector3 | null, k: number) => {
    const w = v.clone();
    if (off) w.addScaledVector(off, k);
    w.applyMatrix4(M);
    arr.push(w.x, w.y, w.z);
  };
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const uc = (i + 0.5) / nu;
      const vc = (j + 0.5) / nv;
      // Ragged hem: cells near v = 0 vanish with a per-column random depth
      if (o.surface?.tatter) {
        const col_ = hash(i * 13 + 7, seed + 53);
        const reach = o.surface.tatter * (o.tatterK ?? 1) * (0.25 + 0.75 * col_ * col_);
        if (vc < reach) continue;
      }
      let hole = false;
      let fray = false;
      for (const h of o.surface?.holes ?? []) {
        const du = (o.closed ? wrap(uc - h.u) : uc - h.u) * aspect;
        const d = Math.hypot(du, vc - h.v) / h.r;
        if (d < 1) hole = true;
        else if (d < 1.45) fray = true;
      }
      if (hole) continue;
      const a = P[i][j];
      const b = P[i + 1][j];
      const cc = P[i + 1][j + 1];
      const d = P[i][j + 1];
      center.copy(a).add(b).add(cc).add(d).multiplyScalar(0.25);
      const painted = o.paint?.(uc, vc, center);
      shade(painted ?? o.color, sf, uc, vc, center, c);
      // Frayed rim: pale threads around holes so the hole outline reads at pixel scale
      if (fray) c.lerp(FRAY, 0.45);
      for (const v of o.flip ? [a, cc, b, a, d, cc] : [a, b, cc, a, cc, d]) push(pos, v, null, 0);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
      if (o.backColor) {
        const n = N[i][j];
        const off = o.backOffset ?? 0;
        for (const v of [a, cc, b, a, d, cc]) push(back, v, n, off);
        tmp.copy(o.backColor);
        if (sf?.char) tmp.lerp(CHAR, Math.min(0.8, sf.char * (1 - vc)));
        for (let k = 0; k < 6; k++) backCol.push(tmp.r, tmp.g, tmp.b);
      }
      const n = N[i][j].clone().add(N[i + 1][j + 1]).normalize().applyMatrix3(nm).normalize();
      out.points.push({ p: center.clone().applyMatrix4(M), n, u: uc, v: vc });
      if (o.surface?.collect && !o.noDamage) o.surface.collect.push({ bone, p: center.clone().applyMatrix4(M), n, u: uc, v: vc });
    }
  }
  L.raw(bone, pos, col, o.glow ?? false);
  if (back.length) L.raw(bone, back, backCol, false);
  return out;
}

export interface LatheOpts extends Omit<GridOpts, 'nu' | 'nv'> {
  /** Corners of the cross-section polygon. */
  seg: number;
  /** Subdivisions per polygon side (u resolution). */
  sub?: number;
  /** Profile [radius, y] from the open edge (v = 0, hem / brim edge) to the end. */
  rings: [number, number][];
  /** Subdivisions per profile segment (v resolution). */
  vsub?: number;
  sx?: number;
  sz?: number;
  /** Angle of the first corner. */
  phase?: number;
  /** Partial lathe: angular range in u (0 = front, +z). */
  uRange?: [number, number];
  /** Offset of the ring centre along the profile (bent tips, flared hems). */
  bend?: (v: number) => V3;
}

/** Lathe around the local Y axis, built from cells (see `grid`). u = 0 is the front (+z). */
export function lathe(L: Layer, bone: THREE.Object3D, o: LatheOpts): GridOut {
  const sub = o.sub ?? 1;
  const vsub = o.vsub ?? 1;
  const nseg = o.rings.length - 1;
  const nv = nseg * vsub;
  const [u0, u1] = o.uRange ?? [0, 1];
  const full = u1 - u0 >= 0.999;
  const nu = Math.max(1, Math.round(o.seg * sub * (u1 - u0)));
  const sx = o.sx ?? 1;
  const sz = o.sz ?? 1;
  const phase = o.phase ?? 0;
  const prof = (v: number): [number, number] => {
    const f = Math.min(nseg - 1e-9, v * nseg);
    const k = Math.floor(f);
    const t = f - k;
    const [r0, y0] = o.rings[k];
    const [r1, y1] = o.rings[k + 1];
    return [r0 + (r1 - r0) * t, y0 + (y1 - y0) * t];
  };
  // Polygon point on the unit circle (straight sides between the corners)
  const around = (u: number): [number, number] => {
    const a = u0 + (u1 - u0) * u;
    const f = a * o.seg;
    const k = Math.floor(f);
    const t = f - k;
    const a0 = phase + (k / o.seg) * Math.PI * 2;
    const a1 = phase + ((k + 1) / o.seg) * Math.PI * 2;
    return [Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * t, Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * t];
  };
  const point = (u: number, v: number) => {
    const [r, y] = prof(v);
    const [x, z] = around(u);
    const b = o.bend?.(v) ?? [0, 0, 0];
    return new THREE.Vector3(x * r * sx + b[0], y + b[1], z * r * sz + b[2]);
  };
  const normal = (u: number, v: number) => {
    const [x, z] = around(u);
    const e = 1e-3;
    const [r0, y0] = prof(Math.max(0, v - e));
    const [r1, y1] = prof(Math.min(1, v + e));
    // Profile tangent (dr, dy) → outward normal (dy, -dr) in the (radial, y) plane
    const dr = r1 - r0;
    const dy = y1 - y0;
    const len = Math.hypot(dr, dy) || 1;
    return new THREE.Vector3(x * (dy / len) * sx, (-dr / len), z * (dy / len) * sz);
  };
  let arc = 0;
  let rsum = 0;
  for (let k = 0; k < nseg; k++) {
    arc += Math.hypot(o.rings[k + 1][0] - o.rings[k][0], o.rings[k + 1][1] - o.rings[k][1]);
    rsum += (o.rings[k + 1][0] + o.rings[k][0]) / 2;
  }
  const aspect = (2 * Math.PI * (rsum / nseg) * ((sx + sz) / 2) * (u1 - u0)) / Math.max(0.02, arc);
  return grid(L, bone, { ...o, nu, nv, closed: full, aspect: o.aspect ?? aspect }, point, normal);
}

export interface SheetOpts extends Omit<GridOpts, 'nu' | 'nv'> {
  nu: number;
  nv: number;
  /** Width at the top (v = 1) and at the hem (v = 0), length. */
  wTop: number;
  wBottom: number;
  length: number;
  /** Wrap around the body: z offset at the side edges. */
  curve?: number;
  /** Outward bulge at the hem (flare backwards). */
  flare?: number;
}

/** A hanging two-sided sheet (cloaks, tabards, banners): top edge at y = 0, hangs down -y, faces +z... back is -z. */
export function sheet(L: Layer, bone: THREE.Object3D, o: SheetOpts): GridOut {
  const point = (u: number, v: number) => {
    const w = o.wBottom + (o.wTop - o.wBottom) * v;
    const x = (u - 0.5) * w;
    const s = (u - 0.5) * 2;
    const z = (o.curve ?? 0) * s * s + (o.flare ?? 0) * (1 - v) * (1 - v);
    return new THREE.Vector3(x, -(1 - v) * o.length, z);
  };
  // Outward = away from the body (-z for a cloak on the back)
  const normal = () => new THREE.Vector3(0, 0, -1);
  const aspect = o.aspect ?? ((o.wTop + o.wBottom) / 2) / o.length;
  const outer = (u: number, v: number) => point(1 - u, v);
  const r = grid(L, bone, { ...o, backColor: null, aspect }, outer, normal);
  // Inner side (towards the body): same cells, reversed winding, slightly in front
  const off = o.backOffset ?? 0.03;
  grid(L, bone, { ...o, color: o.backColor ?? o.color, backColor: null, aspect, flip: true }, (u, v) => outer(u, v).add(new THREE.Vector3(0, 0, off)), () => new THREE.Vector3(0, 0, 1));
  return r;
}
