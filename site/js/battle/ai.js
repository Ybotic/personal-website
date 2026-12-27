// The opposing trainer. Works for either side, so it can also predict you.
//
//   easy    each Pokémon picks for itself, often at random
//   normal  scores every pair of actions together: damage, knockouts, support
//   hard    takes the best pairs, plays each one out in copies of the real
//           battle against your likeliest replies, and keeps the best outcome
//
// It never sees the actions you have chosen, only the state of the field.

import { Dex, State } from '../../vendor/showdown.min.js';

const ABSORBS = {
  voltabsorb: 'Electric', lightningrod: 'Electric', motordrive: 'Electric', waterabsorb: 'Water', stormdrain: 'Water',
  dryskin: 'Water', flashfire: 'Fire', wellbakedbody: 'Fire', sapsipper: 'Grass', eartheater: 'Ground',
};
const SPREAD = new Set(['allAdjacent', 'allAdjacentFoes']);
const AIMED = new Set(['normal', 'any', 'adjacentFoe']);
const HELPS_ALLY = new Set(['healpulse', 'pollenpuff', 'floralhealing', 'coaching', 'decorate']);

export function snapshot(battle) {
  const state = State.serializeBattle(battle);
  state.log = [];
  state.inputLog = [];
  return JSON.stringify(state);
}

export function revive(json, seed) {
  const copy = State.deserializeBattle(json);
  copy.sentLogPos = 0;
  if (seed) copy.resetRNG(seed);
  copy.log = [];
  return copy;
}

const alive = (p) => p && !p.fainted && p.hp > 0;

/* ---------- Damage, from the simulator's own formula ---------- */

export function prepareMove(battle, source, target, id) {
  const move = battle.dex.getActiveMove(id);
  battle.setActiveMove(move, source, target);
  battle.singleEvent('ModifyType', move, null, source, target, move, move);
  battle.runEvent('ModifyType', source, target, move, move);
  battle.singleEvent('ModifyMove', move, null, source, target, move, move);
  battle.runEvent('ModifyMove', source, target, move, move);
  return move;
}

// Expected damage in HP. `battle` must be a throwaway copy.
export function expectedDamage(battle, source, target, id, spread) {
  const base = battle.dex.moves.get(id);
  if (base.category === 'Status' || !alive(source) || !alive(target)) return 0;
  const roll = battle.randomizer;
  const chance = battle.randomChance;
  try {
    battle.randomizer = (d) => battle.trunc(battle.trunc(d * 92) / 100);
    battle.randomChance = () => false; // no lucky crits
    const move = prepareMove(battle, source, target, id);
    if (ABSORBS[target.ability] === move.type && !move.ignoreAbility) return 0;
    if (target.ability === 'soundproof' && move.flags.sound) return 0;
    if (target.ability === 'bulletproof' && move.flags.bullet) return 0;
    if (target.ability === 'armortail' || target.ability === 'queenlymajesty' || target.ability === 'dazzling' || battle.field.isTerrain('psychicterrain')) {
      if (move.priority > 0) return 0;
    }
    move.spreadHit = spread;
    let damage = battle.actions.getDamage(source, target, move, true);
    if (typeof damage !== 'number') return 0;
    if (Array.isArray(move.multihit)) damage *= source.ability === 'skilllink' ? 5 : 3.1;
    else if (move.multihit) damage *= move.multihit;
    if (id === 'fakeout' || id === 'firstimpression') damage *= source.activeMoveActions > 0 ? 0 : 1;
    if (id === 'suckerpunch' || id === 'thunderclap') damage *= 0.7;
    if (id === 'focuspunch') damage *= 0.3;
    if (id === 'dreameater' && target.status !== 'slp') return 0;
    if (move.flags.charge && !source.hasItem('powerherb') && !source.volatiles[id]) {
      const weather = source.effectiveWeather();
      const instant = (id.startsWith('solar') && weather === 'sunnyday') || (id === 'electroshot' && weather === 'raindance');
      if (!instant) damage *= 0.5;
    }
    if (move.flags.recharge) damage *= 0.75;
    const accuracy = move.accuracy === true ? 1 : Math.min(1, move.accuracy / 100);
    return damage * accuracy;
  } catch {
    return 0; // an unusual move that needs more context; the lookahead covers it
  } finally {
    battle.randomizer = roll;
    battle.randomChance = chance;
  }
}

