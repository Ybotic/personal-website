// Writes the data behind the battle format in site/js/battle/format/:
//   legal.js   the official lists of eligible Pokémon and held items
//   meta.js    what strong players really use, for building opponents
//   art.js     which sprite file belongs to which Pokémon, plus
//              site/assets/pokemon/opponents/
//
//   npm i --no-save @pkmn/sim@0.11.3 @pkmn/mods@0.11.3
//   bun scripts/build-battle-data.mjs
//
// For a new regulation: change the four constants below, run this, then
// update site/js/battle/format/ruleset.js.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OFFICIAL = 'https://web-view.app.pokemonchampions.jp/battle/pages/events/rs179440087330payxlf/en';
const USAGE = 'https://www.smogon.com/stats/2026-11/chaos/gen9championsvgc2026regmc-1760.json';
// Allowed for the first time by this regulation, so not in last month's usage yet.
// Sets are from Pokémon Showdown's Champions doubles sets.
const NEWCOMERS = {
  Heatran: { usage: 9, abilities: { flashfire: 1 }, items: { leftovers: 5, shucaberry: 4, lifeorb: 3, airballoon: 3 }, moves: { heatwave: 9, earthpower: 9, protect: 8, flashcannon: 6 }, spreads: { 'Modest:32/0/0/32/2/0': 3, 'Modest:20/0/4/32/0/10': 3 }, mates: { rillaboom: 5, incineroar: 3, indeedeef: 3, raichumegay: 3, pelipper: 1, garchomp: 3 } },
  Regieleki: { usage: 5, abilities: { transistor: 1 }, items: { focussash: 4, magnet: 5, lifeorb: 4 }, moves: { thunderbolt: 9, electroweb: 9, protect: 7, voltswitch: 7 }, spreads: { 'Timid:2/0/0/32/0/32': 5 }, mates: { pelipper: 4, basculegion: 3, incineroar: 3, garchomp: 3, kingambit: 3 } },
  Regidrago: { usage: 5, abilities: { dragonsmaw: 1 }, items: { choicescarf: 5, choicespecs: 5, dragonfang: 4 }, moves: { dragonenergy: 9, dracometeor: 9, earthpower: 7, breakingswipe: 5 }, spreads: { 'Modest:2/0/0/32/0/32': 4, 'Timid:2/0/0/32/0/32': 4 }, mates: { indeedeef: 3, whimsicott: 5, incineroar: 4, kingambit: 4, rillaboom: 3 } },
  Terrakion: { usage: 3, abilities: { justified: 1 }, items: { focussash: 5, lifeorb: 3, choicescarf: 3 }, moves: { closecombat: 9, rockslide: 9, protect: 7, stoneedge: 5 }, spreads: { 'Jolly:2/32/0/0/0/32': 5 }, mates: { whimsicott: 5, rillaboom: 3, incineroar: 3 } },
  Latias: { usage: 3, abilities: { levitate: 1 }, items: { latiasite: 8, sitrusberry: 2, leftovers: 2 }, moves: { dracometeor: 8, mistball: 8, protect: 8, tailwind: 6, recover: 4 }, spreads: { 'Timid:32/0/2/8/0/24': 4, 'Modest:20/0/4/32/0/10': 3 }, mates: { kingambit: 5, incineroar: 4, heatran: 4, rillaboom: 3 } },
  Latios: { usage: 3, abilities: { levitate: 1 }, items: { latiosite: 6, lifeorb: 4, choicespecs: 2 }, moves: { dracometeor: 9, lusterpurge: 8, protect: 7, mysticalfire: 5, tailwind: 5 }, spreads: { 'Timid:2/0/0/32/0/32': 5 }, mates: { kingambit: 5, incineroar: 4, heatran: 3, rillaboom: 3 } },
  Flamigo: { usage: 2, abilities: { scrappy: 1 }, items: { focussash: 4, choicescarf: 3, sharpbeak: 3 }, moves: { bravebird: 9, closecombat: 9, protect: 6, tailwind: 5, uturn: 4 }, spreads: { 'Jolly:2/32/0/0/0/32': 5 }, mates: { kingambit: 3, garchomp: 3, incineroar: 3 } },
};
const OUT = new URL('../site/js/battle/format/', import.meta.url).pathname;
const SPECIES = 130; // how deep into the usage list to go

const { Dex, toID } = await import(resolve('node_modules/@pkmn/sim/build/esm/sim/index.mjs'));
const champions = await import(resolve('node_modules/@pkmn/mods/build/champions/index.mjs'));
const dex = Dex.mod('champions', champions);
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r; };
mkdirSync(OUT, { recursive: true });

