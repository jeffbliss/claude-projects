'use strict';
// art.js: every tile and sprite in the game is painted here in code when the page loads. No image files.
const T = 16;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.g = c.getContext('2d', { willReadFrequently: true }); return c; };
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const R = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x | 0, y | 0, w | 0, h | 0); };
const E = (g, cx, cy, rx, ry, c) => { g.fillStyle = c; for (let y = -ry; y <= ry; y++) { const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - y * y / ((ry + .3) * (ry + .3))))); g.fillRect(Math.round(cx) - w, Math.round(cy + y), w * 2 + 1, 1); } };
const shade = (c, a) => { const n = parseInt(c.slice(1), 16), f = v => Math.max(0, Math.min(255, v + a)); return '#' + ((1 << 24) | (f(n >> 16) << 16) | (f(n >> 8 & 255) << 8) | f(n & 255)).toString(16).slice(1); };
function outline(c, col = [38, 26, 44]) {
  const d = c.g.getImageData(0, 0, c.width, c.height), a = d.data, w = c.width, h = c.height, hit = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (a[i + 3]) continue; if ((x && a[i - 1]) || (x < w - 1 && a[i + 7]) || (y && a[i - w * 4 + 3]) || (y < h - 1 && a[i + w * 4 + 3])) hit.push(i); }
  for (const i of hit) { a[i] = col[0]; a[i + 1] = col[1]; a[i + 2] = col[2]; a[i + 3] = 255; }
  c.g.putImageData(d, 0, 0); return c;
}
const flip = c => { const o = mk(c.width, c.height); o.g.translate(c.width, 0); o.g.scale(-1, 1); o.g.drawImage(c, 0, 0); return o; };

// ---------- ground ----------
const G = 0, RD = 1, SW = 2, TR = 3, WA = 4, BR = 5, CL = 6, FL = 7, DT = 8, PZ = 9, CR = 10, WD = 11, WF = 12, WALL = 13, CP = 14, ST = 15, VOID = 16, ICE = 17;
const SOLID = new Set([WA, CL, WALL, VOID]);
function groundTile(g, m, x, y) {
  const X = x * T, Y = y * T, at = (a, b) => (a < 0 || b < 0 || a >= m.w || b >= m.h) ? m.g[y * m.w + x] : m.g[b * m.w + a], t = at(x, y);
  const spk = (n, cols, w = 1, h = 1) => { for (let i = 0; i < n; i++) R(g, X + rnd() * (16 - w), Y + rnd() * (16 - h), w, h, cols[rnd() * cols.length | 0]); };
  const grass = () => { R(g, X, Y, 16, 16, '#58a04c'); spk(7, ['#4c9145', '#68b257', '#4c9145']); if (rnd() < .4) { const a = X + 2 + rnd() * 10, b = Y + 4 + rnd() * 9; R(g, a, b, 1, 3, '#3f8340'); R(g, a + 2, b + 1, 1, 2, '#3f8340'); R(g, a + 1, b - 1, 1, 3, '#7cc465'); } };
  if (t === G) grass();
  else if (t === WD) { R(g, X, Y, 16, 16, '#3f7f42'); spk(9, ['#366f3b', '#4a8d49', '#54603a'], 2, 1); }
  else if (t === FL) { grass(); for (let i = 0; i < 4; i++) { const a = X + 1 + rnd() * 12, b = Y + 1 + rnd() * 11, c = ['#f4d35e', '#ee6c8a', '#ffffff', '#b28dff'][rnd() * 4 | 0]; R(g, a, b + 1, 3, 1, c); R(g, a + 1, b, 1, 3, c); R(g, a + 1, b + 1, 1, 1, '#c8882a'); } }
  else if (t === RD) { R(g, X, Y, 16, 16, '#6d6c7a'); spk(6, ['#666573', '#767584']); const h = at(x - 1, y) === RD && at(x + 1, y) === RD, v = at(x, y - 1) === RD && at(x, y + 1) === RD; if (h && v && at(x, y - 2) !== RD && at(x, y + 2) !== RD && x % 2) R(g, X + 2, Y + 7, 12, 2, '#d9b84a'); else if (h && v && at(x - 2, y) !== RD && at(x + 2, y) !== RD && y % 2) R(g, X + 7, Y + 2, 2, 12, '#d9b84a'); }
  else if (t === SW) { R(g, X, Y, 16, 16, '#cfc6b4'); spk(4, ['#c4baa6', '#d9d1c0']); R(g, X, Y + 15, 16, 1, '#b3a994'); R(g, X + (y % 2 ? 7 : 15), Y, 1, 16, '#b3a994'); }
  else if (t === TR) { R(g, X, Y, 16, 16, '#9b969c'); spk(5, ['#928d94', '#a6a1a7']); }
  else if (t === BR) { R(g, X, Y, 16, 16, '#a9794a'); for (let i = 0; i < 4; i++) { R(g, X, Y + i * 4, 16, 1, '#855a34'); R(g, X, Y + i * 4 + 1, 16, 1, '#bd8d5a'); } if (at(x - 1, y) !== BR) R(g, X, Y, 2, 16, '#6e4a2c'); if (at(x + 1, y) !== BR) R(g, X + 14, Y, 2, 16, '#6e4a2c'); }
  else if (t === DT) { R(g, X, Y, 16, 16, '#b08a5a'); spk(8, ['#a27d50', '#be9a69']); }
  else if (t === PZ) { R(g, X, Y, 16, 16, '#b8705a'); for (let i = 0; i < 4; i++) { R(g, X, Y + i * 4 + 3, 16, 1, '#96543f'); R(g, X + (i % 2 ? 4 : 12), Y + i * 4, 1, 3, '#96543f'); } spk(3, ['#c98069']); }
  else if (t === CR) { R(g, X, Y, 16, 16, '#7a5a38'); for (let i = 0; i < 2; i++) { R(g, X, Y + i * 8 + 2, 16, 4, '#4f8a35'); for (let k = 0; k < 4; k++) { R(g, X + k * 4 + 1, Y + i * 8, 2, 5, '#6fae44'); R(g, X + k * 4 + 1, Y + i * 8, 1, 2, '#a5d25e'); } } }
  else if (t === WA) { R(g, X, Y, 16, 16, '#3b7fb8'); spk(4, ['#3575ad', '#4a8fc7'], 3, 1); }
  else if (t === CL) { R(g, X, Y, 16, 16, '#c9b48a'); for (let i = 0; i < 4; i++) { R(g, X, Y + i * 4 + 3, 16, 1, i % 2 ? '#8f7a55' : '#a8926a'); R(g, X + rnd() * 14, Y + i * 4, 1, 3, '#9d875f'); R(g, X + rnd() * 10, Y + i * 4, 5, 1, '#e0cda4'); } if (rnd() < .2) E(g, X + 8, Y + 9, 3, 1, '#5d8f4a'); }
  else if (t === WF) { R(g, X, Y, 16, 16, m.floor || '#b98652'); const f = m.floor || '#b98652'; for (let i = 0; i < 4; i++) { R(g, X, Y + i * 4 + 3, 16, 1, shade(f, -26)); R(g, X + ((x * 7 + i * 5 + y * 3) % 16), Y + i * 4, 1, 3, shade(f, -26)); } }
  else if (t === CP) { const c = m.carpet || '#a83244'; R(g, X, Y, 16, 16, c); R(g, X + 7, Y + 7, 2, 2, shade(c, 40)); R(g, X, Y, 1, 1, shade(c, 40)); if (at(x - 1, y) !== CP) R(g, X, Y, 2, 16, '#e2b84e'); if (at(x + 1, y) !== CP) R(g, X + 14, Y, 2, 16, '#e2b84e'); if (at(x, y - 1) !== CP) R(g, X, Y, 16, 2, '#e2b84e'); if (at(x, y + 1) !== CP) R(g, X, Y + 14, 16, 2, '#e2b84e'); }
  else if (t === ST) { R(g, X, Y, 16, 16, '#8d8a94'); R(g, X, Y + 15, 16, 1, '#6f6c78'); R(g, X + 15, Y, 1, 16, '#6f6c78'); R(g, X, Y, 15, 1, '#a19eaa'); spk(4, ['#83808b', '#9794a0']); }
  else if (t === ICE) { R(g, X, Y, 16, 16, '#a9d8ea'); R(g, X + 3, Y + 4, 6, 1, '#e8fbff'); R(g, X + 8, Y + 10, 5, 1, '#d2f1fa'); }
  else if (t === WALL) {
    const w = m.wall || '#d8c79c', b1 = at(x, y + 1), b2 = at(x, y + 2), open = v => v !== WALL && v !== VOID;
    if (open(b1)) { R(g, X, Y, 16, 16, w); R(g, X, Y + 10, 16, 6, m.trim || '#7a5234'); R(g, X, Y + 10, 16, 1, shade(m.trim || '#7a5234', 40)); R(g, X, Y + 15, 16, 1, '#3a2619'); }
    else if (open(b2)) { R(g, X, Y, 16, 16, w); R(g, X, Y, 16, 3, shade(m.trim || '#7a5234', -10)); if (x % 2) R(g, X, Y + 3, 1, 13, shade(w, -14)); }
    else { R(g, X, Y, 16, 16, '#2b2233'); R(g, X, Y, 16, 1, '#352b40'); }
  } else R(g, X, Y, 16, 16, '#16121c');
  // soft edges between surfaces
  const green = v => v === G || v === FL || v === WD || v === CR;
  if (t === RD) { [[0, -1, 0, 0, 16, 2], [0, 1, 0, 14, 16, 2], [-1, 0, 0, 0, 2, 16], [1, 0, 14, 0, 2, 16]].forEach(e => { if (![RD, BR, TR].includes(at(x + e[0], y + e[1]))) R(g, X + e[2], Y + e[3], e[4], e[5], '#b8b0a4'); }); }
  if (t === TR || t === DT || t === SW) { for (let i = 0; i < 16; i += 2) { if (green(at(x, y - 1))) R(g, X + i, Y, 2, 1 + rnd() * 2, '#58a04c'); if (green(at(x, y + 1))) R(g, X + i, Y + 15 - rnd() * 2, 2, 3, '#4c9145'); if (green(at(x - 1, y))) R(g, X, Y + i, 1 + rnd() * 2, 2, '#58a04c'); if (green(at(x + 1, y))) R(g, X + 15 - rnd() * 2, Y + i, 3, 2, '#4c9145'); } }
  if (t === WA) { const w = v => v === WA || v === BR; if (!w(at(x, y - 1))) { R(g, X, Y, 16, 5, '#8a7148'); R(g, X, Y, 16, 2, '#4c8f45'); R(g, X, Y + 5, 16, 1, '#bfe3f0'); } if (!w(at(x, y + 1))) { R(g, X, Y + 14, 16, 2, '#4c8f45'); R(g, X, Y + 13, 16, 1, '#8fc6de'); } if (!w(at(x - 1, y))) { R(g, X, Y, 2, 16, '#4c8f45'); R(g, X + 2, Y, 1, 16, '#8fc6de'); } if (!w(at(x + 1, y))) { R(g, X + 14, Y, 2, 16, '#4c8f45'); R(g, X + 13, Y, 1, 16, '#8fc6de'); } }
  if (t === CL) { if (at(x, y - 1) !== CL) { R(g, X, Y, 16, 3, '#4c9145'); for (let i = 0; i < 16; i += 2) R(g, X + i, Y + 3, 2, rnd() * 4, '#4c9145'); } if (at(x, y + 1) !== CL && at(x, y + 1) !== WA) R(g, X, Y + 13, 16, 3, '#6e5b3c'); }
}

