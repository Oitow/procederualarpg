// Style probe: isometric 3D pixel art. Local mini combat just to show the look;
// the real simulation moves to 2D once the style is approved.

import * as THREE from 'three';
import { animate, buildHero, buildMonster, flash, type Kind, type Rig } from './models';
import { PixelPipeline } from './pixel';
import { WORLD_RADIUS, buildWorld, groundHeight } from './world';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#06090d');
scene.fog = new THREE.Fog('#06090d', 26, 42);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
const CAM_DIR = new THREE.Vector3(Math.sin(Math.PI / 4), 0.82, Math.cos(Math.PI / 4)).normalize();
const pipe = new PixelPipeline(renderer, camera);

// Lights: cold moon + dim sky, warm lantern on the hero
scene.add(new THREE.HemisphereLight('#5a76a8', '#1a2312', 1.9));
const moon = new THREE.DirectionalLight('#a9bde6', 2.4);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
Object.assign(moon.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
moon.shadow.bias = -0.002;
scene.add(moon, moon.target);

const { braziers, fireflies } = buildWorld(scene);

const hero = buildHero();
scene.add(hero.root);
const lantern = new THREE.PointLight('#ffa255', 7, 8, 1.4);
scene.add(lantern);

// ------------------------------------------------------------------ actors

interface Mob {
  rig: Rig;
  pos: THREE.Vector3;
  hp: number;
  hpMax: number;
  speed: number;
  atk: number; // seconds since last attack
  atkPeriod: number;
  hurt: number;
  spawn: number; // 0..1 emerge
  phase: number;
  champion: boolean;
  bar: HTMLElement;
}

const mobs: Mob[] = [];
const heroPos = new THREE.Vector3(0, 0, 0);
let heroFacing = 0;
let heroPhase = 0;
let heroAtk = 9;
let heroHurt = 9;
let wander = new THREE.Vector3(6, 0, 0);
let calm = 0;
let kills = 0;
const overlay = document.getElementById('fx')!;

function spawnPack(): void {
  const kinds: Exclude<Kind, 'hero'>[] = ['rat', 'bat', 'skeleton', 'ghoul'];
  const a = Math.random() * Math.PI * 2;
  const count = 2 + Math.floor(Math.random() * 3);
  const champ = Math.random() < 0.3 ? Math.floor(Math.random() * count) : -1;
  for (let i = 0; i < count; i++) {
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const champion = i === champ;
    const rig = buildMonster(kind, champion);
    const pos = heroPos.clone().add(new THREE.Vector3(Math.cos(a + i * 0.35) * (8 + i * 0.6), 0, Math.sin(a + i * 0.35) * (8 + i * 0.6)));
    const hpMax = (kind === 'ghoul' ? 40 : kind === 'skeleton' ? 26 : 14) * (champion ? 2.5 : 1);
    const bar = document.createElement('div');
    bar.className = 'hp' + (champion ? ' champ' : '');
    bar.innerHTML = '<i></i>';
    overlay.appendChild(bar);
    scene.add(rig.root);
    mobs.push({
      rig, pos, hp: hpMax, hpMax, bar, champion,
      speed: kind === 'bat' ? 3.4 : kind === 'rat' ? 3 : kind === 'ghoul' ? 1.5 : 1.9,
      atk: Math.random(), atkPeriod: kind === 'bat' || kind === 'rat' ? 0.8 : 1.3,
      hurt: 9, spawn: 0, phase: Math.random() * 6,
    });
  }
}

// ------------------------------------------------------------------ effects

interface Bit { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; age: number; life: number; coin: boolean }
const bits: Bit[] = [];
const bitGeo = new THREE.BoxGeometry(1, 1, 1);
const coinMat = new THREE.MeshStandardMaterial({ color: '#e8b84a', emissive: '#8a5a10', emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.2 });

function shatter(m: Mob): void {
  const center = m.pos.clone().setY(m.rig.height * 0.45);
  const cols = m.rig.colors;
  for (let i = 0; i < 18; i++) {
    const mesh = new THREE.Mesh(bitGeo, new THREE.MeshStandardMaterial({ color: cols[i % cols.length], roughness: 1, flatShading: true }));
    const s = 0.08 + Math.random() * 0.1;
    mesh.scale.setScalar(s);
    mesh.position.copy(center).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * m.rig.height * 0.6, (Math.random() - 0.5) * 0.4));
    mesh.castShadow = true;
    scene.add(mesh);
    const dir = mesh.position.clone().sub(heroPos).setY(0).normalize();
    bits.push({
      mesh, age: 0, life: 1.6 + Math.random(), coin: false,
      vel: dir.multiplyScalar(1.5 + Math.random() * 2).add(new THREE.Vector3((Math.random() - 0.5) * 2, 2 + Math.random() * 3, (Math.random() - 0.5) * 2)),
      spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
    });
  }
  const coins = m.champion ? 8 : 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < coins; i++) {
    const mesh = new THREE.Mesh(bitGeo, coinMat);
    mesh.scale.set(0.14, 0.04, 0.14);
    mesh.position.copy(center);
    scene.add(mesh);
    bits.push({ mesh, age: 0, life: 2.2, coin: true, vel: new THREE.Vector3((Math.random() - 0.5) * 2.5, 3 + Math.random() * 2, (Math.random() - 0.5) * 2.5), spin: new THREE.Vector3(0, 8, 0) });
  }
  popText(center.clone().setY(m.rig.height + 0.4), `+${coins * 3}`, 'gold');
}

