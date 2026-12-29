// One battle, run by Pokémon Showdown's simulator. This file sets up teams,
// passes choices in and turns the simulator's log into events for the screen.
// No damage, accuracy or effect is ever worked out here.

import { Battle, Generations, Tracker, Protocol, LogFormatter, toID } from '../../vendor/showdown.min.js';
import { BATTLE_FORMAT, dex, setProblems, teamProblems } from './format/legality.js';
import { RULESET } from './format/ruleset.js';
import { SETS } from './roster.js';
import { bring, buildOpponent } from './opponents.js';
import { META } from './format/meta.js';
import { decide, prepareMove, revive, snapshot } from './ai.js';

const generations = new Generations(dex, (d) => d.exists);
const randomSeed = () => [...crypto.getRandomValues(new Uint16Array(4))];

/* ---------- Your roster ---------- */

const moveInfo = (id) => {
  const m = dex.moves.get(id);
  return {
    id: m.id, name: m.name, type: m.type, category: m.category, power: m.basePower, accuracy: m.accuracy === true ? null : m.accuracy,
    pp: m.noPPBoosts ? m.pp : (m.pp / 5 + 1) * 4, target: m.target, priority: m.priority, text: m.shortDesc,
    // How it looks on screen
    contact: !!m.flags.contact, sound: !!m.flags.sound, powder: !!m.flags.powder, heals: !!m.flags.heal, guards: !!m.stallingMove, field: !!(m.weather || m.terrain || m.pseudoWeather || m.sideCondition),
  };
};

// Everything the selection screen shows, with stats worked out by the simulator
export function describe(name) {
  const set = SETS[name];
  if (!set) return { name, problems: [`There is no battle set for ${name} yet.`], unknown: true };
  const problems = setProblems(set);
  const species = dex.species.get(set.species);
  const mega = dex.items.get(set.item).megaStone?.[species.name] ?? null;
  const form = mega ? dex.species.get(mega) : species;
  const battle = new Battle({ formatid: BATTLE_FORMAT, p1: { name: 'a', team: [set, set] }, p2: { name: 'b', team: [set, set] } });
  const stats = battle.spreadModify(form.baseStats, set);
  const ability = dex.abilities.get(mega ? form.abilities[0] : set.ability);
  const item = dex.items.get(set.item);
  return {
    name, problems, stats, level: set.level, types: form.types, species: species.name, mega, sprite: form.id, note: set.note ?? null,
    nature: set.nature, points: set.evs,
    ability: { name: ability.name, text: ability.shortDesc }, item: { name: item.name, text: item.shortDesc },
    moves: set.moves.map(moveInfo),
  };
}

// Legal stand-ins, offered only if you ask for them (see app.js): the most used
// Pokémon in the format that aren't already on the roster
export function alternatives(names, count = 6) {
  const have = new Set(names.map((n) => dex.species.get(SETS[n]?.species ?? n).num));
  const out = [];
  for (const [id, data] of Object.entries(META)) {
    const species = dex.species.get(data.bring);
    if (have.has(species.num) || dex.species.get(id).isMega || SETS[species.name]) continue;
    have.add(species.num);
    const first = (table) => Object.keys(table)[0];
    const [nature, points] = first(data.spreads).split(':');
    const [hp, atk, def, spa, spd, spe] = points.split('/').map(Number);
    const used = new Set(Object.values(SETS).map((s) => toID(s.item)).concat(out.map((n) => toID(SETS[n].item))));
    const item = Object.keys(data.items).find((i) => !used.has(i) && !dex.items.get(i).megaStone);
    if (!item) continue;
    SETS[species.name] = {
      name: species.baseSpecies, species: species.name, item: dex.items.get(item).name, ability: dex.abilities.get(first(data.abilities)).name, nature,
      moves: Object.keys(data.moves).slice(0, RULESET.moves).map((m) => dex.moves.get(m).name), level: RULESET.level, gender: species.gender || '', shiny: false,
      evs: { hp, atk, def, spa, spd, spe }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    };
    if (setProblems(SETS[species.name]).length) delete SETS[species.name]; else out.push(species.name);
    if (out.length === count) break;
  }
  return out;
}

/* ---------- Team preview ---------- */

// The next opponent's six. Kept until the next one, so a rematch is the same trainer.
let rival = null;

// What you may know before the battle: the six species, and nothing about
// their items, moves or whether one of them Mega Evolves
export function scout(avoid) {
  rival = buildOpponent(avoid);
  return {
    recent: rival.map((s) => s.form),
    foes: rival.map((s) => {
      const species = dex.species.get(s.species);
      const chart = dex.types.names().filter((t) => t !== 'Stellar').map((t) => [t, dex.getImmunity(t, species) ? 2 ** dex.getEffectiveness(t, species) : 0]);
      return {
        name: species.name, sprite: species.id, types: species.types, stats: species.baseStats, abilities: [...new Set(Object.values(species.abilities))],
        weak: chart.filter(([, x]) => x > 1).sort((a, b) => b[1] - a[1]), resists: chart.filter(([, x]) => x > 0 && x < 1).sort((a, b) => a[1] - b[1]), immune: chart.filter(([, x]) => !x),
      };
    }),
  };
}

/* ---------- Match ---------- */

export class Match {
  // names: your four, leads first. party: all six of yours, as the opponent saw them
  constructor({ names, party, difficulty, opponent, random = Math.random }) {
    this.difficulty = difficulty;
    this.random = random;
    const mine = names.map((n) => SETS[n]);
    const problems = teamProblems(mine);
    if (problems.length) throw new Error(problems[0]);
    if (!rival) scout([]);
    this.foeTeam = bring(rival, party.filter((n) => SETS[n]).map((n) => SETS[n].species), difficulty, random);
    this.battle = new Battle({
      formatid: BATTLE_FORMAT,
      seed: randomSeed(),
      p1: { name: 'You', team: mine },
      p2: { name: opponent, team: this.foeTeam.map(({ form, ...set }) => set) },
    });
    this.tracker = new Tracker(generations);
    this.formatter = new LogFormatter('p1', this.tracker);
    this.read = 0;
  }

  // For loading images early; the screen never shows these before they appear
  foeSprites() { return this.foeTeam.flatMap((s) => [dex.species.get(s.species).id, s.form]); }

  // For the battle history
  foes() { return this.foeTeam.map((s) => ({ id: s.form, name: dex.species.get(s.form).name, nick: s.name })); }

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
    if (battle.ended) return { ended: true, won: battle.winner === 'You', tie: !battle.winner, turn: battle.turn };
    const side = battle.p1;
    const raw = side.activeRequest;
    const team = side.pokemon.map((p, i) => ({
      index: i, name: p.name, species: p.species.name, sprite: p.species.id, item: p.item ? dex.items.get(p.item).name : null, level: p.level, hp: p.hp, maxhp: p.maxhp, status: p.status,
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
              if (!dex.getImmunity(move, target)) return 0;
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
  const species = dex.species.get(details.split(',')[0]);
  return { name: species.name, base: species.baseSpecies, id: species.id, types: species.types, height: species.heightm };
}
