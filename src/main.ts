// Game loop: fixed-tick simulation, rendered with interpolation every frame.

import { BALANCE } from './sim/data';
import { createGame, step, type GameState } from './sim/sim';
import { Hud } from './view/hud';
import { Scene, type Interp } from './view/scene';

const SAVE_KEY = 'gloomvale-idle.save.v1';

function load(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const s = raw ? (JSON.parse(raw) as GameState) : null;
    return s && s.version === 1 ? s : null;
  } catch {
    return null;
  }
}

function save(s: GameState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable – play without saving */
  }
}

const newSeed = () => (Math.random() * 2 ** 31) | 0;

let state = load() ?? createGame(newSeed());
let speed = 1;

const scene = new Scene(document.getElementById('scene') as HTMLCanvasElement);
const hud = new Hud(document.getElementById('panel')!, {
  setSpeed: (x) => (speed = x),
  restart: () => {
    state = createGame(newSeed());
    save(state);
  },
});

const ip: Interp = { alpha: 0, heroX: state.hero.x, enemyX: new Map() };
let acc = 0;
let last = performance.now();
let lastSave = last;

function frame(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  acc += dt * speed;
  let steps = 0;
  while (acc >= BALANCE.tick && steps < 200) {
    ip.heroX = state.hero.x;
    ip.enemyX.clear();
    for (const e of state.enemies) ip.enemyX.set(e.id, e.x);
    const events = step(state);
    if (events.length) {
      scene.onEvents(state, events);
      hud.onEvents(state, events);
    }
    acc -= BALANCE.tick;
    steps++;
  }
  ip.alpha = acc / BALANCE.tick;
  scene.render(state, ip, dt);
  hud.update(state);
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
(window as unknown as { game: unknown }).game = { get state() { return state; } };
