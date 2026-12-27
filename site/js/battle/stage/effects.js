// Choreographs an attack: the build-up, how it crosses the arena, and the hit.
// attack() resolves at the moment of contact, so the damage the simulator has
// already worked out lands exactly then. Nothing here affects the battle.

import * as T from '../../../vendor/three.min.js';
import { ease, rand, pick, lerp } from './clock.js';
import { Particles } from './particles.js';
import { Shapes, V } from './shapes.js';
import { IMPACTS } from './impacts.js';
import { LOOK, lookOf, styleOf, earthy, matte } from './looks.js';
import { play } from '../sound.js';

const TAU = Math.PI * 2;
const HEAVY = new Set(['cannon', 'comet', 'meteor', 'moon', 'burst', 'tornado', 'crush']);

export class Effects {
  constructor(stage) {
    this.stage = stage;
    this.clock = stage.clock;
    this.p = new Particles(stage);
    this.s = new Shapes(stage, this.p);
  }

  after(seconds, run) { this.clock.wait(seconds).then(() => { if (!this.stage.gone) run(); }); }

  /* ---------- On the lens ---------- */

  heat(at, amount, seconds) {
    const u = this.stage.lens.look.uKinds.value;
    this.clock.tween(seconds, (k) => {
      const p = this.stage.uv(at);
      u.set(k === 1 ? 0 : amount * Math.max(0, Math.sin(Math.min(1, k * 1.2) * Math.PI)) ** 0.5, p.x, p.y, 0.32);
    }, ease.linear);
  }

  ripple(at, strength, speed) { if (!this.stage.calm) this.stage.lens.ripple(this.stage.uv(at), strength, speed); }

  flash(hex, amount, seconds = 0.28) {
    if (this.stage.calm) return;
    const f = this.stage.lens.look.uFlash.value;
    const c = new T.Color(hex).getRGB({}, T.SRGBColorSpace);
    this.clock.tween(seconds, (k) => f.set(c.r, c.g, c.b, Math.min(0.75, amount) * (1 - k) ** 2), ease.linear);
  }

  zoom(at, amount) {
    if (this.stage.calm) return;
    const u = this.stage.lens.look;
    this.clock.tween(0.32, (k) => {
      const p = this.stage.uv(at);
      u.uZoomAt.value.set(p.x, p.y);
      u.uZoom.value = amount * (1 - k) ** 2;
    }, ease.linear);
  }

  aura(actor, hex, amount, seconds) {
    this.clock.tween(seconds, (k) => actor.u.uAura.value.set(hex).multiplyScalar(Math.sin(k * Math.PI) * amount), ease.linear);
  }

  /* ---------- Build-up ---------- */

  async gather(actor, type, seconds) {
    const { stage, p } = this;
    const L = lookOf(type);
    const at = actor.centre();
    const aura = new T.Color(L.main);
    play.charge();
    stage.stadium.dim = type === 'Dark' || type === 'Ghost' ? 0.45 : 0.68; // the house lights drop
    stage.stadium.react(L.main, at, 26, 0.05);
    if (type === 'Fire') this.heat(at, 1, seconds + 0.2);
    const n = p.count(earthy(type) ? 26 : 40);
    for (let i = 0; i < n; i++) {
      this.after(rand(0, seconds * 0.75), () => {
        const a = rand(0, TAU);
        const r = rand(1.1, 2.3);
        const life = rand(0.28, 0.5);
        const from = V(at.x + Math.cos(a) * r, at.y + rand(-1, 1.3), at.z + Math.sin(a) * r * 0.6);
        if (earthy(type)) p.add(V(from.x, 0.05, from.z), { vy: rand(1.5, 3.4), life: 0.7, size: rand(0.12, 0.3), colour: pick([L.main, L.deep]), shape: 'rock', glow: false, spin: rand(-5, 5) });
        else if (type === 'Fire') p.add(V((from.x + at.x) / 2, 0.1, from.z), { vy: rand(2, 4.5), life, size: rand(0.25, 0.6), grow: -0.5, colour: pick([L.main, L.hot, L.deep]), power: 1.6, shape: 'flame' });
        else if (type === 'Electric') {
          if (i % 4 === 0) this.s.bolt(from, at, L.main, { width: 0.025, seconds: 0.12, forks: 0 });
          p.add(from, { life: 0.2, size: 0.3, colour: L.hot, power: 2, shape: 'spark', long: 1.4 });
        } else {
          p.add(from, { vx: (at.x - from.x) / life, vy: (at.y - from.y) / life, vz: (at.z - from.z) / life, life, size: rand(0.12, 0.34), colour: pick([L.main, L.hot, L.deep]), power: 1.7, shape: L.shape, spin: rand(-6, 6), glow: !['Dark', 'Grass'].includes(type) || i % 2 === 0 });
        }
      });
    }
    await this.clock.tween(seconds, (k) => {
      actor.u.uAura.value.copy(aura).multiplyScalar(k * 0.9);
      actor.squash = 1 - Math.sin(k * Math.PI) * 0.07;
      stage.stadium.blast.intensity = Math.max(stage.stadium.blast.intensity, k * 34);
    }, ease.in);
  }

