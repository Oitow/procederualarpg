// Grim module – low-level geometry builder.
// Every triangle is written by hand into a non-indexed BufferGeometry (flat shading, per-face
// colour jitter). Vertices carry up to two bone influences, so one character = ONE skinned draw call.
import * as THREE from 'three';

export type V3 = THREE.Vector3;
export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, range: (lo: number, hi: number) => lo + (hi - lo) * next(), sign: () => (next() < 0.5 ? -1 : 1) };
}
export type Rng = ReturnType<typeof rng>;

/** Surface style: base colour + material channels read by the GLSL shader. */
export interface Style {
  color: THREE.ColorRepresentation;
  wear?: number; // 0..1 rust / grime amount
  metal?: number; // 0..1 specular + scratches
  emit?: number; // 0..1 self-illumination
  jitter?: number; // per-face colour variance
  /** optional per-vertex colour (patterns: belly, stripes). c = ring centre. */
  paint?: (p: V3, c: V3, out: THREE.Color, t: V3) => void;
}

/** One cross-section of a tube: elliptical radii rx (side) / rz (front), bone assignment. */
export interface Ring {
  c: V3;
  rx: number;
  rz: number;
  bone: number;
  bone2?: number; // optional second influence
  w2?: number;
  shade?: number; // baked AO / tint multiplier
  jitter?: number; // radial irregularity (weathering, dents)
  rot?: number; // section twist (radians)
}

interface Vtx { p: V3; b0: number; b1: number; w1: number; shade: number; col?: THREE.Color }

