// Small enhancements on top of the HTML/CSS site.
// The page works without this file; it adds:
//   1. the light/dark theme toggle
//   2. the shuffle button
//   3. drag-to-rearrange tiles
//   4. the Pokémon team starting open on wide screens
//   5. the Spotify "now playing" widget
//   6. closing widget cards
//   7. the "float back" animation whenever tiles move (shuffle, drag, zoom, resize)
//   8. morphing between the home grid and the projects grid
//   9. a bounce for clicked tiles, and the site's sounds (js/sounds.js)

import { sounds, soundOn, setSound } from './sounds.js';

const root = document.documentElement;
const grids = { home: document.getElementById('home'), projects: document.getElementById('projects') };
let grid = grids[root.dataset.view]; // the one on screen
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
  sounds.theme(next === 'dark');
  setTheme(next, e.clientX || box.left + box.width / 2, e.clientY || box.top + box.height / 2);
});

updateThemeLabel();

/* =====================================================================
   Layout helpers
   ===================================================================== */

const tiles = () => [...grid.children];
const ORIGINAL = Object.fromEntries(Object.entries(grids).map(([view, g]) => [view, [...g.children]])); // the order written in index.html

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

/* Not every order fits the grid: the hero is 2x2 and some tiles are 2 wide, so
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
  sounds.shuffle();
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

const onGrids = (type, fn) => Object.values(grids).forEach((g) => g.addEventListener(type, fn));

onGrids('dragstart', (e) => e.preventDefault()); // stop the browser dragging links

onGrids('pointerdown', (e) => {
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
  sounds.lift();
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
  sounds.swap();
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
  sounds.drop();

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
const clip = new Audio(); // 30 seconds of the song
clip.preload = 'none';
clip.volume = 0.6;

function startRecord() {
  music.classList.add('spinning');
  if (soundOn() && clip.src) clip.play().catch(() => {}); // blocked or offline: it just spins
}

function stopRecord() {
  music.classList.remove('spinning');
  clip.pause();
  clip.currentTime = 0;
}

// Started by the click itself, as Safari only allows sound during one
const musicBtn = music.querySelector('summary');
musicBtn.addEventListener('click', () => { if (!music.open) startRecord(); });
musicBtn.addEventListener('pointerenter', () => { clip.preload = 'auto'; }, { once: true }); // a click is likely
music.addEventListener('toggle', () => { if (!music.open) stopRecord(); });
clip.addEventListener('ended', stopRecord);
document.addEventListener('visibilitychange', () => { if (document.hidden) music.open = false; });

function setClip(url) {
  if (clip.src === (url ?? '')) return;
  const spinning = music.classList.contains('spinning');
  stopRecord();
  if (url) clip.src = url; else clip.removeAttribute('src');
  if (spinning) startRecord();
}

async function updateSong() {
  if (document.hidden) return;
  try {
    const res = await fetch('/api/now-playing');
    const song = res.ok ? await res.json() : null;
    if (!song) return;

    const art = music.querySelector('img');
    art.hidden = !song.art;
    if (song.art && art.src !== song.art) art.src = song.art;
    const link = music.querySelector('.song');
    link.href = song.url;
    link.setAttribute('aria-label', `${song.title} by ${song.artist}: open in Spotify`);
    music.classList.toggle('playing', song.playing);
    setClip(song.preview);
    music.hidden = false;
  } catch {} // offline or no API: leave things as they are
}

updateSong();
setInterval(updateSong, 60_000);
document.addEventListener('visibilitychange', updateSong); // catch up on return

/* =====================================================================
   6. Widget cards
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
    if (!fits(tiles())) applyOrder(ORIGINAL[root.dataset.view]);
    glide(lastLayout);
    lastLayout = boxes(layoutBox);
  });
});

// Web fonts can shift the layout after load; re-measure once they arrive
document.fonts?.ready.then(() => { lastLayout = boxes(layoutBox); });
addEventListener('load', () => { lastLayout = boxes(layoutBox); });

/* =====================================================================
   8. Home <-> projects
   Both grids are on the page and <html data-view> shows one of them. The
   tiles are paired up, so the browser can morph each into its partner:
   the "Projects" tile becomes the projects header, the hero becomes the
   biggest project, and so on. The look is in css/animations.css.
   ===================================================================== */

