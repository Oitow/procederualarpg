// DOM overlay for the full-screen game: compact top bar, life orb, spell cooldowns, speed + zoom
// buttons, loot toasts, floating combat numbers, monster life bars and the equipment panel
// (paper doll with item tooltips). All text German.

import { BALANCE, SPELLS, type SpellId } from '../sim/data';
import { BASE_BY_ID, RARITY_NAMES, SLOT_NAMES, STAT_LABELS, type Item, type Slot } from '../sim/items';
import { heroStats, type GameEvent, type GameState } from '../sim/sim';
import { RARITY_COLORS } from './gear';

const fmt = (n: number) => Math.floor(n).toLocaleString('de-DE');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export interface HudActions {
  setSpeed(x: number): void;
  zoom(dir: number): void;
  restart(): void;
}

const DOLL: (Slot | null)[] = ['amulet', 'helmet', 'ring', 'weapon', 'chest', 'offhand', 'gloves', 'boots', null];

export function itemCard(it: Item): string {
  const b = BASE_BY_ID[it.base];
  const lines: string[] = [];
  if (it.dmg) lines.push(`Schaden: ${it.dmg[0]}–${it.dmg[1]}`);
  if (b.aspd && b.aspd !== 1) lines.push(`Tempo: ${b.aspd > 1 ? 'schnell' : 'langsam'}`);
  if (b.twoHanded) lines.push('Zweihändig');
  if (it.armour) lines.push(`Rüstung: ${it.armour}`);
  if (b.spell) lines.push(STAT_LABELS.spell(b.spell));
  if (b.crit) lines.push(STAT_LABELS.crit(b.crit));
  const aff = it.affixes.map(([k, v]) => `<li>${esc(STAT_LABELS[k](v))}</li>`).join('');
  return `<div class="card r${it.rarity}">
    <b style="color:${RARITY_COLORS[it.rarity]}">${esc(it.name)}</b>
    <small>${RARITY_NAMES[it.rarity]} · ${esc(b.name)} · Stufe ${it.level}</small>
    <p>${lines.map(esc).join('<br>')}</p>
    ${aff ? `<ul>${aff}</ul>` : ''}
  </div>`;
}

export class Hud {
  private el: Record<string, HTMLElement> = {};
  private last = new Map<string, string>();
  private open = false;
  private selected: Slot = 'weapon';
  private confirmUntil = 0;
  private panelDirty = true;
  private speed = 1;

