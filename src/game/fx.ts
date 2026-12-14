// Particles and spell visuals. All cubes go through two instanced meshes (lit solids that bounce
// on the terrain, and unlit glowing bits that skip the outline pass), so effects cost two draw calls.

import * as THREE from 'three';
import { groundHeight } from './terrain';

const MAX = 900;

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  sx: number; sy: number; sz: number;
  spin: number;
  age: number;
  life: number;
  /** 0 bounce, 1 coin (homes to hero), 2 float (no gravity), 3 static (beam/shard), 4 loot (homes, bigger) */
  mode: number;
  grav: number;
  color: THREE.Color;
}

class Pool {
  mesh: THREE.InstancedMesh;
  ps: P[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  constructor(mat: THREE.Material, glow: boolean) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    if (glow) this.mesh.layers.set(1);
    else this.mesh.castShadow = true;
  }
  add(p: Partial<Omit<P, 'color'>> & { x: number; y: number; z: number; color: THREE.Color | string }): void {
    if (this.ps.length >= MAX) this.ps.shift();
    this.ps.push({
      vx: 0, vy: 0, vz: 0, rx: Math.random() * 6, ry: Math.random() * 6, rz: 0, sx: 0.1, sy: 0.1, sz: 0.1,
      spin: 6, age: 0, life: 1.5, mode: 0, grav: 14,
      ...p,
      color: p.color instanceof THREE.Color ? p.color : new THREE.Color(p.color),
    });
  }
  update(dt: number, hx: number, hy: number, hz: number): void {
    let n = 0;
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i];
      p.age += dt;
      if (p.age > p.life) {
        this.ps.splice(i, 1);
        continue;
      }
      if (p.mode === 0 || p.mode === 1 || p.mode === 4) {
        const homing = (p.mode === 1 && p.age > 0.8) || (p.mode === 4 && p.age > 1.3);
        if (homing) {
          const k = Math.min(1, dt * (p.mode === 4 ? 4 : 7));
          p.x += (hx - p.x) * k;
          p.y += (hy + 1 - p.y) * k;
          p.z += (hz - p.z) * k;
          if (Math.hypot(hx - p.x, hz - p.z) < 0.3) p.life = Math.min(p.life, p.age + 0.05);
        } else {
          p.vy -= p.grav * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          const gy = groundHeight(p.x, p.z) + p.sy * 0.5;
          if (p.y < gy) {
            p.y = gy;
            p.vy *= -0.32;
            p.vx *= 0.55;
            p.vz *= 0.55;
            p.spin *= 0.5;
          }
        }
      } else if (p.mode === 2) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= 0.97;
        p.vz *= 0.97;
      }
      p.rx += p.spin * dt;
      p.ry += p.spin * 0.7 * dt;
      const fade = p.age > p.life - 0.4 ? Math.max(0.01, (p.life - p.age) / 0.4) : 1;
      this.e.set(p.rx, p.ry, p.rz);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v.set(p.x, p.y, p.z), this.q, this.s.set(p.sx * fade, p.sy * (p.mode === 3 ? 1 : fade), p.sz * fade));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Meteor {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  t: number;
  dur: number;
}
interface Arc {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  /** Spin speed (rad/s) for circular sweeps. */
  spin: number;
}
interface Ring {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  r: number;
  /** Telegraph: grows to full size and brightens instead of fading. */
  grow?: boolean;
}

