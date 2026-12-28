// What the battle asks of the 3D arena: enter, attack, get hit, faint, and so
// on. FlatStage (flat.js) answers the same calls without WebGL.

import * as T from '../../../vendor/three.min.js';
import { Stage } from './stage.js';
import { ease, clamp, rand } from './clock.js';
import { V } from './shapes.js';
import { play, cry, peek } from '../sound.js';
import { spriteUrls } from '../sprites.js';

const slotOf = (s) => s[1] === '1';

export class LiveStage extends Stage {
  set rate(value) { this.clock.rate = value; }
  wait(seconds) { return this.clock.wait(seconds); }

  /* ---------- Coming and going ---------- */

  async load(slot, species) {
    const actor = await this.put(slot, species, spriteUrls(species.id, slotOf(slot)));
    actor.reset();
    return actor;
  }

  async enter(slot) {
    const actor = this.actors[slot];
    this.shot(actor.centre(), 0.2, 0.5);
    await this.effects.open(actor, slotOf(slot));
    actor.show(true);
    cry(actor.species);
    await actor.act(() => this.clock.tween(0.62, (_, x) => {
      actor.scale = x < 0.55 ? ease.out(x / 0.55) * 1.1 : 1.1 - 0.1 * ease.inOut((x - 0.55) / 0.45);
      actor.squash = 1 + Math.sin(x * Math.PI * 2) * 0.06;
      actor.u.uGlowing.value = 1 - clamp((x - 0.35) / 0.65);
    }, ease.linear));
    actor.scale = 1;
    actor.u.uGlowing.value = 0;
    this.wide(0.7);
    await this.wait(0.35);
  }

  async recall(slot) {
    const actor = this.actors[slot];
    if (!actor?.shown) return;
    play.ball();
    actor.u.uGlow.value.set(3.2, 0.5, 0.5);
    await actor.act(() => this.clock.tween(0.4, (k) => { actor.u.uGlowing.value = Math.min(1, k * 2.5); actor.scale = 1 - ease.in(k) * 0.96; }, ease.linear));
    actor.show(false);
    actor.scale = 1;
    actor.u.uGlow.value.set(3, 3, 3.4);
  }

  async faint(slot) {
    const actor = this.actors[slot];
    if (!actor?.shown) return;
    actor.fallen = true;
    this.shot(actor.centre(), 0.3, 0.5, { fov: -4 });
    this.stadium.dim = 0.55;
    await this.wait(0.25);
    play.faint();
    cry(actor.species, 0.72);
    actor.u.uGlow.value.set(0.7, 0.8, 1.6);
    const side = slot[2] === 'a' ? -1 : 1;
    // Knees go, then it sinks and comes apart into light
    await this.clock.tween(0.42, (k) => { actor.squash = 1 - 0.12 * k; actor.u.uSway.value = side * 0.1 * k; actor.u.uGrey.value = k * 0.6; actor.u.uBreath.value = 1 - k; }, ease.out);
    let n = 0;
    await this.clock.tween(1.05, (k) => {
      actor.squash = 0.88 - 0.24 * k;
      actor.u.uFade.value = k;
      actor.u.uGrey.value = 0.6 + 0.4 * k;
      if (n++ % 2) return;
      const at = actor.centre();
      this.effects.p.add(V(at.x + rand(-0.8, 0.8), at.y - actor.height * 0.5 + actor.height * k * 0.9, at.z), { vy: rand(0.8, 2.2), life: rand(0.7, 1.4), size: rand(0.08, 0.26), colour: '#A9C0FF', power: 1.7 });
    }, ease.linear);
    actor.show(false);
    this.stadium.dim = 1;
    this.wide(0.7);
  }

  async change(slot, species, mega) {
    const old = this.actors[slot];
    if (!old) return;
    if (mega && !this.calm) {
      this.shot(old.centre(), 0.42, 0.6, { fov: -7 });
      this.stadium.dim = 0.35;
      play.charge();
      const { s, p } = this.effects;
      s.void(old.centre(), Math.max(1.2, old.height * 0.75), '#2A0B4E', '#FF7AE0', 1.25);
      for (let i = 0; i < 5; i++) this.effects.after(i * 0.16, () => { s.halo(old.centre(), ['#FF7AE0', '#7DD3FC', '#FDE68A'][i % 3], 2.4 - i * 0.3, 0.45); this.effects.ripple(old.centre(), -1.2, 0.4); });
      for (let i = 0; i < p.count(90); i++) {
        this.effects.after(rand(0, 0.8), () => {
          const at = old.centre();
          const a = rand(0, 6.28);
          const r = rand(1.6, 3.2);
          p.add(V(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r * 0.8, at.z), { vx: -Math.cos(a) * r * 2.4, vy: -Math.sin(a) * r * 2, life: 0.4, size: rand(0.12, 0.34), colour: ['#FF7AE0', '#7DD3FC', '#FDE68A', '#FFFFFF'][i % 4], power: 2.2 });
        });
      }
      await old.act(() => this.clock.tween(1.05, (k) => { old.u.uGlowing.value = k; old.scale = 1 + k * 0.08; }, ease.in));
    }
    const actor = await this.load(slot, species);
    actor.show(true);
    if (!mega || this.calm) { this.effects.s.halo(actor.centre(), '#FFFFFF', 1.8, 0.4); return; }
    const at = actor.centre();
    play.slam();
    cry(species);
    this.stadium.dim = 1;
    this.effects.flash('#FFE6FB', 0.6, 0.45);
    this.effects.s.nova(at, '#FF7AE0', 7, 0.7);
    this.effects.s.ground(actor.feet(), '#F5B8FF', 6, 0.9, 2);
    this.effects.ripple(at, 2, 1);
    this.effects.p.burst(at, 90, () => ({ life: rand(0.5, 1.2), size: rand(0.12, 0.45), colour: ['#FF7AE0', '#7DD3FC', '#FDE68A', '#FFFFFF'][Math.floor(rand(0, 4))], power: 2.2, shape: 'star', drag: 2.2, spin: rand(-4, 4) }), 9);
    this.stadium.react('#FF9BEA', at, 200, 0.8);
    this.shake(0.6);
    await actor.act(() => this.clock.tween(0.6, (k, x) => { actor.u.uGlowing.value = 1 - x; actor.scale = 1.3 - 0.3 * k; }, ease.out));
    await this.wait(0.45);
    this.wide(0.8);
  }

