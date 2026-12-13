// DOM panel under (portrait) or beside (landscape) the scene.

import { BALANCE, MONSTERS } from '../sim/data';
import { heroStats, type GameEvent, type GameState } from '../sim/sim';

const fmt = (n: number) => Math.floor(n).toLocaleString('de-DE');

export interface HudActions {
  setSpeed(x: number): void;
  restart(): void;
}

export class Hud {
  private el: Record<string, HTMLElement> = {};
  private log: string[] = [];
  private last = new Map<string, string>();
  private confirmUntil = 0;

  constructor(root: HTMLElement, private actions: HudActions) {
    root.innerHTML = `
      <div class="head">
        <h1>Gloomvale</h1>
        <div class="speed" role="group" aria-label="Spieltempo">
          ${[1, 2, 4].map((x) => `<button data-speed="${x}" aria-pressed="${x === 1}">${x}×</button>`).join('')}
        </div>
      </div>
      <div class="who"><b>Wanderer</b><span id="h-level"></span></div>
      <div class="bar life"><i id="h-life"></i><span id="h-lifeT"></span></div>
      <div class="bar xp"><i id="h-xp"></i><span id="h-xpT"></span></div>
      <dl class="tally">
        <div><dt>Gefahr</dt><dd id="h-danger"></dd></div>
        <div><dt>Gold</dt><dd id="h-gold"></dd></div>
        <div><dt>Kills</dt><dd id="h-kills"></dd></div>
        <div><dt>Tode</dt><dd id="h-deaths"></dd></div>
      </dl>
      <h2>Werte</h2>
      <dl class="stats">
        <div><dt>Schaden</dt><dd id="h-dmg"></dd></div>
        <div><dt>Angriffe/s</dt><dd id="h-aps"></dd></div>
        <div><dt>DPS</dt><dd id="h-dps"></dd></div>
        <div><dt>Rüstung</dt><dd id="h-arm"></dd></div>
        <div><dt>Kritisch</dt><dd id="h-crit"></dd></div>
        <div><dt>Bestwert</dt><dd id="h-best"></dd></div>
      </dl>
      <h2>Chronik</h2>
      <ol id="h-log"></ol>
      <button id="h-restart" class="restart">Neues Spiel</button>
    `;
    for (const n of root.querySelectorAll<HTMLElement>('[id^="h-"]')) this.el[n.id.slice(2)] = n;

    root.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
      b.addEventListener('click', () => {
        root.querySelectorAll('[data-speed]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
        actions.setSpeed(Number(b.dataset.speed));
      }),
    );
    this.el.restart.addEventListener('click', () => {
      if (performance.now() < this.confirmUntil) {
        this.confirmUntil = 0;
        this.el.restart.textContent = 'Neues Spiel';
        this.log = [];
        this.actions.restart();
      } else {
        this.confirmUntil = performance.now() + 3000;
        this.el.restart.textContent = 'Wirklich? Nochmal tippen';
        setTimeout(() => (this.el.restart.textContent = 'Neues Spiel'), 3000);
      }
    });
  }

  private set(key: string, value: string): void {
    if (this.last.get(key) === value) return;
    this.last.set(key, value);
    this.el[key].textContent = value;
  }

  private width(key: string, frac: number): void {
    const v = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`;
    if (this.last.get(key + '%') === v) return;
    this.last.set(key + '%', v);
    this.el[key].style.width = v;
  }

  onEvents(s: GameState, events: GameEvent[]): void {
    for (const e of events) {
      if (e.kind === 'kill') {
        const en = s.enemies.find((x) => x.id === e.id);
        const name = en ? MONSTERS.find((m) => m.id === en.type)!.name : 'Gegner';
        this.push(`${en?.champion ? 'Champion: ' : ''}${name} besiegt · +${e.xp} EP${e.gold ? ` · +${e.gold} Gold` : ''}`);
      } else if (e.kind === 'levelup') this.push(`Stufe ${e.level} erreicht`);
      else if (e.kind === 'danger') this.push(`Tiefer in die Nacht – Gefahr ${e.level}`);
      else if (e.kind === 'death') this.push('Gefallen …');
      else if (e.kind === 'respawn') this.push(`Rückzug auf Gefahr ${e.danger}`);
    }
  }

  private push(line: string): void {
    this.log.unshift(line);
    if (this.log.length > 7) this.log.length = 7;
    this.el.log.innerHTML = '';
    for (const l of this.log) {
      const li = document.createElement('li');
      li.textContent = l;
      this.el.log.appendChild(li);
    }
  }

  update(s: GameState): void {
    const h = s.hero;
    const st = heroStats(h.level);
    const need = BALANCE.xpToLevel(h.level);
    this.set('level', `Stufe ${h.level}`);
    this.width('life', h.life / st.maxLife);
    this.set('lifeT', `${fmt(h.life)} / ${fmt(st.maxLife)} Leben`);
    this.width('xp', h.xp / need);
    this.set('xpT', `${fmt(h.xp)} / ${fmt(need)} EP`);
    this.set('danger', String(s.danger));
    this.set('gold', fmt(s.gold));
    this.set('kills', fmt(s.kills));
    this.set('deaths', fmt(s.deaths));
    this.set('dmg', `${fmt(st.damageMin)}–${fmt(st.damageMax)}`);
    this.set('aps', st.attackSpeed.toFixed(2).replace('.', ','));
    this.set('dps', st.dps.toFixed(1).replace('.', ','));
    this.set('arm', fmt(st.armour));
    this.set('crit', `${Math.round(st.critChance * 100)} % · ×${st.critMulti.toString().replace('.', ',')}`);
    this.set('best', `Gefahr ${s.bestDanger}`);
  }
}