/* ---------- Official lists ---------- */

const page = await (await get(`${OFFICIAL}/pokemon.html`)).text();
const listed = JSON.parse(page.match(/const pokemons = (\[.*?\]);const/)[1]);
// Official entries are "dex number-form number". Showdown names forms instead,
// so match them by name, with these spelled out.
const FORMS = {
  '0666-018': 'Vivillon-Fancy', '0670-005': 'Floette-Eternal', '0925-001': 'Maushold-Four', '0931-002': 'Squawkabilly-Yellow', '0658-001': 'Greninja-Bond',
  '0128-001': 'Tauros-Paldea-Combat', '0128-002': 'Tauros-Paldea-Blaze', '0128-003': 'Tauros-Paldea-Aqua', '0678-001': 'Meowstic-F', '0876-001': 'Indeedee-F', '0902-001': 'Basculegion-F',
  '0711-001': 'Gourgeist-Small', '0711-002': 'Gourgeist-Large', '0711-003': 'Gourgeist-Super', '0745-001': 'Lycanroc-Midnight', '0745-002': 'Lycanroc-Dusk', '0849-001': 'Toxtricity-Low-Key',
  '0978-001': 'Tatsugiri-Droopy', '0978-002': 'Tatsugiri-Stretchy',
};
const REGION = { Alolan: 'Alola', Galarian: 'Galar', Hisuian: 'Hisui' };
const pokemon = listed.map(([id, , name]) => {
  const base = name.replace(/ \(.*/, '').replace(/’/g, '\'');
  const region = REGION[/\((\w+) Form\)/.exec(name)?.[1]];
  const rotom = /\((\w+) Rotom\)/.exec(name)?.[1];
  const species = dex.species.get(FORMS[id] ?? (region ? `${base}-${region}` : rotom ? `${base}-${rotom}` : base));
  if (!species.exists || species.num !== +id.slice(0, 4)) throw new Error(`Cannot place ${id} ${name}`);
  return species.id;
});
const items = [...(await (await get(`${OFFICIAL}/item.html`)).text()).matchAll(/<p>・(.*?)<\/p>/g)].map((m) => {
  const item = dex.items.get(m[1].replace(/’/g, '\''));
  if (!item.exists) throw new Error(`Unknown item ${m[1]}`);
  return item.id;
});
const wrap = (list) => list.join(' ').replace(/(.{1,150})( |$)/g, '  $1\n');
writeFileSync(`${OUT}legal.js`, `// Built by scripts/build-battle-data.mjs from the official lists. Do not edit.
// ${OFFICIAL}/pokemon.html
// ${OFFICIAL}/item.html

export const POKEMON = \`
${wrap(pokemon)}\`.trim().split(/\\s+/);

export const ITEMS = \`
${wrap(items)}\`.trim().split(/\\s+/);
`);

/* ---------- Usage ---------- */

const usage = await (await get(USAGE)).json();
const allowed = new Set(pokemon);
const officialForm = { vivillon: 'vivillonfancy', maushold: 'mausholdfour' };
const top = (table, n, floor = 0.02) => {
  const list = Object.entries(table).map(([k, v]) => [k, v]).filter(([k]) => k && k !== 'nothing').sort((a, b) => b[1] - a[1]).slice(0, n);
  const max = list[0]?.[1] ?? 1;
  return Object.fromEntries(list.filter(([, v]) => v / max >= floor).map(([k, v]) => [k, Math.max(1, Math.round((v / max) * 100))]));
};
const meta = {};
const ranked = Object.entries(usage.data).sort((a, b) => b[1].usage - a[1].usage);
for (const [name, d] of ranked) {
  if (Object.keys(meta).length >= SPECIES) break;
  const species = dex.species.get(name);
  const base = dex.species.get(species.isMega ? species.baseSpecies : name);
  const brought = officialForm[base.id] ?? base.id;
  if (!allowed.has(brought)) continue;
  const itemList = Object.fromEntries(Object.entries(d.Items).filter(([i]) => items.includes(i)));
  meta[species.id] = {
    bring: dex.species.get(brought).name, usage: +(d.usage * 100).toFixed(2),
    abilities: top(d.Abilities, 3, 0.05), items: top(itemList, 8, 0.03), moves: top(d.Moves, 12, 0.04), spreads: top(d.Spreads, 5, 0.1),
    mates: top(Object.fromEntries(Object.entries(d.Teammates).map(([k, v]) => [toID(k), v])), 24),
  };
}
for (const [name, d] of Object.entries(NEWCOMERS)) meta[toID(name)] = { bring: name, ...d };
writeFileSync(`${OUT}meta.js`, `// Built by scripts/build-battle-data.mjs. Do not edit.
// Usage among top-rated players in Pokémon Showdown's Champions VGC ladder
// (${usage.info['number of battles'].toLocaleString('en')} battles), plus the newcomers of this regulation.
// Source: ${USAGE}
// Numbers are relative weights. Spreads are Nature:HP/Atk/Def/SpA/SpD/Spe in Stat Points.

export const META = {
${Object.entries(meta).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}
};
`);

/* ---------- Sprites ---------- */

// WebGL may only use images whose host allows it, which jsDelivr's copy of the
// PokeAPI sprites does. Files there are numbered.
const CDN = 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/other/showdown';
const all = (await (await get('https://pokeapi.co/api/v2/pokemon/?limit=3000')).json()).results;
const numbers = new Map(all.map((p) => [toID(p.name), +p.url.split('/').at(-2)]));
const ALIAS = {
  basculegion: 'basculegionmale', basculegionf: 'basculegionfemale', indeedee: 'indeedeemale', indeedeef: 'indeedeefemale', meowstic: 'meowsticmale', meowsticf: 'meowsticfemale',
  lycanroc: 'lycanrocmidday', aegislash: 'aegislashshield', maushold: 'mausholdfamilyoffour', mausholdfour: 'mausholdfamilyoffour', palafin: 'palafinzero', mimikyu: 'mimikyudisguised', toxtricity: 'toxtricityamped',
  gourgeist: 'gourgeistaverage', vivillonfancy: '666-fancy', morpeko: 'morpekofullbelly', squawkabilly: 'squawkabillygreenplumage', pyroar: 'pyroarmale', tatsugiri: 'tatsugiricurly', aegislashblade: 'aegislashblade', morpekohangry: 'morpekohangry',
  palafinhero: 'palafinhero', mimikyubusted: 'mimikyubusted',
};
const shown = new Set();
for (const id of Object.keys(meta)) {
  const s = dex.species.get(id);
  shown.add(dex.species.get(meta[id].bring).id);
  shown.add(s.id);
  for (const forme of dex.species.get(meta[id].bring).otherFormes ?? []) {
    const f = dex.species.get(forme);
    if (f.battleOnly && !f.isNonstandard) shown.add(f.id);
  }
}
const art = {};
const missing = [];
const queue = [...shown];
await Promise.all(Array.from({ length: 12 }, async () => {
  while (queue.length) {
    const id = queue.pop();
    const alias = ALIAS[id];
    const n = alias && /^\d/.test(alias) ? alias : numbers.get(alias ?? id) ?? numbers.get(id);
    const ok = n && (await fetch(`${CDN}/${n}.gif`, { method: 'HEAD' })).ok;
    if (ok) art[id] = n; else missing.push(id);
  }
}));
// The newest Mega Evolutions aren't in that collection yet. Showdown has them
// but doesn't allow WebGL use from its server, so keep copies here.
const KEEP = new URL('../site/assets/pokemon/opponents/', import.meta.url).pathname;
mkdirSync(KEEP, { recursive: true });
const still = [];
for (const id of missing) {
  const s = dex.species.get(id);
  const file = `${toID(s.baseSpecies)}${s.forme ? `-${toID(s.forme)}` : ''}`;
  const data = Buffer.from(await (await get(`https://play.pokemonshowdown.com/sprites/ani/${file}.gif`)).arrayBuffer());
  if (data.length < 700_000) { writeFileSync(`${KEEP}${id}.gif`, data); art[id] = 'own'; } else { art[id] = `still-${numbers.get(id)}`; still.push(id); }
}
writeFileSync(`${OUT}art.js`, `// Built by scripts/build-battle-data.mjs. Do not edit.
// Sprite numbers on ${CDN}
// "own": in site/assets/pokemon/opponents. "still-": a still image from the same collection.

export const ART = ${JSON.stringify(Object.fromEntries(Object.entries(art).sort()))};
`);
console.log(`${pokemon.length} Pokémon, ${items.length} items, ${Object.keys(meta).length} in the opponent pool, ${Object.keys(art).length} sprites`);
console.log('Kept here:', missing.join(' ') || 'none', '| too large, using a still:', still.join(' ') || 'none');
