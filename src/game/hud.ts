// DOM overlay for the full-screen game: compact top bar, life orb, spell cooldowns, speed + zoom
// buttons, loot toasts, floating combat numbers, monster life bars and the equipment menu
// (paper doll with all 13 slots, bag with filters, item card with comparison, stats). All text German.
// Equipment changes go through the sim as commands (`actions.command`).

import { ACT_NAMES, BALANCE, COMBOS, STAGE } from '../sim/data';
import { BASE_BY_ID, ITEM_SLOT_NAMES, MODS, RARITY_NAMES, SLOT_NAMES, SLOTS, STAT_LABELS, activeSkills, isTwoHanded, salvageValue, slotsFor, type Item, type ItemSlot, type Slot } from '../sim/items';
import { SKILLS, SKILL_IDS, SKILL_SLOTS, type SkillId } from '../sim/skills';
import { COND_IDS, CONDS, MAX_RULES, MOVE_ACTS, STANCES, TARGET_ACTS, actLabel, type ActId, type CondId, type Rule, type Stance } from '../sim/tactics';
import { BAG_SIZE, actOf, heroStats, inBossFight, upgrade, withItem, zoneDef, type Command, type GameEvent, type GameState, type HeroStats } from '../sim/sim';
import { BIOME_NAMES } from '../sim/world';
import { AURA_COLORS, RARITY_COLORS } from './gear';

const fmt = (n: number) => Math.floor(n).toLocaleString('de-DE');
const dec = (n: number, d = 1) => n.toFixed(d).replace('.', ',');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export interface HudActions {
  setSpeed(x: number): void;
  zoom(dir: number): void;
  restart(): void;
  command(c: Command): GameEvent[];
}

/** Paper doll: centre column is the figure (head → chest → legs → feet), the rest around it. */
const DOLL: Slot[] = ['ears', 'head', 'neck', 'weapon', 'chest', 'offhand', 'gloves', 'legs', 'cloak', 'ring1', 'feet', 'ring2', 'aura'];

/** Stats compared on the item card and shown in the stats panel. */
const COMPARE: [string, (s: HeroStats) => number, (v: number) => string][] = [
  ['Leben', (s) => s.maxLife, (v) => fmt(v)],
  ['Schaden', (s) => (s.damageMin + s.damageMax) / 2, (v) => dec(v)],
  ['DPS', (s) => s.dps, (v) => dec(v)],
  ['Rüstung', (s) => s.armour, (v) => fmt(v)],
  ['Kritisch', (s) => s.critChance * 100, (v) => `${dec(v)} %`],
  ['Angriffe/s', (s) => s.attackSpeed, (v) => dec(v, 2)],
  ['Regeneration', (s) => s.regen, (v) => `${dec(v)}/s`],
  ['Zauberkraft', (s) => s.spell * 100, (v) => `${fmt(v)} %`],
  ['Bewegung', (s) => s.moveSpeed, (v) => `${dec(v)} m/s`],
];

type Sel = { kind: 'slot'; slot: Slot } | { kind: 'bag'; id: number } | null;

export function itemLines(it: Item): string {
  const b = BASE_BY_ID[it.base];
  const lines: string[] = [];
  if (it.dmg) lines.push(`Schaden: ${it.dmg[0]}–${it.dmg[1]}`);
  if (b.aspd && b.aspd !== 1) lines.push(`Tempo: ${b.aspd > 1 ? 'schnell' : 'langsam'}`);
  if (b.twoHanded) lines.push('Zweihändig – blockiert die Nebenhand');
  if (it.armour) lines.push(`Rüstung: ${it.armour}`);
  if (b.spell) lines.push(STAT_LABELS.spell(b.spell));
  if (b.crit) lines.push(STAT_LABELS.crit(b.crit));
  if (it.implicit) lines.push(STAT_LABELS[it.implicit[0]](it.implicit[1]));
  if (it.slot === 'weapon' && COMBOS[it.base]) lines.push(`Kampfstil: ${COMBOS[it.base].name}`);
  const out = lines.map(esc);
  if (it.skill) out.push(`<span class="grant" style="--c:${SKILLS[it.skill].color}">Gewährt: <b>${esc(SKILLS[it.skill].name)}</b></span>`);
  return out.join('<br>');
}

