// Plays a battle on screen. The simulator reports what happened, one event at
// a time; this turns each into movement in the arena and words in the HUD.

import { Hud, TEMPLATE, SLOTS } from './hud.js';
import { Deck } from './deck.js';
import { roar } from './sound.js';
import { spriteUrls } from './sprites.js';

const WEATHER = {
  RainDance: ['Rain', 'rain'], PrimordialSea: ['Heavy rain', 'rain'], SunnyDay: ['Harsh sunlight', 'sun'], DesolateLand: ['Extreme sunlight', 'sun'],
  Sandstorm: ['Sandstorm', 'sand'], Snowscape: ['Snow', 'snow'], Snow: ['Snow', 'snow'], Hail: ['Hail', 'snow'],
};
const GUARDS = /Protect|Detect|Shield|Guard|Bunker|Bulwark|Trap|Obstruct/;

const slotOf = (ident) => ident.slice(0, 3);
const nameOf = (ident) => ident.replace(/^p\d[a-d]?: /, '');
const plain = (name = '') => name.replace(/^(move|ability|item): /, '');
const sideOf = (ident) => (ident.startsWith('p1') ? 'you' : ident.startsWith('p2') ? 'foe' : '');

export class Arena {
  constructor(root, stage, { trainer, calm }) {
    this.root = root;
    this.stage = stage;
    this.calm = calm;
    root.innerHTML = TEMPLATE;
    this.hud = new Hud(root, stage, trainer);
    this.deck = new Deck(this.hud, stage);
    stage.onFrame = () => this.deck.place();
    this.fast = false;
  }

  get mons() { return this.hud.mons; }
  get pace() { return this.speed ?? 1; }
  set fast(on) { this.speed = on ? 2.1 : 1; this.stage.rate = this.speed; }
  get fast() { return this.speed > 1; }
  wait(seconds) { return this.stage.wait(seconds); }

  destroy() {
    this.gone = true;
    this.deck.destroy();
    this.stage.onFrame = null;
    this.stage.rate = 1;
  }

  setTeam(team) { this.hud.team = team; this.hud.bench(); }

  /* ---------- Your turn ---------- */

