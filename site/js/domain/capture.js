// Paints the live page into one canvas, so WebGL can break the real tiles apart.
// It redraws only what this site uses: backgrounds, borders, rounded corners,
// text, <img> and inline <svg>. Positions come from the browser's own layout.

const visible = (el) => !el.checkVisibility || el.checkVisibility();
const clear = (color) => !color || color === 'transparent' || /,\s*0\)$|\/\s*0\)$/.test(color);

const SVG_PROPS = [
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'opacity', 'font', 'text-anchor',
];

// Returns { canvas, scale, elements: [{ el, kind, rect, radius, dx, dy }], paper }.
// rect is in viewport px; adding dx/dy gives its place in the canvas (also px, before scale).
export async function capturePage(tiles, widgets, maxTexture) {
  const measure = (kind) => (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      el, kind,
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      radius: Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2),
    };
  };
  const a = tiles.filter(visible).map(measure('tile'));
  const b = widgets.filter(visible).map(measure('widget'));

  // Widgets float over the tiles, so they get their own column in the canvas
  const pad = 6;
  const bounds = (list) => {
    const x = Math.min(...list.map((e) => e.rect.x)) - pad;
    const y = Math.min(...list.map((e) => e.rect.y)) - pad;
    return {
      x, y,
      w: Math.max(...list.map((e) => e.rect.x + e.rect.w)) + pad - x,
      h: Math.max(...list.map((e) => e.rect.y + e.rect.h)) + pad - y,
    };
  };
  const A = bounds(a);
  const B = b.length ? bounds(b) : { x: 0, y: 0, w: 0, h: 0 };
  a.forEach((e) => { e.dx = -A.x; e.dy = -A.y; });
  b.forEach((e) => { e.dx = A.w - B.x; e.dy = -B.y; });

  const w = A.w + B.w;
  const h = Math.max(A.h, B.h);
  const scale = Math.min(
    Math.max(devicePixelRatio, 1.5), 2.5,
    Math.min(maxTexture, 8192) / Math.max(w, h),
    Math.sqrt(16e6 / (w * h)),
  );

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext('2d');
  const elements = [...a, ...b];
  for (const e of elements) {
    ctx.setTransform(scale, 0, 0, scale, e.dx * scale, e.dy * scale);
    await paint(ctx, e.el, true);
  }
  return { canvas, scale, elements, width: w, height: h, paper: rgb(getComputedStyle(document.body).backgroundColor) };
}

// Any CSS colour -> [r, g, b] in 0..1
function rgb(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255);
}

async function paint(ctx, el, isRoot) {
  const cs = getComputedStyle(el);
  if (!visible(el) || cs.visibility === 'hidden' || +cs.opacity === 0) return;
  const r = el.getBoundingClientRect();

  ctx.save();
  ctx.globalAlpha *= +cs.opacity;

  if (el instanceof SVGElement) {
    await paintSvg(ctx, el, r);
    return ctx.restore();
  }

  const radius = Math.min(parseFloat(cs.borderTopLeftRadius) * (cs.borderTopLeftRadius.endsWith('%') ? r.width / 100 : 1) || 0, r.width / 2, r.height / 2);
  const box = (grow) => {
    ctx.beginPath();
    ctx.roundRect(r.left - grow, r.top - grow, r.width + grow * 2, r.height + grow * 2, Math.max(0, radius + grow));
  };

  if (!clear(cs.backgroundColor)) {
    ctx.fillStyle = cs.backgroundColor;
    if (isRoot) {
      // The shard outline supplies the rounded corners, so bleed past the edge
      ctx.fillRect(r.left - 4, r.top - 4, r.width + 8, r.height + 8);
    } else {
      const ring = /^(.+\)) 0px 0px 0px (\d+(?:\.\d+)?)px$/.exec(cs.boxShadow);
      if (ring) {
        ctx.save();
        ctx.fillStyle = ring[1];
        box(+ring[2]);
        ctx.fill();
        ctx.restore();
      }
      box(0);
      ctx.fill();
    }
  }
  const border = parseFloat(cs.borderTopWidth);
  if (border && cs.borderTopStyle !== 'none' && !clear(cs.borderTopColor)) {
    ctx.strokeStyle = cs.borderTopColor;
    ctx.lineWidth = border;
    box(-border / 2);
    ctx.stroke();
  }

  if (el instanceof HTMLImageElement) paintImage(ctx, el, r);
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) paintText(ctx, node, cs);
    else if (node.nodeType === Node.ELEMENT_NODE) await paint(ctx, node, false);
  }
  ctx.restore();
}

function paintImage(ctx, img, r) {
  // Another site's image would stop WebGL from reading the canvas
  if (!img.naturalWidth || new URL(img.currentSrc, location.href).origin !== location.origin) return;
  const fit = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
  const w = img.naturalWidth * fit;
  const h = img.naturalHeight * fit;
  ctx.drawImage(img, r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h);
}

function paintText(ctx, node, cs) {
  if (!node.data.trim()) return;
  const lines = [];
  const range = document.createRange();
  for (let i = 0; i < node.data.length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const box = range.getClientRects()[0];
    if (!box || !box.width) continue; // collapsed whitespace
    const char = /\s/.test(node.data[i]) ? ' ' : node.data[i];
    const line = lines.at(-1);
    if (line && Math.abs(line.top - box.top) < 2) line.text += char;
    else lines.push({ text: char, left: box.left, top: box.top });
  }

  ctx.fillStyle = cs.color;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  ctx.textBaseline = 'alphabetic';
  for (const { text, left, top } of lines) {
    const shown = cs.textTransform === 'uppercase' ? text.toUpperCase() : text;
    ctx.fillText(shown, left, top + ctx.measureText(shown).fontBoundingBoxAscent);
  }
}

async function paintSvg(ctx, svg, r) {
  const copy = svg.cloneNode(true);
  const from = [svg, ...svg.querySelectorAll('*')];
  const to = [copy, ...copy.querySelectorAll('*')];
  from.forEach((node, i) => {
    const cs = getComputedStyle(node);
    to[i].setAttribute('style', SVG_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'));
  });
  copy.style.opacity = 1; // already applied through globalAlpha
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', r.width * 3);
  copy.setAttribute('height', r.height * 3);
  const img = new Image();
  img.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  try { await img.decode(); } catch { return; }
  ctx.drawImage(img, r.left, r.top, r.width, r.height);
}