export class Fx {
  solid = new Pool(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), false);
  glow = new Pool(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), true);
  private meteors: Meteor[] = [];
  private rings: Ring[] = [];
  private rockGeo = new THREE.IcosahedronGeometry(0.45, 0);
  private rockMat = new THREE.MeshStandardMaterial({ color: '#3a1a10', emissive: '#ff5a1a', emissiveIntensity: 1.6, flatShading: true });
  private ringGeo = new THREE.RingGeometry(0.85, 1, 24);
  flashLight = new THREE.PointLight('#ffb060', 0, 14, 1.4);
  private flashT = 9;
  private flashPeak = 0;

  // Weapon swoosh
  slashMat = new THREE.MeshBasicMaterial({ color: '#f4efe0', transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  slash = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.35, 12, 1, -1.1, 2.2), this.slashMat);
  slashPivot = new THREE.Group();

  private arcs: Arc[] = [];
  private arcGeo = new Map<string, THREE.BufferGeometry>();
  /** Projectiles: thin solid boxes oriented along their flight (arrows, daggers), one draw call. */
  shots = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), 128);

  constructor(private scene: THREE.Scene) {
    scene.add(this.solid.mesh, this.glow.mesh, this.flashLight);
    this.shots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shots.setColorAt(0, new THREE.Color());
    this.shots.count = 0;
    this.shots.frustumCulled = false;
    scene.add(this.shots);
    this.slash.rotation.x = -Math.PI / 2;
    this.slash.layers.set(1);
    this.slashPivot.add(this.slash);
    scene.add(this.slashPivot);
  }

  shatter(x: number, y: number, z: number, h: number, colors: string[], fromX: number, fromZ: number, champion: boolean): void {
    const n = champion ? 30 : 18;
    let dx = x - fromX;
    let dz = z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    for (let i = 0; i < n; i++) {
      const s = rnd(0.07, 0.17) * (champion ? 1.3 : 1);
      const k = rnd(1.5, 3.5);
      this.solid.add({
        x: x + rnd(-0.2, 0.2), y: y + rnd(0.1, h * 0.8), z: z + rnd(-0.2, 0.2),
        vx: dx * k + rnd(-1, 1), vy: rnd(2, 5), vz: dz * k + rnd(-1, 1),
        sx: s, sy: s, sz: s, life: rnd(1.6, 2.6), spin: rnd(4, 12),
        color: colors[i % colors.length],
      });
    }
  }

  coins(x: number, y: number, z: number, n: number): void {
    for (let i = 0; i < n; i++) {
      this.solid.add({ x, y: y + 0.6, z, vx: rnd(-1.3, 1.3), vy: rnd(3, 5), vz: rnd(-1.3, 1.3), sx: 0.14, sy: 0.04, sz: 0.14, mode: 1, life: 2.4, spin: 8, color: '#f2c14e' });
    }
  }

  loot(x: number, z: number, color: string, rarity: number): void {
    const y = groundHeight(x, z);
    this.solid.add({ x, y: y + 0.5, z, vx: rnd(-1, 1), vy: 4.5, vz: rnd(-1, 1), sx: 0.22, sy: 0.12, sz: 0.3, mode: 4, life: 3.2, spin: 5, color });
    if (rarity >= 1) {
      this.glow.add({ x, y: y + 1.6, z, sx: 0.08, sy: 3.2, sz: 0.08, mode: 3, life: 1.6, spin: 0, rx: 0, ry: 0, color: new THREE.Color(color).multiplyScalar(0.7) });
      for (let i = 0; i < 6 + rarity * 4; i++) {
        this.glow.add({ x: x + rnd(-0.3, 0.3), y: y + rnd(0, 0.5), z: z + rnd(-0.3, 0.3), vx: rnd(-0.3, 0.3), vy: rnd(0.8, 2), vz: rnd(-0.3, 0.3), sx: 0.06, sy: 0.06, sz: 0.06, mode: 2, life: rnd(0.8, 1.6), color });
      }
    }
  }

  emerge(x: number, z: number, n = 8): void {
    const y = groundHeight(x, z);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      this.solid.add({ x: x + Math.sin(a) * 0.3, y: y + 0.05, z: z + Math.cos(a) * 0.3, vx: Math.sin(a) * rnd(0.5, 1.5), vy: rnd(1.5, 3.5), vz: Math.cos(a) * rnd(0.5, 1.5), sx: 0.08, sy: 0.08, sz: 0.08, life: rnd(0.8, 1.3), color: Math.random() < 0.5 ? '#3b2e20' : '#2a3a22' });
    }
  }

  levelUp(x: number, z: number): void {
    const y = groundHeight(x, z);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      this.glow.add({ x: x + Math.sin(a) * 0.7, y: y + rnd(0, 0.3), z: z + Math.cos(a) * 0.7, vx: Math.sin(a) * 0.2, vy: rnd(1.5, 3), vz: Math.cos(a) * 0.2, sx: 0.07, sy: 0.07, sz: 0.07, mode: 2, life: rnd(1, 1.6), color: '#ffd25a' });
    }
    this.ring(x, z, 2.2, '#ffd25a', 0.8);
  }

  /** Meteor: rock falls along a slanted path, lands after `dur` seconds (impact comes from the sim). */
  meteor(x: number, z: number, dur: number): void {
    const mesh = new THREE.Mesh(this.rockGeo, this.rockMat);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.meteors.push({ mesh, x, z, t: 0, dur });
  }

  impact(kind: string, x: number, z: number, r: number): void {
    const y = groundHeight(x, z);
    if (kind === 'meteor') {
      for (const m of this.meteors.filter((m) => Math.hypot(m.x - x, m.z - z) < 0.5)) this.removeMeteor(m);
      for (let i = 0; i < 36; i++) {
        const a = Math.random() * 6.28;
        const k = rnd(1.5, 5);
        const s = rnd(0.08, 0.2);
        this.solid.add({ x: x + Math.sin(a) * 0.4, y: y + 0.2, z: z + Math.cos(a) * 0.4, vx: Math.sin(a) * k, vy: rnd(3, 8), vz: Math.cos(a) * k, sx: s, sy: s, sz: s, life: rnd(1.5, 2.8), spin: rnd(5, 14), color: ['#3b2e20', '#2a2218', '#4a3a28', '#1a1410'][i % 4] });
      }
      for (let i = 0; i < 30; i++) {
        const a = Math.random() * 6.28;
        const k = rnd(0.5, 3.5);
        this.glow.add({ x, y: y + 0.3, z, vx: Math.sin(a) * k, vy: rnd(1, 5), vz: Math.cos(a) * k, sx: 0.07, sy: 0.07, sz: 0.07, mode: 0, grav: 5, life: rnd(0.6, 1.6), color: i % 3 ? '#ff7a2a' : '#ffd36a' });
      }
      for (let i = 0; i < 14; i++) {
        this.glow.add({ x: x + rnd(-r, r) * 0.6, y: y + 0.1, z: z + rnd(-r, r) * 0.6, vy: rnd(0.3, 0.8), sx: 0.05, sy: 0.05, sz: 0.05, mode: 2, life: rnd(2, 4), color: '#ff5a1a' });
      }
      this.ring(x, z, r * 1.2, '#ff9a4a', 0.45);
      this.flash(x, y, z, '#ffa050', 40);
    } else {
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2 + rnd(-0.1, 0.1);
        const d = rnd(0.5, r);
        const px = x + Math.sin(a) * d;
        const pz = z + Math.cos(a) * d;
        const h = rnd(0.3, 0.8);
        this.solid.add({ x: px, y: groundHeight(px, pz) + h * 0.3, z: pz, sx: 0.12, sy: h, sz: 0.12, rx: Math.cos(a) * 0.5, ry: 0, rz: -Math.sin(a) * 0.5, mode: 3, spin: 0, life: rnd(1.6, 2.4), color: i % 2 ? '#bfe6ff' : '#8fc8f0' });
      }
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * 6.28;
        this.glow.add({ x, y: y + 0.5, z, vx: Math.sin(a) * rnd(2, 5), vy: rnd(0, 1.5), vz: Math.cos(a) * rnd(2, 5), sx: 0.06, sy: 0.06, sz: 0.06, mode: 2, life: rnd(0.5, 1), color: '#cfefff' });
      }
      this.ring(x, z, r, '#9fdcff', 0.5);
      this.flash(x, y, z, '#9fd0ff', 22);
    }
  }

  /** Boss warning: a red ring grows on the ground until the hit lands. */
  telegraph(x: number, z: number, r: number, delay: number): void {
    this.ring(x, z, r, '#ff3a22', delay, true);
  }

  /** Boss ground slam: debris, dust ring, flash. */
  slam(x: number, z: number, r: number): void {
    const y = groundHeight(x, z);
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * 6.28;
      const k = rnd(2, 6);
      const s = rnd(0.08, 0.22);
      this.solid.add({ x: x + Math.sin(a) * 0.6, y: y + 0.2, z: z + Math.cos(a) * 0.6, vx: Math.sin(a) * k, vy: rnd(2, 6), vz: Math.cos(a) * k, sx: s, sy: s, sz: s, life: rnd(1.2, 2.2), spin: rnd(5, 12), color: ['#3b2e20', '#4a3a28', '#5a4a38', '#2a2218'][i % 4] });
    }
    this.ring(x, z, r * 1.1, '#ffb070', 0.5);
    this.flash(x, y, z, '#ff9a60', 26);
  }

  /**
   * Weapon combo strike: a glowing arc matching the hit shape (cone = sector, circle = full sweep,
   * line = thrust streak). Heavy finishers are brighter and leave dust.
   */
  strike(shape: string, x: number, y: number, z: number, facing: number, range: number, width: number, heavy: boolean, variant: number, ahead = 0): void {
    const color = heavy ? '#ffe6b0' : '#f4efe0';
    if (shape === 'line') {
      const len = Math.max(0.6, range);
      for (let i = 0; i < 6; i++) {
        const k = (i + 0.5) / 6;
        this.glow.add({ x: x + Math.sin(facing) * len * k, y: y + 0.95, z: z + Math.cos(facing) * len * k, sx: 0.035, sy: 0.035, sz: len / 6, rx: 0, ry: facing, rz: 0, spin: 0, mode: 3, life: 0.16 + k * 0.08, color: heavy ? '#d8c8ff' : '#e8e4d8' });
      }
      if (heavy) for (let i = 0; i < 10; i++) this.glow.add({ x: x + Math.sin(facing) * len * Math.random(), y: y + 0.6 + Math.random() * 0.6, z: z + Math.cos(facing) * len * Math.random(), vy: 0.3, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: rnd(0.3, 0.6), color: '#9a7aff' });
      return;
    }
    const circle = shape === 'circle';
    const theta = circle ? Math.PI * 2 : Math.min(Math.PI * 1.9, width);
    const spinRing = circle && !ahead;
    const inner = Math.max(0.35, range * (spinRing ? 0.8 : circle ? 0.55 : 0.5));
    const key = `${range.toFixed(2)}|${theta.toFixed(2)}`;
    let geo = this.arcGeo.get(key);
    if (!geo) {
      geo = new THREE.RingGeometry(inner, range, circle ? 32 : 16, 1, -theta / 2, theta);
      this.arcGeo.set(key, geo);
    }
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: spinRing ? 0.5 : heavy ? 0.95 : 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    const pivotY = circle && ahead > 0 ? 0.15 : 0.9;
    const cx = x + Math.sin(facing) * ahead;
    const cz = z + Math.cos(facing) * ahead;
    mesh.position.set(cx, (ahead > 0 ? groundHeight(cx, cz) : y) + pivotY, cz);
    // Ring geometry lies in XY: lay it flat, then aim its centre angle along the facing
    mesh.rotation.order = 'YXZ';
    mesh.rotation.set(-Math.PI / 2 + (circle ? 0 : variant % 2 ? 0.25 : -0.25), facing - Math.PI / 2, 0);
    mesh.layers.set(1);
    this.scene.add(mesh);
    this.arcs.push({ mesh, age: 0, life: heavy ? 0.3 : 0.18, spin: circle && !ahead ? 9 : 0 });
    if (heavy && circle) {
      // Dust kicked up around the sweep / slam
      for (let i = 0; i < (ahead ? 26 : 14); i++) {
        const a = Math.random() * 6.28;
        const r = range * rnd(0.6, 1);
        const px = cx + Math.sin(a) * r;
        const pz = cz + Math.cos(a) * r;
        this.solid.add({ x: px, y: groundHeight(px, pz) + 0.1, z: pz, vx: Math.sin(a) * rnd(1, 3), vy: rnd(1.5, 4), vz: Math.cos(a) * rnd(1, 3), sx: 0.07, sy: 0.07, sz: 0.07, life: rnd(0.6, 1.1), color: Math.random() < 0.5 ? '#4a3a28' : '#5a4a38' });
      }
      if (ahead) {
        this.ring(cx, cz, range, '#ffcf8a', 0.35);
        this.flash(cx, groundHeight(cx, cz), cz, '#ffb070', 12);
      }
    }
  }

  /** Chain lightning: jagged bolts between the points (hero chest → enemies), sparks at each. */
  lightning(points: [number, number, number][]): void {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay, az] = points[i - 1];
      const [bx, by, bz] = points[i];
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(2, Math.ceil(len / 0.22));
      const px = -(bz - az) / (len || 1);
      const pz = (bx - ax) / (len || 1);
      let lx = ax;
      let ly = ay;
      let lz = az;
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const j = k === n ? 0 : rnd(-0.16, 0.16);
        const x = ax + (bx - ax) * t + px * j;
        const y = ay + (by - ay) * t + rnd(-0.08, 0.08) * (k === n ? 0 : 1);
        const z = az + (bz - az) * t + pz * j;
        const sl = Math.hypot(x - lx, z - lz);
        this.glow.add({ x: (x + lx) / 2, y: (y + ly) / 2, z: (z + lz) / 2, sx: 0.035, sy: 0.035, sz: sl + 0.03, rx: 0, ry: Math.atan2(x - lx, z - lz), rz: 0, spin: 0, mode: 3, life: 0.2 + i * 0.03, color: k % 2 ? '#b8c8ff' : '#6a88e0' });
        lx = x;
        ly = y;
        lz = z;
      }
      this.sparks(bx, by, bz, '#c8d8ff', 6, 2.2);
    }
    const [ex, , ez] = points[points.length - 1];
    this.flash(ex, groundHeight(ex, ez), ez, '#8aa8ff', 14);
  }

  /** Steam explosion (fire meets ice): white puffs and a pale shock ring. */
  steam(x: number, z: number, r: number): void {
    const y = groundHeight(x, z);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.28;
      const k = rnd(0.4, 2.2);
      this.glow.add({ x: x + Math.sin(a) * 0.3, y: y + rnd(0.2, 0.8), z: z + Math.cos(a) * 0.3, vx: Math.sin(a) * k, vy: rnd(0.6, 2), vz: Math.cos(a) * k, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: rnd(0.6, 1.3), color: i % 3 ? '#a8b0b8' : '#d8e0e8' });
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 6.28;
      this.solid.add({ x, y: y + 0.4, z, vx: Math.sin(a) * rnd(0.5, 1.5), vy: rnd(1, 2.5), vz: Math.cos(a) * rnd(0.5, 1.5), sx: 0.12, sy: 0.12, sz: 0.12, grav: -0.6, life: rnd(0.8, 1.4), color: '#c8ccd0' });
    }
    this.ring(x, z, r, '#e8f0ff', 0.45);
    this.flash(x, y, z, '#e0e8ff', 18);
  }

  /** War cry: a red shock ring rolling outwards. */
  shout(x: number, z: number, r: number): void {
    const y = groundHeight(x, z);
    this.ring(x, z, r, '#ff5a3a', 0.6);
    this.ring(x, z, r * 0.6, '#ff8a5a', 0.4);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      this.glow.add({ x: x + Math.sin(a) * 0.5, y: y + 1.4, z: z + Math.cos(a) * 0.5, vx: Math.sin(a) * 4, vz: Math.cos(a) * 4, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: 0.5, color: '#c0402a' });
    }
  }

  /** Shield bash: shock cone in front, dust. */
  bash(x: number, z: number, facing: number, r: number): void {
    const y = groundHeight(x, z);
    this.strike('cone', x, y, z, facing, r, 1.9, true, 0);
    for (let i = 0; i < 16; i++) {
      const a = facing + rnd(-0.9, 0.9);
      const d = rnd(0.5, r);
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      this.solid.add({ x: px, y: groundHeight(px, pz) + 0.1, z: pz, vx: Math.sin(a) * rnd(2, 4), vy: rnd(1, 3), vz: Math.cos(a) * rnd(2, 4), sx: 0.08, sy: 0.08, sz: 0.08, life: rnd(0.6, 1), color: '#5a4a38' });
    }
    this.flash(x + Math.sin(facing), y, z + Math.cos(facing), '#ffe0a0', 12);
  }

  /** Ground fire / blast going off (telegraphed hazards). */
  blast(kind: string, x: number, z: number, r: number): void {
    const y = groundHeight(x, z);
    const big = kind === 'blast';
    for (let i = 0; i < (big ? 34 : 22); i++) {
      const a = Math.random() * 6.28;
      const k = rnd(0.5, big ? 4 : 2.5);
      this.glow.add({ x: x + Math.sin(a) * r * 0.4 * Math.random(), y: y + 0.2, z: z + Math.cos(a) * r * 0.4 * Math.random(), vx: Math.sin(a) * k, vy: rnd(1.5, 4), vz: Math.cos(a) * k, sx: 0.035, sy: 0.035, sz: 0.035, mode: 0, grav: 4, life: rnd(0.5, 1.2), color: i % 3 ? '#e0602a' : '#f0b050' });
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * 6.28;
      this.solid.add({ x: x + Math.sin(a) * 0.3, y: y + 0.2, z: z + Math.cos(a) * 0.3, vx: Math.sin(a) * rnd(1, 3), vy: rnd(2, 5), vz: Math.cos(a) * rnd(1, 3), sx: 0.09, sy: 0.09, sz: 0.09, life: rnd(1, 1.8), color: '#2a1a12' });
    }
    this.ring(x, z, r * 1.05, '#ff8a3a', 0.4);
    this.flash(x, y, z, '#ff8040', big ? 30 : 16);
  }

  /** Telegraph of a monster special: a ring in the given colour that grows until it goes off. */
  warn(x: number, z: number, r: number, delay: number, color: string): void {
    this.ring(x, z, r, color, delay, true);
  }

  /** A charger's leap line: a dim red streak on the ground in the jump direction. */
  leapLine(x: number, z: number, dx: number, dz: number, len: number, life: number): void {
    for (let i = 0; i < 8; i++) {
      const k = (i + 0.5) / 8;
      const px = x + dx * len * k;
      const pz = z + dz * len * k;
      this.glow.add({ x: px, y: groundHeight(px, pz) + 0.06, z: pz, sx: 0.035, sy: 0.02, sz: len / 8 * 0.7, rx: 0, ry: Math.atan2(dx, dz), rz: 0, spin: 0, mode: 3, life, color: '#a02a1a' });
    }
  }

  /** Dust columns where a horde comes running in. */
  dust(x: number, z: number, dx: number, dz: number, n = 10): void {
    for (let i = 0; i < n; i++) {
      const k = Math.random() * 3;
      const px = x + dx * k + rnd(-0.6, 0.6);
      const pz = z + dz * k + rnd(-0.6, 0.6);
      this.solid.add({ x: px, y: groundHeight(px, pz) + 0.1, z: pz, vx: -dx * rnd(0.5, 1.5), vy: rnd(0.8, 2.2), vz: -dz * rnd(0.5, 1.5), sx: 0.09, sy: 0.09, sz: 0.09, grav: 3, life: rnd(0.8, 1.6), color: Math.random() < 0.5 ? '#4a3e30' : '#3a3228' });
    }
  }

  /** Small burst of sparks (hits, dodges). */
  sparks(x: number, y: number, z: number, color: string, n = 6, speed = 2): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      this.glow.add({ x, y, z, vx: Math.sin(a) * rnd(0.5, speed), vy: rnd(0.5, speed), vz: Math.cos(a) * rnd(0.5, speed), sx: 0.035, sy: 0.035, sz: 0.035, mode: 0, grav: 6, life: rnd(0.25, 0.5), color });
    }
  }

  private shotM = new THREE.Matrix4();
  private shotQ = new THREE.Quaternion();
  private shotE = new THREE.Euler(0, 0, 0, 'YXZ');
  private shotC = new THREE.Color();
  /** Draw the projectiles of this frame: list of [x, y, z, facing, kind]. Bolts leave glowing trails. */
  projectiles(list: [number, number, number, number, string][]): void {
    let n = 0;
    for (const [x, y, z, f, kind] of list) {
      if (kind === 'bolt') {
        this.glow.add({ x, y, z, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, vy: 0.1, life: 0.25, color: '#7ab8ff' });
        this.glow.add({ x: x + rnd(-0.06, 0.06), y: y + rnd(-0.06, 0.06), z: z + rnd(-0.06, 0.06), sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: 0.18, color: '#c8e4ff' });
        continue;
      }
      if (n >= 128) break;
      this.shotE.set(0, f, 0);
      this.shotQ.setFromEuler(this.shotE);
      const arrow = kind === 'arrow';
      this.shotM.compose(new THREE.Vector3(x, y, z), this.shotQ, new THREE.Vector3(arrow ? 0.04 : 0.08, arrow ? 0.04 : 0.025, arrow ? 0.6 : 0.3));
      this.shots.setMatrixAt(n, this.shotM);
      this.shots.setColorAt(n, this.shotC.set(arrow ? '#c8b088' : '#d8dee8'));
      n++;
      if (arrow && Math.random() < 0.5) this.glow.add({ x, y, z, sx: 0.03, sy: 0.03, sz: 0.03, mode: 2, life: 0.2, color: '#8a6a4a' });
    }
    this.shots.count = n;
    this.shots.instanceMatrix.needsUpdate = true;
    if (this.shots.instanceColor) this.shots.instanceColor.needsUpdate = true;
  }

  ring(x: number, z: number, r: number, color: string, life: number, grow = false): void {
    const mesh = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, groundHeight(x, z) + 0.15, z);
    mesh.layers.set(1);
    this.scene.add(mesh);
    this.rings.push({ mesh, age: 0, life, r, grow });
  }

  flash(x: number, y: number, z: number, color: string, peak: number): void {
    this.flashLight.position.set(x, y + 1.5, z);
    this.flashLight.color.set(color);
    this.flashT = 0;
    this.flashPeak = peak;
  }

  private removeMeteor(m: Meteor): void {
    this.scene.remove(m.mesh);
    this.meteors.splice(this.meteors.indexOf(m), 1);
  }

  swoosh(x: number, y: number, z: number, facing: number, style: string, variant: number): void {
    this.slashPivot.position.set(x, y + (style === 'smash' ? 0.6 : 0.95), z);
    this.slashPivot.rotation.set(0, facing - Math.PI / 2, 0);
    // Smash: vertical arc; stab: short narrow arc; slash: wide arc, mirrored on the backhand
    if (style === 'smash') this.slash.rotation.set(0, Math.PI / 2, Math.PI / 2);
    else this.slash.rotation.set(-Math.PI / 2 + (variant % 2 ? 0.35 : -0.35), 0, 0);
    this.slash.scale.set(style === 'stab' ? 0.7 : 1, style === 'stab' ? 0.45 : 1, 1);
    this.slashMat.opacity = 0.9;
  }

  update(dt: number, hx: number, hy: number, hz: number): void {
    this.solid.update(dt, hx, hy, hz);
    this.glow.update(dt, hx, hy, hz);
    this.slashMat.opacity = Math.max(0, this.slashMat.opacity - dt * 5);
    for (const m of [...this.meteors]) {
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      const gy = groundHeight(m.x, m.z);
      m.mesh.position.set(m.x - 5 * (1 - k), gy + 14 * (1 - k) + 0.2, m.z - 3 * (1 - k));
      m.mesh.rotation.x += dt * 8;
      m.mesh.rotation.y += dt * 5;
      const p = m.mesh.position;
      for (let i = 0; i < 2; i++) {
        this.glow.add({ x: p.x + rnd(-0.2, 0.2), y: p.y + rnd(-0.2, 0.2), z: p.z + rnd(-0.2, 0.2), vx: rnd(-0.3, 0.3), vy: rnd(0, 0.6), vz: rnd(-0.3, 0.3), sx: 0.12, sy: 0.12, sz: 0.12, mode: 2, life: rnd(0.25, 0.5), color: i ? '#ff7a2a' : '#ffd36a' });
      }
      if (m.t > m.dur + 0.3) this.removeMeteor(m);
    }
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.age += dt;
      const k = a.age / a.life;
      (a.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - k * k) * 0.9;
      if (a.spin) a.mesh.rotation.y += a.spin * dt;
      a.mesh.scale.setScalar(0.85 + 0.15 * Math.min(1, k * 3));
      if (k >= 1) {
        this.scene.remove(a.mesh);
        (a.mesh.material as THREE.Material).dispose();
        this.arcs.splice(i, 1);
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const k = r.age / r.life;
      r.mesh.scale.setScalar(r.grow ? r.r * (0.15 + 0.85 * k) : 0.2 + k * r.r);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.grow ? 0.35 + 0.6 * k : 1 - k;
      if (k >= 1) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
      }
    }
    this.flashT += dt;
    this.flashLight.intensity = this.flashT < 0.5 ? this.flashPeak * (1 - this.flashT / 0.5) ** 2 : 0;
  }
}
