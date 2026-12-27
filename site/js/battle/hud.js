// Everything drawn over the arena while a battle plays: Pokémon panels,
// commentary, captions, reserves, field conditions and floating numbers.

import { chip, solid } from './types.js';
import { icon } from './sprites.js';

export const SLOTS = ['p2a', 'p2b', 'p1a', 'p1b'];
const STATUS = { par: 'PAR', brn: 'BRN', psn: 'PSN', tox: 'TOX', slp: 'SLP', frz: 'FRZ' };
const STATUS_NAME = { par: 'paralysed', brn: 'burned', psn: 'poisoned', tox: 'badly poisoned', slp: 'asleep', frz: 'frozen' };
const BOOSTS = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', accuracy: 'Acc', evasion: 'Eva' };

const plate = (slot) => `
  <article class="plate" data-slot="${slot}" hidden>
    <div class="plate-head"><b class="plate-name"></b><span class="plate-status"></span><span class="plate-level"></span></div>
    <div class="hp"><i class="hp-lost"></i><i class="hp-now"></i></div>
    <div class="plate-foot"><span class="plate-types"></span><span class="plate-hp"></span><span class="plate-item"></span></div>
    <div class="plate-boosts"></div>
    ${slot[1] === '1' ? '<div class="plate-plan"></div>' : ''}
  </article>`;

export const TEMPLATE = `
  <div class="hud">
    <header class="hud-top">
      <div class="side foe"><b class="side-name"></b><span class="bench" data-side="foe"></span></div>
      <div class="state"><span class="turn"></span><span class="field"></span></div>
    </header>
    <div class="plates foe">${plate('p2a')}${plate('p2b')}</div>
    <section class="feed" aria-label="Battle commentary"><ol></ol></section>
    <p class="caption" role="status"></p>
    <div class="base">
      <div class="own">
        <div class="side you"><span class="bench" data-side="you"></span></div>
        <div class="plates you">${plate('p1a')}${plate('p1b')}</div>
      </div>
      <section class="deck" aria-label="Your actions"></section>
    </div>
    <div class="targets"></div>
    <div class="tags" aria-hidden="true"></div>
  </div>`;

export class Hud {
  constructor(root, stage, trainer) {
    this.root = root;
    this.stage = stage;
    this.trainer = trainer;
    this.$ = (s) => root.querySelector(s);
    this.mons = {};
    this.foes = [];           // opponents seen so far
    this.field = new Map();
    this.$('.side-name').textContent = trainer.title;
  }

  plate(slot) { return this.$(`.plate[data-slot="${slot}"]`); }

  /* ---------- Panels ---------- */

  update(slot, instant = false) {
    const mon = this.mons[slot];
    if (!mon) return;
    const mine = slot[1] === '1';
    // Keep the reserves' copy of your own Pokémon in step
    const kept = mine && this.team?.find((p) => p.name === mon.name);
    if (kept) Object.assign(kept, { hp: mon.hp, maxhp: mon.max, status: mon.status, fainted: mon.fainted });

    const el = this.plate(slot);
    const share = Math.max(0, mon.hp / mon.max);
    const percent = Math.ceil(share * 100);
    const set = (name, html) => { const node = el.querySelector(name); if (node.innerHTML !== html) node.innerHTML = html; };
    set('.plate-name', mon.name);
    set('.plate-types', mon.types.map((t) => `<i class="ptype" style="--type:${solid(t)}" title="${t}">${t}</i>`).join(''));
    set('.plate-level', `Lv ${mon.level}`);
    const bar = el.querySelector('.hp');
    bar.classList.toggle('instant', instant);
    bar.style.setProperty('--hp', share);
    bar.dataset.level = share > 0.5 ? 'high' : share > 0.2 ? 'mid' : 'low';
    const status = el.querySelector('.plate-status');
    status.textContent = STATUS[mon.status] ?? '';
    status.dataset.status = mon.status ?? '';
    set('.plate-item', mon.item ? (mon.used ? `<s>${mon.item}</s>` : mon.item) : '');
    set('.plate-hp', mine ? `<b>${percent}%</b><span> ${mon.hp}/${mon.max}</span>` : `<b>${percent}%</b>`);
    set('.plate-boosts', Object.entries(mon.boosts).filter(([, n]) => n).map(([s, n]) => `<i class="${n > 0 ? 'up' : 'down'}">${BOOSTS[s]} ${n > 0 ? '+' : '−'}${Math.abs(n)}</i>`).join(''));
    el.setAttribute('aria-label', `${mon.name}, ${mon.types.join(' and ')} type, ${percent}% HP${mon.status ? `, ${STATUS_NAME[mon.status]}` : ''}`);
  }