// Sword slash: flat arc, additive, not outlined
const slashMat = new THREE.MeshBasicMaterial({ color: '#f4efe0', transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
const slash = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.35, 12, 1, -1.1, 2.2), slashMat);
slash.rotation.x = -Math.PI / 2;
const slashPivot = new THREE.Group();
slashPivot.add(slash);
slash.layers.set(1);
scene.add(slashPivot);

interface Pop { el: HTMLElement; pos: THREE.Vector3; age: number }
const pops: Pop[] = [];
function popText(pos: THREE.Vector3, text: string, cls: string): void {
  const el = document.createElement('div');
  el.className = 'pop ' + cls;
  el.textContent = text;
  overlay.appendChild(el);
  pops.push({ el, pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, 0)), age: 0 });
}

// ------------------------------------------------------------------ loop

const v = new THREE.Vector3();
function toScreen(p: THREE.Vector3): { x: number; y: number } {
  v.copy(p).project(camera);
  return { x: (v.x * 0.5 + 0.5) * canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * canvas.clientHeight };
}

let t = 0;
let last = performance.now();
const camTarget = new THREE.Vector3();

function update(dt: number): void {
  t += dt;
  heroAtk += dt;
  heroHurt += dt;
  const alive = mobs.filter((m) => m.hp > 0);
  if (alive.length === 0) {
    calm += dt;
    if (calm > 2.5) {
      calm = 0;
      spawnPack();
    }
  }

  // Hero: fight nearest in reach, chase if mobs exist, else wander along the clearing
  let nearest: Mob | undefined;
  let best = Infinity;
  for (const m of alive) {
    const d = m.pos.distanceTo(heroPos);
    if (d < best && m.spawn >= 1) {
      best = d;
      nearest = m;
    }
  }
  let moving = 0;
  let goal: THREE.Vector3 | null = null;
  if (nearest && best <= 1.5) {
    if (heroAtk >= 0.85) heroAtk = 0;
    if (heroAtk >= 0.3 && heroAtk - dt < 0.3) {
      const crit = Math.random() < 0.15;
      const dmg = Math.round((7 + Math.random() * 6) * (crit ? 2 : 1));
      nearest.hp -= dmg;
      nearest.hurt = 0;
      popText(nearest.pos.clone().setY(nearest.rig.height + 0.2), crit ? `${dmg}!` : `${dmg}`, crit ? 'crit' : 'hit');
      slashMat.opacity = 0.9;
      if (nearest.hp <= 0) {
        kills++;
        shatter(nearest);
        scene.remove(nearest.rig.root);
        nearest.bar.remove();
      }
    }
    heroFacing = Math.atan2(nearest.pos.x - heroPos.x, nearest.pos.z - heroPos.z);
  } else if (nearest) {
    goal = nearest.pos;
  } else {
    if (heroPos.distanceTo(wander) < 0.5) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * WORLD_RADIUS * 0.4;
      wander = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
    goal = wander;
  }
  if (goal) {
    const d = goal.clone().sub(heroPos).setY(0);
    const len = d.length();
    if (len > 0.05) {
      const step = Math.min(len, (nearest ? 2.8 : 2.0) * dt);
      heroPos.addScaledVector(d.normalize(), step);
      heroFacing = turn(heroFacing, Math.atan2(d.x, d.z), dt * 10);
      heroPhase += step * 3.2;
      moving = 1;
    }
  }
  heroPos.y = groundHeight(heroPos.x, heroPos.z);
  hero.root.position.copy(heroPos);
  hero.root.rotation.y = heroFacing;
  animate(hero, t, heroPhase, moving, nearest && best <= 1.5 ? Math.min(1, heroAtk / 0.85) : -1);
  flash(hero, heroHurt < 0.12 ? 0.6 : 0);

  slashPivot.position.copy(heroPos).setY(heroPos.y + 0.9);
  slashPivot.rotation.y = heroFacing - Math.PI / 2;
  slashMat.opacity = Math.max(0, slashMat.opacity - dt * 6);

  // Mobs
  for (const m of mobs) {
    if (m.hp <= 0) continue;
    m.spawn = Math.min(1, m.spawn + dt * 1.5);
    m.hurt += dt;
    m.atk += dt;
    const to = heroPos.clone().sub(m.pos).setY(0);
    const dist = to.length();
    let mv = 0;
    // Separation from other mobs
    for (const o of mobs) {
      if (o === m || o.hp <= 0) continue;
      const away = m.pos.clone().sub(o.pos).setY(0);
      const dd = away.length();
      if (dd < 0.8 && dd > 0.001) m.pos.addScaledVector(away.normalize(), (0.8 - dd) * 0.5);
    }
    if (dist > 1.15 && m.spawn >= 1) {
      m.pos.addScaledVector(to.normalize(), m.speed * dt);
      m.phase += m.speed * dt * 3.4;
      mv = 1;
    }
    let attack = -1;
    if (dist <= 1.3 && m.spawn >= 1) {
      if (m.atk >= m.atkPeriod) {
        m.atk = 0;
        heroHurt = 0;
        popText(heroPos.clone().setY(2.1), `-${2 + Math.floor(Math.random() * 4)}`, 'hurt');
      }
      attack = Math.min(1, m.atk / 0.45);
      if (attack >= 1) attack = -1;
    }
    m.pos.y = groundHeight(m.pos.x, m.pos.z) - (1 - m.spawn) * m.rig.height;
    m.rig.root.position.copy(m.pos);
    m.rig.root.rotation.y = Math.atan2(heroPos.x - m.pos.x, heroPos.z - m.pos.z);
    animate(m.rig, t + m.phase, m.phase, mv, attack >= 0 ? (attack < 0.5 ? attack * 0.7 : 0.35 + (attack - 0.5) * 1.3) : -1);
    flash(m.rig, m.hurt < 0.1 ? 1 : 0);
  }
  for (let i = mobs.length - 1; i >= 0; i--) if (mobs[i].hp <= 0) mobs.splice(i, 1);

  // Bits and coins
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i];
    b.age += dt;
    b.vel.y -= 14 * dt;
    b.mesh.position.addScaledVector(b.vel, dt);
    const gy = groundHeight(b.mesh.position.x, b.mesh.position.z) + 0.04;
    if (b.mesh.position.y < gy) {
      b.mesh.position.y = gy;
      b.vel.y *= -0.35;
      b.vel.x *= 0.6;
      b.vel.z *= 0.6;
      b.spin.multiplyScalar(0.6);
    }
    b.mesh.rotation.x += b.spin.x * dt;
    b.mesh.rotation.y += b.spin.y * dt;
    b.mesh.rotation.z += b.spin.z * dt;
    if (b.coin && b.age > 0.9) {
      // fly to the hero (auto pickup)
      const to = heroPos.clone().setY(heroPos.y + 1).sub(b.mesh.position);
      b.mesh.position.addScaledVector(to, Math.min(1, dt * 6));
    }
    if (b.age > b.life) {
      scene.remove(b.mesh);
      if (!b.coin) (b.mesh.material as THREE.Material).dispose();
      bits.splice(i, 1);
    } else if (!b.coin && b.age > b.life - 0.5) {
      b.mesh.scale.multiplyScalar(0.92);
    }
  }

  // Ambient life
  for (const b of braziers) {
    const f = 0.8 + 0.2 * Math.sin(t * 17 + b.base) * Math.sin(t * 7.7);
    b.light.intensity = b.base * f;
    b.flames.forEach((fl, i) => {
      fl.position.y = b.light.position.y - 0.38 + ((t * 1.5 + i * 0.25) % 1) * 0.35;
      fl.position.x = b.light.position.x + Math.sin(t * 9 + i * 2) * 0.08;
      fl.scale.setScalar(1 - ((t * 1.5 + i * 0.25) % 1) * 0.7);
    });
  }
  const fp = fireflies.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fp.count; i++) {
    fp.setY(i, fp.getY(i) + Math.sin(t * 1.3 + i) * 0.004);
    fp.setX(i, fp.getX(i) + Math.cos(t * 0.7 + i * 1.7) * 0.004);
  }
  fp.needsUpdate = true;
  (fireflies.material as THREE.PointsMaterial).opacity = 1;

  lantern.position.copy(heroPos).add(new THREE.Vector3(0, 1.2, 0));
  lantern.intensity = 7 * (0.9 + 0.1 * Math.sin(t * 11) * Math.sin(t * 4.3));

  // Camera: smooth follow, snapped by the pipeline
  camTarget.lerp(heroPos.clone().setY(0.8), 1 - Math.exp(-dt * 4));
  pipe.follow(camTarget, CAM_DIR, 30);
  moon.position.set(Math.round(camTarget.x) - 9, 22, Math.round(camTarget.z) - 6);
  moon.target.position.set(Math.round(camTarget.x), 0, Math.round(camTarget.z));
}