  constructor(root: HTMLElement, actions: HudActions) {
    root.innerHTML = `
      <header class="top">
        <div class="lvl"><span>Stufe <b id="h-level"></b></span><div class="xp" title="Erfahrung"><i id="h-xp"></i></div></div>
        <dl class="tally">
          <div class="danger"><dt>Gefahr</dt><dd id="h-danger"></dd></div>
          <div><dt>Gold</dt><dd id="h-gold"></dd></div>
          <div><dt>Kills</dt><dd id="h-kills"></dd></div>
        </dl>
      </header>
      <div id="biome" class="biome"></div>
      <div id="toasts" class="toasts" aria-live="polite"></div>
      <div class="zoom" role="group" aria-label="Zoom">
        <button id="z-in" aria-label="Hineinzoomen">+</button>
        <button id="z-out" aria-label="Herauszoomen">−</button>
      </div>
      <footer class="bottom">
        <div class="orb" title="Leben"><i id="h-life"></i><span id="h-lifeT"></span></div>
        <div class="spells">
          ${(['meteor', 'frost'] as SpellId[]).map((id) => `<div class="spell ${id}" id="sp-${id}"><i></i><span>${SPELLS[id].name}</span></div>`).join('')}
        </div>
        <div class="btns">
          <button id="b-speed" aria-label="Spieltempo">1×</button>
          <button id="b-gear" class="gear">Ausrüstung</button>
        </div>
      </footer>
      <div id="dead" class="dead" hidden>Gefallen … <small>Die Gefahr sinkt.</small></div>
      <section id="panel" class="panel" hidden aria-label="Ausrüstung">
        <div class="sheet">
          <div class="ph"><h2>Ausrüstung</h2><button id="b-close" aria-label="Schließen">✕</button></div>
          <div class="doll" id="doll"></div>
          <div id="detail"></div>
          <dl class="stats" id="stats"></dl>
          <h3>Letzte Beute</h3>
          <ul class="log" id="log"></ul>
          <div class="foot"><span id="shards"></span><button id="b-restart" class="restart">Neues Spiel</button></div>
        </div>
      </section>`;
    root.querySelectorAll<HTMLElement>('[id]').forEach((e) => (this.el[e.id] = e));
    this.el['b-speed'].addEventListener('click', () => {
      this.speed = this.speed === 4 ? 1 : this.speed * 2;
      this.el['b-speed'].textContent = `${this.speed}×`;
      actions.setSpeed(this.speed);
    });
    this.el['z-in'].addEventListener('click', () => actions.zoom(-1));
    this.el['z-out'].addEventListener('click', () => actions.zoom(1));
    this.el['b-gear'].addEventListener('click', () => this.toggle(true));
    this.el['b-close'].addEventListener('click', () => this.toggle(false));
    this.el.panel.addEventListener('click', (e) => {
      if (e.target === this.el.panel) this.toggle(false);
      const slot = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]')?.dataset.slot as Slot | undefined;
      if (slot) {
        this.selected = slot;
        this.panelDirty = true;
      }
    });
    this.el['b-restart'].addEventListener('click', () => {
      const b = this.el['b-restart'];
      if (performance.now() < this.confirmUntil) {
        this.confirmUntil = 0;
        b.textContent = 'Neues Spiel';
        actions.restart();
        this.panelDirty = true;
      } else {
        this.confirmUntil = performance.now() + 3000;
        b.textContent = 'Wirklich? Nochmal tippen';
        setTimeout(() => (b.textContent = 'Neues Spiel'), 3000);
      }
    });
  }

  toggle(open: boolean): void {
    this.open = open;
    this.el.panel.hidden = !open;
    this.panelDirty = true;
  }

  private set(id: string, text: string): void {
    if (this.last.get(id) === text) return;
    this.last.set(id, text);
    this.el[id].textContent = text;
  }
  private width(id: string, frac: number): void {
    const v = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    if (this.last.get(id) === v) return;
    this.last.set(id, v);
    this.el[id].style.width = v;
  }

  toast(html: string, cls = ''): void {
    const t = document.createElement('div');
    t.className = 'toast ' + cls;
    t.innerHTML = html;
    this.el.toasts.prepend(t);
    while (this.el.toasts.children.length > 4) this.el.toasts.lastChild!.remove();
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3200);
  }

  biome(name: string): void {
    const b = this.el.biome;
    b.textContent = name;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  onEvents(s: GameState, events: GameEvent[]): void {
    for (const e of events) {
      if (e.kind === 'loot') {
        const c = RARITY_COLORS[e.item.rarity];
        const what = e.equipped ? 'angelegt' : `zerlegt +${e.gold} Gold`;
        if (e.equipped || e.item.rarity >= 2) this.toast(`<b style="color:${c}">${esc(e.item.name)}</b> <small>${what}</small>`, e.equipped ? 'eq' : '');
        this.panelDirty = true;
      } else if (e.kind === 'levelup') this.toast(`<b class="gold">Stufe ${e.level}!</b>`, 'eq');
      else if (e.kind === 'danger' && e.level % 5 === 0) this.toast(`Gefahr <b class="red">${e.level}</b>`);
    }
    if (events.some((e) => e.kind === 'levelup')) this.panelDirty = true;
    void s;
  }

  update(s: GameState): void {
    const h = s.hero;
    const st = heroStats(h.level, h.equipment);
    this.set('h-level', String(h.level));
    this.width('h-xp', h.xp / BALANCE.xpToLevel(h.level));
    this.set('h-danger', String(s.danger));
    this.set('h-gold', fmt(s.gold));
    this.set('h-kills', fmt(s.kills));
    const lf = h.life / st.maxLife;
    const v = `${(1 - lf) * 100}%`;
    if (this.last.get('orb') !== v) {
      this.last.set('orb', v);
      this.el['h-life'].style.top = v;
    }
    this.set('h-lifeT', fmt(Math.ceil(h.life)));
    for (const id of ['meteor', 'frost'] as SpellId[]) {
      const sp = SPELLS[id];
      const el = this.el[`sp-${id}`];
      const locked = h.level < sp.unlock;
      const k = locked ? 1 : Math.max(0, h.cooldowns[id]) / sp.cooldown;
      const key = `${locked}|${k.toFixed(2)}`;
      if (this.last.get(id) === key) continue;
      this.last.set(id, key);
      el.classList.toggle('locked', locked);
      el.title = locked ? `${sp.name} – ab Stufe ${sp.unlock}` : sp.name;
      (el.firstChild as HTMLElement).style.height = `${k * 100}%`;
    }
    this.el.dead.hidden = h.respawn <= 0;
    if (this.open && this.panelDirty) this.renderPanel(s);
  }

  private renderPanel(s: GameState): void {
    this.panelDirty = false;
    const eq = s.hero.equipment;
    const twoHanded = eq.weapon && BASE_BY_ID[eq.weapon.base].twoHanded;
    this.el.doll.innerHTML = DOLL.map((slot) => {
      if (!slot) return `<div class="slot none"></div>`;
      const it = eq[slot];
      const off = slot === 'offhand' && twoHanded;
      return `<button class="slot ${slot === this.selected ? 'sel' : ''} ${off ? 'off' : ''}" data-slot="${slot}" style="--c:${it ? RARITY_COLORS[it.rarity] : '#3a3832'}">
        <small>${SLOT_NAMES[slot]}</small><span>${it ? esc(it.name) : '—'}</span></button>`;
    }).join('');
    const it = eq[this.selected];
    this.el.detail.innerHTML = it ? itemCard(it) + (this.selected === 'offhand' && twoHanded ? '<p class="note">Ungenutzt – der Stab braucht beide Hände.</p>' : '') : `<div class="card"><small>${SLOT_NAMES[this.selected]}: leer</small></div>`;
    const st = heroStats(s.hero.level, eq);
    const rows: [string, string][] = [
      ['Leben', fmt(st.maxLife)],
      ['Schaden', `${fmt(st.damageMin)}–${fmt(st.damageMax)}`],
      ['Angriffe/s', st.attackSpeed.toFixed(2).replace('.', ',')],
      ['DPS', fmt(st.dps)],
      ['Rüstung', fmt(st.armour)],
      ['Kritisch', `${Math.round(st.critChance * 100)} % · ×${st.critMulti.toFixed(2).replace('.', ',')}`],
      ['Zauber', `+${Math.round(st.spell * 100)} %`],
      ['Regeneration', `${st.regen.toFixed(1).replace('.', ',')}/s`],
    ];
    this.el.stats.innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    this.el.log.innerHTML = s.log.length
      ? s.log.map((l) => `<li><b style="color:${RARITY_COLORS[l.item.rarity]}">${esc(l.item.name)}</b><span>${l.equipped ? 'angelegt' : `zerlegt · +${l.gold} Gold`}</span></li>`).join('')
      : '<li><span>Noch nichts gefunden.</span></li>';
    this.el.shards.textContent = `Splitter: ${fmt(s.shards)} · Tode: ${s.deaths} · Beste Gefahr: ${s.bestDanger}`;
  }
}