export class MeshBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private mat: number[] = [];
  private si: number[] = [];
  private sw: number[] = [];
  style: Style = { color: 0x777777 };
  private c = new THREE.Color();
  /** detail = LOD: radial segment multiplier (1 high, 0.7 medium, 0.5 low). */
  constructor(public r: Rng, public detail = 1) {}

  seg(n: number) { return Math.max(3, Math.round(n * this.detail)); }
  set(s: Style) { this.style = s; return this; }

  tri(a: Vtx, b: Vtx, c: Vtx) {
    const s = this.style;
    this.c.set(s.color);
    const j = 1 + (this.r.next() - 0.5) * 2 * (s.jitter ?? 0.08);
    for (const v of [a, b, c]) {
      this.pos.push(v.p.x, v.p.y, v.p.z);
      const k = j * v.shade;
      const cc = v.col ?? this.c;
      this.col.push(cc.r * k, cc.g * k, cc.b * k);
      this.mat.push(s.wear ?? 0, s.emit ?? 0, s.metal ?? 0);
      this.si.push(v.b0, v.b1, 0, 0);
      this.sw.push(1 - v.w1, v.w1, 0, 0);
    }
  }
  quad(a: Vtx, b: Vtx, c: Vtx, d: Vtx) { this.tri(a, b, c); this.tri(a, c, d); }
  vtx(p: V3, bone: number, shade = 1, bone2 = bone, w2 = 0): Vtx { return { p, b0: bone, b1: bone2, w1: w2, shade }; }

  /** Tapered tube through rings with elliptical sections. Frames follow the path (parallel-ish transport). */
  tube(rings: Ring[], segs: number, opt: { capStart?: boolean; capEnd?: boolean; ref?: V3; arc?: [number, number] } = {}) {
    const n = this.seg(segs);
    const arc = opt.arc;
    const cols = arc ? n + 1 : n;
    const grid: Vtx[][] = [];
    let ref = opt.ref?.clone().normalize() ?? v3(0, 0, 1);
    for (let i = 0; i < rings.length; i++) {
      const R = rings[i];
      const prev = rings[Math.max(0, i - 1)].c, next = rings[Math.min(rings.length - 1, i + 1)].c;
      const t = next.clone().sub(prev).normalize();
      if (Math.abs(t.dot(ref)) > 0.92) ref = Math.abs(t.y) < 0.9 ? v3(0, 1, 0) : v3(0, 0, 1);
      const side = new THREE.Vector3().crossVectors(t, ref).normalize();
      const fwd = new THREE.Vector3().crossVectors(side, t).normalize();
      ref = fwd.clone();
      const row: Vtx[] = [];
      for (let k = 0; k < cols; k++) {
        const a = arc ? arc[0] + ((arc[1] - arc[0]) * k) / n : (k / n) * Math.PI * 2 + (R.rot ?? 0);
        const jr = 1 + (this.r.next() - 0.5) * 2 * (R.jitter ?? 0);
        const p = R.c.clone()
          .addScaledVector(side, Math.cos(a) * R.rx * jr)
          .addScaledVector(fwd, Math.sin(a) * R.rz * jr);
        const vt = this.vtx(p, R.bone, R.shade ?? 1, R.bone2 ?? R.bone, R.w2 ?? 0);
        if (this.style.paint) { vt.col = new THREE.Color(this.style.color); this.style.paint(p, R.c, vt.col, t); }
        row.push(vt);
      }
      grid.push(row);
    }
    for (let i = 0; i + 1 < grid.length; i++) {
      for (let k = 0; k < (arc ? n : n); k++) {
        const k1 = arc ? k + 1 : (k + 1) % n;
        this.quad(grid[i][k], grid[i][k1], grid[i + 1][k1], grid[i + 1][k]);
      }
    }
    const cap = (row: Vtx[], R: Ring, dir: number) => {
      const centre = this.vtx(R.c.clone(), R.bone, (R.shade ?? 1) * 0.8, R.bone2 ?? R.bone, R.w2 ?? 0);
      for (let k = 0; k < n; k++) {
        const a = row[k], b = row[(k + 1) % n];
        dir > 0 ? this.tri(centre, b, a) : this.tri(centre, a, b);
      }
    };
    if (!arc && opt.capStart) cap(grid[0], rings[0], -1);
    if (!arc && opt.capEnd) cap(grid[grid.length - 1], rings[rings.length - 1], 1);
  }

  /** Ellipsoid-ish lump along an axis (muscles, joints, skull parts). */
  blob(c: V3, axis: V3, len: number, rx: number, rz: number, bone: number, segs = 8, rings = 5, opt: { jitter?: number; shade?: number; ref?: V3 } = {}) {
    const ax = axis.clone().normalize();
    const rs: Ring[] = [];
    const nr = Math.max(3, Math.round(rings * Math.min(1, this.detail + 0.2)));
    for (let i = 0; i <= nr; i++) {
      const t = i / nr;
      const s = Math.sin(Math.PI * t) ** 0.8;
      rs.push({ c: c.clone().addScaledVector(ax, (t - 0.5) * len), rx: Math.max(rx * s, 0.0005), rz: Math.max(rz * s, 0.0005), bone, jitter: opt.jitter, shade: opt.shade });
    }
    this.tube(rs, segs, { capStart: true, capEnd: true, ref: opt.ref });
  }

  /** Curved, tapering horn/spike. */
  spike(base: V3, dir: V3, len: number, r: number, bone: number, opt: { curl?: V3; segs?: number; rings?: number; shade?: number } = {}) {
    const d = dir.clone().normalize();
    const rs: Ring[] = [];
    const nr = opt.rings ?? 3;
    const p = base.clone();
    for (let i = 0; i <= nr; i++) {
      const t = i / nr;
      rs.push({ c: p.clone(), rx: r * (1 - t) + 0.0008, rz: r * (1 - t) * 0.85 + 0.0008, bone, shade: (opt.shade ?? 1) * (0.85 + 0.25 * t) });
      if (opt.curl) d.addScaledVector(opt.curl, 1 / nr).normalize();
      p.addScaledVector(d, len / nr);
    }
    this.tube(rs, opt.segs ?? 5, { capStart: true });
  }

  /** Recursive branching (antlers, roots, bone growth). */
  branch(base: V3, dir: V3, len: number, r: number, depth: number, bone: number, spread = 0.7) {
    const d = dir.clone().normalize();
    const curl = v3(this.r.range(-0.4, 0.4), this.r.range(0.1, 0.5), this.r.range(-0.4, 0.4));
    const rs: Ring[] = [];
    const p = base.clone();
    const n = 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      rs.push({ c: p.clone(), rx: r * (1 - 0.45 * t), rz: r * (1 - 0.45 * t) * 0.8, bone, jitter: 0.12, shade: 0.8 + 0.3 * t });
      d.addScaledVector(curl, 0.3).normalize();
      p.addScaledVector(d, len / n);
    }
    const end = rs[n].c;
    if (depth <= 0) { this.spike(end, d, len * 0.6, r * 0.55, bone, { segs: 4 }); this.tube(rs, 5); return; }
    this.tube(rs, 6);
    const kids = this.r.next() < 0.35 ? 3 : 2;
    for (let k = 0; k < kids; k++) {
      const nd = d.clone().add(v3(this.r.range(-spread, spread), this.r.range(-0.2, spread), this.r.range(-spread, spread))).normalize();
      this.branch(end, nd, len * this.r.range(0.55, 0.8), r * 0.6, depth - 1, bone, spread);
    }
  }

  /** Tattered cloth strip skinned along a bone chain; ragged hem. */
  strip(points: V3[], bones: number[], width: number, normal: V3, opt: { ragged?: number; widthEnd?: number } = {}) {
    const side = new THREE.Vector3().crossVectors(points[1].clone().sub(points[0]), normal).normalize();
    const rows: Vtx[][] = [];
    const sub = this.detail >= 1 ? 2 : 1;
    for (let i = 0; i < points.length - 1; i++) {
      for (let s = 0; s < sub; s++) {
        const t = s / sub;
        const p = points[i].clone().lerp(points[i + 1], t);
        const f = (i + t) / (points.length - 1);
        const w = width * (1 - f) + (opt.widthEnd ?? width) * f;
        const wave = Math.sin(f * 9 + this.r.next()) * 0.01;
        rows.push(this.row(p.addScaledVector(normal, wave), side, w, bones[i], 0.65 + 0.35 * (1 - f)));
      }
    }
    // ragged hem: individual tongues of different length
    const last = points[points.length - 1];
    const lb = bones[bones.length - 1];
    const fw = opt.widthEnd ?? width;
    const tongues = 3;
    const endRow: Vtx[] = [];
    for (let k = 0; k <= tongues; k++) {
      const u = (k / tongues - 0.5) * fw;
      const drop = k % 2 === 1 ? -(opt.ragged ?? 0.08) * this.r.range(0.4, 1.4) : 0;
      endRow.push(this.vtx(last.clone().addScaledVector(side, u).add(v3(0, drop, 0)), lb, 0.55));
    }
    rows.push(endRow);
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = rows[i], b = rows[i + 1];
      if (a.length === b.length) for (let k = 0; k + 1 < a.length; k++) this.quad(a[k], a[k + 1], b[k + 1], b[k]);
      else { // 2 -> tongues
        const m = b.length - 1;
        for (let k = 0; k < m; k++) {
          const ta = this.lerpV(a[0], a[1], k / m), tb = this.lerpV(a[0], a[1], (k + 1) / m);
          this.quad(ta, tb, b[k + 1], b[k]);
        }
      }
    }
  }
  private row(p: V3, side: V3, w: number, bone: number, shade: number): Vtx[] {
    return [this.vtx(p.clone().addScaledVector(side, -w / 2), bone, shade), this.vtx(p.clone().addScaledVector(side, w / 2), bone, shade)];
  }
  private lerpV(a: Vtx, b: Vtx, t: number): Vtx { return { ...a, p: a.p.clone().lerp(b.p, t) }; }

  get triangles() { return this.pos.length / 9; }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.computeBoundingSphere();
    return g;
  }
}
