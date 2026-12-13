// Procedural forest clearing: faceted ground with a winding path, instanced pines, grass and
// rocks, merged dead trees, graves, ruined pillars and two braziers with real lights.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, hash } from '../view/noise';

export const WORLD_RADIUS = 16;
const SIZE = 64;

/** Distance from the winding path's centre line (path runs roughly along X). */
export function pathDist(x: number, z: number): number {
  const center = (fbm(x * 0.06, 77) - fbm(0, 77)) * 14 + 1.5;
  return Math.abs(z - center);
}

export function groundHeight(x: number, z: number): number {
  return (fbm(x * 0.35 + 3, 11) - 0.5) * 0.14 + (fbm(z * 0.35 - 7, 12) - 0.5) * 0.14;
}

const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true, ...extra });

export interface Brazier {
  light: THREE.PointLight;
  flames: THREE.Mesh[];
  base: number;
}

export function buildWorld(scene: THREE.Scene): { braziers: Brazier[]; fireflies: THREE.Points } {
  // Ground
  const g = new THREE.PlaneGeometry(SIZE, SIZE, 96, 96);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const colors: number[] = [];
  const c = new THREE.Color();
  const moss = new THREE.Color('#2e4026');
  const moss2 = new THREE.Color('#22301c');
  const dirt = new THREE.Color('#5e4c34');
  const dirt2 = new THREE.Color('#4b3e2c');
  const stone = new THREE.Color('#3a3c38');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));
    const p = pathDist(x, z);
    const n = fbm(x * 0.4, 5) * 0.6 + fbm(z * 0.4, 6) * 0.4;
    c.copy(moss).lerp(moss2, n);
    const leaves = fbm(x * 0.18 + 40, 8) * fbm(z * 0.18 - 40, 9);
    if (leaves > 0.3) c.lerp(new THREE.Color('#4b3a20'), Math.min(1, (leaves - 0.3) * 4));
    if (p < 1.4) c.copy(dirt).lerp(dirt2, hash(i, 9) * 0.6);
    else if (p < 2.0) c.lerp(dirt, 0.5);
    if (hash(i, 4) > 0.985) c.copy(stone);
    colors.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  ground.receiveShadow = true;
  scene.add(ground);

  const rand = (i: number, s: number) => hash(i, s);
  const tmp = new THREE.Object3D();

  // Scatter helper: positions outside the path and away from the centre
  const spots = (count: number, seed: number, minPath: number, minR: number) => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; out.length < count && i < count * 20; i++) {
      const x = (rand(i, seed) - 0.5) * SIZE * 0.92;
      const z = (rand(i, seed + 1) - 0.5) * SIZE * 0.92;
      if (pathDist(x, z) < minPath || Math.hypot(x, z) < minR) continue;
      out.push(new THREE.Vector3(x, groundHeight(x, z), z));
    }
    return out;
  };

  // Pines: three stacked cones + trunk, instanced per tier
  const pines = spots(150, 20, 3.2, 11);
  const tiers = [
    { r: 0.95, h: 1.3, y: 1.0, col: '#1c2e22' },
    { r: 0.75, h: 1.1, y: 1.75, col: '#20352a' },
    { r: 0.5, h: 0.95, y: 2.4, col: '#25402f' },
  ];
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.14, 0.8, 5), std('#2a1f17'), pines.length);
  const tierMeshes = tiers.map((t) => new THREE.InstancedMesh(new THREE.ConeGeometry(t.r, t.h, 7), std(t.col), pines.length));
  pines.forEach((p, i) => {
    const s = 0.8 + rand(i, 31) * 0.8;
    tmp.position.set(p.x, p.y + 0.4 * s, p.z);
    tmp.rotation.set(0, rand(i, 32) * 6, 0);
    tmp.scale.setScalar(s);
    tmp.updateMatrix();
    trunk.setMatrixAt(i, tmp.matrix);
    tiers.forEach((t, k) => {
      tmp.position.set(p.x, p.y + t.y * s, p.z);
      tmp.updateMatrix();
      tierMeshes[k].setMatrixAt(i, tmp.matrix);
    });
  });
  for (const m of [trunk, ...tierMeshes]) {
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  }

  // Rocks
  const rocks = spots(90, 40, 1.8, 3);
  const rockMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.45, 0), std('#ffffff'), rocks.length);
  rocks.forEach((p, i) => {
    tmp.position.set(p.x, p.y + 0.08, p.z);
    tmp.rotation.set(rand(i, 41) * 3, rand(i, 42) * 3, 0);
    const s = 0.4 + rand(i, 43) * 1.1;
    tmp.scale.set(s * (0.8 + rand(i, 44) * 0.6), s * 0.6, s);
    tmp.updateMatrix();
    rockMesh.setMatrixAt(i, tmp.matrix);
    rockMesh.setColorAt(i, new THREE.Color().setHSL(0.25 + rand(i, 45) * 0.1, 0.06, 0.18 + rand(i, 46) * 0.08));
  });
  rockMesh.castShadow = rockMesh.receiveShadow = true;
  scene.add(rockMesh);

  // Grass tufts
  const tufts = spots(2600, 50, 1.3, 0);
  const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.06, 0.32, 3), std('#ffffff'), tufts.length);
  tufts.forEach((p, i) => {
    tmp.position.set(p.x, p.y + 0.12, p.z);
    tmp.rotation.set((rand(i, 51) - 0.5) * 0.5, 0, (rand(i, 52) - 0.5) * 0.5);
    tmp.scale.setScalar(0.7 + rand(i, 53) * 0.9);
    tmp.updateMatrix();
    grass.setMatrixAt(i, tmp.matrix);
    grass.setColorAt(i, new THREE.Color().setHSL(0.22 + rand(i, 54) * 0.08, 0.35, 0.16 + rand(i, 55) * 0.1));
  });
  grass.receiveShadow = true;
  scene.add(grass);

  // Dead trees: recursive box branches merged into one mesh
  const branches: THREE.BufferGeometry[] = [];
  const grow = (m: THREE.Matrix4, len: number, thick: number, depth: number, seed: number) => {
    const b = new THREE.BoxGeometry(thick, len, thick);
    b.translate(0, len / 2, 0);
    b.applyMatrix4(m);
    branches.push(b);
    if (depth === 0) return;
    const n = 2 + (hash(seed, 61) > 0.6 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const child = m
        .clone()
        .multiply(new THREE.Matrix4().makeTranslation(0, len * (0.7 + 0.3 * hash(seed + i, 62)), 0))
        .multiply(new THREE.Matrix4().makeRotationY(hash(seed + i, 63) * 6.28))
        .multiply(new THREE.Matrix4().makeRotationZ(0.4 + hash(seed + i, 64) * 0.6));
      grow(child, len * 0.62, thick * 0.6, depth - 1, seed * 3 + i + 1);
    }
  };
  spots(14, 70, 2.5, 9).forEach((p, i) => {
    const m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationZ((hash(i, 71) - 0.5) * 0.3));
    grow(m, 1.3 + hash(i, 72), 0.2, 3, i + 1);
  });
  const deadTrees = new THREE.Mesh(mergeGeometries(branches), std('#2b2520'));
  deadTrees.castShadow = deadTrees.receiveShadow = true;
  scene.add(deadTrees);

  // Graves and ruined pillars
  const stoneMat = std('#4a4b47');
  const graveGeos: THREE.BufferGeometry[] = [];
  spots(22, 80, 2.2, 3.5).forEach((p, i) => {
    const cross = hash(i, 81) > 0.6;
    const parts = cross
      ? [new THREE.BoxGeometry(0.12, 0.8, 0.12).translate(0, 0.4, 0), new THREE.BoxGeometry(0.45, 0.1, 0.1).translate(0, 0.58, 0)]
      : [new THREE.BoxGeometry(0.45, 0.6, 0.12).translate(0, 0.3, 0), new THREE.BoxGeometry(0.34, 0.1, 0.12).translate(0, 0.65, 0)];
    const m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationY(hash(i, 82) * 6.28)).multiply(new THREE.Matrix4().makeRotationZ((hash(i, 83) - 0.5) * 0.35));
    for (const q of parts) graveGeos.push(q.applyMatrix4(m));
  });
  spots(8, 90, 3, 7).forEach((p, i) => {
    const h = 0.8 + hash(i, 91) * 2.2;
    const m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z);
    graveGeos.push(new THREE.CylinderGeometry(0.32, 0.36, h, 6).translate(0, h / 2, 0).applyMatrix4(m));
    graveGeos.push(new THREE.BoxGeometry(0.9, 0.2, 0.9).translate(0, 0.1, 0).applyMatrix4(m));
  });
  const stones = new THREE.Mesh(mergeGeometries(graveGeos.map((x) => x.toNonIndexed())), stoneMat);
  stones.castShadow = stones.receiveShadow = true;
  scene.add(stones);

  // Braziers near the path
  const braziers: Brazier[] = [];
  for (const [x, z] of [[-3.2, 2.4], [4.5, -2.6]]) {
    const y = groundHeight(x, z);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.9, 6), std('#2a2622'));
    stand.position.set(x, y + 0.45, z);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.2, 0.22, 7), std('#3a332b'));
    bowl.position.set(x, y + 0.95, z);
    for (const m of [stand, bowl]) {
      m.castShadow = true;
      scene.add(m);
    }
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(geoFlame, new THREE.MeshBasicMaterial({ color: i < 2 ? '#ffcf6a' : '#ff7a2a' }));
      f.position.set(x, y + 1.15, z);
      scene.add(f);
      flames.push(f);
    }
    const light = new THREE.PointLight('#ff8a3a', 9, 9, 1.6);
    light.position.set(x, y + 1.5, z);
    scene.add(light);
    braziers.push({ light, flames, base: 9 });
  }

  // Fireflies (1 art pixel each), not part of the outline pass
  const n = 60;
  const fpos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    fpos[i * 3] = (hash(i, 101) - 0.5) * 30;
    fpos[i * 3 + 1] = 0.4 + hash(i, 102) * 1.6;
    fpos[i * 3 + 2] = (hash(i, 103) - 0.5) * 30;
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  const fireflies = new THREE.Points(fg, new THREE.PointsMaterial({ color: '#d8f58a', size: 2, sizeAttenuation: false, depthWrite: false }));
  fireflies.layers.set(1);
  scene.add(fireflies);

  return { braziers, fireflies };
}

const geoFlame = new THREE.BoxGeometry(0.14, 0.22, 0.14);