/* ---------- What could this Pokémon do? ---------- */

function reserves(side) {
  return side.pokemon.map((p, i) => ({ p, i })).filter(({ p, i }) => i >= side.active.length && alive(p));
}

function actionsFor(battle, side, slot) {
  const request = side.activeRequest;
  const active = request?.active?.[slot];
  const pokemon = side.active[slot];
  if (!active || !alive(pokemon)) return [{ choice: 'pass', kind: 'pass' }];

  const list = [];
  const foes = side.foe.active;
  active.moves.forEach((m, n) => {
    if (m.disabled) return;
    const id = m.id;
    const mega = active.canMegaEvo ? ' mega' : '';
    const add = (target, suffix) => list.push({ choice: `move ${n + 1}${suffix}${mega}`, kind: 'move', id, target, slot });
    if (AIMED.has(m.target)) {
      foes.forEach((foe, k) => { if (alive(foe)) add({ foe: k }, ` ${k + 1}`); });
      const ally = side.active[1 - slot];
      if (alive(ally) && HELPS_ALLY.has(id)) add({ ally: true }, ` -${2 - slot}`);
      if (!foes.some(alive)) add({ foe: 0 }, ' 1');
    } else if (m.target === 'adjacentAlly') {
      if (alive(side.active[1 - slot])) add({ ally: true }, ` -${2 - slot}`);
    } else if (m.target === 'adjacentAllyOrSelf') {
      add({ self: true }, ` -${slot + 1}`);
      if (alive(side.active[1 - slot])) add({ ally: true }, ` -${2 - slot}`);
    } else {
      add({}, '');
    }
  });
  if (!active.trapped) for (const { p, i } of reserves(side)) list.push({ choice: `switch ${i + 1}`, kind: 'switch', to: i, pokemon: p, slot });
  return list.length ? list : [{ choice: 'default', kind: 'pass' }];
}

/* ---------- Scoring ---------- */

const speed = (battle, p) => p.getStat('spe') * (battle.field.getPseudoWeather('trickroom') ? -1 : 1);

// The most damage `foes` could do to `target` with one attack each, as a share of its HP
function threatTo(battle, target, foes) {
  let total = 0;
  for (const foe of foes) {
    if (!alive(foe) || foe.status === 'slp' || foe.status === 'frz') continue;
    total += Math.max(0, ...foe.moveSlots.map((m) => expectedDamage(battle, foe, target, m.id, SPREAD.has(battle.dex.moves.get(m.id).target))));
  }
  return total / Math.max(1, target.hp);
}

