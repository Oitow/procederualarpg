// Gloomvale – the game: deterministic sim (fixed ticks) rendered as isometric 3D pixel art.
// The view interpolates between the last two sim states and reacts to sim events.

import * as THREE from 'three';
import { BALANCE, BOSS, ELITE, ROLES } from '../sim/data';
import { SKILL, SKILLS } from '../sim/skills';
import { BAG_SIZE, command, comboOf, createGame, heroStats, simulate, spawnEncounter, step, type Enemy, type GameEvent, type GameState } from '../sim/sim';
import type { EncounterType } from '../sim/data';
import { Crowd } from './crowd';
import { SLOTS, isTwoHanded, makeItem, type ModId, type Slot } from '../sim/items';
import { BIOME_NAMES, routeBiome, setRoute, zoneAt } from '../sim/world';
import { Fx } from './fx';
import { AURA_COLORS, RARITY_COLORS } from './gear';
import { Hud, Overlay } from './hud';
import { animate, buildHero, buildMonster, dressHero, flash, type Pose, type Rig } from './models';
import { disposeRig } from './parts';
import { CUTOUT, PixelPipeline } from './pixel';
import { Terrain, WATER_Y, groundHeight, type LightSource } from './terrain';

const SAVE_KEY = 'gloomvale-idle.save.v5';

function load(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const s = raw ? (JSON.parse(raw) as GameState) : null;
    return s && s.version === 5 ? s : null;
  } catch {
    return null;
  }
}
function save(s: GameState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable (sandbox) – play without saving */
  }
}
const newSeed = () => (Math.random() * 2 ** 31) | 0;

let state = load() ?? createGame(newSeed());
let speed = 1;
// Biomes along the road follow the zones of the run
setRoute(state.zoneX);

// ------------------------------------------------------------------ renderer + scene

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
const SKY = new THREE.Color('#070a0f');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 30, 60);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 120);
const CAM_DIR = new THREE.Vector3(Math.sin(Math.PI / 4), 0.82, Math.cos(Math.PI / 4)).normalize();
const CAM_DIST = 40;
const pipe = new PixelPipeline(renderer, camera);
// Finer art pixels than the old style probe: the hero is ~50 art pixels tall at the default zoom
pipe.pixelSize = 2;

scene.add(new THREE.HemisphereLight('#6680b4', '#1c2614', 2.0));
const moon = new THREE.DirectionalLight('#aec2ea', 2.5);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
moon.shadow.bias = -0.002;
scene.add(moon, moon.target);

const lantern = new THREE.PointLight('#ffa255', 7, 8, 1.4);
scene.add(lantern);
const fill = new THREE.PointLight('#ffd8b0', 2.2, 5, 1.2);
scene.add(fill);
// A few pooled lights for braziers/lanterns near the hero (fixed count: no shader recompiles)
const worldLights = [0, 1, 2].map(() => {
  const l = new THREE.PointLight('#ff8a3a', 0, 10, 1.6);
  scene.add(l);
  return l;
});

const terrain = new Terrain(scene);
const fx = new Fx(scene);
/** Instanced hordes: these kinds share one template rig per kind (draw calls don't grow with numbers). */
const crowd = new Crowd(scene);
const HERD = new Set(['rat', 'bat', 'spider', 'wolf', 'bog']);

// Flames / glows of light sources: one instanced mesh, unlit, no outlines
const FLAMES = 64;
const flames = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), FLAMES);
flames.layers.set(1);
flames.frustumCulled = false;
flames.setColorAt(0, new THREE.Color());
scene.add(flames);