const TITLES = { home: document.title, projects: `Projects · ${document.title}` };
const scrolled = { home: 0, projects: 0 };
const viewInUrl = () => (location.hash === '#projects' ? 'projects' : 'home');
let morph = null;

// The two portals are partners, then everyone else in the order they are written
const partners = (view) => [...ORIGINAL[view]].sort((a, b) => b.matches('.portal') - a.matches('.portal'));

function nameTiles(on) {
  document.querySelector('.widgets').style.viewTransitionName = on ? 'widgets' : '';
  for (const view of Object.keys(grids)) {
    partners(view).forEach((tile, i) => {
      tile.style.viewTransitionName = on ? `tile-${i}` : '';
      tile.style.viewTransitionClass = on ? 'tile' : '';
    });
  }
}

function showView(view, animate = true) {
  const from = root.dataset.view;
  if (view === from) return;
  cancelPress();

  const swap = () => {
    scrolled[from] = scrollY;
    root.dataset.view = view;
    grid = grids[view];
    document.title = TITLES[view];
    if (!fits(tiles())) applyOrder(ORIGINAL[view]);
    scrollTo({ top: view === 'home' ? scrolled.home : 0, behavior: 'instant' });
    partners(view)[0].focus({ preventScroll: true });
    lastLayout = boxes(layoutBox);
  };

  if (!animate || !document.startViewTransition || !motionOK()) return swap();

  // Tiles set off one after another, spreading out from the one clicked
  const centre = (tile) => { const r = tile.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const [start, ...rest] = partners(from).map(centre);
  const wait = [0, ...rest.map(([x, y]) => Math.min(140, Math.hypot(x - start[0], y - start[1]) * 0.12))];

  nameTiles(true);
  const mine = morph = document.startViewTransition(swap);
  mine.ready.then(() => {
    for (const { effect } of document.getAnimations()) {
      const i = /^::view-transition.*\(tile-(\d+)\)$/.exec(effect.pseudoElement ?? '')?.[1];
      if (i) effect.updateTiming({ delay: effect.getTiming().delay + (wait[i] ?? 0) });
    }
  }).catch(() => {}); // skipped, for example by another click
  mine.finished.finally(() => { if (morph === mine) nameTiles(false); });
}

history.scrollRestoration = 'manual'; // each view keeps its own place
document.title = TITLES[root.dataset.view];
addEventListener('popstate', (e) => showView(viewInUrl(), !e.hasUAVisualTransition));

/* =====================================================================
   9. Clicks and sounds
   ===================================================================== */

// Every tile answers a click, link or not. Each has its own note, so
// clicking around the grid plays a little tune.
onGrids('click', (e) => {
  const tile = e.target.closest('.tile');
  if (!tile) return;
  if (tile.matches('.portal') && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
    e.preventDefault();
    const view = root.dataset.view === 'home' ? 'projects' : 'home';
    history.pushState(null, '', view === 'home' ? location.pathname + location.search : '#projects');
    if (view === 'home') sounds.close(); else sounds.open();
    return showView(view);
  }
  sounds.tile(ORIGINAL[root.dataset.view].indexOf(tile));
  // `scale` is separate from `transform`, so this never fights the hover or a glide
  if (motionOK()) tile.animate([{ scale: 0.98 }, { scale: 1.025 }, { scale: 1 }], { duration: 320, easing: EASE });
});

document.querySelectorAll('.widgets summary').forEach((summary) => {
  summary.addEventListener('click', () => { // runs just before it opens or closes
    if (summary.parentElement.open) sounds.close();
    else if (summary !== musicBtn) sounds.open(); // the song plays instead
  });
});

const soundBtn = document.getElementById('sound-toggle');

function updateSoundButton() {
  soundBtn.setAttribute('aria-pressed', soundOn());
  soundBtn.title = soundOn() ? 'Turn sounds off' : 'Turn sounds on';
}

soundBtn.addEventListener('click', () => {
  setSound(!soundOn());
  sounds.open();
  updateSoundButton();
});

updateSoundButton();
