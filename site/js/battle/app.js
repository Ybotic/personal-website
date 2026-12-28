// The game around the battle: lobby, team selection, the challenger's
// entrance, the battle loop, results and history. One arena runs behind every
// screen, so moving between them is a camera move, not a new page.

import { Arena } from './arena.js';
import { chip } from './types.js';
import { play, wake, isMuted, setMuted, ambience, music, roar } from './sound.js';
import { preload, icon } from './sprites.js';
import { read, save, results, remember, summary } from './progress.js';

const STATS = [['hp', 'HP'], ['atk', 'Attack'], ['def', 'Defense'], ['spa', 'Sp. Atk'], ['spd', 'Sp. Def'], ['spe', 'Speed']];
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
    this.picked = read('fight-team', []);
    this.level = read('fight-level', 'normal');
    this.avoid = [];
    const root = this.root = document.createElement('div');
    root.className = 'game';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Try out my team');
    root.innerHTML = '<div class="world-host"></div><div class="screen"></div><div class="wipe" aria-hidden="true"><i></i><i></i><b></b></div>';
    this.screen = root.querySelector('.screen');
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
      this.picked = this.picked.filter((n) => mons.some((m) => m.name === n && !m.problems.length)).slice(0, ruleset.bring);
      for (let next = 'team'; ;) {
        if (next === 'team') await this.select();
        if (next === 'lobby') { await this.swap(() => this.lobby()); next = 'team'; continue; }
        next = await this.fight();
      }
    } catch (err) {
      music(false);
      if (err !== QUIT) {
        console.error(err);
        this.screen.className = 'screen';
        this.screen.innerHTML = `<div class="sheet broken"><h1>The battle stopped</h1><p>${navigator.onLine ? 'Something went wrong in the battle engine.' : 'You appear to be offline.'} Your record is safe.</p><button type="button" class="cta" data-quit>Back to portfolio</button></div>`;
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
    const { battles, wins, losses, streak } = summary();
    screen.className = 'screen lobby';
    screen.innerHTML = `
      <button type="button" class="ghost leave" data-quit>← Portfolio</button>
      <div class="pitch">
        <p class="eyebrow">Your challenge begins here</p>
        <h1>TRY OUT MY TEAM</h1>
        <p class="lead">Pick your squad. Let’s battle.</p>
      </div>
      <div class="hotspots">${sidebar().map((p, i) => `<button type="button" data-mon="${i}" tabindex="-1" aria-hidden="true"><span>${p.name}</span></button>`).join('')}</div>
      <div class="launch">
        <button type="button" class="cta glow" data-next="team">START TEAM SELECTION</button>
        <dl class="scores">
          ${[['Battles', battles], ['Wins', wins], ['Losses', losses], ['Win streak', streak]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
        </dl>
        ${battles ? '<button type="button" class="link" data-history>Battle history</button>' : ''}
      </div>`;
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
    const cta = screen.querySelector('.cta');
    cta.focus({ preventScroll: true });
    return this.next().then(() => { if (!this.mons) { cta.disabled = true; cta.textContent = 'LOADING'; } });
  }

  history() {
    const list = results();
    const box = document.createElement('dialog');
    box.className = 'sheet history';
    box.setAttribute('aria-label', 'Battle history');
    const { wins, losses, best } = summary();
    box.innerHTML = `
      <header><h2>Battle history</h2><button type="button" class="ghost" data-close>Close</button></header>
      <p>${wins} ${wins === 1 ? 'win' : 'wins'}, ${losses} ${losses === 1 ? 'loss' : 'losses'}. Best streak: ${best}.</p>
      ${list.length ? `<ol>${list.map((r) => `
        <li class="${r.result}">
          <b class="outcome">${{ won: 'Win', lost: 'Loss', tie: 'Draw' }[r.result]}</b>
          <div><strong>${r.trainer}</strong><small>${r.level[0].toUpperCase()}${r.level.slice(1)} · ${r.forfeit ? 'Forfeited' : `${r.turns} ${r.turns === 1 ? 'turn' : 'turns'}`} · ${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</small></div>
          <span class="faces" aria-label="You used ${r.mine.map((m) => m.name).join(', ')}">${r.mine.map((m) => `<img src="${icon(m.id)}" alt="" title="${m.name}" loading="lazy">`).join('')}</span>
          <i>vs</i>
          <span class="faces" aria-label="Against ${r.foes.map((m) => m.name).join(', ')}">${r.foes.map((m) => `<img src="${icon(m.id)}" alt="" title="${m.name}" loading="lazy">`).join('')}</span>
        </li>`).join('')}</ol>` : '<p>No battles recorded yet.</p>'}`;
    box.onclick = (e) => { if (e.target === box || e.target.closest('[data-close]')) box.close(); };
    box.onclose = () => box.remove();
    this.root.append(box);
    box.showModal();
  }

  /* ---------- Team selection ---------- */

  async select() {
    const { stage, screen, ruleset } = this;
    await this.swap(() => {
      this.arena?.destroy();
      this.arena = null;
      const fresh = stage.name === 'battle';
      if (fresh) { stage.sweep(); stage.team(this.mons.slice(0, 6).map((m) => ({ id: m.sprite, name: m.name }))); }
      stage.hover(-1);
      stage.scene('roster');
      stage.onFrame = null;
      if (fresh) stage.settle(); else stage.wide(0.9);
      const illegal = this.mons.filter((m) => m.problems.length);
      screen.className = 'screen select';
      screen.onclick = null;
      screen.innerHTML = `
        <header class="top">
          <button type="button" class="ghost" data-quit>← Portfolio</button>
          <div><h1>Choose ${ruleset.bring}</h1><p>Your first two picks lead. The others wait in reserve.</p></div>
          <a class="badge" href="${ruleset.source}" target="_blank" rel="noopener" title="Official rules">${ruleset.name}</a>
        </header>
        <div class="roster" role="group" aria-label="Pokémon"></div>
        <section class="profile" aria-live="polite"></section>
        <footer class="dockbar">
          <div class="slots" aria-hidden="true"></div>
          <p class="count" aria-live="polite"></p>
          <fieldset class="levels"><legend>Opponent</legend>${LEVELS.map(([id, name, text]) => `
            <label title="${text}"><input type="radio" name="level" value="${id}" ${id === this.level ? 'checked' : ''}><span>${name}</span></label>`).join('')}</fieldset>
          <button type="button" class="cta" data-next="fight">CONFIRM TEAM</button>
        </footer>`;
      if (illegal.length) {
        screen.querySelector('.roster').insertAdjacentHTML('afterend', `<label class="expand"><input type="checkbox"> Expanded roster: also show legal alternatives</label>`);
        screen.querySelector('.expand input').onchange = (e) => this.expand(e.target.checked);
      }
      this.drawRoster();
      this.inspect(this.mons.find((m) => m.name === this.picked[0]) ?? this.mons.find((m) => !m.problems.length) ?? this.mons[0]);
    });

    const grid = screen.querySelector('.roster');
    const monAt = (e) => { const c = e.target.closest('.entry'); return c && this.mons[+c.dataset.i]; };
    grid.onclick = (e) => { const m = monAt(e); if (m) this.toggle(m); };
    grid.onpointerover = (e) => { if (e.pointerType === 'mouse') { const m = monAt(e); if (m) this.inspect(m); } };
    grid.onfocusin = (e) => { const m = monAt(e); if (m) this.inspect(m); };
    screen.querySelector('.levels').onchange = (e) => { this.level = e.target.value; save('fight-level', this.level); play.select(); };
    grid.querySelector('.entry')?.focus({ preventScroll: true });
    await this.next();
    save('fight-team', this.picked);
  }

  drawRoster() {
    this.screen.querySelector('.roster').innerHTML = this.mons.map((m, i) => `
      <button type="button" class="entry ${m.problems.length ? 'illegal' : ''}" data-i="${i}" aria-pressed="false" ${m.problems.length ? 'aria-disabled="true"' : ''}>
        <span class="face"><img src="${m.src ?? icon(m.sprite)}" alt=""></span>
        <span class="who"><b>${m.name}</b><span class="types">${(m.types ?? []).map(chip).join('')}</span></span>
        <span class="legal">${m.problems.length ? 'Not eligible' : `Legal in ${this.ruleset.id}`}</span>
        <span class="order"></span>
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
    this.inspect(m);
    if (m.problems.length || (at < 0 && full)) {
      play.back();
      const note = this.screen.querySelector('.count');
      note.innerHTML = m.problems.length ? `<b>${m.name} can’t be picked</b><small>${m.problems[0]}</small>` : `<b>${this.picked.length}/${this.ruleset.bring} selected</b><small>Team full. Deselect one first.</small>`;
      if (!calm()) note.animate([{ transform: 'none' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 220 });
      return;
    }
    if (at >= 0) { this.picked.splice(at, 1); play.back(); } else { this.picked.push(m.name); play.select(); roar(0.25); }
    this.showPicks();
  }

  showPicks() {
    const { screen, picked, mons, ruleset } = this;
    screen.querySelectorAll('.entry').forEach((el, i) => {
      const at = picked.indexOf(mons[i].name);
      el.setAttribute('aria-pressed', at >= 0);
      el.classList.toggle('full', at < 0 && picked.length === ruleset.bring);
      el.querySelector('.order').textContent = at < 0 ? '' : at + 1;
    });
    const left = ruleset.bring - picked.length;
    screen.querySelector('.count').innerHTML = `<b>${picked.length}/${ruleset.bring} selected</b><small>${left ? `Pick ${left} more` : 'Ready to battle'}</small>`;
    screen.querySelector('.slots').innerHTML = Array.from({ length: ruleset.bring }, (_, i) => {
      const m = mons.find((x) => x.name === picked[i]);
      return `<span class="${m ? 'full' : ''}"><i>${i < 2 ? 'Lead' : 'Reserve'}</i>${m ? `<img src="${m.src ?? icon(m.sprite)}" alt="">` : ''}</span>`;
    }).join('');
    screen.querySelector('[data-next]').disabled = left > 0;
    this.stage.chosen?.(picked.map((n) => mons.findIndex((m) => m.name === n)));
  }

  inspect(m) {
    if (this.seen === m && this.screen.querySelector('.profile').childElementCount) return;
    this.seen = m;
    const i = this.mons.indexOf(m);
    this.stage.feature?.(i, { id: m.sprite, name: m.name });
    const box = this.screen.querySelector('.profile');
    if (m.unknown) { box.innerHTML = `<h2>${m.name}</h2><p class="problem">${m.problems[0]}</p>`; return; }
    box.innerHTML = `
      <header><h2>${m.name}</h2>${m.types.map(chip).join('')}<span class="lv">Lv ${m.level}</span></header>
      ${m.problems.length ? `<p class="problem"><b>Not eligible.</b> ${m.problems.join(' ')}</p>` : `<p class="ok">Legal in ${this.ruleset.name}</p>`}
      <dl class="stats">${STATS.map(([k, label]) => `<div title="${m.points[k]} Stat Points"><dt>${label}</dt><dd>${m.stats[k]}</dd><i style="--v:${Math.min(1, m.stats[k] / 230)}"></i><small>${m.points[k] ? `+${m.points[k]}` : ''}</small></div>`).join('')}</dl>
      <dl class="traits">
        <div><dt>Ability</dt><dd><b>${m.ability.name}</b> ${m.ability.text}</dd></div>
        <div><dt>Item</dt><dd><b>${m.item.name}</b> ${m.item.text}</dd></div>
        <div><dt>Nature</dt><dd><b>${m.nature}</b></dd></div>
      </dl>
      <ul class="kit">${m.moves.map((v) => `<li title="${v.text}">${chip(v.type)}<b>${v.name}</b><span>${v.category}</span><span>${v.power || '–'}</span></li>`).join('')}</ul>
      ${m.mega ? `<p class="aside">Enters as ${m.species} and Mega Evolves when you choose. Stats shown are ${m.name}’s.</p>` : ''}
      ${m.note ? `<p class="aside">${m.note}</p>` : ''}`;
    if (!calm()) box.animate([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' });
  }

  /* ---------- The challenger ---------- */

  async challenger(trainer, mine) {
    const { stage, screen } = this;
    await this.shut(() => {
      this.arena?.destroy();
      stage.sweep();
      stage.scene('battle');
      stage.settle(calm() ? 0 : 4.2);
      screen.className = 'screen challenger';
      screen.innerHTML = `
        <div class="corner you"><div class="squad">${mine.map((m) => `<img src="${m.src ?? icon(m.sprite)}" alt="${m.name}">`).join('')}</div><h2>You</h2><p>Four picks, two at a time</p></div>
        <strong class="vs" aria-hidden="true">VS</strong>
        <div class="corner foe"><img class="trainer" src="https://play.pokemonshowdown.com/sprites/trainers/${trainer.sprite}.png" alt="" onerror="this.remove()"><h2>${trainer.title}</h2><p>“${trainer.line}”</p>
          <div class="balls" role="img" aria-label="Four unknown Pokémon">${'<i class="pokeball"></i>'.repeat(4)}</div></div>`;
    });
    this.reveal();
    await pause(calm() ? 600 : 800);
    play.slam();
    roar(0.8);
    await pause(calm() ? 1200 : 2100);
  }

  /* ---------- Battle ---------- */

  async fight() {
    const { stage, screen } = this;
    const [sprite, kind, names] = pick(TRAINERS);
    const trainer = { sprite, title: `${kind} ${pick(names)}`, line: pick(LINES) };
    const mine = this.picked.map((n) => this.mons.find((m) => m.name === n));
    const starting = ask('start', { names: this.picked, difficulty: this.level, opponent: trainer.title, avoid: this.avoid });
    starting.catch(() => {}); // reported below, once awaited
    music(true);
    const [first] = await Promise.all([starting, this.challenger(trainer, mine)]);
    this.avoid = first.foes.map((f) => f.id);
    await preload([...first.sprites.map((id) => [id, false]), ...mine.map((m) => [m.sprite, true])]);

    let arena;
    await this.swap(() => {
      screen.className = 'screen battle';
      screen.innerHTML = `<div class="room"></div>
        <div class="tools">
          <button type="button" class="ghost" data-log aria-pressed="false">Log</button>
          <button type="button" class="ghost" data-fast aria-pressed="false">Fast</button>
          <button type="button" class="ghost" data-mute aria-pressed="${isMuted()}">${isMuted() ? 'Unmute' : 'Mute'}</button>
          <button type="button" class="ghost" data-forfeit>Forfeit</button>
        </div>`;
      arena = this.arena = new Arena(screen.querySelector('.room'), stage, { trainer, calm: calm() });
      arena.setTeam(first.request.team);
    });

    let stop;
    const ended = new Promise((resolve, reject) => { stop = resolve; this.abort = reject; });
    screen.querySelector('.tools').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if ('log' in d) b.setAttribute('aria-pressed', screen.querySelector('.room').classList.toggle('log-open'));
      if ('fast' in d) { arena.fast = !arena.fast; b.setAttribute('aria-pressed', arena.fast); }
      if ('mute' in d) { setMuted(!isMuted()); b.setAttribute('aria-pressed', isMuted()); b.textContent = isMuted() ? 'Unmute' : 'Mute'; }
      if ('forfeit' in d) {
        if (b.classList.contains('sure')) return stop({ forfeit: true });
        b.classList.add('sure');
        b.textContent = 'Click again to forfeit';
        setTimeout(() => { b.classList.remove('sure'); b.textContent = 'Forfeit'; }, 3000);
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
    return this.finish(arena, trainer, mine, first.foes, result);
  }

  async finish(arena, trainer, mine, foes, result) {
    const { stage, screen } = this;
    const { forfeit = false, tie = false } = result;
    const won = !!result.won;
    music(false);
    arena.destroy();
    remember({
      result: won ? 'won' : tie ? 'tie' : 'lost', forfeit, turns: result.turn ?? 0, level: this.level, trainer: trainer.title,
      mine: mine.map((m) => ({ id: m.sprite, name: m.name })), foes: forfeit ? foes.filter((f) => arena.hud.foes.some((s) => f.name.startsWith(s.name))) : foes,
    });
    screen.querySelector('.tools').remove();
    screen.classList.add('over');
    if (won) { play.win(); stage.victory(['p1a', 'p1b']); roar(1); } else { play.lose(); if (!tie) stage.defeat(); }
    await pause(calm() ? 300 : won ? 1900 : 1400);

    const { wins, losses, streak } = summary();
    const turns = `${result.turn} ${result.turn === 1 ? 'turn' : 'turns'}`;
    const end = document.createElement('div');
    end.className = `sheet result ${won ? 'won' : tie ? 'tie' : 'lost'}`;
    end.innerHTML = `
      <h1>${tie ? 'Draw' : won ? 'Victory' : 'Defeat'}</h1>
      <p>${tie ? 'Both teams went down together.' : won ? `You beat ${trainer.title} in ${turns}.` : forfeit ? `You forfeited to ${trainer.title}.` : `${trainer.title} won in ${turns}.`}</p>
      ${forfeit ? '' : `<div class="faced" aria-label="Their team">${foes.map((f) => `<span><img src="${icon(f.id)}" alt="">${f.name}</span>`).join('')}</div>`}
      <dl class="scores">${[['Wins', wins], ['Losses', losses], ['Win streak', streak]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <div class="actions">
        <button type="button" class="cta glow" data-next="again">Rematch</button>
        <button type="button" class="ghost" data-next="team">Change team</button>
        <button type="button" class="ghost" data-next="lobby">Lobby</button>
        <button type="button" class="ghost" data-quit>Portfolio</button>
      </div>
      <small>Every rematch brings a new opponent and a new team.</small>`;
    screen.append(end);
    end.querySelector('.cta').focus({ preventScroll: true });
    return this.next();
  }
}

// The lobby opens before the engine has described the roster
const spriteOf = (name) => { const m = /^Mega (.+)$/.exec(name); return (m ? `${m[1]}mega` : name).toLowerCase().replace(/[^a-z0-9]/g, ''); };
