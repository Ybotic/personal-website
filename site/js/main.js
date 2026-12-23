// Small enhancements on top of the HTML/CSS site.
// The page works without this file; it adds:
//   1. the light/dark theme toggle
//   2. the shuffle button
//   3. drag-to-rearrange tiles
//   4. the Pokémon team starting open on wide screens
//   5. the Spotify "now playing" widget
//   6. the qubit widget
//   7. the "float back" animation whenever tiles move (shuffle, drag, zoom, resize)

const root = document.documentElement;
const grid = document.querySelector('.grid');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motionOK = () => !reduceMotion.matches;

const SPRING = 'cubic-bezier(.34, 1.56, .64, 1)'; // overshoots a little, then settles
const EASE = 'cubic-bezier(.2, .7, .2, 1)';

/* =====================================================================
   1. Theme toggle
   ===================================================================== */

const themeBtn = document.getElementById('theme-toggle');

function updateThemeLabel() {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  themeBtn.setAttribute('aria-label', `Switch to ${next} mode`);
  themeBtn.title = `Switch to ${next} mode`;
}

function setTheme(theme, x, y) {
  const apply = () => {
    root.dataset.theme = theme;
    updateThemeLabel();
  };

  // No animation if the browser can't do it or the visitor prefers less motion
  if (!document.startViewTransition || !motionOK()) return apply();

  // Grow a circle from the click point until it covers the whole screen
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const transition = document.startViewTransition(apply);
  transition.ready.then(() => {
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 600, easing: EASE, pseudoElement: '::view-transition-new(root)' }
    );
  });
}

themeBtn.addEventListener('click', (e) => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('theme', next); } catch {}

  // Keyboard clicks have no pointer position, so start from the button's centre
  const box = themeBtn.getBoundingClientRect();
  setTheme(next, e.clientX || box.left + box.width / 2, e.clientY || box.top + box.height / 2);
});

updateThemeLabel();

/* =====================================================================
   Layout helpers
   ===================================================================== */

const tiles = () => [...grid.children];
const ORIGINAL = tiles(); // the order written in index.html

// Where a tile sits in the layout, ignoring any transform (document coords)
const layoutBox = (t) => ({ x: t.offsetLeft, y: t.offsetTop, w: t.offsetWidth, h: t.offsetHeight });

// Where a tile currently *looks* like it is, including a running animation
function visualBox(t) {
  const r = t.getBoundingClientRect();
  return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
}

const boxes = (fn) => new Map(tiles().map((t) => [t, fn(t)]));

/* FLIP ("First, Last, Invert, Play"): given where each tile was before a
   change, transform it back to that spot, then animate the transform away
   so the tile glides into its new place. */
const running = new WeakMap();

function glide(before, { skip = null, stagger = 0 } = {}) {
  if (!motionOK()) return;
  tiles().forEach((tile, i) => {
    if (tile === skip) return;
    const a = before.get(tile);
    const b = layoutBox(tile);
    if (!a || !b.w || !b.h) return;

    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const sx = a.w / b.w;
    const sy = a.h / b.h;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;

    running.get(tile)?.cancel();
    running.set(tile, tile.animate(
      [
        { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      { duration: 650, delay: i * stagger, easing: SPRING, fill: 'backwards' }
    ));
  });
}

/* Not every order fits the grid: the hero is 2x2 and qcert is 2 wide, so
   some orders would leave holes. This replays the browser's "dense"
   grid packing and says whether an order fills the grid with no gaps. */
function spanOf(tile) {
  const cs = getComputedStyle(tile);
  const n = (...vals) => Math.max(1, ...vals.map((v) => +(/span (\d+)/.exec(v)?.[1] ?? 1)));
  return [n(cs.gridColumnStart, cs.gridColumnEnd), n(cs.gridRowStart, cs.gridRowEnd)];
}

function fits(order) {
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const taken = new Set();
  const free = (r, c) => !taken.has(`${r},${c}`);
  let rows = 0;
  let cells = 0;

  for (const tile of order) {
    const [cs, rs] = spanOf(tile);
    const w = Math.min(cs, cols);
    search: for (let r = 0; ; r++) {
      for (let c = 0; c + w <= cols; c++) {
        let ok = true;
        for (let dr = 0; dr < rs && ok; dr++) for (let dc = 0; dc < w && ok; dc++) ok = free(r + dr, c + dc);
        if (!ok) continue;
        for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < w; dc++) taken.add(`${r + dr},${c + dc}`);
        rows = Math.max(rows, r + rs);
        cells += w * rs;
        break search;
      }
    }
  }
  return cells === rows * cols;
}

/* Put the tiles in a new order. `anchor` is a tile that must not be moved
   in the DOM (the one being dragged: moving it would drop the drag). */
function applyOrder(order, anchor = null) {
  if (!anchor) return grid.append(...order);
  const k = order.indexOf(anchor);
  for (let i = 0; i < k; i++) grid.insertBefore(order[i], anchor);
  for (let i = order.length - 1; i > k; i--) grid.insertBefore(order[i], anchor.nextSibling);
}

function reorder(order, { anchor = null, stagger = 0 } = {}) {
  const before = boxes(visualBox);
  applyOrder(order, anchor);
  glide(before, { skip: anchor, stagger });
  lastLayout = boxes(layoutBox);
}

/* =====================================================================
   2. Shuffle
   ===================================================================== */

const shuffleBtn = document.getElementById('shuffle');

function randomOrder(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function shuffle() {
  const current = tiles();
  let fallback = null;

  // Prefer an order where every tile moves; otherwise accept any new order that fits
  for (let tries = 0; tries < 2000; tries++) {
    const next = randomOrder(current);
    if (!fits(next)) continue;
    if (next.every((t, i) => t !== current[i])) return reorder(next, { stagger: 30 });
    if (!fallback && next.some((t, i) => t !== current[i])) fallback = next;
  }
  if (fallback) reorder(fallback, { stagger: 30 });
}

shuffleBtn.addEventListener('click', () => {
  shuffle();
  if (motionOK()) {
    shuffleBtn.querySelector('svg').animate(
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
      { duration: 500, easing: SPRING }
    );
  }
});

/* =====================================================================
   3. Drag to rearrange
   Mouse: press and move. Touch: press and hold ~0.3s, then move
   (so ordinary swipes still scroll the page).
   ===================================================================== */

let drag = null;
const HOLD_MS = 300;
const SLOP = 6; // px the pointer can move before a press counts as a drag

grid.addEventListener('dragstart', (e) => e.preventDefault()); // stop the browser dragging links

grid.addEventListener('pointerdown', (e) => {
  const tile = e.target.closest('.tile');
  if (!tile || e.button !== 0 || drag) return;
  drag = {
    tile, id: e.pointerId, touch: e.pointerType !== 'mouse',
    x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
    active: false, target: null, cooldown: 0,
  };
  if (drag.touch) drag.timer = setTimeout(startDrag, HOLD_MS);
});

addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (drag.active) return moveDrag();

  if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > SLOP) {
    if (drag.touch) cancelPress(); // moved before the hold finished: it's a scroll
    else startDrag();
  }
});

