// The battle screen. It plays back what the simulator reports, one event at a
// time, and collects a choice for each of your two active Pokémon.

import { Fx } from './fx.js';
import { paintScene } from './scene.js';
import { play, cry } from './sound.js';
import { chip, solid } from './types.js';
import { spriteFor, still, onSpriteError } from './sprites.js';

const SLOTS = ['p2a', 'p2b', 'p1a', 'p1b'];
const STATUS = { par: 'PAR', brn: 'BRN', psn: 'PSN', tox: 'TOX', slp: 'SLP', frz: 'FRZ' };
const WEATHER = {
  RainDance: ['Rain', 'rain'], PrimordialSea: ['Heavy rain', 'rain'], SunnyDay: ['Sun', 'sun'], DesolateLand: ['Harsh sun', 'sun'],
  Sandstorm: ['Sandstorm', 'sand'], Snowscape: ['Snow', 'snow'], Snow: ['Snow', 'snow'], Hail: ['Hail', 'snow'],
};
const BOOSTS = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', accuracy: 'Acc', evasion: 'Eva' };
const AIMED = new Set(['normal', 'any', 'adjacentFoe']);
const HELPS_ALLY = new Set(['pollenpuff', 'healpulse', 'floralhealing']);

const slotOf = (ident) => ident.slice(0, 3);
const nameOf = (ident) => ident.replace(/^p\d[a-d]?: /, '');
const effectOf = (name = '') => name.replace(/^(move|ability|item): /, '');
const EFFECT = (x) => (x === 0 ? ['No effect', 'none'] : x > 1 ? ['Super effective', 'super'] : x < 1 ? ['Not very effective', 'weak'] : ['Effective', '']);

const TEMPLATE = `
  <div class="arena">
    <canvas class="scene"></canvas>
    <div class="stage">
      ${SLOTS.map((s) => `<div class="mon" data-slot="${s}"><i class="shadow"></i><img alt="" draggable="false"></div>`).join('')}
      <canvas class="fx"></canvas>
    </div>
    ${SLOTS.map((s) => `
      <div class="plate" data-slot="${s}" hidden>
        <div class="plate-top"><b class="plate-name"></b><span class="plate-level"></span></div>
        <div class="hp"><i class="hp-lost"></i><i class="hp-now"></i></div>
        <div class="plate-foot"><span class="plate-status"></span><span class="plate-boosts"></span><span class="plate-hp"></span></div>
      </div>`).join('')}
    <div class="bench foe" aria-label="Opponent's team"></div>
    <div class="bench you" aria-label="Your reserves"></div>
    <div class="field"></div>
    <div class="targets"></div>
    <p class="says" role="status"></p>
  </div>
  <div class="dock">
    <div class="panels"><p class="resolving">The trainers are sending out their Pokémon</p></div>
    <section class="log" aria-label="Battle log"><h2>Battle log</h2><ol></ol></section>
  </div>`;

export class Arena {
  constructor(root, { look, calm, trainer }) {
    this.root = root;
    this.look = look;
    this.calm = calm;
    this.trainer = trainer;
    this.fast = false;
    root.innerHTML = TEMPLATE;
    this.$ = (s) => root.querySelector(s);
    this.arena = this.$('.arena');
    this.fx = new Fx(this.$('.fx'), { calm, speed: () => this.rate });
    this.fx.shaker = (power, ms) => this.shake(power, ms);
    this.mons = {};
    this.foeSeen = [];
    this.fieldState = new Map();
    this.resizer = new ResizeObserver(() => this.layout());
    this.resizer.observe(this.arena);
    this.layout();
  }

  get rate() { return this.fast ? 2.2 : 1; }
  wait(ms) { return new Promise((r) => { setTimeout(r, ms / this.rate); }); }

  destroy() {
    this.gone = true;
    this.resizer.disconnect();
    this.fx.stop();
  }

  layout() {
    paintScene(this.$('.scene'), this.look);
    this.fx.resize();
    SLOTS.forEach((s) => this.scale(s));
  }

  // Keep the sprites' real relative sizes, but never let a giant fill the arena
  scale(slot) {
    const img = this.sprite(slot);
    if (!img.naturalWidth) return;
    const h = this.arena.clientHeight;
    const w = this.arena.clientWidth;
    const mine = slot[1] === '1';
    const k = Math.min((h / 430) * (mine ? 1.95 : 1.55), (h * (w < 640 ? (mine ? 0.31 : 0.24) : mine ? 0.45 : 0.36)) / img.naturalHeight, (w * 0.3) / img.naturalWidth);
    img.style.width = `${img.naturalWidth * k}px`;
  }

  mon(slot) { return this.$(`.mon[data-slot="${slot}"]`); }
  sprite(slot) { return this.mon(slot).querySelector('img'); }
  plate(slot) { return this.$(`.plate[data-slot="${slot}"]`); }

