// One battle, run by Pokémon Showdown's simulator. This file sets up teams,
// passes choices in and turns the simulator's log into events for the screen.
// No damage, accuracy or effect is ever worked out here.

import {
  Battle, Dex, TeamGenerators, Generations, Tracker, Protocol, LogFormatter, toID,
} from '../../vendor/showdown.min.js';
import { SETS } from './roster.js';
import { decide, prepareMove, revive, snapshot } from './ai.js';

const FORMAT = 'gen9fightmyteam';
Dex.formats.extend([
  { section: 'Portfolio' },
  { name: '[Gen 9] Fight My Team', mod: 'gen9', gameType: 'doubles', ruleset: ['Max Team Size = 4', 'HP Percentage Mod', 'Terastal Clause'] },
]);
const generations = new Generations(Dex, (d) => d.exists);
const EVEN = (n) => ({ hp: n, atk: n, def: n, spa: n, spd: n, spe: n });
// Their gimmicks hide who is really on the field, which this interface can't show
const SKIP = new Set(['ditto', 'zoroark', 'zoroarkhisui', 'tatsugiri', 'dondozo', 'mimikyu']);

const randomSeed = () => [...crypto.getRandomValues(new Uint16Array(4))];
const generator = () => TeamGenerators.getTeamGenerator('gen9randomdoublesbattle', randomSeed());

/* ---------- Teams ---------- */

function setFor(name) {
  const set = SETS[name];
  if (set) return { name: set.species, gender: '', shiny: false, nature: 'Serious', evs: EVEN(85), ivs: EVEN(31), ...set };
  const species = Dex.species.get(name);
  if (!species.exists) throw new Error(`Unknown Pokémon in the sidebar: ${name}`);
  return generator().randomSet(species, {}, false, true);
}

const moveInfo = (id) => {
  const m = Dex.moves.get(id);
  return {
    id: m.id, name: m.name, type: m.type, category: m.category, power: m.basePower, accuracy: m.accuracy === true ? null : m.accuracy,
    pp: Math.floor(m.pp * 1.6), target: m.target, priority: m.priority, text: m.shortDesc,
    // How it looks on screen
    contact: !!m.flags.contact, sound: !!m.flags.sound, powder: !!m.flags.powder, heals: !!m.flags.heal, guards: !!m.stallingMove, field: !!(m.weather || m.terrain || m.pseudoWeather || m.sideCondition),
  };
};

// Everything the selection screen shows, with stats worked out by the simulator
export function describe(name) {
  const set = setFor(name);
  const battle = new Battle({ formatid: FORMAT, p1: { name: 'a', team: [set, set] }, p2: { name: 'b', team: [set, set] } });
  const pokemon = battle.p1.pokemon[0];
  const stats = { hp: pokemon.maxhp, ...pokemon.storedStats };
  const mega = Dex.items.get(set.item).megaStone?.[pokemon.species.name];
  const form = mega ? Dex.species.get(mega) : pokemon.species;
  if (mega) {
    const { hp, ...rest } = battle.spreadModify(form.baseStats, set);
    Object.assign(stats, rest);
  }
  const ability = Dex.abilities.get(mega ? form.abilities[0] : set.ability);
  const item = Dex.items.get(set.item);
  return {
    name, set, stats, level: set.level, types: form.types, species: pokemon.species.name, mega: mega ?? null, sprite: spriteId(form),
    ability: { name: ability.name, text: ability.shortDesc }, item: { name: item.name, text: item.shortDesc },
    moves: set.moves.map(moveInfo),
  };
}

// Four Pokémon from Showdown's random doubles sets, chosen as a team:
// varied types, both kinds of attacker, and no one from last time
export function randomOpponent(avoid = []) {
  const skip = new Set([...avoid.map(toID), ...Object.values(SETS).map((s) => toID(s.species))]);
  let best = null;
  for (let tries = 0; tries < 12; tries++) {
    const pool = generator().getTeam().filter((s) => {
      const species = Dex.species.get(s.species);
      return !SKIP.has(species.id) && !SKIP.has(toID(species.baseSpecies)) && !skip.has(species.id);
    });
    for (let a = 0; a + 4 <= pool.length; a++) {
      const team = pool.slice(a, a + 4);
      const types = team.flatMap((s) => Dex.species.get(s.species).types);
      const moves = team.map((s) => s.moves.map((m) => Dex.moves.get(m)));
      const kinds = moves.map((list) => {
        const physical = list.filter((m) => m.category === 'Physical').length;
        const special = list.filter((m) => m.category === 'Special').length;
        return physical >= special ? 'physical' : 'special';
      });
      const attackTypes = new Set(moves.flat().filter((m) => m.category !== 'Status').map((m) => m.type));
      let value = new Set(types).size * 3 - (types.length - new Set(types).size) * 4 + attackTypes.size;
      if (new Set(kinds).size === 2) value += 6;
      if (moves.filter((list) => list.some((m) => m.category === 'Status')).length >= 2) value += 4;
      if (moves.some((list) => list.every((m) => m.category === 'Status'))) value -= 20;
      value += new Set(team.map((s) => s.ability)).size + Math.random() * 6;
      if (!best || value > best.value) best = { team, value };
    }
  }
  return best.team;
}

/* ---------- Match ---------- */

