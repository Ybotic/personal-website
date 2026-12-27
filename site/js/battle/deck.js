// Choosing actions, one Pokémon after the other. There is no confirm button:
// as soon as the last action is chosen the turn locks and begins.
//
//   choosing -> locked, exactly once per request

import { chip, solid, bright } from './types.js';
import { icon } from './sprites.js';
import { play } from './sound.js';

const AIMED = new Set(['normal', 'any', 'adjacentFoe']);
const HELPS_ALLY = new Set(['pollenpuff', 'healpulse', 'floralhealing']);
const EVERYONE = { allAdjacentFoes: 'both opponents', allAdjacent: 'everyone nearby', all: 'the whole field', allySide: 'your side', foeSide: 'their side', allyTeam: 'your team', allies: 'your side' };
const CATEGORY = {
  Physical: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0l1.7 4.6L14 2.3l-2 4.5 4 1.2-4 1.9 2.2 4-4.6-1.8L8 16l-1.7-4L2 14l2-4.2L0 8l4.2-1.4L2.2 2.4l4.2 2z"/></svg>',
  Special: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill-rule="evenodd" d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 2.4a4.6 4.6 0 110 9.2 4.6 4.6 0 010-9.2zm0 2.3a2.3 2.3 0 100 4.6 2.3 2.3 0 000-4.6z"/></svg>',
  Status: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 12.2V8a2.6 2.6 0 010-5.2 5.2 5.2 0 010 10.4z"/></svg>',
};
const LABEL = (x) => (x === 0 ? ['No effect', 'none'] : x >= 4 ? ['Extremely effective', 'super'] : x > 1 ? ['Super effective', 'super'] : x < 1 ? ['Not very effective', 'weak'] : ['Effective', 'even']);

