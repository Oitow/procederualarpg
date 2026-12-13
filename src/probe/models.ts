// Chunky box-built characters. Pixelation turns the simple shapes into "sprites".
// Local space: Y up, facing +Z.

import * as THREE from 'three';

export type Kind = 'hero' | 'rat' | 'bat' | 'skeleton' | 'ghoul';

export interface Rig {
  kind: Kind;
  root: THREE.Group;
  body: THREE.Group;
  legs: THREE.Group[];
  armL?: THREE.Group;
  armR?: THREE.Group;
  wings?: THREE.Group[];
  tail?: THREE.Group;
  mats: THREE.MeshStandardMaterial[];
  /** Colours of the parts (for shatter particles). */
  colors: string[];
  height: number;
}

const geo = new THREE.BoxGeometry(1, 1, 1);

function part(
  rig: Pick<Rig, 'mats' | 'colors'>,
  parent: THREE.Object3D,
  size: [number, number, number],
  pos: [number, number, number],
  color: string,
  emissive?: string,
): THREE.Mesh {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
  if (emissive) {
    m.emissive.set(emissive);
    m.emissiveIntensity = 2.2;
  }
  m.userData.baseEmissive = m.emissive.clone();
  m.userData.baseIntensity = m.emissiveIntensity;
  rig.mats.push(m);
  if (!emissive) rig.colors.push(color);
  const mesh = new THREE.Mesh(geo, m);
  mesh.scale.set(...size);
  mesh.position.set(...pos);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function base(kind: Kind, height: number): Rig {
  const root = new THREE.Group();
  const body = pivot(root, 0, 0, 0);
  return { kind, root, body, legs: [], mats: [], colors: [], height };
}

export function buildHero(): Rig {
  const r = base('hero', 1.85);
  const b = r.body;
  for (const s of [-1, 1]) {
    const leg = pivot(b, s * 0.12, 0.78, 0);
    part(r, leg, [0.17, 0.66, 0.19], [0, -0.33, 0], '#3d3128');
    part(r, leg, [0.19, 0.16, 0.28], [0, -0.7, 0.04], '#15110e');
    r.legs.push(leg);
  }
  part(r, b, [0.48, 0.58, 0.3], [0, 1.08, 0], '#6e5238');
  part(r, b, [0.5, 0.08, 0.32], [0, 0.84, 0], '#8c6a2e');
  part(r, b, [0.18, 0.1, 0.05], [0.0, 1.2, 0.16], '#6b5a44');
  const cloak = part(r, b, [0.54, 0.9, 0.06], [0, 0.98, -0.19], '#8e2a20');
  cloak.rotation.x = 0.12;
  part(r, b, [0.28, 0.28, 0.28], [0, 1.55, 0.03], '#c99a70');
  part(r, b, [0.34, 0.2, 0.34], [0, 1.72, -0.02], '#2f4a36');
  part(r, b, [0.34, 0.32, 0.08], [0, 1.56, -0.17], '#2f4a36');
  part(r, b, [0.05, 0.05, 0.02], [0.07, 1.57, 0.17], '#1a120c');
  part(r, b, [0.05, 0.05, 0.02], [-0.07, 1.57, 0.17], '#1a120c');
  // Lantern on the left hip
  part(r, b, [0.12, 0.16, 0.12], [0.33, 0.78, 0.08], '#3a2a18', '#ffaa55');
  for (const s of [-1, 1]) {
    const arm = pivot(b, s * 0.3, 1.32, 0);
    part(r, arm, [0.13, 0.56, 0.15], [0, -0.28, 0], '#5a4330');
    part(r, arm, [0.12, 0.12, 0.12], [0, -0.6, 0], '#c99a70');
    if (s < 0) r.armR = arm;
    else r.armL = arm;
  }
  // Sword in the right hand, pointing forward when the arm hangs
  const hand = pivot(r.armR!, 0, -0.6, 0);
  part(r, hand, [0.05, 0.05, 0.16], [0, 0, 0.02], '#3a2a1a');
  part(r, hand, [0.26, 0.05, 0.06], [0, 0, 0.12], '#b38a3c');
  part(r, hand, [0.07, 0.02, 0.85], [0, 0, 0.57], '#d5dde2');
  return r;
}

export function buildMonster(kind: Exclude<Kind, 'hero'>, champion: boolean): Rig {
  const r = kind === 'rat' ? rat() : kind === 'bat' ? bat() : kind === 'skeleton' ? skeleton() : ghoul();
  if (champion) {
    r.root.scale.setScalar(1.3);
    r.height *= 1.3;
    for (const m of r.mats) m.color.lerp(new THREE.Color('#4a78ff'), 0.25);
  }
  return r;
}

function skeleton(): Rig {
  const r = base('skeleton', 1.8);
  const b = r.body;
  const bone = '#d9d3bf';
  for (const s of [-1, 1]) {
    const leg = pivot(b, s * 0.1, 0.8, 0);
    part(r, leg, [0.07, 0.78, 0.07], [0, -0.39, 0], bone);
    part(r, leg, [0.1, 0.06, 0.18], [0, -0.78, 0.04], bone);
    r.legs.push(leg);
  }
  part(r, b, [0.3, 0.09, 0.14], [0, 0.82, 0], bone);
  part(r, b, [0.07, 0.55, 0.07], [0, 1.1, -0.04], bone);
  for (let i = 0; i < 3; i++) part(r, b, [0.36 - i * 0.04, 0.05, 0.22], [0, 1.3 - i * 0.12, 0.02], bone);
  part(r, b, [0.26, 0.26, 0.28], [0, 1.58, 0.02], bone);
  part(r, b, [0.2, 0.07, 0.16], [0, 1.43, 0.06], '#bdb6a0');
  part(r, b, [0.06, 0.05, 0.02], [0.06, 1.6, 0.16], '#200', '#ff3322');
  part(r, b, [0.06, 0.05, 0.02], [-0.06, 1.6, 0.16], '#200', '#ff3322');
  for (const s of [-1, 1]) {
    const arm = pivot(b, s * 0.23, 1.38, 0);
    part(r, arm, [0.06, 0.58, 0.06], [0, -0.29, 0], bone);
    if (s < 0) r.armR = arm;
    else r.armL = arm;
  }
  const hand = pivot(r.armR!, 0, -0.58, 0);
  part(r, hand, [0.06, 0.03, 0.7], [0, 0, 0.35], '#7d4a2a');
  return r;
}

function ghoul(): Rig {
  const r = base('ghoul', 1.45);
  const b = r.body;
  const skin = '#5c7a4a';
  for (const s of [-1, 1]) {
    const leg = pivot(b, s * 0.16, 0.6, -0.05);
    part(r, leg, [0.16, 0.6, 0.18], [0, -0.3, 0], '#495f3b');
    r.legs.push(leg);
  }
  const torso = pivot(b, 0, 0.95, 0);
  torso.rotation.x = 0.55;
  part(r, torso, [0.6, 0.62, 0.42], [0, 0.05, 0], skin);
  part(r, torso, [0.22, 0.1, 0.36], [0, 0.4, -0.05], '#3d4f31');
  part(r, b, [0.3, 0.28, 0.32], [0, 1.2, 0.36], skin);
  part(r, b, [0.05, 0.05, 0.02], [0.07, 1.23, 0.53], '#330', '#ffd23a');
  part(r, b, [0.05, 0.05, 0.02], [-0.07, 1.23, 0.53], '#330', '#ffd23a');
  for (const s of [-1, 1]) {
    const arm = pivot(b, s * 0.36, 1.12, 0.18);
    part(r, arm, [0.12, 0.85, 0.13], [0, -0.42, 0], '#526e42');
    part(r, arm, [0.14, 0.12, 0.2], [0, -0.88, 0.05], '#cfc8a8');
    if (s < 0) r.armR = arm;
    else r.armL = arm;
  }
  return r;
}

function rat(): Rig {
  const r = base('rat', 0.5);
  const b = r.body;
  part(r, b, [0.34, 0.26, 0.62], [0, 0.24, 0], '#6f6052');
  part(r, b, [0.22, 0.19, 0.26], [0, 0.26, 0.4], '#7d6c5c');
  part(r, b, [0.08, 0.1, 0.04], [0.08, 0.39, 0.33], '#a8857a');
  part(r, b, [0.08, 0.1, 0.04], [-0.08, 0.39, 0.33], '#a8857a');
  part(r, b, [0.05, 0.05, 0.03], [0.07, 0.3, 0.53], '#300', '#ff3322');
  part(r, b, [0.05, 0.05, 0.03], [-0.07, 0.3, 0.53], '#300', '#ff3322');
  for (const [x, z] of [[-0.13, 0.2], [0.13, 0.2], [-0.13, -0.2], [0.13, -0.2]]) {
    const leg = pivot(b, x, 0.16, z);
    part(r, leg, [0.07, 0.16, 0.08], [0, -0.08, 0], '#4f443a');
    r.legs.push(leg);
  }
  r.tail = pivot(b, 0, 0.22, -0.3);
  part(r, r.tail, [0.04, 0.04, 0.62], [0, 0, -0.31], '#9b7d72');
  return r;
}

function bat(): Rig {
  const r = base('bat', 1.6);
  const b = r.body;
  const fly = pivot(b, 0, 1.25, 0);
  part(r, fly, [0.2, 0.24, 0.22], [0, 0, 0], '#4b3c5c');
  part(r, fly, [0.08, 0.1, 0.04], [0.06, 0.15, 0.04], '#4b3c5c');
  part(r, fly, [0.08, 0.1, 0.04], [-0.06, 0.15, 0.04], '#4b3c5c');
  part(r, fly, [0.04, 0.04, 0.02], [0.05, 0.04, 0.12], '#300', '#ff4433');
  part(r, fly, [0.04, 0.04, 0.02], [-0.05, 0.04, 0.12], '#300', '#ff4433');
  r.wings = [];
  for (const s of [-1, 1]) {
    const w = pivot(fly, s * 0.1, 0.02, 0);
    part(r, w, [0.55, 0.03, 0.32], [s * 0.28, 0, -0.02], '#362a44');
    r.wings.push(w);
  }
  return r;
}

/**
 * Procedural animation.
 * @param moving  0..1 walk blend
 * @param attack  -1 = none, else 0..1 progress of the current swing (0.0-0.35 windup, then strike)
 */
export function animate(r: Rig, t: number, phase: number, moving: number, attack: number): void {
  const swing = Math.sin(phase) * moving;
  if (r.kind === 'rat') {
    r.legs.forEach((l, i) => (l.rotation.x = Math.sin(phase * 1.6 + (i % 2 ? Math.PI : 0) + (i > 1 ? 1 : 0)) * 0.9 * moving));
    if (r.tail) r.tail.rotation.y = Math.sin(t * 6) * 0.4;
    r.body.position.y = Math.abs(Math.sin(phase * 1.6)) * 0.03 * moving;
    r.body.position.z = attack >= 0 ? Math.sin(attack * Math.PI) * 0.3 : 0;
    return;
  }
  if (r.kind === 'bat') {
    const flap = Math.sin(t * 18);
    r.wings![0].rotation.z = flap * 0.9;
    r.wings![1].rotation.z = -flap * 0.9;
    r.body.position.y = Math.sin(t * 3) * 0.12;
    r.body.position.z = attack >= 0 ? Math.sin(attack * Math.PI) * 0.5 : 0;
    return;
  }
  const bob = Math.abs(Math.cos(phase)) * 0.05 * moving;
  r.body.position.y = bob + (moving < 0.5 ? Math.sin(t * 2) * 0.01 : 0);
  if (r.legs.length >= 2) {
    r.legs[0].rotation.x = swing * 0.7;
    r.legs[1].rotation.x = -swing * 0.7;
  }
  if (r.armL) r.armL.rotation.x = -swing * 0.5 + (r.kind === 'ghoul' ? -0.3 : 0);
  if (!r.armR) return;
  if (attack < 0) {
    r.armR.rotation.x = r.kind === 'ghoul' ? -0.3 + swing * 0.4 : swing * 0.4 - 0.15;
    r.body.rotation.y = 0;
    return;
  }
  // Windup → strike → recover
  let a: number;
  if (attack < 0.35) a = -0.2 + (-2.5 + 0.2) * easeOut(attack / 0.35);
  else if (attack < 0.5) a = -2.5 + (2.5 - 0.35) * easeIn((attack - 0.35) / 0.15);
  else a = -0.35 + 0.2 * ((attack - 0.5) / 0.5);
  r.armR.rotation.x = a;
  r.body.rotation.y = attack < 0.35 ? -0.35 * easeOut(attack / 0.35) : attack < 0.55 ? -0.35 + 0.6 * ((attack - 0.35) / 0.2) : 0.25 * (1 - (attack - 0.55) / 0.45);
}

const easeOut = (x: number) => 1 - (1 - x) * (1 - x);
const easeIn = (x: number) => x * x;

export function flash(r: Rig, amount: number): void {
  for (const m of r.mats) {
    if (amount > 0) {
      m.emissive.set('#ffffff');
      m.emissiveIntensity = amount * 1.6;
    } else {
      m.emissive.copy(m.userData.baseEmissive);
      m.emissiveIntensity = m.userData.baseIntensity;
    }
  }
}