// ---------- people ----------
function person(o = {}) {
  const c = mk(64, 96), g = c.g, sk = o.skin || '#f1c59c', sk2 = shade(sk, -30), hr = o.hair || '#6b4226', hr2 = shade(hr, 28), sh = o.shirt || '#3a7ca5', sh2 = shade(sh, -30), pn = o.pants || '#3b4a6b', pn2 = shade(pn, -18), shoe = o.shoe || '#4a3226', ink = '#2a1c2a';
  for (let d = 0; d < 4; d++) for (let f = 0; f < 4; f++) {
    const X = f * 16, Y = d * 24 + 1, b = f % 2 ? -1 : 0, r = (x, y, w, h, col) => R(g, X + (d === 2 ? 16 - x - w : x), Y + y, w, h, col), side = d === 1 || d === 2;
    if (o.skirt) { r(5, 16 + b, 6, 2, o.skirt); r(4, 17 + b, 8, 5 - b, o.skirt); r(3, 20, 10, 2, shade(o.skirt, -22)); if (d === 0) { r(6, 16 + b, 4, 5, o.apron || '#f4efe4'); r(6, 19 + b, 4, 1, '#c8434f'); } r(5, 22, 2, 1, shoe); r(9, 22, 2, 1, shoe); }
    else if (side) { if (f % 2) { r(4, 17, 3, 5, f === 1 ? pn : pn2); r(9, 17, 3, 5, f === 1 ? pn2 : pn); r(3, 21, 4, 2, shoe); r(8, 21, 4, 2, shoe); r(5, 16, 6, 2, pn); } else { r(6, 17, 4, 5, pn); r(5, 21, 5, 2, shoe); } }
    else { const L = f === 1 ? 1 : 0, Q = f === 3 ? 1 : 0; r(5, 17, 3, 5 - L, pn); r(8, 17, 3, 5 - Q, pn2); r(5, 21 - L, 3, 2, shoe); r(8, 21 - Q, 3, 2, shoe); }
    // torso
    if (side) { r(5, 11 + b, 6, 7, sh); r(9, 11 + b, 2, 7, sh2); if (o.plaid) { r(5, 13 + b, 6, 1, o.plaid); r(7, 11 + b, 1, 7, o.plaid); } if (o.pack && d) r(11, 11 + b, 3, 6, o.pack); const s = f === 1 ? -2 : f === 3 ? 2 : 0; r(7 + s / 2, 12 + b, 2, 4, sh2); r(7 + s, 15 + b, 2, 2, sk); }
    else { r(4, 11 + b, 8, 7, sh); r(10, 11 + b, 2, 7, sh2); if (o.plaid) { r(4, 13 + b, 8, 1, o.plaid); r(4, 16 + b, 8, 1, o.plaid); r(6, 11 + b, 1, 7, o.plaid); r(9, 11 + b, 1, 7, o.plaid); } if (o.knit) for (let i = 4; i < 12; i += 2) { r(i, 12 + b, 1, 1, o.knit); r(i + 1, 13 + b, 1, 1, o.knit); } const a = f === 1 ? 1 : 0, z = f === 3 ? 1 : 0; r(2, 12 + b - a, 2, 4, sh2); r(2, 16 + b - a, 2, 1, sk); r(12, 12 + b - z, 2, 4, sh2); r(12, 16 + b - z, 2, 1, sk); if (o.pack && d === 3) { r(4, 11 + b, 8, 6, o.pack); r(5, 13 + b, 6, 1, shade(o.pack, -30)); } }
    // head
    r(4, 2 + b, 8, 9, sk); r(3, 4 + b, 10, 5, sk); r(5, 10 + b, 6, 1, sk2);
    if (d === 0) { r(6, 6 + b, 1, 2, ink); r(9, 6 + b, 1, 2, ink); r(5, 8 + b, 1, 1, '#e79a83'); r(10, 8 + b, 1, 1, '#e79a83'); r(4, 1 + b, 8, 3, hr); r(3, 2 + b, 1, 4, hr); r(12, 2 + b, 1, 4, hr); r(5, 1 + b, 3, 1, hr2); if (o.long) { r(2, 4 + b, 2, 8, hr); r(12, 4 + b, 2, 8, hr); } if (o.beard) { r(4, 8 + b, 8, 3, hr); r(7, 8 + b, 2, 1, sk2); } if (o.glasses) { r(5, 6 + b, 3, 1, '#40405a'); r(8, 6 + b, 3, 1, '#40405a'); } }
    else if (side) { r(5, 6 + b, 1, 2, ink); r(2, 7 + b, 1, 1, sk); r(4, 1 + b, 8, 3, hr); r(8, 2 + b, 5, 6, hr); r(5, 1 + b, 3, 1, hr2); if (o.long) r(10, 4 + b, 3, 8, hr); if (o.beard) r(3, 8 + b, 6, 3, hr); }
    else { r(4, 1 + b, 8, 8, hr); r(3, 2 + b, 10, 5, hr); r(5, 2 + b, 3, 1, hr2); if (o.long) { r(4, 8 + b, 8, 5, hr); r(7, 9 + b, 1, 4, hr2); } }
    if (o.hat) { const h2 = shade(o.hat, -34); if (o.tall) { r(4, -1 + b, 8, 4, o.hat); r(5, -1 + b, 4, 1, shade(o.hat, 30)); } r(3, 1 + b, 10, 3, o.hat); r(5, 1 + b, 4, 1, shade(o.hat, 26)); if (d === 0) r(3, 4 + b, 10, 1, h2); if (side) r(1, 3 + b, 6, 1, h2); if (d === 3) r(3, 3 + b, 10, 1, h2); }
  }
  return outline(c);
}
function bikeSheet(col) { // rows: down, left, right, up; 2 frames
  const c = mk(48, 96), g = c.g;
  for (let d = 0; d < 4; d++) for (let f = 0; f < 2; f++) {
    const X = f * 24, Y = d * 24;
    if (d === 1 || d === 2) { const m = x => d === 1 ? X + x : X + 23 - x; for (const w of [5, 18]) { E(g, m(w), Y + 17, 5, 5, '#2b2a35'); E(g, m(w), Y + 17, 3, 3, '#cfd3da'); E(g, m(w), Y + 17, 2, 2, '#9aa0ab'); R(g, m(w) - (f ? 0 : 3), Y + 17 - (f ? 3 : 0), f ? 1 : 7, f ? 7 : 1, '#565b68'); } const p = (x, y, w, h) => R(g, d === 1 ? X + x : X + 24 - x - w, Y + y, w, h, col); p(6, 11, 10, 2); p(9, 13, 2, 4); p(14, 10, 2, 7); p(5, 8, 2, 8); R(g, d === 1 ? X + 3 : X + 17, Y + 7, 4, 2, '#3a3a46'); R(g, d === 1 ? X + 13 : X + 7, Y + 8, 5, 2, '#5a3826'); }
    else { R(g, X + 10, Y + 13, 4, 10, '#2b2a35'); R(g, X + 11, Y + 14 + f, 2, 1, '#8a8f9b'); R(g, X + 11, Y + 18 + f, 2, 1, '#8a8f9b'); R(g, X + 6, Y + 10, 12, 2, '#3a3a46'); R(g, X + 10, Y + 9, 4, 5, col); if (!d) E(g, X + 11.5, Y + 12, 1, 1, '#fff2a8'); }
  }
  return outline(c);
}

