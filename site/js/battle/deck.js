// Choosing actions, one Pokémon after the other. There is no confirm button:
// as soon as the last action is chosen the turn locks and begins.
//
//   choosing -> locked, exactly once per request

import { bright, solid } from './types.js';
import { icon } from './sprites.js';
import { play } from './sound.js';
import { pixel } from './pixels.js';
import { level } from './hud.js';

const AIMED = new Set(['normal', 'any', 'adjacentFoe']);
const HELPS_ALLY = new Set(['pollenpuff', 'healpulse', 'floralhealing']);
const EVERYONE = { allAdjacentFoes: 'both opponents', allAdjacent: 'everyone nearby', all: 'the whole field', allySide: 'your side', foeSide: 'their side', allyTeam: 'your team', allies: 'your side' };
const LABEL = (x) => (x === 0 ? ['No effect', 'none'] : x > 1 ? ['Super effective', 'super'] : x < 1 ? ['Not very effective', 'weak'] : ['Effective', 'even']);

export class Deck {
  constructor(hud, stage) {
    this.hud = hud;
    this.stage = stage;
    this.el = hud.$('.deck');
    this.targets = hud.$('.targets');
    this.locked = true;
    this.el.onclick = (e) => this.press(e);
    this.targets.onclick = (e) => this.press(e);
    this.el.addEventListener('focusin', (e) => {
      const n = e.target.closest('[data-move]')?.dataset.move;
      const line = this.el.querySelector('.about');
      if (n && line) line.textContent = this.about(this.request.active[this.current].moves[n]);
    });
    this.keys = (e) => {
      if (this.locked || e.defaultPrevented || e.target.closest?.('dialog[open]')) return;
      if (e.key === 'Escape') this.back();
      const n = +e.key;
      if (n >= 1 && n <= 4) this.el.querySelectorAll('[data-move], [data-aim]')[n - 1]?.click();
    };
    addEventListener('keydown', this.keys);
  }

  destroy() { removeEventListener('keydown', this.keys); }

  // Resolves once, to a choice in Showdown's notation: "move 1 2, switch 3"
  choose(request) {
    this.request = request;
    this.locked = false;
    this.aiming = null;
    this.mega = !!request.active?.some((a) => a?.mega);
    const skip = () => ({ choice: 'pass', skip: true });
    if (request.force) {
      this.picks = request.force.map((must) => (must ? null : skip()));
      // More gaps than reserves: the second gap stays empty
      let extra = this.picks.filter((p) => !p).length - this.spares().length;
      for (let i = 1; i >= 0 && extra > 0; i--) if (!this.picks[i]) { this.picks[i] = skip(); extra--; }
    } else {
      this.picks = request.active.map((a) => (a ? null : skip()));
    }
    this.hud.root.classList.add('choosing');
    return new Promise((resolve) => { this.resolve = resolve; this.draw(); });
  }

  /* ---------- Who and what ---------- */

  get current() { return this.picks.findIndex((p) => !p); }
  spares() { return this.request.team.filter((p) => !p.active && !p.fainted); }
  foe(k) { const m = this.hud.mons[k ? 'p2b' : 'p2a']; return m && !m.fainted ? m : null; }

  aims(slot, move) {
    const at = (s, suffix, more) => ({ slot: s, suffix, mon: this.hud.mons[s], ...more });
    const foes = ['p2a', 'p2b'].map((s, k) => at(s, ` ${k + 1}`, { effect: move.foes[k] }));
    const ally = at(`p1${'ba'[slot]}`, ` -${2 - slot}`, { ally: true });
    const self = at(`p1${'ab'[slot]}`, ` -${slot + 1}`, { self: true });
    const up = (list) => list.filter((a) => a.mon && !a.mon.fainted);
    if (move.target === 'adjacentAlly') return up([ally]);
    if (move.target === 'adjacentAllyOrSelf') return up([self, ally]);
    if (!AIMED.has(move.target)) return [];
    return up(move.target === 'adjacentFoe' ? foes : [...foes, ally]);
  }

  /* ---------- Drawing ---------- */

