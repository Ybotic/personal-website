// Where each Pokémon's animated sprite lives. Your six and the newest Mega
// Evolutions are on this site; the rest come from the PokeAPI collection,
// from a host that lets WebGL use them (format/art.js).

import { ART } from './format/art.js';

const REPO = 'sprites@master/sprites/pokemon/other';
const CDN = `https://cdn.jsdelivr.net/gh/PokeAPI/${REPO}`;
const SPARE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other';

const MINE = {
  gengar: ['gengar', 'gengar'], gengarmega: ['gengar-mega', 'gengar-mega'], archaludon: ['archaludon', 'archaludon'], vivillon: ['vivillon', 'vivillon'],
  vivillonfancy: ['vivillon-fancy', 'vivillon-fancy'], incineroar: ['incineroar', 'incineroar'], rillaboom: ['rillaboom', 'rillaboom'], politoed: ['politoed', 'politoed'],
};

// Every place worth trying, best first
export function spriteUrls(id, back = false) {
  if (MINE[id]) return [`assets/pokemon/${back ? 'back/' : ''}${MINE[id][+back]}.gif`];
  const n = ART[id] ?? ART[id.replace(/mega[xyz]?$/, '')];
  if (n === 'own') return [`assets/pokemon/opponents/${id}.gif`];
  if (String(n).startsWith('still-')) return [CDN, SPARE].map((host) => `${host}/home/${n.slice(6)}.png`);
  const side = back ? 'back/' : '';
  return [`${CDN}/showdown/${side}${n}.gif`, `${SPARE}/showdown/${side}${n}.gif`, `${CDN}/home/${String(n).split('-')[0]}.png`];
}

// A single picture, for small icons
export const icon = (id) => spriteUrls(id)[0];

// Fetch ahead of time, but never hold the battle up for long
export function preload(ids) {
  const load = ([id, back]) => fetch(spriteUrls(id, back)[0]).then((r) => r.arrayBuffer()).catch(() => {});
  return Promise.race([Promise.all(ids.map(load)), new Promise((r) => { setTimeout(r, 6000); })]);
}
