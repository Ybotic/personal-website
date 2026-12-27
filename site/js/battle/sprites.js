// Sprites. Your six are kept on this site; anyone else's come from Pokémon
// Showdown, animated if possible and as a still if not.

const HOST = 'https://play.pokemonshowdown.com/sprites';
const FRONT = new Set(['gengar', 'gengar-mega', 'archaludon', 'vivillon', 'incineroar', 'rillaboom', 'politoed']);

export const still = ({ id }) => `${HOST}/gen5/${id}.png`;

export function spriteFor(species, back, calm) {
  const { id } = species;
  if (calm) return `${HOST}/${back ? 'gen5-back' : 'gen5'}/${id}.png`;
  if (back && FRONT.has(id)) return `assets/pokemon/back/${id}.gif`;
  if (!back && id === 'gengar') return 'assets/pokemon/gengar.gif';
  return `${HOST}/${back ? 'ani-back' : 'ani'}/${id}.gif`;
}

export function onSpriteError(img, species, back) {
  const next = [`${HOST}/${back ? 'gen5-back' : 'gen5'}/${species.id}.png`, `${HOST}/${back ? 'gen5-back' : 'gen5'}/0.png`]
    .find((url) => !img.dataset.tried?.includes(url));
  if (!next) return;
  img.dataset.tried = `${img.dataset.tried ?? ''} ${next}`;
  img.src = next;
}

// Fetch ahead of time, but never hold the battle up for long
export function preload(list) {
  const load = (url) => new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = resolve;
    img.src = url;
  });
  return Promise.race([Promise.all(list.map(load)), new Promise((r) => { setTimeout(r, 5000); })]);
}
