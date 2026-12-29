// Everything drawn over the arena while a battle plays: HP bars, commentary,
// the opponent's party, field conditions and floating numbers.

import { chip } from './types.js';
import { icon } from './sprites.js';
import { pixel } from './pixels.js';

export const SLOTS = ['p2a', 'p2b', 'p1a', 'p1b'];
const STATUS = { par: 'PAR', brn: 'BRN', psn: 'PSN', tox: 'TOX', slp: 'SLP', frz: 'FRZ' };
const STATUS_NAME = { par: 'paralysed', brn: 'burned', psn: 'poisoned', tox: 'badly poisoned', slp: 'asleep', frz: 'frozen' };
const BOOSTS = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', accuracy: 'Acc', evasion: 'Eva' };

export const level = (share) => (share > 0.5 ? 'high' : share > 0.2 ? 'mid' : 'low');

// A line that types itself out. Screen readers get it whole.
const safe = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export const typed = (text) => `<span class="sr">${safe(text)}</span><span class="typed" aria-hidden="true">${[...text].map((c, i) => `<i style="--i:${i}">${safe(c)}</i>`).join('')}</span>`;

const plate = (slot) => `
  <article class="plate" data-slot="${slot}" hidden>
    <div class="plate-head"><b class="plate-name"></b><span class="plate-status"></span><span class="plate-hp"></span></div>
    <div class="hp"><i class="hp-lost"></i><i class="hp-now"></i></div>
    <div class="plate-foot"><span class="plate-types"></span><span class="plate-item"></span></div>
    <div class="plate-boosts"></div>
  </article>`;

export const TEMPLATE = `
  <div class="battle-hud">
    <header class="rival"><b class="side-name"></b><span class="tray"></span><span class="turn"></span><span class="field"></span></header>
    <div class="plates foe">${plate('p2a')}${plate('p2b')}</div>
    <div class="plates you">${plate('p1a')}${plate('p1b')}</div>
    <section class="log" aria-label="Battle log"><ol></ol></section>
    <div class="targets"></div>
    <div class="tags" aria-hidden="true"></div>
    <footer class="textbox">
      <p class="say" role="status"></p>
      <section class="deck" aria-label="Your actions"></section>
    </footer>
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

  /* ---------- HP bars ---------- */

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
    set('.plate-types', mon.types.map(chip).join(''));
    const bar = el.querySelector('.hp');
    bar.classList.toggle('instant', instant);
    bar.style.setProperty('--hp', share);
    bar.dataset.level = level(share);
    const status = el.querySelector('.plate-status');
    status.textContent = STATUS[mon.status] ?? '';
    status.dataset.status = mon.status ?? '';
    set('.plate-item', mon.item ? (mon.used ? `${mon.item} used` : mon.item) : '');
    set('.plate-hp', mine ? `${mon.hp}/${mon.max}` : `${percent}%`);
    set('.plate-boosts', Object.entries(mon.boosts).filter(([, n]) => n).map(([s, n]) => `<span class="${n > 0 ? 'up' : 'down'}">${BOOSTS[s]} ${n > 0 ? '+' : '−'}${Math.abs(n)}</span>`).join(''));
    el.setAttribute('aria-label', `${mon.name}, ${mon.types.join(' and ')} type, ${percent}% HP${mon.status ? `, ${STATUS_NAME[mon.status]}` : ''}`);
  }

  show(slot, on) {
    const el = this.plate(slot);
    if (on === !el.hidden) return;
    el.hidden = !on;
    this.place();
  }

  // The opponents' bars stay over their heads, wherever the camera goes
  place() {
    const width = this.root.clientWidth;
    const half = width < 761 ? 78 : 104;
    const at = ['p2a', 'p2b'].map((slot) => {
      const { x, y, h } = this.stage.where(slot);
      return { el: this.plate(slot), x, y: y - h / 2 - 12 };
    });
    const [a, b] = at;
    if (!a.el.hidden && !b.el.hidden) {
      const [l, r] = a.x < b.x ? [a, b] : [b, a];
      const push = Math.max(0, half * 2 + 8 - (r.x - l.x)) / 2;
      const shift = Math.max(0, half + 8 - (l.x - push)) - Math.max(0, r.x + push - (width - half - 8));
      l.x += shift - push;
      r.x += shift + push;
    }
    for (const { el, x, y } of at) {
      if (el.hidden) continue;
      const left = Math.min(width - half - 8, Math.max(half + 8, x));
      el.style.transform = `translate(${Math.round(left - half)}px, ${Math.round(Math.min(this.root.clientHeight * 0.55, Math.max(118, y)))}px) translateY(-100%)`;
    }
  }

  /* ---------- The opponent's four: a Poké Ball until each one appears ---------- */

  bench() {
    this.$('.tray').innerHTML = this.foes.map((f) => `<img class="${f.fainted ? 'fainted' : ''}" src="${icon(f.species.id)}" alt="${f.name}${f.fainted ? ', fainted' : ''}" title="${f.name}${f.fainted ? ', fainted' : ''}">`).join('')
      + `<span title="Not seen yet">${pixel.ball}</span>`.repeat(Math.max(0, 4 - this.foes.length));
  }

  /* ---------- Words ---------- */

  turn(n) {
    this.$('.turn').textContent = `Turn ${n}`;
    this.line(`Turn ${n}`, 'turn');
  }

  // side: you, foe or neither, so each side's actions are easy to tell apart
  line(text, kind = '', side = '') {
    const list = this.$('.log ol');
    const li = document.createElement('li');
    li.className = [kind, side].filter(Boolean).join(' ');
    li.textContent = text;
    list.append(li);
    while (list.children.length > 200) list.firstChild.remove();
    list.scrollTop = list.scrollHeight;
  }

  say(text) {
    if (text === this.saying) return;
    this.saying = text;
    this.$('.say').innerHTML = text ? typed(text) : '';
  }

  thinking() {
    this.saying = null;
    this.$('.say').innerHTML = `${this.trainer.title} is thinking<span class="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>`;
  }

  drawField() { this.$('.field').innerHTML = [...this.field.values()].map((name) => `<span>${name}</span>`).join(''); }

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
    el.style.left = `${Math.min(this.root.clientWidth - 110, Math.max(110, at.x + (big ? at.w * 0.28 : 0)))}px`;
    el.style.top = `${Math.max(96, at.y - at.h * (big ? 0.12 : 0.3))}px`;
    this.$('.tags').append(el);
    setTimeout(() => el.remove(), 1300);
  }
}
