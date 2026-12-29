// Builds the opposing trainer's six, the way strong players do: start from a
// Pokémon people really use, add partners it is really used with, and give
// each one a real set. Every team is then checked by format/legality.js.
// Once both sides have seen each other's six, bring() picks their four.

import { toID } from '../../vendor/showdown.min.js';
import { META } from './format/meta.js';
import { RULESET } from './format/ruleset.js';
import { dex, teamProblems } from './format/legality.js';

// Illusion disguises who is on the field, which this interface can't show
const SKIP = new Set(['zoroark', 'zoroarkhisui', 'ditto']);

const SPEED = new Set(['tailwind', 'trickroom', 'icywind', 'electroweb', 'thunderwave', 'scaryface']);
const SUPPORT = new Set(['fakeout', 'followme', 'ragepowder', 'helpinghand', 'partingshot', 'taunt', 'willowisp', 'lightscreen', 'reflect', 'auroraveil', 'sleeppowder', 'spore', 'encore', 'snarl', 'coaching', 'pollenpuff']);
const LOCKING = new Set(['choiceband', 'choicespecs', 'choicescarf']);
const WEATHER = { drought: 'sun', drizzle: 'rain', sandstream: 'sand', snowwarning: 'snow' };
const LIKES = { sun: ['chlorophyll', 'solarpower', 'protosynthesis'], rain: ['swiftswim', 'raindish', 'hydration'], sand: ['sandrush', 'sandforce', 'sandveil'], snow: ['slushrush', 'snowcloak', 'icebody'] };

function weighted(entries, random, power = 1) {
  const list = entries.filter(([, w]) => w > 0).map(([k, w]) => [k, w ** power]);
  let at = random() * list.reduce((t, [, w]) => t + w, 0);
  for (const [k, w] of list) if ((at -= w) <= 0) return k;
  return list.at(-1)?.[0];
}

const damaging = (id) => dex.moves.get(id).category !== 'Status';

function buildSet(id, taken, random) {
  const data = META[id];
  const species = dex.species.get(data.bring);
  const form = dex.species.get(id);
  const stone = form.isMega && Object.keys(data.items).find((i) => dex.items.get(i).megaStone);
  const item = stone || weighted(Object.entries(data.items).filter(([i]) => !taken.has(i) && !dex.items.get(i).megaStone), random, 1.4);
  if (!item || taken.has(item)) return null;

  const ability = weighted(Object.entries(data.abilities), random, 1.6);
  const [nature, points] = weighted(Object.entries(data.spreads), random).split(':');
  const [hp, atk, def, spa, spd, spe] = points.split('/').map(Number);

  // Likely moves first, but always something that hurts, and nothing the item forbids
  const pool = Object.entries(data.moves).filter(([m]) => {
    if (item === 'assaultvest') return damaging(m);
    if (LOCKING.has(item)) return damaging(m) || m === 'trick' || m === 'switcheroo';
    return true;
  });
  const moves = [];
  while (moves.length < RULESET.moves && pool.length) {
    const m = weighted(pool, random, 2.2);
    pool.splice(pool.findIndex(([k]) => k === m), 1);
    moves.push(m);
  }
  const strong = (m) => damaging(m) && dex.moves.get(m).basePower !== 0;
  if (!moves.some(strong)) {
    const best = Object.keys(data.moves).find(strong);
    if (best) moves[moves.length - 1] = best;
  }

  return {
    name: species.baseSpecies, species: species.name, item: dex.items.get(item).name, ability: dex.abilities.get(ability).name, nature,
    moves: moves.map((m) => dex.moves.get(m).name), level: RULESET.level, gender: species.gender || '', shiny: false,
    evs: { hp, atk, def, spa, spd, spe }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, form: id,
  };
}

// How well does a team hang together?
function quality(team) {
  const forms = team.map((s) => dex.species.get(s.form));
  const types = forms.flatMap((f) => f.types);
  const moves = team.map((s) => s.moves.map(toID));
  const all = new Set(moves.flat());
  const abilities = team.map((s) => toID(s.ability)).concat(forms.map((f) => toID(f.abilities[0])));
  let value = new Set(types).size * 3 - (types.length - new Set(types).size) * 5;

  // A type that hits most of the team hard is a hole
  const most = Math.ceil(team.length * 0.65);
  for (const type of dex.types.names()) {
    const weak = forms.filter((f) => dex.getImmunity(type, f) && dex.getEffectiveness(type, f) > 0).length;
    const safe = forms.filter((f) => !dex.getImmunity(type, f) || dex.getEffectiveness(type, f) < 0).length;
    if (weak >= most) value -= 12; else if (weak === most - 1 && !safe) value -= 4;
  }
  const kinds = forms.map((f, i) => (team[i].evs.atk >= team[i].evs.spa && f.baseStats.atk > f.baseStats.spa ? 'physical' : 'special'));
  if (new Set(kinds).size === 2) value += 8;
  if ([...all].some((m) => SPEED.has(m))) value += 7;
  value += Math.min(3, moves.filter((list) => list.some((m) => SUPPORT.has(m))).length) * 3;
  value += Math.min(3, moves.filter((list) => list.includes('protect')).length) * 2;
  value += new Set([...all].filter(damaging).map((m) => dex.moves.get(m).type)).size;
  for (const [setter, weather] of Object.entries(WEATHER)) {
    if (abilities.includes(setter) && abilities.some((a) => LIKES[weather].includes(a))) value += 9;
  }
  // A Seed does nothing without its terrain
  for (const [seed, surge] of [['grassyseed', 'grassysurge'], ['psychicseed', 'psychicsurge'], ['electricseed', 'electricsurge'], ['mistyseed', 'mistysurge']]) {
    if (team.some((s) => toID(s.item) === seed) && !abilities.includes(surge)) value -= 40;
  }
  // Fast teams don't want Trick Room; slow teams do
  if (all.has('trickroom')) value += forms.filter((f) => f.baseStats.spe <= 60).length * 3 - 5;
  if (all.has('tailwind') && all.has('trickroom')) value -= 6;
  return value;
}

