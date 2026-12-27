// The arena for devices that can't run the 3D one: a painted backdrop, the
// sprites as ordinary images, and effects on a 2D canvas. It answers the same
// calls as LiveStage, so the battle itself never notices the difference.

import { Fx } from './flat-effects.js';
import { paintScene } from './flat-scene.js';
import { play, cry } from '../sound.js';
import { spriteUrls } from '../sprites.js';

const SLOTS = ['p2a', 'p2b', 'p1a', 'p1b'];
const mine = (slot) => slot[1] === '1';

export class FlatStage {
  constructor(host, { mood, calm }) {
    this.host = host;
    this.calm = calm;
    this.mood = mood;
    this.speed = 1;
    const el = this.el = document.createElement('div');
    el.className = 'flat';
    el.innerHTML = `<canvas class="flat-scene"></canvas><div class="flat-mons"></div><canvas class="flat-fx"></canvas>`;
    host.prepend(el);
    this.box = el.querySelector('.flat-mons');
    this.fx = new Fx(el.querySelector('.flat-fx'), { calm, speed: () => this.speed });
    this.fx.shaker = (power, ms) => this.shake(power, ms);
    this.mons = {};
    this.resizer = new ResizeObserver(() => { paintScene(el.querySelector('.flat-scene'), mood, this.name === 'title' ? 0.52 : 0.38); this.fx.resize(); this.onFrame?.(); });
    this.resizer.observe(host);
  }

  set rate(v) { this.speed = v; }
  wait(seconds) { return new Promise((r) => { setTimeout(r, seconds * 1000 / this.speed); }); }
  scene(name) { this.name = name; this.el.dataset.scene = name; }
  settle() {}
  wide() {}
  crowd() {}

  async load(slot, species) {
    this.mons[slot]?.remove();
    const img = this.mons[slot] = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.dataset.slot = slot;
    img.hidden = true;
    img.species = species;
    const urls = spriteUrls(species.id, mine(slot) && !slot.startsWith('team'));
    img.onerror = () => { const next = urls.shift(); if (next) img.src = next; };
    img.src = urls.shift();
    this.box.append(img);
    await Promise.race([img.decode().catch(() => {}), this.wait(2)]);
    return img;
  }

  async team(list) {
    this.scene('title');
    await Promise.all(list.map(async (s, i) => { (await this.load(`team${i}`, s)).hidden = false; }));
  }
  hover() {}

  where(slot) {
    const a = this.host.getBoundingClientRect();
    const b = this.mons[slot]?.getBoundingClientRect();
    if (!b?.height) return { x: a.width / 2, y: a.height / 2, w: 90, h: 90 };
    return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2, w: b.width, h: b.height };
  }

  motion(slot, frames, ms, more = {}) {
    const img = this.mons[slot];
    if (!img) return Promise.resolve();
    return img.animate(frames, { duration: ms / this.speed, easing: 'ease-out', ...more }).finished.catch(() => {});
  }

  shake(power, ms = 350) {
    if (this.calm) return;
    const step = () => ({ transform: `translate(${(Math.random() - 0.5) * 24 * power}px, ${(Math.random() - 0.5) * 24 * power}px)` });
    this.el.animate([step(), step(), step(), step(), { transform: 'none' }], { duration: ms / this.speed });
  }

  async enter(slot) {
    const img = this.mons[slot];
    const at = this.where(slot);
    play.ball();
    img.hidden = false;
    cry(img.species);
    this.fx.burst(at.x, at.y, 'Fairy', { n: 24 });
    await this.motion(slot, [{ transform: 'scale(.1)', opacity: 0 }, { transform: 'none', opacity: 1 }], 450);
  }

  async recall(slot) {
    if (!this.mons[slot] || this.mons[slot].hidden) return;
    play.ball();
    await this.motion(slot, [{ transform: 'none' }, { transform: 'scale(.05)', opacity: 0 }], 300);
    this.mons[slot].hidden = true;
  }

  async faint(slot) {
    play.faint();
    cry(this.mons[slot].species, 0.72);
    await this.motion(slot, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(60%)', opacity: 0, filter: 'grayscale(1)' }], 800, { easing: 'ease-in' });
    this.mons[slot].hidden = true;
  }

  async change(slot, species, mega) {
    const at = this.where(slot);
    if (mega) { play.slam(); this.fx.flash('#F0ABFC', 0.5); this.fx.burst(at.x, at.y, 'Psychic', { n: 50, speed: 420 }); cry(species); }
    (await this.load(slot, species)).hidden = false;
    await this.wait(mega ? 0.7 : 0.2);
  }

  async attack(move, slot, targets) {
    const from = this.where(slot);
    const live = targets.filter((t) => t.slot !== slot && this.mons[t.slot]);
    await this.fx.attack(move, from, live.map((t) => this.where(t.slot)), {
      where: () => this.where(slot),
      lunge: (to, ms) => {
        this.motion(slot, [{ transform: 'none' }, { transform: `translate(${(to.x - from.x) * 0.7}px, ${(to.y - from.y) * 0.7}px)`, offset: 0.5 }, { transform: 'none' }], ms * 2);
        return this.wait(ms / 1000);
      },
    });
    live.forEach((t) => {
      if (t.outcome === 'miss') this.motion(t.slot, [{ transform: 'none' }, { transform: `translateX(${t.slot[2] === 'a' ? -46 : 46}px)` }, { transform: 'none' }], 460);
      if (t.outcome === 'blocked') this.fx.shield(this.where(t.slot));
    });
  }

  hit(slot, { type = null, power, effect = 1 }) {
    const at = this.where(slot);
    play.hit(type ? power : power * 0.3, effect);
    if (type) { this.fx.impact(at, type, power, effect); if (power > 0.12) this.shake(power); }
    this.motion(slot, [{ filter: 'none' }, { filter: 'brightness(3)', transform: `translateX(${mine(slot) ? -10 : 10}px)` }, { filter: 'none' }, { filter: 'brightness(2)' }, { filter: 'none' }], 420);
  }

  guard(slot) { this.fx.shield(this.where(slot)); }
  heal(slot) { play.heal(); this.fx.sparkle(this.where(slot), '#86EFAC'); }
  stat(slot, up) { this.fx.stat(this.where(slot), up ? 1 : -1); }
  status(slot, kind) { play.status(); const at = this.where(slot); this.fx.burst(at.x, at.y, { par: 'Electric', brn: 'Fire', psn: 'Poison', tox: 'Poison', slp: 'Psychic', frz: 'Ice' }[kind] ?? 'Normal', { n: 16 }); }
  stuck(slot) { this.motion(slot, [{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], 260); }
  weather(kind) { this.fx.setWeather(kind); }
  terrain(kind) { this.el.dataset.terrain = kind ?? ''; }
  mark(list) { SLOTS.forEach((s) => { const m = list.find((x) => x.slot === s); if (this.mons[s]) this.mons[s].style.filter = m ? `drop-shadow(0 0 9px ${m.colour})` : ''; }); }

  victory() { this.fx.confetti(); }
  defeat() { this.el.style.filter = 'saturate(.2) brightness(.6)'; }
  sweep() {
    this.el.style.filter = '';
    Object.values(this.mons).forEach((m) => m.remove());
    this.mons = {};
    this.fx.setWeather(null);
    this.terrain(null);
  }

  destroy() {
    this.resizer.disconnect();
    this.fx.stop();
    this.el.remove();
  }
}