// ---------- animals ----------
function goose(p) { // 40x36, faces left; p: 0,1 walk 2 windup 3 charge 4 dizzy
  const c = mk(40, 36), g = c.g, low = p === 2 || p === 3;
  R(g, 19, 27, 2, 6 - (p === 1 ? 2 : 0), '#2d2a30'); R(g, 25, 27, 2, 6 - (p === 0 ? 2 : 0), '#2d2a30'); R(g, 17, 32, 4, 1, '#2d2a30'); R(g, 23, 32, 4, 1, '#2d2a30');
  E(g, 23, 22, 10, 6, '#8d7a64'); E(g, 23, 25, 8, 3, '#cdbfa6'); E(g, 16, 22, 4, 5, '#cdbfa6'); E(g, 33, 19, 4, 2, '#f6f1e6'); R(g, 34, 17, 4, 2, '#2f2b33');
  for (let i = 0; i < 4; i++) R(g, 18 + i * 3, 18 + i % 2 * 2, 6, 1, '#6e5d4b');
  if (p === 3) { E(g, 24, 11, 6, 5, '#8d7a64'); R(g, 20, 6, 3, 8, '#6e5d4b'); R(g, 25, 5, 3, 9, '#6e5d4b'); R(g, 29, 7, 2, 7, '#6e5d4b'); }
  if (low) { R(g, 6, 17, 10, 4, '#29262d'); E(g, 6, 17, 4, 3, '#29262d'); R(g, 5, 18, 4, 2, '#f6f1e6'); R(g, 0, 17, 3, 1, '#4a4650'); R(g, 0, 19, 3, 1, '#4a4650'); R(g, 1, 18, 2, 1, '#e8697a'); R(g, 5, 15, 1, 1, '#fff'); }
  else { R(g, 12, 7, 4, 14, '#29262d'); E(g, 12, 6, 4, 3, '#29262d'); R(g, 11, 7, 4, 2, '#f6f1e6'); R(g, 5, 6, 4, 2, '#4a4650'); R(g, 11, 4, 1, 1, '#fff'); }
  if (p === 4) { R(g, 10, 1, 1, 1, '#ffe27a'); R(g, 16, 0, 2, 1, '#ffe27a'); R(g, 6, 2, 1, 1, '#ffe27a'); }
  return outline(c);
}
function raccoon(p) { // 36x30, faces left; 0 sit 1,2 run 3 throw 4 dizzy
  const c = mk(36, 30), g = c.g, a = '#8f8d98', dk = '#3a3642', lt = '#d9d5d6', run = p === 1 || p === 2;
  for (let i = 0; i < 6; i++) E(g, 25 + i * 1.6, (run ? 16 : 22) - i * (run ? .6 : 2), 3, 2, i % 2 ? dk : a);
  if (run) { E(g, 18, 17, 9, 5, a); E(g, 18, 20, 7, 2, lt); const s = p === 1 ? 0 : 3; [10 + s, 14 - s, 21 + s, 25 - s].forEach(x => R(g, x, 21, 3, 5, dk)); }
  else { E(g, 19, 19, 7, 7, a); E(g, 17, 21, 4, 5, lt); R(g, 12, 25, 5, 2, dk); R(g, 19, 25, 5, 2, dk); if (p === 3) { R(g, 7, 8, 3, 8, dk); E(g, 8, 6, 2, 2, '#d94f4f'); } else R(g, 10, 17, 5, 3, dk); }
  const hx = run ? 9 : 14, hy = run ? 13 : 9; R(g, hx - 5, hy - 7, 3, 4, dk); R(g, hx + 3, hy - 7, 3, 4, dk); E(g, hx, hy, 7, 5, a); R(g, hx - 6, hy - 3, 13, 2, lt); R(g, hx - 6, hy - 1, 5, 3, dk); R(g, hx + 2, hy - 1, 5, 3, dk); E(g, hx - 1, hy + 3, 3, 2, lt); R(g, hx - 2, hy + 2, 2, 2, '#1d1a22'); R(g, hx - 4, hy, 1, 1, p === 4 ? '#ffe27a' : '#fff'); R(g, hx + 3, hy, 1, 1, p === 4 ? '#ffe27a' : '#fff');
  return outline(c);
}
function turtle(p) { // 64x36, faces left; 0,1 walk 2 windup 3 lunge
  const c = mk(64, 36), g = c.g, sk = '#6f7348', s1 = '#4b5236', s2 = '#66704a', s3 = '#8a9464';
  R(g, 50, 24, 12, 3, sk); R(g, 53, 22, 2, 2, s1); R(g, 57, 23, 2, 1, s1); const w = p === 1 ? 2 : 0; [26 + w, 43 - w].forEach(x => { E(g, x, 28, 4, 3, sk); R(g, x - 4, 31, 8, 1, '#d8d2a8'); });
  const nx = p === 3 ? 4 : p === 2 ? 18 : 12; R(g, nx + 4, 19, 26 - nx, 6, sk); E(g, nx + 3, 20, 5, 4, sk); R(g, nx - 2, 21, 4, 1, '#2a2a1c'); if (p === 3) { R(g, nx - 3, 18, 5, 2, '#d8d2a8'); R(g, nx - 3, 22, 5, 2, '#d8d2a8'); R(g, nx - 2, 20, 5, 2, '#c55a5a'); } R(g, nx + 2, 17, 2, 2, '#f2d65c'); R(g, nx + 2, 18, 1, 1, '#1d1a14');
  E(g, 35, 19, 15, 10, s1); E(g, 35, 17, 13, 8, s2); for (let i = 0; i < 3; i++) { E(g, 27 + i * 8, 16, 3, 5, s1); E(g, 27 + i * 8, 15, 2, 4, s3); R(g, 26 + i * 8, 9, 3, 2, s3); } R(g, 21, 24, 28, 2, '#35391f');
  return outline(c);
}
function bat(f) { const c = mk(24, 14), g = c.g, b = '#4d3b45'; if (f) { E(g, 6, 5, 5, 2, b); E(g, 17, 5, 5, 2, b); R(g, 1, 6, 3, 3, b); R(g, 19, 6, 3, 3, b); } else { E(g, 6, 8, 4, 2, b); E(g, 17, 8, 4, 2, b); R(g, 3, 9, 2, 3, b); R(g, 18, 9, 2, 3, b); } E(g, 11.5, 7, 3, 4, '#6d5560'); R(g, 9, 2, 2, 2, '#6d5560'); R(g, 13, 2, 2, 2, '#6d5560'); R(g, 10, 6, 1, 1, '#ffd86b'); R(g, 13, 6, 1, 1, '#ffd86b'); return outline(c); }
function eagle(f) { const c = mk(40, 22), g = c.g, b = '#4a3527', y = f ? 5 : 12; E(g, 9, y, 8, 2, b); E(g, 30, y, 8, 2, b); E(g, 14, (y + 10) / 2, 5, 3, b); E(g, 25, (y + 10) / 2, 5, 3, b); E(g, 20, 11, 4, 5, '#5b4231'); E(g, 20, 18, 3, 2, '#f5f1e8'); E(g, 20, 5, 3, 3, '#f5f1e8'); R(g, 19, 7, 2, 3, '#eeb52f'); return outline(c); }
function smallBeast(k, f) { const c = mk(22, 18), g = c.g; if (k === 'duck') { E(g, 11, 11, 6, 4, '#8a6f52'); E(g, 5, 6, 3, 3, '#2c7a4b'); R(g, 0, 6, 3, 2, '#e8b23a'); R(g, 4, 9, 3, 1, '#fff'); R(g, 9, 15, 1, 2, '#e08a2c'); R(g, 12, 15, 1, 2, '#e08a2c'); } else if (k === 'dog') { E(g, 11, 10, 6, 3, '#d8a35a'); E(g, 4, 6, 3, 3, '#d8a35a'); R(g, 5, 4, 3, 4, '#a87236'); R(g, 1, 7, 2, 2, '#2a1c2a'); R(g, 16, 5 + f, 2, 4, '#d8a35a'); [6, 9, 13, 15].forEach((x, i) => R(g, x, 13, 2, 4 - (i % 2 === f ? 1 : 0), '#c08a44')); R(g, 9, 11, 5, 2, '#f3e4c8'); } else { E(g, 10, 12, 4, 3, '#b5713f'); E(g, 5, 9, 2, 2, '#b5713f'); E(g, 15, 8, 3, 5, '#cd8a55'); R(g, 4, 8, 1, 1, '#1d1a22'); R(g, 7, 15, 2, 1, '#8a5230'); } return outline(c); }
function cow() { const c = mk(32, 24), g = c.g; E(g, 17, 12, 10, 6, '#f6f1e8'); E(g, 14, 10, 3, 3, '#2e2a33'); E(g, 22, 12, 3, 3, '#2e2a33'); E(g, 6, 9, 4, 4, '#f6f1e8'); R(g, 2, 10, 4, 3, '#e8a9a0'); R(g, 5, 5, 3, 3, '#2e2a33'); R(g, 5, 8, 1, 1, '#1d1a22'); [10, 13, 22, 25].forEach(x => R(g, x, 17, 2, 5, '#e2dbcf')); R(g, 18, 17, 4, 2, '#e8a9a0'); return outline(c); }