// Fireflies wrap around the camera target
// Single art pixels that glow up and fade out slowly (never full-bright squares)
const FIREFLIES = 26;
const ffBase = Array.from({ length: FIREFLIES }, () => [Math.random() * 28, 0.4 + Math.random() * 1.6, Math.random() * 28, Math.random() * 6, 0.25 + Math.random() * 0.35]);
const ffGeo = new THREE.BufferGeometry();
ffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FIREFLIES * 3), 3));
ffGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(FIREFLIES * 3), 3));
const FF_COLOR = new THREE.Color('#c8e67a');
const fireflies = new THREE.Points(ffGeo, new THREE.PointsMaterial({ vertexColors: true, size: 1, sizeAttenuation: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
fireflies.layers.set(1);
fireflies.frustumCulled = false;
scene.add(fireflies);

// ------------------------------------------------------------------ actors

let hero = buildHero(state.hero.equipment);
scene.add(hero.root);

interface MobView {
  /** Own rig (champions, bosses, armed humanoids) or undefined: drawn through the crowd template. */
  rig?: Rig;
  herd?: string;
  /** Seconds since the last boss slam landed (drives the smash follow-through). */
  slam: number;
  phase: number;
  speed: number;
  facing: number;
  x: number;
  z: number;
  emerged: boolean;
}
const mobs = new Map<number, MobView>();
const prevPos = new Map<number, [number, number]>();
let prevHero: [number, number] = [state.hero.x, state.hero.z];

const view = {
  x: state.hero.x,
  z: state.hero.z,
  facing: state.hero.facing,
  phase: 0,
  speed: 0,
  swings: 0,
};

/** Rig used for a monster's size / colours (own rig or the crowd template). */
const rigOf = (m: MobView): Rig => m.rig ?? crowd.template(m.herd!, () => buildMonster(m.herd as Enemy['type'], false, 1));

const overlay = new Overlay(document.getElementById('fx')!);
const hud = new Hud(document.getElementById('ui')!, {
  setSpeed: (x) => (speed = x),
  zoom: (dir) => (zoomTarget = clampZoom(zoomTarget * (dir > 0 ? 1.3 : 1 / 1.3))),
  restart: () => {
    state = createGame(newSeed());
    setRoute(state.zoneX);
    terrain.refreshFrom(-1e12);
    save(state);
    resetView();
    hud.dirty();
  },
  command: (c) => {
    const events = command(state, c);
    if (events.length) onEvents(events);
    syncGear();
    save(state);
    return events;
  },
});

/** Item ids currently built on the hero rig, per slot: rebuild only what changed. */
const worn = new Map<Slot, number>();
function syncGear(): void {
  const eq = state.hero.equipment;
  const two = isTwoHanded(eq.weapon);
  for (const slot of SLOTS) {
    const id = (eq[slot]?.id ?? 0) * (slot === 'offhand' && two ? -1 : 1);
    if (worn.get(slot) === id) continue;
    worn.set(slot, id);
    dressHero(hero, slot, eq);
  }
}

function resetView(): void {
  for (const m of mobs.values()) if (m.rig) disposeRig(m.rig);
  mobs.clear();
  overlay.clear();
  disposeRig(hero);
  hero = buildHero(state.hero.equipment);
  scene.add(hero.root);
  worn.clear();
  syncGear();
  view.x = state.hero.x;
  view.z = state.hero.z;
  prevHero = [view.x, view.z];
  camTarget.set(view.x, groundHeight(view.x, view.z) + 0.8, view.z);
}

function mobFor(e: Enemy): MobView {
  let m = mobs.get(e.id);
  if (!m) {
    if (HERD.has(e.type) && !e.champion && !e.boss) {
      m = { herd: e.type, slam: 9, phase: Math.random() * 6, speed: 0, facing: e.facing, x: e.x, z: e.z, emerged: false };
    } else {
      const rig = buildMonster(e.type, e.champion, e.id, e.boss?.zone);
      rig.root.rotation.order = 'YXZ';
      if (e.affix) {
        rig.mat.color.set(ELITE[e.affix].color).lerp(new THREE.Color('#ffffff'), 0.45);
        rig.mat.userData.baseColor = rig.mat.color.clone();
      }
      scene.add(rig.root);
      m = { rig, slam: 9, phase: Math.random() * 6, speed: 0, facing: e.facing, x: e.x, z: e.z, emerged: false };
    }
    mobs.set(e.id, m);
  }
  return m;
}

// ------------------------------------------------------------------ events → visuals

let shake = 0;
/** Freeze frames on heavy hits (seconds of real time). */
let hitStop = 0;
let dodgePop = 0;
let skillPop = 0;
/** Lifesteal healed since the last green number. */
let healAcc = 0;
let healT = 0;
/** Kill streak ("Massaker"): kills in quick succession. */
const streak = { n: 0, t: 0, shown: 0 };
type HitEvent = Extract<GameEvent, { kind: 'hit' }>;
function onEvents(events: GameEvent[]): void {
  const h = state.hero;
  const batch: HitEvent[] = [];
  for (const e of events) {
    switch (e.kind) {
      case 'hit': {
        if (e.target === 'hero') {
          overlay.pop(view.x, groundHeight(view.x, view.z) + 2.1, view.z, `-${e.amount}`, 'hurt');
        } else {
          batch.push(e);
        }
        break;
      }
      case 'attack': {
        const y = groundHeight(e.x, e.z);
        view.swings++;
        fx.strike(e.shape, e.x, y, e.z, e.facing, e.range, e.width, e.last, view.swings, e.ahead);
        if (e.last && e.n > 0) {
          hitStop = Math.max(hitStop, 0.07);
          if (e.ahead) {
            shake = Math.max(shake, 0.2);
            terrain.addCrater({ x: e.x + Math.sin(e.facing) * e.ahead, z: e.z + Math.cos(e.facing) * e.ahead, r: e.range * 0.4, depth: 0.12, kind: 'fire' });
          }
        }
        if (e.dash) for (let i = 0; i < 8; i++) fx.glow.add({ x: e.x + Math.sin(e.facing) * e.dash * (i / 8), y: y + 0.5 + Math.random() * 0.8, z: e.z + Math.cos(e.facing) * e.dash * (i / 8), vy: 0.2, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: 0.4, color: '#7a5aff' });
        break;
      }
      case 'kill': {
        const m = mobs.get(e.id);
        streak.n++;
        streak.t = 2.5;
        if (m) {
          const r = rigOf(m);
          const gy = groundHeight(m.x, m.z);
          const small = !!m.herd && r.height < 0.7;
          fx.shatter(m.x, gy, m.z, r.height, r.colors, view.x, view.z, (m.rig?.root.scale.x ?? 1) > 1.4);
          if (small) fx.sparks(m.x, gy + 0.3, m.z, '#5a2a1a', 3, 1.5);
          if (e.gold) {
            fx.coins(m.x, gy, m.z, Math.min(8, 1 + Math.floor(e.gold / 6)));
            if (!small) overlay.pop(m.x, gy + r.height + 0.5, m.z, `+${e.gold}`, 'gold');
          }
          if (m.rig) disposeRig(m.rig);
          mobs.delete(e.id);
        }
        break;
      }
      case 'encounter': {
        if (e.title) hud.banner(e.title, e.type === 'swarm' || e.type === 'mixed' ? `${e.count} Gegner` : 'Achtung', 'enc');
        if (e.type === 'swarm' || e.type === 'mixed' || e.type === 'chargers')
          for (const a of e.dirs) fx.dust(view.x + Math.sin(a) * 6.5, view.z + Math.cos(a) * 6.5, -Math.sin(a), -Math.cos(a), 14);
        break;
      }
      case 'hazard':
        fx.warn(e.x, e.z, e.radius, e.delay / speed, e.hazard === 'fire' ? '#ff6a2a' : '#ff3a22');
        break;
      case 'blast':
        fx.blast(e.hazard, e.x, e.z, e.radius);
        terrain.addCrater({ x: e.x, z: e.z, r: e.radius * 0.45, depth: e.hazard === 'blast' ? 0.3 : 0.1, kind: 'fire' });
        shake = Math.max(shake, e.hazard === 'blast' ? 0.3 : 0.12);
        break;
      case 'leap':
        fx.leapLine(e.x, e.z, e.dx, e.dz, 5.5, ROLES.charger.wind / speed + 0.25);
        break;
      case 'dodged':
        if (dodgePop <= 0) {
          dodgePop = 0.6;
          overlay.pop(view.x, groundHeight(view.x, view.z) + 2.2, view.z, 'Ausgewichen', 'dodge');
        }
        fx.sparks(view.x, groundHeight(view.x, view.z) + 1, view.z, '#d8e8ff', 5);
        break;
      case 'shoot':
        if (e.hero) fx.sparks(e.x, groundHeight(e.x, e.z) + 1.1, e.z, '#9ac8ff', 3, 1);
        break;
      case 'loot':
        fx.loot(e.x, e.z, RARITY_COLORS[e.item.rarity], e.item.rarity);
        break;
      case 'levelup':
        fx.levelUp(view.x, view.z);
        overlay.pop(view.x, groundHeight(view.x, view.z) + 2.5, view.z, `Stufe ${e.level}`, 'level', 1.6);
        break;
      case 'cast':
        if (e.spell === 'meteor') fx.meteor(e.x, e.z, SKILL.meteor.delay / speed);
        break;
      case 'skill': {
        const y = groundHeight(e.x, e.z);
        const name = SKILLS[e.id].name;
        if (e.id !== 'roll' || skillPop <= 0) overlay.pop(e.x, y + 2.4, e.z, name, `skillname s-${e.id}`, 0.9);
        skillPop = 0.5;
        if (e.id === 'bash') {
          fx.bash(e.x, e.z, e.facing, SKILLS.bash.radius);
          hitStop = Math.max(hitStop, 0.06);
          shake = Math.max(shake, 0.15);
        } else if (e.id === 'shout') {
          fx.shout(e.x, e.z, SKILLS.shout.radius);
          shake = Math.max(shake, 0.12);
        } else if (e.id === 'roll') fx.dust(e.x, e.z, -Math.sin(e.facing), -Math.cos(e.facing), 8);
        else if (e.id === 'ice') {
          fx.ring(e.x, e.z, 1.2, '#9fe0ff', 0.5);
          fx.sparks(e.x, y + 1, e.z, '#bfe8ff', 14, 2);
        } else if (e.id === 'leech') {
          fx.ring(e.x, e.z, 1.0, '#c0202a', 0.5);
          fx.sparks(e.x, y + 1, e.z, '#d8303a', 12, 1.8);
        } else if (e.id === 'whirl') fx.ring(e.x, e.z, SKILLS.whirl.radius, '#e8dcc0', 0.3);
        break;
      }
      case 'pulse':
        fx.strike('circle', e.x, groundHeight(e.x, e.z), e.z, state.hero.facing + view.swings * 1.3, e.radius, 0, false, view.swings++);
        if (e.n) fx.dust(e.x, e.z, 0, 0, 3);
        break;
      case 'chain': {
        const pts = e.points.map(([x, z], i) => [x, groundHeight(x, z) + (i ? 0.9 : 1.3), z] as [number, number, number]);
        fx.lightning(pts);
        break;
      }
      case 'steam':
        fx.steam(e.x, e.z, e.radius);
        overlay.pop(e.x, groundHeight(e.x, e.z) + 2.6, e.z, 'Dampfexplosion!', 'spell steam', 1.3);
        hitStop = Math.max(hitStop, 0.08);
        shake = Math.max(shake, 0.3);
        break;
      case 'heal':
        healAcc += e.amount;
        break;
      case 'absorb':
        fx.sparks(view.x, groundHeight(view.x, view.z) + 1.1, view.z, '#bfe8ff', 3, 1.5);
        break;
      case 'impact': {
        const sp = e.spell;
        terrain.addCrater({ x: e.x, z: e.z, r: sp === 'meteor' ? e.radius * 0.8 : e.radius * 0.55, depth: sp === 'meteor' ? 0.75 : 0.16, kind: sp === 'meteor' ? 'fire' : 'frost' });
        fx.impact(sp === 'meteor' ? 'meteor' : 'frost', e.x, e.z, e.radius);
        shake = sp === 'meteor' ? 0.35 : 0.15;
        if (sp === 'meteor') hitStop = Math.max(hitStop, 0.06);
        break;
      }
      case 'boss': {
        hud.banner(e.name, 'Der Boss erwartet dich', 'boss');
        const en = state.enemies.find((x) => x.id === e.id);
        if (en) fx.emerge(en.x, en.z, 24);
        shake = 0.4;
        break;
      }
      case 'bossSkill':
        if (e.skill === 'slam') fx.telegraph(e.x, e.z, e.radius, e.delay / speed);
        else if (e.skill === 'summon') {
          fx.emerge(e.x, e.z, 16);
          overlay.pop(e.x, groundHeight(e.x, e.z) + 3.6, e.z, 'Erhebt euch!', 'boss', 1.4);
        }
        break;
      case 'slam': {
        const m = mobs.get(e.id);
        if (m) m.slam = 0;
        terrain.addCrater({ x: e.x, z: e.z, r: e.radius * 0.55, depth: 0.45, kind: 'fire' });
        fx.slam(e.x, e.z, e.radius);
        shake = 0.45;
        break;
      }
      case 'bossDown':
        hud.banner(e.name, 'besiegt!', 'won');
        fx.levelUp(view.x, view.z);
        shake = 0.5;
        break;
      case 'zone':
        setRoute(state.zoneX);
        terrain.refreshFrom(state.zoneX[e.zone]);
        break;
      case 'respawn':
        for (const m of mobs.values()) {
          fx.emerge(m.x, m.z, 5);
          if (m.rig) disposeRig(m.rig);
        }
        mobs.clear();
        fx.levelUp(view.x, view.z);
        break;
      default:
        break;
    }
  }
  popHits(batch);
  void h;
  hud.onEvents(state, events);
}

/**
 * Damage numbers of one tick: a few single numbers, the rest merged into one "N× total" number
 * so a horde doesn't drown the screen.
 */
function popHits(batch: HitEvent[]): void {
  if (!batch.length) return;
  batch.sort((a, b) => b.amount - a.amount);
  const single = batch.length <= 3 ? batch : batch.slice(0, 2);
  for (const e of single) {
    const x = e.x ?? view.x;
    const z = e.z ?? view.z;
    const m = mobs.get(e.target as number);
    const top = groundHeight(x, z) + (m ? rigOf(m).height : 1.5) + 0.2;
    overlay.pop(x, top, z, e.crit ? `${e.amount}!` : `${e.amount}`, e.spell ? `spell ${e.spell}` : e.crit ? 'crit' : 'hit');
    if (e.crit && !e.spell) fx.sparks(x, top - 0.6, z, '#ffd27a', 4, 1.6);
  }
  if (batch.length > single.length) {
    const rest = batch.slice(single.length);
    let sx = 0;
    let sz = 0;
    let sum = 0;
    for (const e of rest) {
      sx += e.x ?? view.x;
      sz += e.z ?? view.z;
      sum += e.amount;
    }
    const x = sx / rest.length;
    const z = sz / rest.length;
    overlay.pop(x, groundHeight(x, z) + 1.6, z, `${rest.length}× ${sum}`, 'multi', 1.1);
  }
}

// ------------------------------------------------------------------ camera + zoom input

const ZMIN = 3.2;
const ZMAX = 14;
const clampZoom = (z: number) => Math.min(ZMAX, Math.max(ZMIN, z));
let zoomTarget = 5.6;
let zoomNow = zoomTarget;

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomTarget = clampZoom(zoomTarget * Math.exp(e.deltaY * 0.0015));
}, { passive: false });
const touches = new Map<number, [number, number]>();
let pinch0 = 0;
let zoom0 = zoomTarget;
const pinchDist = () => {
  const [a, b] = [...touches.values()];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
};
canvas.addEventListener('pointerdown', (e) => {
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) {
    pinch0 = pinchDist();
    zoom0 = zoomTarget;
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2 && pinch0 > 0) zoomTarget = clampZoom((zoom0 * pinch0) / Math.max(1, pinchDist()));
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
  canvas.addEventListener(ev, (e) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch0 = 0;
  });
}

