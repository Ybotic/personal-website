// The director: runs the whole Domain Expansion from cast to release.
//
//   cast      the page dims, cracks and is dragged toward the button
//   eyes      cut-in, 領域展開
//   detonate  impact frame, then the page shatters in slow motion
//   flight    through the light, into the domain
//   domain    free play until released
//   release   time stops, the hole collapses, every shard flies home
//
// The real page is never modified, only hidden under the canvas and made inert.

import { Vector2, Vector3, Quaternion } from '../../vendor/three.min.js';
import { Engine, FOV } from './engine.js';
import { Shards, HOLE } from './shards.js';
import { capturePage } from './capture.js';
import { Sound } from './audio.js';

const EYES = 1.9;
const DETONATE = 3.75;
const FLIGHT = 5.2;
const ARRIVE = 7.2;
const CHARGE = 1.6; // seconds of holding for Hollow Purple

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const ramp = (t, a, b) => smooth(seg(t, a, b));
const easeOut = (x) => 1 - (1 - x) ** 3;
const easeIn = (x) => x ** 3;
const mix = (a, b, t) => a + (b - a) * t;
const pulse = (t, at, decay) => (t < at ? 0 : Math.exp(-(t - at) / decay));
const backOut = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

// Brush lettering, cut down to the eight characters used
const FONT = `https://fonts.googleapis.com/css2?family=Yuji+Boku&text=${encodeURIComponent('領域展開無量空処')}&display=swap`;

let engine = null;
let busy = false;

// Called on hover, so the click itself starts without a wait
export function prepare() {
  if (engine) return engine.ready;
  if (!document.querySelector(`link[href="${FONT}"]`)) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FONT }));
  }
  const canvas = document.createElement('canvas');
  engine = new Engine(canvas);
  engine.canvas = canvas;
  engine.ready = engine.warmUp();
  engine.ready.catch(() => { engine = null; });
  canvas.addEventListener('webglcontextlost', () => { engine?.onLost?.(); engine = null; });
  return engine.ready;
}

const TEMPLATE = `
  <div class="domain-bar top"></div><div class="domain-bar bottom"></div>
  <div class="domain-cast" lang="ja" aria-hidden="true"><b>領</b><b>域</b><b>展</b><b>開</b></div>
  <div class="domain-title" aria-hidden="true">
    <div class="kanji" lang="ja"><b>無</b><b>量</b><b>空</b><b>処</b></div>
    <div class="line"></div>
    <div class="latin"><span>Domain Expansion</span><strong>Infinity</strong></div>
  </div>
  <div class="domain-hud">
    <p class="domain-hint"><span><i class="blue"></i>Hold to pull</span><span><i class="red"></i>Let go to repel</span><span><i class="purple"></i>Hold longer for Hollow Purple</span><span class="credit">Voice: VOICEVOX:青山龍星</span></p>
    <div class="domain-buttons">
      <button type="button" class="domain-mute" aria-pressed="false">Mute</button>
      <button type="button" class="domain-release">Release domain <kbd>Esc</kbd></button>
    </div>
  </div>`;

export async function expand(button) {
  if (busy) return;
  busy = true;
  let stage = null;
  try {
    const sound = new Sound(button.dataset.audio); // must be created during the click
    stage = new Stage(button, sound);
    await prepare();
    await stage.open();
  } catch (err) {
    stage?.close();
    throw err;
  } finally {
    busy = false;
  }
}

class Stage {
  constructor(button, sound) {
    this.button = button;
    this.sound = sound;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.t = 0;          // seconds since the cast
    this.inside = 0;     // seconds of domain time (slows down and stops)
    this.pull = 0;
    this.released = null;
    this.rings = [];
    this.pointer = new Vector2(0, 0);
    this.sway = new Vector2(0, 0);
    this.zoom = 0;
    this.dolly = 0;
    this.held = null;
    this.force = { pos: new Vector3(), amount: 0 };
    this.kick = 0;       // camera shake that fades on its own
    this.purple = -9;
    this.fired = new Set();
    this.slow = 0;
    this.frames = [];
    this.abort = new AbortController();
  }

  elements() {
    return [
      [...document.querySelectorAll('.grid > .tile')],
      [...document.querySelectorAll('.widgets > .fab:not(.domain-orb), .widget > summary, .widget[open] > .card, .team')],
    ];
  }