// ---------- scenery ----------
function tree(kind) {
  if (kind === 'pine') { const c = mk(28, 48), g = c.g; R(g, 12, 38, 4, 9, '#6b4a30'); for (let i = 0; i < 5; i++) { const y = 4 + i * 8, w = 4 + i * 2.1; for (let k = 0; k < 9; k++) { const q = Math.round(w * (k + 2) / 10); R(g, 14 - q, y + k, q * 2, 1, k > 6 ? '#1f5138' : '#2f6e48'); R(g, 14 - q, y + k, Math.max(1, q * .7), 1, k > 6 ? '#2f6e48' : '#458a58'); } } return outline(c, [22, 44, 34]); }
  if (kind === 'birch') { const c = mk(28, 46), g = c.g; R(g, 12, 22, 4, 23, '#ece6da'); for (let i = 0; i < 5; i++) R(g, 12 + i % 2 * 2, 25 + i * 4, 2, 1, '#4a4148'); [[14, 14, 11, 10, '#6f9f3e'], [8, 16, 6, 6, '#6f9f3e'], [13, 11, 9, 7, '#8fbf4e'], [10, 8, 5, 4, '#b3d968']].forEach(a => E(g, ...a)); for (let i = 0; i < 26; i++) R(g, 5 + rnd() * 18, 5 + rnd() * 18, 2, 1, rnd() < .5 ? '#5e8c34' : '#a5cf5c'); return outline(c, [44, 60, 28]); }
  const c = mk(40, 48), g = c.g; R(g, 17, 32, 6, 14, '#6b4a30'); R(g, 21, 32, 2, 14, '#4f3522'); R(g, 14, 44, 12, 2, '#5b3e28');
  [[20, 18, 17, 14, '#2f6b35'], [10, 22, 8, 8, '#2f6b35'], [30, 22, 8, 8, '#2f6b35'], [18, 15, 14, 11, '#418442'], [11, 19, 7, 6, '#418442'], [16, 11, 9, 7, '#58a04c'], [25, 14, 6, 5, '#58a04c'], [13, 8, 5, 3, '#7cc465']].forEach(a => E(g, ...a));
  for (let i = 0; i < 50; i++) { const a = rnd() * 6.28, q = rnd() * 14; R(g, 19 + Math.cos(a) * q, 17 + Math.sin(a) * q * .8, 2, 1, rnd() < .5 ? '#2f6b35' : '#6db55a'); } return outline(c, [24, 44, 30]);
}
function win(g, x, y, w, h, arch, lit) { R(g, x - 1, y - 1, w + 2, h + 3, '#efe6d2'); R(g, x, y, w, h, lit ? '#f6d67c' : '#4a6f94'); R(g, x, y, w, h / 2, lit ? '#ffe9a8' : '#6d95b8'); R(g, x + 1, y + 1, 2, h / 2, lit ? '#fff6d0' : '#b9d7e8'); R(g, x + w / 2, y, 1, h, '#efe6d2'); R(g, x, y + h / 2, w, 1, '#efe6d2'); if (arch) { R(g, x - 1, y - 3, w + 2, 2, '#b98f5e'); R(g, x + 1, y - 4, w - 2, 1, '#b98f5e'); } R(g, x - 1, y + h + 1, w + 2, 1, '#9c8f78'); }
function building(o) {
  const W = o.w * T, f = o.f || 2, wh = f * 20 + 10, rh = o.roof === 'flat' ? 8 : (o.rh || 28), th = o.tower ? 34 : 4, H = wh + rh + th, c = mk(W, H), g = c.g, wy = H - wh, col = o.col || '#b0583f', rc = o.rc || '#6a4a58';
  // wall
  R(g, 0, wy, W, wh, col); const kind = o.wall || 'brick';
  if (kind === 'brick') for (let y = 0; y < wh; y += 4) { R(g, 0, wy + y + 3, W, 1, shade(col, -22)); for (let x = (y / 4 % 2) * 4; x < W; x += 8) { R(g, x, wy + y, 1, 3, shade(col, -22)); if (rnd() < .15) R(g, x + 1, wy + y, 7, 3, shade(col, 14)); } }
  if (kind === 'stone') for (let y = 0; y < wh; y += 6) { R(g, 0, wy + y + 5, W, 1, shade(col, -26)); for (let x = (y / 6 % 2) * 6; x < W; x += 12) { R(g, x, wy + y, 1, 5, shade(col, -26)); R(g, x + 1, wy + y, 10, 1, shade(col, 16)); } }
  if (kind === 'siding') for (let y = 0; y < wh; y += 3) R(g, 0, wy + y + 2, W, 1, shade(col, -16));
  if (kind === 'log') for (let y = 0; y < wh; y += 5) { R(g, 0, wy + y + 4, W, 1, '#4a3020'); R(g, 0, wy + y, W, 1, shade(col, 24)); }
  if (kind === 'barn') for (let x = 0; x < W; x += 5) R(g, x, wy, 1, wh, shade(col, -26));
  R(g, W - 4, wy, 4, wh, shade(col, -34)); R(g, 0, H - 3, W, 3, '#5a4f4a');
  // roof
  if (o.roof === 'flat') { const tr = o.trim || '#e6dcc4'; R(g, 0, wy - 8, W, 9, tr); R(g, 0, wy - 8, W, 2, shade(tr, 22)); R(g, 0, wy, W, 2, shade(tr, -50)); for (let x = 2; x < W; x += 6) R(g, x, wy - 3, 3, 3, shade(tr, -40)); }
  else { for (let y = 0; y < rh; y++) { const ins = Math.round((rh - y) * (o.steep || .45)) - 2; R(g, ins, wy - rh + y, W - ins * 2, 1, y % 5 === 4 ? shade(rc, -24) : y % 5 === 0 ? shade(rc, 16) : rc); if (y % 5 < 4) for (let x = ins + (y / 5 | 0) % 2 * 4; x < W - ins; x += 8) R(g, x, wy - rh + y, 1, 1, shade(rc, -24)); } R(g, 0, wy - 1, W, 3, shade(rc, -44)); if (o.chim) { R(g, W * .72, wy - rh - 2, 7, 14, '#9c4f3c'); R(g, W * .72 - 1, wy - rh - 3, 9, 2, '#d8cbb0'); } }
  // windows
  const n = o.n || Math.max(2, o.w - 1), dx = o.dx == null ? W / 2 : o.dx * T + 8;
  for (let k = 0; k < f; k++) for (let i = 0; i < n; i++) { const x = (i + .5) * W / n - 4, y = wy + 6 + k * 20; if (k === f - 1 && (Math.abs(x + 4 - dx) < 14 || o.awn || o.noground)) continue; win(g, x, y, 8, 11, o.arch, o.lit); }
  if (o.awn) { const y = H - 27; for (let i = 0; i < 2; i++) { const x = i ? dx + 10 : 4, w = i ? W - dx - 15 : dx - 14; if (w > 8) { R(g, x, H - 19, w, 13, '#efe6d2'); R(g, x + 1, H - 18, w - 2, 11, '#6d95b8'); R(g, x + 3, H - 17, 3, 9, '#b9d7e8'); for (let q = x + 8; q < x + w - 4; q += 7) R(g, q, H - 11, 4, 4, ['#e8b84a', '#d9585a', '#6ab06f', '#fff'][q % 4]); } } for (let x = 0; x < W; x += 6) { R(g, x, y, 6, 8, (x / 6) % 2 ? '#f6efe0' : o.awn); E(g, x + 2.5, y + 8, 2, 1, (x / 6) % 2 ? '#f6efe0' : o.awn); } R(g, 0, y - 1, W, 2, shade(o.awn, -40)); }
  if (o.cols) for (const x of [dx - 26, dx - 15, dx + 11, dx + 22]) { R(g, x, wy + 4, 5, wh - 7, '#f3ecdc'); R(g, x + 4, wy + 4, 1, wh - 7, '#b9ae98'); R(g, x - 1, wy + 3, 7, 2, '#fff8ea'); R(g, x - 1, H - 6, 7, 3, '#d8cdb6'); }
  if (o.cols) { for (let y = 0; y < 12; y++) R(g, dx - 30 + (12 - y) * 2.4, wy - 10 + y, 60 - (12 - y) * 4.8, 1, y > 9 ? '#d8cdb6' : '#f3ecdc'); }
  // door
  if (!o.nodoor) { const dc = o.door || '#5b3a2a'; R(g, dx - 8, H - 22, 16, 20, '#efe6d2'); R(g, dx - 6, H - 20, 12, 18, dc); R(g, dx - 5, H - 19, 4, 8, shade(dc, 45)); R(g, dx + 1, H - 19, 4, 8, shade(dc, 45)); R(g, dx + 3, H - 10, 2, 2, '#f2cf5b'); R(g, dx - 10, H - 3, 20, 3, '#b9ae98'); }
  // tower
  if (o.tower === 'clock') { const x = W / 2, y = wy - rh; R(g, x - 13, y - 14, 26, 24, col); R(g, x - 13, y - 15, 26, 3, '#e6dcc4'); E(g, x, y - 3, 6, 6, '#efe6d2'); E(g, x, y - 3, 5, 5, '#fff'); R(g, x, y - 7, 1, 5, '#2a1c2a'); R(g, x, y - 3, 4, 1, '#2a1c2a'); E(g, x, y - 16, 10, 7, '#7fa89a'); R(g, x - 12, y - 16, 25, 9, 'rgba(0,0,0,0)'); R(g, x - 13, y - 14, 26, 2, '#e6dcc4'); R(g, x, y - 29, 1, 8, '#5b5560'); }
  if (o.tower === 'steeple') { const x = o.tx ? o.tx * T : W / 2, y = wy - rh + 8; R(g, x - 8, y - 6, 16, rh, '#f3ecdc'); R(g, x + 5, y - 6, 3, rh, '#cfc4ae'); win(g, x - 3, y, 6, 9, 1); for (let i = 0; i < 28; i++) R(g, x - i * .3, y - 34 + i, i * .6 + 1, 1, i % 4 ? rc : shade(rc, -20)); R(g, x, y - 38, 1, 6, '#e8c860'); R(g, x - 2, y - 36, 5, 1, '#e8c860'); }
  if (o.tower === 'tower') { const x = W / 2; R(g, x - 16, 14, 32, H - 40, col); for (let y = 14; y < H - 28; y += 4) R(g, x - 16, y + 3, 32, 1, shade(col, -22)); R(g, x + 12, 14, 4, H - 40, shade(col, -30)); win(g, x - 10, 26, 7, 11, 1); win(g, x + 3, 26, 7, 11, 1); win(g, x - 10, 48, 7, 11, 1); win(g, x + 3, 48, 7, 11, 1); for (let y = 0; y < 14; y++) R(g, x - 4 - y, y, 8 + y * 2, 1, y % 4 === 3 ? shade(rc, -20) : rc); }
  // emblem over the door
  if (o.sign) { const x = dx, y = wy + (f > 1 ? 9 : 4); R(g, x - 9, y, 18, 13, '#3b2a20'); R(g, x - 8, y + 1, 16, 11, '#f3e6c4'); const s = o.sign; if (s === 'book') { R(g, x - 5, y + 3, 5, 7, '#3a7ca5'); R(g, x + 1, y + 3, 5, 7, '#c8434f'); } if (s === 'quilt') for (let i = 0; i < 9; i++) R(g, x - 6 + i % 3 * 4, y + 2 + (i / 3 | 0) * 3, 4, 3, ['#c8434f', '#f6efe0', '#3a5fa5'][i % 3 ^ (i / 3 | 0) & 1]); if (s === 'candy') { E(g, x, y + 6, 3, 3, '#e86a92'); R(g, x - 6, y + 4, 2, 5, '#e86a92'); R(g, x + 5, y + 4, 2, 5, '#e86a92'); } if (s === 'leaf') { E(g, x, y + 6, 4, 3, '#4c9145'); R(g, x - 4, y + 6, 9, 1, '#2f6b35'); } if (s === 'bed') { R(g, x - 6, y + 5, 12, 4, '#7a4ea0'); R(g, x - 6, y + 3, 3, 3, '#fff'); } if (s === 'rose') { E(g, x, y + 6, 4, 4, '#c8434f'); E(g, x, y + 6, 2, 2, '#e8b84a'); R(g, x - 7, y + 6, 3, 2, '#3a5fa5'); R(g, x + 5, y + 6, 3, 2, '#3a5fa5'); } if (s === 'fish') { E(g, x - 1, y + 6, 5, 2, '#7f9fb0'); R(g, x + 4, y + 4, 2, 5, '#7f9fb0'); R(g, x - 4, y + 5, 1, 1, '#000'); } if (s === 'news') { R(g, x - 5, y + 2, 11, 9, '#fffaf0'); R(g, x - 4, y + 3, 9, 2, '#2a1c2a'); for (let i = 0; i < 3; i++) R(g, x - 4, y + 6 + i * 2, i < 2 ? 4 : 9, 1, '#8a8590'); R(g, x + 1, y + 6, 4, 3, '#7fb8d8'); } if (s === 'cone') { for (let i = 0; i < 5; i++) R(g, x - 2 + i * .5, y + 6 + i, 5 - i, 1, '#d9a05a'); E(g, x, y + 4, 3, 2, '#fff'); R(g, x - 1, y + 1, 2, 2, '#f4a9c0'); } if (s === 'pizza') { for (let i = 0; i < 8; i++) R(g, x - 6 + i * .7, y + 3 + i, 12 - i * 1.4, 1, i ? '#f2cf4b' : '#b5713f'); R(g, x - 3, y + 5, 2, 2, '#c8343f'); R(g, x + 1, y + 6, 2, 2, '#c8343f'); } if (s === 'mug') { R(g, x - 4, y + 3, 7, 7, '#e0a030'); R(g, x - 4, y + 2, 7, 2, '#fff'); R(g, x + 3, y + 5, 2, 3, '#e0a030'); } }
  return c;
}
const paint = (w, h, fn, ol = 1) => { const c = mk(w, h); fn(c.g); return ol ? outline(c) : c; };
const A = {}; // finished art
function buildArt() {
  A.alton = person({ shirt: '#c8553d', plaid: '#7d2f2a', hair: '#5b3a24', hat: '#2f6f5e', pants: '#41557a', pack: '#c79a4b' });
  A.solveig = person({ shirt: '#26456e', knit: '#f4efe4', hair: '#e8c56a', long: 1, pants: '#6b4f3a' });
  A.bunadS = person({ shirt: '#f4efe4', hair: '#e8c56a', long: 1, skirt: '#7d2438', apron: '#f4efe4' });
  A.arne = person({ shirt: '#5a7a4a', hair: '#dcdcdc', beard: 1, hat: '#8a6a3a', pants: '#5a4636' });
  A.berit = person({ shirt: '#d9a13b', hair: '#b9b4b0', glasses: 1, pants: '#4a3b5a' });
  A.marit = person({ shirt: '#8a3b5a', hair: '#7a3f22', long: 1, pants: '#2f3550' });
  A.halvard = person({ shirt: '#2e2e3c', hair: '#8d8d95', glasses: 1, pants: '#2e2e3c' });
  A.nels = person({ shirt: '#3a62a0', hat: '#22406e', hair: '#c98a4a', pants: '#5b5b66' });
  A.tove = person({ shirt: '#6a7f3f', hat: '#6a7f3f', hair: '#2e2420', skin: '#b9825a', pants: '#77613f' });
  A.clerks = [person({ shirt: '#b8475e', hair: '#3a2418', long: 1, pants: '#444' }), person({ shirt: '#4a8f8a', hair: '#d8a24a', glasses: 1 }), person({ shirt: '#f0e6d2', hair: '#5a2f1c', hat: '#ffffff', tall: 1, skin: '#d9a27c' }), person({ shirt: '#4c8f45', hair: '#1f1a1c', skin: '#8a5a3c' }), person({ shirt: '#5a3a7a', hair: '#c9c4be', beard: 1 })];
  A.folk = [person({ shirt: '#e0a13b', hair: '#4a2f20' }), person({ shirt: '#6fae8a', hair: '#e2c070', long: 1 }), person({ shirt: '#7a5aa0', hair: '#201a1e', skin: '#9a6a48' }), person({ shirt: '#d86a7a', hair: '#a85a2a', long: 1 }), person({ shirt: '#4a6fb0', hair: '#dadada', beard: 1 }), person({ shirt: '#3f4f8f', hair: '#e8c56a', hat: '#3f4f8f' }), person({ shirt: '#f4efe4', skirt: '#1f3f6a', hair: '#e0b85a', long: 1 }), person({ shirt: '#f4efe4', skirt: '#2f5f3a', hair: '#7a4a28', long: 1 }), person({ shirt: '#8a2f3a', knit: '#fff', hair: '#c9a04a', pants: '#222b3f' })];
  A.bike = bikeSheet('#d9503f');
  A.goose = [0, 1, 2, 3, 4].map(goose); A.gooseR = A.goose.map(flip);
  A.rac = [0, 1, 2, 3, 4].map(raccoon); A.racR = A.rac.map(flip);
  A.turtle = [0, 1, 2, 3].map(turtle); A.turtleR = A.turtle.map(flip);
  A.bat = [bat(0), bat(1)]; A.eagle = [eagle(0), eagle(1)]; A.cow = cow(); A.cowR = flip(A.cow);
  for (const k of ['duck', 'dog', 'squirrel']) { A[k] = [smallBeast(k, 0), smallBeast(k, 1)]; A[k + 'R'] = A[k].map(flip); }
  A.oak = [tree('oak'), tree('oak'), tree('oak')]; A.pine = [tree('pine')]; A.birch = [tree('birch'), tree('birch')];
  A.bush = paint(18, 14, g => { E(g, 9, 7, 7, 5, '#2f6b35'); E(g, 7, 5, 5, 3, '#4f9447'); E(g, 6, 4, 2, 1, '#7cc465'); R(g, 12, 7, 2, 2, '#e8697a'); R(g, 5, 9, 2, 2, '#e8697a'); });
  A.rock = paint(18, 14, g => { E(g, 9, 8, 7, 4, '#9b917f'); E(g, 7, 6, 4, 2, '#c4baa6'); });
  A.lamp = paint(16, 44, g => { R(g, 7, 10, 2, 32, '#3a4a44'); R(g, 5, 40, 6, 3, '#3a4a44'); R(g, 5, 2, 6, 8, '#fff0b8'); R(g, 4, 1, 8, 2, '#3a4a44'); R(g, 4, 9, 8, 1, '#3a4a44'); E(g, 3, 20, 2, 2, '#e8697a'); E(g, 12, 20, 2, 2, '#f4d35e'); R(g, 2, 18, 12, 1, '#3a4a44'); });
  A.flagN = paint(16, 12, g => { R(g, 1, 1, 14, 10, '#ba2b3a'); R(g, 5, 1, 4, 10, '#fff'); R(g, 1, 4, 14, 4, '#fff'); R(g, 6, 1, 2, 10, '#24407e'); R(g, 1, 5, 14, 2, '#24407e'); });
  A.bench = paint(28, 16, g => { R(g, 2, 3, 24, 3, '#a8733f'); R(g, 2, 8, 24, 3, '#c08a50'); R(g, 4, 11, 2, 4, '#3f3a40'); R(g, 22, 11, 2, 4, '#3f3a40'); });
  A.sign = paint(18, 20, g => { R(g, 8, 10, 2, 9, '#6b4a30'); R(g, 1, 1, 16, 10, '#8a6238'); R(g, 2, 2, 14, 8, '#e8d9b0'); R(g, 4, 4, 10, 1, '#6b4a30'); R(g, 4, 6, 7, 1, '#6b4a30'); });
  A.nisse = paint(12, 18, g => { for (let i = 0; i < 8; i++) R(g, 6 - i * .5, 1 + i, i + 1, 1, '#c8343f'); R(g, 3, 9, 6, 3, '#f1c59c'); R(g, 3, 11, 6, 4, '#f4f0e8'); R(g, 4, 14, 4, 2, '#6d6c7a'); R(g, 4, 10, 1, 1, '#222'); R(g, 7, 10, 1, 1, '#222'); });
  A.card = paint(16, 13, g => { R(g, 1, 1, 14, 11, '#fbf6e8'); R(g, 3, 3, 6, 5, '#7fb8d8'); R(g, 3, 6, 6, 2, '#5d9f4a'); R(g, 11, 3, 3, 3, '#c8434f'); R(g, 3, 9, 8, 1, '#b8ae98'); });
  A.heart = paint(12, 11, g => { E(g, 3.5, 4, 2, 2, '#e8455a'); E(g, 7.5, 4, 2, 2, '#e8455a'); for (let i = 0; i < 5; i++) R(g, 1 + i, 5 + i, 10 - i * 2, 1, '#e8455a'); R(g, 3, 3, 2, 1, '#ffc2c9'); });
  A.apple = paint(9, 9, g => { E(g, 4, 5, 3, 3, '#d43d3d'); R(g, 4, 0, 1, 2, '#5b3a24'); R(g, 2, 3, 1, 2, '#ff9d8a'); });
  A.feather = paint(12, 6, g => { E(g, 5, 2.5, 4, 1, '#b8a88e'); R(g, 1, 2, 10, 1, '#6e5d4b'); });
  A.butter = paint(12, 9, g => { R(g, 1, 2, 10, 6, '#f2cf4b'); R(g, 1, 2, 10, 2, '#fbe689'); R(g, 1, 7, 10, 1, '#c99c2a'); });
  A.drop = paint(8, 9, g => { E(g, 3.5, 5, 2, 2, '#7cc3e8'); R(g, 3, 1, 1, 3, '#7cc3e8'); });
  A.crate = paint(16, 20, g => { R(g, 0, 1, 16, 18, '#a9794a'); R(g, 0, 1, 16, 5, '#c6935c'); R(g, 0, 6, 16, 1, '#6e4a2c'); R(g, 2, 8, 12, 9, '#93663b'); for (let i = 0; i < 9; i++) R(g, 2 + i * 1.3, 8 + i, 3, 1, '#c6935c'); R(g, 0, 18, 16, 1, '#6e4a2c'); }, 0);
  A.paddle = paint(30, 9, g => { R(g, 0, 3, 18, 2, '#c08a50'); R(g, 0, 2, 3, 4, '#a8733f'); E(g, 22, 4, 6, 3, '#d8a868'); R(g, 20, 3, 5, 2, '#c8434f'); R(g, 22, 2, 2, 4, '#3a5fa5'); });
  A.booth = ['#c8343f', '#2f5f9f', '#3f8f5a', '#d9a13b'].map(col => paint(48, 48, g => { R(g, 4, 18, 2, 28, '#7a5234'); R(g, 42, 18, 2, 28, '#7a5234'); R(g, 5, 28, 38, 16, '#d8c49a'); R(g, 5, 28, 38, 4, '#f3e6c4'); R(g, 5, 34, 38, 1, '#b39c6e'); for (let i = 0; i < 8; i++) for (let y = 0; y < 14; y++) R(g, 2 + i * 5.5 + (14 - y) * (i < 4 ? .5 * (1 - i / 4) : -.5 * ((i - 3) / 4)), 4 + y, 6, 1, i % 2 ? '#fbf6e8' : col); for (let i = 0; i < 8; i++) E(g, 4.5 + i * 5.5, 18, 2, 2, i % 2 ? '#fbf6e8' : col); [10, 18, 26, 34].forEach((x, i) => E(g, x, 26, 3, 2, ['#e0a86a', '#f2cf4b', '#c8434f', '#f6efe0'][i])); }));
  A.stage = paint(112, 72, g => { R(g, 2, 40, 108, 28, '#7a5234'); for (let x = 2; x < 110; x += 6) R(g, x, 40, 1, 28, '#5b3a24'); R(g, 2, 38, 108, 6, '#b98652'); R(g, 6, 6, 4, 34, '#8d8a94'); R(g, 102, 6, 4, 34, '#8d8a94'); R(g, 4, 2, 104, 8, '#24407e'); R(g, 4, 5, 104, 2, '#fff'); R(g, 10, 10, 92, 28, '#ba2b3a'); for (let x = 12; x < 100; x += 8) R(g, x, 10, 3, 28, '#9c1f2f'); R(g, 48, 26, 2, 13, '#333'); R(g, 47, 23, 4, 4, '#555'); });
  A.cowButter = paint(32, 34, g => { R(g, 2, 24, 28, 9, '#efe6d2'); R(g, 2, 24, 28, 2, '#fff'); g.drawImage(A.cow, 0, 2); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = .72; R(g, 0, 0, 32, 24, '#f5d04e'); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; });
  A.gazebo = paint(56, 60, g => { for (let i = 0; i < 20; i++) R(g, 28 - i * 1.3, 4 + i, i * 2.6, 1, i % 4 ? '#8a4f3f' : '#6e3c30'); R(g, 2, 24, 52, 3, '#efe6d2'); [4, 18, 36, 50].forEach(x => R(g, x, 27, 3, 26, '#f3ecdc')); R(g, 2, 50, 52, 7, '#c9b48a'); R(g, 4, 42, 48, 2, '#efe6d2'); });
  A.nest = paint(40, 84, g => { R(g, 17, 26, 6, 56, '#8a7560'); R(g, 21, 26, 2, 56, '#6b5846'); R(g, 6, 34, 12, 2, '#8a7560'); R(g, 23, 42, 12, 2, '#8a7560'); R(g, 28, 30, 2, 13, '#8a7560'); E(g, 20, 22, 13, 5, '#6b4a30'); for (let i = 0; i < 26; i++) R(g, 7 + rnd() * 24, 18 + rnd() * 9, 5, 1, rnd() < .5 ? '#8f6b45' : '#4f3522'); E(g, 17, 12, 4, 5, '#4a3527'); E(g, 16, 6, 3, 3, '#f5f1e8'); R(g, 12, 6, 2, 2, '#eeb52f'); });
  A.organ = paint(128, 88, g => { R(g, 0, 58, 128, 28, '#7a4a28'); R(g, 0, 56, 128, 4, '#a8733f'); for (let i = 0; i < 25; i++) { const h = 30 + Math.abs(Math.sin(i * .52)) * 24; R(g, 2 + i * 5, 57 - h, 4, h, '#d5d8df'); R(g, 2 + i * 5, 57 - h, 1, h, '#fff'); R(g, 5 + i * 5, 57 - h, 1, h, '#8f93a0'); R(g, 3 + i * 5, 50, 2, 3, '#3b3f4d'); } R(g, 44, 62, 40, 16, '#5b3218'); for (let k = 0; k < 3; k++) { R(g, 47, 64 + k * 4, 34, 3, '#f6f1e6'); for (let i = 0; i < 11; i++) R(g, 49 + i * 3, 64 + k * 4, 1, 2, '#222'); } });
  A.boat = paint(96, 92, g => { R(g, 47, 4, 3, 66, '#8a5f38'); for (let i = 0; i < 54; i++) R(g, 51, 8 + i, i * .62, 1, i % 9 ? '#f6efe0' : '#dccfb4'); for (let i = 0; i < 44; i++) R(g, 46 - i * .6, 16 + i, i * .6, 1, '#efe4cc'); for (let i = 0; i < 16; i++) R(g, 6 + i * 1.6, 70 + i, 86 - i * 3, 1, i < 3 ? '#c8434f' : i % 4 ? '#f3ecdc' : '#c9bfa8'); });
  A.loom = paint(34, 34, g => { R(g, 2, 2, 3, 30, '#8a5f38'); R(g, 29, 2, 3, 30, '#8a5f38'); R(g, 2, 4, 30, 3, '#a8733f'); R(g, 2, 24, 30, 3, '#a8733f'); for (let i = 0; i < 17; i++) R(g, 5, 7 + i, 24, 1, ['#c8434f', '#f6efe0', '#24407e', '#e8b84a'][(i / 2 | 0) % 4]); });
  A.case = paint(26, 26, g => { R(g, 1, 14, 24, 11, '#7a4a28'); R(g, 1, 2, 24, 13, '#b9d7e8'); R(g, 3, 3, 4, 9, '#e8f6fc'); E(g, 13, 9, 5, 3, '#c8434f'); E(g, 13, 9, 3, 2, '#e8b84a'); R(g, 8, 18, 10, 3, '#f3e6c4'); });
  A.pedestal = paint(24, 24, g => { R(g, 2, 2, 20, 8, '#efe8dc'); R(g, 4, 10, 16, 12, '#c9bfae'); R(g, 15, 10, 5, 12, '#a89c88'); });
  A.shelf = paint(16, 30, g => { R(g, 0, 0, 16, 30, '#6b4326'); for (let k = 0; k < 3; k++) { R(g, 1, 2 + k * 9, 14, 7, '#3a2417'); for (let i = 0; i < 6; i++) R(g, 2 + i * 2, 3 + k * 9 + (i * k) % 2, 2, 6, ['#c8434f', '#3a5fa5', '#d9a13b', '#4c8f45', '#8a5aa0', '#e6dcc4'][(i * 5 + k * 2 + (rnd() * 3 | 0)) % 6]); } }, 0);
  A.bell = paint(16, 24, g => { R(g, 6, 14, 4, 9, '#7a5234'); R(g, 3, 22, 10, 2, '#7a5234'); E(g, 8, 8, 5, 5, '#e2b84e'); R(g, 2, 11, 12, 2, '#c4932f'); R(g, 5, 4, 2, 5, '#fff0b8'); });
  A.chime = ['#d9503f', '#3a7ce0', '#e8b83a', '#46a85a'].map(col => paint(16, 34, g => { R(g, 5, 2, 6, 24, col); R(g, 6, 2, 1, 24, shade(col, 70)); R(g, 2, 26, 12, 6, '#7a5234'); }));
  A.lever = [0, 1].map(k => paint(16, 18, g => { R(g, 3, 12, 10, 5, '#5b5b66'); for (let i = 0; i < 9; i++) R(g, 7 + (k ? i : -i) * .5, 12 - i, 2, 1, '#c9c9d4'); E(g, k ? 12 : 4, 3, 2, 2, k ? '#46d06a' : '#d9503f'); }));
  A.chest = [0, 1].map(k => paint(20, 18, g => { R(g, 1, 7, 18, 10, '#3a5fa5'); R(g, 1, k ? 1 : 4, 18, 5, '#2c4a86'); E(g, 6, 12, 2, 2, '#c8434f'); E(g, 13, 12, 2, 2, '#e8b84a'); R(g, 9, 8, 2, 4, '#e2b84e'); if (k) R(g, 2, 6, 16, 2, '#1c1626'); }));
  A.page = paint(12, 14, g => { R(g, 1, 1, 10, 12, '#fffaf0'); for (let i = 0; i < 3; i++) R(g, 2, 3 + i * 3, 8, 1, '#8a8590'); R(g, 4, 4, 2, 2, '#222'); R(g, 7, 7, 2, 2, '#222'); });
  A.sofa = paint(34, 22, g => { R(g, 2, 3, 30, 10, '#4a7a6a'); R(g, 1, 9, 5, 10, '#3d6759'); R(g, 28, 9, 5, 10, '#3d6759'); R(g, 6, 12, 22, 6, '#5d9080'); });
  A.table = paint(34, 24, g => { R(g, 1, 3, 32, 10, '#b98652'); R(g, 1, 12, 32, 2, '#8a5f38'); R(g, 3, 14, 3, 8, '#7a5234'); R(g, 28, 14, 3, 8, '#7a5234'); E(g, 12, 7, 4, 2, '#f6efe0'); E(g, 12, 7, 2, 1, '#e0a86a'); R(g, 21, 4, 4, 5, '#c8434f'); });
  A.bed = paint(34, 36, g => { R(g, 1, 1, 32, 6, '#7a5234'); R(g, 2, 7, 30, 26, '#f3ecdc'); for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) R(g, 2 + x * 6, 16 + y * 6, 6, 6, (x + y) % 2 ? '#c8434f' : '#24407e'); R(g, 5, 8, 11, 6, '#fff'); R(g, 18, 8, 11, 6, '#fff'); });
  A.box = paint(18, 17, g => { R(g, 1, 4, 16, 12, '#c49a62'); R(g, 1, 1, 16, 4, '#dcb67c'); R(g, 7, 1, 4, 15, '#e8d2a4'); });
  A.counter = paint(64, 24, g => { R(g, 0, 2, 64, 8, '#d9b27a'); R(g, 0, 10, 64, 13, '#8a5f38'); for (let x = 4; x < 64; x += 12) R(g, x, 13, 8, 8, '#a8733f'); R(g, 48, 0, 10, 6, '#5b5b66'); E(g, 12, 3, 5, 2, '#f6efe0'); });
  A.rack = ['book', 'cloth', 'candy', 'food'].map((k, q) => paint(34, 28, g => { R(g, 0, 0, 34, 27, '#8a5f38'); for (let y = 0; y < 3; y++) { R(g, 2, 2 + y * 8, 30, 7, '#4a3020'); for (let i = 0; i < 7; i++) { const col = [['#c8434f', '#3a5fa5', '#d9a13b', '#4c8f45'], ['#e86a92', '#7fb8d8', '#f2cf4b', '#b28dff'], ['#ff7aa2', '#fff', '#8a4a28', '#ffd24a'], ['#d9503f', '#6fae44', '#e8b83a', '#e0844a']][q][(i * 3 + y) % 4]; if (q === 0) R(g, 3 + i * 4, 3 + y * 8, 3, 6, col); else if (q === 1) R(g, 3 + i * 4, 4 + y * 8, 4, 5, col); else E(g, 4.5 + i * 4, 6 + y * 8, 1, 2, col); } } }));
  A.canoe = paint(48, 16, g => { E(g, 23, 8, 21, 5, '#3f7a5a'); E(g, 23, 6, 17, 3, '#5b3a24'); R(g, 14, 4, 2, 6, '#c08a50'); R(g, 32, 4, 2, 6, '#c08a50'); });
  A.wagon = paint(44, 34, g => { R(g, 6, 16, 32, 10, '#c8343f'); R(g, 6, 16, 32, 3, '#e8606a'); E(g, 13, 28, 4, 4, '#2b2a35'); E(g, 31, 28, 4, 4, '#2b2a35'); E(g, 13, 28, 2, 2, '#ccc'); E(g, 31, 28, 2, 2, '#ccc'); for (let i = 0; i < 6; i++) { R(g, 18 + i % 3 * 7, 10 - (i / 3 | 0) * 6, 6, 6, '#f2cf4b'); R(g, 18 + i % 3 * 7, 10 - (i / 3 | 0) * 6, 6, 2, '#fbe689'); } });
  A.post = paint(12, 26, g => { R(g, 2, 2, 8, 22, '#8a6238'); R(g, 2, 2, 8, 3, '#c08a50'); R(g, 7, 5, 3, 19, '#6b4a30'); });
  A.float = paint(80, 56, g => { for (let i = 0; i < 14; i++) R(g, 6 + i, 28 + i, 68 - i * 2, 1, i % 4 ? '#8a5f38' : '#6b4326'); R(g, 38, 4, 3, 26, '#6b4326'); for (let i = 0; i < 6; i++) R(g, 24 + i * 5, 6, 5, 18, i % 2 ? '#fff' : '#c8343f'); for (let i = 0; i < 6; i++) { E(g, 16 + i * 9, 32, 4, 4, ['#24407e', '#e8b84a', '#c8343f'][i % 3]); E(g, 16 + i * 9, 32, 1, 1, '#eee'); } R(g, 2, 14, 4, 16, '#8a5f38'); E(g, 4, 12, 4, 3, '#8a5f38'); R(g, 74, 18, 4, 12, '#8a5f38'); E(g, 18, 47, 5, 5, '#2b2a35'); E(g, 60, 47, 5, 5, '#2b2a35'); });
}