export class Match {
  // names: your four, leads first
  constructor({ names, difficulty, opponent, avoid, random = Math.random }) {
    this.difficulty = difficulty;
    this.random = random;
    this.foeTeam = randomOpponent(avoid);
    this.battle = new Battle({
      formatid: FORMAT,
      seed: randomSeed(),
      p1: { name: 'You', team: names.map(setFor) },
      p2: { name: opponent, team: this.foeTeam },
    });
    this.tracker = new Tracker(generations);
    this.formatter = new LogFormatter('p1', this.tracker);
    this.read = 0;
  }

  // For loading images early; the screen never shows these before they appear
  foeSprites() { return this.foeTeam.map((s) => spriteId(Dex.species.get(s.species))); }

  // Your choice, in Showdown's notation. Returns an error message, or null.
  choose(choice) {
    const { battle } = this;
    if (!battle.choose('p1', choice)) return battle.p1.choice.error.replace(/^\[.*?\] /, '') || 'That can’t be done right now.';
    this.answer();
    return null;
  }

  // The opponent decides as soon as the turn opens, before you have chosen
  think() {
    if (this.battle.ended || this.planned) return;
    this.planned = decide(this.battle, 'p2', this.difficulty, this.random);
  }

  answer() {
    const { battle } = this;
    for (let guard = 0; guard < 20 && !battle.ended && battle.requestState; guard++) {
      if (battle.p2.isChoiceDone()) return; // waiting for you
      this.think();
      const plan = this.planned ?? 'default';
      this.planned = null;
      if (!battle.choose('p2', plan)) battle.choose('p2', 'default');
      if (!battle.p1.isChoiceDone()) return;
    }
  }

  // Log lines since last time, as your side sees them
  events() {
    const { battle } = this;
    const lines = [];
    for (let i = this.read; i < battle.log.length; i++) {
      const line = battle.log[i];
      if (line.startsWith('|split|')) {
        lines.push(line === '|split|p1' ? battle.log[i + 1] : battle.log[i + 2]);
        i += 2;
      } else lines.push(line);
    }
    this.read = battle.log.length;
    const events = [];
    for (const line of lines) {
      if (!line || line === '|' || line.startsWith('|t:')) continue;
      const { args, kwArgs } = Protocol.parseBattleLine(line);
      const text = this.formatter.formatText(args, kwArgs);
      this.tracker.add(args, kwArgs);
      const event = { args: args.map((a) => String(a ?? '')), kw: { ...kwArgs }, text: clean(text) };
      if (args[0] === 'move') event.move = moveInfo(args[2]);
      if (['switch', 'drag', 'replace', 'detailschange', '-formechange'].includes(args[0])) event.species = speciesInfo(args[2]);
      if (args[0] === '-transform') event.species = speciesInfo(args[2].replace(/^p\d[a-d]?: /, ''));
      events.push(event);
    }
    return events;
  }

  // What you can do now, with the hints the games show
  request() {
    const { battle } = this;
    if (battle.ended) return { ended: true, won: battle.winner === 'You', tie: !battle.winner, turn: battle.turn, foes: this.foeTeam.map((s) => s.species) };
    const side = battle.p1;
    const raw = side.activeRequest;
    const team = side.pokemon.map((p, i) => ({
      index: i, name: p.name, species: p.species.name, sprite: spriteId(p.species), level: p.level, hp: p.hp, maxhp: p.maxhp, status: p.status,
      fainted: p.fainted, active: p.isActive, types: p.getTypes(), moves: p.moveSlots.map((m) => moveInfo(m.id)),
    }));
    if (raw.wait) return { wait: true, team };
    if (raw.forceSwitch) return { force: raw.forceSwitch, team };

    const copy = revive(snapshot(battle));
    const active = raw.active.map((a, slot) => {
      const me = copy.p1.active[slot];
      if (!a || me.fainted) return null;
      return {
        trapped: !!a.trapped, mega: !!a.canMegaEvo,
        moves: a.moves.map((m) => {
          const info = { ...moveInfo(m.id), target: m.target ?? null, pp: m.pp, maxpp: m.maxpp, disabled: !!m.disabled };
          const effect = (target) => {
            if (!target || target.fainted || info.category === 'Status') return null;
            try {
              const move = prepareMove(copy, me, target, m.id);
              info.type = move.type;
              if (!Dex.getImmunity(move, target)) return 0;
              return 2 ** Math.max(-6, Math.min(6, target.runEffectiveness(move)));
            } catch { return null; }
          };
          info.foes = copy.p2.active.map(effect);
          return info;
        }),
      };
    });
    return { active, team };
  }
}

// ||exact||percent|| marks a value in two forms; keep the percentage
const clean = (text) => text.replace(/\|\|[^|]*\|\|([^|]*)\|\|/g, '$1').replace(/\*\*|\|\|/g, '').replace(/^\[(.*)\]$/gm, '$1').replace(/\n+/g, '\n').trim();

function speciesInfo(details) {
  const species = Dex.species.get(details.split(',')[0]);
  return { name: species.name, base: species.baseSpecies, id: spriteId(species), types: species.types, height: species.heightm };
}

// Showdown names sprite files "base-forme"
export function spriteId(species) {
  return toID(species.baseSpecies) + (species.forme ? `-${toID(species.forme)}` : '');
}
