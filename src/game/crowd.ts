// Cheap hordes: one template rig per monster kind. Every frame each monster poses the template
// (same procedural animation as a single rig) and the world matrices of the template's bone meshes
// are copied into InstancedMeshes – one per template mesh. Draw calls no longer grow with the
// number of monsters, only with the number of kinds on screen. Hit flash / frost tint go through
// the per-instance colour.

import * as THREE from 'three';
import type { Rig } from './parts';

interface Herd {
  rig: Rig;
  meshes: THREE.Mesh[];
  inst: THREE.InstancedMesh[];
  n: number;
  cap: number;
}

const WHITE = new THREE.Color(1, 1, 1);

export class Crowd {
  private herds = new Map<string, Herd>();
  constructor(private scene: THREE.Scene) {}

  /** The template rig of a kind (built on first use). */
  template(key: string, build: () => Rig): Rig {
    return this.herd(key, build).rig;
  }

  private herd(key: string, build: () => Rig): Herd {
    let h = this.herds.get(key);
    if (!h) {
      const rig = build();
      rig.root.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      rig.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      });
      h = { rig, meshes, inst: [], n: 0, cap: 0 };
      this.grow(h, 48);
      this.herds.set(key, h);
    }
    return h;
  }

  private grow(h: Herd, cap: number): void {
    for (const m of h.inst) {
      this.scene.remove(m);
      m.dispose();
    }
    h.inst = h.meshes.map((src) => {
      const m = new THREE.InstancedMesh(src.geometry, src.material, cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, WHITE);
      m.castShadow = src.castShadow;
      m.receiveShadow = src.receiveShadow;
      m.layers.mask = src.layers.mask;
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
      return m;
    });
    h.cap = cap;
  }

  begin(): void {
    for (const h of this.herds.values()) h.n = 0;
  }

  /** Pose the template with `pose` and stamp one instance of it. */
  add(key: string, build: () => Rig, pose: (rig: Rig) => void, tint: THREE.Color = WHITE): void {
    const h = this.herd(key, build);
    if (h.n >= h.cap) this.grow(h, h.cap * 2);
    pose(h.rig);
    h.rig.root.updateMatrixWorld(true);
    for (let i = 0; i < h.meshes.length; i++) {
      h.inst[i].setMatrixAt(h.n, h.meshes[i].matrixWorld);
      h.inst[i].setColorAt(h.n, tint);
    }
    h.n++;
  }

  end(): void {
    for (const h of this.herds.values()) {
      for (const m of h.inst) {
        m.count = h.n;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  }
}