  async open() {
    this.engine = engine;
    this.shards = new Shards();
    this.done = new Promise((resolve) => { this.finish = resolve; });

    const root = this.root = document.createElement('div');
    root.className = 'domain';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Domain Expansion: Infinity');
    root.innerHTML = TEMPLATE;
    root.prepend(engine.canvas);
    root.classList.toggle('calm', this.calm);
    document.body.append(root);

    await this.takePage();
    this.shards.reset();
    this.engine.onLost = () => this.close();
    this.look = engine.look;
    this.resetLook();
    this.listen();

    document.querySelectorAll('.grid, .widgets').forEach((el) => { el.inert = true; });
    document.documentElement.classList.add('in-domain');

    if (this.calm) this.skipToDomain();
    else this.sound.cast(DETONATE - 0.2);
    this.last = performance.now();
    this.frame();
    root.classList.add('on');
    this.raf = requestAnimationFrame(this.loop);
    return this.done;
  }

  // Photograph the page and cut it into shards
  async takePage() {
    const { engine: e, root } = this;
    const w = this.width = root.clientWidth;
    const h = this.height = root.clientHeight;
    e.resize(w, h);
    const [tiles, widgets] = this.elements();
    const page = await capturePage(tiles, widgets, e.maxTexture);
    const orb = this.button.getBoundingClientRect();
    this.origin = { x: orb.left + orb.width / 2, y: orb.top + orb.height / 2 };
    this.shards.build(page, w, h, this.origin);
    e.setPage(page, this.shards);
    e.cut = true;
  }

  resetLook() {
    const l = this.look;
    for (const g of [l.gather, l.warp]) g.uAmount.value = 0;
    for (const b of [l.orb, l.hand]) { b.uPower.value = 0; b.uVoid.value = 0; }
    l.dust.uForm.value = 0;
    l.shared.uMass.value = 0;
    l.eyes.uShow.value = 0;
    this.engine.camera.up.set(0, 1, 0);
  }

  // Reduced motion: no cast, no flight, just a slow fade into a quiet domain
  skipToDomain() {
    this.t = ARRIVE + 4;
    this.pull = 1;
    this.shards.detonate();
    this.detonated = true;
    this.fired = new Set(['open', 'ring1', 'ring2', 'quiet', 'eyes', 'detonate', 'flight', 'arrive', 'hud', 'c0', 'c1', 'c2', 'c3']);
    for (let i = 0; i < 500; i++) this.shards.step(1 / 30, 0, 1, this.force);
    for (const s of this.shards.list) { s.v.set(0, 0, 0); s.w.set(0, 0, 0); }
    this.shards.save();
    this.sound.ambience();
    this.root.classList.add('hud');
  }

  /* ---------- Input ---------- */

