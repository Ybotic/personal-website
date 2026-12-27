// Animation time for the arena. Everything waits on this clock instead of
// setTimeout, so it can run faster, and it pauses with the page.

export const ease = {
  linear: (x) => x,
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) ** 3,
  inOut: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
  back: (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2,
  bump: (x) => Math.sin(x * Math.PI),
};
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];

export class Clock {
  jobs = [];
  time = 0;
  rate = 1;

  update(dt) {
    dt *= this.rate;
    this.time += dt;
    const jobs = this.jobs;
    this.jobs = [];
    for (const j of jobs) {
      j.age += dt;
      const x = Math.min(1, j.age / j.length);
      if (j.age >= 0) j.draw?.(j.curve(x), x);
      if (x < 1) this.jobs.push(j); else j.done();
    }
    return dt;
  }

  // draw(eased, raw) every frame for `seconds`
  tween(seconds, draw, curve = ease.inOut, delay = 0) {
    return new Promise((done) => { this.jobs.push({ age: -delay, length: Math.max(0.001, seconds), draw, curve, done }); });
  }

  wait(seconds) { return this.tween(seconds); }

  // Finish everything at once, so nothing is left waiting when the arena closes
  stop() {
    const jobs = this.jobs;
    this.jobs = [];
    jobs.forEach((j) => j.done());
  }
}
