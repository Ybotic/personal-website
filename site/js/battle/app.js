// The game around the battle: lobby, team preview, the challenge, the battle
// loop, results and records. One arena runs behind every screen, so moving
// between them is a camera move, not a new page.

import { Arena } from './arena.js';
import { typed } from './hud.js';
import { pixel } from './pixels.js';
import { chip } from './types.js';
import { play, wake, isMuted, setMuted, ambience, music, roar } from './sound.js';
import { preload, icon } from './sprites.js';
import { read, save, results, remember, summary } from './progress.js';

const STATS = [['hp', 'HP'], ['spa', 'Sp. Atk'], ['atk', 'Attack'], ['spd', 'Sp. Def'], ['def', 'Defense'], ['spe', 'Speed']];
const GUEST = 20; // where the arena puts Pokémon that aren't yours when you look at them
const LEVELS = [
  ['easy', 'Easy', 'Makes simple choices and never switches.'],
  ['normal', 'Normal', 'Knows its matchups and combines attacks.'],
  ['hard', 'Hard', 'Plays each turn out ahead of time before choosing.'],
];
const TRAINERS = [
  ['acetrainer', 'Ace Trainer', ['Marco', 'Devin', 'Theo']], ['acetrainerf', 'Ace Trainer', ['Maya', 'Priya', 'Elena']], ['veteran', 'Veteran', ['Harlan', 'Osamu']],
  ['veteranf', 'Veteran', ['Ingrid', 'Rosa']], ['blackbelt', 'Black Belt', ['Kenji', 'Dale']], ['psychic', 'Psychic', ['Milo', 'Ansel']], ['scientist', 'Scientist', ['Niels', 'Rowan']],
  ['hiker', 'Hiker', ['Bram', 'Otis']], ['beauty', 'Beauty', ['Celine', 'Noor']], ['dragontamer', 'Dragon Tamer', ['Ryker', 'Darius']], ['birdkeeper', 'Bird Keeper', ['Wren', 'Jonah']],
  ['collector', 'Collector', ['Felix', 'Hugo']], ['lass', 'Lass', ['Lena', 'Poppy']],
];
const LINES = ['Four of mine, four of yours. Let’s go.', 'I’ve been waiting for a real doubles battle.', 'Hope your partners get along. Mine do.', 'Don’t blink. Turn one matters.'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mood = () => (document.documentElement.dataset.theme === 'dark' ? 'night' : 'evening');

/* ---------- Engine, in a worker ---------- */

let worker = null;
let calls = 0;
const waiting = new Map();

function ask(type, data = {}) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, result, failure } }) => {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      if (failure) reject(new Error(failure)); else resolve(result);
    };
    worker.onerror = (e) => {
      waiting.forEach(({ reject }) => reject(new Error(e.message || 'The battle engine failed to load')));
      waiting.clear();
      worker = null;
      roster = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++calls;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, type, ...data });
  });
}

// The six in the sidebar are the roster: read them from the page itself
const sidebar = () => [...document.querySelectorAll('#team li img')].map((img) => ({ name: img.alt, src: img.currentSrc || img.src }));
let roster = null;
export function prepare() {
  document.fonts.load('18px "Jersey 10"').catch(() => {});
  document.fonts.load('27px "Jersey 15"').catch(() => {});
  import('./stage/live.js').catch(() => {}); // starts the download; failure is handled at launch
  roster ??= ask('describe', { names: sidebar().map((p) => p.name) })
    .then(({ mons, ruleset }) => ({ ruleset, mons: mons.map((m, i) => ({ ...m, src: sidebar()[i].src })) }))
    .catch((err) => { roster = null; throw err; });
  return roster;
}

/* ---------- Game ---------- */

export async function launch(button) {
  wake();
  const game = new Game(button);
  try { await game.run(); } finally { game.close(); }
}

const QUIT = Symbol('quit');