const camTarget = new THREE.Vector3(state.hero.x, 0.8, state.hero.z);
const lookAhead = new THREE.Vector3();
let shadowSpan = 0;

function updateCamera(dt: number, hy: number): void {
  zoomNow += (zoomTarget - zoomNow) * (1 - Math.exp(-dt * 10));
  pipe.setViewSize(zoomNow);
  const fwd = view.speed * 1.3;
  lookAhead.set(view.x + Math.sin(view.facing) * fwd, hy + 0.8, view.z + Math.cos(view.facing) * fwd);
  camTarget.lerp(lookAhead, 1 - Math.exp(-dt * 3.2));
  const t = camTarget.clone();
  if (shake > 0) {
    shake = Math.max(0, shake - dt);
    t.x += (Math.random() - 0.5) * shake * 0.6;
    t.z += (Math.random() - 0.5) * shake * 0.6;
  }
  pipe.follow(t, CAM_DIR, CAM_DIST);
  CUTOUT.uCamDir.value.copy(CAM_DIR);

  // Shadow frustum follows the zoom
  const span = Math.round(zoomNow * 1.7 + 4);
  if (span !== shadowSpan) {
    shadowSpan = span;
    Object.assign(moon.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 80 });
    moon.shadow.camera.updateProjectionMatrix();
  }
  const sx = Math.round(camTarget.x);
  const sz = Math.round(camTarget.z);
  moon.position.set(sx - 14, 28, sz + 6);
  moon.target.position.set(sx, 0, sz);
  const fog = scene.fog as THREE.Fog;
  fog.near = CAM_DIST - 6 + zoomNow * 0.6;
  fog.far = CAM_DIST + 14 + zoomNow * 1.6;
}