  release(actor) {
    this.stage.stadium.dim = 1;
    const c = actor.u.uAura.value.clone();
    this.clock.tween(0.35, (k) => actor.u.uAura.value.copy(c).multiplyScalar(1 - k));
  }

  /* ---------- Impact ---------- */

  // power: the share of HP lost. effect, crit: from the battle log.
  impact(actor, type, { power = 0.3, effect = 1, crit = false } = {}) {
    const { stage } = this;
    const L = lookOf(type);
    const at = actor.centre().add(V(0, 0, 0.25));
    const floor = actor.feet();
    const big = 0.55 + power * 1.1 + (effect > 1 ? 0.35 : 0) + (crit ? 0.3 : 0);
    stage.stadium.react(L.main, at, 60 + big * 95, 0.18 + power * 0.8 + (crit ? 0.3 : 0) + (effect > 1 ? 0.25 : 0));
    this.p.add(at, { life: 0.16, size: 1.9 * big, colour: L.hot, power: 1.5 });
    this.s.halo(at, L.main, 1.5 * big, 0.36);
    const spray = (n, options, speed, up) => this.p.burst(at, n * big, options, speed * (0.7 + big * 0.4), up);
    (IMPACTS[type] ?? IMPACTS.Normal)({ fx: this, at, floor, big, L, spray });

    if (effect > 1) {
      this.s.halo(at, '#FFFFFF', 2.7 * big, 0.42, 1.4);
      this.s.ground(floor, L.hot, 3.6 * big, 0.65, 1.6);
      this.ripple(at, 1 + power, 0.85);
      this.zoom(at, 0.1);
    }
    if (crit) {
      // A cross of light and a split-second of white
      for (const turn of [0.35, 0.35 + Math.PI / 2]) this.p.add(at, { life: 0.3, size: 6, colour: '#FFFFFF', power: 3, shape: 'spark', turn, grow: 2 });
      this.flash('#FFFFFF', 0.45, 0.22);
      this.zoom(at, 0.16);
    }
    if (power > 0.1) stage.shake(0.16 + power * 0.5 + (effect > 1 ? 0.14 : 0) + (crit ? 0.18 : 0));
  }

  /* ---------- Attacks ---------- */