  // Top to bottom: the question, the answers, more about the one you're on, and
  // who could come in instead
  draw() {
    const { current, request, hud } = this;
    ['p1a', 'p1b'].forEach((s, i) => hud.plate(s).classList.toggle('current', !request.force && i === current));

    hud.say('');
    this.el.dataset.view = request.force ? 'replace' : this.aiming !== null ? 'aim' : 'moves';
    this.el.innerHTML = request.force ? this.replaceView(current) : this.aiming !== null ? this.aimView(current) : this.moveView(current);
    this.drawTargets();
    this.stage.mark(this.aiming !== null
      ? this.aims(current, this.move).map((a) => ({ slot: a.slot, colour: a.ally || a.self ? '#6EE7B7' : '#FFD66B' }))
      : request.force ? [] : [{ slot: `p1${'ab'[current]}`, colour: '#8FA5FF' }]);
    this.el.querySelector('[data-aim], [data-move]:not(:disabled), [data-swap]:not(:disabled)')?.focus({ preventScroll: true });
  }

  get move() { return this.request.active[this.current].moves[this.aiming]; }

  ask(title, extra = '') {
    const back = this.aiming !== null || this.picks.slice(0, this.current).some((p) => p?.label);
    return `<header><h2>${title}</h2>${extra}${back ? `<button type="button" class="key" data-back>${pixel.back}Back</button>` : ''}</header>`;
  }

  moveView(slot) {
    const active = this.request.active[slot];
    const mega = active.mega ? `<button type="button" class="key mega" data-mega aria-pressed="${this.mega}">${pixel.mega}Mega Evolve</button>` : '';
    const taken = this.picks[1 - slot]?.to;
    const spares = this.spares();
    return `${this.ask(`What will ${this.request.team[slot].name} do?`, mega)}
      <div class="moves">${active.moves.map((m, i) => this.moveButton(m, i)).join('')}</div>
      <p class="about"></p>
      <div class="bench"><span>${active.trapped ? 'Can’t switch out' : spares.length ? 'Switch to' : 'No one left to switch in'}</span>${active.trapped ? '' : spares.map((p) => this.spare(p, taken === p.index)).join('')}</div>`;
  }

  // What the move under the cursor is, in one line
  about(m) {
    const wide = EVERYONE[m.target];
    return [m.type, m.category === 'Status' ? 'Status' : `${m.category}, power ${m.power || 'varies'}`, m.accuracy ? `${m.accuracy}% accurate` : '', wide ? `on ${wide}` : '', m.pp === undefined ? '' : `${m.pp}/${m.maxpp} PP`].filter(Boolean).join(', ');
  }

  moveButton(m, i) {
    // Only say so when it is better or worse than usual
    const foes = [0, 1].filter((k) => this.foe(k) && (m.foes[k] ?? 1) !== 1);
    return `<button type="button" class="move" data-move="${i}" style="--type:${solid(m.type)};--bright:${bright(m.type)}" ${m.disabled || m.pp === 0 ? 'disabled' : ''} title="${m.text.replace(/"/g, '&quot;')}">
      ${pixel[m.category.toLowerCase()]}<b>${m.name}</b>
      <span class="fits">${foes.map((k) => {
    const [label, kind] = LABEL(m.foes[k]);
    return `<span class="fit ${kind}" title="${label} on ${this.foe(k).name}"><img src="${icon(this.foe(k).species.id)}" alt="${this.foe(k).name}">×${m.foes[k]}</span>`;
  }).join('')}</span></button>`;
  }

  life(p) {
    const share = p.hp / p.maxhp;
    return `<span class="life" data-level="${level(share)}" style="--hp:${share}"></span>`;
  }

  spare(p, taken) {
    return `<button type="button" class="swap" data-swap="${p.index}" ${taken ? 'disabled' : ''}><img src="${icon(p.sprite)}" alt=""><span><b>${p.name}</b>${this.life(p)}</span></button>`;
  }

  aimView(slot) {
    const m = this.move;
    return `${this.ask(`${m.name} on which Pokémon?`)}
      <div class="aims">${this.aims(slot, m).map((a, i) => {
    const [label, kind] = a.ally ? ['Your partner', 'ally'] : a.self ? ['Itself', 'ally'] : a.effect === null ? ['Opponent', 'even'] : LABEL(a.effect);
    return `<button type="button" class="aim ${kind}" data-aim="${i}"><img src="${icon(a.mon.species.id)}" alt=""><span><b>${a.mon.name}</b><small>${label}</small></span></button>`;
  }).join('')}</div>`;
  }