  listen() {
    const { root } = this;
    const on = (target, type, fn, options = {}) => target.addEventListener(type, fn, { ...options, signal: this.abort.signal });
    const release = root.querySelector('.domain-release');
    const mute = root.querySelector('.domain-mute');

    on(release, 'click', () => this.release());
    on(mute, 'click', () => {
      this.sound.setMuted(!this.sound.muted);
      mute.setAttribute('aria-pressed', this.sound.muted);
      mute.textContent = this.sound.muted ? 'Unmute' : 'Mute';
    });
    on(window, 'keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); return this.release(); }
      const onButton = e.target.closest?.('.domain button');
      if (e.key === ' ' && !onButton) {
        e.preventDefault();
        if (!e.repeat) this.press();
      }
      if (/^(Arrow|Page|Home|End)/.test(e.key)) e.preventDefault(); // the page underneath must not scroll
    });
    on(window, 'keyup', (e) => { if (e.key === ' ') this.letGo(); });
    on(root, 'pointermove', (e) => this.aim(e));
    on(root, 'pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      this.aim(e);
      this.press();
    });
    on(window, 'pointerup', () => this.letGo());
    on(window, 'pointercancel', () => this.letGo());
    on(root, 'wheel', (e) => {
      e.preventDefault();
      this.zoom = clamp(this.zoom + e.deltaY * 0.0012, -1, 1);
    }, { passive: false });
    on(root, 'touchmove', (e) => e.preventDefault(), { passive: false });
    on(root, 'contextmenu', (e) => e.preventDefault());
    on(document, 'visibilitychange', () => {
      this.sound.pause(document.hidden);
      this.last = performance.now();
    });
    on(window, 'resize', () => {
      if (!root.clientWidth) return;
      this.width = root.clientWidth;
      this.height = root.clientHeight;
      this.engine.resize(this.width, this.height);
      this.engine.cut = true;
    });
    release.focus({ preventScroll: true });
  }

  aim(e) {
    this.pointer.set((e.clientX / this.width) * 2 - 1, 1 - (e.clientY / this.height) * 2);
  }

  get playing() { return this.t > ARRIVE + 0.6 && this.released === null; }

  press() {
    if (!this.playing || this.held !== null) return;
    this.held = 0;
    this.stopHum = this.sound.blue();
  }

  letGo() {
    if (this.held === null) return;
    const charge = clamp(this.held / CHARGE);
    this.held = null;
    this.stopHum?.();
    if (this.released !== null) return;
    const pos = this.force.pos;
    const at = this.project(pos);
    if (charge >= 1) {
      this.purple = this.t;
      this.purpleAt = pos.clone();
      this.shards.blast(pos, this.calm ? 9 : 34, 0.012);
      this.ring(at, 1.5, 1.1);
      this.ring(at, 0.8, 0.7, 0.16);
      this.shake(1);
      this.sound.purple();
    } else {
      this.shards.blast(pos, (this.calm ? 3 : 7) + charge * 15, 0.05);
      this.ring(at, 0.35 + charge * 0.6, 0.9);
      this.shake(0.15 + charge * 0.4);
      this.sound.red(charge);
    }
    this.repel = this.t;
  }

  release() {
    if (this.released !== null) return;
    this.letGo();
    this.released = 0;
    if (!this.detonated) {
      this.early = true; // nothing has broken yet: just heal the cracks
      this.crackAt = this.look.shards.uCrack.value;
      this.dimAt = this.look.shards.uDim.value;
    }
    this.root.classList.remove('hud', 'titled');
    this.root.classList.add('leaving');
    this.sound.freeze();
  }

  /* ---------- Helpers ---------- */

  once(name, fn) {
    if (this.fired.has(name)) return;
    this.fired.add(name);
    fn();
  }

  ring(at, strength, speed, delay = 0) {
    if (this.calm) return;
    this.rings.push({ at: at.clone(), strength, speed, age: -delay });
    if (this.rings.length > 4) this.rings.shift();
  }

  shake(amount) { if (!this.calm) this.kick = Math.max(this.kick, amount); }

  // World position -> 0..1 screen position
  project(pos) {
    const v = pos.clone().project(this.engine.camera);
    return new Vector2(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
  }

  /* ---------- Every frame ---------- */

  loop = (now) => {
    if (!this.root) return;
    const raw = (now - this.last) / 1000;
    this.last = now;
    this.dt = clamp(raw, 0.001, 0.05);
    try { this.frame(); } catch (err) { console.error(err); return this.close(); }
    this.watchSpeed(raw);
    if (this.root) this.raf = requestAnimationFrame(this.loop);
  };

  // Too slow for this device? Trade resolution for smoothness.
  watchSpeed(raw) {
    if (raw > 0.25 || !this.detonated || this.rebuilding) return;
    this.frames.push(raw);
    if (this.frames.length < 24) return;
    const typical = this.frames.sort((a, b) => a - b)[12];
    this.frames = [];
    if (typical > 0.021 && this.engine.quality > 0.4) {
      this.engine.quality *= typical > 0.034 ? 0.68 : 0.84;
      this.engine.resize(this.width, this.height);
    }
  }

  frame() {
    const dt = this.dt ?? 0.016;
    const s = this.look.shared;
    s.uTime.value = this.t;
    this.sway.lerp(this.pointer, 1 - Math.exp(-2.2 * dt));
    this.dolly += (this.zoom - this.dolly) * (1 - Math.exp(-3 * dt));
    this.kick *= Math.exp(-3.4 * dt);

    if (this.released !== null) {
      if (!this.rebuilding) this.released += dt;
      this.t += dt;
      if (this.early) this.healFrame(); else this.releaseFrame(dt);
    } else {
      this.t += dt;
      this.expandFrame(dt);
    }
    if (!this.root) return;

    const rings = this.look.final.uRings.value;
    rings.forEach((r) => r.set(0, 0, 0, 0));
    this.rings = this.rings.filter((r) => (r.age += dt) < 2.2);
    this.rings.forEach((r, i) => {
      if (r.age <= 0) return;
      rings[i].set(r.at.x, r.at.y, r.age * r.speed * (r.speed < 0 ? 1 : 1 + r.age * 0.6), r.strength * Math.exp(-r.age * 2) * seg(r.age, 0, 0.05));
    });

    this.shards.save();
    // Once the page is whole again, any hairline seam shows page colour, not space
    const sealed = !this.detonated || this.fired.has('sealed');
    this.engine.render({ sky: !sealed, dissolve: this.detonated && this.released === null && this.t > ARRIVE });
  }

  expandFrame(dt) {
    const { t, look: l, shards } = this;
    const calm = this.calm;
    const at = new Vector2(this.origin.x / this.width, 1 - this.origin.y / this.height);
    const f = l.final;

    /* Cues */
    if (t > 0.05) this.once('open', () => this.root.classList.add('bars'));
    if (t > 0.45) this.once('ring1', () => this.ring(at, 0.35, 0.5));
    if (t > 1.3) this.once('ring2', () => this.ring(at, 0.55, 0.6));
    if (t > EYES) this.once('eyes', () => { this.sound.slash(); this.sound.say('expansion'); });
    for (let i = 0; i < 4; i++) {
      if (t > EYES + 0.42 + i * 0.2) this.once(`c${i}`, () => {
        this.root.querySelectorAll('.domain-cast b')[i].classList.add('on');
        this.sound.slam(i);
        this.shake(0.22);
      });
    }
    if (t > DETONATE - 0.2) this.once('quiet', () => {
      this.root.querySelector('.domain-cast').classList.add('gone');
      this.sound.hush(0.06);
    });
    if (t > DETONATE) this.once('detonate', () => {
      this.detonated = true;
      shards.detonate();
      this.ring(at, 1.7, 1.15);
      this.ring(at, 1, 0.8, 0.14);
      this.shake(1.5);
      this.sound.detonate();
    });
    if (t > FLIGHT) this.once('flight', () => this.sound.flight(ARRIVE - FLIGHT));
    if (t > ARRIVE) this.once('arrive', () => {
      const centre = new Vector2(0.5, 0.5);
      this.ring(centre, 1.5, 0.9);
      this.ring(centre, 0.9, 0.55, 0.2);
      this.shake(0.9);
      this.sound.arrive();
      this.sound.say('infinity');
      this.root.classList.add('titled');
    });
    if (t > ARRIVE + 1.4) this.once('hud', () => {
      this.root.classList.add('hud');
      this.root.classList.remove('bars');
    });
    if (t > ARRIVE + 4.6) this.once('untitle', () => this.root.classList.remove('titled'));

    /* The page: dim, crack, get dragged in */
    const charge = seg(t, 0, DETONATE - 0.2);
    const p = l.shards;
    p.uDim.value = ramp(t, 0.1, 1.3) * 0.93;
    p.uOrbLight.value = ramp(t, 0.2, 1) * (1.2 + charge * 4) * (1 + 0.16 * Math.sin(t * 31) * charge);
    p.uCrack.value = mix(-3, shards.reach + 4, easeIn(seg(t, 0.35, DETONATE - 0.3)) * 0.55 + seg(t, 0.35, DETONATE - 0.3) * 0.45);
    p.uCrackGlow.value = t < DETONATE ? ramp(t, 0.3, 0.8) : pulse(t, DETONATE, 0.35);
    p.uLit.value = calm ? 1 : ramp(t, DETONATE, DETONATE + 0.9);
    p.uSolid.value = calm ? 1 : seg(t, DETONATE, DETONATE + 0.1);
    f.uPinch.value.set(at.x, at.y, t < DETONATE ? easeIn(charge) * 0.62 : -0.8 * pulse(t, DETONATE, 0.12), 0.2 + charge * 0.24);

    const orbSize = mix(0.4, 3.1, easeOut(seg(t, 0, 1.6))) + easeIn(charge) * 1.7;
    l.orb.uCentre.value.copy(shards.epicentre).setZ(0.05);
    l.orb.uSize.value = orbSize * (t < DETONATE - 0.2 ? 1 : 1 - ramp(t, DETONATE - 0.2, DETONATE - 0.02) * 0.92) + easeOut(seg(t, DETONATE, DETONATE + 0.5)) * 14;
    l.orb.uPower.value = t < DETONATE ? ramp(t, 0, 0.35) * (1 + charge) : 3 * pulse(t, DETONATE, 0.13);
    l.orb.uVoid.value = ramp(t, 0.8, 1.8) * (t < DETONATE ? 1 : 0);
    l.gather.uAmount.value = calm ? 0 : ramp(t, 0.15, 1.1) * (1 - ramp(t, DETONATE - 0.25, DETONATE - 0.05));
    l.gather.uTime.value = t * 0.75 + charge * charge * 1.4;

    /* The eyes */
    const e = l.eyes;
    e.uShow.value = calm || t < EYES || t > DETONATE ? 0 : 1;
    e.uOpen.value = easeOut(seg(t, EYES, EYES + 0.2)) * (1 - easeIn(seg(t, DETONATE - 0.24, DETONATE - 0.06)));
    e.uLid.value = Math.max(0.02, backOut(seg(t, EYES + 0.2, EYES + 0.62)));

    /* Time: burst, hang in slow motion, then rush */
    let rate = calm ? 0.25 : 1;
    if (!calm && t > DETONATE + 0.12) rate = mix(1, 0.09, ramp(t, DETONATE + 0.12, DETONATE + 0.4));
    if (!calm && t > FLIGHT - 0.35) rate = mix(0.09, 1.25, ramp(t, FLIGHT - 0.35, FLIGHT + 0.4));
    if (!calm && t > ARRIVE) rate = mix(1.25, 1, ramp(t, ARRIVE, ARRIVE + 1));
    if (this.detonated) {
      const d = dt * rate;
      this.inside += d;
      if (!calm) this.pull = 0.25 * ramp(t, FLIGHT, FLIGHT + 0.6) + 0.75 * ramp(t, ARRIVE - 0.9, ARRIVE + 0.8);
      this.handle(dt);
      shards.step(d, this.inside, this.pull, this.force);
    }

    /* Domain */
    const flight = ramp(t, FLIGHT, FLIGHT + 0.7) * (1 - ramp(t, ARRIVE - 0.12, ARRIVE + 0.25));
    const arrived = calm ? 1 : seg(t, ARRIVE - 0.15, ARRIVE + 1.1);
    l.shared.uMass.value = (calm ? 1 : clamp(backOut(arrived), 0, 1.4)) * 1.2 * (1 + 0.012 * Math.sin(t * 0.9));
    l.sky.uGlow.value = calm ? 0.8 : ramp(t, DETONATE, DETONATE + 0.5);
    l.sky.uLattice.value = calm ? 0.05 : 0.07 + 0.9 * flight + 0.7 * pulse(t, ARRIVE, 1.6) + 0.5 * pulse(t, this.purple, 1.2);
    l.warp.uAmount.value = calm ? 0 : flight;
    l.warp.uTime.value = (l.warp.uTime.value + dt * (0.5 + flight * 1.1)) % 1000;
    l.dust.uForm.value = calm ? 1 : seg(t, ARRIVE - 0.2, ARRIVE + 2.6);
    l.dust.uBurst.value = 0;
    this.tiltDisk(this.inside);

    /* Camera */
    this.moveCamera(calm ? 1 : ramp(t, FLIGHT + 0.6, ARRIVE + 1.6));
    const cam = this.engine.camera;
    const hang = ramp(t, DETONATE, DETONATE + 0.9) * (1 - ramp(t, FLIGHT - 0.1, FLIGHT + 0.8));
    cam.position.x += hang * 1.1;
    cam.position.z += hang * 1.6 - 3 * easeIn(charge) * (t < DETONATE ? 0.18 : 0);
    cam.rotation.z += hang * -0.07 + Math.sin(flight * Math.PI) * 0.09;
    cam.fov = FOV + 46 * flight + 8 * pulse(t, DETONATE, 0.2) - 9 * Math.sin(Math.PI * seg(t, ARRIVE - 0.05, ARRIVE + 0.9)) * (calm ? 0 : 1);
    this.shakeCamera(t < DETONATE - 0.2 ? easeIn(charge) * 0.55 : 0);

    /* Lens */
    const ink = !calm && ((t > DETONATE + 0.02 && t < DETONATE + 0.13) || (t > ARRIVE - 0.02 && t < ARRIVE + 0.05));
    f.uInk.value = ink ? 1 : 0;
    const inPurple = pulse(t, this.purple, 0.28);
    const flash = calm ? 0 : clamp(0.9 * pulse(t, DETONATE + 0.13, 0.13) * (t > DETONATE + 0.13 ? 1 : 0)
      + 0.95 * ramp(t, ARRIVE - 0.3, ARRIVE) * pulse(t, 0, 1e9) * (t < ARRIVE ? 1 : pulse(t, ARRIVE + 0.05, 0.28)));
    if (inPurple > 0.02 && !calm) f.uFlash.value.set(0.72, 0.45, 1, inPurple * 0.7);
    else f.uFlash.value.set(0.86, 0.93, 1, flash);
    f.uZoom.value.set(
      t < FLIGHT ? at.x : 0.5, t < FLIGHT ? at.y : 0.5,
      calm ? 0 : easeIn(charge) * 0.07 * (t < DETONATE ? 1 : 0) + 0.3 * pulse(t, DETONATE, 0.16) + 0.16 * flight + 0.2 * pulse(t, ARRIVE, 0.25) + inPurple * 0.14);
    f.uTone.value = calm ? 1 : ramp(t, DETONATE, DETONATE + 0.5);
    f.uBloom.value = calm ? 0.11 : ramp(t, 0.2, 1.2) * 0.1 + 0.06 * pulse(t, DETONATE, 0.5) + 0.05 * flight + 0.035;
    if (!calm) f.uBloom.value *= seg(t, 0, 0.4);
    f.uShutter.value = calm ? 0 : 0.9 * seg(t, DETONATE, DETONATE + 0.05);
    f.uFringe.value = calm ? 0 : easeIn(charge) * 0.05 * (t < DETONATE ? 1 : 0) + 0.12 * pulse(t, DETONATE, 0.4) + 0.022 * ramp(t, DETONATE, ARRIVE) + 0.07 * flight + 0.08 * inPurple;
    f.uGrey.value = t < DETONATE ? ramp(t, 0.1, 1.1) * 0.35 : 0;
    f.uVignette.value = ramp(t, 0.1, 1.4) * 0.62;
    f.uGrain.value = ramp(t, 0.2, 1) * 0.028;
  }

  // Blue, Red and Purple, following the pointer
  handle(dt) {
    const { look: l, force, engine: e } = this;
    const aim = new Vector3(this.pointer.x, this.pointer.y, 0.5).unproject(e.camera).sub(e.camera.position).normalize();
    const target = e.camera.position.clone().addScaledVector(aim, 15);
    force.pos.lerp(target, 1 - Math.exp(-14 * dt));
    if (this.held !== null) this.held += dt;
    const charge = this.held === null ? 0 : clamp(this.held / CHARGE);
    const blue = this.held === null ? 0 : ramp(this.held, 0, 0.25);
    const red = this.repel === undefined ? 0 : pulse(this.t, this.repel, 0.35);
    const purple = pulse(this.t, this.purple, 0.9);

    force.amount = blue * mix(36, 80, charge) * (this.calm ? 0.3 : 1);
    l.shared.uForcePos.value.copy(force.pos);
    l.dust.uForce.value = blue * mix(4, 9, charge) - red * 7 - purple * 9;

    const h = l.hand;
    if (purple > 0.03) {
      const age = this.t - this.purple;
      h.uCentre.value.lerpVectors(this.purpleAt, HOLE, easeOut(seg(age, 0.1, 1.2)) * 0.8);
      h.uSize.value = (this.calm ? 4 : 6) + easeOut(seg(age, 0, 0.8)) * (this.calm ? 3 : 22);
      h.uPower.value = purple * 2.2;
      h.uInner.value.set(1, 0.8, 1);
      h.uOuter.value.set(0.6, 0.12, 1);
      h.uVoid.value = 0;
      l.shards.uForceColor.value.set(9, 2, 14).multiplyScalar(purple);
    } else {
      // Blue turns purple as red joins it
      h.uCentre.value.copy(force.pos);
      h.uSize.value = this.held === null ? 2.4 + (1 - red) * 5 : 2.2 + charge * 2.6 + Math.sin(this.t * 24) * 0.12 * charge;
      h.uPower.value = this.held === null ? red * 1.5 : blue * (0.8 + charge * 0.9);
      const hot = this.held === null ? 1 : charge * 0.62;
      h.uInner.value.set(mix(0.6, 1, hot), mix(0.9, 0.75, hot), mix(1, this.held === null ? 0.6 : 1, hot));
      h.uOuter.value.set(mix(0.06, 1, hot), mix(0.32, 0.08, hot), mix(1, this.held === null ? 0.12 : 1, hot));
      h.uVoid.value = 0;
      l.shards.uForceColor.value.copy(h.uOuter.value).multiplyScalar(h.uPower.value * 5);
    }
  }

  tiltDisk(time) {
    const x = 0.13 + Math.sin(time * 0.11) * 0.05;
    const z = -0.24 + Math.sin(time * 0.07) * 0.08;
    const [cx, sx, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(z), Math.sin(z)];
    this.look.sky.uDiskRot.value.set(cz, sz, 0, -sz * cx, cz * cx, sx, sz * sx, -cz * sx, cx);
  }

  // amount 0: square on to the page. 1: floating around the black hole.
  moveCamera(amount) {
    const cam = this.engine.camera;
    const home = this.engine.homeDistance;
    const t = this.inside;
    const ease = this.calm ? 0.3 : 1;
    const yaw = (this.sway.x * 0.5 + Math.sin(t * 0.09) * 0.24) * amount * ease;
    const pitch = (this.sway.y * 0.26 + Math.sin(t * 0.13) * 0.08 + 0.05) * amount * ease;
    const portrait = clamp(1.25 / cam.aspect, 1, 1.9);
    const range = mix(home - HOLE.z, 24.5 * mix(1, portrait, 0.6) + this.dolly * 9, amount);
    cam.position.set(
      Math.sin(yaw) * Math.cos(pitch) * range,
      Math.sin(pitch) * range,
      Math.cos(yaw) * Math.cos(pitch) * range,
    ).add(HOLE);
    cam.lookAt(HOLE);
    cam.fov = FOV;
  }

  shakeCamera(rumble) {
    if (this.calm) return;
    const power = this.kick + rumble * 0.4;
    if (power < 0.002) return;
    const cam = this.engine.camera;
    const { t } = this;
    cam.position.x += (Math.sin(t * 71) + Math.sin(t * 113 + 2)) * 0.07 * power;
    cam.position.y += (Math.sin(t * 83 + 1) + Math.sin(t * 127)) * 0.07 * power;
    cam.rotation.z += Math.sin(t * 61) * 0.008 * power;
  }

  /* ---------- Release ---------- */

  releaseFrame(dt) {
    const { look: l, shards, calm } = this;
    const r = this.released;
    const f = l.final;
    const CLOSE = 0.5;                              // shards start for home
    const SHUT = CLOSE + shards.assembleTime;       // the last one lands
    const END = SHUT + 0.95;

    const stop = 1 - ramp(r, 0, 0.4);
    this.inside += dt * stop * (calm ? 0.25 : 1);
    this.force.amount = 0;
    this.handleOff ??= [l.hand.uPower.value, l.dust.uForce.value];
    l.hand.uPower.value = this.handleOff[0] * (1 - seg(r, 0, 0.25));
    l.dust.uForce.value = this.handleOff[1] * (1 - seg(r, 0, 0.4));
    l.shards.uForceColor.value.multiplyScalar(Math.exp(-9 * dt));

    if (r < CLOSE) shards.step(dt * stop, this.inside, this.pull * stop, this.force);
    else {
      if (!this.fired.has('recall')) {
        this.fired.add('recall');
        this.rebuilding = true;
        // The layout may have changed since the cast (window resized, a new
        // song): photograph it again, so what we rebuild is what is there now
        this.takePage().catch((err) => console.warn(err)).finally(() => {
          shards.recall();
          this.rebuilding = false;
          this.last = performance.now();
        });
      }
      if (!this.rebuilding) {
        const landed = shards.assemble(r - CLOSE);
        if (landed && Math.random() < 0.6) this.sound.land(landed);
      }
    }
    if (r > 0.02) this.once('stop', () => this.ring(new Vector2(0.5, 0.5), 0.5, 0.7));
    if (r > 1.45) this.once('collapse', () => {
      this.ring(new Vector2(0.5, 0.5), 1.2, 0.95);
      this.shake(0.7);
    });
    const at = new Vector2(this.origin.x / this.width, 1 - this.origin.y / this.height);
    if (r > SHUT) this.once('sealed', () => {
      this.ring(at, 0.6, 0.9);
      this.sound.sealed();
      });

    /* The hole swells, then collapses to nothing */
    this.massAt ??= l.shared.uMass.value;
    const fall = easeIn(seg(r, 0.75, 1.45));
    l.shared.uMass.value = this.massAt * (1 + 0.3 * ramp(r, 0.3, 0.8)) * (1 - fall);
    l.dust.uForm.value = Math.min(l.dust.uForm.value, 1 - ramp(r, 0.55, 1.5));
    l.sky.uLattice.value = mix(l.sky.uLattice.value, calm ? 0 : 0.9 * Math.sin(Math.PI * seg(r, 0.3, 1.6)), 0.2);
    l.sky.uGlow.value = 1 - 0.35 * ramp(r, 1.45, 2.4);
    l.warp.uAmount.value *= Math.exp(-5 * dt);
    l.orb.uPower.value = Math.max(0, Math.sin(Math.PI * seg(r, SHUT - 1.3, SHUT + 0.5))) * 1.3 + (calm ? 0 : pulse(r, 1.43, 0.12) * 2.4);
    if (r < 1.9) { l.orb.uCentre.value.copy(HOLE); l.orb.uSize.value = 5 + 26 * easeOut(seg(r, 1.43, 1.9)); }
    else { l.orb.uCentre.value.copy(shards.epicentre).setZ(0.05); l.orb.uSize.value = 3; }
    l.orb.uVoid.value = 0;

    /* Back to paper */
    const p = l.shards;
    const paper = ramp(r, SHUT - 0.95, SHUT + 0.05);
    p.uLit.value = Math.min(p.uLit.value, 1 - paper);
    p.uDim.value = 1 - ramp(r, SHUT - 0.35, SHUT + 0.6);
    p.uOrbLight.value = 2.4 * paper;
    p.uSolid.value = Math.min(p.uSolid.value, 1 - ramp(r, SHUT - 0.5, SHUT));
    p.uCrack.value = mix(shards.reach + 4, -3, ramp(r, SHUT - 0.05, SHUT + 0.6));
    p.uCrackGlow.value = ramp(r, SHUT - 1.1, SHUT - 0.3) * (1 - ramp(r, SHUT + 0.35, SHUT + 0.65));

    /* Camera glides back to exactly where it started */
    if (r < CLOSE) {
      this.moveCamera(1);
      this.fovAt ??= this.engine.camera.fov;
    } else {
      const cam = this.engine.camera;
      this.moveCamera(1);
      const from = cam.position.clone();
      const fromQ = cam.quaternion.clone();
      const k = ramp(r, CLOSE + 0.35, SHUT - 0.45);
      cam.position.lerpVectors(from, new Vector3(0, 0, this.engine.homeDistance), k);
      cam.quaternion.slerpQuaternions(fromQ, new Quaternion(), k);
    }
    this.engine.camera.fov = FOV + (calm ? 0 : 14 * Math.sin(Math.PI * seg(r, 0.5, 2.2)));
    if (r < SHUT) this.shakeCamera(0);

    f.uInk.value = 0;
    f.uFlash.value.set(0.86, 0.93, 1, calm ? 0 : 0.75 * pulse(r, 1.45, 0.16));
    f.uPinch.value.set(0.5, 0.5, calm ? 0 : 0.7 * easeIn(seg(r, 0.5, 1.42)) * (r < 1.45 ? 1 : 0), 0.38);
    f.uZoom.value.set(0.5, 0.5, calm ? 0 : -0.13 * Math.sin(Math.PI * seg(r, 0.6, 2)));
    f.uGrey.value = 0.75 * ramp(r, 0, 0.3) * (1 - ramp(r, 0.6, 1.2));
    f.uTone.value = 1 - ramp(r, SHUT - 0.75, SHUT);
    f.uShutter.value = calm ? 0 : 0.9 * (1 - seg(r, SHUT - 0.2, SHUT));
    f.uFringe.value = calm ? 0 : 0.03 * (1 - ramp(r, SHUT - 0.6, SHUT));
    f.uBloom.value = 0.12 * (1 - ramp(r, SHUT, SHUT + 0.6));
    f.uVignette.value = 0.62 * (1 - ramp(r, SHUT - 0.3, SHUT + 0.6));
    f.uGrain.value = 0.028 * (1 - ramp(r, SHUT - 0.5, SHUT + 0.3));

    if (r > END) this.fadeOut();
  }

  // Released before anything broke: the cracks simply close again
  healFrame() {
    const { look: l } = this;
    const r = this.released;
    const k = 1 - ramp(r, 0, 0.7);
    const p = l.shards;
    p.uCrack.value = mix(-3, this.crackAt, k);
    p.uDim.value = this.dimAt * k;
    this.healFrom ??= {
      orb: l.orb.uPower.value, gather: l.gather.uAmount.value, pinch: l.final.uPinch.value.z,
      zoom: l.final.uZoom.value.z, open: l.eyes.uOpen.value,
    };
    l.orb.uPower.value = this.healFrom.orb * k;
    l.gather.uAmount.value = this.healFrom.gather * k;
    l.final.uPinch.value.z = this.healFrom.pinch * k;
    l.final.uZoom.value.z = this.healFrom.zoom * k;
    l.eyes.uOpen.value = this.healFrom.open * (1 - seg(r, 0, 0.2));
    if (r > 0.2) l.eyes.uShow.value = 0;
    for (const name of ['uFringe', 'uGrey', 'uVignette', 'uGrain', 'uBloom']) l.final[name].value *= 0.9;
    this.moveCamera(0);
    this.root.classList.remove('bars');
    if (r > 0.75) this.fadeOut();
  }

  // The canvas now matches the page underneath, so a short fade is invisible
  fadeOut() {
    if (this.fading) return;
    this.fading = true;
    document.documentElement.classList.remove('in-domain');
    this.root.classList.add('off');
    setTimeout(() => this.close(), this.calm ? 850 : 380);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    document.documentElement.classList.remove('in-domain');
    document.querySelectorAll('.grid, .widgets').forEach((el) => { el.inert = false; });
    this.root?.remove();
    this.root = null;
    this.engine?.rest();
    this.shards?.dispose();
    if (this.engine) this.engine.onLost = null;
    this.button.focus({ preventScroll: true });
    // Let the last chime ring out before closing the audio
    this.sound.cancelPending();
    setTimeout(() => this.sound.ctx.close(), 3500);
    this.finish?.();
  }
}