class Game {
  constructor(button) {
    this.button = button;
    this.picked = [];
    this.level = read('fight-level', 'normal');
    this.recent = []; // who the last opponents used, so the next one is different
    const root = this.root = document.createElement('div');
    root.className = 'game';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Try out my team');
    root.innerHTML = '<div class="world-host"></div><div class="screen"></div><div class="wipe" aria-hidden="true"><i></i><i></i><b></b></div>';
    this.screen = root.querySelector('.screen');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mute]');
      if (!b) return;
      setMuted(!isMuted());
      b.outerHTML = SOUND();
      this.screen.querySelector('[data-mute]').focus({ preventScroll: true });
    });
    // One cursor, wherever you point it: with the mouse or the arrow keys
    root.addEventListener('pointermove', (e) => {
      const b = e.pointerType === 'mouse' && e.target.closest(CURSOR);
      if (b && b !== document.activeElement) b.focus({ preventScroll: true });
    });
    root.addEventListener('keydown', (e) => steer(e, root));
  }

  async run() {
    document.body.append(this.root);
    document.documentElement.classList.add('in-game');
    const team = prepare();
    team.catch(() => {}); // reported below, once awaited
    this.stage = await this.shut(() => this.makeStage());
    try {
      document.querySelectorAll('.grid, .widgets').forEach((el) => { el.inert = true; });
      this.root.classList.add('open');
      const start = this.lobby();
      this.reveal();
      ambience(true);
      const [{ mons, ruleset }] = await Promise.all([team, start]);
      this.mons = mons;
      this.ruleset = ruleset;
      for (let next = 'new'; ;) {
        if (next === 'lobby') { await this.swap(() => this.lobby()); next = 'new'; continue; }
        if (next === 'new') await this.meet();
        await this.preview();
        next = await this.fight();
      }
    } catch (err) {
      music(false);
      if (err !== QUIT) {
        console.error(err);
        this.screen.className = 'screen';
        this.screen.innerHTML = band(navigator.onLine ? 'The battle engine stopped working. Your record is safe.' : 'You’re offline, so the battle can’t load. Your record is safe.', '<button type="button" data-quit>Leave</button>');
        if (!this.root.classList.contains('open')) { this.root.classList.add('open'); this.reveal(); }
        await this.next().catch(() => {});
      }
    }
    ambience(false);
    await this.shut();
    this.arena?.destroy();
    this.stage?.destroy();
    this.stage = null;
    this.root.classList.remove('open');
    this.screen.innerHTML = '';
    await this.reveal();
  }

  close() {
    ambience(false);
    music(false);
    this.arena?.destroy();
    this.stage?.destroy();
    this.root.remove();
    document.documentElement.classList.remove('in-game');
    document.querySelectorAll('.grid, .widgets').forEach((el) => { el.inert = false; });
    this.button.focus({ preventScroll: true });
  }

  // The 3D arena, or the painted one if this device can't draw it
  async makeStage() {
    const host = this.root.querySelector('.world-host');
    const options = { mood: mood(), calm: calm() };
    const flat = async () => new (await import('./stage/flat.js')).FlatStage(host, options);
    try {
      const { LiveStage } = await import('./stage/live.js');
      const stage = new LiveStage(host, options);
      // If the graphics driver gives out mid-game, end cleanly instead of freezing
      stage.onLost = () => this.abort?.(new Error('The graphics context was lost'));
      // Too slow in 3D even at its lightest: change arenas, but never mid-battle
      stage.onSlow = async () => {
        if (this.stage !== stage || !this.screen.classList.contains('lobby')) return;
        stage.onSlow = null;
        stage.onLost = null; // destroy() gives up the context on purpose
        const light = await flat();
        this.stage = light;
        this.placeSpots?.();
        light.team(sidebar().map((p) => ({ id: spriteOf(p.name), name: p.name })));
        light.onFrame = this.placeSpots;
        stage.destroy();
      };
      await stage.ready;
      return stage;
    } catch (err) {
      console.warn('Using the simple arena:', err.message);
      host.replaceChildren();
      return flat();
    }
  }

  /* ---------- Moving between screens ---------- */

  // Resolves when a [data-next] button is pressed; a [data-quit] one ends the game
  next() {
    return new Promise((resolve, reject) => {
      this.abort = reject;
      this.screen.addEventListener('click', this.onClick = (e) => {
        const b = e.target.closest('[data-next], [data-quit]');
        if (!b) return;
        this.screen.removeEventListener('click', this.onClick);
        if ('quit' in b.dataset) { play.back(); reject(QUIT); } else { play.confirm(); resolve(b.dataset.next); }
      });
    });
  }

  // A Poké Ball snaps shut, `work` happens behind it, and reveal() opens it
  async shut(work) {
    const el = this.root.querySelector('.wipe');
    const [top, bottom] = el.querySelectorAll('i');
    const quick = calm();
    const ball = { duration: quick ? 1 : 400, easing: 'cubic-bezier(.7, 0, .3, 1)', fill: 'forwards' };
    el.classList.add('on');
    play.whoosh();
    top.animate([{ transform: 'translateY(-101%)' }, { transform: 'none' }], ball);
    bottom.animate([{ transform: 'translateY(101%)' }, { transform: 'none' }], ball);
    await el.querySelector('b').animate([{ transform: 'scale(0) rotate(-180deg)' }, { transform: 'scale(0) rotate(-180deg)', offset: 0.5 }, { transform: 'none' }], { ...ball, duration: quick ? 1 : 500 }).finished;
    if (!quick) play.slam();
    el.classList.add('busy'); // the button pulses if this takes a while
    try {
      const [result] = await Promise.all([work?.(), pause(quick ? 0 : 150)]);
      return result;
    } finally { el.classList.remove('busy'); }
  }

  async reveal() {
    const el = this.root.querySelector('.wipe');
    const [top, bottom] = el.querySelectorAll('i');
    const open = { duration: calm() ? 1 : 520, easing: 'cubic-bezier(.6, 0, .2, 1)', fill: 'forwards' };
    el.querySelector('b').animate([{ transform: 'none' }, { transform: 'scale(1.3)', offset: 0.3 }, { transform: 'scale(0)' }], open);
    top.animate([{ transform: 'none' }, { transform: 'translateY(-101%)' }], open);
    await bottom.animate([{ transform: 'none' }, { transform: 'translateY(101%)' }], open).finished;
    el.classList.remove('on');
  }

  // Cross-fade to another screen while the camera moves
  async swap(change) {
    const { screen } = this;
    if (!calm()) await screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: 'forwards' }).finished;
    const result = change();
    screen.scrollTop = 0;
    screen.getAnimations().forEach((a) => a.cancel());
    if (!calm()) screen.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
    return result;
  }

  /* ---------- Lobby ---------- */

  lobby() {
    const { stage, screen } = this;
    screen.className = 'screen lobby';
    screen.innerHTML = `
      ${strip()}
      <h1>Try out my team</h1>
      <div class="hotspots">${sidebar().map((p, i) => `<button type="button" data-mon="${i}" tabindex="-1" aria-hidden="true"><span>${p.name}</span></button>`).join('')}</div>
      ${band('Pick four of my six and take on another trainer', `
        <button type="button" data-next="new">Battle</button>
        <button type="button" data-history>Records</button>
        <button type="button" data-quit>Leave</button>`)}`;
    stage.sweep();
    stage.team(sidebar().map((p) => ({ id: spriteOf(p.name), name: p.name })));
    stage.settle();

    // The Pokémon themselves can be hovered and tapped
    const spots = [...screen.querySelectorAll('[data-mon]')];
    const place = this.placeSpots = () => spots.forEach((b, i) => {
      const at = this.stage.where(`team${i}`);
      Object.assign(b.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${at.w}px`, height: `${at.h}px` });
    });
    stage.onFrame = place;
    place();
    spots.forEach((b, i) => {
      b.onpointerenter = () => this.stage.hover(i);
      b.onpointerleave = () => this.stage.hover(-1);
    });
    screen.onclick = (e) => { if (e.target.closest('[data-history]')) this.history(); };
    screen.querySelector('.menu button').focus({ preventScroll: true });
    return this.next().then(() => { screen.querySelector('.textbox').outerHTML = band('Looking for a trainer...'); });
  }

  history() {
    const list = results();
    const box = document.createElement('dialog');
    box.className = 'window records';
    box.setAttribute('aria-label', 'Records');
    const { wins, losses, ties, streak, best } = summary();
    const party = (label, mons) => `<span class="faces" role="img" aria-label="${label} ${mons.map((m) => m.name).join(', ')}">${mons.map((m) => `<img src="${icon(m.id)}" alt="" title="${m.name}" loading="lazy">`).join('')}</span>`;
    box.innerHTML = `
      <header><h2>Records</h2><button type="button" class="key" data-close>${pixel.back}Back</button></header>
      ${list.length ? `<p>${wins} won, ${losses} lost${ties ? `, ${ties} drawn` : ''}. Current streak ${streak}, best ${best}.</p>
      <ol>${list.map((r) => `
        <li>
          <b class="${r.result}">${{ won: 'Won', lost: 'Lost', tie: 'Draw' }[r.result]}</b>
          <div>${r.trainer}<small>${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${r.forfeit ? 'forfeited' : `${r.turns} ${r.turns === 1 ? 'turn' : 'turns'}`}, ${r.level}</small></div>
          ${party('You used', r.mine)}${party('Against', r.foes)}
        </li>`).join('')}</ol>` : '<p>No battles yet. Your wins and losses will be kept here.</p>'}`;
    box.onclick = (e) => { if (e.target === box || e.target.closest('[data-close]')) { play.back(); box.close(); } };
    box.onclose = () => box.remove();
    this.root.append(box);
    box.showModal();
  }

  /* ---------- Team preview ---------- */

  // A new trainer, with six Pokémon you get to see before picking yours
  async meet() {
    const [sprite, kind, names] = pick(TRAINERS);
    const name = pick(names);
    const { foes, recent } = await ask('scout', { avoid: this.recent });
    this.recent = [...recent, ...this.recent].slice(0, 12);
    this.trainer = { sprite, name, title: `${kind} ${name}`, line: pick(LINES) };
    this.foes = foes;
  }

  async preview() {
    const { stage, screen, ruleset, trainer, foes } = this;
    this.picked = [];
    this.seen = null;
    await this.swap(() => {
      this.arena?.destroy();
      this.arena = null;
      const fresh = stage.name === 'battle';
      if (fresh) { stage.sweep(); stage.team(this.mons.slice(0, 6).map((m) => ({ id: m.sprite, name: m.name }))); }
      stage.hover(-1);
      stage.scene('roster');
      stage.onFrame = null;
      if (fresh) stage.settle(); else stage.wide(0.9);
      screen.className = 'screen preview';
      screen.onclick = null;
      screen.innerHTML = `
        ${strip(`<a href="${ruleset.source}" target="_blank" rel="noopener" title="${ruleset.game}, ${ruleset.name}">${pixel.rules}<span>${ruleset.name}</span></a>`)}
        <section class="party mine">
          <header><h1 tabindex="-1">Your team</h1><p>Pick ${ruleset.bring}. The first two start.</p></header>
          <div class="rows" role="group" aria-label="Your Pokémon"></div>
        </section>
        <section class="party theirs">
          <header>${portrait(trainer)}<h2>${trainer.title}</h2><p>Brings ${ruleset.bring} of these</p></header>
          <div class="rows" role="group" aria-label="${trainer.title}’s Pokémon">${foes.map((f, i) => `
            <button type="button" class="row" data-foe="${i}"><img src="${icon(f.sprite)}" alt=""><b>${f.name}</b><span class="types">${f.types.map(chip).join('')}</span></button>`).join('')}</div>
          <fieldset class="levels"><legend class="sr">Opponent’s skill</legend>${LEVELS.map(([id, name, text]) => `
            <label title="${text}"><input type="radio" name="level" value="${id}" ${id === this.level ? 'checked' : ''}><span>${name}</span></label>`).join('')}</fieldset>
        </section>
        <footer class="textbox">
          <div class="facts"><p class="say">${typed(`${trainer.title} wants to battle! Look over both teams, then pick your four.`)}</p></div>
          <div class="ready"><p aria-live="polite"></p><button type="button" class="start" data-next="fight"></button></div>
        </footer>`;
      if (this.mons.some((m) => m.problems.length)) {
        screen.querySelector('.mine').insertAdjacentHTML('beforeend', '<label class="expand"><input type="checkbox"> Show legal stand-ins too</label>');
        screen.querySelector('.expand input').onchange = (e) => this.expand(e.target.checked);
      }
      this.drawRoster();
    });

    const rowAt = (e) => e.target.closest('.row');
    const look = (e) => {
      const { i, foe } = rowAt(e)?.dataset ?? {};
      if (i) this.inspect(this.mons[+i]); else if (foe) this.inspect(foes[+foe], +foe);
    };
    screen.querySelectorAll('.rows').forEach((el) => el.addEventListener('focusin', look));
    screen.querySelector('.mine .rows').onclick = (e) => { const b = rowAt(e); if (b) this.toggle(this.mons[+b.dataset.i]); };
    screen.querySelector('.theirs .rows').onclick = (e) => { if (rowAt(e)) { play.select(); look(e); } };
    screen.querySelector('.levels').onchange = (e) => { this.level = e.target.value; save('fight-level', this.level); play.select(); };
    screen.querySelector('h1').focus({ preventScroll: true });
    await this.next();
  }

  drawRoster() {
    this.screen.querySelector('.mine .rows').innerHTML = this.mons.map((m, i) => `
      <button type="button" class="row" data-i="${i}" aria-pressed="false" ${m.problems.length ? 'aria-disabled="true"' : ''}>
        <img src="${m.src ?? icon(m.sprite)}" alt=""><b>${m.name}</b>
        <span class="types">${m.problems.length ? 'Not allowed' : m.types.map(chip).join('')}</span><span class="pick"></span>
      </button>`).join('');
    this.showPicks();
  }

  // Only when asked for: other Pokémon that are legal in this format
  async expand(on) {
    const own = this.mons.filter((m) => !m.extra);
    this.mons = on ? [...own, ...(await ask('alternatives', { names: own.map((m) => m.name) })).map((m) => ({ ...m, extra: true }))] : own;
    this.picked = this.picked.filter((n) => this.mons.some((m) => m.name === n));
    this.drawRoster();
  }

  toggle(m) {
    const at = this.picked.indexOf(m.name);
    const full = this.picked.length === this.ruleset.bring;
    if (m.problems.length || (at < 0 && full)) {
      play.back();
      this.showPicks(m.problems[0] ?? `You already have ${this.ruleset.bring}. Take one out first.`);
      return;
    }
    if (at >= 0) { this.picked.splice(at, 1); play.back(); } else { this.picked.push(m.name); play.select(); roar(0.25); }
    this.showPicks();
  }

  showPicks(problem = '') {
    const { screen, picked, mons, ruleset } = this;
    screen.querySelectorAll('.mine .row').forEach((el, i) => {
      const at = picked.indexOf(mons[i].name);
      el.setAttribute('aria-pressed', at >= 0);
      el.querySelector('.pick').innerHTML = at < 0 ? '' : at + 1;
    });
    const left = ruleset.bring - picked.length;
    screen.querySelector('.ready p').textContent = problem || (left ? `${picked.length} of ${ruleset.bring} picked` : 'Your team is ready.');
    const go = screen.querySelector('.start');
    go.disabled = left > 0;
    go.textContent = left ? `Pick ${left}${picked.length ? ' more' : ''}` : 'Battle!';
    this.stage.chosen?.(picked.map((n) => mons.findIndex((m) => m.name === n)));
  }

  // The text box describes whoever the cursor is on: everything about yours,
  // and only what a trainer could know about theirs. foe: their place in the six.
  inspect(m, foe = -1) {
    if (this.seen === m) return;
    this.seen = m;
    this.stage.feature?.(foe < 0 ? this.mons.indexOf(m) : GUEST + foe, { id: m.sprite, name: m.name });
    const box = this.screen.querySelector('.facts');
    if (m.unknown) { box.innerHTML = `<div class="who"><h3>${m.name}</h3><p>${m.problems[0]}</p></div>`; return; }
    const stats = (label) => `<dl class="stats" aria-label="${label}" title="${label}">${STATS.map(([k, name]) => `<div><dt>${name}</dt><dd>${m.stats[k]}</dd></div>`).join('')}</dl>`;
    if (foe >= 0) {
      const chart = (label, list) => (list.length ? `<div><dt>${label}</dt><dd>${list.map(([t, x]) => `<span>${chip(t)}${x === 4 || x === 0.25 ? `×${x}` : ''}</span>`).join('')}</dd></div>` : '');
      box.innerHTML = `
        <div class="who"><h3>${m.name}</h3><p>${m.abilities.join(', ').replace(/, ([^,]*)$/, ' or $1')}</p><p>Item and moves unknown</p></div>
        ${stats('Base stats')}
        <dl class="chart">${chart('Weak to', m.weak)}${chart('Resists', m.resists)}${chart('Immune', m.immune)}</dl>`;
      return;
    }
    box.innerHTML = `
      <div class="who"><h3 ${m.note ? `title="${m.note}"` : ''}>${m.name}</h3>
        ${m.problems.length ? `<p class="problem">${m.problems.join(' ')}</p>` : `<p><b>${m.ability.name}</b> ${m.ability.text}</p><p title="${m.item.text}"><b>${m.item.name}</b> ${m.mega ? `Starts as ${m.species} and Mega Evolves when you say so.` : m.item.text}</p>`}</div>
      ${stats(`Stats at level ${m.level}, ${m.nature} nature`)}
      <ul class="kit">${m.moves.map((v) => `<li title="${v.text}"><b>${v.name}</b>${chip(v.type)}</li>`).join('')}</ul>`;
  }

  /* ---------- The challenge ---------- */

  async challenge() {
    const { stage, screen, trainer } = this;
    await this.shut(() => {
      this.arena?.destroy();
      stage.sweep();
      stage.scene('battle');
      stage.settle(calm() ? 0 : 4.2);
      screen.className = 'screen challenge';
      screen.innerHTML = `
        <figure>${portrait(trainer)}<figcaption class="tray" role="img" aria-label="Four Pokémon, not shown yet">${pixel.ball.repeat(4)}</figcaption></figure>
        <footer class="textbox"><p class="say"></p></footer>`;
    });
    this.reveal();
    await pause(calm() ? 200 : 700);
    roar(0.8);
    screen.querySelector('.say').innerHTML = typed(`${trainer.title}: ${trainer.line}`);
    await pause(calm() ? 1400 : 2300);
  }

  /* ---------- Battle ---------- */

  async fight() {
    const { stage, screen, trainer } = this;
    const mine = this.picked.map((n) => this.mons.find((m) => m.name === n));
    const starting = ask('start', { names: this.picked, difficulty: this.level, opponent: trainer.title, party: this.mons.filter((m) => !m.extra).map((m) => m.name) });
    starting.catch(() => {}); // reported below, once awaited
    music(true);
    const [first] = await Promise.all([starting, this.challenge()]);
    await preload([...first.sprites.map((id) => [id, false]), ...mine.map((m) => [m.sprite, true])]);

    let arena;
    await this.swap(() => {
      screen.className = 'screen battle';
      screen.innerHTML = `<div class="room"></div>
        ${strip(`
          <button type="button" data-log aria-pressed="false">${pixel.log}<span>Log</span></button>
          <button type="button" data-fast aria-pressed="false">${pixel.fast}<span>Fast</span></button>`, `
          <button type="button" data-forfeit>${pixel.flag}<span>Forfeit</span></button>`)}`;
      arena = this.arena = new Arena(screen.querySelector('.room'), stage, { trainer, calm: calm() });
      arena.setTeam(first.request.team);
    });

    let stop;
    const ended = new Promise((resolve, reject) => { stop = resolve; this.abort = reject; });
    screen.querySelector('.strip').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if ('log' in d) b.setAttribute('aria-pressed', screen.querySelector('.room').classList.toggle('log-open'));
      if ('fast' in d) { arena.fast = !arena.fast; b.setAttribute('aria-pressed', arena.fast); }
      if ('forfeit' in d) {
        if (b.classList.contains('sure')) return stop({ forfeit: true });
        const label = b.querySelector('span');
        b.classList.add('sure');
        label.textContent = 'Really forfeit?';
        setTimeout(() => { b.classList.remove('sure'); label.textContent = 'Forfeit'; }, 3000);
      }
      return null;
    };

    const battle = async () => {
      let state = first;
      for (;;) {
        await arena.play(state.events);
        if (arena.gone) return new Promise(() => {}); // the screen has moved on
        if (state.request.ended) return state.request;
        if (state.error) { arena.hud.say(state.error); await pause(1100); }
        const choice = await arena.choose(state.request);
        // A beat for the opponent to be seen thinking
        [state] = await Promise.all([ask('choose', { choice }), pause(state.request.force ? 150 : calm() ? 300 : 750)]);
      }
    };
    const result = await Promise.race([battle(), ended]);
    return this.finish(arena, mine, first.foes, result);
  }

  async finish(arena, mine, foes, result) {
    const { stage, screen, trainer } = this;
    const { forfeit = false, tie = false } = result;
    const won = !!result.won;
    music(false);
    arena.destroy();
    // After a forfeit, whoever hadn't appeared stays a secret
    const { foes: met, team } = arena.hud;
    const shown = foes.filter((f) => !forfeit || met.some((s) => s.name === f.nick));
    remember({
      result: won ? 'won' : tie ? 'tie' : 'lost', forfeit, turns: result.turn ?? 0, level: this.level, trainer: trainer.title,
      mine: mine.map((m) => ({ id: m.sprite, name: m.name })), foes: shown.map(({ id, name }) => ({ id, name })),
    });
    screen.querySelector('.strip').remove();
    screen.classList.add('over');
    if (won) { play.win(); stage.victory(['p1a', 'p1b']); roar(1); } else { play.lose(); if (!tie) stage.defeat(); }
    await pause(calm() ? 300 : won ? 1900 : 1400);

    const { wins, losses, streak } = summary();
    const turns = `${result.turn} ${result.turn === 1 ? 'turn' : 'turns'}`;
    const side = (name, mons) => `<tr><th scope="row">${name}</th>${mons.map((m) => `<td class="${m.fainted ? 'fainted' : ''}"><img src="${icon(m.id)}" alt="${m.name}${m.fainted ? ', fainted' : ''}" title="${m.name}"></td>`).join('')}${`<td title="Not seen">${pixel.ball}</td>`.repeat(4 - mons.length)}</tr>`;
    const end = document.createElement('div');
    end.className = `result ${won ? 'won' : ''}`;
    end.innerHTML = `
      <h1>${tie ? 'It’s a draw' : won ? 'You win!' : 'You lose'}</h1>
      <table>
        <caption>${wins} won, ${losses} lost${streak > 1 ? `, ${streak} in a row` : ''}</caption>
        ${side('You', mine.map((m) => ({ id: m.sprite, name: m.name, fainted: team.find((p) => p.name === (m.mega ? m.species : m.name) || p.sprite === m.sprite)?.fainted })))}
        ${side(trainer.name, shown.map((f) => ({ ...f, fainted: met.find((s) => s.name === f.nick)?.fainted })))}
      </table>
      ${band(tie ? `You and ${trainer.title} went down together.` : won ? `You beat ${trainer.title} in ${turns}!` : forfeit ? `You forfeited to ${trainer.title}.` : `${trainer.title} beat you in ${turns}.`, `
        <button type="button" data-next="new">New opponent</button>
        <button type="button" data-next="rematch">Rematch ${trainer.name}</button>
        <button type="button" data-next="lobby">Back to lobby</button>
        <button type="button" data-quit>Leave</button>`)}`;
    screen.append(end);
    end.querySelector('.menu button').focus({ preventScroll: true });
    return this.next();
  }
}

/* ---------- Pieces every screen shares ---------- */

const SOUND = () => `<button type="button" data-mute aria-pressed="${!isMuted()}">${isMuted() ? pixel.muted : pixel.sound}<span>Sound ${isMuted() ? 'off' : 'on'}</span></button>`;
const strip = (before = '', after = `<button type="button" data-quit>${pixel.out}<span>Leave</span></button>`) => `<nav class="strip" aria-label="Options">${before}${SOUND()}${after}</nav>`;
const band = (words, menu = '') => `<footer class="textbox"><p class="say" role="status">${typed(words)}</p>${menu && `<div class="menu">${menu}</div>`}</footer>`;
const portrait = ({ sprite }) => `<img class="trainer" src="https://play.pokemonshowdown.com/sprites/trainers/${sprite}.png" alt="" onerror="this.remove()">`;

const CURSOR = '.menu button, .row, .move:enabled, .aim:enabled, .swap:enabled, .key, .start:enabled';

// Arrow keys go to the nearest thing in that direction
function steer(e, root) {
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!way || e.target.matches('input') || root.querySelector('dialog[open]')) return;
  const all = [...root.querySelectorAll(CURSOR)].filter((b) => b.checkVisibility({ visibilityProperty: true }));
  if (!all.length) return;
  e.preventDefault();
  const at = document.activeElement;
  if (!all.includes(at)) { all[0].focus({ preventScroll: true }); return; }
  const from = at.getBoundingClientRect();
  const middle = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const [x, y] = middle(from);
  let best = null;
  for (const b of all) {
    const r = b.getBoundingClientRect();
    const [bx, by] = middle(r);
    const ahead = (bx - x) * way[0] + (by - y) * way[1];
    const aside = way[0] ? Math.max(0, r.top - from.bottom, from.top - r.bottom) : Math.max(0, r.left - from.right, from.left - r.right);
    if (b === at || ahead < 8) continue;
    const far = ahead + aside * 3 + Math.abs((bx - x) * way[1] + (by - y) * way[0]) * 0.3;
    if (!best || far < best.far) best = { b, far };
  }
  best?.b.focus({ preventScroll: true });
}

// The lobby opens before the engine has described the roster
const spriteOf = (name) => { const m = /^Mega (.+)$/.exec(name); return (m ? `${m[1]}mega` : name).toLowerCase().replace(/[^a-z0-9]/g, ''); };
