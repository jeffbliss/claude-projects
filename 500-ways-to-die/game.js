'use strict';
const DEATHS = Object.entries(FATES).flatMap(([fate, s]) => s.split('\n').map(l => {
  const i = l.indexOf(' ');
  return { fate, how: l[0], emo: l.slice(1, i), text: l.slice(i + 1) };
}));
const $ = id => document.getElementById(id), cv = $('c'), g = cv.getContext('2d');
const INK = '#16130f', PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs, min = Math.min, max = Math.max;
const cl = (v, a = 0, b = 1) => max(a, min(b, v)), mix = (a, b, k) => a + (b - a) * k;
const io = k => (k = cl(k), k * k * (3 - 2 * k)), hash = n => { n = sin(n * 127.1 + 11.7) * 43758.5453; return n - Math.floor(n); };
const BG = ['#ffd23f', '#7ad7f0', '#ff9f80', '#a8e06c', '#d3b5ff', '#ffb3d1', '#6fe0c0', '#ffbe5c'];
const HIT = 1.05, END = 3.1;
let W, H, S, seen = [], cur = null, t0 = 0, hitDone = true, sound = true, ac;
try { seen = JSON.parse(localStorage.getItem('500ways') || '[]').filter(i => Number.isInteger(i) && DEATHS[i]); } catch {}
const save = () => { try { localStorage.setItem('500ways', JSON.stringify(seen)); } catch {} };