addEventListener('pointerup', endDrag);
addEventListener('pointercancel', endDrag);

// While dragging on touch, stop the page from scrolling under the finger
addEventListener('touchmove', (e) => { if (drag?.active) e.preventDefault(); }, { passive: false });
addEventListener('contextmenu', (e) => { if (drag) e.preventDefault(); });

function cancelPress() {
  clearTimeout(drag?.timer);
  drag = null;
}

function startDrag() {
  const { tile } = drag;
  const r = tile.getBoundingClientRect();
  drag.active = true;
  drag.grabX = drag.x - r.left; // where on the tile it was grabbed
  drag.grabY = drag.y - r.top;
  running.get(tile)?.cancel();
  getSelection()?.removeAllRanges();
  tile.classList.add('dragging');
  root.classList.add('is-dragging');
  navigator.vibrate?.(10);
  moveDrag();
}

function moveDrag() {
  const { tile } = drag;

  // Keep the tile under the pointer, relative to its current slot in the grid
  const tx = drag.x - drag.grabX - (tile.offsetLeft - scrollX);
  const ty = drag.y - drag.grabY - (tile.offsetTop - scrollY);
  tile.style.transform = `translate(${tx}px, ${ty}px) scale(1.03)`;

  // Which tile is under the pointer (skipping the one being dragged)?
  const over = document.elementsFromPoint(drag.x, drag.y)
    .map((el) => el.closest('.tile'))
    .find((t) => t && t !== tile);

  if (!over) { drag.target = null; return; }
  if (over === drag.target || performance.now() < drag.cooldown) return;
  drag.target = over;

  // Move the dragged tile into that tile's spot, or swap the two;
  // use whichever still fills the grid without holes
  const order = tiles();
  const from = order.indexOf(tile);
  const to = order.indexOf(over);
  const moved = [...order];
  moved.splice(from, 1);
  moved.splice(to, 0, tile);
  const swapped = [...order];
  [swapped[from], swapped[to]] = [swapped[to], swapped[from]];

  const next = fits(moved) ? moved : fits(swapped) ? swapped : null;
  if (!next) return;

  reorder(next, { anchor: tile });
  drag.cooldown = performance.now() + 150; // let things settle before the next move
  moveDrag(); // the slot changed, so re-place the tile under the pointer
}

function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  clearTimeout(drag.timer);
  const { tile, active } = drag;
  drag = null;
  if (!active) return; // it was a plain click

  root.classList.remove('is-dragging');
  tile.classList.remove('dragging');

  // Drop: glide from where it was let go into its slot
  const from = tile.style.transform;
  tile.style.transform = '';
  if (motionOK()) tile.animate([{ transform: from }, { transform: 'none' }], { duration: 450, easing: SPRING });
  lastLayout = boxes(layoutBox);

  // A drag that ends on a link tile shouldn't also open the link
  const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
  addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', swallow, { capture: true }), 0);
}