// ------------------------------------------------------------------ per-frame world

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();

function updateLights(t: number): void {
  const near = terrain.lightsNear(camTarget.x, camTarget.z, 16);
  worldLights.forEach((l, i) => {
    const s = near[i];
    if (!s || Math.hypot(s.x - camTarget.x, s.z - camTarget.z) > 22) {
      l.intensity = 0;
      return;
    }
    const f = 0.85 + 0.15 * Math.sin(t * 13 + i * 3) * Math.sin(t * 5.3 + i);
    l.color.set(s.color);
    l.position.set(s.x, s.y + 0.4, s.z);
    l.intensity = (s.kind === 'brazier' ? 10 : s.kind === 'wisp' ? 6 : 7) * f;
  });
  let n = 0;
  const put = (s: LightSource, x: number, y: number, z: number, size: number, color: string) => {
    if (n >= FLAMES) return;
    tmpM.compose(tmpV.set(x, y, z), tmpQ.identity(), tmpS.set(size, size * 1.3, size));
    flames.setMatrixAt(n, tmpM);
    flames.setColorAt(n, tmpC.set(color));
    n++;
    void s;
  };
  for (const [i, s] of near.entries()) {
    if (s.kind === 'brazier') {
      for (let k = 0; k < 4; k++) {
        const u = (t * 1.5 + k * 0.25) % 1;
        put(s, s.x + Math.sin(t * 9 + k * 2) * 0.08, s.y + u * 0.4, s.z + Math.cos(t * 7 + k) * 0.06, 0.16 * (1 - u * 0.7), k < 2 ? '#ffcf6a' : '#ff7a2a');
      }
    } else if (s.kind === 'lantern') {
      put(s, s.x, s.y, s.z, 0.13 + Math.sin(t * 11 + i) * 0.01, '#ffcf8a');
    } else {
      put(s, s.x + Math.sin(t * 0.7 + i) * 0.4, s.y + Math.sin(t * 1.3 + i) * 0.25, s.z + Math.cos(t * 0.6 + i) * 0.4, 0.08, '#6ac8a8');
    }
  }
  flames.count = n;
  flames.instanceMatrix.needsUpdate = true;
  if (flames.instanceColor) flames.instanceColor.needsUpdate = true;

  // Fireflies
  const fp = ffGeo.attributes.position as THREE.BufferAttribute;
  const fc = ffGeo.attributes.color as THREE.BufferAttribute;
  const W = 28;
  for (let i = 0; i < FIREFLIES; i++) {
    const [bx, by, bz, ph, rate] = ffBase[i];
    // Soft pulse: dark most of the time, a gentle glow now and then
    const pulse = Math.max(0, Math.sin(t * rate * 2 + ph * 5));
    const k = 0.12 + 0.6 * pulse * pulse;
    fc.setXYZ(i, FF_COLOR.r * k, FF_COLOR.g * k, FF_COLOR.b * k);
    const wx = camTarget.x - W / 2 + (((bx - camTarget.x) % W) + W) % W + Math.sin(t * 0.7 + ph) * 0.6;
    const wz = camTarget.z - W / 2 + (((bz - camTarget.z) % W) + W) % W + Math.cos(t * 0.5 + ph) * 0.6;
    fp.setXYZ(i, wx, Math.max(groundHeight(wx, wz), WATER_Y) + by + Math.sin(t * 1.3 + ph) * 0.2, wz);
  }
  fp.needsUpdate = true;
  fc.needsUpdate = true;
}