function size() {
  const r = cv.getBoundingClientRect(), d = min(devicePixelRatio || 1, 2.5);
  W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0);
  S = min(W / 360, H / 600);
}
const at = (x, y, r, sx, sy, f) => { g.save(); g.translate(x, y); g.rotate(r || 0); g.scale(sx, sy); f(); g.restore(); };
const line = (...p) => { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
const disc = (x, y, r, c, ry) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, max(0, r), max(0, ry ?? r), 0, 0, 7); g.fill(); };
function emo(e, x, y, s, r = 0, sx = 1) {
  if (s < 1) return;
  at(x, y, r, s / 60 * sx, s / 60, () => { g.font = '60px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK; g.fillText(e, 0, 3); });
}
function head(face, c = INK, fill = '#fff') {
  g.strokeStyle = c; g.lineWidth = 6; g.fillStyle = fill; g.beginPath(); g.arc(0, 0, 20, 0, 7); g.fill(); g.stroke();
  g.lineWidth = 3;
  if (face === 'x') { for (const x of [-8, 8]) { line(x - 4, -7, x + 4, 1); line(x + 4, -7, x - 4, 1); } line(-6, 9, 6, 9); }
  else if (face === '!') { disc(-7, -4, 4.5, c); disc(7, -4, 4.5, c); disc(0, 9, 5, c); }
  else { disc(-7, -4, 2.6, c); disc(7, -4, 2.6, c); g.beginPath(); g.arc(0, 2, 8, .3, PI - .3); g.stroke(); }
}
// Feet at (0,0). Arm and leg angles are measured from straight down.
function fig(o = {}) {
  const c = o.c || INK, w = o.w || 6;
  g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round';
  const L = o.legs || [-.35, .35], A = o.arms || [-.6, .6];
  for (const a of L) line(0, -52, sin(a) * 28, -52 + cos(a) * 28, sin(a) * 34, -52 + cos(a) * 52);
  line(0, -52, 0, -106);
  for (const a of A) line(0, -96, sin(a) * 24, -96 + cos(a) * 24, sin(a * 1.15) * 46, -96 + cos(a * 1.15) * 46);
  if (o.bones) { g.lineWidth = 3; for (let i = 0; i < 4; i++) line(-12 + i, -92 + i * 9, 12 - i, -92 + i * 9); }
  if (!o.noHead) at(0, -126, o.tilt || 0, 1, 1, () => head(o.face, c, o.fill));
}
const flail = k => ({ face: '!', arms: [-2.4 + sin(k * 31) * .5, 2.4 + cos(k * 29) * .5], legs: [-.4 + sin(k * 25) * .4, .4 + cos(k * 27) * .4] });
const dead = { face: 'x', arms: [-1.3, 1.3] };
function bits(k, s, n, col, up = 260, y0 = -70, sz = 5) {
  for (let i = 0; i < n; i++) {
    const a = hash(s + i) * PI * 2, v = 60 + hash(s + i * 3) * 170;
    const x = cos(a) * v * min(k, 1.5), y = y0 + sin(a) * v * k * .5 - up * k * .6 + 420 * k * k;
    disc(x, min(y, -2), sz * (.4 + hash(i + s * 2)) * cl(2.6 - k), Array.isArray(col) ? col[i % col.length] : col);
  }
}
const PARTS = [[0, -126, 0], [0, -80, 54], [-14, -80, 46], [14, -80, 46], [-12, -26, 52], [12, -26, 52]];
function part(i, x, y, r, face, c) {
  at(x, y, r, 1, 1, () => { if (!i) return head(face, c); g.strokeStyle = c || INK; g.lineWidth = 6; g.lineCap = 'round'; line(0, -PARTS[i][2] / 2, 0, PARTS[i][2] / 2); });
}
const clip = (y1, y2, dx, f) => { g.save(); g.translate(dx, 0); g.beginPath(); g.rect(-200, y1, 400, y2 - y1); g.clip(); f(); g.restore(); };

// Each fate draws the figure k seconds after impact and may return where the cause goes: [x, y, size, rotation], or null to hide it.
const DIE = {
  S(k, s, D) { const q = k < .12 ? 1 - k / .12 * .93 : .07 + abs(sin(k * 18)) * .05 * cl(1 - k); at(0, 0, 0, 1.7 - q * .7, q, () => fig(dead)); if (k < 1) bits(k, s, 9, '#fff', 60, -8); const o = io((k - 1.1) * 2); return [D * o * 105, -48 - sin(o * PI) * 50 - 4, 100, o * D * .4]; },
  X(k, s) { if (k < .2) { disc(0, -70, k * 700, '#fff'); disc(0, -70, k * 480, '#ff7b1c'); } PARTS.forEach((p, i) => { const a = hash(s + i) * 6, v = 60 + hash(s * 2 + i) * 90; let y = p[1] - (300 + hash(s + i * 5) * 260) * k + 560 * k * k; if (y > -5) y = -5 - (i ? 0 : 16); part(i, p[0] + cos(a) * v * min(k, 1.2), y, a + (y < -30 ? k * 9 : 1.57), 'x'); }); bits(k, s, 16, ['#ff7b1c', '#e5262b', '#fff']); return null; },
  L(k, s, D) { const q = k * k * 620 + k * 220; if (q < 640) { at(D * q * .12, -q, k * 9 * D, 1 / (1 + k * .8), 1 / (1 + k * .8), () => fig(flail(k))); for (let i = 0; i < 6; i++) disc(D * q * .1 + (hash(i) - .5) * 24, -q + 10 + i * 18, 11 - i, '#fff'); } else { const z = k - .85, r = 34 * sin(cl(z * 1.4) * PI); at(D * 70, -330, k * 2, 1, 1, () => { g.strokeStyle = '#fff'; g.lineWidth = 7; line(-r, 0, r, 0); line(0, -r, 0, r); }); const y = min(-6, -420 + z * z * 700); if (z > .5) at(0, y, y < -9 ? k * 6 : 1.5, 1, 1, () => { g.strokeStyle = INK; g.lineWidth = 7; line(-8, 0, 8, 0, 8, -14); }); } },
  A(k, s) { if (k < .7) { fig({ ...flail(k), c: k < .3 ? '#d43b12' : INK, fill: k < .3 ? '#ff9b4a' : '#4a4440' }); for (let i = 0; i < 9; i++) disc((hash(i) - .5) * 60, -hash(i + 4) * 130 - (k * 200 + i * 12) % 40, 14 * hash(i + s) + 5, i % 2 ? '#ff7b1c' : '#ffe04a'); } else { const q = cl((k - .7) * 3); if (q < 1) clip(-160 * (1 - q), 0, 0, () => fig({ c: '#4a4440', fill: '#4a4440' })); disc(0, 0, 46 * q, '#4a4440', 24 * q); if (q === 1) { disc(-7, -13, 4, '#fff'); disc(7, -13, 4, '#fff'); if (sin(k * 7) > -.6) { disc(-7, -13, 2, INK); disc(7, -13, 2, INK); } } for (let i = 0; i < 4; i++) disc(sin(k * 3 + i) * 9, -30 - (k * 60 + i * 25) % 100, 6, '#8d8680'); } },
  D(k, s, D) { const q = max(0, k - .25), x = D * q * q * 190, y = s % 2 ? -q * q * 90 : 0; at(x, y - 8 - abs(sin(k * 16)) * 10, -D * min(1.35, k * 3), 1, 1, () => fig(flail(k))); for (let i = 0; i < 4; i++) disc(x - D * (40 + i * 22), -5, 9 - i, '#fff'); return [x + D * 75, y - 45 - abs(sin(k * 12)) * 9, 84, sin(k * 12) * .12]; },
  E(k, s, D) { const q = cl(k * 4), gulp = k > .28; if (!gulp) at(0, -60 * q, q * 3, 1 - q, 1 - q, () => at(0, 60, 0, 1, 1, () => fig(flail(k)))); const ch = gulp && k < 1.5 ? abs(sin(k * 14)) : 0; if (k > 1.6) { const z = k - 1.6; part(4, D * z * 90, min(-6, -70 - z * 200 + z * z * 420), z * 9); g.fillStyle = INK; g.font = '900 26px sans-serif'; g.textAlign = 'center'; g.fillText('BURP', -D * 72, -120 - z * 20); } return [0, -78 + ch * 8, mix(80, 150, q) * (1 - ch * .1), sin(k * 9) * .08]; },
  F(k, s, D) { const q = cl(k - .45, 0, 1) * 2.4, a = min(PI / 2, q * q * 1.6), b = a >= PI / 2 ? abs(sin((k - 1) * 14)) * 9 * cl(1.7 - k) : 0; at(0, -b - 4 * (a > 1), a * -D, 1, 1, () => fig({ face: k < .45 ? '!' : 'x', arms: [-.1, .1], legs: [-.1, .1] })); if (a > 1.5 && k < 1.7) for (let i = 0; i < 5; i++) disc(-D * (20 + i * 28), -4 - (k - 1) * 20, 9 * cl(1.7 - k), '#fff'); },
  Z(k, s) { if (k < 1) { const f = Math.floor(k * 16) % 2; if (f) { disc(0, -75, 105, INK); fig({ ...flail(k), c: '#fff', fill: INK, bones: 1 }); } else fig(flail(k)); g.strokeStyle = '#fff36b'; g.lineWidth = 5; for (let j = 0; j < 4; j++) { let x = (j - 1.5) * 44, p = [x, -160]; for (let i = 1; i < 6; i++) p.push(x + (hash(i + j * 9 + Math.floor(k * 20)) - .5) * 44, -160 + i * 30); line(...p); } } else { const a = io((k - 1.4) * 2) * 1.57; at(0, 0, a, 1, 1, () => { fig({ face: 'x', arms: [-1.6, 1.6], c: '#2c2622', fill: '#6c625c' }); g.lineWidth = 4; for (let i = -4; i < 5; i++) line(i * 5, -143, i * 11, -166); }); } },
  B(k, s, D) { if (k < 1.15) { const q = io(k / 1.1); at(sin(k * 50) * 3 * q, -q * 60, sin(k * 6) * .15, 1, 1, () => { fig({ face: '!', arms: [mix(-.6, -1.8, q), mix(.6, 1.8, q)] }); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(0, -72, q * 62, q * 56, 0, 0, 7); g.fill(); g.stroke(); at(0, -126, 0, 1 + q * .5, 1 + q * .3, () => head('!')); }); } else { const z = k - 1.15, x = sin(z * 9) * 110 * cl(1.4 - z), y = min(-4, -150 - sin(z * 13) * 60 + z * z * 160); if (z < .15) disc(0, -120, z * 800, '#fff'); at(x, y, z * 13, .6, .25, () => fig(dead)); } },
  M(k, s) { const q = io(k / 1.5); disc(0, 0, 85 * q, INK, 11 * q); at(0, 0, sin(k * 5) * .1 * (1 - q), 1 + q * .7, 1 - q * .96, () => fig({ face: '!', arms: [-.3, .3] })); if (q > .8) at(20, -10 + sin(k * 3) * 2, .3, .75, .55, () => head('x')); },
  I(k, s) { if (k < 1.1) { fig({ face: '!', c: '#1d5e8c', fill: '#d9f4ff' }); g.fillStyle = 'rgba(190,235,255,.75)'; g.strokeStyle = '#fff'; g.lineWidth = 5; const h = 165 * cl(k * 5); g.fillRect(-55, -h, 110, h); g.strokeRect(-55, -h, 110, h); if (k > .7) { g.strokeStyle = '#1d5e8c'; g.lineWidth = 3; line(-55, -100, -10, -80, 5, -110, 55, -60); line(-10, -80, -20, 0); } } else { const z = k - 1.1; for (let i = 0; i < 16; i++) { const x = (i % 4 - 1.5) * 27, y = min(-10, -150 + (i >> 2) * 38 - 130 * z * hash(i + s) + 520 * z * z); at(x + (hash(i * 3 + s) - .5) * 190 * min(z, .6), y, hash(i) * 6 + min(z, .6) * 5, 1, 1, () => { g.fillStyle = i % 2 ? '#d9f4ff' : '#8fd3f4'; g.fillRect(-13, -9, 26, 18); g.strokeStyle = '#1d5e8c'; g.lineWidth = 2; g.strokeRect(-13, -9, 26, 18); }); } } },
  K(k, s, D) { const q = max(0, k - .5), dx = D * min(60, q * 90), r = D * min(1.4, q * q * 4); if (k < .12) { g.strokeStyle = '#fff'; g.lineWidth = 9; line(-150, -60, 150, -90); } clip(-75, 5, 0, () => fig({ legs: [-.35 + (k > 1.2 ? sin(k * 14) * .5 : 0), .35 - (k > 1.2 ? sin(k * 14) * .5 : 0)] })); at(dx, min(40, q * 90), r, 1, 1, () => clip(-170, -75, 0, () => fig({ face: k < .5 ? '' : '!', arms: k > .5 ? [-2.2, 2.2] : 0 }))); },
  H(k, s, D) { const n = k * 1.7 % 1, b = k > .55; fig({ noHead: 1, arms: k > .8 ? [-1.5 + sin(k * 9) * .5, 1.5 + cos(k * 9) * .5] : [-.6, .6] }); const x = D * k * 62, y = b ? -22 - abs(sin((k - .55) * 7)) * 60 * cl(2 - k) : -126 - 330 * k + 940 * k * k; at(x, min(-22, y), k * 7 * D, 1, 1, () => head(k > 1.4 ? 'x' : '!')); return [-D * (30 + min(k, .6) * 130), -36, 60, -D * k]; },
  T(k, s) { const q = io((k - .7) / 1.2); clip(-400, 0, 0, () => at(0, q * 165, 0, cos(k * 26 * cl(2.2 - k)), 1, () => fig({ face: '!', arms: [-1.57, 1.57], legs: [-.1, .1] }))); g.strokeStyle = '#fff'; g.lineWidth = 4; if (k < 1.9) for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(0, -30 - i * 35, 26 + i * 9, 8, 0, k * 12 + i, k * 12 + i + 4); g.stroke(); } disc(0, 0, 40 * q, INK, 7 * q); if (k < 1.9 && q > 0) bits(k * 2 % .8, s, 8, INK, 160, -4); },
  U(k, s) { const q = cl(k / 1.7); disc(0, 0, 55, INK, 10); clip(-400, 0, 0, () => at(sin(k * 20) * 3, q * 155, 0, 1, 1, () => fig({ face: '!', arms: [-2.7 + sin(k * 12) * .3, 2.7] }))); if (q > .95) { g.strokeStyle = INK; g.lineWidth = 6; line(0, 0, 0, -34); disc(0, -38, 7, INK); if (k > 2) line(0, -38, 0, -58); } },
  G(k, s, D) { const a = io((k - .8) * 2) * 1.57; at(0, 0, -D * a, 1, 1, () => fig({ face: k < .5 ? '' : 'x', arms: [-.2, .2] })); if (k > .25) { const z = k - .25; g.globalAlpha = .85; at(D * z * 62, -abs(sin(z * 8)) * 8, 0, 1, 1, () => { fig({ c: '#fff', fill: '#cfd8ff', legs: [sin(z * 10) * .6, -sin(z * 10) * .6], arms: [-.4, z > 1 ? 2.6 : .7] }); emo('💼', 40, z > 1 ? -140 : -50, 34); }); g.globalAlpha = 1; } return [-D * 95, -34, 60, 0]; },
  W(k, s) { if (k < .8) { for (let i = 0; i < 8; i++) clip(-150 + i * 19 - (i ? 0 : 20), -131 + i * 19, sin(k * 32 + i) * 16, () => fig({ face: '!', bones: 1 })); } else PARTS.forEach((p, i) => { const z = max(0, k - .8 - (5 - i) * .07), y = min(-6 - (i ? i * 5 : 42), p[1] + z * z * 700); part(i, p[0] * .7 + (hash(i + s) - .5) * 30 * min(1, z * 3), y, i ? mix(0, 1.57 + (hash(i * 7 + s) - .5), cl(z * 3)) : 0, 'x'); }); },
  C(k, s, D) { if (k < .75) { const n = Math.floor(k / .25), q = (k % .25) * 4; at(0, -50, n * .5, n > 0 ? mix(1, .5, n > 1 ? 1 : q) : 1, n > 1 ? mix(1, .4, q) : 1, () => { g.fillStyle = '#fff'; g.fillRect(-52, -105, 104, 165); at(0, 50, 0, 1, 1, () => fig({ face: '!' })); }); } else { const z = k - .75, x = D * (sin(z * 3) * 130 + z * 40), y = -90 - z * 110 + sin(z * 7) * 40; at(x, y, sin(z * 7) * .4 * D, D * (cos(z * 3) < 0 ? -1 : 1), 1, () => { g.fillStyle = '#fff'; g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); g.moveTo(48, 0); g.lineTo(-42, -26); g.lineTo(-24, 2); g.lineTo(-38, 24); g.closePath(); g.fill(); g.stroke(); line(48, 0, -24, 2); at(-14, -8, 0, .35, .35, () => head('!')); }); } },
  V(k, s) { const q = cl((k - .3) / 1.4), f = Math.floor(k * 15); for (let i = 0; i < 12; i++) if (hash(i * 3 + s) > q) clip(-150 + i * 12.6, -137 + i * 12.6, (hash(i + f) - .5) * 60 * min(1, k * 3), () => fig({ face: '!', c: ['#e5262b', '#1747d1', INK][(i + f) % 3] })); for (let i = 0; i < 22; i++) { if (q <= 0 || k > 2.2) break; g.fillStyle = i % 2 ? INK : '#fff'; g.fillRect((hash(i + s) - .5) * 100, -hash(i * 5) * 140 - q * 160 * hash(i), 9 * (1.2 - q), 9 * (1.2 - q)); } if (k > 1.9) { g.fillStyle = INK; g.font = '900 24px monospace'; g.textAlign = 'center'; g.fillText('404: GUY', 0, -60); } },
  Y(k, s, D) { const q = 1 - io(k / 1.5) * .93; if (k < 2) at(0, 0, 0, q, q, () => fig(k > 1.5 ? { arms: [-.6, 2.5 + sin(k * 20) * .4] } : flail(k))); const st = k > 1.7 ? min(0, -260 + (k - 1.7) * 1000) : -400; if (k > 1.7) emo('👞', 0, st - 26, 74); return [D * 100, -34, 60, 0]; },
  R(k, s, D) { const q = cl(k / .8), z = max(0, k - .9), x = D * z * z * 150; clip(-170 * (1 - q), 5, 0, () => fig(flail(k))); at(x, -170 * (1 - q) - 26 * q, z * 9 * D + k * 8, 1, 1, () => { const r = 10 + 20 * q; disc(0, 0, r, '#fff'); g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); for (let a = 0; a < 18; a += .3) g.lineTo(cos(a) * r * a / 18, sin(a) * r * a / 18); g.stroke(); line(r, 0, r + 14, 10); }); return [-D * 95, -34, 60, 0]; },
  P(k, s) { const c = '#6d7178', o = { face: '!', c, fill: '#b9bdc4', w: 11, arms: [-2, .9] }; if (k < 1.3) { clip(-200, 5, 0, () => fig({ ...o, c: INK, fill: '#fff', w: 6 })); clip(-170 * cl(k * 2), 5, 0, () => fig(o)); if (k > .9) emo('🐦', 0, mix(-260, -164, cl((k - .9) * 4)), 32); } else { const z = k - 1.3; for (let i = 0; i < 18; i++) { const y = min(-6 - (i % 3) * 9, -hash(i + s) * 145 + z * z * 700); disc((hash(i * 2) - .5) * (40 + 60 * cl(z * 3)), y, 6 + hash(i) * 9, i % 2 ? c : '#b9bdc4'); } emo('🐦', 0, min(-46, -164 + z * z * 400), 32); } },
  J(k, s, D) { if (k < 1.6) { const m = Math.floor(k * 6) % 4; at(sin(k * 12) * 26, -abs(sin(k * 19)) * 22, sin(k * 12) * .25, m === 3 ? -1 : 1, 1, () => fig({ arms: [[-2.6, .8], [-.8, 2.6], [-2.6, 2.6], [-1.5, 1.5]][m], legs: [[-.9, .2], [-.2, .9], [-.6, .6], [.4, -.4]][m] })); for (let i = 0; i < 3; i++) emo('🎵', (i - 1) * 90, -150 - (k * 90 + i * 30) % 90, 26); } else { const q = cl((k - 1.6) * 3); at(0, -8, -D * q * 1.57, 1, 1, () => fig({ face: 'x', legs: [-.7 + sin(k * 25) * .15, .7], arms: [-1.6, 2.6] })); } return [D * 125, -36 - abs(sin(k * 19)) * 10, 60, 0]; },
  N(k, s, D) { if (k < .55) { const q = k / .55; at(0, -sin(q * PI) * 170 - 150 * q, q * PI * D, 1, 1, () => fig(flail(k))); } else { const j = cl(1 - (k - .55) * 2) * 6; clip(-300, 0, 0, () => at(sin(k * 60) * j, -72, PI, 1, 1, () => fig({ legs: [-.3 + sin(k * 17) * .6 * cl(2.6 - k), .3 + cos(k * 15) * .6 * cl(2.6 - k)] }))); disc(0, 0, 36, INK, 8); if (k < 1.1) bits(k - .55, s, 12, INK, 180, -4); } return [D * 95, -34, 60, 0]; },
  O(k, s, D) { const q = io(k / 1.3), px = D * 70, py = -190; if (q < 1) { const a = Math.atan2(px, 190) * q; at(px * q * q, py * q * q, a + q * q * 5 * D, 1 - q * .93, (1 + sin(q * PI) * .9) * (1 - q * q * .9), () => fig(flail(k))); } g.strokeStyle = '#fff'; g.lineWidth = 4; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(px, py, 48 + ((i * 20 - k * 60) % 60 + 60) % 60, k * 8 + i * 2, k * 8 + i * 2 + 2); if (q < 1) g.stroke(); } if (k > 1.6) at(px, min(-6, py + (k - 1.6) ** 2 * 600), k * 5, 1, 1, () => { g.strokeStyle = INK; g.lineWidth = 7; line(-8, 0, 8, 0, 8, -14); }); const m = q < 1 ? sin(k * 30) * 6 : 0; return [px, py, 84 + m + q * 14, k * 3 * (1 - q)]; }
};