  // targets: [{ actor, outcome }] where outcome is hit, miss, blocked or immune
  async attack(move, attacker, targets) {
    const { stage, clock, p, s } = this;
    const type = LOOK[move.type] ? move.type : 'Normal';
    const L = lookOf(type);
    const style = styleOf(move);
    const foes = targets.filter((t) => t.actor !== attacker);
    const cast = foes.length ? foes : [{ actor: attacker }];
    const aim = V();
    cast.forEach((t) => aim.add(t.actor.centre()));
    aim.divideScalar(cast.length);
    // An attack that misses sails past
    const ends = foes.map((t) => {
      const at = t.actor.centre();
      return t.outcome === 'miss' ? at.add(V(at.x > attacker.home.x ? 1.9 : -1.9, 0.7, (at.z - attacker.home.z) * 0.25)) : at;
    });

    if (stage.calm) {
      cast.forEach((t) => s.halo(t.actor.centre(), L.main, 1, 0.4, 1));
      return clock.wait(0.35);
    }

    const heavy = HEAVY.has(style) || move.power >= 100;
    stage.shot(attacker.centre(), heavy ? 0.36 : 0.24, 0.42, { side: attacker.home.x > 0 ? -1.2 : 1.2 });
    if (move.category !== 'Status' || style === 'field' || style === 'song') await this.gather(attacker, type, heavy ? 0.62 : 0.4);
    else await clock.wait(0.22);

    const follow = () => { if (foes.length) stage.shot(aim, heavy ? 0.34 : 0.24, 0.45, { side: aim.x > 0 ? -1.4 : 1.4 }); };
    const from = attacker.muzzle(aim);
    const shed = (at, n = 2, spread = 0.14) => {
      for (let i = 0; i < n; i++) p.add(V(at.x + rand(-spread, spread), at.y + rand(-spread, spread), at.z + rand(-spread, spread)), { life: rand(0.25, 0.55), size: rand(0.12, 0.4), grow: -0.2, colour: pick([L.main, L.hot, L.deep]), power: 1.6, shape: L.shape, spin: rand(-6, 6), glow: !matte(type), vy: type === 'Fire' ? 1 : 0 });
    };
    const act = { move, type, L, style, attacker, foes, cast, aim, ends, from, shed, follow };
    await (this[`do_${style}`] ?? this.do_boost).call(this, act);
    return this.release(attacker);
  }

  // --- Up close

  async contact(a, finish) {
    a.follow();
    play.whoosh();
    await this.lunge(a);
    this.stage.stadium.dim = 1;
    await finish?.();
  }

  do_rush(a) { return this.contact(a); }
  do_spin(a) { return this.contact(a); }
  do_phase(a) { return this.contact(a); }
  do_comet(a) { return this.contact(a, () => { play.quake(); this.s.nova(a.aim, a.L.main, 4, 0.4); }); }
  do_slam(a) { return this.contact(a, () => { play.quake(); this.s.ground(a.cast[0].actor.feet(), a.L.main, 4, 0.7, 1.6); }); }
  do_clap(a) { return this.contact(a, () => { play.slam(); this.s.halo(a.aim, '#FFFFFF', 2, 0.24, 2.4); this.ripple(a.aim, 1, 1); }); }
  do_slash(a) {
    return this.contact(a, () => a.ends.forEach((at) => [0.75, -0.75].forEach((turn, i) => {
      this.after(i * 0.07, () => this.p.add(at, { life: 0.24, size: 3.6, colour: i ? a.L.main : a.L.hot, power: 2.4, shape: 'slash', turn, grow: 2 }));
    })));
  }
  do_flurry(a) {
    return this.contact(a, async () => {
      for (let i = 0; i < 4; i++) {
        const at = a.aim.clone().add(V(rand(-0.6, 0.6), rand(-0.7, 0.7), 0.3));
        this.p.add(at, { life: 0.18, size: rand(1, 1.8), colour: a.L.hot, power: 2.4, shape: 'star' });
        this.s.halo(at, a.L.main, 0.8, 0.2);
        play.hit(0.12, 1);
        this.stage.shake(0.09);
        await this.clock.wait(0.085);
      }
    });
  }

