// Grim module – hierarchical rig, spring-driven pose following (mass/inertia, follow-through)
// and verlet chains for cloth strips, lanterns and censers (secondary motion).
import * as THREE from 'three';
import type { V3 } from './builder';

export interface BoneDef { name: string; parent: string | null; pos: V3; mass?: number }
export type Pose = Record<string, [number, number, number]>;

export class Rig {
  bones: THREE.Bone[] = [];
  index: Record<string, number> = {};
  rest: V3[] = [];
  skeleton: THREE.Skeleton;
  private vel: THREE.Vector3[] = [];
  private cur: THREE.Vector3[] = [];
  private stiff: number[] = [];
  hipOffset = new THREE.Vector3();
  private hipVel = new THREE.Vector3();
  private hipCur = new THREE.Vector3();

  constructor(defs: BoneDef[]) {
    for (const d of defs) {
      const b = new THREE.Bone();
      b.name = d.name;
      const parent = d.parent === null ? null : this.bones[this.index[d.parent]];
      b.position.copy(d.pos).sub(parent ? this.rest[this.index[d.parent!]] : new THREE.Vector3());
      parent?.add(b);
      this.index[d.name] = this.bones.length;
      this.bones.push(b);
      this.rest.push(d.pos.clone());
      this.vel.push(new THREE.Vector3());
      this.cur.push(new THREE.Vector3());
      // heavier parts react slower (lower spring stiffness) → believable mass
      this.stiff.push(260 / (d.mass ?? 1));
    }
    this.skeleton = new THREE.Skeleton(this.bones);
  }
  i(name: string) { const k = this.index[name]; if (k === undefined) throw new Error('bone ' + name); return k; }
  get root() { return this.bones[0]; }

  /** Critically-under-damped springs from current rotations to the target pose (ζ≈0.55 → slight overshoot). */
  follow(target: Pose, hip: V3, dt: number, snap = false) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let b = 0; b < this.bones.length; b++) {
      const t = target[this.bones[b].name];
      if (!t && this.cur[b].lengthSq() < 1e-8 && this.vel[b].lengthSq() < 1e-8) continue;
      const tx = t ? t[0] : 0, ty = t ? t[1] : 0, tz = t ? t[2] : 0;
      const k = this.stiff[b], c = 2 * 0.55 * Math.sqrt(k);
      const cu = this.cur[b], ve = this.vel[b];
      if (snap) { cu.set(tx, ty, tz); ve.set(0, 0, 0); }
      for (let s = 0; s < steps && !snap; s++) {
        ve.x += (k * (tx - cu.x) - c * ve.x) * h; cu.x += ve.x * h;
        ve.y += (k * (ty - cu.y) - c * ve.y) * h; cu.y += ve.y * h;
        ve.z += (k * (tz - cu.z) - c * ve.z) * h; cu.z += ve.z * h;
      }
      this.bones[b].rotation.set(cu.x, cu.y, cu.z);
    }
    const k = 160, c = 2 * 0.7 * Math.sqrt(k);
    for (let s = 0; s < steps; s++) {
      this.hipVel.addScaledVector(hip.clone().sub(this.hipCur).multiplyScalar(k).addScaledVector(this.hipVel, -c), h);
      this.hipCur.addScaledVector(this.hipVel, h);
    }
    if (snap) this.hipCur.copy(hip);
    const hips = this.bones[1];
    hips.position.copy(this.rest[1]).sub(this.rest[0]).add(this.hipCur);
  }
}

/** Verlet chain: bone i points from particle i to particle i+1 (local −Y = hanging direction). */
export class Chain {
  private p: THREE.Vector3[] = [];
  private prev: THREE.Vector3[] = [];
  private len: number[] = [];
  private tmp = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private down = new THREE.Vector3(0, -1, 0);
  constructor(public bones: THREE.Bone[], public tipLen: number, public opt: { drag?: number; gravity?: number; colliders?: { bone: THREE.Bone; r: number; off?: V3 }[]; stiff?: number }) {}

