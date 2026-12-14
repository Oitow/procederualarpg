// Building blocks for the box-built characters: every bone (pivot group) gets one merged,
// vertex-coloured mesh per "layer" (body, or one per gear slot) plus an unlit glow mesh for
// eyes/gems. One standard material per rig, so hit flashes are a single uniform change.

import * as THREE from 'three';
import type { Slot } from '../sim/items';
import { GeoBuilder } from './terrain';

function tpl(g: THREE.BufferGeometry): Float32Array {
  return (g.index ? g.toNonIndexed() : g).attributes.position.array as Float32Array;
}
export const SHAPES = {
  box: tpl(new THREE.BoxGeometry(1, 1, 1)),
  cone: tpl(new THREE.ConeGeometry(0.5, 1, 6)),
  cone4: tpl(new THREE.ConeGeometry(0.5, 1, 4)),
  cyl: tpl(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)),
  cyl6: tpl(new THREE.CylinderGeometry(0.5, 0.5, 1, 6)),
  ico: tpl(new THREE.IcosahedronGeometry(0.5, 0)),
  wedge: tpl(new THREE.CylinderGeometry(0.5, 0.5, 1, 3)),
};
export type Shape = keyof typeof SHAPES;

export type Kind = 'hero' | 'rat' | 'bat' | 'skeleton' | 'ghoul' | 'wolf';
export type AttackStyle = 'slash' | 'smash' | 'stab' | 'claw' | 'bite' | 'swoop';

export interface Rig {
  kind: Kind;
  /** On the ground, rotation.y = facing. */
  root: THREE.Group;
  /** Recoil / lunge / death fall happen here (origin at the feet). */
  body: THREE.Group;
  hips: THREE.Group;
  spine?: THREE.Group;
  head?: THREE.Group;
  jaw?: THREE.Group;
  /** Index 0 = right (−X), 1 = left (+X). Quadrupeds: 0,1 front, 2,3 back. */
  thighs: THREE.Group[];
  shins: THREE.Group[];
  feet: THREE.Group[];
  shoulders: THREE.Group[];
  elbows: THREE.Group[];
  hands: THREE.Group[];
  wings?: THREE.Group[];
  wingTips?: THREE.Group[];
  tail?: THREE.Group[];
  cloak?: THREE.Group;
  /** Ground ring of the aura (rotates on its own). */
  aura?: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  /** Colours of the body (for shatter particles). */
  colors: string[];
  height: number;
  style: AttackStyle;
  /** Meshes per layer ('body' or a gear slot) so a slot can be rebuilt alone. */
  layers: Map<string, THREE.Mesh[]>;
}

export interface Part {
  bone: THREE.Object3D;
  shape: Shape;
  m: THREE.Matrix4;
  color: THREE.Color;
  glow: boolean;
  /** Pre-built triangles (bone-local positions + colours) instead of a shape template. */
  raw?: { pos: number[]; col: number[] };
}

const Q = new THREE.Quaternion();
const E = new THREE.Euler();

/** Collects parts per bone and turns them into merged meshes for one layer. */
export class Layer {
  parts: Part[] = [];
  constructor(public rig: Rig, public name: string) {}

  add(bone: THREE.Object3D, shape: Shape, size: [number, number, number], pos: [number, number, number], color: string | THREE.Color, rot?: [number, number, number], glow = false): this {
    E.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0);
    Q.setFromEuler(E);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), Q, new THREE.Vector3(...size));
    const c = color instanceof THREE.Color ? color.clone() : new THREE.Color(color);
    this.parts.push({ bone, shape, m, color: c, glow });
    if (!glow && this.name === 'body' && size[0] * size[1] * size[2] > 0.0015) this.rig.colors.push('#' + c.getHexString());
    return this;
  }
  /** Box shorthand */
  box(bone: THREE.Object3D, size: [number, number, number], pos: [number, number, number], color: string | THREE.Color, rot?: [number, number, number]): this {
    return this.add(bone, 'box', size, pos, color, rot);
  }
  glowBox(bone: THREE.Object3D, size: [number, number, number], pos: [number, number, number], color: string | THREE.Color): this {
    return this.add(bone, 'box', size, pos, color, undefined, true);
  }
  /** Raw triangles (from the cloth builder). */
  raw(bone: THREE.Object3D, pos: number[], col: number[], glow = false): this {
    if (pos.length) this.parts.push({ bone, shape: 'box', m: new THREE.Matrix4(), color: new THREE.Color(), glow, raw: { pos, col } });
    return this;
  }

  commit(): void {
    clearLayer(this.rig, this.name);
    const byBone = new Map<THREE.Object3D, { solid: GeoBuilder; glow: GeoBuilder }>();
    for (const p of this.parts) {
      let b = byBone.get(p.bone);
      if (!b) byBone.set(p.bone, (b = { solid: new GeoBuilder(), glow: new GeoBuilder() }));
      const g = p.glow ? b.glow : b.solid;
      if (p.raw) {
        for (const v of p.raw.pos) g.pos.push(v);
        for (const v of p.raw.col) g.col.push(v);
      } else g.add(SHAPES[p.shape], p.m, p.color);
    }
    const meshes: THREE.Mesh[] = [];
    for (const [bone, b] of byBone) {
      for (const [builder, mat] of [[b.solid, this.rig.mat], [b.glow, this.rig.glow]] as const) {
        if (!builder.pos.length) continue;
        const mesh = new THREE.Mesh(builder.geometry(), mat);
        mesh.castShadow = mat === this.rig.mat;
        mesh.receiveShadow = mat === this.rig.mat;
        bone.add(mesh);
        meshes.push(mesh);
      }
    }
    this.rig.layers.set(this.name, meshes);
  }
}

export function clearLayer(rig: Rig, name: string | Slot): void {
  const old = rig.layers.get(name);
  if (!old) return;
  for (const m of old) {
    m.parent?.remove(m);
    m.geometry.dispose();
  }
  rig.layers.delete(name);
}

export function pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function newRig(kind: Kind, height: number, style: AttackStyle): Rig {
  const root = new THREE.Group();
  const body = pivot(root, 0, 0, 0);
  const hips = pivot(body, 0, 0, 0);
  return {
    kind,
    root,
    body,
    hips,
    thighs: [],
    shins: [],
    feet: [],
    shoulders: [],
    elbows: [],
    hands: [],
    mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    colors: [],
    height,
    style,
    layers: new Map(),
  };
}

export function disposeRig(r: Rig): void {
  for (const name of [...r.layers.keys()]) clearLayer(r, name);
  r.mat.dispose();
  r.glow.dispose();
  r.root.parent?.remove(r.root);
}