  // The attacker crosses the arena, hits, and leaps back. Resolves on contact.
  lunge({ attacker: actor, ends, style, type, L }) {
    const { clock, stage, p } = this;
    const to = ends[0] ?? actor.centre();
    const dx = (to.x - actor.home.x) * 0.76;
    const dz = (to.z - actor.home.z) * 0.76;
    const time = { slam: 0.42, comet: 0.36, clap: 0.2 }[style] ?? 0.3;
    const leap = { slam: 2.4, comet: 0.7 }[style] ?? 0.35;
    const hidden = style === 'phase';
    let hit;
    const contact = new Promise((r) => { hit = r; });
    actor.act(async () => {
      await clock.tween(0.13, (k) => { actor.offset.set(-dx * 0.07 * k, 0, -dz * 0.07 * k); actor.squash = 1 - 0.1 * k; }, ease.out); // coil back
      if (hidden) { this.s.void(actor.centre(), 0.9, '#050208', L.main, 0.4); actor.show(false); }
      await clock.tween(time, (k, x) => {
        actor.offset.set(dx * k, Math.sin(x * Math.PI) * leap, dz * k);
        actor.squash = 1 + Math.sin(x * Math.PI) * 0.08;
        if (style === 'spin') actor.tilt = x * TAU;
        if (hidden) return;
        const at = actor.centre();
        for (let i = 0; i < (style === 'comet' ? 6 : 2); i++) p.add(V(at.x + rand(-0.5, 0.5), at.y + rand(-0.7, 0.7), at.z - 0.1), { life: rand(0.25, 0.6), size: rand(0.2, style === 'comet' ? 1 : 0.45), grow: -0.3, colour: pick([L.main, L.hot, L.deep]), power: 1.6, shape: L.shape, spin: rand(-5, 5), glow: !matte(type) || i % 2 === 0 });
        if (type === 'Electric' && Math.random() < 0.4) this.s.bolt(at, at.clone().add(V(rand(-1, 1), rand(-1, 1), 0)), L.main, { width: 0.03, seconds: 0.12, forks: 0 });
        if (Math.random() < 0.5) p.add(V(at.x, 0.1, at.z), { life: 0.6, size: 0.6, grow: 1.2, colour: '#B9BEDA', alpha: 0.22, shape: 'smoke', glow: false, vy: 0.5 });
        if (style === 'comet') stage.stadium.react(L.main, at, 70, 0.01);
      }, ease.in);
      if (hidden) { actor.show(true); this.s.void(actor.centre(), 1, '#050208', L.main, 0.35); }
      actor.tilt = 0;
      hit();
      if (style === 'flurry') await clock.wait(0.34);
      await clock.tween(0.09, (k) => { actor.offset.set(dx * (1 + 0.05 * k), 0, dz * (1 + 0.05 * k)); actor.squash = 1.1 - 0.1 * k; });
      await clock.tween(0.42, (k, x) => {
        actor.offset.set(dx * 1.05 * (1 - k), Math.sin(x * Math.PI) * 0.85, dz * 1.05 * (1 - k));
        actor.squash = 1 - Math.sin(x * Math.PI) * 0.04;
      });
      p.burst(actor.feet(), 6, { life: 0.5, size: 0.5, grow: 1, colour: '#B9BEDA', alpha: 0.25, shape: 'smoke', glow: false, drag: 3 }, 1.6, 0.1);
      await clock.tween(0.14, (k) => { actor.squash = 1 - Math.sin(k * Math.PI) * 0.09; }, ease.linear);
    });
    return contact;
  }

  // --- From a distance

  async do_beam({ follow, from, ends, type, L, style }) {
    follow();
    play.beam();
    ends.forEach((at) => this.s.beam(from, at, type, style === 'cannon' ? 1.55 : 1));
    this.stage.stadium.react(L.main, from, 120, 0.1);
    await this.clock.wait(0.2);
  }
  do_cannon(a) { this.stage.shake(0.3); return this.do_beam(a); }

  async do_chain({ follow, from, ends, L }) {
    follow();
    play.zap();
    ends.forEach((at) => { for (let i = 0; i < 5; i++) this.after(i * 0.055, () => this.s.bolt(from, at.clone().add(V(rand(-0.3, 0.3), rand(-0.3, 0.3), 0)), L.main, { width: 0.075, seconds: 0.2 })); });
    this.flash(L.hot, 0.2, 0.2);
    await this.clock.wait(0.13);
  }

  async throwing(a, { shots, time, arc, size, start = a.from }) {
    a.follow();
    play.whoosh();
    a.ends.forEach((at) => {
      for (let i = 0; i < shots; i++) {
        const to = shots > 1 ? at.clone().add(V(rand(-0.4, 0.4), rand(-0.4, 0.5), rand(-0.2, 0.2))) : at;
        this.after(i * 0.055, () => this.s.ball(start, to, a.type, { time, arc: rand(arc * 0.8, arc * 1.2), side: rand(-0.5, 0.5), size, shed: a.shed }));
      }
    });
    await this.clock.wait(time + (shots - 1) * 0.025);
  }
  do_orb(a) { return this.throwing(a, { shots: 1, time: 0.42, arc: 0.25, size: 0.62 }); }
  do_lob(a) { return this.throwing(a, { shots: 3, time: 0.5, arc: 2.5, size: 0.38 }); }
  do_volley(a) { return this.throwing(a, { shots: 5, time: 0.3, arc: 0.2, size: 0.24 }); }
  do_moon(a) {
    const start = a.from.clone().add(V(0, 1.6, 0));
    this.p.add(start, { life: 0.9, size: 3.4, colour: '#FFE3F4', power: 1.4 });
    return this.throwing(a, { shots: 1, time: 0.62, arc: 0.8, size: 0.95, start });
  }