  // Centre of a sprite, in arena pixels
  where(slot) {
    const a = this.arena.getBoundingClientRect();
    const b = this.sprite(slot).getBoundingClientRect();
    if (!b.height) { const m = this.mon(slot).getBoundingClientRect(); return { x: m.left - a.left, y: m.top - a.top - 40, h: 90 }; }
    return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2, h: b.height };
  }

  /* ---------- Playback ---------- */

  async play(events) {
    for (let i = 0; i < events.length && !this.gone; i++) {
      const e = events[i];
      const group = [e];
      // Hits from one spread move land together
      if (e.args[0] === '-damage' && !e.kw.from) {
        while (events[i + 1]?.args[0] === '-damage' && !events[i + 1].kw.from) group.push(events[++i]);
      }
      group.forEach((x) => this.log(x));
      // The simulator holds the real state, so a slip in an animation must
      // not stop the battle
      await Promise.all(group.map((x) => this.event(x).catch((err) => console.error('Could not show', x.args, err))));
    }
  }

  say(text) {
    const box = this.$('.says');
    box.textContent = text;
    box.classList.toggle('on', !!text);
  }

  log({ args, text }) {
    if (!text || args[0] === 'start') return;
    const list = this.$('.log ol');
    for (const line of text.split('\n')) {
      const li = document.createElement('li');
      const turn = /^== (Turn \d+) ==$/.exec(line.trim());
      li.textContent = turn ? turn[1] : line.trim().replace(/^\((.*)\)$/, '$1');
      if (turn) li.className = 'turn';
      else if (args[0] === 'move') li.className = 'move';
      else if (args[0].startsWith('-')) li.className = 'minor';
      if (li.textContent) list.append(li);
    }
    list.scrollTop = list.scrollHeight;
  }

  async event(e) {
    const [kind, who = '', ...rest] = e.args;
    const slot = slotOf(who);
    const line = e.text.split('\n').filter((l) => !l.includes('==')).join(' ').trim().replace(/^\((.*)\)$/, '$1');
    const say = (ms) => { if (line) this.say(line); return this.wait(line ? ms : 0); };

    switch (kind) {
      case 'switch': case 'drag': case 'replace':
        this.say(line);
        return this.enter(slot, nameOf(who), e, rest[1]);

      case 'move': {
        this.say(line);
        const mon = this.mons[slot];
        if (!mon) return null;
        await this.wait(260);
        if (e.kw.still || e.kw.miss === undefined && e.kw.notarget) return this.wait(350);
        const spread = typeof e.kw.spread === 'string' ? e.kw.spread.split(',').filter(Boolean) : e.kw.spread ? [] : null;
        const aimed = rest[1] && /^p\d[a-d]:/.test(rest[1]) ? [slotOf(rest[1])] : [];
        const slots = (spread ?? aimed).filter((s) => this.mons[s] && !this.mons[s].fainted);
        this.lastMove = e.move;
        return this.fx.attack(e.move, this.where(slot), slots.filter((s) => s !== slot).map((s) => this.where(s)), {
          where: () => this.where(slot),
          lunge: (to, ms, heavy) => this.lunge(slot, to, ms, heavy),
        });
      }

      case '-damage': case '-heal': case '-sethp': {
        const [hp, status] = rest[0].split(' ');
        const [now, max = 100] = hp.split('/').map(Number);
        const mon = this.mons[slot];
        if (!mon) return null;
        const before = mon.hp / mon.max;
        const change = now / (max || mon.max) - before;
        mon.hp = now;
        if (now && max) mon.max = max;
        if (status && status !== 'fnt') mon.status = status;
        if (kind === '-damage') {
          const direct = !e.kw.from;
          const strength = Math.min(1, -change * 1.6);
          this.hurt(slot, strength, direct);
          this.number(slot, change);
        } else if (kind === '-heal') {
          this.fx.sparkle(this.where(slot), '#86EFAC');
          play.heal();
          this.number(slot, change);
        }
        this.say(line);
        this.update(slot);
        this.bench();
        return this.wait(kind === '-damage' && !e.kw.from ? 820 : 720);
      }

      case 'faint': return this.faint(slot, line);

      case '-supereffective': case '-resisted': case '-crit':
        if (this.mons[slot]) this.mons[slot].effect = kind === '-supereffective' ? 2 : kind === '-resisted' ? 0.5 : (this.mons[slot].effect ?? 1);
        this.tag(slot, { '-supereffective': 'Super effective!', '-resisted': 'Not very effective', '-crit': 'Critical hit!' }[kind], kind.slice(1));
        return this.say(line);

      case '-miss': {
        const target = rest[0] ? slotOf(rest[0]) : slot;
        this.tag(target, 'Missed!', 'miss');
        this.dodge(target);
        return say(650);
      }
      case '-immune': this.tag(slot, 'No effect', 'miss'); return say(700);
      case '-fail': case '-notarget': return say(650);

      case '-status':
        this.mons[slot].status = rest[0];
        this.update(slot);
        play.status();
        this.fx.burst(this.where(slot).x, this.where(slot).y, { par: 'Electric', brn: 'Fire', psn: 'Poison', tox: 'Poison', slp: 'Psychic', frz: 'Ice' }[rest[0]], { n: 18, speed: 120 });
        this.bench();
        return say(800);
      case '-curestatus': {
        const mon = this.mons[slot];
        if (mon && mon.name === nameOf(who)) { mon.status = ''; this.update(slot); }
        return say(600);
      }
      case '-cureteam': Object.values(this.mons).forEach((m) => { if (m.slot[1] === who[1]) { m.status = ''; this.update(m.slot); } }); return say(600);

      case '-boost': case '-unboost': {
        const n = +rest[1];
        const mon = this.mons[slot];
        if (!mon) return null;
        mon.boosts[rest[0]] = Math.max(-6, Math.min(6, (mon.boosts[rest[0]] ?? 0) + (kind === '-boost' ? n : -n)));
        this.update(slot);
        if (n) this.fx.stat(this.where(slot), kind === '-boost' ? 1 : -1);
        return say(620);
      }
      case '-setboost': this.mons[slot].boosts[rest[0]] = +rest[1]; this.update(slot); return say(600);
      case '-clearboost': case '-clearallboost': case '-clearnegativeboost': case '-clearpositiveboost': case '-invertboost': case '-copyboost': case '-swapboost':
        for (const mon of Object.values(this.mons)) {
          if (kind !== '-clearallboost' && mon.slot !== slot) continue;
          for (const s of Object.keys(mon.boosts)) {
            if (kind === '-clearallboost' || kind === '-clearboost' || (kind === '-clearnegativeboost' && mon.boosts[s] < 0) || (kind === '-clearpositiveboost' && mon.boosts[s] > 0)) mon.boosts[s] = 0;
            else if (kind === '-invertboost') mon.boosts[s] *= -1;
          }
          this.update(mon.slot);
        }
        return say(600);

      case '-mega': this.megaName = nameOf(who); return say(500);
      case 'detailschange': case '-formechange': case '-transform':
        if (e.species) await this.transform(slot, e.species, /-Mega/.test(e.species.name));
        return say(400);
      case 'swap': {
        const other = slot[2] === 'a' ? `${slot.slice(0, 2)}b` : `${slot.slice(0, 2)}a`;
        [this.mons[slot], this.mons[other]] = [this.mons[other], this.mons[slot]];
        for (const s of [slot, other]) if (this.mons[s]) { this.mons[s].slot = s; await this.place(s); }
        return say(500);
      }

      case '-weather': {
        const [label, kindOf] = WEATHER[who] ?? [];
        if (label) this.fieldState.set('weather', label); else this.fieldState.delete('weather');
        this.fx.setWeather(kindOf ?? null);
        this.arena.dataset.weather = kindOf ?? '';
        this.drawField();
        return say(e.kw.upkeep ? 350 : 800);
      }
      case '-fieldstart': case '-fieldend': {
        const name = effectOf(who);
        const terrain = name.endsWith('Terrain');
        if (kind === '-fieldstart') this.fieldState.set(terrain ? 'terrain' : name, name); else this.fieldState.delete(terrain ? 'terrain' : name);
        if (terrain) this.arena.dataset.terrain = kind === '-fieldstart' ? name.split(' ')[0].toLowerCase() : '';
        this.drawField();
        return say(800);
      }
      case '-sidestart': case '-sideend': {
        const name = effectOf(rest[0]);
        const key = who.slice(0, 2) + name;
        if (kind === '-sidestart') this.fieldState.set(key, `${who.startsWith('p1') ? 'Your' : 'Foe'} ${name}`); else this.fieldState.delete(key);
        this.drawField();
        return say(700);
      }

      case '-singleturn':
        if (/Protect|Detect|Shield|Guard|Bunker|Bulwark|Trap/.test(rest[0])) return say(300);
        return say(600);
      case '-activate':
        if (/Protect|Guard|Shield|Bunker|Bulwark|Detect|Trap/.test(rest[0] ?? '') && this.mons[slot]) this.fx.shield(this.where(slot));
        return say(700);

      case 'cant': case '-ability': case '-item': case '-enditem': case '-start': case '-end': case '-prepare': case '-mustrecharge': case '-singlemove': case '-anim':
      case '-hitcount': case '-zpower': case '-block': case '-fieldactivate': case '-message':
        return say(720);

      case 'turn':
        this.say('');
        return this.wait(150);
      default:
        return null;
    }
  }

  /* ---------- Moments ---------- */

  async enter(slot, name, e, condition) {
    const el = this.mon(slot);
    const img = this.sprite(slot);
    const old = this.mons[slot];
    if (old && !old.fainted) await this.recall(slot);

    const [hp, status = ''] = (condition ?? '100/100').split(' ');
    const [now, max] = hp.split('/').map(Number);
    const level = /, L(\d+)/.exec(e.args[2])?.[1] ?? 100;
    this.mons[slot] = { slot, name, species: e.species, level, hp: now, max: max || 100, status, boosts: {}, fainted: false };
    if (slot[1] === '2' && !this.foeSeen.some((f) => f.name === name)) this.foeSeen.push({ name, species: e.species });
    await this.place(slot, true);
    this.bench();

    // Poké Ball arcs in from the trainer's side, then bursts
    const at = this.where(slot);
    const mine = slot[1] === '1';
    if (!this.calm) {
      const from = { x: mine ? -30 : this.fx.w + 30, y: at.y - 40 };
      play.whoosh();
      await this.fx.show(430, (c, t) => {
        const x = from.x + (at.x - from.x) * t;
        const y = from.y + (at.y + at.h * 0.3 - from.y) * t - Math.sin(t * Math.PI) * 130;
        c.translate(x, y);
        c.rotate(t * 13 * (mine ? 1 : -1));
        for (const [a, colour] of [[Math.PI, '#EF4444'], [0, '#FFFFFF']]) { c.fillStyle = colour; c.beginPath(); c.arc(0, 0, 13, a, a + Math.PI); c.fill(); }
        c.fillStyle = '#111827';
        c.fillRect(-13, -2, 26, 4);
        c.beginPath(); c.arc(0, 0, 5, 0, 7); c.fill();
        c.fillStyle = '#FFFFFF';
        c.beginPath(); c.arc(0, 0, 2.6, 0, 7); c.fill();
      });
      play.ball();
      this.fx.flash('#FFFFFF', 0.18);
      this.fx.burst(at.x, at.y + at.h * 0.25, 'Fairy', { n: 26, speed: 330 });
      this.fx.ring(at.x, at.y + at.h * 0.25, '#FFFFFF', 150);
    }
    el.classList.add('in');
    img.animate(this.calm ? [{ opacity: 0 }, { opacity: 1 }] : [
      { transform: 'scale(.1)', filter: 'brightness(0) invert(1)', opacity: 0.6 },
      { transform: 'scale(1.12)', filter: 'brightness(0) invert(1)', opacity: 1, offset: 0.55 },
      { transform: 'scale(1)', filter: 'none', opacity: 1 },
    ], { duration: 560 / this.rate, easing: 'cubic-bezier(.2, .7, .2, 1)' });
    cry(e.species.base.toLowerCase().replace(/[^a-z0-9]/g, '') + (/-mega/.test(e.species.id) ? '-mega' : ''));
    this.plate(slot).hidden = false;
    this.update(slot, true);
    return this.wait(760);
  }

  // Load a sprite into its slot; hidden until the ball opens
  async place(slot, hidden = false) {
    const mon = this.mons[slot];
    const el = this.mon(slot);
    const img = this.sprite(slot);
    if (hidden) el.classList.remove('in', 'out');
    img.getAnimations().forEach((a) => a.cancel());
    img.alt = mon.species.name;
    img.onerror = () => onSpriteError(img, mon.species, slot[1] === '1');
    img.src = spriteFor(mon.species, slot[1] === '1', this.calm);
    await Promise.race([img.decode().catch(() => new Promise((r) => { img.onload = r; })), new Promise((r) => { setTimeout(r, 2500); })]);
    this.scale(slot);
    this.update(slot, true);
  }

  async recall(slot) {
    const img = this.sprite(slot);
    play.ball();
    await img.animate([
      { transform: 'none', filter: 'none', opacity: 1 },
      { transform: 'scale(.9)', filter: 'brightness(0) invert(.5) sepia(1) saturate(20) hue-rotate(-30deg)', opacity: 1, offset: 0.4 },
      { transform: 'scale(.05)', filter: 'brightness(0) invert(.5) sepia(1) saturate(20) hue-rotate(-30deg)', opacity: 0 },
    ], { duration: 380 / this.rate, fill: 'forwards' }).finished.catch(() => {});
    this.mon(slot).classList.remove('in');
    this.plate(slot).hidden = true;
  }

  lunge(slot, to, ms, heavy) {
    const at = this.where(slot);
    const reach = 0.72;
    const dx = (to.x - at.x) * reach;
    const dy = (to.y - at.y) * reach;
    const back = 0.12;
    this.mon(slot).style.zIndex = 8;
    const motion = this.sprite(slot).animate([
      { transform: 'none', easing: 'ease-out' },
      { transform: `translate(${-dx * back}px, ${-dy * back + 8}px) scale(1.03, .93)`, offset: 0.2, easing: 'cubic-bezier(.6, 0, .9, .5)' },
      ...(heavy ? [{ transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 130}px) rotate(${dx > 0 ? 14 : -14}deg)`, offset: 0.36, easing: 'ease-in' }] : []),
      { transform: `translate(${dx}px, ${dy}px) scale(1.06)`, offset: 0.5, easing: 'ease-out' },
      { transform: `translate(${dx * 0.8}px, ${dy * 0.8}px)`, offset: 0.58, easing: 'ease-in-out' },
      { transform: 'none' },
    ], { duration: (ms * 2) / this.rate });
    motion.finished.catch(() => {}).then(() => { this.mon(slot).style.zIndex = ''; });
    return this.wait(ms);
  }

  hurt(slot, strength, direct) {
    const mon = this.mons[slot];
    const at = this.where(slot);
    const effect = mon.effect ?? 1;
    mon.effect = 1;
    play.hit(direct ? strength : strength * 0.3, effect);
    if (direct && this.lastMove) {
      this.fx.impact(at, this.lastMove.type, strength, effect);
      if (strength > 0.12) this.shake(strength * (effect > 1 ? 1.2 : 0.9), 260 + strength * 320);
    }
    const push = (slot[1] === '1' ? 1 : -1) * (6 + strength * 26);
    if (!this.calm) {
      this.sprite(slot).animate([
        { transform: 'none', filter: 'brightness(1)' },
        { transform: `translate(${push}px, ${push * 0.4}px)`, filter: 'brightness(4) saturate(0)', offset: 0.12 },
        { transform: `translate(${push * 0.8}px, ${push * 0.3}px)`, filter: 'brightness(1)', offset: 0.3 },
        { transform: `translate(${-push * 0.2}px, 0)`, filter: 'brightness(2.6) saturate(.3)', offset: 0.45 },
        { transform: 'none', filter: 'brightness(1)' },
      ], { duration: 480 / this.rate });
    }
  }

  dodge(slot) {
    if (this.calm || !this.mons[slot]) return;
    const side = slot[2] === 'a' ? -46 : 46;
    this.sprite(slot).animate([{ transform: 'none' }, { transform: `translateX(${side}px) skewX(${side / 8}deg)`, opacity: 0.6 }, { transform: 'none' }], { duration: 460 / this.rate, easing: 'ease-out' });
  }

  shake(power, ms) {
    if (this.calm) return;
    const n = Math.max(4, Math.round(ms / 45));
    const reach = 5 + power * 17;
    this.arena.animate([
      ...Array.from({ length: n }, (_, i) => ({ transform: `translate(${(Math.random() * 2 - 1) * reach * (1 - i / n)}px, ${(Math.random() * 2 - 1) * reach * (1 - i / n)}px) scale(${1 + 0.012 * power})` })),
      { transform: 'none' },
    ], { duration: ms / this.rate });
  }

  async faint(slot, line) {
    const mon = this.mons[slot];
    if (!mon) return;
    mon.fainted = true;
    mon.hp = 0;
    this.update(slot);
    await this.wait(260);
    this.say(line);
    play.faint();
    cry(mon.species.base.toLowerCase().replace(/[^a-z0-9]/g, ''), 0.72);
    const at = this.where(slot);
    if (!this.calm) this.fx.burst(at.x, at.y + at.h * 0.4, 'Ghost', { n: 26, speed: 150, gravity: -90, life: 1 });
    const seen = this.foeSeen.find((f) => f.name === mon.name && slot[1] === '2');
    if (seen) seen.fainted = true;
    await this.sprite(slot).animate([
      { transform: 'none', filter: 'none', opacity: 1, clipPath: 'inset(-20% -20% 0 -20%)' },
      { transform: 'translateY(4%) rotate(3deg)', filter: 'brightness(1.8) saturate(.4)', opacity: 1, offset: 0.25, clipPath: 'inset(-20% -20% 4% -20%)' },
      { transform: 'translateY(95%)', filter: 'brightness(.35) saturate(0)', opacity: 0.2, clipPath: 'inset(-20% -20% 95% -20%)' },
    ], { duration: 850 / this.rate, easing: 'cubic-bezier(.5, 0, .9, .6)', fill: 'forwards' }).finished.catch(() => {});
    this.mon(slot).classList.remove('in');
    this.plate(slot).hidden = true;
    this.bench();
    await this.wait(250);
  }

  async transform(slot, species, mega) {
    const mon = this.mons[slot];
    if (!mon) return;
    const at = this.where(slot);
    const img = this.sprite(slot);
    if (mega && !this.calm) {
      this.fx.charge(at, 'Psychic', 700);
      this.fx.shield(at);
      await img.animate([{ filter: 'none' }, { filter: 'brightness(0) invert(1)', transform: 'scale(1.08)' }], { duration: 700 / this.rate, fill: 'forwards' }).finished.catch(() => {});
      this.fx.flash('#F0ABFC', 0.6);
      this.shake(0.7, 420);
      play.slam();
    }
    mon.species = species;
    await this.place(slot);
    if (mega) {
      this.fx.burst(at.x, at.y, 'Psychic', { n: 50, speed: 460 });
      this.fx.burst(at.x, at.y, 'Electric', { n: 30, speed: 380 });
      this.fx.ring(at.x, at.y, '#F5D0FE', 260, 700);
      img.animate([{ filter: 'brightness(0) invert(1)', transform: 'scale(1.25)' }, { filter: 'none', transform: 'none' }], { duration: 520 / this.rate, easing: 'ease-out' });
      cry('gengar-mega');
      await this.wait(600);
    }
  }

  /* ---------- Read-outs ---------- */

  number(slot, change) {
    const percent = Math.round(Math.abs(change) * 100);
    if (!percent) return;
    this.tag(slot, `${change < 0 ? '−' : '+'}${percent}%`, change < 0 ? 'damage' : 'healed');
  }

  tag(slot, text, kind) {
    const at = this.where(slot);
    const el = document.createElement('span');
    el.className = `tag ${kind}`;
    el.setAttribute('aria-hidden', 'true');
    el.textContent = text;
    el.style.left = `${at.x}px`;
    el.style.top = `${at.y - at.h * (kind === 'damage' || kind === 'healed' ? 0.1 : 0.45)}px`;
    this.arena.append(el);
    setTimeout(() => el.remove(), 1200 / this.rate);
  }

  update(slot, instant = false) {
    const mon = this.mons[slot];
    if (!mon) return;
    const kept = slot[1] === '1' && this.team?.find((p) => p.name === mon.name);
    if (kept) Object.assign(kept, { hp: mon.hp, maxhp: mon.max, status: mon.status, fainted: mon.fainted });
    const plate = this.plate(slot);
    const share = Math.max(0, mon.hp / mon.max);
    plate.querySelector('.plate-name').textContent = mon.name;
    plate.querySelector('.plate-level').textContent = `Lv ${mon.level}`;
    const bar = plate.querySelector('.hp');
    bar.classList.toggle('instant', instant);
    bar.style.setProperty('--hp', share);
    bar.dataset.level = share > 0.5 ? 'high' : share > 0.2 ? 'mid' : 'low';
    const status = plate.querySelector('.plate-status');
    status.textContent = STATUS[mon.status] ?? '';
    status.dataset.status = mon.status ?? '';
    plate.querySelector('.plate-boosts').innerHTML = Object.entries(mon.boosts).filter(([, n]) => n)
      .map(([s, n]) => `<i class="${n > 0 ? 'up' : 'down'}">${n > 0 ? '+' : '−'}${Math.abs(n)} ${BOOSTS[s]}</i>`).join('');
    const mine = slot[1] === '1';
    plate.querySelector('.plate-hp').textContent = mine ? `${mon.hp} / ${mon.max}` : `${Math.ceil(share * 100)}%`;
    plate.setAttribute('aria-label', `${mon.name}, level ${mon.level}, ${Math.ceil(share * 100)}% HP`);
  }

  setTeam(team) {
    this.team = team;
    this.bench();
  }

  // Reserves on both sides. An opposing Pokémon stays a closed ball until it has been out.
  bench() {
    const active = new Set(['p1a', 'p1b'].filter((s) => this.mons[s] && !this.mons[s].fainted).map((s) => this.mons[s].name));
    const mine = (this.team ?? []).filter((p) => !active.has(p.name));
    this.$('.bench.you').innerHTML = mine.map((p) => `
      <span class="spare ${p.fainted ? 'fainted' : ''}" title="${p.name}: ${p.fainted ? 'fainted' : `${p.hp}/${p.maxhp} HP`}">
        <img src="${still({ id: p.sprite })}" alt="${p.name}${p.fainted ? ', fainted' : ''}"><i style="--hp:${p.hp / p.maxhp}"></i>
      </span>`).join('');
    const out = new Set(['p2a', 'p2b'].filter((s) => this.mons[s] && !this.mons[s].fainted).map((s) => this.mons[s].name));
    const seen = this.foeSeen.filter((f) => !out.has(f.name));
    const hidden = 4 - this.foeSeen.length;
    this.$('.bench.foe').innerHTML = `<b>${this.trainer.title}</b>` + seen.map((f) => `
      <span class="spare ${f.fainted ? 'fainted' : ''}" title="${f.name}${f.fainted ? ': fainted' : ''}"><img src="${still(f.species)}" alt="${f.name}${f.fainted ? ', fainted' : ''}"></span>`).join('')
      + Array.from({ length: hidden }, () => '<span class="spare ball" title="Not seen yet"><i class="pokeball"></i></span>').join('');
  }

  drawField() {
    this.$('.field').innerHTML = [...this.fieldState.values()].map((name) => `<span>${name}</span>`).join('');
  }

  /* ---------- Your turn ---------- */

  // Resolves to a choice in Showdown's notation, such as "move 1 2, switch 3"
  choose(request) {
    this.setTeam(request.team);
    return new Promise((resolve) => {
      this.request = request;
      this.resolve = resolve;
      this.picks = request.force
        ? request.force.map((must) => (must ? null : { choice: 'pass', skip: true }))
        : request.active.map((a) => (a ? null : { choice: 'pass', skip: true }));
      // Fewer reserves than gaps: the second gap stays empty
      if (request.force) {
        const spare = this.spares().length;
        let need = this.picks.filter((p) => !p).length;
        for (let i = 1; i >= 0 && need > spare; i--) if (!this.picks[i]) { this.picks[i] = { choice: 'pass', skip: true }; need--; }
      }
      this.mega = !!request.active?.some((a) => a?.mega);
      this.aiming = null;
      this.drawPanels();
      const names = request.active?.map((a, i) => a && request.team[i].name).filter(Boolean);
      this.say(request.force ? 'Choose who to send out next.' : `What will ${names.join(' and ')} do?`);
      this.$('.panels').querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    });
  }

  spares() { return this.request.team.filter((p) => !p.active && !p.fainted); }

  drawPanels() {
    const { request, picks } = this;
    const box = this.$('.panels');
    box.classList.remove('playing');
    const current = picks.findIndex((p) => !p);
    box.innerHTML = picks.map((pick, slot) => {
      const mon = request.team[slot];
      if (pick?.skip) {
        return `<section class="panel idle"><header><b>${request.force ? mon.name : mon.fainted ? 'No Pokémon left' : mon.name}</b></header>
          <p>${request.force && !mon.fainted ? 'Stays in the battle.' : 'This spot stays empty.'}</p></section>`;
      }
      return `<section class="panel ${pick ? 'done' : ''} ${slot === current ? 'current' : ''}" data-slot="${slot}" aria-label="${request.force ? 'Replacement' : `Actions for ${mon.name}`}">
        ${pick ? this.donePanel(mon, pick) : request.force ? this.replacePanel(slot) : this.aiming?.slot === slot ? this.aimPanel(slot) : this.movePanel(slot)}
      </section>`;
    }).join('');
    const ready = picks.every(Boolean);
    box.insertAdjacentHTML('beforeend', `<button type="button" class="go" data-go ${ready ? '' : 'disabled'}>${ready ? (request.force ? 'Send out' : 'Start turn') : request.force ? 'Choose a replacement' : `Choose ${picks.filter((p) => !p).length === 2 ? 'both actions' : 'one more action'}`}</button>`);
    box.onclick = (e) => this.press(e);
    this.drawTargets();
    // Point at whoever is choosing
    SLOTS.forEach((s) => this.mon(s).classList.toggle('choosing', !request.force && s === `p1${'ab'[current]}`));
  }

  header(slot) {
    const mon = this.request.team[slot];
    return `<header><b>${mon.name}</b>${mon.types.map(chip).join('')}
      ${this.request.active[slot].mega ? `<button type="button" class="mega" data-mega aria-pressed="${this.mega}">Mega Evolve</button>` : ''}</header>`;
  }

  movePanel(slot) {
    const { request, picks } = this;
    const active = request.active[slot];
    const foes = ['p2a', 'p2b'].map((s) => this.mons[s]);
    const taken = picks[1 - slot]?.to;
    return `${this.header(slot)}
      <div class="moves">${active.moves.map((m, i) => {
    const best = Math.max(...m.foes.filter((x, k) => x !== null && foes[k] && !foes[k].fainted), -1);
    const [label, kind] = best < 0 ? [m.category === 'Status' ? 'Status' : '', ''] : best > 0 && best < 1 ? ['Resisted', 'weak'] : EFFECT(best);
    const detail = `${m.type}, ${m.category}${m.power ? `, power ${m.power}` : ''}${m.accuracy ? `, accuracy ${m.accuracy}%` : ''}. ${m.text}`;
    return `<button type="button" class="move" data-move="${i}" style="--type:${solid(m.type)}" ${m.disabled || m.pp === 0 ? 'disabled' : ''} title="${detail.replace(/"/g, '&quot;')}">
          <b>${m.name}</b><span class="hint ${kind}">${label}</span><span>${m.type}</span>${m.pp === undefined ? '' : `<span>PP ${m.pp}/${m.maxpp}</span>`}</button>`;
  }).join('')}</div>
      <div class="swaps"><span>${active.trapped ? 'Can’t switch out' : this.spares().length ? 'Switch to' : 'No reserves left'}</span>
        ${active.trapped ? '' : this.spares().map((p) => this.spareButton(p, taken === p.index)).join('')}</div>`;
  }

  spareButton(p, taken) {
    return `<button type="button" class="swap" data-swap="${p.index}" ${taken ? 'disabled' : ''}>
      <img src="${still({ id: p.sprite })}" alt=""><span>${p.name}</span><i class="mini" style="--hp:${p.hp / p.maxhp}"></i>${p.status ? `<em>${STATUS[p.status]}</em>` : ''}</button>`;
  }

  replacePanel(slot) {
    const taken = this.picks[1 - slot]?.to;
    return `<header><b>Send out</b></header><div class="swaps wide">${this.spares().map((p) => this.spareButton(p, taken === p.index)).join('')}</div>`;
  }

  // Everyone this move could be aimed at
  aims(slot, move) {
    const foes = ['p2a', 'p2b'].map((s, k) => ({ slot: s, suffix: ` ${k + 1}`, mon: this.mons[s], effect: move.foes[k] }));
    const ally = { slot: `p1${'ba'[slot]}`, suffix: ` -${2 - slot}`, mon: this.mons[`p1${'ba'[slot]}`], ally: true };
    const self = { slot: `p1${'ab'[slot]}`, suffix: ` -${slot + 1}`, mon: this.mons[`p1${'ab'[slot]}`], self: true };
    const up = (list) => list.filter((a) => a.mon && !a.mon.fainted);
    if (move.target === 'adjacentAlly') return up([ally]);
    if (move.target === 'adjacentAllyOrSelf') return up([self, ally]);
    if (!AIMED.has(move.target)) return [];
    return up(move.target === 'adjacentFoe' ? foes : [...foes, ally]);
  }

  aimPanel(slot) {
    const move = this.request.active[slot].moves[this.aiming.move];
    return `<header><b>${move.name}</b>${chip(move.type)}<button type="button" class="undo" data-undo>Back</button></header>
      <p>Who is the target? You can also click them in the arena.</p>
      <div class="aims">${this.aims(slot, move).map((a, i) => {
    const [label, kind] = a.ally ? ['Your partner', 'ally'] : a.self ? ['Itself', 'ally'] : a.effect === null ? ['Opponent', ''] : EFFECT(a.effect);
    return `<button type="button" class="aim ${kind}" data-aim="${i}"><b>${a.mon.name}</b><span class="hint ${kind}">${label}</span></button>`;
  }).join('')}</div>`;
  }

  donePanel(mon, pick) {
    return `<header><b>${this.request.force ? 'Send out' : mon.name}</b><button type="button" class="undo" data-undo>Change</button></header>
      <p class="chosen"><b>${pick.label}</b>${pick.detail ? `<span>${pick.detail}</span>` : ''}</p>`;
  }

  // The same targets, as buttons over the Pokémon themselves
  drawTargets() {
    const box = this.$('.targets');
    if (!this.aiming) { box.innerHTML = ''; return; }
    const move = this.request.active[this.aiming.slot].moves[this.aiming.move];
    box.innerHTML = this.aims(this.aiming.slot, move).map((a, i) => {
      const at = this.where(a.slot);
      const size = Math.min(Math.max(84, at.h * 1.1), this.arena.clientWidth * 0.36);
      return `<button type="button" class="reticle ${a.ally || a.self ? 'ally' : ''}" data-aim="${i}" tabindex="-1" aria-hidden="true" style="left:${at.x}px;top:${at.y}px;--size:${size}px"></button>`;
    }).join('');
    box.onclick = (e) => this.press(e);
  }

  press(e) {
    const button = e.target.closest('button');
    if (!button || button.disabled || !this.resolve) return;
    const { picks, request } = this;
    const slot = button.closest('.reticle') ? this.aiming.slot : +(button.closest('.panel')?.dataset.slot ?? -1);
    const d = button.dataset;

    if ('go' in d) return this.submit();
    play.select();
    if ('mega' in d) {
      this.mega = !this.mega;
    } else if ('undo' in d) {
      if (this.aiming?.slot === slot) this.aiming = null; else picks[slot] = null;
    } else if (d.swap) {
      const mon = request.team[+d.swap];
      picks[slot] = { choice: `switch ${mon.index + 1}`, to: mon.index, label: request.force ? mon.name : `Switch to ${mon.name}` };
      this.aiming = null;
    } else if (d.move) {
      const move = request.active[slot].moves[+d.move];
      const aims = this.aims(slot, move);
      const foes = aims.filter((a) => !a.ally && !a.self);
      if (aims.length > 1 && (foes.length !== 1 || HELPS_ALLY.has(move.id))) this.aiming = { slot, move: +d.move };
      else this.pickMove(slot, +d.move, foes[0] ?? aims[0]);
    } else if (d.aim) {
      const { move } = this.aiming;
      this.pickMove(slot, move, this.aims(slot, request.active[slot].moves[move])[+d.aim]);
    }
    this.drawPanels();
    const next = this.$('.panel.current [data-aim], .panel.current .move:not(:disabled), .panel.current .swap:not(:disabled)') ?? this.$('.go:not(:disabled)');
    next?.focus({ preventScroll: true });
  }

  pickMove(slot, n, aim) {
    const move = this.request.active[slot].moves[n];
    const everyone = { allAdjacentFoes: 'both opponents', allAdjacent: 'everyone around it', all: 'the whole field', allySide: 'your side', foeSide: 'their side', allyTeam: 'your team', allies: 'your side' }[move.target];
    this.picks[slot] = {
      choice: `move ${n + 1}${aim ? aim.suffix : ''}`, slot, label: move.name,
      detail: aim ? `on ${aim.self ? 'itself' : aim.mon.name}${aim.ally ? ' (partner)' : ''}` : everyone ? `hits ${everyone}` : '',
    };
    if (everyone && move.category === 'Status') this.picks[slot].detail = `for ${everyone}`;
    this.aiming = null;
  }

  submit() {
    if (!this.picks.every(Boolean)) return;
    play.confirm();
    const choice = this.picks.map((p, i) => (this.mega && this.request.active?.[i]?.mega && p.choice.startsWith('move') ? `${p.choice} mega` : p.choice)).join(', ');
    const done = this.resolve;
    this.resolve = null;
    this.aiming = null;
    this.drawTargets();
    SLOTS.forEach((s) => this.mon(s).classList.remove('choosing'));
    // Leave your two choices up while the turn plays out
    this.$('.panels').classList.add('playing');
    this.$('.go').disabled = true;
    this.$('.go').textContent = 'The turn is playing out';
    this.$('.panels').querySelectorAll('.undo').forEach((b) => b.remove());
    done(choice);
  }
}