/** Aura: rotating ground ring + rising sparks in the aura colour; frost / flame gear sheds particles. */
let auraAcc = 0;
let elemAcc = 0;
function updateAura(dt: number, t: number, hy: number): void {
  const eq = state.hero.equipment;
  let frost = 0;
  let flame = 0;
  for (const it of Object.values(eq)) {
    if (it?.mods?.includes('frost')) frost++;
    if (it?.mods?.includes('flame')) flame++;
  }
  elemAcc += dt * (frost + flame) * 5;
  while (elemAcc >= 1) {
    elemAcc--;
    const isFrost = Math.random() * (frost + flame) < frost;
    const ang = Math.random() * Math.PI * 2;
    const y = hy + 0.3 + Math.random() * 1.6;
    fx.glow.add({ x: view.x + Math.sin(ang) * 0.3, y, z: view.z + Math.cos(ang) * 0.3, vx: Math.sin(ang) * 0.2, vy: isFrost ? -0.35 : 0.8, vz: Math.cos(ang) * 0.2, sx: 0.03, sy: 0.03, sz: 0.03, mode: 2, life: 0.7 + Math.random() * 0.5, color: isFrost ? '#9fb8c8' : Math.random() < 0.5 ? '#b0521c' : '#b8924a' });
  }
  const a = eq.aura;
  if (!hero.aura || !a) return;
  hero.aura.rotation.y = t * 0.7 - hero.root.rotation.y;
  hero.aura.position.y = 0.02 + Math.sin(t * 2) * 0.01;
  auraAcc += dt * (6 + a.tier * 2);
  const c = new THREE.Color(AURA_COLORS[a.base] ?? '#ffffff').multiplyScalar(0.65);
  while (auraAcc >= 1) {
    auraAcc--;
    const ang = Math.random() * Math.PI * 2;
    const r = 0.35 + Math.random() * 0.35;
    fx.glow.add({ x: view.x + Math.sin(ang) * r, y: hy + 0.05, z: view.z + Math.cos(ang) * r, vx: 0, vy: 0.6 + Math.random() * 0.7, vz: 0, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: 0.9 + Math.random() * 0.6, color: c });
  }
}

const NO_TINT = new THREE.Color(1, 1, 1);
const HURT_TINT = new THREE.Color(3, 3, 3);
const CHILL_TINT = new THREE.Color(0.7, 0.95, 1.5);
const SHOCK_TINT = new THREE.Color(1.3, 1.3, 2);

/** Running skill looks: ice shield shards circling, lifesteal glow, whirlwind dust, roll trail, heal numbers. */
function updateSkillFx(dt: number, t: number, hy: number, rolling: boolean): void {
  const f = state.hero.fx;
  if (f.shield > 0 && Math.random() < dt * 14) {
    const a = t * 3 + Math.random() * 6.28;
    fx.glow.add({ x: view.x + Math.sin(a) * 0.55, y: hy + 0.3 + Math.random() * 1.4, z: view.z + Math.cos(a) * 0.55, vy: 0.15, sx: 0.035, sy: 0.07, sz: 0.035, mode: 2, life: 0.6, color: '#8fc8e8' });
  }
  if (f.leech > 0 && Math.random() < dt * 10) {
    const a = Math.random() * 6.28;
    fx.glow.add({ x: view.x + Math.sin(a) * 0.9, y: hy + 0.6 + Math.random(), z: view.z + Math.cos(a) * 0.9, vx: -Math.sin(a) * 1.4, vz: -Math.cos(a) * 1.4, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: 0.55, color: '#b0202a' });
  }
  if (rolling) fx.glow.add({ x: view.x, y: hy + 0.5, z: view.z, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: 0.35, color: '#c8b890' });
  if (f.whirl > 0 && Math.random() < dt * 20) {
    const a = Math.random() * 6.28;
    fx.solid.add({ x: view.x + Math.sin(a) * 1.4, y: hy + 0.1, z: view.z + Math.cos(a) * 1.4, vx: Math.cos(a) * 3, vy: rnd01() * 2, vz: -Math.sin(a) * 3, sx: 0.06, sy: 0.06, sz: 0.06, life: 0.6, color: '#4a3a28' });
  }
  healT -= dt;
  if (healAcc >= 1 && healT <= 0) {
    overlay.pop(view.x, hy + 2.3, view.z, `+${Math.round(healAcc)}`, 'heal');
    healAcc = 0;
    healT = 0.4;
  }
  if (skillPop > 0) skillPop -= dt;
}
const rnd01 = () => Math.random();

function attackPhase(timer: number, period: number, engaged: boolean): { wind: number; strike: number } {
  if (!engaged) return { wind: -1, strike: timer < 0.3 ? timer / 0.3 : -1 };
  const W = Math.min(0.32, period * 0.45);
  const F = Math.min(0.3, period * 0.45);
  if (timer < F) return { wind: -1, strike: timer / F };
  const until = period - timer;
  if (until < W) return { wind: 1 - Math.max(0, until) / W, strike: -1 };
  return { wind: -1, strike: -1 };
}