/* =====================================================================
   4. Pokémon team
   Starts open where there's room; on smaller screens it would cover the
   tiles, so it stays a button until tapped.
   ===================================================================== */

document.getElementById('team').open = matchMedia('(min-width: 1101px) and (min-height: 720px)').matches;

/* =====================================================================
   5. Spotify
   Asks our own /api/now-playing (see api/now-playing.mjs) for the song.
   Until that answers, the button stays hidden, so an error or a plain
   static server never shows visitors a broken widget.
   ===================================================================== */

const music = document.getElementById('music');

async function updateSong() {
  if (document.hidden) return;
  try {
    const res = await fetch('/api/now-playing');
    const song = res.ok ? await res.json() : null;
    if (!song) return;

    const art = music.querySelector('img');
    art.hidden = !song.art;
    if (song.art && art.src !== song.art) art.src = song.art;
    music.querySelector('.song').href = song.url;
    music.querySelector('.song-state').textContent = `${song.playing ? 'Playing' : 'Last played'} on Spotify`;
    music.querySelector('.song-title').textContent = song.title;
    music.querySelector('.song-artist').textContent = song.artist;
    music.classList.toggle('playing', song.playing);
    music.hidden = false;
  } catch {} // offline or no API: leave things as they are
}

updateSong();
setInterval(updateSong, 60_000);
document.addEventListener('visibilitychange', updateSong); // catch up on return

/* =====================================================================
   6. Widget cards and the qubit
   ===================================================================== */

// Any open card closes on Escape or a click elsewhere. (Opening one card
// already closes the others: they share name="widget" in the HTML.)
const openWidget = () => document.querySelector('.widget[open]');
addEventListener('click', (e) => {
  const open = openWidget();
  if (open && !open.contains(e.target)) open.open = false;
});
addEventListener('keydown', (e) => {
  const open = openWidget();
  if (e.key !== 'Escape' || !open) return;
  if (open.contains(document.activeElement)) open.querySelector('summary').focus();
  open.open = false;
});

/* ----- Qubit -----
   The arrow is a point on the Bloch sphere: theta is the angle down from
   |0>, phi the angle around the equator. Superposing tips it to the
   equator, where it circles; measuring snaps it to a pole, 50/50. */
{
  const el = document.getElementById('qubit');
  const [line, tip] = [el.querySelector('.state'), el.querySelector('.tip')];
  const button = el.querySelector('.action');
  const readout = el.querySelector('.readout');
  const counts = el.querySelectorAll('.tally b');
  const tally = [0, 0];
  let superposed = false;
  let theta = 0;
  let target = 0;
  let phi = Math.PI / 2;
  let last = 0;
  let raf = 0;

  function draw() {
    const x = 90 + 60 * Math.sin(theta) * Math.sin(phi);
    const y = 85 - 60 * Math.cos(theta) + 18 * Math.sin(theta) * Math.cos(phi);
    line.setAttribute('x2', x);
    line.setAttribute('y2', y);
    tip.setAttribute('cx', x);
    tip.setAttribute('cy', y);
  }

  function step(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    theta += (target - theta) * (1 - Math.exp(-12 * dt));
    if (superposed) phi += 1.5 * dt;
    const settled = !superposed && Math.abs(target - theta) < 0.005;
    if (settled) theta = target;
    draw();
    raf = settled || !el.open ? 0 : requestAnimationFrame(step);
  }

  function move() {
    if (!motionOK()) { theta = target; return draw(); }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
  }

  button.addEventListener('click', () => {
    superposed = !superposed;
    if (superposed) {
      target = Math.PI / 2;
      readout.textContent = '50% |0⟩, 50% |1⟩';
    } else {
      const bit = crypto.getRandomValues(new Uint8Array(1))[0] & 1;
      target = bit * Math.PI;
      counts[bit].textContent = ++tally[bit];
      readout.textContent = `|${bit}⟩`;
    }
    button.textContent = superposed ? 'Measure' : 'Superpose';
    move();
  });
  el.addEventListener('toggle', () => { if (el.open) move(); });
}

/* =====================================================================
   7. Float back on zoom / resize
   Ctrl + scroll zoom changes the page's width in CSS pixels, so the grid
   lays out again. Tiles glide from their old box to the new one.
   ===================================================================== */

let lastLayout = boxes(layoutBox);
let frame = 0;

addEventListener('resize', () => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    // An arrangement made at one width may leave holes at another;
    // if so, fall back to the original order
    if (!fits(tiles())) applyOrder(ORIGINAL);
    glide(lastLayout);
    lastLayout = boxes(layoutBox);
  });
});

// Web fonts can shift the layout after load; re-measure once they arrive
document.fonts?.ready.then(() => { lastLayout = boxes(layoutBox); });
addEventListener('load', () => { lastLayout = boxes(layoutBox); });