  /* ---------- Fighting ---------- */

  async attack(move, slot, targets) {
    const attacker = this.actors[slot];
    const list = targets.map((t) => ({ actor: this.actors[t.slot], outcome: t.outcome })).filter((t) => t.actor);
    if (!attacker?.shown) return;
    await this.effects.attack(move, attacker, list);
    for (const t of list) {
      if (t.outcome === 'miss') this.dodge(t.actor);
      if (t.outcome === 'blocked') { this.effects.shield(t.actor); this.stadium.react('#6EE7B7', t.actor.centre(), 60, 0.15); }
      if (t.outcome === 'immune') this.effects.s.halo(t.actor.centre(), '#C7CEE8', 1.3, 0.4, 0.8);
    }
  }

  dodge(actor) {
    const side = actor.slot[2] === 'a' ? -1 : 1;
    actor.act(() => this.clock.tween(0.55, (_, x) => {
      const k = Math.sin(x * Math.PI);
      actor.offset.set(side * 1.05 * k, 0.28 * k, 0);
      actor.u.uSway.value = -side * 0.2 * k;
    }, ease.linear));
  }

  // From the battle: how much HP went, how effective it was, whether it was critical
  hit(slot, { type = null, power, effect = 1, crit = false }) {
    const actor = this.actors[slot];
    if (!actor?.shown) return;
    play.hit(type ? power : power * 0.3, effect);
    if (type) this.effects.impact(actor, type, { power, effect, crit });
    const push = (slotOf(slot) ? 1 : -1) * (0.12 + power * 0.75) * (type ? 1 : 0.4);
    const side = actor.slot[2] === 'a' ? -0.35 : 0.35;
    actor.u.uGlow.value.set(2.6, 2.6, 2.8);
    actor.act(() => this.clock.tween(0.62, (_, x) => {
      const k = x < 0.14 ? x / 0.14 : 1 - ease.inOut((x - 0.14) / 0.86);
      actor.offset.set(push * side + Math.sin(x * 70) * 0.05 * k, 0, push * k);
      actor.offset.x *= k;
      actor.squash = 1 - 0.13 * k * clamp(power * 2 + 0.3);
      actor.u.uSway.value = push * 0.13 * k;
      actor.u.uGlowing.value = x < 0.07 ? 0.95 : x > 0.2 && x < 0.27 ? 0.5 : 0;
    }, ease.linear)).then(() => { actor.u.uGlowing.value = 0; actor.u.uGlow.value.set(3, 3, 3.4); });
  }

  guard(slot) { if (this.actors[slot]) this.effects.shield(this.actors[slot]); }
  heal(slot) { if (this.actors[slot]) this.effects.heal(this.actors[slot]); }
  stat(slot, up) { if (this.actors[slot]) this.effects.stat(this.actors[slot], up); }
  status(slot, kind) { if (this.actors[slot]) this.effects.status(this.actors[slot], kind); }
  stuck(slot) {
    const a = this.actors[slot];
    if (a) a.act(() => this.clock.tween(0.5, (_, x) => { a.offset.x = Math.sin(x * 40) * 0.07 * (1 - x); }, ease.linear));
  }
  weather(kind) { this.effects.setWeather(kind); }
  terrain(kind) { this.effects.setTerrain(kind); }

  /* ---------- Choosing ---------- */

  // Rings on the floor: who is deciding, and who could be targeted
  mark(list) {
    this.marks?.forEach((m) => { m.removeFromParent(); m.material.dispose(); });
    this.marks = list.filter(({ slot }) => this.actors[slot]?.shown).map(({ slot, colour }) => {
      const actor = this.actors[slot];
      const m = this.effects.s.marker(colour);
      const size = clamp(actor.size.x * 1.15, 1.9, 3.6);
      m.rotation.x = -Math.PI / 2;
      m.position.set(actor.home.x, 0.035, actor.home.z);
      m.scale.set(size, size, 1);
      m.renderOrder = 4;
      this.stadium.scene.add(m);
      return m;
    });
  }