  async do_sky({ follow, ends, L }) {
    follow();
    await this.clock.wait(0.2);
    play.zap();
    ends.forEach((at) => {
      for (let i = 0; i < 4; i++) {
        this.after(i * 0.07, () => {
          this.s.bolt(V(at.x + rand(-2, 2), 15, at.z - 2), V(at.x + rand(-0.3, 0.3), 0.1, at.z), L.main, { width: 0.16 - i * 0.02, seconds: 0.26, jag: 0.07, forks: 4 });
          this.s.ground(at, L.hot, 2.2, 0.4);
        });
      }
    });
    this.flash(L.hot, 0.45, 0.3);
    await this.clock.wait(0.1);
  }

  async do_meteor({ follow, ends, type, shed }) {
    follow();
    play.whoosh();
    ends.forEach((at) => { for (let i = 0; i < 6; i++) this.after(i * 0.075, () => this.s.fall(V(at.x + rand(-1.3, 1.3), 0, at.z + rand(-0.7, 0.7)), type, shed)); });
    await this.clock.wait(0.52);
  }

  async do_spikes({ follow, attacker, foes, ends, type, L, style }) {
    follow();
    play.quake();
    this.stage.shake(style === 'quake' ? 0.75 : 0.4);
    const a = attacker.feet();
    if (style === 'quake') for (let i = 0; i < 3; i++) this.after(i * 0.12, () => this.s.ground(a, L.main, 9, 0.9, 1.1));
    // A crack races along the ground first
    ends.forEach((b) => {
      for (let i = 0; i < 12; i++) {
        this.after(i * 0.022, () => {
          const at = V(lerp(a.x, b.x, i / 11), 0.05, lerp(a.z, b.z, i / 11));
          this.p.burst(at, 4, () => ({ life: rand(0.4, 0.8), size: rand(0.12, 0.3), colour: pick([L.main, L.deep]), shape: 'rock', glow: false, gravity: 12, spin: rand(-8, 8) }), 3, 1);
          this.p.add(at, { life: 0.7, size: 1, grow: 1, colour: L.main, alpha: 0.3, shape: 'smoke', glow: false, vy: 0.6 });
        });
      }
    });
    await this.clock.wait(0.28);
    foes.forEach((_, k) => { for (let i = 0; i < 8; i++) this.s.spire(ends[k], i, type); });
    await this.clock.wait(0.06);
  }
  do_quake(a) { return this.do_spikes(a); }

  async do_wave({ follow, attacker, foes, type }) {
    follow();
    play.beam();
    this.s.wave(attacker.home.z, foes[0] ? Math.sign(foes[0].actor.home.z - attacker.home.z) || -1 : -1, type);
    await this.clock.wait(0.62);
  }

  async do_gust({ follow, from, ends, aim, type, L }) {
    follow();
    play.whoosh();
    const n = this.p.count(110);
    for (let i = 0; i < n; i++) {
      this.after(i / n * 0.45, () => {
        const to = (pick(ends) ?? aim).clone().add(V(rand(-1.3, 1.3), rand(-0.9, 1.1), rand(-0.5, 0.5)));
        const start = from.clone().add(V(rand(-0.6, 0.6), rand(-0.5, 0.7), 0));
        const life = rand(0.3, 0.46);
        const mist = i % 5 === 0;
        this.p.add(start, {
          vx: (to.x - start.x) / life, vy: (to.y - start.y) / life, vz: (to.z - start.z) / life, life: life * 1.35, size: rand(0.2, 0.6), grow: 0.5, colour: pick([L.main, L.hot, L.main]), power: 1.3,
          shape: mist ? 'smoke' : i % 2 ? (type === 'Ice' ? 'snow' : L.shape) : 'spark', long: 1.5, follow: i % 2 === 0, spin: rand(-6, 6), alpha: mist ? 0.35 : 1,
        });
      });
    }
    if (type === 'Fire') this.heat(aim, 1.3, 1);
    await this.clock.wait(0.48);
  }