function supportValue(battle, side, slot, action, threat) {
  const me = side.active[slot];
  const ally = side.active[1 - slot];
  const move = battle.dex.moves.get(action.id);
  const target = action.target.foe !== undefined ? side.foe.active[action.target.foe] : null;
  const foes = side.foe.active.filter(alive);
  const health = me.hp / me.maxhp;
  const accuracy = move.accuracy === true ? 1 : move.accuracy / 100;

  if (move.stallingMove) {
    if (me.volatiles.stall) return -25;
    return Math.min(1.2, threat[slot]) * 26 - 8 + (me.status === 'tox' ? -6 : 0);
  }
  if (move.status && target) {
    if (target.status || !target.runStatusImmunity(move.status) || (move.flags.powder && target.hasType('Grass')) || target.hasItem('safetygoggles')) return -20;
    if (!target.runImmunity(move) && move.id === 'thunderwave') return -20;
    if (battle.field.isTerrain('mistyterrain') || (battle.field.isTerrain('electricterrain') && move.status === 'slp')) return -20;
    const physical = target.storedStats.atk > target.storedStats.spa;
    const worth = { slp: 42, par: speed(battle, target) > speed(battle, me) ? 26 : 14, brn: physical ? 28 : 13, tox: 22, psn: 14, frz: 40 }[move.status] ?? 10;
    return worth * accuracy * (0.4 + 0.6 * target.hp / target.maxhp);
  }
  if (move.id === 'followme' || move.id === 'ragepowder') return alive(ally) ? Math.min(1.3, threat[1 - slot]) * 24 - 6 : -25;
  if (move.id === 'helpinghand') return alive(ally) ? 9 : -25; // its real worth is added with the ally's damage
  if (move.id === 'tailwind') return side.sideConditions.tailwind ? -25 : 30;
  if (move.id === 'trickroom') {
    const sum = (list) => list.filter(alive).reduce((t, p) => t + p.getStat('spe'), 0) / Math.max(1, list.filter(alive).length);
    const slower = sum(side.active) < sum(side.foe.active);
    return slower !== !!battle.field.getPseudoWeather('trickroom') ? 30 : -25;
  }
  if (move.sideCondition && move.target === 'allySide') return side.sideConditions[move.sideCondition] ? -25 : 20;
  if (move.sideCondition) return side.foe.sideConditions[move.sideCondition] ? -15 : 5 + reserves(side.foe).length * 4;
  if (move.weather) return battle.field.isWeather(move.weather.toLowerCase()) ? -25 : 12;
  if (move.terrain) return battle.field.isTerrain(move.terrain) ? -25 : 12;
  if (move.heal || ['wish', 'rest', 'synthesis', 'moonlight', 'morningsun', 'strengthsap'].includes(move.id)) {
    const hurt = action.target.ally ? ally : me;
    return (1 - hurt.hp / hurt.maxhp) * 62 - 14;
  }
  const boosts = move.boosts ?? move.self?.boosts;
  if (boosts && (move.target === 'self' || move.target === 'adjacentAllyOrSelf' || move.target === 'allies')) {
    const gain = Object.entries(boosts).reduce((t, [stat, n]) => t + Math.min(n, 6 - me.boosts[stat]) * (stat === 'evasion' ? 5 : 9), 0);
    return gain * health * Math.max(0, 1.15 - threat[slot]) * (reserves(side.foe).length + foes.length > 1 ? 1 : 0.5);
  }
  if (boosts) return Object.values(boosts).reduce((t, n) => t - n * 7, 0) * accuracy + (move.selfSwitch && reserves(side).length ? 8 : 0);
  if (move.id === 'taunt' || move.id === 'encore') return target?.volatiles[move.id] ? -20 : move.id === 'encore' && !target?.lastMove ? -15 : 13;
  if (move.volatileStatus === 'substitute') return health > 0.4 ? 9 : -20;
  if (move.volatileStatus === 'confusion') return 14 * accuracy;
  return 3;
}

function score(battle, side) {
  const foes = side.foe.active;
  const threat = side.active.map((p) => (alive(p) ? threatTo(battle, p, foes) : 0));
  const options = side.active.map((_, slot) => actionsFor(battle, side, slot));

  options.forEach((list, slot) => {
    const me = side.active[slot];
    for (const a of list) {
      a.value = 0;
      a.damage = [0, 0];
      a.hurtsAlly = 0;
      if (a.kind === 'move') {
        const move = battle.dex.moves.get(a.id);
        const spread = SPREAD.has(move.target);
        if (move.category === 'Status' || (a.target.ally && HELPS_ALLY.has(a.id))) {
          a.value = a.id === 'pollenpuff' ? (1 - side.active[1 - slot].hp / side.active[1 - slot].maxhp) * 60 - 14 : supportValue(battle, side, slot, a, threat);
        } else {
          const count = foes.filter(alive).length + (move.target === 'allAdjacent' && alive(side.active[1 - slot]) ? 1 : 0);
          foes.forEach((foe, k) => {
            if (alive(foe) && (spread || a.target.foe === k || move.target === 'randomNormal' || move.target === 'scripted')) {
              a.damage[k] = expectedDamage(battle, me, foe, a.id, spread && count > 1) * (move.target === 'randomNormal' ? 0.5 : 1);
            }
          });
          const ally = side.active[1 - slot];
          if (move.target === 'allAdjacent' && alive(ally)) a.hurtsAlly = expectedDamage(battle, me, ally, a.id, count > 1) / ally.maxhp;
          if (move.selfdestruct) a.value -= 45 * (me.hp / me.maxhp) + 10;
          if (move.recoil) a.value -= 4;
          if (a.id === 'fakeout' && me.activeMoveActions === 0) a.value += 20;
          for (const s of move.secondaries ?? []) {
            const odds = (s.chance ?? 100) / 100;
            if (s.boosts?.spe) a.value += 8 * odds * (spread ? 2 : 1);
            else if (s.status || s.volatileStatus) a.value += 10 * odds;
          }
          if (move.selfSwitch && reserves(side).length) a.value += 5 + Math.min(1, threat[slot]) * 8;
          if (move.drain) a.value += (1 - me.hp / me.maxhp) * 10;
          a.fast = move.priority > 0 || foes.every((f, k) => !a.damage[k] || !alive(f) || speed(battle, me) > speed(battle, f));
        }
      } else if (a.kind === 'switch') {
        const now = Math.min(1.5, threat[slot]);
        const later = Math.min(1.5, threatTo(battle, a.pokemon, foes));
        const best = Math.max(0, ...list.filter((o) => o.kind === 'move').flatMap((o) => o.damage.map((d, k) => (alive(foes[k]) ? d / foes[k].maxhp : 0))));
        const drops = Object.values(me.boosts).reduce((t, n) => t + n, 0);
        a.value = (now - later) * 34 - 24 - best * 22 - drops * 4 + (me.volatiles.perishsong || me.status === 'tox' ? 14 : 0);
        if (a.pokemon.ability === 'intimidate') a.value += 10;
      }
    }
  });
  return { options, threat };
}