  replaceView(slot) {
    const taken = this.picks[1 - slot]?.to;
    return `${this.ask('Who goes in next?')}
      <div class="aims">${this.spares().map((p) => `<button type="button" class="aim" data-swap="${p.index}" ${taken === p.index ? 'disabled' : ''}><img src="${icon(p.sprite)}" alt=""><span><b>${p.name}</b>${this.life(p)}</span></button>`).join('')}</div>`;
  }

  // Click targets over the Pokémon themselves
  drawTargets() {
    const list = this.aiming === null ? [] : this.aims(this.current, this.move);
    this.targets.innerHTML = list.map((a, i) => `<button type="button" class="spot ${a.ally || a.self ? 'ally' : ''}" data-aim="${i}" data-slot="${a.slot}" tabindex="-1" aria-hidden="true"></button>`).join('');
    this.place();
  }

  place() {
    for (const b of this.targets.children) {
      const at = this.stage.where(b.dataset.slot);
      Object.assign(b.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${Math.max(90, at.w * 1.05)}px`, height: `${Math.max(90, at.h * 1.1)}px` });
    }
  }

  /* ---------- Choosing ---------- */

  press(e) {
    const b = e.target.closest('button');
    if (!b || b.disabled || this.locked) return;
    const d = b.dataset;
    const slot = this.current;
    if ('back' in d) return this.back();
    play.select();
    if ('mega' in d) { this.mega = !this.mega; return this.draw(); }
    if (d.swap) {
      const mon = this.request.team[+d.swap];
      return this.set(slot, { choice: `switch ${mon.index + 1}`, to: mon.index, label: this.request.force ? mon.name : 'Switch', detail: this.request.force ? '' : `to ${mon.name}` });
    }
    if (d.aim) return this.setMove(slot, this.aiming, this.aims(slot, this.move)[+d.aim]);
    if (d.move) {
      const move = this.request.active[slot].moves[+d.move];
      const aims = this.aims(slot, move);
      const foes = aims.filter((a) => !a.ally && !a.self);
      // Only ask when there is a real choice to make
      if (aims.length > 1 && (foes.length !== 1 || HELPS_ALLY.has(move.id))) { this.aiming = +d.move; return this.draw(); }
      return this.setMove(slot, +d.move, foes[0] ?? aims[0]);
    }
    return null;
  }

  setMove(slot, n, aim) {
    const move = this.request.active[slot].moves[n];
    const wide = EVERYONE[move.target];
    this.set(slot, {
      choice: `move ${n + 1}${aim ? aim.suffix : ''}`, move: true, label: move.name,
      detail: aim ? `on ${aim.self ? 'itself' : aim.mon.name}` : wide ? `${move.category === 'Status' ? 'for' : 'on'} ${wide}` : '',
    });
  }

  set(slot, pick) {
    this.picks[slot] = pick;
    this.aiming = null;
    if (this.picks.every(Boolean)) this.lock(); else this.draw();
  }

  back() {
    if (this.locked) return;
    play.back();
    if (this.aiming !== null) { this.aiming = null; return this.draw(); }
    const last = this.picks.slice(0, this.current).findLastIndex((p) => p?.label);
    if (last >= 0) this.undo(last);
  }

  undo(slot) {
    if (this.locked || !this.picks[slot]?.label) return;
    // Later choices may depend on this one, so ask for them again too
    for (let i = slot; i < this.picks.length; i++) if (!this.picks[i]?.skip) this.picks[i] = null;
    this.aiming = null;
    this.draw();
  }

  // Both actions are in. From here nothing can change them or send them twice.
  lock() {
    if (this.locked) return;
    this.locked = true;
    const { resolve, request, picks, hud } = this;
    this.resolve = null;
    play.confirm();
    ['p1a', 'p1b'].forEach((s) => hud.plate(s).classList.remove('current'));
    hud.root.classList.remove('choosing');
    this.targets.innerHTML = '';
    this.stage.mark([]);
    this.el.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    resolve(picks.map((p, i) => (p.move && this.mega && request.active?.[i]?.mega ? `${p.choice} mega` : p.choice)).join(', '));
  }
}
