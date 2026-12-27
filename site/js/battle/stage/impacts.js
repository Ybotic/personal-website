// What a hit looks like, for each type. `big` grows with the damage dealt.

import { rand, pick } from './clock.js';
import { V } from './shapes.js';

const TAU = Math.PI * 2;

export const IMPACTS = {
  Fire({ fx, at, floor, big, L, spray }) {
    spray(46, () => ({ life: rand(0.35, 0.8), size: rand(0.4, 1), grow: -0.4, colour: pick([L.main, L.hot, L.deep]), power: 1.8, shape: 'flame', drag: 2.5, gravity: -2 }), 5, 0.3);
    spray(22, () => ({ life: rand(0.8, 1.5), size: rand(0.05, 0.12), colour: L.hot, power: 3, drag: 0.8, gravity: 3 }), 7, 0.6);
    spray(12, () => ({ life: rand(0.8, 1.3), size: rand(0.8, 1.5), grow: 1.4, colour: '#1C1418', alpha: 0.5, shape: 'smoke', glow: false, gravity: -1.4, drag: 2 }), 2);
    fx.heat(at, 1.2, 0.8);
    fx.s.stain(floor, '#180B08', 1.5 * big, 4);
  },
  Water({ fx, floor, big, L, spray }) {
    spray(54, () => ({ life: rand(0.5, 0.95), size: rand(0.12, 0.34), colour: pick([L.main, L.hot, L.main]), power: 1.15, shape: 'drop', gravity: 13, drag: 0.3, follow: true, floor: true }), 6.5, 0.9);
    spray(12, () => ({ life: 0.5, size: rand(0.7, 1.3), grow: 1.5, colour: L.hot, alpha: 0.35, shape: 'smoke', drag: 3 }), 3);
    for (let i = 0; i < 3; i++) fx.after(i * 0.11, () => fx.s.ground(floor, L.main, 1.5 * big + i * 0.5, 0.7, 0.9));
    fx.s.stain(floor, '#12264F', 1.4 * big, 3.5);
  },
  Electric({ fx, at, big, L, spray }) {
    for (let i = 0; i < 6; i++) fx.after(i * 0.045, () => fx.s.bolt(at, at.clone().add(V(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).normalize().multiplyScalar(1.6 * big)), L.main, { width: 0.04, seconds: 0.16, forks: 1 }));
    spray(44, () => ({ life: rand(0.25, 0.6), size: rand(0.18, 0.45), colour: pick([L.hot, L.main]), power: 3, shape: 'spark', follow: true, long: 1.5, gravity: 7, drag: 1 }), 9);
    fx.flash(L.hot, 0.28 * big, 0.2);
  },
  Grass({ fx, floor, big, L, spray }) {
    spray(40, () => ({ life: rand(0.6, 1.3), size: rand(0.18, 0.4), colour: pick([L.main, L.deep, '#8FDB5C']), shape: 'leaf', glow: false, spin: rand(-9, 9), gravity: 2.2, drag: 2.2 }), 6);
    spray(18, () => ({ life: rand(0.4, 0.8), size: rand(0.15, 0.4), colour: L.hot, power: 1.6, drag: 2 }), 4);
    fx.s.ground(floor, L.main, 1.8 * big, 0.6);
  },
  Ice({ fx, floor, big, L, spray }) {
    for (let i = 0; i < 9; i++) fx.s.crystal(floor, i, L, big);
    spray(34, () => ({ life: rand(0.4, 0.9), size: rand(0.15, 0.4), colour: pick([L.main, L.hot]), power: 1.4, shape: 'shard', spin: rand(-9, 9), gravity: 7, drag: 1 }), 6);
    spray(12, () => ({ life: rand(0.7, 1.2), size: rand(0.7, 1.4), grow: 1.1, colour: L.hot, alpha: 0.3, shape: 'smoke', drag: 2.5 }), 2);
    fx.s.stain(floor, '#BFEFFF', 1.7 * big, 3.5, true);
  },
  Fighting({ fx, at, big, L, spray }) {
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU;
      fx.p.add(at, { vx: Math.cos(a) * 9, vy: Math.sin(a) * 9, life: 0.24, size: 0.7, long: 2.6, shape: 'spark', follow: true, colour: L.hot, power: 2.6 });
    }
    fx.s.halo(at, '#FFFFFF', 2.1 * big, 0.26, 2.4);
    spray(18, () => ({ life: rand(0.3, 0.6), size: rand(0.2, 0.5), colour: pick([L.main, L.hot]), power: 1.8, shape: 'star', spin: rand(-8, 8), drag: 3 }), 6);
    fx.ripple(at, 0.8, 0.9);
  },
  Poison({ fx, floor, big, L, spray }) {
    spray(34, () => ({ life: rand(0.6, 1.2), size: rand(0.15, 0.5), colour: pick([L.main, L.hot, L.deep]), power: 1.2, shape: 'bubble', gravity: -1.6, drag: 2.4 }), 4);
    spray(16, () => ({ life: rand(0.8, 1.4), size: rand(0.8, 1.6), grow: 1.1, colour: L.deep, alpha: 0.55, shape: 'smoke', glow: false, drag: 2.4 }), 2.6);
    fx.s.stain(floor, '#4A1470', 1.6 * big, 4);
  },
  Ground({ fx, floor, big, L, spray }) {
    spray(36, () => ({ life: rand(0.6, 1.1), size: rand(0.14, 0.42), colour: pick([L.main, L.deep, L.hot]), shape: 'rock', glow: false, gravity: 13, spin: rand(-9, 9), floor: true }), 7, 1);
    spray(18, () => ({ life: rand(0.8, 1.5), size: rand(1, 1.9), grow: 1.4, colour: L.main, alpha: 0.42, shape: 'smoke', glow: false, drag: 2.6 }), 3.4, 0.2);
    fx.s.stain(floor, '#2A1809', 1.8 * big, 4.5);
  },
  Flying({ fx, at, big, L, spray }) {
    for (let i = 0; i < 7; i++) fx.after(i * 0.03, () => fx.p.add(at.clone().add(V(rand(-0.4, 0.4), rand(-0.5, 0.5), 0)), { life: 0.26, size: rand(1.6, 2.6) * big, colour: pick([L.hot, L.main]), power: 1.7, shape: 'slash', turn: rand(0, TAU), grow: 2 }));
    spray(22, () => ({ life: rand(0.3, 0.7), size: rand(0.3, 0.7), long: 1.6, colour: L.hot, power: 1.1, shape: 'spark', follow: true, drag: 2 }), 8);
  },
  Psychic({ fx, at, big, L, spray }) {
    fx.ripple(at, 2.2 * big, 0.55);
    for (let i = 0; i < 4; i++) fx.after(i * 0.07, () => fx.s.halo(at, pick([L.main, L.hot, L.deep]), (1.1 + i * 0.4) * big, 0.42));
    spray(30, () => ({ life: rand(0.5, 1), size: rand(0.1, 0.3), colour: pick([L.main, L.hot, '#B892FF']), power: 2, drag: 3.4 }), 6);
  },
  Bug({ fx, at, floor, big, L }) {
    for (let i = 0; i < fx.p.count(44 * big); i++) {
      const a = rand(0, TAU);
      const r = rand(0.3, 1.3);
      fx.p.add(at.clone().add(V(Math.cos(a) * r, rand(-0.8, 0.8), Math.sin(a) * r)), { vx: rand(-5, 5), vy: rand(-3, 5), vz: rand(-3, 3), life: rand(0.35, 0.8), size: rand(0.09, 0.2), colour: pick([L.main, L.hot]), power: 2.2, drag: 3 });
    }
    fx.s.ground(floor, L.main, 1.6 * big, 0.5);
  },
  Rock({ L, spray }) {
    spray(32, () => ({ life: rand(0.6, 1.1), size: rand(0.18, 0.55), colour: pick([L.main, L.deep, '#8E7A44']), shape: 'rock', glow: false, gravity: 14, spin: rand(-9, 9), floor: true }), 7, 0.9);
    spray(14, () => ({ life: rand(0.7, 1.2), size: rand(0.8, 1.5), grow: 1.2, colour: '#A08F62', alpha: 0.4, shape: 'smoke', glow: false, drag: 3 }), 3);
  },
  Ghost({ fx, at, big, L, spray }) {
    fx.s.void(at, 1.15 * big, L.deep, L.main, 0.55);
    spray(28, () => ({ life: rand(0.7, 1.4), size: rand(0.35, 0.9), colour: pick([L.main, L.hot, L.deep]), power: 1.2, shape: 'wisp', turn: rand(-0.5, 0.5), gravity: -2.4, drag: 2 }), 3.4);
  },
  Dragon({ fx, at, floor, big, L }) {
    fx.ripple(at, 1.3 * big, 0.95);
    fx.s.ground(floor, L.main, 3 * big, 0.7, 1.9);
    fx.s.halo(at, L.deep, 2.4 * big, 0.5);
    for (let i = 0; i < fx.p.count(56 * big); i++) { // a spiral, not a sphere
      const a = i * 0.42;
      fx.p.add(at, { vx: Math.cos(a) * (2 + i * 0.1), vy: Math.sin(a) * (2 + i * 0.1), vz: rand(-2, 2), life: rand(0.4, 0.85), size: rand(0.2, 0.55), colour: pick([L.main, L.hot, L.deep]), power: 2, drag: 1.8 });
    }
  },
  Dark({ fx, at, big, L, spray }) {
    fx.s.void(at, big, '#050208', L.main, 0.5);
    for (const s of [-1, 1]) fx.p.add(at, { life: 0.28, size: 3.4 * big, colour: L.hot, power: 1.7, shape: 'slash', turn: s * 0.8, grow: 1.4 });
    spray(26, () => ({ life: rand(0.5, 1.1), size: rand(0.5, 1.2), grow: 0.9, colour: pick(['#0B0712', '#2A1840']), alpha: 0.7, shape: 'smoke', glow: false, drag: 2.6 }), 4);
    fx.ripple(at, 0.8, 0.6);
  },
  Steel({ fx, at, big, L, spray }) {
    spray(54, () => ({ life: rand(0.3, 0.75), size: rand(0.16, 0.42), colour: pick([L.hot, '#FFD9A0', L.main]), power: 3, shape: 'spark', follow: true, long: 1.7, gravity: 11, drag: 0.6, floor: true }), 9, 0.4);
    fx.s.halo(at, L.hot, 1.9 * big, 0.24, 2.6);
  },
  Fairy({ fx, at, big, L, spray }) {
    spray(40, () => ({ life: rand(0.6, 1.3), size: rand(0.18, 0.55), colour: pick([L.main, L.hot, '#FFE9A8', '#BFD8FF']), power: 1.8, shape: pick(['star', 'star', 'heart', 'glow']), spin: rand(-3, 3), drag: 2.6, gravity: 0.7 }), 5);
    fx.s.halo(at, L.hot, 1.8 * big, 0.5, 1.6);
  },
  Normal({ L, spray }) {
    spray(24, () => ({ life: rand(0.3, 0.6), size: rand(0.22, 0.6), colour: pick([L.main, L.hot]), power: 1.7, shape: 'star', spin: rand(-7, 7), drag: 3 }), 6);
    spray(10, () => ({ life: 0.7, size: rand(0.6, 1.1), grow: 1.2, colour: '#D8D2C4', alpha: 0.35, shape: 'smoke', glow: false, drag: 3 }), 3);
  },
};