  private init() {
    this.p = []; this.prev = []; this.len = [];
    for (const b of this.bones) { const w = b.getWorldPosition(new THREE.Vector3()); this.p.push(w); this.prev.push(w.clone()); }
    const last = this.p[this.p.length - 1].clone().add(new THREE.Vector3(0, -this.tipLen, 0));
    this.p.push(last); this.prev.push(last.clone());
    for (let i = 0; i + 1 < this.p.length; i++) this.len.push(i + 1 < this.bones.length ? this.bones[i + 1].position.length() : this.tipLen);
  }
  reset() { this.p = []; }

  update(dt: number, wind: V3) {
    if (!this.p.length) this.init();
    const g = this.opt.gravity ?? 9.8, drag = this.opt.drag ?? 0.06;
    this.bones[0].parent!.updateMatrixWorld(true);
    this.bones[0].getWorldPosition(this.p[0]);
    const h = Math.min(dt, 1 / 30);
    for (let i = 1; i < this.p.length; i++) {
      const p = this.p[i], pv = this.prev[i];
      this.tmp.copy(p).sub(pv).multiplyScalar(1 - drag);
      pv.copy(p);
      p.add(this.tmp).add(new THREE.Vector3(wind.x, wind.y - g, wind.z).multiplyScalar(h * h));
    }
    for (let it = 0; it < 4; it++) {
      for (let i = 1; i < this.p.length; i++) {
        const a = this.p[i - 1], b = this.p[i];
        this.tmp.copy(b).sub(a);
        const d = this.tmp.length() || 1e-5;
        b.copy(a).addScaledVector(this.tmp, this.len[i - 1] / d);
        for (const c of this.opt.colliders ?? []) {
          const cp = c.bone.localToWorld((c.off ?? new THREE.Vector3()).clone());
          this.tmp.copy(b).sub(cp);
          const dd = this.tmp.length();
          if (dd < c.r) b.copy(cp).addScaledVector(this.tmp, c.r / (dd || 1e-5));
        }
      }
    }
    // orient bones along the simulated segments
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      const parent = bone.parent!;
      parent.updateMatrixWorld(true);
      parent.getWorldQuaternion(this.q).invert();
      this.tmp.copy(this.p[i + 1]).sub(this.p[i]).normalize().applyQuaternion(this.q);
      bone.quaternion.setFromUnitVectors(this.down, this.tmp);
      bone.updateMatrixWorld(true);
      if (i + 1 < this.bones.length) this.bones[i + 1].getWorldPosition(this.p[i + 1]);
    }
  }
}

export interface Character {
  name: string;
  mesh: THREE.SkinnedMesh;
  rig: Rig;
  chains: Chain[];
  anims: string[];
  pose(anim: string, t: number): { pose: Pose; hip: V3; glow: number; shake?: number; wind?: number };
  height: number;
  lights: { bone: string; off: V3; color: number; size: number }[];
}

/** Bind rig + geometry into one SkinnedMesh (single draw call). */
export function assemble(rig: Rig, geo: THREE.BufferGeometry, mat: THREE.Material) {
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.add(rig.root);
  mesh.bind(rig.skeleton);
  mesh.frustumCulled = false;
  return mesh;
}

/** Smooth keyed blend between poses: keys = [time, pose][] (0..1). */
export function keyed(t: number, keys: [number, Pose][]): Pose {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [t0, a] = keys[i], [t1, b] = keys[i + 1];
  let u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
  u = u * u * (3 - 2 * u);
  const out: Pose = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k] ?? [0, 0, 0], y = b[k] ?? [0, 0, 0];
    out[k] = [x[0] + (y[0] - x[0]) * u, x[1] + (y[1] - x[1]) * u, x[2] + (y[2] - x[2]) * u];
  }
  return out;
}
export function addPose(a: Pose, b: Pose, w = 1): Pose {
  const out: Pose = { ...a };
  for (const k in b) { const x = out[k] ?? [0, 0, 0]; out[k] = [x[0] + b[k][0] * w, x[1] + b[k][1] * w, x[2] + b[k][2] * w]; }
  return out;
}
/** Smooth value noise in time (for head look-around, tremble). */
export function tnoise(t: number, seed: number) {
  const f = (x: number) => { const s = Math.sin(x * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(t), u = t - i, w = u * u * (3 - 2 * u);
  return (f(i) * (1 - w) + f(i + 1) * w) * 2 - 1;
}
