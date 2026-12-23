'use strict';
// art-festival.js: art for the festival days, painted in code like everything in art.js.

function goat(p, k) { // faces left. p: 0,1 walk 2 wind-up 3 charge 4 dizzy. k: 0 little, 1 middle, 2 big
  const s = [.62, .8, 1][k], c = mk(Math.round(60 * s), Math.round(52 * s)), g = c.g, q = v => Math.round(v * s);
  const [a, b] = [['#f6eedd', '#dccfb4'], ['#bd8850', '#98693a'], ['#75727e', '#54515d']][k];
  const e = (x, y, rx, ry, col) => E(g, q(x), q(y), q(rx), q(ry), col), r = (x, y, w, h, col) => R(g, q(x), q(y), Math.max(1, q(w)), Math.max(1, q(h)), col);
  const low = p === 2 || p === 3, st = p === 1 || p === 3 ? 3 : 0;
  [[25 + st, b], [31 - st, a], [43 + st, b], [48 - st, a]].forEach(l => { r(l[0], 34, 4, 12, l[1]); r(l[0], 45, 4, 3, '#2d2a30'); });
  e(37, 28, 14, 9, a); e(39, 33, 11, 4, b); r(51, 18, 4, 7, a); r(26, 21, 20, 2, shade(a, 22));
  const hx = low ? 14 : 17, hy = low ? 28 : 16;
  e(25, low ? 27 : 23, 6, 7, a); e(hx, hy, 8, 6, a); e(hx - 6, hy + 2, 4, 3, b);
  r(hx + 4, hy - 1, 8, 3, b); r(hx - 4, hy - 2, 2, 3, '#1d1a22'); r(hx - 10, hy + 2, 2, 1, '#1d1a22');
  if (k) r(hx - 6, hy + 5, 4, 3 + k * 3, '#efe6d2');
  const n = 4 + k * 4; for (let i = 0; i < n; i++) { const u = i / (n - 1), x = low ? hx - 3 - i * .9 : hx + 1 + i * 1.5, y = low ? hy - 7 - Math.sin(u * 2.2) * 5 : hy - 6 - Math.sin(u * 2.4) * (3 + k * 2); r(x, y, 3.4 - u * 1.4, 3.4 - u * 1.2, i % 2 ? '#e6dab8' : '#c2b38a'); }
  if (p === 4) { r(hx - 9, 3, 2, 2, '#ffe27a'); r(hx + 1, 0, 2, 2, '#ffe27a'); r(hx + 10, 4, 2, 2, '#ffe27a'); }
  return outline(c);
}

function hull(col) { // canoe seen from the side, facing right
  return paint(68, 18, g => { for (let i = 0; i < 9; i++) { const u = i / 8, w = Math.round(31 - u * u * 9); R(g, 34 - w, 5 + i, w * 2, 1, i < 2 ? shade(col, 46) : i > 6 ? shade(col, -34) : col); } R(g, 1, 2, 5, 5, col); R(g, 62, 2, 5, 5, col); R(g, 1, 2, 5, 1, shade(col, 46)); R(g, 62, 2, 5, 1, shade(col, 46)); R(g, 8, 5, 52, 1, '#5b3a24'); });
}

