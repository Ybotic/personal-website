// Attack animations: particles, beams, bolts and shields on one canvas laid
// over the arena. attack() resolves at the moment of impact.

import { bright, solid } from '../types.js';
import { play } from '../sound.js';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Particle drawn for each type
const SHAPE = {
  Fire: 'flame', Water: 'drop', Grass: 'leaf', Ice: 'shard', Rock: 'rock', Ground: 'rock', Steel: 'shard', Fairy: 'star',
  Psychic: 'ring', Bug: 'leaf', Electric: 'spark', Fighting: 'star', Normal: 'star',
};

/* Which animation a move gets. Named moves first, then its kind. */
const NAMED = {
  electroshot: 'storm', thunder: 'sky', thunderbolt: 'sky', wildboltstorm: 'sky', shadowball: 'orb', sludgebomb: 'lob', pollenpuff: 'lob',
  icywind: 'gust', hurricane: 'tornado', bleakwindstorm: 'tornado', sandsearstorm: 'tornado', muddywater: 'wave', surf: 'wave',
  dracometeor: 'meteor', rockslide: 'meteor', stoneedge: 'spikes', earthquake: 'quake', highhorsepower: 'rush', earthpower: 'spikes',
  heatwave: 'gust', blizzard: 'gust', fakeout: 'clap', closecombat: 'flurry', knockoff: 'slash', nightslash: 'slash', leafblade: 'slash',
  sacredsword: 'slash', woodhammer: 'slam', headlongrush: 'slam', wavecrash: 'slam', iciclespear: 'volley', bulletseed: 'volley',
  tripleaxel: 'flurry', surgingstrikes: 'flurry', populationbomb: 'flurry', dazzlinggleam: 'flash', makeitrain: 'meteor', explosion: 'quake',
  helpinghand: 'cheer', followme: 'cheer', ragepowder: 'powder', partingshot: 'shout', taunt: 'shout',
};

function styleOf(move) {
  if (NAMED[move.id]) return NAMED[move.id];
  if (move.guards) return 'shield';
  if (move.category === 'Status') {
    if (move.powder) return 'powder';
    if (move.field) return 'field';
    if (move.heals) return 'heal';
    if (move.sound) return 'shout';
    return ['self', 'allies', 'adjacentAllyOrSelf', 'adjacentAlly', 'allyTeam'].includes(move.target) ? 'boost' : 'hex';
  }
  if (move.contact) return move.power >= 110 ? 'slam' : 'rush';
  if (move.sound) return 'shout';
  if (move.target === 'allAdjacent' || move.target === 'allAdjacentFoes') return { Water: 'wave', Ground: 'quake', Rock: 'meteor', Fairy: 'flash' }[move.type] ?? 'gust';
  if (move.category === 'Physical') return move.type === 'Ground' || move.type === 'Rock' ? 'spikes' : 'volley';
  if (move.type === 'Electric') return 'sky';
  return move.power >= 80 && !['Ghost', 'Poison', 'Grass', 'Fairy', 'Bug'].includes(move.type) ? 'beam' : 'orb';
}

