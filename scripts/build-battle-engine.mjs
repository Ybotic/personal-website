// Rebuilds site/vendor/showdown.min.js: Pokémon Showdown's battle simulator,
// team validator and battle text, with the Pokémon Champions rules and without
// the older generations.
//   npm i --no-save @pkmn/sim@0.11.3 @pkmn/mods@0.11.3 @pkmn/data@0.11.3 @pkmn/client@0.7.5 @pkmn/protocol@0.7.5 @pkmn/view@0.7.5
//   bun scripts/build-battle-engine.mjs
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OUT = new URL('../site/vendor/showdown.min.js', import.meta.url).pathname;
const entry = `
  export { Battle, Dex, State, TeamValidator, toID } from '@pkmn/sim';
  export * as champions from '@pkmn/mods/champions';
  export { Generations } from '@pkmn/data';
  export { Battle as Tracker } from '@pkmn/client';
  export { Protocol } from '@pkmn/protocol';
  export { LogFormatter } from '@pkmn/view';
`;
const empty = (names) => names.map((n) => `export const ${n} = {};`).join('\n');

const trim = {
  name: 'current-generation-only',
  setup(build) {
    build.onResolve({ filter: /^entry$/ }, () => ({ path: 'entry', namespace: 'virtual' }));
    build.onLoad({ filter: /.*/, namespace: 'virtual' }, () => ({ contents: entry, loader: 'js', resolveDir: resolve('.') }));
    // Older generations' rules
    build.onLoad({ filter: /@pkmn\/sim\/build\/esm\/data\/mods\/.*\.mjs$/ }, () => ({
      contents: empty(['Abilities', 'Conditions', 'FormatsData', 'Items', 'Learnsets', 'Legality', 'Moves', 'Natures', 'Pokedex', 'Rulesets', 'Scripts', 'TypeChart']),
      loader: 'js',
    }));
    // Who learned what in the older games; Champions brings its own list
    build.onLoad({ filter: /@pkmn\/sim\/build\/esm\/data\/learnsets\.mjs$/ }, () => ({ contents: empty(['Learnsets']), loader: 'js' }));
    build.onLoad({ filter: /@pkmn\/sim\/build\/esm\/data\/legality\.mjs$/ }, () => ({ contents: empty(['Legality']), loader: 'js' }));
    build.onLoad({ filter: /@pkmn\/sim\/build\/esm\/data\/pokemongo\.mjs$/ }, () => ({ contents: empty(['PokemonGoData']), loader: 'js' }));
  },
};

// Names are kept: the simulator copies battles by class name (used by the opponent's lookahead)
const result = await Bun.build({ entrypoints: ['entry'], plugins: [trim], minify: { whitespace: true, syntax: true, identifiers: false }, target: 'browser', format: 'esm' });
if (!result.success) throw new AggregateError(result.logs);
const code = await result.outputs[0].text();
writeFileSync(OUT, `/*! Pokémon Showdown battle simulator (@pkmn/sim, mods, client, protocol, view)
   MIT License | Copyright 2011-2026 Guangcong Luo, Kirk Scheibelhut and contributors
   https://pokemonshowdown.com | https://github.com/pkmn/ps
   Built by scripts/build-battle-engine.mjs */
${code}`);
console.log(`${(code.length / 1e6).toFixed(2)} MB, ${(Bun.gzipSync(Buffer.from(code)).length / 1e3).toFixed(0)} kB gzipped`);