// Two actions as one plan: shared targets, no wasted hits, no clashes
function plans(battle, side) {
  const { options, threat } = score(battle, side);
  const foes = side.foe.active;
  const list = [];
  for (const a of options[0]) {
    for (const b of options[1] ?? [{ choice: '', kind: 'pass', value: 0, damage: [0, 0] }]) {
      if (a.kind === 'switch' && b.kind === 'switch' && a.to === b.to) continue;
      if (a.choice.endsWith('mega') && b.choice.endsWith('mega')) continue;
      let value = (a.value ?? 0) + (b.value ?? 0);
      const boost = [a.id === 'helpinghand' && b.kind === 'move' ? 1.5 : 1, b.id === 'helpinghand' && a.kind === 'move' ? 1.5 : 1];
      foes.forEach((foe, k) => {
        if (!alive(foe)) return;
        const hits = [(a.damage?.[k] ?? 0) * boost[1], (b.damage?.[k] ?? 0) * boost[0]];
        const total = hits[0] + hits[1];
        value += Math.min(total, foe.hp) / foe.maxhp * 100;
        if (total >= foe.hp) {
          value += 42;
          // Removing it before it moves is better still
          if ((hits[0] >= foe.hp && a.fast) || (hits[1] >= foe.hp && b.fast)) value += 16;
          if (hits[0] >= foe.hp && hits[1] >= foe.hp) value -= 12; // overkill
        }
      });
      if (a.id === 'fakeout' && b.id === 'fakeout' && a.target.foe === b.target.foe) value -= 22;
      if (a.id === b.id && a.kind === 'move' && battle.dex.moves.get(a.id).category === 'Status' && a.id !== 'protect' && a.target.foe === b.target?.foe) value -= 40;
      // Hitting your own partner is fine if the partner is protecting itself
      const guards = (x) => x.kind === 'move' && battle.dex.moves.get(x.id).stallingMove;
      if (a.hurtsAlly && !guards(b)) value -= a.hurtsAlly * 85 + (a.hurtsAlly * side.active[1].maxhp >= side.active[1].hp ? 45 : 0);
      if (b.hurtsAlly && !guards(a)) value -= b.hurtsAlly * 85 + (b.hurtsAlly * side.active[0].maxhp >= side.active[0].hp ? 45 : 0);
      if (guards(a) && guards(b)) value -= 22;
      if (a.kind === 'switch' && b.kind === 'switch') value -= 14;
      list.push({ choice: [a.choice, b.choice].filter(Boolean).join(', '), value });
    }
  }
  return { list: list.sort((x, y) => y.value - x.value), threat, options };
}

/* ---------- Lookahead ---------- */