  async do_tornado({ follow, ends, type }) {
    follow();
    play.whoosh();
    ends.forEach((at) => this.s.funnel(at, type));
    await this.clock.wait(0.55);
  }

  async do_burst({ follow, attacker, from, ends, type, L }) {
    this.flash(L.hot, 0.5, 0.36);
    play.beam();
    this.s.ground(from, L.hot, 13, 0.75, 2.2);
    this.s.nova(attacker.centre(), L.main, 9, 0.6);
    this.stage.shake(0.35);
    follow();
    await this.clock.wait(0.24);
    if (type === 'Electric') ends.forEach((at) => this.s.bolt(from, at, L.main, { width: 0.09 }));
  }

  // Rings close in on the target, and space folds with them
  async do_crush({ follow, ends, L }) {
    follow();
    play.charge();
    ends.forEach((at) => {
      for (let i = 0; i < 4; i++) {
        this.after(i * 0.08, () => {
          const m = new T.Mesh(this.s.geo.ring, this.s.light(i % 2 ? L.main : L.hot, 1.6));
          m.position.copy(at);
          m.rotation.set(rand(0, 3), rand(0, 3), 0);
          const turn = rand(3, 6);
          this.s.show(m, 0.42, (k) => {
            m.scale.setScalar(2.3 * (1 - ease.in(k)) + 0.05);
            m.rotation.x += turn * 0.016;
            m.rotation.y += turn * 0.02;
            m.material.opacity = Math.min(1, k * 5);
          });
        });
      }
      this.after(0.12, () => this.ripple(at, -2.4, 0.4));
    });
    await this.clock.wait(0.5);
  }

  async do_shout({ follow, from, aim, L }) {
    follow();
    play.debuff();
    for (let i = 0; i < 5; i++) {
      this.after(i * 0.09, () => {
        const m = new T.Mesh(this.s.geo.ring, this.s.light(i % 2 ? L.main : L.hot, 1.3));
        this.s.show(m, 0.62, (k) => {
          m.position.lerpVectors(from, aim, k);
          m.scale.setScalar(0.4 + k * 2.2);
          m.lookAt(aim.x, aim.y, aim.z + 0.01);
          m.material.opacity = Math.sin(k * Math.PI);
        });
      });
    }
    this.ripple(from, 0.9, 0.8);
    await this.clock.wait(0.5);
  }
  do_song(a) { return this.do_shout(a); }

  // --- Support

  async do_powder({ follow, cast, L }) {
    follow();
    play.status();
    cast.forEach((t) => {
      const at = t.actor.centre();
      for (let i = 0; i < this.p.count(70); i++) this.after(rand(0, 0.35), () => this.p.add(V(at.x + rand(-1, 1), at.y + rand(1.1, 1.8), at.z + rand(-0.4, 0.5)), { vx: rand(-0.4, 0.4), vy: rand(-1.7, -0.7), life: rand(0.8, 1.5), size: rand(0.06, 0.2), colour: pick([L.main, L.hot]), power: 1.8, drag: 0.4 }));
    });
    await this.clock.wait(0.7);
  }

  async do_hex({ follow, cast, L }) {
    follow();
    play.status();
    cast.forEach((t) => { for (let i = 0; i < 3; i++) this.after(i * 0.1, () => this.s.halo(t.actor.centre(), L.main, 1.7 - i * 0.35, 0.45, 1.4)); });
    await this.clock.wait(0.45);
  }

  async do_field({ type, L }) {
    play.buff();
    this.stage.wide(0.5);
    this.flash(L.main, 0.25, 0.4);
    this.s.ground(V(), L.main, 13, 1.1, 1.8);
    for (let i = 0; i < this.p.count(80); i++) {
      const a = rand(0, TAU);
      const r = rand(1, 10);
      this.p.add(V(Math.cos(a) * r, 0.1, Math.sin(a) * r), { vy: rand(1, 4), life: rand(0.6, 1.3), size: rand(0.1, 0.35), colour: pick([L.main, L.hot]), power: 1.6, shape: L.shape, glow: !matte(type) });
    }
    await this.clock.wait(0.6);
  }