function turn(from: number, to: number, k: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * Math.min(1, k);
}

function drawOverlay(dt: number): void {
  for (const m of mobs) {
    const s = toScreen(m.pos.clone().setY(m.pos.y + m.rig.height + 0.25));
    const show = m.hp < m.hpMax || m.champion;
    m.bar.style.display = show && m.spawn >= 1 ? 'block' : 'none';
    m.bar.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`;
    (m.bar.firstChild as HTMLElement).style.width = `${(m.hp / m.hpMax) * 100}%`;
  }
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i];
    p.age += dt;
    const s = toScreen(p.pos);
    const k = p.age / 0.9;
    p.el.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y - k * 40)}px)`;
    p.el.style.opacity = String(1 - k * k);
    if (k >= 1) {
      p.el.remove();
      pops.splice(i, 1);
    }
  }
  document.getElementById('kills')!.textContent = String(kills);
}

function resize(): void {
  pipe.setSize(canvas.clientWidth, canvas.clientHeight);
  pipe.viewSize = Math.min(canvas.clientWidth, canvas.clientHeight) < 500 ? 7 : 10;
  pipe.setSize(canvas.clientWidth, canvas.clientHeight);
}
new ResizeObserver(resize).observe(canvas);
resize();

// Mode buttons: pixel size or plain render for comparison
document.querySelectorAll<HTMLButtonElement>('[data-px]').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-px]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    const px = Number(b.dataset.px);
    pipe.setMode(px > 0, px || 3, canvas.clientWidth, canvas.clientHeight);
  }),
);

spawnPack();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  pipe.render(scene);
  drawOverlay(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

(window as unknown as { probe: unknown }).probe = { get kills() { return kills; }, get mobs() { return mobs.length; } };