  async choose(request) {
    this.setTeam(request.team);
    request.team.forEach((p, i) => { const m = this.mons[`p1${'ab'[i]}`]; if (m && m.name === p.name && !m.fainted) { m.item = p.item; this.hud.update(m.slot); } });
    this.stage.crowd(true);
    const choice = await this.deck.choose(request);
    this.stage.crowd(false);
    this.hud.thinking();
    return choice;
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
      if (e.args[0] === 'move') e.outcomes = outcomes(events, i);
      group.forEach((x) => this.log(x));
      // The simulator holds the real state, so a slip in an animation must
      // never stop the battle
      await Promise.all(group.map((x) => this.event(x).catch((err) => console.error('Could not show', x.args, err))));
    }
    this.hud.say('');
    this.deck.clearPlans();
  }

  log({ args, text }) {
    const [kind, who = ''] = args;
    if (!text || kind === 'start' || kind === 'turn') return;
    for (const line of lines(text)) this.hud.line(line, kind === 'move' ? 'acts' : kind === 'faint' ? 'faint' : kind.startsWith('-') ? 'minor' : '', sideOf(who));
  }

  async event(e) {
    const [kind, who = '', ...rest] = e.args;
    const { stage, hud } = this;
    const slot = slotOf(who);
    const mon = this.mons[slot];
    const line = sentence(e.text);
    const say = (seconds) => { if (line) hud.say(line); return this.wait(line ? seconds : 0); };

    // An item gives itself away
    const giver = e.kw.of ? slotOf(e.kw.of) : slot;
    if (/^item: /.test(e.kw.from ?? '') && this.mons[giver] && giver[1] === '2') { this.mons[giver].item = plain(e.kw.from); hud.update(giver); }

    switch (kind) {
      case 'switch': case 'drag': case 'replace': return this.enter(slot, nameOf(who), e, rest[1], line);

      case 'move': {
        hud.say(line);
        if (!mon) return null;
        if (e.kw.still || e.kw.notarget) return this.wait(0.55);
        const spread = typeof e.kw.spread === 'string' ? e.kw.spread.split(',').filter(Boolean) : e.kw.spread ? [] : null;
        const aimed = rest[1] && /^p\d[a-d]:/.test(rest[1]) ? [slotOf(rest[1])] : [];
        const slots = [...new Set([...(spread ?? aimed), ...Object.keys(e.outcomes)])].filter((s) => this.mons[s] && !this.mons[s].fainted);
        this.last = e.move;
        return stage.attack(e.move, slot, slots.map((s) => ({ slot: s, outcome: e.outcomes[s] ?? 'hit' })));
      }

      case '-damage': case '-heal': case '-sethp': {
        if (!mon) return null;
        const [hp, status] = rest[0].split(' ');
        const [now, max] = hp.split('/').map(Number);
        const change = now / (max || mon.max) - mon.hp / mon.max;
        mon.hp = now;
        if (now && max) mon.max = max;
        if (status && status !== 'fnt') mon.status = status;
        if (kind === '-damage') {
          const direct = !e.kw.from && !!this.last;
          stage.hit(slot, { type: direct ? this.last.type : null, power: Math.min(1, Math.abs(change)), effect: mon.effect ?? 1, crit: !!mon.crit });
          roar(direct ? Math.min(1, Math.abs(change) * 1.3 + (mon.crit ? 0.4 : 0) + (mon.effect > 1 ? 0.25 : 0)) : 0.1);
          mon.effect = 1;
          mon.crit = false;
        } else if (kind === '-heal') stage.heal(slot);
        hud.number(slot, change);
        hud.say(line);
        hud.update(slot);
        hud.bench();
        return this.wait(kind === '-damage' && !e.kw.from ? 1.0 : 0.8);
      }

      case 'faint': {
        if (!mon) return null;
        Object.assign(mon, { fainted: true, hp: 0 });
        hud.update(slot);
        hud.say(line);
        roar(0.9);
        const seen = slot[1] === '2' && hud.foes.find((f) => f.name === mon.name);
        if (seen) seen.fainted = true;
        await stage.faint(slot);
        hud.show(slot, false);
        hud.bench();
        return this.wait(0.2);
      }

      case '-supereffective': case '-resisted': case '-crit':
        if (!mon) return null;
        if (kind === '-crit') mon.crit = true; else mon.effect = kind === '-supereffective' ? 2 : 0.5;
        hud.tag(slot, { '-supereffective': 'Super effective!', '-resisted': 'Not very effective', '-crit': 'Critical hit!' }[kind], kind.slice(1));
        return null;

      case '-miss': hud.tag(rest[0] ? slotOf(rest[0]) : slot, 'Missed!', 'miss'); return say(0.7);
      case '-immune': hud.tag(slot, 'No effect', 'miss'); return say(0.75);
      case '-fail': case '-notarget': return say(0.7);

      case '-status':
        if (!mon) return null;
        mon.status = rest[0];
        hud.update(slot);
        hud.bench();
        stage.status(slot, rest[0]);
        return say(0.85);
      case '-curestatus':
        if (mon?.name === nameOf(who)) { mon.status = ''; hud.update(slot); }
        return say(0.65);
      case '-cureteam':
        for (const m of Object.values(this.mons)) if (m.slot[1] === who[1]) { m.status = ''; hud.update(m.slot); }
        return say(0.65);

      case '-boost': case '-unboost': {
        if (!mon) return null;
        const n = +rest[1];
        mon.boosts[rest[0]] = Math.max(-6, Math.min(6, (mon.boosts[rest[0]] ?? 0) + (kind === '-boost' ? n : -n)));
        hud.update(slot);
        if (n) stage.stat(slot, kind === '-boost');
        return say(0.62);
      }
      case '-setboost': if (mon) { mon.boosts[rest[0]] = +rest[1]; hud.update(slot); } return say(0.62);
      case '-clearboost': case '-clearallboost': case '-clearnegativeboost': case '-clearpositiveboost': case '-invertboost': case '-copyboost': case '-swapboost':
        for (const m of Object.values(this.mons)) {
          if (kind !== '-clearallboost' && m.slot !== slot) continue;
          for (const s of Object.keys(m.boosts)) {
            if (kind === '-invertboost') m.boosts[s] *= -1;
            else if (kind === '-clearallboost' || kind === '-clearboost' || (kind === '-clearnegativeboost' && m.boosts[s] < 0) || (kind === '-clearpositiveboost' && m.boosts[s] > 0)) m.boosts[s] = 0;
          }
          hud.update(m.slot);
        }
        return say(0.62);

      case '-mega': return say(0.3);
      case 'detailschange': case '-formechange': case '-transform': {
        if (!e.species || !mon) return null;
        const mega = /-Mega/.test(e.species.name);
        if (mega) { hud.say(`${mon.name} is Mega Evolving!`); roar(1); }
        mon.species = e.species;
        mon.types = e.species.types;
        await stage.change(slot, e.species, mega);
        hud.update(slot);
        hud.bench();
        return say(0.3);
      }
      case 'swap': {
        const other = slot.slice(0, 2) + (slot[2] === 'a' ? 'b' : 'a');
        [this.mons[slot], this.mons[other]] = [this.mons[other], this.mons[slot]];
        for (const s of [slot, other]) {
          if (!this.mons[s]) continue;
          this.mons[s].slot = s;
          await stage.change(s, this.mons[s].species, false);
          hud.update(s, true);
        }
        return say(0.5);
      }

      case '-weather': {
        const [label, look] = WEATHER[who] ?? [];
        if (label) hud.field.set('weather', label); else hud.field.delete('weather');
        if (!e.kw.upkeep) stage.weather(look ?? null);
        hud.drawField();
        return say(e.kw.upkeep ? 0.3 : 0.85);
      }
      case '-fieldstart': case '-fieldend': {
        const name = plain(who);
        const ground = name.endsWith('Terrain');
        if (kind === '-fieldstart') hud.field.set(ground ? 'terrain' : name, name); else hud.field.delete(ground ? 'terrain' : name);
        if (ground) stage.terrain(kind === '-fieldstart' ? name.split(' ')[0].toLowerCase() : null);
        hud.drawField();
        return say(0.85);
      }
      case '-sidestart': case '-sideend': {
        const name = plain(rest[0]);
        const key = who.slice(0, 2) + name;
        if (kind === '-sidestart') hud.field.set(key, `${who.startsWith('p1') ? 'Your' : 'Foe'} ${name}`); else hud.field.delete(key);
        hud.drawField();
        return say(0.75);
      }

      case '-singleturn': return say(GUARDS.test(rest[0]) ? 0.25 : 0.6);
      case '-activate':
        if (/confusion/.test(rest[0] ?? '')) stage.stuck(slot);
        return say(GUARDS.test(rest[0] ?? '') ? 0.45 : 0.7);
      case 'cant': stage.stuck(slot); return say(0.8);

      case '-item': if (mon) { mon.item = plain(rest[0]); mon.used = false; hud.update(slot); } return say(0.75);
      case '-enditem': if (mon) { mon.item = plain(rest[0]); mon.used = true; hud.update(slot); } return say(0.75);

      case '-start':
        if (rest[0] === 'typechange' && rest[1] && mon) { mon.types = rest[1].split('/'); hud.update(slot); }
        return say(0.72);
      case '-ability': case '-end': case '-prepare': case '-mustrecharge': case '-singlemove': case '-hitcount': case '-block': case '-fieldactivate': case '-message': case '-anim': case '-zpower':
        return say(0.72);

      case 'turn':
        hud.say('');
        hud.turn(who);
        stage.wide();
        return this.wait(0.12);
      default: return null;
    }
  }

  async enter(slot, name, e, condition = '100/100', line = '') {
    const { stage, hud } = this;
    const old = this.mons[slot];
    if (old && !old.fainted) { hud.show(slot, false); await stage.recall(slot); }
    const [hp, status = ''] = condition.split(' ');
    const [now, max] = hp.split('/').map(Number);
    const known = slot[1] === '1' && hud.team?.find((p) => p.name === name);
    this.mons[slot] = { slot, name, species: e.species, types: e.species.types, level: +(/, L(\d+)/.exec(e.args[2])?.[1] ?? 100), hp: now, max: max || 100, status, boosts: {}, fainted: false, item: known ? known.item : null };
    if (slot[1] === '2') {
      const seen = hud.foes.find((f) => f.name === name);
      if (seen) seen.species = e.species; else hud.foes.push({ name, species: e.species });
    }
    hud.bench();
    hud.say(line);
    // If a sprite can't be had, carry on with the panel alone
    try {
      await stage.load(slot, e.species);
      await stage.enter(slot);
    } catch (err) { console.error(`No sprite for ${e.species.name}`, spriteUrls(e.species.id), err); }
    hud.update(slot, true);
    hud.show(slot, true);
    return this.wait(0.25);
  }
}

