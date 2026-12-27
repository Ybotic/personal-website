// The stadium, painted onto a canvas. Day in the light theme (or sunset, by
// chance), floodlit night in the dark theme.

const LOOKS = {
  day: { sky: ['#6FB7F2', '#CDE9FB'], stand: '#5B6EA8', stand2: '#7C8EC4', crowd: ['#FFFFFF', '#FDE68A', '#4338CA', '#F87171', '#A5B4FC'], field: ['#7CC77A', '#4E9F5B'], stripe: 'rgb(255 255 255 / .09)', line: 'rgb(255 255 255 / .75)', glow: 'rgb(255 255 255 / .35)', lamp: 0 },
  sunset: { sky: ['#3B2F7E', '#FF9E6B'], stand: '#3A2B63', stand2: '#59417F', crowd: ['#FFD7A8', '#FDE68A', '#C084FC', '#FB7185', '#818CF8'], field: ['#A48A54', '#6E6A42'], stripe: 'rgb(255 236 200 / .08)', line: 'rgb(255 240 214 / .7)', glow: 'rgb(255 170 100 / .4)', lamp: 0.5 },
  night: { sky: ['#070918', '#26276B'], stand: '#14163A', stand2: '#20235A', crowd: ['#C7D2FE', '#FDE68A', '#6366F1', '#F472B6', '#67E8F9'], field: ['#2F6E62', '#173F48'], stripe: 'rgb(255 255 255 / .05)', line: 'rgb(199 210 254 / .65)', glow: 'rgb(129 140 248 / .4)', lamp: 1 },
};

export function pickLook() {
  if (document.documentElement.dataset.theme === 'dark') return 'night';
  return Math.random() < 0.5 ? 'day' : 'sunset';
}

// horizon: where the field starts, as a share of the height
export function paintScene(canvas, look, horizon = 0.36) {
  const L = LOOKS[look];
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(2, devicePixelRatio);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  const y0 = h * horizon;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // same crowd at every size

  const gradient = (a, b, stops) => {
    const g = c.createLinearGradient(0, a, 0, b);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    return g;
  };
  c.fillStyle = gradient(0, y0, L.sky);
  c.fillRect(0, 0, w, y0 + 2);

  if (look === 'night') {
    for (let i = 0; i < 130; i++) {
      c.fillStyle = `rgb(255 255 255 / ${0.2 + rnd() * 0.7})`;
      const r = rnd() * 1.3 + 0.3;
      c.fillRect(rnd() * w, rnd() * y0 * 0.7, r, r);
    }
  } else {
    c.fillStyle = look === 'sunset' ? 'rgb(255 214 170 / .28)' : 'rgb(255 255 255 / .75)';
    for (let i = 0; i < 6; i++) {
      const x = rnd() * w;
      const y = y0 * (0.1 + rnd() * 0.35);
      for (let k = 0; k < 6; k++) {
        c.beginPath();
        c.ellipse(x + k * 22 - 55, y + Math.sin(k * 1.7) * 5, 30, 9 + Math.sin(k) * 4, 0, 0, 7);
        c.fill();
      }
    }
  }

  // Curved stands, two tiers, full of people
  const top = (x, lift) => y0 - lift - 26 * ((x / w - 0.5) * 2) ** 2 * (h / 600);
  [[L.stand2, y0 * 0.46, 1.3], [L.stand, y0 * 0.24, 1.7]].forEach(([colour, lift, size], tier) => {
    c.fillStyle = colour;
    c.beginPath();
    c.moveTo(0, y0 + 4);
    for (let x = 0; x <= w; x += 12) c.lineTo(x, top(x, lift));
    c.lineTo(w, y0 + 4);
    c.fill();
    const rows = tier ? 5 : 4;
    for (let r = 0; r < rows; r++) {
      for (let x = rnd() * 6; x < w; x += 6 + rnd() * 5) {
        c.fillStyle = L.crowd[Math.floor(rnd() * L.crowd.length)];
        c.globalAlpha = 0.35 + rnd() * 0.5;
        c.beginPath();
        c.arc(x, top(x, lift) + 9 + r * ((lift * (tier ? 0.8 : 0.5)) / rows) + rnd() * 3, size + rnd(), 0, 7);
        c.fill();
      }
    }
    c.globalAlpha = 1;
    c.strokeStyle = 'rgb(255 255 255 / .28)';
    c.lineWidth = 2;
    c.beginPath();
    for (let x = 0; x <= w; x += 12) c.lineTo(x, top(x, lift));
    c.stroke();
  });

  // Barrier
  c.fillStyle = '#4338CA';
  c.fillRect(0, y0 - 9, w, 12);
  c.fillStyle = 'rgb(255 255 255 / .85)';
  c.font = '700 8px "Space Grotesk", sans-serif';
  for (let x = 20; x < w; x += 150) c.fillText('YUVRAJ STADIUM', x, y0);

  // Field, in perspective
  c.fillStyle = gradient(y0, h, L.field);
  c.fillRect(0, y0 + 3, w, h - y0);
  const cx = w / 2;
  for (let i = -14; i < 14; i += 2) {
    c.fillStyle = L.stripe;
    c.beginPath();
    c.moveTo(cx + i * w * 0.045, y0 + 3);
    c.lineTo(cx + (i + 1) * w * 0.045, y0 + 3);
    c.lineTo(cx + (i + 1) * w * 0.15, h);
    c.lineTo(cx + i * w * 0.15, h);
    c.fill();
  }

  // A Poké Ball marked out on the grass
  const my = y0 + (h - y0) * 0.44;
  const rx = Math.min(w * 0.44, 620);
  const ry = (h - y0) * 0.4;
  c.strokeStyle = L.line;
  c.lineWidth = 4;
  c.beginPath();
  c.ellipse(cx, my, rx, ry, 0, 0, 7);
  c.stroke();
  c.beginPath();
  c.moveTo(0, my);
  c.lineTo(cx - rx * 0.16, my);
  c.moveTo(cx + rx * 0.16, my);
  c.lineTo(w, my);
  c.stroke();
  c.beginPath();
  c.ellipse(cx, my, rx * 0.16, ry * 0.16, 0, 0, 7);
  c.stroke();

  // Floodlights
  if (L.lamp) {
    c.globalCompositeOperation = 'lighter';
    for (const x of [0.06, 0.3, 0.7, 0.94]) {
      const g = c.createRadialGradient(w * x, y0 * 0.2, 0, w * x, y0 * 0.2, h * 0.42);
      g.addColorStop(0, `rgb(224 231 255 / ${0.6 * L.lamp})`);
      g.addColorStop(0.08, `rgb(165 180 252 / ${0.26 * L.lamp})`);
      g.addColorStop(1, 'rgb(99 102 241 / 0)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
    c.globalCompositeOperation = 'source-over';
  }
  const pool = c.createRadialGradient(cx, my, 0, cx, my, w * 0.55);
  pool.addColorStop(0, L.glow);
  pool.addColorStop(1, L.glow.replace(/\/ .*\)/, '/ 0)'));
  c.fillStyle = pool;
  c.fillRect(0, y0, w, h - y0);
}
