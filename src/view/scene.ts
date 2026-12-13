// 2D side view drawn procedurally on a canvas. Reads the sim state, never changes it.

import type { Enemy, GameEvent, GameState, Hero } from '../sim/sim';
import { heroStats } from '../sim/sim';
import { BALANCE } from '../sim/data';
import { fbm, hash } from './noise';

export interface Interp {
  alpha: number;
  heroX: number;
  enemyX: Map<number, number>;
}

interface Floater {
  x: number; // world m
  y: number; // m above ground
  text: string;
  color: string;
  size: number;
  age: number;
  life: number;
}

const VIEW_METERS = 7.5; // visible world width on a phone in portrait
const GROUND = 0.8; // ground line as fraction of canvas height

const C = {
  skyTop: '#070b16',
  skyLow: '#1a2636',
  moon: '#d9dccf',
  far: '#141d29',
  mid: '#16241f',
  tree: '#0d1612',
  ground: '#1b2419',
  path: '#2a2b22',
  pathEdge: '#353528',
  grass: '#2c3d26',
  stone: '#3a3d38',
  fog: 'rgba(120,150,150,0.10)',
  torch: '255,150,60',
};

export class Scene {
  private ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private floaters: Floater[] = [];
  private levelFlash = 9;
  private banner = { text: '', age: 9 };
  private t = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas);
    this.resize();
  }

  private resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, this.canvas.clientWidth);
    this.h = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  /** Feed sim events (floating numbers, flashes). */
  onEvents(s: GameState, events: GameEvent[]): void {
    for (const e of events) {
      if (e.kind === 'hit') {
        if (e.target === 'hero') {
          this.float(s.hero.x, 1.9, `-${e.amount}`, '#ff5a4a', 15);
        } else {
          const en = s.enemies.find((x) => x.id === e.target);
          if (en) this.float(en.x, enemyHeight(en) + 0.3, e.crit ? `${e.amount}!` : `${e.amount}`, e.crit ? '#ffb347' : '#f2ede2', e.crit ? 22 : 16);
        }
      } else if (e.kind === 'kill') {
        const en = s.enemies.find((x) => x.id === e.id);
        if (en && e.gold > 0) this.float(en.x, 0.7, `+${e.gold} Gold`, '#e8c35a', 14, 1.3);
      } else if (e.kind === 'levelup') {
        this.levelFlash = 0;
        this.float(s.hero.x, 2.4, `Stufe ${e.level}!`, '#ffd36b', 24, 1.8);
      } else if (e.kind === 'danger') {
        this.banner = { text: `Gefahr ${e.level}`, age: 0 };
      } else if (e.kind === 'respawn') {
        this.banner = { text: `Rückzug · Gefahr ${e.danger}`, age: 0 };
      }
    }
  }

  private float(x: number, y: number, text: string, color: string, size: number, life = 0.9): void {
    this.floaters.push({ x: x + (Math.random() - 0.5) * 0.3, y, text, color, size, age: 0, life });
  }

  render(s: GameState, ip: Interp, dt: number): void {
    const { ctx, w, h } = this;
    this.t += dt;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const ppm = Math.min(w / VIEW_METERS, h / 3.6);
    const heroX = ip.heroX + (s.hero.x - ip.heroX) * ip.alpha;
    const camX = heroX - (w / ppm) * 0.3;
    const gy = Math.round(h * GROUND);
    const sx = (x: number) => (x - camX) * ppm;

    this.drawBackdrop(camX, ppm, gy);

    // Lantern light around the hero
    const flick = 0.9 + 0.1 * Math.sin(this.t * 13) * Math.sin(this.t * 7.3);
    const hx = sx(heroX);
    const glow = ctx.createRadialGradient(hx, gy - ppm, 0, hx, gy - ppm, ppm * 3.2 * flick);
    glow.addColorStop(0, `rgba(${C.torch},0.28)`);
    glow.addColorStop(1, `rgba(${C.torch},0)`);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glow;
    ctx.fillRect(hx - ppm * 4, gy - ppm * 4.5, ppm * 8, ppm * 6);
    ctx.globalCompositeOperation = 'source-over';

    // Enemies (back to front), then the hero
    const sorted = [...s.enemies].sort((a, b) => b.x - a.x);
    for (const e of sorted) {
      const px = ip.enemyX.get(e.id) ?? e.x;
      const ex = px + (e.x - px) * ip.alpha;
      this.drawEnemy(e, sx(ex), gy, ppm);
    }
    this.drawHero(s.hero, hx, gy, ppm, heroX, s.enemies.some((e) => e.dead === 0 && e.x - s.hero.x <= BALANCE.hero.range + 0.2));
    for (const e of sorted) {
      const px = ip.enemyX.get(e.id) ?? e.x;
      if (e.dead === 0 && (e.life < e.maxLife || e.champion)) this.drawEnemyBar(e, sx(px + (e.x - px) * ip.alpha), gy, ppm);
    }

    // Level-up ring
    if (this.levelFlash < 1) {
      const k = this.levelFlash;
      ctx.strokeStyle = `rgba(255,210,110,${1 - k})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(hx, gy, ppm * (0.4 + 2 * k), ppm * (0.12 + 0.5 * k), 0, 0, Math.PI * 2);
      ctx.stroke();
      this.levelFlash += dt;
    }

    // Floating combat text
    ctx.textAlign = 'center';
    this.floaters = this.floaters.filter((f) => (f.age += dt) < f.life);
    for (const f of this.floaters) {
      const k = f.age / f.life;
      ctx.globalAlpha = 1 - k * k;
      ctx.font = `700 ${f.size}px "Alegreya Sans", system-ui, sans-serif`;
      const y = gy - (f.y + k * 0.8) * ppm;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(f.text, sx(f.x), y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, sx(f.x), y);
    }
    ctx.globalAlpha = 1;

    // Vignette
    const v = ctx.createRadialGradient(w / 2, h * 0.55, Math.min(w, h) * 0.35, w / 2, h * 0.55, Math.max(w, h) * 0.8);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);

    // Banner / death notice
    if (s.hero.respawn > 0) {
      ctx.fillStyle = 'rgba(40,0,0,0.35)';
      ctx.fillRect(0, 0, w, h);
      this.text(`Gefallen · ${Math.ceil(s.hero.respawn)}`, w / 2, h * 0.32, 28, '#e86a5a', 1);
    } else if (this.banner.age < 2) {
      this.text(this.banner.text, w / 2, h * 0.2, 22, '#e9dfc7', Math.min(1, 2 - this.banner.age));
    }
    this.banner.age += dt;
  }

  private text(t: string, x: number, y: number, size: number, color: string, alpha: number): void {
    const { ctx } = this;
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${size}px Cinzel, Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(t, x, y);
    ctx.fillStyle = color;
    ctx.fillText(t, x, y);
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- backdrop

  private drawBackdrop(camX: number, ppm: number, gy: number): void {
    const { ctx, w, h } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, gy);
    sky.addColorStop(0, C.skyTop);
    sky.addColorStop(1, C.skyLow);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, gy + 1);

    // Stars (fixed to the screen, slow twinkle)
    for (let i = 0; i < 60; i++) {
      const x = hash(i, 3) * w;
      const y = hash(i, 4) * gy * 0.6;
      ctx.globalAlpha = 0.25 + 0.5 * hash(i, 5) * (0.7 + 0.3 * Math.sin(this.t * (1 + hash(i, 6)) + i));
      ctx.fillStyle = '#cfd8e6';
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    ctx.globalAlpha = 1;

    // Moon with halo
    const mx = w * 0.78;
    const my = gy * 0.22;
    const mr = Math.max(10, ppm * 0.45);
    const halo = ctx.createRadialGradient(mx, my, mr, mx, my, mr * 5);
    halo.addColorStop(0, 'rgba(200,215,220,0.18)');
    halo.addColorStop(1, 'rgba(200,215,220,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
    ctx.fillStyle = C.moon;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();

    // Far mountains, then hills with dead trees (parallax)
    this.ridge(camX * 0.12, ppm, gy, C.far, 101, gy * 0.5, gy * 0.22, 0.09);
    const midOff = camX * 0.4;
    this.ridge(midOff, ppm, gy, C.mid, 202, gy * 0.2, gy * 0.1, 0.25);
    const cell = 2.6;
    const first = Math.floor(midOff / cell) - 1;
    const last = Math.ceil((midOff + w / ppm) / cell) + 1;
    for (let k = first; k <= last; k++) {
      if (hash(k, 7) > 0.45) continue;
      const wx = k * cell + hash(k, 8) * cell;
      const x = (wx - midOff) * ppm;
      const baseY = this.ridgeY(wx, gy, 202, gy * 0.2, gy * 0.1, 0.25 * ppm) + 4;
      this.deadTree(x, baseY, ppm * (0.9 + hash(k, 9) * 0.9), k);
    }

    // Fog band
    const fog = ctx.createLinearGradient(0, gy - ppm * 1.5, 0, gy);
    fog.addColorStop(0, 'rgba(120,150,150,0)');
    fog.addColorStop(1, C.fog);
    ctx.fillStyle = fog;
    ctx.fillRect(0, gy - ppm * 1.5, w, ppm * 1.5);

    // Ground + road
    ctx.fillStyle = C.ground;
    ctx.fillRect(0, gy, w, h - gy);
    ctx.fillStyle = C.path;
    ctx.fillRect(0, gy + ppm * 0.08, w, ppm * 0.55);
    ctx.fillStyle = C.pathEdge;
    ctx.fillRect(0, gy + ppm * 0.08, w, 2);

    // Grass tufts and stones on the road side (1:1 with the world)
    const g0 = Math.floor(camX / 0.35) - 1;
    const g1 = Math.ceil((camX + w / ppm) / 0.35) + 1;
    for (let k = g0; k <= g1; k++) {
      const r = hash(k, 11);
      const x = (k * 0.35 - camX) * ppm;
      if (r < 0.55) {
        ctx.strokeStyle = C.grass;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let b = -1; b <= 1; b++) {
          const sway = Math.sin(this.t * 1.7 + k) * 2;
          ctx.moveTo(x + b * 3, gy + 2);
          ctx.lineTo(x + b * 5 + sway, gy - ppm * (0.12 + 0.12 * hash(k * 3 + b, 12)));
        }
        ctx.stroke();
      } else if (r > 0.93) {
        ctx.fillStyle = C.stone;
        ctx.beginPath();
        ctx.ellipse(x, gy + ppm * 0.75, ppm * 0.14, ppm * 0.07, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (r > 0.91 && hash(k, 13) > 0.5) {
        this.grave(x, gy, ppm);
      }
    }
  }

  private ridgeY(x: number, gy: number, seed: number, rise: number, amp: number, freq: number): number {
    return gy - rise - amp * (fbm(x * freq, seed) - 0.5) * 2;
  }

  private ridge(offset: number, ppm: number, gy: number, color: string, seed: number, rise: number, amp: number, freq: number): void {
    const { ctx, w } = this;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, gy + 1);
    for (let px = 0; px <= w + 8; px += 8) {
      ctx.lineTo(px, this.ridgeY(offset + px / ppm, gy, seed, rise, amp, freq));
    }
    ctx.lineTo(w, gy + 1);
    ctx.fill();
  }

  private deadTree(x: number, y: number, size: number, seed: number): void {
    const { ctx } = this;
    ctx.strokeStyle = C.tree;
    ctx.lineCap = 'round';
    const branch = (bx: number, by: number, ang: number, len: number, depth: number, id: number): void => {
      const ex = bx + Math.sin(ang) * len;
      const ey = by - Math.cos(ang) * len;
      ctx.lineWidth = Math.max(1, depth * 1.6 * (size / 60));
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      if (depth <= 1) return;
      const n = 2 + (hash(id, seed) > 0.6 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const a = ang + (hash(id * 3 + i, seed + 1) - 0.5) * 1.6;
        branch(ex, ey, a, len * (0.55 + 0.2 * hash(id * 5 + i, seed + 2)), depth - 1, id * 4 + i + 1);
      }
    };
    branch(x, y, (hash(seed, 21) - 0.5) * 0.3, size * 0.55, 4, 1);
  }

  private grave(x: number, gy: number, ppm: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#2d302c';
    const gw = ppm * 0.22;
    const gh = ppm * 0.38;
    ctx.beginPath();
    ctx.moveTo(x - gw / 2, gy + 2);
    ctx.lineTo(x - gw / 2, gy - gh + gw / 2);
    ctx.arc(x, gy - gh + gw / 2, gw / 2, Math.PI, 0);
    ctx.lineTo(x + gw / 2, gy + 2);
    ctx.fill();
  }

  // ---------------------------------------------------------------- hero

  private drawHero(hero: Hero, x: number, gy: number, ppm: number, worldX: number, fighting: boolean): void {
    const { ctx } = this;
    const flash = hero.hurt < 0.1;
    const col = (c: string) => (flash ? '#ffd0c8' : c);
    const dead = hero.respawn > 0;
    ctx.save();
    ctx.translate(x, gy);
    ctx.scale(ppm, -ppm); // metres, y up, facing +x
    if (dead) {
      ctx.globalAlpha = 0.7;
      ctx.translate(-0.8, 0.12);
      ctx.rotate(-Math.PI / 2);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const walking = !fighting && !dead;
    const ph = worldX * 2.6;
    const swing = walking ? Math.sin(ph) : 0;
    const bob = walking ? Math.abs(Math.cos(ph)) * 0.04 : Math.sin(this.t * 2) * 0.01;
    const hip = { x: 0, y: 0.86 + bob };

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 0.02, 0.38, 0.07, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cloak (behind)
    ctx.fillStyle = col('#4b1e1c');
    const wave = Math.sin(this.t * 3 + worldX) * 0.05 + (walking ? 0.08 : 0);
    ctx.beginPath();
    ctx.moveTo(-0.05, 1.42 + bob);
    ctx.quadraticCurveTo(-0.32 - wave, 1.1, -0.36 - wave * 1.5, 0.62);
    ctx.lineTo(-0.08, 0.7);
    ctx.closePath();
    ctx.fill();

    // Legs
    const leg = (a: number, shade: string) => {
      const kx = hip.x + Math.sin(a) * 0.43;
      const ky = hip.y - Math.cos(a) * 0.43;
      const fa = a - Math.max(0, -a) * 1.2 - 0.05;
      const fx = kx + Math.sin(fa) * 0.42;
      const fy = Math.max(0.05, ky - Math.cos(fa) * 0.42);
      ctx.strokeStyle = col(shade);
      ctx.lineWidth = 0.13;
      ctx.beginPath();
      ctx.moveTo(hip.x, hip.y);
      ctx.lineTo(kx, ky);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      ctx.fillStyle = col('#1c1612');
      ctx.fillRect(fx - 0.06, fy - 0.06, 0.2, 0.09);
    };
    leg(-swing * 0.5, '#231d18');
    leg(swing * 0.5, '#30261f');

    // Back arm
    ctx.strokeStyle = col('#2c241e');
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(-0.04, 1.36 + bob);
    ctx.lineTo(-0.04 - swing * 0.18, 0.95 + bob);
    ctx.stroke();

    // Torso
    ctx.fillStyle = col('#3d3128');
    ctx.beginPath();
    ctx.roundRect(-0.19, 0.82 + bob, 0.36, 0.62, 0.1);
    ctx.fill();
    ctx.fillStyle = col('#a77d3a');
    ctx.fillRect(-0.19, 0.9 + bob, 0.36, 0.05);

    // Head + hood
    ctx.fillStyle = col('#c69c74');
    ctx.beginPath();
    ctx.arc(0.04, 1.6 + bob, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = col('#263326');
    ctx.beginPath();
    ctx.arc(0.0, 1.62 + bob, 0.15, 0.25, Math.PI + 0.9);
    ctx.lineTo(-0.1, 1.42 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1a1410';
    ctx.fillRect(0.1, 1.61 + bob, 0.03, 0.025);

    // Sword arm: angle from straight down, rotating forward (+x)
    const stats = heroStats(hero.level);
    const period = 1 / stats.attackSpeed;
    const tSince = hero.attackTimer;
    let theta: number;
    if (dead) theta = 0.4;
    else if (!fighting) theta = 0.5 + swing * 0.15;
    else if (tSince < 0.22) {
      const k = tSince / 0.22;
      theta = 2.7 + (0.85 - 2.7) * (1 - (1 - k) * (1 - k));
    } else {
      const wind = Math.max(0, (tSince - (period - 0.25)) / 0.25);
      theta = 0.85 + (2.7 - 0.85) * wind * wind;
    }
    const sh = { x: 0.06, y: 1.36 + bob };
    const hand = { x: sh.x + Math.sin(theta) * 0.42, y: sh.y - Math.cos(theta) * 0.42 };
    ctx.strokeStyle = col('#3a2e25');
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(sh.x, sh.y);
    ctx.lineTo(hand.x, hand.y);
    ctx.stroke();

    const bt = theta + 0.35;
    const dir = { x: Math.sin(bt), y: -Math.cos(bt) };
    // Swoosh trail
    if (fighting && tSince < 0.2) {
      ctx.strokeStyle = `rgba(230,235,240,${0.45 * (1 - tSince / 0.2)})`;
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.arc(sh.x, sh.y, 1.25, 2.7 + 0.35 - Math.PI / 2, theta + 0.35 - Math.PI / 2, true);
      ctx.stroke();
    }
    ctx.strokeStyle = col('#cdd5da');
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(hand.x + dir.x * 0.1, hand.y + dir.y * 0.1);
    ctx.lineTo(hand.x + dir.x * 0.98, hand.y + dir.y * 0.98);
    ctx.stroke();
    ctx.strokeStyle = col('#b8893a');
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(hand.x + dir.x * 0.1 - dir.y * 0.12, hand.y + dir.y * 0.1 + dir.x * 0.12);
    ctx.lineTo(hand.x + dir.x * 0.1 + dir.y * 0.12, hand.y + dir.y * 0.1 - dir.x * 0.12);
    ctx.stroke();

    ctx.restore();
  }

  // ---------------------------------------------------------------- enemies

  private drawEnemy(e: Enemy, x: number, gy: number, ppm: number): void {
    const { ctx } = this;
    const flash = e.hurt < 0.1 && e.dead === 0;
    const col = (c: string) => (flash ? '#ffffff' : c);
    const size = e.champion ? 1.22 : 1;
    const lunge = e.dead === 0 && e.attackTimer < 0.15 ? (1 - e.attackTimer / 0.15) * 0.28 : 0;
    const t = this.t + e.id * 1.7;

    ctx.save();
    ctx.translate(x, gy);
    ctx.scale(-ppm * size, -ppm * size); // facing the hero (screen left), y up
    ctx.translate(lunge, 0);
    if (e.dead > 0) {
      ctx.globalAlpha = Math.max(0, 1 - e.dead / 0.8);
      ctx.translate(0, -e.dead * 0.2);
      ctx.rotate(-e.dead * 1.4);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (e.champion && e.dead === 0) {
      const a = ctx.createRadialGradient(0, 0.6, 0, 0, 0.6, 1.1);
      a.addColorStop(0, 'rgba(80,140,255,0.35)');
      a.addColorStop(1, 'rgba(80,140,255,0)');
      ctx.fillStyle = a;
      ctx.fillRect(-1.2, -0.5, 2.4, 2.4);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 0.02, 0.32, 0.06, 0, 0, Math.PI * 2);
    ctx.fill();

    const moving = e.dead === 0 && e.attackTimer > 0.4;
    if (e.type === 'rat') this.rat(t, col, moving);
    else if (e.type === 'bat') this.bat(t, col);
    else if (e.type === 'skeleton') this.skeleton(t, col, moving, e.attackTimer);
    else this.ghoul(t, col, e.attackTimer);
    ctx.restore();
  }

  private rat(t: number, col: (c: string) => string, moving: boolean): void {
    const { ctx } = this;
    const run = moving ? Math.sin(t * 22) : 0;
    ctx.strokeStyle = col('#5e5045');
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.moveTo(-0.3, 0.16);
    ctx.quadraticCurveTo(-0.6, 0.1 + Math.sin(t * 6) * 0.08, -0.78, 0.14 + Math.sin(t * 6 + 1) * 0.1);
    ctx.stroke();
    ctx.lineWidth = 0.05;
    for (const lx of [-0.18, 0.16]) {
      ctx.beginPath();
      ctx.moveTo(lx, 0.12);
      ctx.lineTo(lx + run * 0.06 * (lx > 0 ? 1 : -1), 0.02);
      ctx.stroke();
    }
    ctx.fillStyle = col('#7a6a5a');
    ctx.beginPath();
    ctx.ellipse(0, 0.2, 0.33, 0.15, 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0.34, 0.22, 0.15, 0.09, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = col('#9a7f70');
    ctx.beginPath();
    ctx.arc(0.27, 0.32, 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff3b2f';
    ctx.beginPath();
    ctx.arc(0.4, 0.25, 0.022, 0, Math.PI * 2);
    ctx.fill();
  }

  private bat(t: number, col: (c: string) => string): void {
    const { ctx } = this;
    const y = 1.15 + Math.sin(t * 4) * 0.12;
    const flap = Math.sin(t * 16);
    ctx.fillStyle = col('#3e3150');
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(side * 0.2, y + 0.1 + flap * 0.25);
      ctx.lineTo(side * 0.48, y + 0.05 + flap * 0.35);
      ctx.lineTo(side * 0.36, y - 0.08 + flap * 0.15);
      ctx.lineTo(side * 0.2, y - 0.04);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = col('#5b4a6e');
    ctx.beginPath();
    ctx.ellipse(0, y, 0.11, 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff4a3a';
    ctx.fillRect(0.03, y + 0.05, 0.03, 0.03);
    ctx.fillRect(0.08, y + 0.05, 0.03, 0.03);
  }

  private skeleton(t: number, col: (c: string) => string, moving: boolean, atk: number): void {
    const { ctx } = this;
    const step = moving ? Math.sin(t * 7) * 0.35 : 0;
    const bone = col('#d6d0bd');
    ctx.strokeStyle = bone;
    ctx.lineWidth = 0.05;
    const hip = { x: 0, y: 0.85 };
    for (const a of [step, -step]) {
      ctx.beginPath();
      ctx.moveTo(hip.x, hip.y);
      ctx.lineTo(hip.x + Math.sin(a) * 0.42, hip.y - Math.cos(a) * 0.42);
      ctx.lineTo(hip.x + Math.sin(a) * 0.42 + 0.02, 0.04);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 0.85);
    ctx.lineTo(0.02, 1.42);
    ctx.stroke();
    ctx.lineWidth = 0.035;
    for (let i = 0; i < 3; i++) {
      const y = 1.32 - i * 0.12;
      ctx.beginPath();
      ctx.ellipse(0.03, y, 0.15 - i * 0.02, 0.04, 0, Math.PI, 0, true);
      ctx.stroke();
    }
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.arc(0.06, 1.58, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(0.04, 1.43, 0.12, 0.07);
    ctx.fillStyle = '#1b0f0d';
    ctx.beginPath();
    ctx.arc(0.11, 1.59, 0.035, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,80,50,0.8)';
    ctx.fillRect(0.1, 1.58, 0.02, 0.02);
    // Rusty blade arm
    const th = atk < 0.2 ? 2.4 - (atk / 0.2) * 1.5 : 0.9;
    const sh = { x: 0.04, y: 1.36 };
    const hd = { x: sh.x + Math.sin(th) * 0.38, y: sh.y - Math.cos(th) * 0.38 };
    ctx.strokeStyle = bone;
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.moveTo(sh.x, sh.y);
    ctx.lineTo(hd.x, hd.y);
    ctx.stroke();
    ctx.strokeStyle = col('#8a5a3a');
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(hd.x, hd.y);
    ctx.lineTo(hd.x + Math.sin(th + 0.3) * 0.6, hd.y - Math.cos(th + 0.3) * 0.6);
    ctx.stroke();
  }

  private ghoul(t: number, col: (c: string) => string, atk: number): void {
    const { ctx } = this;
    const breathe = Math.sin(t * 2.5) * 0.03;
    ctx.strokeStyle = col('#4a5e3d');
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.moveTo(-0.1, 0.6);
    ctx.lineTo(-0.15, 0.05);
    ctx.moveTo(0.1, 0.6);
    ctx.lineTo(0.15, 0.05);
    ctx.stroke();
    ctx.fillStyle = col('#5f7a4e');
    ctx.beginPath();
    ctx.ellipse(0.02, 0.85 + breathe, 0.34, 0.42, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0.32, 1.12 + breathe, 0.15, 0, Math.PI * 2);
    ctx.fill();
    // Long arm with claws
    const reach = atk < 0.2 ? 1 - atk / 0.2 : 0;
    ctx.strokeStyle = col('#566e46');
    ctx.lineWidth = 0.09;
    const hx = 0.45 + reach * 0.35;
    const hy = 0.45 + reach * 0.4;
    ctx.beginPath();
    ctx.moveTo(0.2, 1.0);
    ctx.quadraticCurveTo(0.5, 0.8, hx, hy);
    ctx.stroke();
    ctx.strokeStyle = col('#c9c2a4');
    ctx.lineWidth = 0.025;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + 0.12, hy - 0.06 + i * 0.05);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd34a';
    ctx.beginPath();
    ctx.arc(0.39, 1.15 + breathe, 0.025, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawEnemyBar(e: Enemy, x: number, gy: number, ppm: number): void {
    const { ctx } = this;
    const bw = ppm * 0.8;
    const y = gy - (enemyHeight(e) + 0.15) * ppm;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x - bw / 2 - 1, y - 1, bw + 2, 6);
    ctx.fillStyle = e.champion ? '#5a8cff' : '#c0392b';
    ctx.fillRect(x - bw / 2, y, bw * (e.life / e.maxLife), 4);
  }
}

function enemyHeight(e: Enemy): number {
  const s = e.champion ? 1.22 : 1;
  const h = e.type === 'rat' ? 0.45 : e.type === 'bat' ? 1.45 : e.type === 'ghoul' ? 1.35 : 1.75;
  return h * s;
}