  /* ---------- Beginnings and endings ---------- */

  async team(list) {
    this.scene('title');
    await Promise.all(list.map(async (species, i) => {
      const actor = await this.put(`team${i}`, species, spriteUrls(species.id)).catch(() => null);
      if (!actor || actor.gone) return;
      actor.reset();
      actor.show(true);
      if (this.calm) return;
      actor.scale = 0.001;
      this.clock.tween(0.55, (k) => { actor.scale = Math.max(0.001, k); }, ease.back, 0.1 + i * 0.09);
    }));
  }

  // Team selection: bring one forward and send the last one back
  feature(index, species) {
    if (this.featured === index && this.name === 'roster') return;
    this.featured = index;
    peek(null);
    // Someone from outside the team (the expanded roster) visits while looked at
    for (const slot of Object.keys(this.actors)) if (+slot[4] > 5 || slot.length > 5) { this.actors[slot].dispose(); delete this.actors[slot]; }
    if (index > 5) this.put(`team${index}`, species, spriteUrls(species.id)).then((a) => { if (!a.gone) { a.reset(); a.show(true); if (this.featured === index) peek(species); } }).catch(() => {});
    for (const [slot, a] of Object.entries(this.actors)) {
      if (!slot.startsWith('team') || a.slot === `team${index}` && index > 5) continue;
      const i = +slot[4];
      const [x, z] = this.teamSpot(i);
      const from = a.home.clone();
      const far = Math.hypot(x - from.x, z - from.z);
      if (far < 0.05) continue;
      if (i === index) peek(a.species);
      a.act(() => this.clock.tween(this.calm ? 0.001 : 0.5, (k, t) => {
        a.home.set(from.x + (x - from.x) * k, 0, from.z + (z - from.z) * k);
        a.offset.y = Math.sin(t * Math.PI) * Math.min(0.9, far * 0.13);
      }, ease.inOut)).then(() => this.ring());
    }
    this.ring();
  }

  // Lights under the ones already picked
  chosen(list) { this.picked = list; this.ring(); }
  ring() { if (this.name === 'roster') this.mark((this.picked ?? []).map((i) => ({ slot: `team${i}`, colour: '#8FA5FF' }))); }

  // The team-mate under the pointer steps up
  hover(index) {
    peek(null);
    Object.entries(this.actors).forEach(([slot, a]) => {
      const on = slot === `team${index}`;
      if (on === !!a.raised) return;
      a.raised = on;
      const from = a.scale;
      this.clock.tween(0.28, (k) => { a.scale = from + ((on ? 1.13 : 1) - from) * k; a.u.uAura.value.set('#8FA5FF').multiplyScalar((on ? k : 1 - k) * 0.5); }, ease.out);
      if (on && !a.busy) { peek(a.species); a.act(() => this.clock.tween(0.42, (_, x) => { a.offset.y = Math.sin(x * Math.PI) * 0.4; a.squash = 1 + Math.sin(x * Math.PI * 2) * 0.06; }, ease.linear)); }
    });
  }

  victory(slots) {
    this.effects.confetti();
    this.stadium.cheer.value = 1;
    this.cheering = setInterval(() => { if (!document.hidden) this.stadium.cheer.value = 1; }, 600);
    this.move({ eye: this.base.eye.clone().multiplyScalar(0.86).add(new T.Vector3(-3.5, 0.6, 0)), look: this.base.look.clone().add(new T.Vector3(-1.4, 0.4, 2)), fov: this.base.fov + 2 }, 2.4);
    slots.map((s) => this.actors[s]).filter((a) => a?.shown).forEach((a, i) => {
      if (this.calm) return;
      const hop = (n) => { if (n && !this.gone) a.act(() => this.clock.tween(0.46, (_, x) => { a.offset.y = Math.sin(x * Math.PI) * 0.62; a.squash = 1 + Math.sin(x * Math.PI * 2) * 0.08; }, ease.linear)).then(() => hop(n - 1)); };
      this.wait(i * 0.18).then(() => hop(7));
    });
  }

  defeat() {
    this.stadium.dim = 0.3;
    const { uGrey } = this.lens.look;
    this.clock.tween(1.6, (k) => { uGrey.value = k * 0.75; });
    this.move({ eye: this.base.eye.clone().add(new T.Vector3(0, 3.4, 3)), look: this.base.look.clone(), fov: this.base.fov + 4 }, 3);
  }

  // Back to an empty, fully lit arena
  sweep() {
    clearInterval(this.cheering);
    this.mark([]);
    this.weather(null);
    this.terrain(null);
    this.clear();
    this.featured = null;
    this.picked = [];
    this.stadium.dim = 1;
    this.lens.look.uGrey.value = 0;
  }

  destroy() {
    clearInterval(this.cheering);
    super.destroy();
  }
}