  async do_boost({ attacker, L }) {
    play.buff();
    this.rise(attacker, L.main);
    this.s.ground(attacker.feet(), L.main, 1.9, 0.7);
    await this.clock.wait(0.45);
  }
  async do_shield({ attacker }) { this.shield(attacker); await this.clock.wait(0.5); }
  async do_heal({ cast }) { cast.forEach((t) => this.heal(t.actor)); await this.clock.wait(0.5); }
  async do_cheer({ cast }) { play.buff(); cast.forEach((t) => this.rise(t.actor, '#FFE28A', 'star')); await this.clock.wait(0.5); }

  /* ---------- Other moments ---------- */

  shield(actor) { play.guard(); return this.s.shield(actor); }

  heal(actor) {
    play.heal();
    this.rise(actor, '#7CF5A5');
    this.s.ground(actor.feet(), '#7CF5A5', 1.7, 0.8, 1.1);
  }

  rise(actor, hex, shape = 'glow') {
    const at = actor.centre();
    for (let i = 0; i < this.p.count(36); i++) {
      this.after(rand(0, 0.4), () => {
        const a = rand(0, TAU);
        this.p.add(V(at.x + Math.cos(a) * rand(0.4, 1.1), rand(0.1, 0.8), at.z + Math.sin(a) * 0.6), { vy: rand(1.6, 3.4), life: rand(0.5, 0.95), size: rand(0.1, 0.34), colour: pick([hex, '#FFFFFF']), power: 1.8, shape, spin: rand(-3, 3) });
      });
    }
    this.aura(actor, hex, 0.7, 0.8);
  }

  // Stats changed: light streams up or down past them
  stat(actor, up) {
    if (up) play.buff(); else play.debuff();
    const hex = up ? '#FF9A6B' : '#6BA8FF';
    const at = actor.centre();
    for (let i = 0; i < this.p.count(30); i++) {
      this.after(rand(0, 0.35), () => {
        const a = rand(0, TAU);
        this.p.add(V(at.x + Math.cos(a) * rand(0.3, 1), up ? 0.1 : at.y + 1.2, at.z + Math.sin(a) * 0.55 + 0.1), { vy: (up ? 1 : -1) * rand(3, 5.5), life: rand(0.3, 0.55), size: rand(0.35, 0.8), colour: pick([hex, '#FFFFFF']), power: 1.7, shape: 'spark', long: 1.8, turn: 0 });
      });
    }
    this.aura(actor, hex, 0.8, 0.7);
    this.s.ground(actor.feet(), hex, 1.5, 0.6, 1.2);
  }

  status(actor, kind) {
    play.status();
    this.impact(actor, { par: 'Electric', brn: 'Fire', psn: 'Poison', tox: 'Poison', slp: 'Psychic', frz: 'Ice' }[kind] ?? 'Normal', { power: 0.02 });
  }

  async open(actor, mine) {
    const to = actor.feet().setY(1.1);
    if (!this.stage.calm) {
      play.whoosh();
      await this.s.pokeball(V(mine ? to.x - 5 : to.x + 4, 2.2, mine ? to.z + 6 : to.z - 7), to);
    }
    play.ball();
    this.flash('#FFFFFF', 0.12);
    this.p.add(to, { life: 0.3, size: 5, colour: '#DCE8FF', power: 2 });
    this.p.burst(to, 44, () => ({ life: rand(0.4, 0.9), size: rand(0.12, 0.4), colour: pick(['#FFFFFF', '#BFD4FF', '#FFE9A8']), power: 2.2, shape: pick(['glow', 'star']), drag: 2.4 }), 6);
    this.s.ground(actor.feet(), '#C7D8FF', 2.6, 0.6);
    this.stage.stadium.react('#CFE0FF', to, 90, 0.3);
  }