function mouse(f) { return paint(16, 11, g => { E(g, 8, 6, 4, 2, '#a99a8c'); E(g, 4, 6, 2, 2, '#bbaea0'); R(g, 4, 2, 2, 2, '#d9a8a0'); R(g, 1, 6, 1, 1, '#d9707a'); R(g, 3, 5, 1, 1, '#1d1a22'); R(g, 11, 7, 3, 1, '#d9a8a0'); R(g, 13, 6 - f, 2, 1, '#d9a8a0'); R(g, 6 + f, 8, 1, 1, '#7a6a5e'); R(g, 10 - f, 8, 1, 1, '#7a6a5e'); }); }
function hen(f) { return paint(18, 17, g => { E(g, 9, 9, 5, 4, '#c8743a'); R(g, 13, 4, 3, 5, '#a85a28'); E(g, 5, 5, 2, 3, '#d88a4a'); R(g, 4, 1, 3, 2, '#d43d3d'); R(g, 1, 5, 2, 1, '#e8b23a'); R(g, 4, 4, 1, 1, '#1d1a22'); R(g, 2, 7, 1, 2, '#d43d3d'); R(g, 8 - f, 13, 1, 3, '#e08a2c'); R(g, 11 + f, 13, 1, 3, '#e08a2c'); E(g, 9, 9, 3, 2, '#b5652e'); }); }
function horse(f) { return paint(48, 42, g => { const s = f ? 3 : 0, a = '#8a5a34', d = '#5f3b20'; [[13 + s, d], [18 - s, a], [33 + s, d], [38 - s, a]].forEach(l => { R(g, l[0], 25, 4, 11, l[1]); R(g, l[0] - 1, 35, 6, 4, '#f3ead8'); }); E(g, 24, 20, 14, 7, a); E(g, 25, 24, 11, 3, d); E(g, 38, 13, 5, 7, a); E(g, 42, 8, 5, 4, a); R(g, 44, 8, 4, 4, '#c79a6a'); R(g, 38, 3, 2, 3, d); R(g, 34, 5, 4, 11, '#2e2018'); R(g, 42, 6, 1, 2, '#1d1a22'); R(g, 7, 15, 4, 14, '#2e2018'); R(g, 16, 13, 14, 3, '#c8343f'); R(g, 31, 14, 3, 12, '#3a2417'); }); }
function trout(col, spot, belly) { return paint(40, 18, g => { E(g, 18, 8, 14, 5, col); E(g, 18, 10, 12, 3, belly); for (let i = 0; i < 6; i++) R(g, 32 + i * .8, 8 - i, 2, i * 2 + 1, shade(col, -26)); R(g, 14, 2, 8, 2, shade(col, -26)); R(g, 15, 13, 5, 2, '#d8894a'); for (let i = 0; i < 14; i++) R(g, 9 + (i * 7) % 20, 5 + (i * 5) % 5, 1, 1, spot); R(g, 7, 7, 2, 2, '#fff'); R(g, 7, 7, 1, 1, '#1d1a22'); R(g, 11, 6, 1, 5, shade(col, -30)); }); }