export class Fx {
  constructor(canvas, { calm, speed }) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    this.calm = calm;
    this.speed = speed; // () => playback rate
    this.bits = [];
    this.shows = [];
    this.weather = null;
    this.resize();
  }

  resize() {
    const dpr = Math.min(1.5, devicePixelRatio);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.c.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  wait(ms) { return new Promise((r) => { setTimeout(r, ms / this.speed()); }); }

  wake() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  loop = (now) => {
    const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000)) * this.speed();
    this.last = now;
    this.draw(dt);
    const busy = this.bits.length || this.shows.length || this.weather;
    this.raf = busy && this.canvas.isConnected ? requestAnimationFrame(this.loop) : 0;
  };

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.bits = [];
    this.shows = [];
    this.weather = null;
  }

  /* ---------- Building blocks ---------- */

  bit(options) {
    if (this.bits.length > 900) return;
    this.bits.push({ x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 0.6, size: 6, colour: '#fff', shape: 'glow', gravity: 0, drag: 0, turn: rand(0, TAU), spin: rand(-6, 6), grow: 0, glow: true, ...options });
    this.wake();
  }

  // Something drawn for a while: draw(context, progress 0..1, seconds)
  show(length, draw) {
    const s = { age: 0, length: length / 1000, draw };
    this.shows.push(s);
    this.wake();
    return this.wait(length);
  }

  burst(x, y, type, { n = 26, speed = 260, size = 8, life = 0.6, gravity = 160 } = {}) {
    const shape = SHAPE[type] ?? 'glow';
    for (let i = 0; i < (this.calm ? n / 4 : n); i++) {
      const a = rand(0, TAU);
      const v = rand(0.2, 1) * speed;
      this.bit({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: rand(0.5, 1) * life, size: rand(0.5, 1.2) * size, gravity, drag: 2.4,
        colour: i % 4 ? bright(type) : '#FFFFFF', shape: i % 3 ? shape : 'glow', glow: shape !== 'rock',
      });
    }
  }

  ring(x, y, colour, radius = 110, length = 420) {
    this.show(length, (c, t) => {
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = colour;
      c.globalAlpha = 1 - t;
      c.lineWidth = 9 * (1 - t) + 1;
      c.beginPath();
      c.ellipse(x, y, radius * (1 - (1 - t) ** 3), radius * 0.8 * (1 - (1 - t) ** 3), 0, 0, TAU);
      c.stroke();
    });
  }

  impact(at, type, strength = 0.4, effect = 1) {
    const { x, y } = at;
    this.burst(x, y, type, { n: 16 + strength * 34, speed: 200 + strength * 260, size: 6 + strength * 8 });
    this.ring(x, y, bright(type), 80 + strength * 120);
    if (effect > 1) this.ring(x, y, '#FFFFFF', 150 + strength * 120, 560);
    if (this.calm) return;
    // A comic-book hit star
    const spikes = Array.from({ length: 14 }, (_, i) => (i % 2 ? rand(0.25, 0.4) : rand(0.8, 1.2)));
    const size = 46 + strength * 60;
    this.show(170, (c, t) => {
      c.translate(x, y);
      c.scale(0.6 + t * 0.7, 0.6 + t * 0.7);
      c.globalAlpha = 1 - t * t;
      for (const [k, colour] of [[1, bright(type)], [0.62, '#FFFFFF']]) {
        c.fillStyle = colour;
        c.beginPath();
        spikes.forEach((r, i) => c.lineTo(Math.cos((i / 14) * TAU) * r * size * k, Math.sin((i / 14) * TAU) * r * size * k));
        c.fill();
      }
    });
  }

  bolt(x0, y0, x1, y1, colour, width = 5, length = 260) {
    const make = () => {
      const points = [[x0, y0]];
      const n = 9;
      const nx = -(y1 - y0);
      const ny = x1 - x0;
      const l = Math.hypot(nx, ny) || 1;
      for (let i = 1; i < n; i++) {
        const o = rand(-1, 1) * l * 0.075;
        points.push([lerp(x0, x1, i / n) + (nx / l) * o, lerp(y0, y1, i / n) + (ny / l) * o]);
      }
      return [...points, [x1, y1]];
    };
    let path = make();
    let next = 0.05;
    return this.show(length, (c, t, age) => {
      if (age > next) { path = make(); next += 0.05; }
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 1 - t ** 3;
      c.lineJoin = 'round';
      for (const [w, s] of [[width * 3.4, `color-mix(in srgb, ${colour} 40%, transparent)`], [width, colour], [width * 0.4, '#FFFFFF']]) {
        c.strokeStyle = s;
        c.lineWidth = w;
        c.beginPath();
        path.forEach(([x, y]) => c.lineTo(x, y));
        c.stroke();
      }
    });
  }

  charge(from, type, length = 380) {
    play.charge();
    const n = this.calm ? 5 : 22;
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const r = rand(60, 130);
      const life = rand(0.2, length / 1000);
      this.bit({ x: from.x + Math.cos(a) * r, y: from.y + Math.sin(a) * r, vx: (-Math.cos(a) * r) / life, vy: (-Math.sin(a) * r) / life, life, size: rand(4, 9), colour: bright(type) });
    }
    return this.show(length, (c, t) => this.ball(c, from.x, from.y, 8 + t * 24, bright(type)));
  }

  ball(c, x, y, r, colour, core = '#FFFFFF') {
    const g = c.createRadialGradient(x, y, 0, x, y, r * 2);
    g.addColorStop(0, core);
    g.addColorStop(0.35, colour);
    g.addColorStop(1, 'transparent');
    c.fillStyle = g;
    c.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
  }

  /* ---------- Attacks ---------- */

  // from: the attacker. targets: [{ x, y, h }]. mover: moves the attacker's sprite.
  async attack(move, from, targets, mover) {
    const type = move.type;
    const colour = bright(type);
    const at = targets[0] ?? from;
    const style = styleOf(move);
    const each = (fn) => Promise.all(targets.map(fn));

    if (this.calm) {
      targets.forEach((t) => this.ring(t.x, t.y, colour, 70));
      return this.wait(260);
    }

    switch (style) {
      case 'rush': case 'slash': case 'slam': case 'clap': case 'flurry': {
        play.whoosh();
        const trail = this.show(style === 'slam' ? 430 : 320, () => {
          const p = mover.where();
          this.bit({ x: p.x + rand(-30, 30), y: p.y + rand(-30, 30), life: 0.35, size: rand(5, 13), colour, shape: SHAPE[type] ?? 'glow' });
        });
        await mover.lunge(at, style === 'slam' ? 430 : style === 'clap' ? 190 : 310, style === 'slam');
        void trail;
        if (style === 'slash') this.slash(at, colour);
        if (style === 'slam') { play.quake(); this.ring(at.x, at.y + at.h * 0.4, colour, 210, 600); }
        if (style === 'clap') { this.ring(at.x - 20, at.y, '#FFFFFF', 90, 260); this.ring(at.x + 20, at.y, colour, 90, 260); }
        if (style === 'flurry') {
          for (let i = 0; i < 4; i++) {
            this.impact({ x: at.x + rand(-45, 45), y: at.y + rand(-45, 45) }, type, 0.1);
            play.hit(0.1, 1);
            await this.wait(75);
          }
        }
        return null;
      }

      case 'beam': case 'storm': {
        await this.charge(from, type, style === 'storm' ? 480 : 340);
        play.beam();
        targets.forEach((t) => {
          this.show(560, (c, p, age) => {
            const reach = Math.min(1, p * 5);
            const width = (style === 'storm' ? 34 : 24) * (p < 0.8 ? 1 : (1 - p) * 5) * (1 + 0.14 * Math.sin(age * 70));
            const x = lerp(from.x, t.x, reach);
            const y = lerp(from.y, t.y, reach);
            c.globalCompositeOperation = 'lighter';
            c.lineCap = 'round';
            for (const [w, s, a] of [[2.4, colour, 0.25], [1.2, colour, 0.8], [0.5, '#FFFFFF', 1]]) {
              c.strokeStyle = s;
              c.globalAlpha = a;
              c.lineWidth = Math.max(0.1, width * w);
              c.beginPath();
              c.moveTo(from.x, from.y);
              c.lineTo(x, y);
              c.stroke();
            }
            if (Math.random() < 0.8) this.bit({ x: lerp(from.x, x, Math.random()), y: lerp(from.y, y, Math.random()), vx: rand(-70, 70), vy: rand(-70, 70), life: 0.4, size: rand(4, 11), colour, shape: SHAPE[type] ?? 'glow' });
          });
          if (style === 'storm') for (let i = 0; i < 4; i++) setTimeout(() => this.bolt(from.x, from.y, t.x + rand(-30, 30), t.y + rand(-30, 30), colour, 4, 170), (i * 110) / this.speed());
        });
        return this.wait(150);
      }

      case 'orb': case 'lob': case 'volley': {
        const shots = style === 'volley' ? 5 : style === 'lob' ? 3 : 1;
        if (style === 'orb') await this.charge(from, type, 300);
        play.whoosh();
        const length = style === 'lob' ? 430 : 330;
        targets.forEach((t) => {
          for (let i = 0; i < shots; i++) {
            const aim = { x: t.x + (shots > 1 ? rand(-26, 26) : 0), y: t.y + (shots > 1 ? rand(-26, 26) : 0) };
            const arc = style === 'lob' ? rand(110, 190) : 0;
            setTimeout(() => this.show(length, (c, p) => {
              const x = lerp(from.x, aim.x, p);
              const y = lerp(from.y, aim.y, p) - Math.sin(p * Math.PI) * arc;
              if (type !== 'Ghost' && type !== 'Dark') c.globalCompositeOperation = 'lighter';
              this.ball(c, x, y, style === 'orb' ? 34 : 15, type === 'Ghost' || type === 'Dark' ? solid(type) : colour, type === 'Ghost' ? '#1E1038' : '#FFFFFF');
              this.bit({ x: x + rand(-8, 8), y: y + rand(-8, 8), life: 0.35, size: rand(4, 12), colour, shape: SHAPE[type] ?? 'glow' });
            }), (i * 60) / this.speed());
          }
        });
        return this.wait(length + (shots - 1) * 25);
      }

      case 'sky': {
        await this.wait(80);
        play.zap();
        targets.forEach((t) => {
          for (let i = 0; i < 3; i++) setTimeout(() => this.bolt(t.x + rand(-90, 90), -20, t.x + rand(-14, 14), t.y + t.h * 0.3, colour, 8 - i * 1.6, 240), (i * 80) / this.speed());
        });
        this.flash(colour, 0.35);
        return this.wait(150);
      }

      case 'meteor': {
        play.whoosh();
        targets.forEach((t) => {
          for (let i = 0; i < 6; i++) {
            const x = t.x + rand(-70, 70);
            const drift = rand(60, 200);
            setTimeout(() => this.show(330, (c, p) => {
              const px = x + drift * (1 - p);
              const py = lerp(-60, t.y + rand(0, 6), p * p);
              if (type === 'Rock') { c.translate(px, py); c.rotate(p * 7); this.shape(c, 'rock', 24, solid(type), 1); }
              else { c.globalCompositeOperation = 'lighter'; this.ball(c, px, py, 22, colour); }
              this.bit({ x: px, y: py, life: 0.35, size: rand(5, 12), colour, shape: type === 'Rock' ? 'rock' : 'flame', glow: type !== 'Rock' });
            }).then(() => this.burst(x, t.y + 20, type, { n: 8, speed: 170 })), (i * 65) / this.speed());
          }
        });
        return this.wait(430);
      }

      case 'quake': case 'spikes': {
        play.quake();
        if (style === 'quake') this.shaker?.(1, 700);
        targets.forEach((t) => {
          const foot = t.y + t.h * 0.42;
          for (let i = 0; i < 9; i++) {
            const x = t.x + (i - 4) * 17;
            const height = rand(50, 125) * (1 - Math.abs(i - 4) / 6);
            setTimeout(() => this.show(420, (c, p) => {
              const up = Math.sin(Math.min(1, p * 2.4) * Math.PI / 2) * (p > 0.7 ? (1 - p) / 0.3 : 1);
              c.fillStyle = i % 2 ? solid(type) : colour;
              c.beginPath();
              c.moveTo(x - 13, foot);
              c.lineTo(x + rand(-1, 1), foot - height * up);
              c.lineTo(x + 13, foot);
              c.fill();
            }), (Math.abs(i - 4) * 28) / this.speed());
          }
          this.burst(t.x, foot, type, { n: 20, speed: 240, gravity: 520 });
        });
        return this.wait(190);
      }

      case 'wave': {
        play.beam();
        const up = targets.some((t) => t.y < from.y);
        this.show(780, (c, p) => {
          const y = up ? lerp(this.h * 1.1, this.h * 0.12, p) : lerp(-this.h * 0.1, this.h, p);
          c.globalAlpha = Math.sin(p * Math.PI) * 0.85;
          const g = c.createLinearGradient(0, y - 60, 0, y + 150);
          g.addColorStop(0, '#FFFFFF');
          g.addColorStop(0.14, colour);
          g.addColorStop(1, `color-mix(in srgb, ${solid(type)} 0%, transparent)`);
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(0, y + 170);
          for (let x = 0; x <= this.w; x += 16) c.lineTo(x, y + Math.sin(x * 0.018 + p * 13) * 20 + Math.sin(x * 0.05 - p * 20) * 7);
          c.lineTo(this.w, y + 170);
          c.fill();
          for (let i = 0; i < 4; i++) this.bit({ x: rand(0, this.w), y: y + rand(-20, 20), vy: rand(-190, -40), vx: rand(-50, 50), life: 0.5, size: rand(4, 10), colour: '#FFFFFF', shape: 'drop', gravity: 420 });
        });
        return this.wait(470);
      }

      case 'gust': {
        play.whoosh();
        const shape = SHAPE[type] ?? 'streak';
        for (let i = 0; i < 70; i++) {
          const t = pick(targets) ?? at;
          setTimeout(() => {
            const life = rand(0.3, 0.5);
            const x = from.x + rand(-60, 60);
            const y = from.y + rand(-60, 60);
            this.bit({ x, y, vx: (t.x + rand(-90, 90) - x) / life, vy: (t.y + rand(-80, 80) - y) / life, life: life * 1.25, size: rand(5, 14), colour: i % 4 ? colour : '#FFFFFF', shape: i % 3 ? shape : 'streak' });
          }, (i * 6) / this.speed());
        }
        return this.wait(430);
      }

      case 'tornado': {
        play.whoosh();
        each((t) => {
          this.show(850, (c, p, age) => {
            c.globalCompositeOperation = 'lighter';
            c.strokeStyle = colour;
            for (let i = 0; i < 13; i++) {
              const k = i / 13;
              c.globalAlpha = Math.sin(p * Math.PI) * 0.55;
              c.lineWidth = 5;
              c.beginPath();
              c.ellipse(t.x + Math.sin(age * 9 + i * 0.6) * 15, t.y + t.h * 0.5 - k * t.h * 1.35, 20 + k * 85, 8 + k * 17, 0, age * 16 + i, age * 16 + i + 4.3);
              c.stroke();
            }
            this.bit({ x: t.x + rand(-80, 80), y: t.y + rand(-80, 80), vx: rand(-260, 260), vy: rand(-160, 20), life: 0.4, size: rand(3, 8), colour: '#FFFFFF', shape: 'streak' });
          });
        });
        return this.wait(470);
      }

      case 'flash': {
        await this.charge(from, type, 260);
        this.flash(colour, 0.7);
        this.ring(from.x, from.y, '#FFFFFF', this.w * 0.7, 600);
        for (let i = 0; i < 40; i++) this.bit({ x: from.x, y: from.y, vx: rand(-700, 700), vy: rand(-600, 600), life: rand(0.3, 0.8), size: rand(6, 14), colour, shape: 'star', drag: 1 });
        return this.wait(200);
      }

      case 'shout': {
        play.debuff();
        for (let i = 0; i < 4; i++) {
          setTimeout(() => this.ring(from.x, from.y, colour, 330, 620), (i * 110) / this.speed());
          targets.forEach((t) => setTimeout(() => this.ring(t.x, t.y, colour, 95, 380), (210 + i * 90) / this.speed()));
        }
        return this.wait(430);
      }

      case 'powder': {
        play.status();
        const over = move.category === 'Status' && move.target === 'self' ? [from] : targets;
        over.forEach((t) => {
          for (let i = 0; i < 46; i++) this.bit({ x: t.x + rand(-65, 65), y: t.y - t.h * 0.7 + rand(-30, 20), vx: rand(-16, 16), vy: rand(50, 150), life: rand(0.6, 1.2), size: rand(3, 7), colour: i % 3 ? colour : '#FFFFFF' });
        });
        return this.wait(520);
      }

      case 'shield':
        this.shield(from);
        return this.wait(420);

      case 'heal':
        (targets.length ? targets : [from]).forEach((t) => this.sparkle(t, '#86EFAC'));
        play.heal();
        return this.wait(420);

      case 'cheer':
        play.buff();
        (targets.length ? targets : [from]).forEach((t) => this.sparkle(t, '#FDE68A', 'star'));
        return this.wait(400);

      case 'field':
        play.buff();
        this.flash(colour, 0.35);
        this.ring(this.w / 2, this.h * 0.62, colour, this.w * 0.6, 800);
        return this.wait(380);

      case 'hex':
        play.status();
        targets.forEach((t) => {
          for (let i = 0; i < 3; i++) setTimeout(() => this.ring(t.x, t.y, colour, 110 - i * 24, 420), (i * 110) / this.speed());
        });
        return this.wait(420);

      default: // 'boost'
        this.stat(from, 1, colour);
        return this.wait(380);
    }
  }

  slash(at, colour) {
    for (const [dx, delay] of [[1, 0], [-1, 90]]) {
      setTimeout(() => this.show(210, (c, t) => {
        c.globalCompositeOperation = 'lighter';
        c.strokeStyle = colour;
        c.lineCap = 'round';
        const a = Math.max(0, t * 2 - 1);
        const b = Math.min(1, t * 2);
        for (const [w, s] of [[17, colour], [6, '#FFFFFF']]) {
          c.lineWidth = w * (1 - t * 0.7);
          c.strokeStyle = s;
          c.beginPath();
          c.moveTo(at.x + dx * lerp(75, -75, a), at.y + lerp(-75, 75, a));
          c.lineTo(at.x + dx * lerp(75, -75, b), at.y + lerp(-75, 75, b));
          c.stroke();
        }
      }), delay / this.speed());
    }
  }

  shield(at) {
    play.guard();
    this.show(750, (c, t, age) => {
      const r = Math.max(62, at.h * 0.68) * Math.min(1, t * 6);
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.sin(Math.min(1, t * 1.05) * Math.PI) ** 0.5 * 0.9;
      const g = c.createRadialGradient(at.x, at.y, r * 0.45, at.x, at.y, r);
      g.addColorStop(0, 'transparent');
      g.addColorStop(0.8, 'rgb(110 231 183 / .25)');
      g.addColorStop(1, 'rgb(167 243 208 / .95)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(at.x, at.y, r, 0, TAU);
      c.fill();
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        for (let k = 0; k <= 6; k++) c.lineTo(at.x + Math.cos(k * TAU / 6 + age + i) * r * (0.35 + i * 0.26), at.y + Math.sin(k * TAU / 6 + age + i) * r * (0.35 + i * 0.26));
        c.stroke();
      }
    });
  }

  sparkle(at, colour, shape = 'glow') {
    for (let i = 0; i < (this.calm ? 6 : 26); i++) {
      setTimeout(() => this.bit({ x: at.x + rand(-55, 55), y: at.y + rand(-10, at.h * 0.5), vy: rand(-130, -50), life: rand(0.5, 0.9), size: rand(4, 10), colour: i % 3 ? colour : '#FFFFFF', shape }), (i * 14) / this.speed());
    }
  }

  // Arrows of light rising or falling past a Pokémon
  stat(at, direction, colour = direction > 0 ? '#FCA5A5' : '#93C5FD') {
    if (direction > 0) play.buff(); else play.debuff();
    for (let i = 0; i < (this.calm ? 5 : 20); i++) {
      setTimeout(() => this.bit({
        x: at.x + rand(-55, 55), y: at.y + direction * rand(20, at.h * 0.5), vy: -direction * rand(150, 260), life: rand(0.35, 0.65), size: rand(9, 17),
        colour, shape: direction > 0 ? 'up' : 'down', spin: 0, turn: 0,
      }), (i * 18) / this.speed());
    }
  }

  flash(colour, strength = 0.5) {
    if (this.calm) return;
    this.show(300, (c, t) => {
      c.fillStyle = colour;
      c.globalAlpha = strength * (1 - t) ** 2;
      c.fillRect(0, 0, this.w, this.h);
    });
  }

  confetti() {
    const colours = ['#4338CA', '#FDE68A', '#F87171', '#34D399', '#60A5FA', '#FFFFFF'];
    for (let i = 0; i < (this.calm ? 0 : 230); i++) {
      setTimeout(() => this.bit({ x: rand(0, this.w), y: -20, vx: rand(-60, 60), vy: rand(120, 330), life: rand(2.5, 4.5), size: rand(6, 11), colour: pick(colours), shape: 'paper', glow: false, spin: rand(-9, 9) }), i * 14);
    }
  }

  /* ---------- Drawing ---------- */

  setWeather(kind) {
    this.weather = kind;
    if (kind) this.wake();
  }

  drawWeather(dt) {
    const n = this.calm ? 0.12 : 1;
    const many = (rate, make) => { for (let k = rate * dt * n; k > 0; k--) if (Math.random() < k) make(); };
    if (this.weather === 'rain') many(230, () => this.bit({ x: rand(-60, this.w), y: -10, vx: 130, vy: rand(760, 980), life: 0.9, size: rand(8, 15), colour: '#BFDBFE', shape: 'rain', spin: 0 }));
    if (this.weather === 'snow') many(60, () => this.bit({ x: rand(0, this.w), y: -10, vx: rand(-40, 40), vy: rand(80, 170), life: 5, size: rand(3, 6), colour: '#FFFFFF', glow: false, shape: 'dot' }));
    if (this.weather === 'sand') many(150, () => this.bit({ x: -20, y: rand(0, this.h), vx: rand(620, 950), vy: rand(20, 90), life: 2, size: rand(3, 7), colour: '#E8C98A', shape: 'streak' }));
    if (this.weather === 'sun') many(9, () => this.bit({ x: rand(0, this.w), y: rand(0, this.h * 0.5), vy: 14, vx: 10, life: 2.4, size: rand(18, 46), colour: 'rgb(255 214 120 / .3)' }));
  }

  draw(dt) {
    const { c } = this;
    c.clearRect(0, 0, this.w, this.h);
    this.drawWeather(dt);

    this.shows = this.shows.filter((s) => {
      s.age += dt;
      const t = s.age / s.length;
      if (t >= 1) return false;
      c.save();
      s.draw(c, t, s.age);
      c.restore();
      return true;
    });

    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bits) {
      b.vy += b.gravity * dt;
      const slow = Math.exp(-b.drag * dt);
      b.vx *= slow;
      b.vy *= slow;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.turn += b.spin * dt;
      const t = b.age / b.life;
      c.save();
      c.globalCompositeOperation = b.glow ? 'lighter' : 'source-over';
      c.translate(b.x, b.y);
      c.rotate(b.shape === 'streak' || b.shape === 'rain' ? Math.atan2(b.vy, b.vx) : b.turn);
      this.shape(c, b.shape, b.size * (b.shape === 'paper' ? 1 : 1 - t * 0.5), b.colour, t > 0.7 ? (1 - t) / 0.3 : 1);
      c.restore();
    }
  }

  shape(c, kind, r, colour, alpha) {
    c.globalAlpha *= Math.max(0, alpha);
    c.fillStyle = colour;
    c.beginPath();
    switch (kind) {
      case 'leaf':
        c.moveTo(-r, 0);
        c.quadraticCurveTo(0, -r * 0.9, r, 0);
        c.quadraticCurveTo(0, r * 0.9, -r, 0);
        break;
      case 'shard': case 'spark':
        c.moveTo(0, -r * 1.5); c.lineTo(r * 0.4, 0); c.lineTo(0, r * 1.5); c.lineTo(-r * 0.4, 0);
        break;
      case 'star':
        for (let i = 0; i < 8; i++) c.lineTo(Math.cos(i * TAU / 8) * (i % 2 ? r * 0.38 : r), Math.sin(i * TAU / 8) * (i % 2 ? r * 0.38 : r));
        break;
      case 'rock':
        for (let i = 0; i < 6; i++) c.lineTo(Math.cos(i * TAU / 6) * r * (i % 2 ? 0.75 : 1), Math.sin(i * TAU / 6) * r * (i % 3 ? 0.9 : 0.7));
        break;
      case 'drop': case 'dot': c.arc(0, 0, r * 0.6, 0, TAU); break;
      case 'paper': c.rect(-r / 2, -r / 3, r, r / 1.6); break;
      case 'streak': case 'rain': c.rect(-r * 1.4, -1, r * 2.8, kind === 'rain' ? 1.6 : 2.4); break;
      case 'up': c.moveTo(0, -r); c.lineTo(r * 0.7, 0); c.lineTo(r * 0.25, 0); c.lineTo(r * 0.25, r); c.lineTo(-r * 0.25, r); c.lineTo(-r * 0.25, 0); c.lineTo(-r * 0.7, 0); break;
      case 'down': c.moveTo(0, r); c.lineTo(r * 0.7, 0); c.lineTo(r * 0.25, 0); c.lineTo(r * 0.25, -r); c.lineTo(-r * 0.25, -r); c.lineTo(-r * 0.25, 0); c.lineTo(-r * 0.7, 0); break;
      case 'ring':
        c.strokeStyle = colour;
        c.lineWidth = 2;
        c.arc(0, 0, r, 0, TAU);
        c.stroke();
        return;
      default: { // glow, flame
        const g = c.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
        g.addColorStop(0, kind === 'flame' ? '#FFF3C4' : colour);
        g.addColorStop(0.4, colour);
        g.addColorStop(1, 'transparent');
        c.fillStyle = g;
        c.arc(0, 0, r * 1.5, 0, TAU);
      }
    }
    c.fill();
  }
}