// How the cause arrives. q runs from 0 to 1 at impact; returns [x, y, size, rotation].
const COME = {
  d: (q, D) => [0, mix(-560, -160, q ** 3), 96, sin(q * 9) * .1],
  s: (q, D) => [-D * mix(300, 45, q ** 2), -44 - abs(sin(q * 20)) * 5, 88, 0],
  f: (q, D) => [-D * mix(260, 10, q), -110 - sin(q * PI) * 170, 60, q * 14 * D],
  b: (q, D) => [-D * mix(250, 20, q), -40 - abs(sin(q * PI * 2.5)) * 130 * (.4 + q * .6), 76, q * 9 * D],
  r: (q, D) => [0, mix(70, -30, io((q - .4) * 1.7)), 88, sin(q * 40) * .1],
  w: (q, D) => [-D * mix(230, 62, io(q * 1.4)), -42 - (q < .7 ? abs(sin(q * 25)) * 12 : 0), 82, q < .7 ? sin(q * 25) * .15 : -D * .25 * sin((q - .7) * 10)],
  z: (q, D) => [mix(D * 90, 0, q), mix(120, -80, q), mix(620, 90, io(q)), (1 - q) * D],
  h: (q, D) => [D * 46, -100 + (q > .6 ? sin(q * 90) * 4 : -sin(q * 5) * 8), 52, q > .6 ? sin(q * 80) * .2 : 0],
  g: (q, D) => [-D * 78, -8 - 55 * q * q, 14 + 110 * q * q, sin(q * 30) * .1 * q],
  p: (q, D) => [-D * 82, -45, 80 * min(1.15, q * 5) * (q > .25 ? .87 + abs(sin(q * 12)) * .1 : 1), sin(q * 14) * .12],
  u: (q, D) => [sin(q * 8) * 60 * (1 - q), mix(-420, -225, io(q * 1.8)), 100, sin(q * 10) * .12],
  c: (q, D) => { const a = D * mix(-1.5, 0, q ** 2); return [sin(a) * 430, -520 + cos(a) * 430, 82, -a]; },
  e: (q, D) => q < .6 ? [D * 46, -90, 50, 0] : [D * mix(46, 0, (q - .6) * 2.5), mix(-90, -122, (q - .6) * 2.5), 50 * (1 - (q - .6) * 2.3), 0],
  x: (q, D) => [0, -80, 0, 0], n: (q, D) => [0, -160, 0, 0]
};
// Eight things he may be doing when it finds him, and eight ways he bows out.
const IDLE = [k => ({ arms: [-.6, 2.5 + sin(k * 14) * .4] }), k => ({ tilt: sin(k * 6) * .3 }), k => ({ arms: [-1 + sin(k * 9) * .3, 1 - sin(k * 9) * .3] }), k => ({ arms: [-.9, .9], legs: [-.35, .35 + abs(sin(k * 10)) * .3] }), k => ({ arms: [-2.6, 2.6], tilt: .15 }), k => ({ legs: [sin(k * 10) * .5, -sin(k * 10) * .5] }), k => ({ arms: [-.4, 2.9], tilt: -.2 }), k => ({ arms: [-.2, .2], tilt: sin(k * 3) * .15 })];
const BYE = ['😇', '👼', '🪦', '🏳️', '👻', '⚰️', '💐', '🧾'];