function turnTo(from: number, to: number, k: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * Math.min(1, k);
}

let lastZone = -1;
let biomeCheck = 0;

function render(dt: number, alpha: number, t: number): void {
  const s = state;
  const h = s.hero;
  const stats = heroStats(h.level, h.equipment);
  const tick = BALANCE.tick;

  // Hero
  const nx = prevHero[0] + (h.x - prevHero[0]) * alpha;
  const nz = prevHero[1] + (h.z - prevHero[1]) * alpha;
  const moved = Math.hypot(nx - view.x, nz - view.z);
  view.x = nx;
  view.z = nz;
  const v = dt > 0 ? moved / dt : 0;
  view.speed += (Math.min(1, v / (BALANCE.hero.moveSpeed * speed * 0.8)) - view.speed) * Math.min(1, dt * 10);
  view.phase += moved * 3.3;
  view.facing = turnTo(view.facing, h.facing, dt * 12);
  const hy = groundHeight(view.x, view.z);
  hero.root.position.set(view.x, hy, view.z);
  hero.root.rotation.y = view.facing;
  const fwdX = Math.sin(view.facing);
  const fwdZ = Math.cos(view.facing);
  const feet: [number, number] = [0, 0];
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -0.12 : 0.12;
    const swing = (i === 0 ? -1 : 1) * Math.sin(view.phase) * 0.25 * view.speed;
    const fx_ = view.x + fwdZ * side + fwdX * swing;
    const fz_ = view.z - fwdX * side + fwdZ * swing;
    feet[i] = Math.max(-0.3, Math.min(0.3, groundHeight(fx_, fz_) - hy));
  }
  const combo = comboOf(h.equipment.weapon);
  const nextHit = combo.hits[h.combo % combo.hits.length];
  const ht = h.attackTimer + alpha * tick;
  const ap = attackPhase(ht, nextHit.time / stats.attackSpeed, h.engaged && h.respawn <= 0);
  // Wind-up shows the coming strike, the follow-through the strike just made
  const shown = combo.hits[ap.wind >= 0 ? h.combo % combo.hits.length : h.swing % combo.hits.length];
  const fin = combo.hits.length > 1 && shown === combo.hits[combo.hits.length - 1];
  const finisher = fin ? (shown.shape === 'circle' ? (shown.ahead ? 'smash' : 'circle') : shown.shape === 'line' ? 'line' : shown.shape === 'cone' ? 'cone' : undefined) : undefined;
  const castT = h.castTimer + alpha * tick;
  const sk = h.castSkill;
  const whirling = h.mode === 'whirl' || h.fx.whirl > 0;
  const rolling = h.fx.roll > 0 || h.mode === 'roll';
  const castAnim = !whirling && !rolling && sk !== 'bash' && sk !== '' && castT < 0.6;
  const pose: Pose = {
    t,
    phase: view.phase,
    speed: view.speed,
    wind: ap.wind,
    strike: ap.strike,
    variant: ap.wind >= 0 ? view.swings + 1 : view.swings,
    cast: castAnim ? castT / 0.6 : -1,
    hurt: h.hurt < 0.25 ? 1 - h.hurt / 0.25 : 0,
    dead: h.respawn > 0 ? 1 - h.respawn / BALANCE.hero.respawnTime : 0,
    feet,
    shield: !!h.equipment.offhand && !isTwoHanded(h.equipment.weapon) && h.equipment.offhand.base !== 'tome',
    finisher,
    spin: whirling ? -(t * 16) % (Math.PI * 2) : finisher === 'circle' && ap.strike >= 0 ? -Math.min(1, ap.strike * 1.6) * Math.PI * 2 : 0,
    roll: rolling ? Math.min(1, 1 - Math.max(0, h.fx.roll - alpha * tick) / SKILL.roll.time) : -1,
  };
  if (whirling) {
    pose.wind = -1;
    pose.strike = 0.25;
    pose.finisher = 'circle';
    pose.speed = Math.min(pose.speed, 0.4);
  } else if (sk === 'bash' && castT < 0.45) {
    pose.wind = -1;
    pose.strike = castT / 0.45;
    pose.finisher = 'line';
  }
  animate(hero, pose);
  updateAura(dt, t, hy);
  updateSkillFx(dt, t, hy, rolling);
  flash(hero, h.hurt < 0.1 ? 0.5 : 0);
  lantern.position.set(view.x, hy + 1.2, view.z);
  // Weak fill from the camera side so faces and chest gear read
  fill.position.set(view.x + 1.6, hy + 2.2, view.z + 1.6);
  lantern.intensity = 7 * (0.9 + 0.1 * Math.sin(t * 11) * Math.sin(t * 4.3));
  CUTOUT.uHero.value.set(view.x, hy + 0.9, view.z);

  // Monsters: own rigs, or stamped through the crowd templates (hordes)
  crowd.begin();
  const alive = new Set<number>();
  for (const e of s.enemies) {
    if (e.dead > 0) continue;
    alive.add(e.id);
    const m = mobFor(e);
    const b = e.boss;
    const p = prevPos.get(e.id) ?? [e.x, e.z];
    const mx = p[0] + (e.x - p[0]) * alpha;
    const mz = p[1] + (e.z - p[1]) * alpha;
    const d = Math.hypot(mx - m.x, mz - m.z);
    m.x = mx;
    m.z = mz;
    const knockV = Math.hypot(e.kx, e.kz);
    const walkV = Math.max(0, (dt > 0 ? d / dt : 0) / Math.max(0.01, speed) - knockV);
    m.speed += (Math.min(1, walkV / (Math.max(0.5, e.moveSpeed) * 0.6)) - m.speed) * Math.min(1, dt * 8);
    m.phase += ((dt > 0 ? Math.min(d, walkV * dt * speed) : 0) * (e.type === 'rat' ? 5 : e.type === 'spider' ? 4 : e.type === 'wolf' ? 3 : e.type === 'bog' ? 4 : 3.4)) / (b ? 1.9 : 1);
    m.facing = turnTo(m.facing, e.facing, dt * 10);
    const gy = groundHeight(mx, mz);
    const age = e.age + alpha * tick;
    const em = Math.min(1, Math.max(0, age / BALANCE.monster.emerge));
    if (!m.emerged && age >= 0) {
      m.emerged = true;
      if (!e.swarm) fx.emerge(mx, mz, e.champion ? 14 : 8);
    }
    const period = 1 / (e.attackSpeed * (e.chill > 0 ? BALANCE.hero.chill.slow : 1));
    const map = attackPhase(e.attackTimer + alpha * tick, period, e.engaged);
    // Boss specials: raise for the slam / crouch for the charge, then strike
    m.slam += dt * speed;
    let wind = map.wind;
    let strike = map.strike;
    let lift = 0;
    const r0 = rigOf(m);
    const baseStyle = r0.style;
    let style = baseStyle;
    if (b?.act === 'slam' || (b?.act === 'charge' && b.actT > 0)) {
      const full = b.act === 'slam' ? BOSS.slam.delay : BOSS.charge.wind;
      wind = 1 - Math.max(0, b.actT) / full;
      strike = -1;
      if (b.act === 'slam' && r0.kind === 'skeleton') style = 'smash';
    } else if (b?.act === 'charge') {
      wind = -1;
      strike = 0.25;
      m.speed = 1;
    } else if (m.slam < 0.45) {
      wind = -1;
      strike = m.slam / 0.45;
      if (r0.kind === 'skeleton') style = 'smash';
    } else if (e.act === 'aim') {
      // Archers draw, cultists raise the fire
      const full = e.role === 'ranged' ? ROLES.ranged.aim : 0.6;
      wind = Math.min(1, 1 - Math.max(0, e.actT - alpha * tick) / full);
      strike = -1;
    } else if (e.role === 'ranged' || e.role === 'caster') {
      wind = -1;
      strike = e.attackTimer < 0.3 ? e.attackTimer / 0.3 : -1;
    } else if (e.act === 'wind') {
      wind = 1 - Math.max(0, e.actT) / ROLES.charger.wind;
      strike = -1;
    } else if (e.act === 'leap') {
      const k = 1 - Math.max(0, e.actT) / ROLES.charger.time;
      wind = -1;
      strike = 0.3;
      m.speed = 1;
      lift = Math.sin(Math.min(1, k * 1.6) * Math.PI) * 0.6;
    }
    // Knocked back: thrown up a little; stunned: wobble
    lift += Math.min(0.7, knockV * 0.09);
    const stunned = e.stun > 0;
    const pose: Pose = {
      t: t + e.id * 1.7,
      phase: m.phase,
      speed: stunned ? 0 : m.speed,
      wind: stunned ? -1 : wind,
      strike: stunned ? -1 : strike,
      variant: 0,
      cast: -1,
      hurt: e.hurt < 0.2 ? 1 - e.hurt / 0.2 : knockV > 1 ? 1 : 0,
      dead: 0,
      shield: !!m.rig?.layers.has('offhand'),
    };
    const fly = e.type === 'bat';
    const place = (r: Rig) => {
      r.root.position.set(mx, Math.max(gy, fly ? WATER_Y : gy) - (1 - em) * r.height * 0.9 + lift, mz);
      r.root.rotation.y = m.facing + (stunned ? Math.sin(t * 14) * 0.25 : 0);
      r.root.rotation.x = 0;
      if (e.type === 'rat' || e.type === 'wolf' || e.type === 'bog' || e.type === 'spider') {
        const len = (e.type === 'wolf' ? 0.5 : e.type === 'bog' ? 0.4 : 0.3) * (b ? 2 : 1);
        const slope = groundHeight(mx + Math.sin(m.facing) * len, mz + Math.cos(m.facing) * len) - groundHeight(mx - Math.sin(m.facing) * len, mz - Math.cos(m.facing) * len);
        r.root.rotation.x = -Math.atan2(slope, len * 2) - (e.act === 'leap' ? 0.3 : 0);
      }
      r.style = style;
      animate(r, pose);
      r.style = baseStyle;
    };
    if (m.rig) {
      const r = m.rig;
      r.root.visible = age >= 0;
      place(r);
      flash(r, e.hurt < 0.1 ? (b ? 0.5 : 0.9) : 0);
      if (!r.mat.userData.baseColor) r.mat.userData.baseColor = r.mat.color.clone();
      if (e.chill > 0) r.mat.color.set('#9fd4ff');
      else r.mat.color.copy(r.mat.userData.baseColor);
    } else if (age >= 0) {
      const tint = e.hurt < 0.1 ? HURT_TINT : e.chill > 0 ? CHILL_TINT : e.shock > 0 ? SHOCK_TINT : NO_TINT;
      crowd.add(m.herd!, () => buildMonster(m.herd as Enemy['type'], false, 1), place, tint);
    }
    // Life bar (champions: with their affix)
    const bar = overlay.bar(e.id, e.champion, e.affix ? ELITE[e.affix].name : '');
    const show = (e.life < e.maxLife || e.champion) && em >= 1 && !b && !(e.swarm && e.life >= e.maxLife);
    bar.style.display = show ? 'block' : 'none';
    if (show) {
      const sp = pipe.project(mx, gy + r0.height * (m.rig ? 1 : 1) + 0.25 + lift, mz);
      bar.style.transform = `translate(${Math.round(sp.x)}px, ${Math.round(sp.y)}px)`;
      (bar.firstChild as HTMLElement).style.width = `${(e.life / e.maxLife) * 100}%`;
    }
    if (stunned && Math.random() < dt * 6) fx.glow.add({ x: mx + Math.sin(t * 8) * 0.25, y: gy + r0.height + 0.15, z: mz + Math.cos(t * 8) * 0.25, vy: 0.2, sx: 0.035, sy: 0.035, sz: 0.035, mode: 2, life: 0.35, color: '#ffe07a' });
  }
  crowd.end();
  for (const [id, m] of mobs) {
    if (!alive.has(id)) {
      if (m.rig) disposeRig(m.rig);
      mobs.delete(id);
    }
  }
  overlay.prune(alive);

  // Projectiles (interpolated along their flight)
  const shots: [number, number, number, number, string][] = [];
  for (const p of s.shots) {
    const k = alpha * tick * p.speed;
    const x = p.x - p.dx * p.speed * tick + p.dx * k;
    const z = p.z - p.dz * p.speed * tick + p.dz * k;
    if (p.age < tick) continue;
    shots.push([x, groundHeight(x, z) + (p.kind === 'arrow' ? 1.0 : 1.1), z, Math.atan2(p.dx, p.dz), p.kind]);
  }
  fx.projectiles(shots);
  if (streak.t > 0) {
    streak.t -= dt;
    if (streak.n >= 10 && streak.n >= streak.shown + 10) {
      streak.shown = streak.n - (streak.n % 10);
      overlay.pop(view.x, hy + 2.8, view.z, `Massaker ×${streak.shown}`, 'streak', 1.5);
    }
  } else streak.n = streak.shown = 0;
  if (dodgePop > 0) dodgePop -= dt;

  // World streaming, lights, particles, camera
  terrain.update(view.x, view.z, Math.max(22, zoomNow * 2), 1);
  updateCamera(dt, hy);
  updateLights(t);
  fx.update(dt, view.x, hy, view.z);
  overlay.update(dt, (x, y, z) => pipe.project(x, y, z));

  biomeCheck -= dt;
  if (biomeCheck <= 0) {
    biomeCheck = 1;
    const zi = zoneAt(view.x);
    if (zi !== lastZone) {
      if (lastZone >= 0 && zi > lastZone) hud.banner(BIOME_NAMES[routeBiome(zi)], 'Neues Gebiet', 'zone');
      lastZone = zi;
    }
  }
}

