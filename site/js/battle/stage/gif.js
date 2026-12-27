// Decodes an animated GIF into frames WebGL can use as a texture.
// (Browsers play GIFs in <img>, but hand WebGL only the first frame.)

// The decoding runs in a worker (gif-worker.js) so a new arrival never causes
// a hitch, and recent sprites are kept for the next time they appear.

const KEEP = 18;
const kept = new Map();
const waiting = new Map();
let worker = null;
let calls = 0;

export function loadGif(urls) {
  const key = urls[0];
  if (kept.has(key)) {
    const art = kept.get(key);
    kept.delete(key); // move to the newest end
    kept.set(key, art);
    return art;
  }
  if (!worker) {
    worker = new Worker(new URL('./gif-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, art, failure } }) => {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      if (failure) reject(new Error(failure)); else resolve(art);
    };
  }
  const art = new Promise((resolve, reject) => {
    const id = ++calls;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, urls: urls.map((u) => new URL(u, document.baseURI).href) });
  });
  kept.set(key, art);
  art.catch(() => kept.delete(key));
  if (kept.size > KEEP) kept.delete(kept.keys().next().value);
  return art;
}

// In the worker: the first of `urls` that works, as { width, height, frames }
export async function fetchGif(urls) {
  let failure;
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      return crop(bytes[0] === 0x47 ? decode(bytes) : await still(bytes));
    } catch (err) { failure = err; }
  }
  throw failure;
}

async function still(bytes) {
  const image = await createImageBitmap(new Blob([bytes]));
  const k = Math.min(1, 150 / image.height);
  const canvas = new OffscreenCanvas(Math.round(image.width * k), Math.round(image.height * k));
  const c = canvas.getContext('2d');
  c.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, frames: [{ data: c.getImageData(0, 0, canvas.width, canvas.height).data, delay: 1e9 }] };
}

function decode(b) {
  let p = 6;
  const u16 = () => (p += 2, b[p - 2] | (b[p - 1] << 8));
  const width = u16();
  const height = u16();
  const flags = b[p++];
  p += 2;
  const table = (n) => { const t = b.subarray(p, p + n * 3); p += n * 3; return t; };
  const global = flags & 0x80 ? table(2 << (flags & 7)) : null;

  const screen = new Uint8ClampedArray(width * height * 4);
  const frames = [];
  let delay = 100;
  let clear = -1;
  let dispose = 0;

  while (p < b.length) {
    const kind = b[p++];
    if (kind === 0x3B) break;
    if (kind === 0x21) {
      const label = b[p++];
      if (label === 0xF9) {
        p++;
        const f = b[p++];
        delay = (u16() || 10) * 10;
        dispose = (f >> 2) & 7;
        clear = f & 1 ? b[p] : -1;
        p += 2;
      } else {
        while (b[p]) p += b[p] + 1;
        p++;
      }
      continue;
    }
    if (kind !== 0x2C) break;

    const x0 = u16(); const y0 = u16(); const w = u16(); const h = u16();
    const f = b[p++];
    const colours = f & 0x80 ? table(2 << (f & 7)) : global;
    const pixels = lzw(w * h);
    const before = dispose === 3 ? screen.slice() : null;
    // Interlaced images store rows in four passes
    const rows = [];
    if (f & 0x40) for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = start; y < h; y += step) rows.push(y);
    for (let i = 0; i < pixels.length; i++) {
      const c = pixels[i];
      if (c === clear) continue;
      const row = (i / w) | 0;
      const o = ((y0 + (rows.length ? rows[row] : row)) * width + x0 + (i % w)) * 4;
      screen[o] = colours[c * 3];
      screen[o + 1] = colours[c * 3 + 1];
      screen[o + 2] = colours[c * 3 + 2];
      screen[o + 3] = 255;
    }
    frames.push({ data: screen.slice(), delay });
    if (dispose === 2) {
      for (let y = y0; y < y0 + h; y++) screen.fill(0, (y * width + x0) * 4, (y * width + x0 + w) * 4);
    } else if (before) screen.set(before);
    clear = -1;
    dispose = 0;
  }
  return { width, height, frames };

  function lzw(count) {
    const min = b[p++];
    const out = new Uint8Array(count);
    const prefix = new Uint16Array(4096);
    const suffix = new Uint8Array(4096);
    const stack = new Uint8Array(4097);
    const CLEAR = 1 << min;
    let size = min + 1;
    let next = CLEAR + 2;
    let old = -1;
    let first = 0;
    let bits = 0;
    let held = 0;
    let n = 0;
    for (let i = 0; i < CLEAR; i++) suffix[i] = i;
    for (let block = b[p++]; block; block = b[p++]) {
      const end = p + block;
      while (p < end) {
        held |= b[p++] << bits;
        bits += 8;
        while (bits >= size) {
          let code = held & ((1 << size) - 1);
          held >>= size;
          bits -= size;
          if (code === CLEAR) { size = min + 1; next = CLEAR + 2; old = -1; continue; }
          if (code === CLEAR + 1) { p = end; bits = 0; held = 0; break; }
          if (old < 0) { out[n++] = suffix[code]; old = first = code; continue; }
          const now = code;
          let top = 0;
          if (code >= next) { stack[top++] = first; code = old; }
          while (code >= CLEAR) { stack[top++] = suffix[code]; code = prefix[code]; }
          first = suffix[code];
          stack[top++] = first;
          if (next < 4096) {
            prefix[next] = old;
            suffix[next++] = first;
            if ((next & (next - 1)) === 0 && next < 4096) size++;
          }
          old = now;
          while (top && n < count) out[n++] = stack[--top];
        }
      }
    }
    return out;
  }
}

// Trim the empty border shared by every frame, so feet touch the ground
function crop({ width, height, frames }) {
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (const { data } of frames) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] < 40) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  return {
    width: w, height: h,
    frames: frames.map(({ data, delay }) => {
      const out = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) out.set(data.subarray(((y + y0) * width + x0) * 4, ((y + y0) * width + x0 + w) * 4), y * w * 4);
      return { data: out, delay };
    }),
  };
}

// Doubles a sprite's resolution, rounding off its pixel staircase (Scale2x).
// `out` has room for (2w + 4) x (2h + 4) pixels: a clear border keeps edges soft.
export function enlarge(src, w, h, out) {
  const s = new Uint32Array(src.buffer, src.byteOffset, w * h);
  const W = w * 2 + 4;
  const H = h * 2 + 4;
  const o = new Uint32Array(out.buffer, out.byteOffset, W * H);
  o.fill(0);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : s[y * w + x]);
  for (let y = 0; y < h; y++) {
    const row = (H - 3 - y * 2) * W + 2; // textures start at the bottom
    for (let x = 0; x < w; x++) {
      const e = s[y * w + x];
      const up = at(x, y - 1);
      const left = at(x - 1, y);
      const right = at(x + 1, y);
      const down = at(x, y + 1);
      const i = row + x * 2;
      if (up !== down && left !== right) {
        o[i] = left === up ? left : e;
        o[i + 1] = up === right ? right : e;
        o[i - W] = left === down ? left : e;
        o[i - W + 1] = down === right ? right : e;
      } else {
        o[i] = o[i + 1] = o[i - W] = o[i - W + 1] = e;
      }
    }
  }
}