function swarm(d, q, k, s) {
  for (let i = 0; i < 9; i++) {
    const a = i * .7 + s;
    if (d.how === 'n') { const y = -560 + ((q * 2.2 + hash(i + s) * .8) * 430); if (k < 0 ? y < -10 : k < .5) emo(d.emo, (i - 4) * 32, k < 0 ? y : -20 - hash(i) * 20 + k * 40, k < 0 ? 40 : 40 * (1 - k * 2), y / 60); }
    else { const r = k < 0 ? mix(330, 34, io(q)) : 34 + k * 420; if (r < 480) emo(d.emo, cos(a + q * 4) * r, -80 + sin(a + q * 4) * r * .7, 36, sin(q * 30 + i) * .3); }
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) return;
  const t = (now - t0) / 1000, d = cur === null ? null : DEATHS[cur], s = cur ?? 0, D = s * 7 % 3 ? 1 : -1;
  const gy = min(H - 165, H * .77), k = t - HIT;
  g.fillStyle = BG[s * 5 % BG.length]; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(0, gy, W, H - gy);
  if (d && k >= 0 && !hitDone) { hitDone = true; $('cap').innerHTML = ''; const n = document.createElement('small'); n.textContent = 'Death #' + (cur + 1); $('cap').append(n, d.text); $('cap').className = 'on'; boom(d.fate); }
  g.save();
  const sh = d && k > 0 && k < .3 ? (.3 - k) * 40 : 0;
  g.translate(W / 2 + sin(t * 90) * sh, gy + cos(t * 77) * sh); g.scale(S, S);
  g.strokeStyle = INK; g.lineWidth = 5; line(-W, 3, W, 3);
  if (!d) fig(IDLE[0](t % 100));
  else if (k < 0) {
    const q = cl(t / HIT), enter = cl(t * 5);
    const o = { ...IDLE[(s * 3 + (s >> 3)) % 8](t) };
    if (d.how === 'h' || d.how === 'e') o.arms = D > 0 ? [-.6, 1.5] : [-1.5, .6];
    if (q > .8 && d.how !== 'w') o.face = '!';
    at(0, (1 - enter) * -30, 0, enter, enter, () => fig(o));
    if (d.how === 'x' || d.how === 'n') swarm(d, q, k, s);
    else { const p = COME[d.how](q, D); if (d.how === 'c') { g.strokeStyle = INK; g.lineWidth = 4; line(0, -520, p[0], p[1]); } emo(d.emo, ...p); }
    if (q > .8) { g.fillStyle = INK; g.font = '900 36px sans-serif'; g.textAlign = 'center'; g.fillText('!', D * 34, -140); }
  } else {
    let p = DIE[d.fate](min(k, 2.8), s, D), many = d.how === 'x' || d.how === 'n';
    if (many) swarm(d, 1, k, s);
    if (p === undefined) { const c = min(k, .7) / .7; p = [-D * mix(25, 112, c), -32 - sin(c * PI) * 85, 62, -D * c * 6.28]; }
    // Glide from the point of impact so the cause never jumps.
    if (p && !many && d.fate !== 'S') { const from = COME[d.how](1, D), m = io(k / .3); p = p.map((v, i) => mix(i === 3 ? 0 : from[i], v, m)); }
    if (p && (!many || 'DEOJ'.includes(d.fate))) emo(d.emo, ...p);
    if (k > 1.9) { const z = k - 1.9; g.globalAlpha = cl(z * 4) * cl(3 - z); emo(BYE[(s + (s / 20 | 0)) % 8], sin(z * 3) * 22, -190 - z * 45, 46); g.globalAlpha = 1; }
  }
  g.restore();
}
// Sound: a pitch sweep and a noise burst, shaped by fate.
function tone(a, b, len, type = 'square', v = .12, wait = 0) {
  const o = ac.createOscillator(), n = ac.createGain(), t = ac.currentTime + wait;
  o.type = type; o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + len);
  n.gain.setValueAtTime(v, t); n.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(n).connect(ac.destination); o.start(t); o.stop(t + len);
}
function boom(f) {
  if (navigator.vibrate) navigator.vibrate(f === 'X' ? [80, 40, 120] : 45);
  if (!sound || !ac) return;
  const i = Object.keys(FATES).indexOf(f), up = 'LBCGO'.includes(f);
  tone(170 + i * 9, 40, .3, 'triangle', .4);
  tone(up ? 180 : 700 + i * 20, up ? 1500 : 80, .9, 'SXZV'.includes(f) ? 'sawtooth' : 'sine', .13, .15);
  [311, 294, 277, 196].forEach((n, j) => tone(n, n * .97, j === 3 ? .6 : .2, 'square', .04, 1.5 + j * .22));
}
function count() { $('n').textContent = seen.length + ' / ' + DEATHS.length; }
function play(i) {
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch {}
  cur = i; t0 = performance.now(); hitDone = false; $('cap').className = '';
  if (sound && ac) tone(500, 1100, .12, 'sine', .1);
  if (!seen.includes(i)) { seen.push(i); save(); count(); }
  $('go').textContent = seen.length === DEATHS.length ? 'ENCORE' : ['AGAIN', 'OOPS', 'ONE MORE', 'SORRY', 'WHY', 'STILL GOING'][seen.length % 6];
}
$('go').onclick = () => {
  const left = DEATHS.map((_, i) => i).filter(i => !seen.includes(i) && (seen.length > 474 || cur === null || DEATHS[i].fate !== DEATHS[cur].fate));
  const any = left.length ? left : DEATHS.map((_, i) => i).filter(i => i !== cur && !(seen.length < 500 && seen.includes(i)));
  play(any[Math.random() * any.length | 0]);
};
$('snd').onclick = () => { sound = !sound; $('snd').textContent = sound ? '🔊' : '🔇'; };
$('log').onclick = () => {
  const has = new Set(seen);
  $('grid').replaceChildren(...DEATHS.map((d, i) => { const b = document.createElement('button'); b.disabled = !has.has(i); b.textContent = has.has(i) ? d.emo : i + 1; if (has.has(i)) b.setAttribute('aria-label', d.text); b.onclick = () => { $('d').close(); play(i); }; return b; }));
  $('d').showModal();
};
$('x').onclick = () => $('d').close();
addEventListener('resize', size); size(); count(); requestAnimationFrame(frame);