// ------------------------------------------------------------------ loop

function resize(): void {
  pipe.setSize(canvas.clientWidth, canvas.clientHeight);
}
new ResizeObserver(resize).observe(canvas);
resize();
if (Math.min(canvas.clientWidth, canvas.clientHeight) > 600) zoomTarget = zoomNow = 8.5;
terrain.update(state.hero.x, state.hero.z, Math.max(22, zoomNow * 2), 99);
resetView();

let acc = 0;
let last = performance.now();
let lastSave = last;
let time = 0;

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  time += dt;
  if (hitStop > 0) hitStop -= dt;
  else acc += dt * speed;
  let steps = 0;
  while (acc >= BALANCE.tick && steps < 40) {
    prevHero = [state.hero.x, state.hero.z];
    prevPos.clear();
    for (const e of state.enemies) prevPos.set(e.id, [e.x, e.z]);
    const events = step(state);
    if (events.length) onEvents(events);
    acc -= BALANCE.tick;
    steps++;
  }
  if (steps >= 40) acc = 0;
  render(dt, Math.min(1, acc / BALANCE.tick), time);
  hud.update(state);
  renderer.shadowMap.needsUpdate = true;
  renderer.info.reset();
  pipe.render(scene);
  if (now - lastSave > 5000) {
    lastSave = now;
    save(state);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) save(state);
});