export function buildOpponent(avoid = [], random = Math.random) {
  const recent = new Set(avoid.map(toID));
  const ids = Object.keys(META).filter((id) => !SKIP.has(id) && !recent.has(id));
  let best = null;
  for (let tries = 0; tries < 60; tries++) {
    const team = [];
    const taken = new Set();
    while (team.length < RULESET.team) {
      const mega = team.some((s) => dex.items.get(s.item).megaStone);
      const nums = new Set(team.map((s) => dex.species.get(s.species).num));
      const options = ids.filter((id) => !nums.has(dex.species.get(id).num) && !(mega && dex.species.get(id).isMega)).map((id) => {
        // Popularity, softened so rarer Pokémon still turn up
        let weight = (META[id].usage + 0.5) ** 0.3;
        for (const s of team) weight *= 0.25 + ((META[s.form].mates[id] ?? 0) + (META[id].mates[s.form] ?? 0)) / 45;
        return [id, weight];
      });
      const set = buildSet(weighted(options, random), taken, random);
      if (!set) continue;
      taken.add(toID(set.item));
      team.push(set);
    }
    const value = quality(team) + random() * 14;
    if (best && value <= best.value) continue;
    if (teamProblems(team.map(({ form, ...set }) => set)).length) continue;
    best = { team, value };
  }
  if (!best) throw new Error(`No legal opposing team could be built for ${RULESET.name}`);
  return best.team;
}

/* ---------- Team preview: which four to bring ---------- */

const fours = (list) => list.flatMap((a, i) => list.slice(i + 1).flatMap((b, j) => list.slice(i + j + 2).flatMap((c, k) => list.slice(i + j + k + 3).map((d) => [a, b, c, d]))));

const hits = (type, target) => (dex.getImmunity(type, target) ? 2 ** dex.getEffectiveness(type, target) : 0);

// How a Pokémon of theirs fares against one of yours. It goes by what team
// preview shows, your species, and never by your moves, items or picks.
function matchup(set, rival) {
  const form = dex.species.get(set.form);
  const attack = Math.max(0, ...set.moves.map((m) => dex.moves.get(m)).filter((m) => m.category !== 'Status').map((m) => (
    Math.min(m.basePower || 60, 120) / 90 * (form.types.includes(m.type) ? 1.5 : 1) * hits(m.type, rival) * form.baseStats[m.category === 'Physical' ? 'atk' : 'spa'] / 100)));
  const danger = Math.max(...rival.types.map((t) => hits(t, form)));
  return Math.min(attack, 3) * 4 - danger * 3 + (form.baseStats.spe > rival.baseStats.spe ? 1.5 : 0);
}

// Easy brings any four. The others weigh every possible four against your six.
export function bring(six, rivals, level, random = Math.random) {
  const seen = rivals.map((name) => dex.species.get(name));
  const worth = new Map(six.map((s) => [s, seen.map((r) => matchup(s, r))]));
  const noise = level === 'easy' ? 1e6 : level === 'normal' ? 16 : 3;
  const options = fours(six).map((four) => {
    let value = quality(four) + random() * noise;
    // Two good answers to each of yours are worth more than one
    seen.forEach((_, i) => { const [first, second] = four.map((s) => worth.get(s)[i]).sort((a, b) => b - a); value += first + second * 0.5; });
    return { four, value };
  });
  return lead(options.reduce((a, b) => (b.value > a.value ? b : a)).four);
}

// Lead with the pair that does the most on turn one
function lead(team) {
  const opening = (s) => {
    const moves = s.moves.map(toID);
    return (moves.includes('fakeout') ? 3 : 0) + (moves.includes('tailwind') || moves.includes('trickroom') ? 3 : 0) + (moves.includes('followme') || moves.includes('ragepowder') ? 2 : 0)
      + (WEATHER[toID(s.ability)] || s.ability.endsWith('Surge') ? 2 : 0) + (s.ability === 'Intimidate' ? 1 : 0) + (dex.items.get(s.item).megaStone ? 1.5 : 0) + Math.random();
  };
  return [...team].sort((a, b) => opening(b) - opening(a));
}