export class Hud {
  private el: Record<string, HTMLElement> = {};
  private last = new Map<string, string>();
  private open = false;
  private tab: 'doll' | 'bag' | 'tac' | 'stats' = 'doll';
  private sel: Sel = { kind: 'slot', slot: 'weapon' };
  private filter: ItemSlot | '' = '';
  private sort: 'new' | 'rarity' | 'slot' | 'level' = 'new';
  private confirmUntil = 0;
  private panelDirty = true;
  private speed = 1;
  private badgeDirty = true;
  private state?: GameState;

  constructor(root: HTMLElement, private actions: HudActions) {
    root.innerHTML = `
      <header class="top">
        <div class="lvl"><span>Stufe <b id="h-level"></b></span><div class="xp" title="Erfahrung"><i id="h-xp"></i></div></div>
        <dl class="tally">
          <div class="danger"><dt>Gefahr</dt><dd id="h-danger"></dd></div>
          <div><dt>Gold</dt><dd id="h-gold"></dd></div>
          <div><dt>Kills</dt><dd id="h-kills"></dd></div>
        </dl>
      </header>
      <div class="stage">
        <div class="st-text"><b id="st-zone"></b><span id="st-step"></span><div class="st-bar"><i id="st-bar"></i></div></div>
        <button id="b-boss" class="st-boss" aria-pressed="true" title="Boss automatisch angreifen"></button>
      </div>
      <div id="bossbar" class="bossbar" hidden><b id="boss-name"></b><div class="bb"><i id="boss-life"></i></div></div>
      <div id="biome" class="biome"><small id="bn-sub"></small><span id="bn-title"></span></div>
      <div id="toasts" class="toasts" aria-live="polite"></div>
      <div class="zoom" role="group" aria-label="Zoom">
        <button id="z-in" aria-label="Hineinzoomen">+</button>
        <button id="z-out" aria-label="Herauszoomen">−</button>
      </div>
      <footer class="bottom">
        <div class="orb" title="Leben"><i id="h-life"></i><span id="h-lifeT"></span></div>
        <div class="spells" id="skillbar" aria-label="Fertigkeiten">
          ${Array.from({ length: SKILL_SLOTS }, (_, i) => `<div class="spell" id="sk-${i}"><i></i><span></span></div>`).join('')}
        </div>
        <div class="btns">
          <button id="b-speed" aria-label="Spieltempo">1×</button>
          <button id="b-gear" class="gear">Ausrüstung<span id="badge" class="badge" hidden></span></button>
        </div>
      </footer>
      <div id="dead" class="dead" hidden>Gefallen … <small id="dead-why"></small></div>
      <section id="panel" class="panel" hidden aria-label="Ausrüstung">
        <div class="sheet">
          <div class="ph">
            <div class="tabs" role="tablist">
              <button data-tab="doll" role="tab">Held</button>
              <button data-tab="bag" role="tab" id="t-bag">Tasche</button>
              <button data-tab="tac" role="tab">Taktik</button>
              <button data-tab="stats" role="tab">Werte</button>
            </div>
            <button id="b-close" aria-label="Schließen">✕</button>
          </div>
          <div class="body" id="body"></div>
          <div class="card-wrap" id="card"></div>
        </div>
      </section>`;
    root.querySelectorAll<HTMLElement>('[id]').forEach((e) => (this.el[e.id] = e));
    this.el['b-speed'].addEventListener('click', () => {
      this.speed = this.speed === 4 ? 1 : this.speed * 2;
      this.el['b-speed'].textContent = `${this.speed}×`;
      actions.setSpeed(this.speed);
    });
    this.el['b-boss'].addEventListener('click', () => {
      if (this.state) actions.command({ kind: 'autoBoss', on: !this.state.autoBoss });
    });
    this.el['z-in'].addEventListener('click', () => actions.zoom(-1));
    this.el['z-out'].addEventListener('click', () => actions.zoom(1));
    this.el['b-gear'].addEventListener('click', () => this.toggle(true));
    this.el['b-close'].addEventListener('click', () => this.toggle(false));
    this.el.panel.addEventListener('click', (e) => this.onClick(e));
    this.el.panel.addEventListener('change', (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.id === 'f-slot') this.filter = t.value as ItemSlot | '';
      if (t.id === 'f-sort') this.sort = t.value as typeof this.sort;
      if (t.dataset.tac) this.tacChange(t.dataset.tac, Number(t.dataset.i), t.value);
      this.panelDirty = true;
    });
  }

  private onClick(e: Event): void {
    const t = e.target as HTMLElement;
    if (t === this.el.panel) return this.toggle(false);
    if (t.tagName === 'SELECT' || t.tagName === 'OPTION') return;
    const b = t.closest<HTMLElement>('[data-tab],[data-slot],[data-id],[data-act],[data-tac]');
    if (!b) return;
    const d = b.dataset;
    if (d.tac) this.tacClick(d.tac, Number(d.i));
    else if (d.tab) {
      this.tab = d.tab as typeof this.tab;
      if (this.tab === 'stats' || this.tab === 'tac') this.sel = null;
    } else if (d.slot) this.sel = { kind: 'slot', slot: d.slot as Slot };
    else if (d.id) this.sel = { kind: 'bag', id: Number(d.id) };
    else if (d.act) this.act(d.act, d.arg);
    this.panelDirty = true;
  }

  private act(a: string, arg?: string): void {
    const s = this.state;
    if (!s) return;
    let events: GameEvent[] = [];
    const sel = this.sel;
    if (a === 'equip' && sel?.kind === 'bag') {
      events = this.actions.command({ kind: 'equip', id: sel.id, slot: arg as Slot | undefined });
      const now = (Object.keys(s.hero.equipment) as Slot[]).find((k) => s.hero.equipment[k]?.id === sel.id);
      if (now) this.sel = { kind: 'slot', slot: now };
    } else if (a === 'unequip' && sel?.kind === 'slot') {
      const id = s.hero.equipment[sel.slot]?.id;
      events = this.actions.command({ kind: 'unequip', slot: sel.slot });
      if (id && s.bag.some((it) => it.id === id)) this.sel = { kind: 'bag', id };
    } else if (a === 'salvage' && sel?.kind === 'bag') {
      events = this.actions.command({ kind: 'salvage', id: sel.id });
      this.sel = null;
    } else if (a === 'worse') {
      events = this.actions.command({ kind: 'salvageWorse' });
      if (sel?.kind === 'bag' && !s.bag.some((it) => it.id === sel.id)) this.sel = null;
    } else if (a === 'restart') {
      if (performance.now() < this.confirmUntil) {
        this.confirmUntil = 0;
        this.actions.restart();
        this.sel = { kind: 'slot', slot: 'weapon' };
      } else {
        this.confirmUntil = performance.now() + 3000;
        setTimeout(() => (this.panelDirty = true), 3000);
      }
    }
    for (const e of events) {
      if (e.kind === 'refused') this.toast(esc(e.reason), 'bad');
      if (e.kind === 'salvage') this.toast(`${e.items.length > 1 ? `${e.items.length} Gegenstände` : esc(e.items[0].name)} zerlegt <small>+${fmt(e.gold)} Gold · +${e.shards} Splitter</small>`);
    }
    this.badgeDirty = true;
  }

  toggle(open: boolean): void {
    this.open = open;
    this.el.panel.hidden = !open;
    this.panelDirty = true;
    if (open) {
      this.actions.command({ kind: 'seen' });
      this.badgeDirty = true;
    }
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

  /** Big centred banner: new biome, boss appears, boss defeated. */
  banner(title: string, sub: string, cls: 'zone' | 'boss' | 'won' | 'enc'): void {
    const b = this.el.biome;
    this.el['bn-title'].textContent = title;
    this.el['bn-sub'].textContent = sub;
    b.className = 'biome ' + cls;
    void b.offsetWidth;
    b.classList.add('show');
  }

  onEvents(s: GameState, events: GameEvent[]): void {
    for (const e of events) {
      if (e.kind === 'loot') {
        const c = RARITY_COLORS[e.item.rarity];
        const name = `<b style="color:${c}">${esc(e.item.name)}</b>`;
        if (e.action === 'equipped') this.toast(`${name} <small>angelegt</small>`, 'eq');
        else if (e.action === 'salvaged') this.toast(`Tasche voll: ${name} <small>zerlegt +${e.gold} Gold</small>`);
        else {
          if (e.scrapped) this.toast(`Tasche voll: <b style="color:${RARITY_COLORS[e.scrapped.rarity]}">${esc(e.scrapped.name)}</b> <small>zerlegt +${e.gold} Gold</small>`);
          const better = upgrade(s, e.item).ratio > 1.0001;
          if (better || e.item.rarity >= 1) this.toast(`${name} <small>${better ? '<span class="up">▲ besser</span>' : 'in die Tasche'}</small>`, better ? 'eq' : '');
        }
        if (this.tab !== 'tac') this.panelDirty = true;
        this.badgeDirty = true;
      } else if (e.kind === 'levelup') this.toast(`<b class="gold">Stufe ${e.level}!</b>`, 'eq');
      else if (e.kind === 'stage' && e.stage > 1 && e.stage <= STAGE.perZone && !s.hero.respawn) this.toast(`Etappe <b class="gold">${e.stage}/${STAGE.perZone}</b> <small>Gefahr ${s.danger}</small>`);
    }
    if (events.some((e) => e.kind === 'levelup') && this.tab !== 'tac') this.panelDirty = true;
  }

  update(s: GameState): void {
    this.state = s;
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
    const skills = activeSkills(h.equipment);
    for (let i = 0; i < SKILL_SLOTS; i++) {
      const id = skills[i];
      const el = this.el[`sk-${i}`];
      const sk = id ? SKILLS[id] : undefined;
      const k = sk ? Math.max(0, h.cd[id!] ?? 0) / sk.cooldown : 1;
      const on = !!id && ((id === 'whirl' && h.fx.whirl > 0) || (id === 'leech' && h.fx.leech > 0) || (id === 'ice' && h.fx.shield > 0) || (id === 'roll' && h.fx.roll > 0));
      const key = `${id ?? ''}|${k.toFixed(2)}|${on}`;
      if (this.last.get(`sk${i}`) === key) continue;
      this.last.set(`sk${i}`, key);
      el.classList.toggle('locked', !sk);
      el.classList.toggle('on', on);
      el.style.setProperty('--c', sk?.color ?? '#3a3832');
      el.title = sk ? `${sk.name} – ${sk.desc}` : 'Freier Platz: Fertigkeiten kommen von Gegenständen';
      (el.lastChild as HTMLElement).textContent = sk?.short ?? '—';
      (el.firstChild as HTMLElement).style.height = `${k * 100}%`;
    }
    this.el.dead.hidden = h.respawn <= 0;
    if (h.respawn > 0) this.set('dead-why', s.bossId || inBossFight(s) ? 'Zurück zur letzten Etappe.' : 'Eine Etappe zurück.');
    this.stage(s);
    if (this.badgeDirty) {
      this.badgeDirty = false;
      const n = s.bag.filter((it) => it.id > s.seenId && upgrade(s, it).ratio > 1.0001).length;
      this.el.badge.hidden = n === 0;
      this.el.badge.textContent = String(n);
    }
    if (this.open && this.panelDirty) this.renderPanel(s);
  }

  /** Stage line (biome, act, stage progress), the auto-boss switch and the boss life bar. */
  private stage(s: GameState): void {
    const act = actOf(s.zone);
    const biome = BIOME_NAMES[zoneDef(s.zone).biome];
    this.set('st-zone', act > 0 ? `Akt ${ACT_NAMES[act] ?? act + 1} · ${biome}` : biome);
    const boss = inBossFight(s);
    this.set('st-step', boss ? (s.bossId ? 'Bosskampf' : 'Der Boss naht …') : `Etappe ${s.stage}/${STAGE.perZone}`);
    this.width('st-bar', boss ? 1 : s.stageKills / STAGE.kills);
    const auto = s.autoBoss ? 'Boss: auto' : 'Boss: farmen';
    if (this.last.get('b-boss') !== auto) {
      this.set('b-boss', auto);
      this.el['b-boss'].setAttribute('aria-pressed', String(s.autoBoss));
      this.el['b-boss'].classList.toggle('off', !s.autoBoss);
    }
    const e = s.bossId ? s.enemies.find((x) => x.id === s.bossId && x.dead === 0) : undefined;
    const on = !!e && e.age >= 0;
    if (this.last.get('bossbar') !== String(on)) {
      this.last.set('bossbar', String(on));
      this.el.bossbar.hidden = !on;
      document.body.classList.toggle('boss-on', on);
    }
    if (e && on) {
      this.set('boss-name', zoneDef(e.boss!.zone).boss.name);
      this.width('boss-life', e.life / e.maxLife);
    }
  }

  /** Mark the menu for a redraw (e.g. after a level-up or a restart). */
  dirty(): void {
    this.panelDirty = true;
    this.badgeDirty = true;
  }

  // ---------------------------------------------------------------- menu

  private renderPanel(s: GameState): void {
    this.panelDirty = false;
    const sc = this.el.body.scrollTop;
    this.el.panel.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === this.tab)));
    this.el['t-bag'].textContent = `Tasche ${s.bag.length}/${BAG_SIZE}`;
    if (this.sel?.kind === 'bag' && !s.bag.some((it) => this.sel?.kind === 'bag' && it.id === this.sel.id)) this.sel = null;
    this.el.body.innerHTML = this.tab === 'doll' ? this.doll(s) : this.tab === 'bag' ? this.bag(s) : this.tab === 'tac' ? this.tactics(s) : this.stats(s);
    this.el.card.innerHTML = this.tab === 'stats' || this.tab === 'tac' ? '' : this.card(s);
    this.el.body.scrollTop = sc;
  }

  private doll(s: GameState): string {
    const eq = s.hero.equipment;
    const two = isTwoHanded(eq.weapon);
    return `<div class="doll">${DOLL.map((slot) => {
      const it = eq[slot];
      const off = slot === 'offhand' && two;
      const sel = this.sel?.kind === 'slot' && this.sel.slot === slot;
      return `<button class="slot s-${slot} ${sel ? 'sel' : ''} ${off ? 'off' : ''}" data-slot="${slot}" style="--c:${it ? RARITY_COLORS[it.rarity] : '#3a3832'}">
        <small>${SLOT_NAMES[slot]}</small><span>${it ? esc(it.name) : off ? 'blockiert' : '—'}</span></button>`;
    }).join('')}<div class="figure" aria-hidden="true"></div></div>`;
  }

  private bag(s: GameState): string {
    let list = s.bag.filter((it) => !this.filter || it.slot === this.filter);
    const order = Object.keys(ITEM_SLOT_NAMES);
    list = [...list].sort((a, b) =>
      this.sort === 'rarity' ? b.rarity - a.rarity || b.id - a.id : this.sort === 'slot' ? order.indexOf(a.slot) - order.indexOf(b.slot) || b.id - a.id : this.sort === 'level' ? b.level - a.level || b.id - a.id : b.id - a.id,
    );
    const worse = s.bag.filter((it) => it.rarity < 3 && upgrade(s, it).ratio <= 1.0001).length;
    const opt = (v: string, label: string, cur: string) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${label}</option>`;
    const tiles = list
      .map((it) => {
        const up = upgrade(s, it).ratio > 1.0001;
        const sel = this.sel?.kind === 'bag' && this.sel.id === it.id;
        const fresh = it.id > s.seenId;
        return `<button class="tile ${sel ? 'sel' : ''}" data-id="${it.id}" style="--c:${RARITY_COLORS[it.rarity]}">
          <small>${ITEM_SLOT_NAMES[it.slot]} · ${it.level}${fresh ? ' · neu' : ''}</small><span>${esc(BASE_BY_ID[it.base].name)}</span>${up ? '<i class="up">▲</i>' : ''}</button>`;
      })
      .join('');
    return `<div class="filters">
        <label>Platz <select id="f-slot">${opt('', 'Alle', this.filter)}${(Object.keys(ITEM_SLOT_NAMES) as ItemSlot[]).map((k) => opt(k, ITEM_SLOT_NAMES[k], this.filter)).join('')}</select></label>
        <label>Sortieren <select id="f-sort">${opt('new', 'Neueste', this.sort)}${opt('rarity', 'Seltenheit', this.sort)}${opt('slot', 'Platz', this.sort)}${opt('level', 'Stufe', this.sort)}</select></label>
      </div>
      <div class="grid">${tiles || '<p class="note">Die Tasche ist leer. Beute landet hier.</p>'}</div>
      <button class="worse" data-act="worse" ${worse ? '' : 'disabled'}>Schlechteres zerlegen (${worse})</button>`;
  }

  private stats(s: GameState): string {
    const h = s.hero;
    const st = heroStats(h.level, h.equipment);
    const a = h.equipment.aura;
    const rows = COMPARE.map(([k, f, show]) => `<div><dt>${k}</dt><dd>${show(f(st))}</dd></div>`);
    rows.splice(2, 0, `<div><dt>Spanne</dt><dd>${fmt(st.damageMin)}–${fmt(st.damageMax)}</dd></div>`);
    rows.splice(5, 1, `<div><dt>Kritisch</dt><dd>${dec(st.critChance * 100)} % · ×${dec(st.critMulti, 2)}</dd></div>`);
    rows.push(`<div class="wide"><dt>Aura</dt><dd>${a ? `<b style="color:${AURA_COLORS[a.base]}">${esc(BASE_BY_ID[a.base].name)}</b> ${a.implicit ? esc(STAT_LABELS[a.implicit[0]](a.implicit[1])) : ''}` : '—'}</dd></div>`);
    const log = s.log.length
      ? s.log.map((l) => `<li><b style="color:${RARITY_COLORS[l.item.rarity]}">${esc(l.item.name)}</b><span>${l.action === 'bag' ? 'Tasche' : l.action === 'equipped' ? 'angelegt' : `zerlegt · +${l.gold} Gold`}</span></li>`).join('')
      : '<li><span>Noch nichts gefunden.</span></li>';
    const confirm = performance.now() < this.confirmUntil;
    return `<dl class="stats">${rows.join('')}</dl>
      <h3>Letzte Beute</h3><ul class="log">${log}</ul>
      <div class="foot"><span>Splitter: ${fmt(s.shards)} · Tode: ${s.deaths} · Beste Gefahr: ${s.bestDanger}</span>
      <button class="restart" data-act="restart">${confirm ? 'Wirklich? Nochmal tippen' : 'Neues Spiel'}</button></div>`;
  }

  // ---------------------------------------------------------------- tactics tab

  private tacClick(a: string, i: number): void {
    const s = this.state;
    if (!s) return;
    const rules = s.tactics.rules;
    if (a === 'toggle' && rules[i]) this.actions.command({ kind: 'tactic', index: i, rule: { ...rules[i], on: !rules[i].on } });
    else if (a === 'up') this.actions.command({ kind: 'tacticMove', index: i, dir: -1 });
    else if (a === 'down') this.actions.command({ kind: 'tacticMove', index: i, dir: 1 });
    else if (a === 'del') this.actions.command({ kind: 'tacticDel', index: i });
    else if (a === 'add') {
      for (const e of this.actions.command({ kind: 'tacticAdd' })) if (e.kind === 'refused') this.toast(esc(e.reason), 'bad');
    } else if (a === 'reset') {
      if (performance.now() < this.confirmUntil) {
        this.confirmUntil = 0;
        this.actions.command({ kind: 'tacticReset' });
      } else {
        this.confirmUntil = performance.now() + 3000;
        setTimeout(() => (this.panelDirty = true), 3000);
      }
    }
    this.panelDirty = true;
  }

  private tacChange(what: string, i: number, value: string): void {
    const s = this.state;
    if (!s) return;
    if (what === 'stance') {
      this.actions.command({ kind: 'stance', stance: value as Stance });
      return;
    }
    const r = s.tactics.rules[i];
    if (!r) return;
    const next: Rule = { ...r };
    if (what === 'cond') {
      next.cond = value as CondId;
      const o = CONDS[next.cond].options;
      next.n = o ? (o.includes(r.n) ? r.n : o[Math.floor(o.length / 2)]) : 0;
    } else if (what === 'n') next.n = Number(value);
    else if (what === 'act') next.act = value as ActId;
    this.actions.command({ kind: 'tactic', index: i, rule: next });
  }

  private tactics(s: GameState): string {
    const t = s.tactics;
    const have = activeSkills(s.hero.equipment);
    const worn = new Set(SLOTS.map((k) => s.hero.equipment[k]?.skill).filter(Boolean) as SkillId[]);
    const opt = (v: string, label: string, cur: string) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    const actOpts = (cur: ActId) =>
      `<optgroup label="Fertigkeit">${opt('auto', actLabel('auto'), cur)}${SKILL_IDS.map((k) => opt(k, SKILLS[k].name + (have.includes(k) ? '' : ' (fehlt)'), cur)).join('')}</optgroup>` +
      `<optgroup label="Bewegung">${(Object.keys(MOVE_ACTS) as ActId[]).map((k) => opt(k, actLabel(k), cur)).join('')}</optgroup>` +
      `<optgroup label="Ziel">${(Object.keys(TARGET_ACTS) as ActId[]).map((k) => opt(k, actLabel(k), cur)).join('')}</optgroup>`;
    const rows = t.rules
      .map((r, i) => {
        const c = CONDS[r.cond];
        const missing = r.act in SKILLS && !have.includes(r.act as SkillId);
        return `<li class="rule ${r.on ? '' : 'off'} ${missing ? 'miss' : ''}">
          <button class="tog" data-tac="toggle" data-i="${i}" aria-pressed="${r.on}" aria-label="Regel ${i + 1} ${r.on ? 'aus' : 'an'}schalten">${r.on ? '✓' : ''}</button>
          <div class="rb">
            <div class="rl"><span>Wenn</span><select data-tac="cond" data-i="${i}" aria-label="Bedingung">${COND_IDS.map((k) => opt(k, CONDS[k].name, r.cond)).join('')}</select>${
              c.options ? `<select class="num" data-tac="n" data-i="${i}" aria-label="Wert">${c.options.map((n) => opt(String(n), c.unit === '%' ? `${n} %` : `≥ ${n}`, String(r.n))).join('')}</select>` : ''
            }</div>
            <div class="rl"><span>dann</span><select data-tac="act" data-i="${i}" aria-label="Aktion">${actOpts(r.act)}</select></div>
          </div>
          <div class="ord">
            <button data-tac="up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Nach oben">▲</button>
            <button data-tac="down" data-i="${i}" ${i < t.rules.length - 1 ? '' : 'disabled'} aria-label="Nach unten">▼</button>
            <button data-tac="del" data-i="${i}" aria-label="Löschen">✕</button>
          </div>
        </li>`;
      })
      .join('');
    const skillRows = have.length
      ? have.map((k) => `<li style="--c:${SKILLS[k].color}"><b>${esc(SKILLS[k].name)}</b> <small>${esc(SKILLS[k].desc)} · ${String(SKILLS[k].cooldown).replace('.', ',')} s</small></li>`).join('')
      : '<li><small>Noch keine. Fertigkeiten kommen von Gegenständen („Gewährt: …“): Schilde, Auren, Zauberbücher und manche Rüstungsteile.</small></li>';
    const extra = [...worn].filter((k) => !have.includes(k));
    const confirm = performance.now() < this.confirmUntil;
    return `<div class="tac">
      <label class="stance">Grundhaltung <select data-tac="stance" aria-label="Grundhaltung">${(Object.keys(STANCES) as Stance[]).map((k) => opt(k, STANCES[k].name, t.stance)).join('')}</select></label>
      <p class="note">${esc(STANCES[t.stance].desc)} Regeln gelten von oben nach unten – je Art (Fertigkeit, Bewegung, Ziel) die erste, die passt.</p>
      <ol class="rules">${rows}</ol>
      <div class="acts"><button data-tac="add" ${t.rules.length >= MAX_RULES ? 'disabled' : ''}>Regel hinzufügen</button><button data-tac="reset">${confirm ? 'Wirklich?' : 'Standard'}</button></div>
      <h3>Fertigkeiten ${have.length}/${SKILL_SLOTS}</h3>
      <ul class="sklist">${skillRows}</ul>
      ${extra.length ? `<p class="note">Nicht aktiv (alle ${SKILL_SLOTS} Plätze belegt): ${extra.map((k) => esc(SKILLS[k].name)).join(', ')}</p>` : ''}
    </div>`;
  }

  private card(s: GameState): string {
    const sel = this.sel;
    const eq = s.hero.equipment;
    if (!sel) return `<div class="card empty"><small>Tippe einen Platz oder einen Gegenstand an.</small></div>`;
    if (sel.kind === 'slot') {
      const it = eq[sel.slot];
      if (!it) {
        const n = s.bag.filter((x) => slotsFor(x.slot).includes(sel.slot)).length;
        return `<div class="card empty"><small>${SLOT_NAMES[sel.slot]}: leer${n ? ` · ${n} passende in der Tasche` : ''}</small>
          ${n ? `<div class="acts"><button data-tab="bag" data-act="none">Zur Tasche</button></div>` : ''}</div>`;
      }
      const blocked = sel.slot === 'offhand' && isTwoHanded(eq.weapon);
      return this.itemCard(it, `${blocked ? '<p class="note">Ungenutzt – die Waffe braucht beide Hände.</p>' : ''}<div class="acts"><button data-act="unequip">Ablegen</button></div>`);
    }
    const it = s.bag.find((x) => x.id === sel.id);
    if (!it) return '';
    const slots = slotsFor(it.slot);
    const target = upgrade(s, it).slot;
    const cur = eq[target];
    const before = heroStats(s.hero.level, eq);
    const after = heroStats(s.hero.level, withItem(eq, target, it));
    const deltas = COMPARE.map(([k, f, show]) => {
      const d = f(after) - f(before);
      if (Math.abs(d) < 0.005) return '';
      return `<span class="${d > 0 ? 'pos' : 'neg'}">${k} ${d > 0 ? '+' : '−'}${show(Math.abs(d))}</span>`;
    }).join('');
    const v = salvageValue(it);
    const equip = slots.length > 1
      ? slots.map((x) => `<button class="go" data-act="equip" data-arg="${x}">${SLOT_NAMES[x]}</button>`).join('')
      : `<button class="go" data-act="equip">Ausrüsten</button>`;
    const vs = `<p class="vs">Statt ${cur ? `<b style="color:${RARITY_COLORS[cur.rarity]}">${esc(cur.name)}</b>` : `${SLOT_NAMES[target]} (leer)`}:</p><div class="delta">${deltas || '<span>keine Änderung</span>'}</div>`;
    return this.itemCard(it, `${vs}<div class="acts">${equip}<button class="salv" data-act="salvage">Zerlegen <small>+${v.gold} Gold</small></button></div>`);
  }

  private itemCard(it: Item, extra: string): string {
    const b = BASE_BY_ID[it.base];
    const aff = it.affixes.map(([k, v]) => `<li>${esc(STAT_LABELS[k](v))}</li>`).join('');
    return `<div class="card r${it.rarity}">
      <b style="color:${RARITY_COLORS[it.rarity]}">${esc(it.name)}</b>
      <small>${RARITY_NAMES[it.rarity]} · ${esc(b.name)} · ${ITEM_SLOT_NAMES[it.slot]} · Stufe ${it.level}</small>
      <div class="cols"><p>${itemLines(it)}</p>${aff ? `<ul>${aff}</ul>` : ''}</div>
      ${it.mods?.length ? `<p class="look">Aussehen: ${it.mods.map((m) => `<span title="${esc(MODS[m].label)}">${esc(MODS[m].label.split(' – ')[0])}</span>`).join(', ')}</p>` : ''}
      ${extra}
    </div>`;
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
    if (this.pops.length > 26) this.pops.shift()!.el.remove();
  }

  bar(id: number, champion: boolean, label = ''): HTMLElement {
    let b = this.bars.get(id);
    if (!b) {
      b = document.createElement('div');
      b.className = 'hp' + (champion ? ' champ' : '');
      b.innerHTML = '<i></i>' + (label ? `<b>${esc(label)}</b>` : '');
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
