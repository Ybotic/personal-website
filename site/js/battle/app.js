// The game around the battle: intro, team selection, the challenger's
// entrance, the battle loop and the result.

import { Arena } from './arena.js';
import { pickLook, paintScene } from './scene.js';
import { chip } from './types.js';
import { play, wake, isMuted, setMuted, cry } from './sound.js';
import { preload, spriteFor, still } from './sprites.js';

const TEAM_SIZE = 4;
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
const TAUNTS = ['Four of yours against four of mine. Let’s go!', 'I’ve been waiting for a real doubles battle.', 'Hope your partners get along. Mine do.', 'Don’t blink. Turn one matters.'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  roster ??= ask('describe', { names: sidebar().map((p) => p.name) })
    .then((list) => list.map((p, i) => ({ ...p, src: sidebar()[i].src })))
    .catch((err) => { roster = null; throw err; });
  return roster;
}

/* ---------- Saved between visits ---------- */

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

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
    this.look = pickLook();
    this.picked = read('fight-team', []);
    this.level = read('fight-level', 'normal');
    this.record = read('fight-record', { wins: 0, losses: 0 });
    this.avoid = [];
    const root = this.root = document.createElement('div');
    root.className = 'game';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Fight my team');
    root.innerHTML = '<div class="screen"></div><div class="wipe" aria-hidden="true"><i></i><i></i><b></b></div>';
    this.screen = root.querySelector('.screen');
    this.keys = new AbortController();
    addEventListener('keydown', (e) => { if (e.key === 'Escape') this.escape?.(); }, { signal: this.keys.signal });
  }

  async run() {
    document.body.append(this.root);
    document.documentElement.classList.add('in-game');
    await this.wipe(() => {
      document.querySelectorAll('.grid, .widgets').forEach((el) => { el.inert = true; });
      this.root.classList.add('open');
      this.intro();
    });
    try {
      // The engine may still be loading when they press start (or leave)
      const started = this.next().then(() => {
        const b = this.screen.querySelector('.big');
        if (!this.mons) { b.disabled = true; b.textContent = 'LOADING'; }
      });
      [this.mons] = await Promise.all([prepare().then((mons) => (this.mons = mons)), started]);
      this.names = new Set(this.mons.map((m) => m.name));
      this.picked = this.picked.filter((n) => this.names.has(n)).slice(0, TEAM_SIZE);
      for (let again = false; ;) {
        if (!again) await this.select();
        again = await this.fight();
      }
    } catch (err) {
      if (err !== QUIT) {
        console.error(err);
        this.screen.innerHTML = `<div class="broken tile"><h1>The battle stopped</h1><p>${navigator.onLine ? 'The battle engine ran into a problem.' : 'You appear to be offline.'} Your record is safe.</p><button type="button" class="big" data-quit>Back to the portfolio</button></div>`;
        await this.next().catch(() => {});
      }
    }
    this.arena?.destroy();
    await this.wipe(() => { this.root.classList.remove('open'); this.screen.innerHTML = ''; });
    await this.opened;
  }

  close() {
    this.arena?.destroy();
    this.keys.abort();
    this.root.remove();
    document.documentElement.classList.remove('in-game');
    document.querySelectorAll('.grid, .widgets').forEach((el) => { el.inert = false; });
    this.button.focus({ preventScroll: true });
  }

  // Resolves when a [data-next] button is pressed; a [data-quit] one ends the game
  next() {
    return new Promise((resolve, reject) => {
      this.screen.addEventListener('click', this.onClick = (e) => {
        const b = e.target.closest('[data-next], [data-quit]');
        if (!b) return;
        this.screen.removeEventListener('click', this.onClick);
        if ('quit' in b.dataset) { play.back(); reject(QUIT); } else { play.confirm(); resolve(b.dataset.next); }
      });
    });
  }

  // A Poké Ball snaps shut over the screen, `change` happens, and it opens again
  async wipe(change) {
    const el = this.root.querySelector('.wipe');
    if (calm()) { change(); return; }
    const [top, bottom] = el.querySelectorAll('i');
    const knob = el.querySelector('b');
    const shut = { duration: 420, easing: 'cubic-bezier(.7, 0, .3, 1)', fill: 'forwards' };
    el.classList.add('on');
    play.whoosh();
    top.animate([{ transform: 'translateY(-101%)' }, { transform: 'none' }], shut);
    bottom.animate([{ transform: 'translateY(101%)' }, { transform: 'none' }], shut);
    await knob.animate([{ transform: 'scale(0) rotate(-180deg)' }, { transform: 'scale(0) rotate(-180deg)', offset: 0.55 }, { transform: 'none' }], { ...shut, duration: 520 }).finished;
    play.slam();
    change();
    await pause(170);
    const open = { duration: 520, easing: 'cubic-bezier(.6, 0, .2, 1)', fill: 'forwards' };
    knob.animate([{ transform: 'none' }, { transform: 'scale(1.3)', offset: 0.3 }, { transform: 'scale(0)' }], open);
    top.animate([{ transform: 'none' }, { transform: 'translateY(-101%)' }], open);
    // The new screen is usable while the ball opens; leaving the game waits for this
    this.opened = bottom.animate([{ transform: 'none' }, { transform: 'translateY(101%)' }], open).finished.then(() => el.classList.remove('on'));
  }

  recordLine() {
    const { wins, losses } = this.record;
    return wins + losses ? `Your record: ${wins} ${wins === 1 ? 'win' : 'wins'}, ${losses} ${losses === 1 ? 'loss' : 'losses'}` : '';
  }

  /* ---------- Intro ---------- */

  intro() {
    this.screen.className = 'screen intro';
    this.screen.innerHTML = `
      <canvas class="scene"></canvas>
      <button type="button" class="back" data-quit>← Back to portfolio</button>
      <div class="pitch">
        <p class="who">Trainer Yuvraj hands you his team</p>
        <h1>CHALLENGE MY TEAM</h1>
        <p class="sub">Pick your squad. Let’s battle.</p>
        <button type="button" class="big" data-next>START TEAM SELECTION</button>
        <p class="record">${this.recordLine()}</p>
      </div>
      <div class="lineup" aria-hidden="true">${sidebar().map((p, i) => `<img src="${p.src}" alt="" style="--i:${i}">`).join('')}</div>`;
    this.paint(0.5);
    this.screen.querySelector('.big').focus({ preventScroll: true });
    prepare().catch(() => {});
  }

  paint(horizon) {
    const canvas = this.screen.querySelector('.scene');
    this.painter?.disconnect();
    this.painter = new ResizeObserver(() => paintScene(canvas, this.look, horizon));
    this.painter.observe(canvas);
  }

  /* ---------- Team selection ---------- */

  async select() {
    const { screen } = this;
    await this.wipe(() => {
      this.arena?.destroy();
      this.arena = null;
      screen.className = 'screen select';
      screen.innerHTML = `
        <header class="top">
          <button type="button" class="back" data-quit>← Back to portfolio</button>
          <div><h1>Choose four</h1><p>The first two you pick start the battle. The other two wait in reserve.</p></div>
        </header>
        <div class="cards">${this.mons.map((m, i) => this.card(m, i)).join('')}</div>
        <footer class="bar">
          <p class="count" aria-live="polite"></p>
          <div class="order" aria-hidden="true"></div>
          <fieldset class="levels"><legend>Opponent</legend>${LEVELS.map(([id, name, text]) => `
            <label title="${text}"><input type="radio" name="level" value="${id}" ${id === this.level ? 'checked' : ''}><span>${name}</span></label>`).join('')}</fieldset>
          <button type="button" class="big" data-next>CONFIRM TEAM</button>
        </footer>
        <dialog class="info"></dialog>`;
      screen.scrollTop = 0;
      this.showPicks();
    });

    const cards = screen.querySelector('.cards');
    cards.onclick = (e) => {
      const card = e.target.closest('.card-mon');
      if (!card) return;
      const mon = this.mons[+card.dataset.i];
      if (e.target.closest('.more')) return this.inspect(mon);
      this.toggle(mon.name, card);
    };
    screen.querySelector('.levels').onchange = (e) => { this.level = e.target.value; save('fight-level', this.level); play.select(); };
    cards.querySelector('.choose').focus({ preventScroll: true });
    await this.next();
    save('fight-team', this.picked);
  }

  card(m, i) {
    return `<article class="card-mon" data-i="${i}">
      <button type="button" class="choose" aria-pressed="false" aria-label="${m.name}"></button>
      <span class="place"></span>
      <div class="face"><img src="${m.src}" alt="" draggable="false"></div>
      <div class="who"><h2>${m.name}</h2><div>${m.types.map(chip).join('')}<span class="lv">Lv ${m.level}</span></div></div>
      <dl class="stats">${STATS.map(([k, label]) => `<div><dt>${label}</dt><dd>${m.stats[k]}</dd><i style="--v:${Math.min(1, m.stats[k] / 330)}"></i></div>`).join('')}</dl>
      <p class="ability"><span>Ability</span> ${m.ability.name}</p>
      <ul class="kit">${m.moves.map((v) => `<li>${chip(v.type)}${v.name}</li>`).join('')}</ul>
      <button type="button" class="more" aria-label="Details for ${m.name}">Details</button>
    </article>`;
  }

  toggle(name, card) {
    const at = this.picked.indexOf(name);
    if (at >= 0) { this.picked.splice(at, 1); play.back(); }
    else if (this.picked.length < TEAM_SIZE) {
      this.picked.push(name);
      play.select();
      const mon = this.mons.find((m) => m.name === name);
      cry(mon.sprite);
    } else {
      // Full: say so instead of ignoring the click
      play.back();
      const count = this.screen.querySelector('.count');
      if (!calm()) for (const el of [card, count]) el.animate([{ transform: 'none' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(7px)' }, { transform: 'none' }], { duration: 230 });
      count.innerHTML = `${TEAM_SIZE}/${TEAM_SIZE} selected<small>Team full. Deselect one first</small>`;
      return;
    }
    this.showPicks();
  }

  showPicks() {
    const { screen, picked } = this;
    screen.querySelectorAll('.card-mon').forEach((card) => {
      const at = picked.indexOf(this.mons[+card.dataset.i].name);
      card.classList.toggle('on', at >= 0);
      card.classList.toggle('dim', at < 0 && picked.length === TEAM_SIZE);
      card.querySelector('.choose').setAttribute('aria-pressed', at >= 0);
      card.querySelector('.place').textContent = at < 0 ? '' : at < 2 ? `${at + 1} · Lead` : `${at + 1} · Reserve`;
    });
    const left = TEAM_SIZE - picked.length;
    screen.querySelector('.count').innerHTML = `${picked.length}/${TEAM_SIZE} selected<small>${left ? `Pick ${left} more` : 'Ready to battle'}</small>`;
    screen.querySelector('.order').innerHTML = Array.from({ length: TEAM_SIZE }, (_, i) => {
      const m = this.mons.find((x) => x.name === picked[i]);
      return `<span class="${m ? 'full' : ''}">${m ? `<img src="${m.src}" alt="">` : i + 1}</span>`;
    }).join('');
    screen.querySelector('[data-next]').disabled = left > 0;
  }

  inspect(m) {
    const box = this.screen.querySelector('.info');
    box.setAttribute('aria-label', m.name);
    box.innerHTML = `
      <header><img src="${m.src}" alt=""><div><h2>${m.name}</h2>${m.types.map(chip).join('')}<span class="lv">Lv ${m.level}</span></div><button type="button" class="close">Close</button></header>
      ${m.mega ? `<p>Enters as ${m.species} and Mega Evolves on the turn you choose. The stats here are for ${m.name}.</p>` : ''}
      <p><b>${m.ability.name}</b> (ability): ${m.ability.text}</p>
      <p><b>${m.item.name}</b> (held item): ${m.item.text}</p>
      <table><thead><tr><th>Move</th><th>Type</th><th>Kind</th><th>Power</th><th>Accuracy</th><th>PP</th></tr></thead>
      <tbody>${m.moves.map((v) => `<tr><td><b>${v.name}</b><small>${v.text}</small></td><td>${chip(v.type)}</td><td>${v.category}</td><td>${v.power || '–'}</td><td>${v.accuracy ? `${v.accuracy}%` : '–'}</td><td>${v.pp}</td></tr>`).join('')}</tbody></table>`;
    box.onclick = (e) => { if (e.target === box || e.target.closest('.close')) box.close(); };
    box.showModal();
    cry(m.sprite);
  }

  /* ---------- The challenger ---------- */

  async versus(trainer) {
    const mine = this.picked.map((n) => this.mons.find((m) => m.name === n));
    await this.wipe(() => {
      this.arena?.destroy();
      this.screen.className = 'screen versus';
      this.screen.innerHTML = `
        <div class="half you"><div class="squad">${mine.map((m, i) => `<img src="${m.src}" alt="${m.name}" style="--i:${i}">`).join('')}</div><h2>You</h2><p>with Yuvraj’s team</p></div>
        <div class="half foe"><img class="trainer" src="https://play.pokemonshowdown.com/sprites/trainers/${trainer.sprite}.png" alt=""><h2>${trainer.title}</h2><p>“${trainer.line}”</p>
          <div class="balls" aria-label="Four unknown Pokémon">${'<i class="pokeball"></i>'.repeat(4)}</div></div>
        <strong class="vs">VS</strong>`;
    });
    await pause(calm() ? 1600 : 700);
    play.slam();
    await pause(calm() ? 600 : 2300);
  }

  /* ---------- Battle ---------- */

  async fight() {
    const [sprite, kind, names] = pick(TRAINERS);
    const trainer = { sprite, title: `${kind} ${pick(names)}`, line: pick(TAUNTS) };
    this.look = pickLook();
    const starting = ask('start', { names: this.picked, difficulty: this.level, opponent: trainer.title, avoid: this.avoid });
    starting.catch(() => {}); // reported below, once awaited
    const [first] = await Promise.all([starting, this.versus(trainer)]);
    this.avoid = first.foes;
    const mine = this.picked.map((n) => this.mons.find((m) => m.name === n));
    await preload([
      ...first.sprites.map((id) => spriteFor({ id }, false, calm())),
      ...mine.map((m) => spriteFor({ id: m.sprite }, true, calm())), ...mine.map((m) => still({ id: m.sprite })),
    ]);

    let arena;
    await this.wipe(() => {
      this.screen.className = 'screen battle';
      this.screen.innerHTML = `<div class="room"></div>
        <div class="tools">
          <button type="button" data-fast aria-pressed="false">Fast</button>
          <button type="button" data-mute aria-pressed="${isMuted()}">${isMuted() ? 'Unmute' : 'Mute'}</button>
          <button type="button" data-forfeit>Forfeit</button>
        </div>`;
      arena = this.arena = new Arena(this.screen.querySelector('.room'), { look: this.look, calm: calm(), trainer });
      arena.setTeam(first.request.team);
    });

    let quit;
    const forfeited = new Promise((resolve) => { quit = resolve; });
    this.screen.querySelector('.tools').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if ('fast' in b.dataset) { arena.fast = !arena.fast; b.setAttribute('aria-pressed', arena.fast); }
      if ('mute' in b.dataset) { setMuted(!isMuted()); b.setAttribute('aria-pressed', isMuted()); b.textContent = isMuted() ? 'Unmute' : 'Mute'; }
      if ('forfeit' in b.dataset) {
        if (b.classList.contains('sure')) quit('forfeit');
        else { b.classList.add('sure'); b.textContent = 'Forfeit? Click again'; setTimeout(() => { b.classList.remove('sure'); b.textContent = 'Forfeit'; }, 3000); }
      }
    };

    const battle = async () => {
      let state = first;
      for (;;) {
        await arena.play(state.events);
        if (arena.gone) return null;
        if (state.request.ended) return state.request;
        if (state.error) arena.say(state.error);
        const choice = await arena.choose(state.request);
        state = await ask('choose', { choice });
      }
    };
    const result = await Promise.race([battle(), forfeited]);
    return this.finish(arena, trainer, result);
  }

  async finish(arena, trainer, result) {
    const won = result !== 'forfeit' && result.won;
    const tie = result !== 'forfeit' && result.tie;
    if (result === 'forfeit') arena.gone = true;
    if (!tie) { this.record[won ? 'wins' : 'losses']++; save('fight-record', this.record); }
    this.screen.querySelector('.tools').remove();
    this.screen.classList.add('over', won ? 'won' : 'lost');
    if (won) {
      play.win();
      arena.fx.confetti();
      if (!calm()) {
        for (const s of ['p1a', 'p1b']) {
          if (arena.mons[s] && !arena.mons[s].fainted) arena.sprite(s).animate([{ transform: 'none' }, { transform: 'translateY(-26px) scale(1.04)' }, { transform: 'none' }], { duration: 480, iterations: 6, easing: 'ease-in-out' });
        }
      }
    } else play.lose();
    await pause(calm() ? 300 : 1300);

    const turns = result === 'forfeit' ? '' : `${result.turn} ${result.turn === 1 ? 'turn' : 'turns'}`;
    const end = document.createElement('div');
    end.className = 'result';
    end.innerHTML = `<div class="tile">
      <h1>${tie ? 'It’s a draw' : won ? 'Victory' : 'Defeat'}</h1>
      <p>${tie ? 'Both teams went down together.' : won ? `You beat ${trainer.title} in ${turns}.` : result === 'forfeit' ? `You forfeited to ${trainer.title}.` : `${trainer.title} won in ${turns}.`}</p>
      ${result.foes ? `<div class="faced"><span>Their team</span>${this.avoid.map((n) => `<b>${n}</b>`).join('')}</div>` : ''}
      <p class="record">${this.recordLine()}</p>
      <div class="actions">
        <button type="button" class="big" data-next="again">Rematch</button>
        <button type="button" class="plain" data-next="team">Change team</button>
        <button type="button" class="plain" data-quit>Back to portfolio</button>
      </div>
      <small>A rematch brings a new random team.</small></div>`;
    this.screen.append(end);
    end.querySelector('.big').focus({ preventScroll: true });
    return (await this.next()) === 'again';
  }
}