  confetti() {
    if (this.stage.calm) return;
    const colours = ['#5B6CFF', '#FDE68A', '#F87171', '#34D399', '#7DD3FC', '#FFFFFF'];
    for (let i = 0; i < this.p.count(320); i++) this.after(rand(0, 3), () => this.p.add(V(rand(-10, 10), rand(9, 12), rand(-7, 9)), { vx: rand(-1, 1), vy: rand(-3, -1.4), vz: rand(-0.5, 0.5), life: rand(3, 5), size: rand(0.14, 0.28), colour: pick(colours), shape: 'petal', glow: false, spin: rand(-7, 7), drag: 0.1, floor: true }));
  }

  /* ---------- Weather and terrain ---------- */

  setWeather(kind) {
    this.weather = kind;
    const look = this.stage.lens.look.uTint.value;
    const from = look.clone();
    const to = new T.Color({ rain: '#B9CAF0', sun: '#FFE8C4', sand: '#F0D9B0', snow: '#E0EEFF' }[kind] ?? '#FFFFFF');
    this.clock.tween(0.9, (k) => look.lerpColors(from, to, k));
  }

  setTerrain(kind) {
    const old = this.field;
    this.field = null;
    if (old) this.clock.tween(0.6, (k) => { old.mesh.material.uniforms.a.value = 1 - k; }).then(() => this.s.drop(old.mesh));
    const hex = { grassy: '#4ADE80', electric: '#FDE047', psychic: '#E879F9', misty: '#FBCFE8' }[kind];
    if (!hex) return;
    const field = this.field = { kind, hex, mesh: this.s.terrain(hex) };
    this.clock.tween(0.9, (k) => { field.mesh.material.uniforms.a.value = k; });
  }

  sky(dt) {
    if (this.stage.calm) return;
    const { p } = this;
    const { weather, field } = this;
    if (weather === 'rain') {
      p.stream(520, dt, () => p.add(V(rand(-11, 12), rand(8, 11), rand(-8, 12)), { vx: -1.6, vy: -19, life: 0.62, size: rand(0.3, 0.55), long: 2.4, colour: '#A9C8FF', power: 0.7, alpha: 0.55, shape: 'spark', follow: true }));
      p.stream(46, dt, () => p.burst(V(rand(-10, 10), 0.04, rand(-8, 9)), 3, { life: 0.25, size: 0.09, colour: '#D5E6FF', power: 0.9, gravity: 9 }, 1.4, 1));
    }
    if (weather === 'snow') p.stream(90, dt, () => p.add(V(rand(-11, 12), rand(7, 10), rand(-8, 12)), { vx: rand(-0.7, 0.4), vy: rand(-1.8, -0.9), life: 6, size: rand(0.05, 0.16), colour: '#FFFFFF', power: 0.9, shape: pick(['glow', 'snow']), spin: rand(-2, 2) }));
    if (weather === 'sand') p.stream(150, dt, () => p.add(V(-13, rand(0, 5), rand(-8, 11)), { vx: rand(11, 17), vy: rand(-0.6, 0.6), life: 1.9, size: rand(0.3, 1.3), colour: pick(['#D9B679', '#B98F55']), alpha: 0.16, shape: pick(['smoke', 'spark']), glow: false, follow: true }));
    if (weather === 'sun') p.stream(16, dt, () => p.add(V(rand(-10, 10), rand(1, 7), rand(-7, 8)), { vy: 0.35, life: 3, size: rand(0.1, 0.5), colour: '#FFD98A', power: 0.5, alpha: 0.5 }));
    if (field) {
      p.stream(16, dt, () => {
        const a = rand(0, TAU);
        const r = Math.sqrt(Math.random()) * 9;
        p.add(V(Math.cos(a) * r, 0.05, Math.sin(a) * r), { vy: rand(0.4, 1.1), vx: rand(-0.2, 0.2), life: rand(1.4, 2.6), size: rand(0.06, 0.2), colour: field.hex, power: 1.2, shape: field.kind === 'grassy' ? 'leaf' : 'glow', spin: rand(-2, 2) });
      });
    }
  }

  update(dt) {
    this.sky(dt);
    this.p.update(dt);
  }

  dispose() {
    this.s.dispose();
    this.p.dispose();
  }
}