export class Deck {
  constructor(hud, stage) {
    this.hud = hud;
    this.stage = stage;
    this.el = hud.$('.deck');
    this.targets = hud.$('.targets');
    this.focus = 0; // which opponent the matchups are shown against
    this.locked = true;
    this.el.onclick = (e) => this.press(e);
    this.targets.onclick = (e) => this.press(e);
    hud.$('.plates.you').onclick = (e) => { const b = e.target.closest('[data-undo]'); if (b) this.undo(+b.dataset.undo); };
    hud.$('.plates.foe').onclick = (e) => { const p = e.target.closest('.plate'); if (p) this.look(p.dataset.slot === 'p2b' ? 1 : 0); };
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
    if (!this.foe(this.focus)) this.focus = this.foe(0) ? 0 : 1;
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

  draw() {
    const { current, request, picks, hud } = this;
    const name = (i) => request.team[i].name;
    picks.forEach((p, i) => hud.plan(`p1${'ab'[i]}`, p?.label ? `<span><b>${p.label}</b>${p.detail ? ` ${p.detail}` : ''}</span><button type="button" data-undo="${i}">Change</button>` : ''));
    ['p1a', 'p1b'].forEach((s, i) => hud.plate(s).classList.toggle('current', !request.force && i === current));
    ['p2a', 'p2b'].forEach((s, i) => hud.plate(s).classList.toggle('focus', !request.force && !this.aiming && i === this.focus && !!this.foe(0) && !!this.foe(1)));

    hud.say('');
    this.el.innerHTML = request.force ? this.replaceView(current) : this.aiming !== null ? this.aimView(current) : this.moveView(current, name(current));
    this.el.dataset.view = request.force ? 'replace' : this.aiming !== null ? 'aim' : 'moves';
    this.drawTargets();
    this.stage.mark(this.aiming !== null
      ? this.aims(current, this.move).map((a) => ({ slot: a.slot, colour: a.ally || a.self ? '#6EE7B7' : '#FFD66B' }))
      : request.force ? [] : [{ slot: `p1${'ab'[current]}`, colour: '#8FA5FF' }]);
    this.el.querySelector('[data-aim], [data-move]:not(:disabled), [data-swap]:not(:disabled)')?.focus({ preventScroll: true });
  }

  get move() { return this.request.active[this.current].moves[this.aiming]; }

  head(title, extra = '') {
    const earlier = this.picks.slice(0, this.current).some((p) => p?.label);
    const back = this.aiming !== null || earlier;
    return `<header>${back ? '<button type="button" class="step" data-back aria-label="Back">‹</button>' : ''}<h2>${title}</h2>${extra}</header>`;
  }

  moveView(slot, name) {
    const active = this.request.active[slot];
    const foes = [0, 1].map((k) => this.foe(k));
    const both = foes[0] && foes[1];
    const matchup = both ? `<div class="versus" role="group" aria-label="Show matchups against">${foes.map((f, k) => `<button type="button" data-focus="${k}" aria-pressed="${k === this.focus}">vs ${f.name}</button>`).join('')}</div>` : '';
    const mega = active.mega ? `<button type="button" class="mega" data-mega aria-pressed="${this.mega}">Mega Evolve</button>` : '';
    const taken = this.picks[1 - slot]?.to;
    return `${this.head(`What will ${name} do?`, mega + matchup)}
      <div class="moves">${active.moves.map((m, i) => this.moveButton(m, i)).join('')}</div>
      <div class="reserve"><span>${active.trapped ? 'Can’t be switched out' : this.spares().length ? 'Switch' : 'No reserves left'}</span>${active.trapped ? '' : this.spares().map((p) => this.spare(p, taken === p.index)).join('')}</div>`;
  }

  moveButton(m, i) {
    const x = m.foes[this.focus];
    const [label, kind] = x === null || x === undefined ? [EVERYONE[m.target] && m.category === 'Status' ? `For ${EVERYONE[m.target]}` : m.category === 'Status' ? 'Support' : '', 'quiet'] : LABEL(x);
    const spread = m.category !== 'Status' && EVERYONE[m.target] ? `<em>Hits ${m.target === 'allAdjacentFoes' ? 'both' : 'all'}</em>` : '';
    const about = `${m.type}, ${m.category}${m.power ? `, power ${m.power}` : ''}${m.accuracy ? `, accuracy ${m.accuracy}%` : ''}. ${m.text}`.replace(/"/g, '&quot;');
    return `<button type="button" class="move" data-move="${i}" style="--type:${solid(m.type)};--bright:${bright(m.type)}" ${m.disabled || m.pp === 0 ? 'disabled' : ''} title="${about}">
      <b>${m.name}</b><span class="pp">${m.pp === undefined ? '' : `${m.pp}<small>/${m.maxpp}</small>`}</span>
      <span class="kind">${CATEGORY[m.category]}${m.type}${spread}</span><span class="fit ${kind}">${label}</span></button>`;
  }

  spare(p, taken) {
    return `<button type="button" class="swap" data-swap="${p.index}" ${taken ? 'disabled' : ''}><img src="${icon(p.sprite)}" alt=""><span>${p.name}<small>${Math.ceil(p.hp / p.maxhp * 100)}%${p.status ? ` ${p.status.toUpperCase()}` : ''}</small></span></button>`;
  }

  aimView(slot) {
    const m = this.move;
    return `${this.head(`${m.name}`, chip(m.type))}
      <div class="aims">${this.aims(slot, m).map((a, i) => {
    const [label, kind] = a.ally ? ['Your partner', 'ally'] : a.self ? ['Itself', 'ally'] : a.effect === null ? ['Opponent', 'even'] : LABEL(a.effect);
    return `<button type="button" class="aim ${kind}" data-aim="${i}"><img src="${icon(a.mon.species.id)}" alt=""><span><b>${a.mon.name}</b><small class="fit ${kind}">${label}</small></span></button>`;
  }).join('')}</div>
      <p class="tip">Pick a target here or in the arena.</p>`;
  }

  replaceView(slot) {
    const taken = this.picks[1 - slot]?.to;
    return `${this.head('Who goes in next?')}
      <div class="aims">${this.spares().map((p) => `<button type="button" class="aim" data-swap="${p.index}" ${taken === p.index ? 'disabled' : ''}><img src="${icon(p.sprite)}" alt=""><span><b>${p.name}</b><small>${Math.ceil(p.hp / p.maxhp * 100)}% HP</small></span></button>`).join('')}</div>`;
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
    if (d.focus) return this.look(+d.focus);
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

  look(k) {
    if (this.locked || this.request.force || !this.foe(k)) return;
    this.focus = k;
    if (this.aiming === null) this.draw();
  }

  setMove(slot, n, aim) {
    const move = this.request.active[slot].moves[n];
    const wide = EVERYONE[move.target];
    if (aim && !aim.ally && !aim.self) this.focus = aim.slot === 'p2b' ? 1 : 0;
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
    picks.forEach((p, i) => hud.plan(`p1${'ab'[i]}`, p?.label && !request.force ? `<span><b>${p.label}</b>${p.detail ? ` ${p.detail}` : ''}</span>` : ''));
    SIDES.forEach((s) => hud.plate(s).classList.remove('current', 'focus'));
    hud.root.classList.remove('choosing');
    this.targets.innerHTML = '';
    this.stage.mark([]);
    this.el.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    resolve(picks.map((p, i) => (p.move && this.mega && request.active?.[i]?.mega ? `${p.choice} mega` : p.choice)).join(', '));
  }

  clearPlans() { ['p1a', 'p1b'].forEach((s) => this.hud.plan(s, '')); }
}

const SIDES = ['p1a', 'p1b', 'p2a', 'p2b'];