function buildFestivalArt() {
  const keep = seed; // the woods depend on the random sequence, so put it back when done
  // people
  A.smith = person({ shirt: '#5b3f34', hair: '#2a1f1c', beard: 1, skin: '#d9a27c', pants: '#3a3642' });
  A.teacher = person({ shirt: '#2f5f4a', hair: '#a8552a', long: 1, glasses: 1, skirt: '#3b2f45', apron: '#e6dcc4' });
  A.fiddler = person({ shirt: '#b03a4a', knit: '#f4efe4', hair: '#1f1a1c', long: 1, skin: '#c98f68', pants: '#2b3350' });
  A.editor = person({ shirt: '#e6dcc4', hair: '#6d6c7a', glasses: 1, pants: '#3a4a5a' });
  A.angler = person({ shirt: '#7a8a5a', hat: '#c9b48a', hair: '#8a8078', beard: 1, pants: '#5a5a42' });
  A.mom = person({ shirt: '#3f6f9f', knit: '#fff', hair: '#d8d2c4', skirt: '#24407e', apron: '#fff' });
  A.cook = person({ shirt: '#f6f1e6', hat: '#c8343f', hair: '#4a2f20', pants: '#3a3642' });
  A.builder = person({ shirt: '#e0843a', hat: '#3a3a46', hair: '#3a2418', skin: '#a8714c', pants: '#4a5a4a' });
  A.kid = person({ shirt: '#ffd24a', hair: '#7a4a28', pants: '#3a62a0' });
  A.band = person({ shirt: '#a8232f', knit: '#ffd84a', hat: '#ffffff', tall: 1, hair: '#4a2f20', pants: '#1f2a44' });
  A.driver = person({ shirt: '#2f3f5f', hat: '#c8343f', tall: 1, hair: '#5a3a24', pants: '#2f3f5f' });
  A.captain = person({ shirt: '#7a5a3a', hat: '#9aa0ab', hair: '#c98a3a', beard: 1, pants: '#4a3a2a' });
  A.teamster = person({ shirt: '#4a6a3a', plaid: '#2a3f22', hat: '#5a4630', hair: '#8d8d95', beard: 1, pants: '#5a4636' });
  // animals
  A.goats = [0, 1, 2].map(k => [0, 1, 2, 3, 4].map(p => goat(p, k))); A.goatsR = A.goats.map(s => s.map(flip));
  A.mouse = [mouse(0), mouse(1)]; A.mouseR = A.mouse.map(flip); A.hen = [hen(0), hen(1)]; A.henR = A.hen.map(flip); A.horse = [horse(0), horse(1)];
  A.cat = paint(22, 12, g => { E(g, 11, 7, 7, 3, '#d8894a'); E(g, 5, 6, 3, 3, '#e09a5c'); R(g, 3, 2, 2, 2, '#c8743a'); R(g, 6, 2, 2, 2, '#c8743a'); R(g, 3, 6, 2, 1, '#5b3218'); R(g, 6, 6, 2, 1, '#5b3218'); R(g, 14, 9, 6, 2, '#c8743a'); R(g, 10, 4, 1, 4, '#b5652e'); R(g, 13, 4, 1, 4, '#b5652e'); });
  A.fishes = [trout('#8aa0a8', '#3a4a52', '#e8a0a0'), trout('#a8843a', '#7a2a1c', '#e8c860'), trout('#4f7a6a', '#e8d88a', '#e0703a'), trout('#7f8a4a', '#4a5228', '#d8dcb0')];
  // Heritage Park
  A.gate = paint(56, 46, g => { R(g, 4, 10, 6, 35, '#7a5234'); R(g, 46, 10, 6, 35, '#7a5234'); R(g, 8, 10, 2, 35, '#5b3a24'); R(g, 50, 10, 2, 35, '#5b3a24'); for (let i = 0; i < 8; i++) R(g, 28 - 27 + i, 9 - i, 54 - i * 2, 1, i % 3 ? '#5d8f4a' : '#4c7a3c'); R(g, 2, 10, 52, 4, '#8a6238'); R(g, 12, 15, 32, 11, '#3a5fa5'); R(g, 13, 16, 30, 9, '#efe6d2'); E(g, 19, 20, 3, 3, '#c8434f'); E(g, 36, 20, 3, 3, '#c8434f'); R(g, 24, 18, 8, 1, '#3b2a20'); R(g, 23, 21, 10, 1, '#3b2a20'); });
  A.fenceH = paint(18, 16, g => { R(g, 2, 2, 3, 13, '#8a6238'); R(g, 2, 2, 3, 2, '#b98652'); R(g, 0, 5, 18, 2, '#a8794a'); R(g, 0, 10, 18, 2, '#a8794a'); }, 0);
  A.fenceV = paint(8, 20, g => { R(g, 2, 2, 4, 17, '#8a6238'); R(g, 2, 2, 4, 2, '#b98652'); R(g, 5, 4, 1, 15, '#6b4a30'); });
  A.well = paint(36, 46, g => { for (let i = 0; i < 10; i++) R(g, 18 - 16 + (10 - i), 2 + i, 12 + i * 2, 1, i % 3 ? '#7a5234' : '#5b3a24'); R(g, 6, 12, 3, 20, '#6b4a30'); R(g, 27, 12, 3, 20, '#6b4a30'); R(g, 6, 15, 24, 2, '#8a6238'); R(g, 17, 17, 1, 8, '#d8cba8'); R(g, 15, 24, 5, 5, '#8a8f9b'); E(g, 18, 33, 14, 5, '#8d8a94'); E(g, 18, 32, 11, 3, '#1a2433'); R(g, 4, 34, 28, 9, '#8d8a94'); for (let i = 0; i < 4; i++) R(g, 5 + i * 7, 36 + i % 2 * 3, 6, 1, '#6f6c78'); R(g, 4, 42, 28, 1, '#5f5c68'); });
  A.coop = paint(36, 34, g => { for (let i = 0; i < 9; i++) R(g, 9 - i, 2 + i, 18 + i * 2, 1, i % 3 ? '#a84f3a' : '#8a3d2c'); R(g, 3, 11, 30, 16, '#d8b27a'); for (let x = 3; x < 33; x += 5) R(g, x, 11, 1, 16, '#b08a54'); R(g, 13, 16, 9, 11, '#2b1c14'); R(g, 5, 27, 3, 6, '#7a5234'); R(g, 28, 27, 3, 6, '#7a5234'); for (let i = 0; i < 6; i++) R(g, 14 - i * .5, 27 + i, 8, 1, i % 2 ? '#7a5234' : '#b98652'); });
  A.apples = paint(44, 50, g => { R(g, 19, 32, 6, 16, '#6b4a30'); R(g, 23, 32, 2, 16, '#4f3522'); R(g, 16, 46, 12, 2, '#5b3e28'); [[22, 18, 19, 14, '#3a7a3a'], [12, 22, 9, 8, '#3a7a3a'], [32, 22, 9, 8, '#3a7a3a'], [20, 15, 15, 11, '#4f9447'], [18, 10, 10, 7, '#6db55a']].forEach(a => E(g, ...a)); [[10, 20], [18, 25], [27, 13], [34, 21], [22, 18], [14, 12], [29, 27], [36, 26]].forEach(a => { E(g, a[0], a[1], 2, 2, '#d43d3d'); R(g, a[0] - 1, a[1] - 1, 1, 1, '#ff9d8a'); }); });
  A.stabbur = paint(76, 76, g => { for (let i = 0; i < 20; i++) R(g, 21 - i, 2 + i, 34 + i * 2, 1, i % 4 ? '#5d8f4a' : '#4c7a3c'); R(g, 1, 22, 74, 3, '#4a3020'); R(g, 5, 25, 66, 20, '#7d5a3c'); for (let y = 25; y < 45; y += 5) { R(g, 5, y, 66, 1, '#9a7450'); R(g, 5, y + 4, 66, 1, '#4a3020'); } R(g, 3, 45, 70, 3, '#5b3a24'); R(g, 10, 48, 56, 15, '#8a6544'); for (let y = 48; y < 63; y += 5) { R(g, 10, y, 56, 1, '#a8815a'); R(g, 10, y + 4, 56, 1, '#4a3020'); } R(g, 30, 30, 16, 15, '#3b2618'); R(g, 31, 31, 14, 14, '#5b3a24'); R(g, 32, 50, 12, 13, '#2f5f9f'); R(g, 33, 51, 10, 12, '#3a72b8'); E(g, 38, 56, 2, 2, '#e8b84a'); [12, 26, 46, 60].forEach(x => { R(g, x, 63, 6, 11, '#a19eaa'); R(g, x + 4, 63, 2, 11, '#7f7c88'); R(g, x - 2, 63, 10, 2, '#c4c1cc'); }); });
  A.anvil = paint(24, 20, g => { R(g, 5, 11, 12, 8, '#7a5234'); R(g, 5, 11, 12, 1, '#a8733f'); R(g, 3, 4, 18, 5, '#5b5b66'); R(g, 3, 4, 18, 1, '#a0a0ac'); R(g, 0, 5, 4, 2, '#5b5b66'); R(g, 8, 9, 7, 2, '#3f3f4a'); });
  A.hay = paint(28, 20, g => { R(g, 1, 4, 26, 15, '#d9b04a'); R(g, 1, 4, 26, 4, '#f0d078'); for (let i = 0; i < 22; i++) R(g, 2 + (i * 11) % 23, 6 + (i * 7) % 12, 3, 1, i % 2 ? '#b98a2c' : '#f0d078'); R(g, 8, 4, 2, 15, '#8a5f38'); R(g, 18, 4, 2, 15, '#8a5f38'); });
  A.wheel = [0, 1, 2, 3].map(f => paint(44, 44, g => { E(g, 22, 22, 20, 20, '#5b3a24'); E(g, 22, 22, 17, 17, '#3a2a20'); for (let i = 0; i < 8; i++) { const a = (i + f / 4) * Math.PI / 4; for (let r = 3; r < 20; r++) R(g, 22 + Math.cos(a) * r - 1, 22 + Math.sin(a) * r - 1, 2, 2, '#a8733f'); R(g, 22 + Math.cos(a) * 18 - 2, 22 + Math.sin(a) * 18 - 2, 5, 5, '#c08a50'); } E(g, 22, 22, 3, 3, '#8a8f9b'); }));
  A.slate = paint(20, 16, g => { R(g, 1, 1, 18, 14, '#8a6238'); R(g, 3, 3, 14, 10, '#2f3a3a'); R(g, 5, 6, 10, 1, '#e8efe8'); R(g, 5, 9, 7, 1, '#b8c4bc'); });
  A.nail = paint(20, 16, g => { R(g, 1, 1, 18, 14, 'rgba(255,216,74,.35)'); R(g, 9, 3, 2, 4, '#5b5b66'); }, 0);
  // trough pieces for the mill: [wood or stone][dry, wet, wet]. Each is drawn pointing up, the game turns it.
  A.pipe = {}; for (const [k, ends] of [['L', [0, 1]], ['I', [0, 2]]]) A.pipe[k] = [['#8a6238', '#c08a50', '#5b3a24'], ['#7f7c88', '#a9a6b2', '#55525e']].map((c, stone) => [0, 1, 2].map(w => { const m = mk(32, 32), g = m.g, arm = (half, col) => ends.forEach(d => { const L = 16 + half; if (d === 0) R(g, 16 - half, 0, half * 2, L, col); if (d === 1) R(g, 16 - half, 16 - half, L, half * 2, col); if (d === 2) R(g, 16 - half, 16 - half, half * 2, L, col); }); if (stone) { R(g, 1, 1, 30, 30, '#6d6a76'); R(g, 2, 2, 28, 28, '#9a97a3'); [[4, 4], [26, 4], [4, 26], [26, 26]].forEach(p => R(g, p[0], p[1], 2, 2, '#3f3d48')); } else { E(g, 15.5, 15.5, 13, 13, '#7a7782'); E(g, 15.5, 15.5, 12, 12, '#97949f'); } arm(8, '#2a1c2a'); arm(7, c[0]); arm(6, c[1]); arm(5, c[2]); arm(4, w ? '#3b8fd0' : shade(c[2], -22)); if (w) for (const d of ends) for (let i = 0; i < 3; i++) { const q = (i * 5 + w * 2) % 15; if (d === 1) R(g, 17 + q, 13 + i * 2, 3, 1, '#bfe6fa'); else R(g, 13 + i * 2, d ? 17 + q : q, 1, 3, '#bfe6fa'); } return m; }));
  A.altonDay = A.alton; A.altonFest = person({ shirt: '#24407e', knit: '#ffffff', hair: '#5b3a24', hat: '#2f6f5e', pants: '#41557a' });
  A.cowButterOnly = paint(32, 24, g => { g.drawImage(A.cow, 0, 0); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = .72; R(g, 0, 0, 32, 24, '#f5d04e'); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; });
  // town
  A.tent = ['#d9843a', '#3f7f8f'].map(col => paint(44, 32, g => { for (let i = 0; i < 26; i++) { R(g, 22 - i * .78, 3 + i, i * 1.56 + 1, 1, i % 6 === 5 ? shade(col, -30) : col); R(g, 22, 3 + i, i * .78 + 1, 1, shade(col, -24)); } for (let i = 0; i < 18; i++) R(g, 20 - i * .3, 11 + i, i * .5 + 1, 1, '#3a2430'); R(g, 1, 29, 42, 1, '#4a3a30'); }));
  A.fishSign = paint(18, 24, g => { R(g, 8, 11, 2, 12, '#6b4a30'); R(g, 1, 1, 16, 11, '#8a6238'); R(g, 2, 2, 14, 9, '#cfe6f0'); E(g, 8, 6, 4, 2, '#7f9fb0'); R(g, 12, 4, 2, 5, '#7f9fb0'); R(g, 5, 5, 1, 1, '#000'); });
  A.paper = paint(12, 8, g => { R(g, 1, 2, 10, 5, '#f6f1e6'); R(g, 1, 2, 10, 1, '#fff'); R(g, 5, 2, 2, 5, '#c8434f'); R(g, 1, 6, 10, 1, '#c4baa6'); });
  A.gateFlag = [0, 1].map(k => paint(12, 26, g => { R(g, 2, 1, 2, 24, '#efe6d2'); for (let i = 0; i < 7; i++) R(g, 4, 2 + i, 7 - Math.abs(3 - i) * 1.6, 1, k ? '#46d06a' : '#ff8a3a'); }));
  A.banner = paint(88, 40, g => { R(g, 2, 4, 4, 35, '#7a5234'); R(g, 82, 4, 4, 35, '#7a5234'); R(g, 4, 5, 80, 13, '#24407e'); R(g, 4, 5, 80, 2, '#fff'); R(g, 4, 16, 80, 2, '#ba2b3a'); for (let i = 0; i < 9; i++) R(g, 12 + i * 7, 9 + i % 2, 4, 5, '#fff'); });
  A.hulls = { red: hull('#c8343f'), blue: hull('#3a62a0'), gold: hull('#d9a13b'), green: hull('#3f8f5a') };
  A.log = paint(46, 14, g => { R(g, 3, 3, 40, 8, '#7a5234'); R(g, 3, 3, 40, 2, '#a8794a'); E(g, 41, 6, 2, 3, '#d8b27a'); R(g, 14, 0, 3, 4, '#6b4a30'); R(g, 10, 7, 12, 1, '#5b3a24'); });
  A.heron = paint(26, 40, g => { R(g, 12, 26, 1, 13, '#6b6a58'); R(g, 16, 26, 1, 13, '#6b6a58'); E(g, 15, 21, 7, 5, '#7f93a8'); R(g, 19, 22, 6, 3, '#4a5a72'); R(g, 8, 8, 3, 13, '#a8b8c8'); E(g, 8, 6, 3, 2, '#dfe6ee'); R(g, 0, 6, 6, 1, '#e0a030'); R(g, 9, 4, 5, 1, '#2a2a3a'); });
  A.banjo = paint(28, 12, g => { E(g, 6, 6, 5, 5, '#efe6d2'); E(g, 6, 6, 3, 3, '#fbf6e8'); R(g, 10, 5, 16, 2, '#7a4a28'); R(g, 24, 3, 3, 6, '#5b3218'); R(g, 5, 4, 20, 1, '#c9c9d4'); });
  // the parade, facing right
  A.engine = paint(86, 48, g => { R(g, 4, 14, 76, 22, '#c8343f'); R(g, 4, 14, 76, 3, '#e8606a'); R(g, 58, 6, 22, 14, '#c8343f'); R(g, 62, 8, 15, 9, '#b9d7e8'); R(g, 69, 8, 1, 9, '#c8343f'); R(g, 6, 24, 50, 2, '#f2cf4b'); R(g, 8, 8, 48, 2, '#d8cba8'); R(g, 8, 11, 48, 2, '#d8cba8'); for (let i = 0; i < 9; i++) R(g, 10 + i * 5, 8, 1, 5, '#a89c78'); R(g, 66, 2, 7, 4, '#5aa8ff'); R(g, 78, 26, 4, 4, '#fff2a8'); R(g, 2, 34, 80, 3, '#6d6c7a'); [18, 66].forEach(x => { E(g, x, 38, 7, 7, '#2b2a35'); E(g, x, 38, 3, 3, '#cfd3da'); }); R(g, 34, 17, 14, 6, '#8d2230'); });
  A.ship = flip(A.float);
  A.cart = paint(56, 24, g => { R(g, 2, 4, 52, 10, '#3f8f5a'); R(g, 2, 4, 52, 2, '#7cc465'); for (let i = 0; i < 8; i++) E(g, 6 + i * 6.4, 10, 2, 2, i % 2 ? '#fff' : '#f2cf4b'); E(g, 13, 17, 5, 5, '#2b2a35'); E(g, 43, 17, 5, 5, '#2b2a35'); E(g, 13, 17, 2, 2, '#ccc'); E(g, 43, 17, 2, 2, '#ccc'); });
  A.tuba = paint(18, 20, g => { E(g, 11, 5, 6, 4, '#e2b84e'); E(g, 11, 5, 3, 2, '#8a5f1f'); R(g, 9, 8, 4, 8, '#e2b84e'); E(g, 9, 14, 5, 4, '#c4932f'); E(g, 9, 14, 2, 1, '#8a5f1f'); });
  A.drum = paint(16, 14, g => { E(g, 7.5, 7, 6, 5, '#c8343f'); E(g, 7.5, 7, 4, 3, '#fbf6e8'); });
  seed = keep;
}