// The simulator's text without headings, and without the form's code name:
// "Go! Vivillon (Vivillon-Fancy)!" is just "Go! Vivillon!"
function lines(text) {
  return text.split('\n').map((l) => l.trim().replace(/^\((.*)\)$/, '$1').replace(/ \([A-Z][^()]*\)!$/, '!')).filter((l) => l && !l.includes('=='));
}

// Several log lines as one caption: "Tyranitar’s Sand Stream: a sandstorm kicked up!"
function sentence(text) {
  const all = lines(text);
  return all.map((l, i) => (i < all.length - 1 && !/[.!?…]$/.test(l) ? `${l}:` : l)).join(' ');
}

// Look ahead in the log to see how a move turns out for each target, so a miss
// can be shown sailing past instead of landing
function outcomes(events, i) {
  const found = {};
  for (let k = i + 1; k < events.length; k++) {
    const [kind, who = '', third = ''] = events[k].args;
    if (kind === 'move' || kind === 'turn' || kind === 'switch' || kind === 'cant' || events[k].kw.from) break;
    if (kind === '-miss' && third) found[slotOf(third)] = 'miss';
    else if (kind === '-immune') found[slotOf(who)] = 'immune';
    else if (kind === '-activate' && GUARDS.test(third)) found[slotOf(who)] = 'blocked';
    else if (kind === '-damage') found[slotOf(who)] ??= 'hit';
  }
  return found;
}

export { SLOTS };