// ------------------------------------------------------------------ floating numbers + bars

interface Pop {
  el: HTMLElement;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
}

export class Overlay {
  private pops: Pop[] = [];
  private bars = new Map<number, HTMLElement>();
  constructor(private root: HTMLElement) {}

  pop(x: number, y: number, z: number, text: string, cls: string, life = 0.9): void {
    const el = document.createElement('div');
    el.className = 'pop ' + cls;
    el.textContent = text;
    this.root.appendChild(el);
    this.pops.push({ el, x: x + (Math.random() - 0.5) * 0.5, y, z, age: 0, life });
    if (this.pops.length > 40) this.pops.shift()!.el.remove();
  }

  bar(id: number, champion: boolean): HTMLElement {
    let b = this.bars.get(id);
    if (!b) {
      b = document.createElement('div');
      b.className = 'hp' + (champion ? ' champ' : '');
      b.innerHTML = '<i></i>';
      this.root.appendChild(b);
      this.bars.set(id, b);
    }
    return b;
  }

  /** Remove bars of monsters that are gone. */
  prune(alive: Set<number>): void {
    for (const [id, b] of this.bars) {
      if (!alive.has(id)) {
        b.remove();
        this.bars.delete(id);
      }
    }
  }

  update(dt: number, project: (x: number, y: number, z: number) => { x: number; y: number }): void {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.age += dt;
      const k = p.age / p.life;
      const s = project(p.x, p.y, p.z);
      p.el.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y - k * 40)}px)`;
      p.el.style.opacity = String(1 - k * k);
      if (k >= 1) {
        p.el.remove();
        this.pops.splice(i, 1);
      }
    }
  }

  clear(): void {
    for (const p of this.pops) p.el.remove();
    this.pops = [];
    for (const b of this.bars.values()) b.remove();
    this.bars.clear();
  }
}