function worth(battle, side) {
  if (battle.ended) return battle.winner === side.name ? 1000 : battle.winner ? -1000 : 0;
  const total = (s) => {
    let sum = 0;
    for (const p of s.pokemon) {
      if (!alive(p)) continue;
      sum += 45 + 100 * (p.hp / p.maxhp);
      sum -= { slp: 26, frz: 30, par: 14, brn: p.storedStats.atk > p.storedStats.spa ? 18 : 9, tox: 14, psn: 8 }[p.status] ?? 0;
      if (p.isActive) for (const [stat, n] of Object.entries(p.boosts)) sum += n * (stat === 'spe' || stat === 'atk' || stat === 'spa' ? 7 : 4);
      if (p.isActive && p.volatiles.confusion) sum -= 8;
    }
    if (s.sideConditions.tailwind) sum += 12;
    for (const c of ['reflect', 'lightscreen', 'auroraveil']) if (s.sideConditions[c]) sum += 11;
    for (const c of ['stealthrock', 'spikes', 'stickyweb', 'toxicspikes']) if (s.sideConditions[c]) sum -= 7;
    return sum;
  };
  return total(side) - total(side.foe);
}

function lookAhead(json, id, mine, theirs, random) {
  const foeId = id === 'p1' ? 'p2' : 'p1';
  const top = theirs[0].value;
  const replies = theirs.slice(0, 5).map((r) => ({ ...r, weight: Math.exp((r.value - top) / 28) }));
  const sum = replies.reduce((t, r) => t + r.weight, 0);
  let best = null;
  for (const plan of mine.slice(0, 14)) {
    let mean = 0;
    let worst = Infinity;
    for (const reply of replies) {
      let value = 0;
      const rolls = 2;
      for (let n = 0; n < rolls; n++) {
        const copy = revive(json, [1, 2, 3, 4].map(() => Math.floor(random() * 65536)));
        if (!copy.choose(id, plan.choice) || !copy[foeId].isChoiceDone() && !copy.choose(foeId, reply.choice)) { value = -500; break; }
        for (let guard = 0; copy.requestState === 'switch' && guard < 4; guard++) {
          for (const s of copy.sides) if (!s.isChoiceDone()) copy.choose(s.id, 'default');
        }
        value += worth(copy, copy[id]) / rolls;
      }
      mean += value * reply.weight / sum;
      worst = Math.min(worst, value);
    }
    const value = mean * 0.8 + worst * 0.2 + plan.value * 0.12;
    if (!best || value > best.value) best = { choice: plan.choice, value };
  }
  return best.choice;
}

/* ---------- Decisions ---------- */

function replacements(battle, side, level, random) {
  const slots = side.activeRequest.forceSwitch;
  const bench = reserves(side);
  const foes = side.foe.active;
  const ranked = bench.map(({ p, i }) => {
    let value = random() * (level === 'easy' ? 200 : 6);
    if (level !== 'easy') {
      value -= Math.min(1.5, threatTo(battle, p, foes)) * 40;
      value += Math.max(0, ...p.moveSlots.flatMap((m) => foes.filter(alive).map((f) => Math.min(1.2, expectedDamage(battle, p, f, m.id, false) / f.hp)))) * 50;
    }
    return { i, value };
  }).sort((x, y) => y.value - x.value);
  return slots.map((must) => {
    const next = must && ranked.shift();
    return next ? `switch ${next.i + 1}` : 'pass';
  }).join(', ');
}

export function decide(battle, id, level, random = Math.random) {
  const request = battle[id].activeRequest;
  if (!request || request.wait) return null;
  const json = snapshot(battle);
  const copy = revive(json); // scoring runs events, so it must not touch the real battle
  const side = copy[id];
  if (request.forceSwitch) return replacements(copy, side, level, random);

  if (level === 'easy') {
    const { options } = plans(copy, side);
    const picked = options.map((list) => {
      const moves = list.filter((a) => a.kind === 'move');
      if (!moves.length) return list[0];
      if (random() < 0.45) return moves[Math.floor(random() * moves.length)];
      return moves.reduce((x, y) => (y.damage[0] + y.damage[1] > x.damage[0] + x.damage[1] ? y : x));
    });
    return picked.map((a) => a.choice).join(', ');
  }

  const mine = plans(copy, side).list;
  if (level === 'normal' || mine.length < 2) {
    const close = mine.filter((p) => p.value > mine[0].value - 6);
    return close[Math.floor(random() * close.length)].choice;
  }
  const mirror = revive(json);
  const theirs = plans(mirror, mirror[id].foe).list;
  return lookAhead(json, id, mine, theirs, random);
}