  show(slot, on) {
    const el = this.plate(slot);
    if (on === !el.hidden) return;
    el.hidden = !on;
  }

  plan(slot, html) { const el = this.plate(slot)?.querySelector('.plate-plan'); if (el && el.innerHTML !== html) el.innerHTML = html; }

  /* ---------- Reserves: yours, and the ones the opponent has shown ---------- */

  bench() {
    const out = (side) => new Set([`${side}a`, `${side}b`].map((s) => this.mons[s]).filter((m) => m && !m.fainted).map((m) => m.name));
    const active = out('p1');
    this.$('[data-side=you]').innerHTML = (this.team ?? []).filter((p) => !active.has(p.name)).map((p) => `
      <span class="spare ${p.fainted ? 'fainted' : ''}" title="${p.name}: ${p.fainted ? 'fainted' : `${Math.ceil(p.hp / p.maxhp * 100)}% HP`}"><img src="${icon(p.sprite)}" alt="${p.name}${p.fainted ? ', fainted' : ' in reserve'}"><i style="--hp:${p.fainted ? 0 : p.hp / p.maxhp}"></i></span>`).join('');
    const there = out('p2');
    this.$('[data-side=foe]').innerHTML = this.foes.filter((f) => !there.has(f.name)).map((f) => `
      <span class="spare ${f.fainted ? 'fainted' : ''}" title="${f.name}${f.fainted ? ': fainted' : ''}"><img src="${icon(f.species.id)}" alt="${f.name}${f.fainted ? ', fainted' : ' in reserve'}"></span>`).join('')
      + '<span class="spare" title="Not seen yet"><i class="pokeball"></i></span>'.repeat(Math.max(0, 4 - this.foes.length));
  }

  /* ---------- Commentary ---------- */

  turn(n) {
    this.$('.turn').textContent = `Turn ${n}`;
    this.line(`Turn ${n}`, 'turn');
  }

  // side: you, foe or neither, so each side's actions are easy to tell apart
  line(text, kind = '', side = '') {
    const list = this.$('.feed ol');
    const li = document.createElement('li');
    li.className = [kind, side].filter(Boolean).join(' ');
    li.textContent = text;
    list.append(li);
    while (list.children.length > 120) list.firstChild.remove();
    list.scrollTop = list.scrollHeight;
  }

  say(text) {
    const box = this.$('.caption');
    box.textContent = text;
    box.classList.toggle('on', !!text);
    box.classList.remove('thinking');
  }

  thinking() {
    const box = this.$('.caption');
    box.innerHTML = `${this.trainer.title} is thinking<span class="dots"><i></i><i></i><i></i></span>`;
    box.classList.add('on', 'thinking');
  }

  drawField() { this.$('.field').innerHTML = [...this.field.values()].map((name) => `<i>${name}</i>`).join(''); }

  /* ---------- Over the Pokémon ---------- */

  number(slot, change) {
    const percent = Math.round(Math.abs(change) * 100);
    if (percent) this.tag(slot, `${change < 0 ? '−' : '+'}${percent}%`, change < 0 ? 'damage' : 'healed');
  }

  tag(slot, text, kind) {
    const at = this.stage.where(slot);
    const el = document.createElement('span');
    el.className = `tag ${kind}`;
    el.textContent = text;
    const big = kind === 'damage' || kind === 'healed';
    el.style.left = `${Math.min(this.root.clientWidth - 70, Math.max(70, at.x + (big ? at.w * 0.28 : 0)))}px`;
    el.style.top = `${Math.max(96, at.y - at.h * (big ? 0.12 : 0.5))}px`;
    this.$('.tags').append(el);
    setTimeout(() => el.remove(), 1300);
  }
}

export { chip };