// Hook for automated checks
(window as unknown as { game: unknown }).game = {
  get state() {
    return state;
  },
  setSpeed: (x: number) => (speed = x),
  zoom: (z: number) => (zoomTarget = zoomNow = clampZoom(z)),
  command: (c: Parameters<typeof command>[1]) => hud['actions'].command(c),
  menu: (open: boolean) => hud.toggle(open),
  /** Freeze the sim and turn the hero (visual checks); angle 0.785 = facing the camera. */
  pose: (facing: number) => {
    speed = 1e-6;
    state.enemies = [];
    state.hero.facing = facing;
    view.facing = facing;
    state.hero.engaged = false;
    state.hero.hurt = 9;
  },
  /** CSS px of the hero's feet and head (visual checks: size in art pixels). */
  heroScreen: () => {
    const y = groundHeight(view.x, view.z);
    return { feet: pipe.project(view.x, y, view.z), head: pipe.project(view.x, y + hero.height, view.z), px: pipe.pixelSize, view: zoomNow };
  },
  /** Visual checks: put the given base types on the hero (rarity / tier optional, "base:mod+mod" for looks). */
  kit: (bases: string[], rarity = 0, tier = 1, seed = 1) => {
    const g = { rng: seed, nextId: 900000 };
    for (const spec of bases) {
      // "base" or "base:mod+mod" (e.g. "wizard:holes+tattered")
      const [b, m] = spec.split(':');
      const it = makeItem(g, 20, { base: b, rarity: rarity as 0, tier, mods: m ? (m.split('+') as ModId[]) : undefined });
      const slot = it.slot === 'ring' ? (state.hero.equipment.ring1?.id! >= 900000 ? 'ring2' : 'ring1') : it.slot;
      state.hero.equipment[slot] = it;
    }
    syncGear();
  },
  /** Add items to the bag (menu checks). */
  loot: (n: number, level = 12) => {
    const g = { rng: n * 7 + 3, nextId: state.nextId };
    for (let i = 0; i < n && state.bag.length < BAG_SIZE; i++) state.bag.push(makeItem(g, level, { rarity: (i % 4) as 0 }));
    state.nextId = g.nextId;
    hud.dirty();
  },
  /** Visual checks: throw an encounter at the hero now ('swarm', 'ranged', 'elite', 'chargers', 'mixed', 'pack'). */
  spawn: (type: EncounterType, danger?: number) => {
    if (danger) state.danger = danger;
    const ev: GameEvent[] = [];
    spawnEncounter(state, ev, type);
    onEvents(ev);
  },
  info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, chunks: terrain.chunks.size, programs: renderer.info.programs?.length }),
  fastForward: (sec: number) => {
    simulate(state, sec);
    setRoute(state.zoneX);
    terrain.refreshFrom(-1e12);
    terrain.update(state.hero.x, state.hero.z, Math.max(22, zoomNow * 2), 99);
    resetView();
  },
};
