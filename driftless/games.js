'use strict';
// games.js: the small games inside the big one. The bike chase, the canoe race, fishing, the forge, tunes and timed rides.
// An entry in MINI runs while C is set. draw() replaces the whole screen, over() draws on top of the map.
const MINI = {};
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n];
const note = t => { $('mini').textContent = t || ''; $('mini').hidden = !t; document.body.classList.toggle('noting', !!t); };
function record(k, v, low = true) { const old = S.times[k], better = old == null || (low ? v < old : v > old); if (better) S.times[k] = v; return better; }
function startMini(c, song) { C = c; c.song = song != null; lastLabel = '-'; P.sip = 0; P.swing = 0; proj = []; rings = []; $('hint').classList.remove('on'); $('place').classList.remove('on'); $('bA').textContent = MINI[c.k].label; if (MINI[c.k].taps) $('touch').hidden = true; if (song != null) Snd.play(song); bossBar(); hud(); }
function endMini(fn) { const song = C.song; C = null; note(''); P.kx = P.ky = P.swing = 0; proj = []; $('touch').hidden = false; $('place').classList.remove('on'); bossBar(); run(async () => { await fn(); if (song) refresh(); save(1); }); }
const dropMini = () => { C = null; note(''); hud(); }; // walked away, or lost the fish

// ---------- the bike chase ----------
function chase(onWin, lost = 0) { const hp = easy() ? 6 : 9; startMini({ k: 'chase', name: 'Raccoon, wagon, butter', hp, max: hp, t: 0, x: 0, px: 66, py: band()[0] + 40, ob: [], sh: [], next: 1.4, thr: 2, wy: 0, win: onWin, lost, flash: 0 }, 'boss'); P.inv = 1; }
const band = () => { const h = Math.min(120, VH * .5), y = (VH - h) / 2 + 8; return [y, y + h]; };
MINI.chase = {
  label: 'Swing',
  act() { if (P.swing <= 0) { P.swing = .3; Snd.sfx('swing'); } },
  step(dt) {
    const c = C, v = moveVec(), [y0, y1] = band(), sp = (150 + (1 - c.hp / c.max) * 50) * pace();
    P.inv -= dt; P.swing -= dt; c.flash -= dt; c.t += dt; c.x += sp * dt;
    c.px = clamp(c.px + v.x * 95 * dt, 26, VW * .5); c.py = clamp(c.py + v.y * 112 * dt, y0 + 12, y1);
    c.wy = y0 + 22 + (y1 - y0 - 28) * (.5 + .5 * Math.sin(c.t * .9 + Math.sin(c.t * .37) * 2));
    const wx = VW - 58; P.x = c.px; P.y = c.py; P.dir = 2; P.f += dt * 9;
    c.next -= dt; if (c.next < 0) { c.next = (.75 + Math.random() * .6) / pace(); c.ob.push({ k: ['rock', 'goose', 'box', 'rock'][Math.random() * 4 | 0], x: VW + 20, y: y0 + 12 + Math.random() * (y1 - y0 - 12) }); }
    c.thr -= dt; if (c.thr < 0) { c.thr = (c.hp < c.max / 2 ? .95 : 1.35) / pace(); const a = Math.atan2(c.py - 10 - c.wy + 8, c.px - wx); c.sh.push({ x: wx - 14, y: c.wy - 10, vx: Math.cos(a) * 165 * pace(), vy: Math.sin(a) * 165 * pace(), t: 4 }); Snd.sfx('swing'); }
    for (const o of c.ob) { o.x -= sp * dt; if (o.k === 'goose') o.y = clamp(o.y + Math.sin(c.t * 3 + o.x) * 20 * dt, y0 + 10, y1); if (Math.abs(o.x - c.px) < 14 && Math.abs(o.y - c.py) < 8 && P.inv <= 0) { hurt(1, o.x, o.y); P.kx = P.ky = 0; } }
    c.ob = c.ob.filter(o => o.x > -30);
    for (const s of c.sh) {
      s.t -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.mine) {
        const a = Math.atan2(c.wy - 10 - s.y, wx - s.x); s.vx = Math.cos(a) * 270; s.vy = Math.sin(a) * 270;
        if (dist(s.x, s.y, wx, c.wy - 10) < 16) { s.t = 0; c.hp--; c.flash = .15; Snd.sfx('hit'); puff(wx, c.wy - 12, 9, '#fbe689'); bossBar(); if (c.hp <= 0) { Snd.play(''); Snd.sfx('win'); endMini(c.win); return; } }
      } else if (P.swing > 0 && s.x > c.px - 6 && s.x < c.px + 40 && Math.abs(s.y - c.py + 10) < 24) { s.mine = 1; s.t = 3; Snd.sfx('hit'); }
      else if (dist(s.x, s.y, c.px, c.py - 10) < 10) { s.t = 0; hurt(1, s.x, s.y); P.kx = P.ky = 0; }
    }
    c.sh = c.sh.filter(s => s.t > 0 && s.x > -20);
  },
  draw(g) {
    const c = C, [y0, y1] = band(), off = c.x, back = Math.ceil(VW / 46) + 2, wx = VW - 58; meadow(g, off);
    R(g, 0, y0 - 4, VW, y1 - y0 + 12, '#4c9145'); R(g, 0, y0 - 1, VW, y1 - y0 + 6, '#9b969c'); for (let x = -(off % 26); x < VW; x += 26) R(g, x, (y0 + y1) / 2 + 2, 13, 2, '#d9b84a');
    treeline(g, off, y0);
    const L = c.ob.map(o => ({ y: o.y, d: () => { const im = o.k === 'goose' ? A.goose[(clock * 6 | 0) % 2] : o.k === 'box' ? A.box : A.rock; g.drawImage(im, o.x - im.width / 2 | 0, o.y - im.height + 3 | 0); } }));
    L.push({ y: c.wy, d: () => { g.drawImage(A.wagon, wx - 22 | 0, c.wy - 32 + ((clock * 14 | 0) % 2) | 0); g.drawImage(A.rac[c.thr < .3 ? 3 : 0], wx - 14 | 0, c.wy - 50 | 0); if (c.flash > 0) { g.globalAlpha = .5; R(g, wx - 20, c.wy - 46, 40, 44, '#fff'); g.globalAlpha = 1; } } }, { y: c.py, d: () => drawRider(g, c.px, c.py, 2) });
    L.sort((a, b) => a.y - b.y).forEach(o => o.d()); for (const s of c.sh) g.drawImage(A.butter, s.x - 6 | 0, s.y - 4 | 0);
    for (let i = 0; i < back; i++) { const k = Math.floor(off * 1.25 / 60) + i, x = i * 60 - (off * 1.25) % 60; g.drawImage(k % 2 ? A.bush : A.rock, x | 0, y1 + 14 + k * 5 % 12 | 0); }
  }
};
function meadow(g, off) { R(g, 0, 0, VW, VH, '#58a04c'); for (let i = 0; i < VW / 12 + 2; i++) { const x = (i * 12 - off % 12) | 0, k = Math.floor(off / 12) + i; R(g, x, (k * 37) % VH, 2, 3, '#7cc465'); R(g, x + 5, (k * 71) % VH, 2, 2, '#4c9145'); } }
function treeline(g, off, y0) { for (let i = 0; i < Math.ceil(VW / 46) + 2; i++) { const k = Math.floor(off / 46) + i, x = i * 46 - off % 46 - 20, im = k % 3 ? A.oak[k % 3] : A.pine[0]; g.drawImage(im, x | 0, (y0 - 48 - (k * 13 % 14)) | 0); if (k * 7 % 4 === 0) g.drawImage(A.oak[k % 3], (x + 20) | 0, (y0 - 80) | 0); } }

// ---------- the canoe race ----------
const RACE = 9000; // river length in pixels
const RIVER = (() => { // the same river every time, so a second run is a better run
  let s = 4; const r = () => (s = s * 48271 % 2147483647) / 2147483647, L = []; let last = .5;
  for (let x = 620; x < RACE - 500;) {
    const part = x < 2500 ? 0 : x < 4700 ? 1 : x < 5500 ? 2 : x < 7300 ? 3 : 4; let y = r(); if (Math.abs(y - last) < .22) y = (y + .5) % 1; last = y;
    const k = part === 1 && r() < .5 ? 'log' : part === 4 && r() < .4 ? 'turtle' : 'rock'; if (part !== 2) L.push({ k, x, y });
    if (r() < .42) L.push({ k: 'swift', x: x + 40, y: (y + .35 + r() * .3) % 1 });
    x += [150, 128, 200, 98, 132][part] + r() * 40;
  }
  [4860, 5200].forEach((x, i) => { for (let j = 0; j < 4; j++) L.push({ k: j ? 'gosling' : 'goose', x: x + j * 15, y: 0, cross: i ? 1 : -1, d: j * .09 }); });
  [1500, 3500, 6400, 7900].forEach((x, i) => L.push({ k: 'heron', x, y: i % 2 ? 1.04 : -.04 }));
  return L.sort((a, b) => a.x - b.x);
})();
const RIVALS = [['Arne and Nels', 'blue', 'arne', 'nels', 1.035], ['Berit and Tove', 'gold', 'berit', 'tove', .975], ['Two cousins from Cresco', 'green', 'kid', 'folk', .92]];
const riverBand = () => { const h = clamp(VH * .56, 96, 150), y = (VH - h) / 2 + 10; return [y, y + h]; };
function canoe(onEnd) {
  startMini({ k: 'canoe', go: 3, t: 0, x: 0, v: 40, y: .55, vy: 0, beat: 0, st: 0, bump: 0, good: 0, strokes: 0, end: onEnd, ob: RIVER.map(o => ({ ...o })), riv: RIVALS.map((q, i) => ({ name: q[0], hull: q[1], a: q[2], b: q[3], sp: q[4], x: 26 - i * 14, y: [.18, .36, .8][i], v: 0, st: i * .3 })) }, 'river');
}
MINI.canoe = {
  label: 'Paddle', per: .82,
  zone: () => easy() ? [.72, 1.3] : [.86, 1.16],
  act() {
    const c = C; if (c.go > 0) return; const [a, b] = this.zone(), q = c.beat >= a && c.beat <= b ? 2 : c.beat > a - .2 ? 1 : 0;
    c.v += [3, 17, 34][q]; c.st = .34; c.strokes++; c.good += q === 2; c.beat = 0; c.say = ['Too soon', 'Good', 'Perfect'][q]; c.sayT = .5; Snd.sfx(q ? 'paddle' : 'splash'); const [y0, y1] = riverBand(); puff(VW * .28 - 14, y0 + (y1 - y0) * c.y + 4, 3 + q * 3, '#d8f0fa');
  },
  step(dt) {
    const c = C, v = moveVec(), [y0, y1] = riverBand(), H = y1 - y0; if (c.go > 0) { const n = Math.ceil(c.go); c.go -= dt; note(['', 'Get set...', 'Get set...', 'Ready...'][n]); if (c.go <= 0) { note('Paddle!'); Snd.sfx('win'); } return; }
    c.t += dt; c.beat = Math.min(1.6, c.beat + dt / this.per); c.st -= dt; c.bump -= dt; c.sayT -= dt; c.v += (58 - c.v) * .43 * dt;
    c.vy = (c.vy + v.y * 3.6 * dt) * Math.pow(.06, dt); c.y = clamp(c.y + c.vy * dt * (.55 + c.v / 260), .04, .98); c.x += c.v * dt;
    for (const o of c.ob) {
      const dx = o.x - c.x; if (dx > 420) break; if (o.cross) { o.y = (o.cross > 0 ? 0 : 1) + o.cross * clamp((330 - dx) / 420 - o.d, -.1, 1.1); }
      if (o.k === 'turtle') o.up = clamp((240 - dx) / 60, 0, 1);
      const w = { log: 34, rock: 24, goose: 24, gosling: 18, turtle: 30, swift: 30 }[o.k]; if (!w || o.hit || Math.abs(dx) > w || Math.abs(o.y - c.y) * H > 11) continue;
      if (o.k === 'swift') { o.hit = 1; c.v += 26; Snd.sfx('heal'); continue; } if (c.bump > 0) continue;
      o.hit = 1; c.bump = 1; c.v *= .38; shake = .2; Snd.sfx(o.cross ? 'honk' : 'clonk'); puff(VW * .28 + 20, y0 + H * c.y, 10, '#d8f0fa'); c.say = o.cross ? 'Sorry! Sorry!' : 'Thunk'; c.sayT = .8;
    }
    for (const r of c.riv) {
      const gap = r.x - c.x, rub = gap > 220 ? .9 : gap < -240 ? 1.07 : 1; r.v += (131 * r.sp * rub * (easy() ? .86 : 1) + Math.sin(c.t * .7 + r.sp * 40) * 9 - r.v) * dt * 1.2; r.x += r.v * dt; r.st = (r.st + dt) % .8;
      const near = c.ob.find(o => o.k !== 'swift' && o.k !== 'heron' && o.x > r.x && o.x < r.x + 90 && Math.abs(o.y - r.y) < .15); if (near) r.y = clamp(r.y + (near.y > .5 ? -1 : near.y < .5 ? 1 : .7) * .42 * dt, .06, .96);
      for (const q of c.riv) if (q !== r && Math.abs(q.x - r.x) < 60 && Math.abs(q.y - r.y) < .14) r.y = clamp(r.y + Math.sign(r.y - q.y || 1) * .2 * dt, .06, .96);
      if (Math.abs(gap) < 50 && Math.abs(r.y - c.y) * H < 9) c.vy += Math.sign(c.y - r.y || 1) * 1.6 * dt; if (r.x >= RACE && !r.done) r.done = c.t;
    }
    const rank = 1 + c.riv.filter(r => r.done || r.x > c.x).length; if (c.t > 1.2) note(`${ord(rank)} of 4`);
    if (c.x >= RACE) { const time = c.t, place = 1 + c.riv.filter(r => r.done).length, first = record('canoe', time); S.times.place = Math.min(S.times.place || 4, place); Snd.play(''); Snd.sfx('win'); const f = c.end; endMini(() => f(place, time, first)); }
  },
  draw(g) {
    const c = C, [y0, y1] = riverBand(), H = y1 - y0, off = c.x, px = VW * .28, X = x => px + x - off, inV = (x, w = 60) => X(x) > -w && X(x) < VW + w;
    meadow(g, off); // the far bank: bluffs, then trees
    for (let i = 0; i < VW / 90 + 2; i++) { const k = Math.floor(off * .5 / 90) + i, x = i * 90 - (off * .5) % 90 - 30, h = 34 + k * 29 % 22; R(g, x, y0 - 34 - h, 70, h + 20, '#c9b48a'); for (let j = 0; j < h + 16; j += 6) R(g, x, y0 - 30 - h + j, 70, 1, j % 12 ? '#a8926a' : '#8f7a55'); R(g, x - 2, y0 - 38 - h, 74, 6, '#4c9145'); }
    treeline(g, off * .8, y0 + 4);
    R(g, 0, y0 - 6, VW, 7, '#8a7148'); R(g, 0, y0 - 6, VW, 2, '#4c8f45'); R(g, 0, y0, VW, H + 8, '#3b7fb8'); R(g, 0, y0, VW, 2, '#bfe3f0');
    for (let i = 0; i < 46; i++) { const k = i * 137, x = ((k - off * (.9 + i % 3 * .12)) % (VW + 40) + VW + 40) % (VW + 40) - 20, y = y0 + 5 + (i * 53) % (H - 2); R(g, x, y, 8 + i % 4 * 5, 1, i % 3 ? '#5a9ccc' : '#8fc6e8'); }
    if (inV(RACE, 20)) for (let y = 0; y < H + 6; y += 6) for (let k = 0; k < 3; k++) R(g, X(RACE) + k * 6, y0 + y, 6, 6, (y / 6 + k) % 2 ? '#fff' : '#2a1c2a');
    const L = [];
    for (const o of c.ob) {
      if (!inV(o.x)) continue; const x = X(o.x), y = y0 + H * o.y, im = (img, dy = 0) => L.push({ y: y + 2, d: () => g.drawImage(img, x - img.width / 2 | 0, y - img.height + 5 + dy | 0) });
      if (o.k === 'swift') { if (!o.hit) for (let k = 0; k < 3; k++) { const q = x - 18 + k * 13 + (clock * 24) % 13; for (let j = -5; j <= 5; j++) R(g, q - Math.abs(j), y + j, 3, 1, '#e8f6fc'); } }
      else if (o.k === 'rock') { L.push({ y, d: () => { R(g, x - 13, y + 1, 26, 2, '#d8f0fa'); g.drawImage(A.rock, x - 9 | 0, y - 10 | 0); } }); }
      else if (o.k === 'log') im(A.log); else if (o.k === 'heron') im(A.heron); else if (o.k === 'goose') im(o.cross > 0 ? A.gooseR[(clock * 5 | 0) % 2] : A.goose[(clock * 5 | 0) % 2]); else if (o.k === 'gosling') im(A[o.cross > 0 ? 'duckR' : 'duck'][0]);
      else if (o.k === 'turtle') { if (o.up < 1) { for (let k = 0; k < 4; k++) R(g, x - 8 + k * 5, y - (clock * 20 + k * 5) % 10, 2, 2, '#d8f0fa'); } else im(A.turtle[0], 4); }
    }
    for (const r of c.riv) if (inV(r.x)) L.push({ y: y0 + H * r.y, d: () => drawCanoe(g, X(r.x), y0 + H * r.y, A.hulls[r.hull], A[r.a], r.b === 'folk' ? A.folk[3] : A[r.b], r.st < .3 ? r.st / .3 : -1) });
    L.push({ y: y0 + H * c.y, d: () => { if (c.bump > .4 && (clock * 16 | 0) % 2) return; drawCanoe(g, px, y0 + H * c.y, A.hulls.red, A.alton, A.solveig, c.st > 0 ? 1 - c.st / .34 : -1); } });
    L.sort((a, b) => a.y - b.y).forEach(o => o.d());
    for (const bx of [2700, RACE - 60]) if (inV(bx, 90)) { const x = X(bx); if (bx === 2700) { R(g, x - 22, 0, 44, VH, '#8d8a94'); R(g, x - 22, 0, 3, VH, '#cfc6b4'); R(g, x + 19, 0, 3, VH, '#cfc6b4'); for (let y = 0; y < VH; y += 14) R(g, x - 1, y, 2, 8, '#d9b84a'); } else g.drawImage(A.banner, x - 44 | 0, y0 - 40 | 0); }
    R(g, 0, y1 + 7, VW, 3, '#8fc6de'); R(g, 0, y1 + 10, VW, VH, '#4c8f45'); for (let i = 0; i < VW / 50 + 2; i++) { const k = Math.floor(off * 1.2 / 50) + i, x = i * 50 - (off * 1.2) % 50; g.drawImage(k % 3 ? A.bush : A.rock, x | 0, y1 + 14 + k * 5 % 10 | 0); }
    for (let i = 0; i < 9; i++) for (const [bx, n] of [[60, 9], [RACE - 90, 9]]) { const x = X(bx + i * 24); if (i < n && x > -20 && x < VW + 20) sprite(g, A.folk[i], x, y1 + 34 + Math.abs(Math.sin(clock * 6 + i)) * -3, 3, 0); }
    const [a, b] = this.zone(), bx = px - 24 | 0, by = y0 + H * c.y - 40 | 0, k = 48 / 1.5; // stroke meter: press when the mark is in the gold
    R(g, bx - 2, by - 2, 52, 9, '#2a1c2a'); R(g, bx, by, 48, 5, '#5a4a6a'); R(g, bx + a * k, by, (b - a) * k, 5, '#ffd84a'); R(g, bx + Math.min(47, c.beat * k) - 1, by - 2, 3, 9, '#fff');
    const w = Math.min(220, VW - 60), sx = (VW - w) / 2, sy = VH - 12; R(g, sx, sy, w, 2, '#2a1c2a'); [...c.riv.map(r => [r.x, { blue: '#5a82c0', gold: '#f0c04a', green: '#5fbf7a' }[r.hull]]), [c.x, '#ff5a4a']].forEach(q => { E(g, sx + w * Math.min(1, q[0] / RACE), sy, 3, 3, '#2a1c2a'); E(g, sx + w * Math.min(1, q[0] / RACE), sy, 2, 2, q[1]); });
    if (c.sayT > 0) $('place').textContent = c.say; $('place').classList.toggle('on', c.sayT > 0);
  }
};
function drawCanoe(g, x, y, hullIm, a, b, k) { // k: stroke progress 0..1, or -1 between strokes
  const bob = Math.round(Math.sin(clock * 3 + x * .01)); x |= 0; y = (y | 0) + bob; R(g, x - 30, y + 3, 60, 3, 'rgba(20,40,70,.3)');
  g.drawImage(a, 0, 48, 16, 18, x - 22, y - 25, 16, 18); g.drawImage(b, 0, 48, 16, 18, x + 4, y - 25, 16, 18); g.drawImage(hullIm, x - hullIm.width / 2 | 0, y - 12);
  for (const q of [-10, 16]) { const u = k < 0 ? -.5 : .7 - k * 1.9; g.save(); g.translate(x + q, y - 11); g.rotate(1.57 - u); g.drawImage(A.paddle, -4, -4); g.restore(); }
}

// ---------- fishing ----------
const FISH = {
  rainbow: { name: 'Rainbow trout', art: 0, min: 10, max: 16, pull: 1 }, brown: { name: 'Brown trout', art: 1, min: 9, max: 19, pull: 1.25 }, brook: { name: 'Brook trout', art: 2, min: 7, max: 12, pull: .9 },
  bass: { name: 'Smallmouth bass', art: 3, min: 9, max: 18, pull: 1.3 }, mayor: { name: 'The Mayor', art: 1, min: 27, max: 28, pull: 1.7 }
};
const caught = () => Object.values(S.fish).reduce((a, f) => a + f.n, 0), trouts = () => caught() - (S.fish.bass ? S.fish.bass.n : 0);
THING.spot = {
  label: 'Fish', off: () => !flag('rod'), c: t => [t.x * T + 8, t.y * T + 8, 26], // reaches a little way out over the water
  async use(t) { if (P.bike) { P.bike = false; } P.dir = Math.abs(t.x * T + 8 - P.x) > 14 ? (t.x * T + 8 > P.x ? 2 : 1) : (t.y * T + 8 > P.y ? 0 : 3); setTimeout(() => cast(t), 40); }
};
function cast(t) { startMini({ k: 'fish', st: 'wait', t: 1.4 + Math.random() * 2.6, dip: 0, x: t.x * T + 8, y: t.y * T + 8, water: t.water }); Snd.sfx('swing'); setTimeout(() => Snd.sfx('splash'), 260); note('Wait for it...'); }
MINI.fish = {
  label: 'Reel',
  act() {
    const c = C; if (c.st === 'wait') { Snd.sfx('splash'); c.st = 'done'; note('Too soon. You reel in a leaf.'); c.t = 1.1; }
    else if (c.st === 'bite') {
      const pick = Math.random(), big = c.water === 'trout' && caught() >= 5 && !S.fish.mayor && pick < .4; c.f = big ? 'mayor' : c.water === 'river' ? 'bass' : pick < .5 ? 'rainbow' : pick < .8 ? 'brown' : 'brook';
      c.st = 'reel'; c.m = .3; c.slip = 0; c.runs = 0; c.t = .9; Snd.sfx('hit'); shake = .1;
    } else if (c.st === 'reel') {
      if (c.runs > 0) { if (c.ran < (easy() ? .5 : .32)) return; c.slip++; c.m -= .06; // you get a moment to let go
        shake = .12; Snd.sfx('wrong'); if (c.slip >= 3) this.lose('Snap! The line breaks. It happens to everyone.'); } else { c.m += easy() ? .115 : .085; Snd.sfx('clonk'); }
    }
  },
  lose(t) { C.st = 'done'; C.t = 1.6; note(t); },
  step(dt) {
    const c = C, q = c.f && FISH[c.f]; c.t -= dt; c.dip = Math.max(0, c.dip - dt * 3);
    if (c.st === 'wait') { if (Math.random() < dt * .5 && c.t > .6) { c.dip = .5; Snd.sfx('talk', 300); } if (c.t < 0) { c.st = 'bite'; c.t = easy() ? 1.2 : .75; Snd.sfx('splash'); note('Now!'); } const v = moveVec(); if (v.x || v.y) dropMini(); }
    else if (c.st === 'bite') { if (c.t < 0) this.lose('It spat out the hook. Rude, but fair.'); }
    else if (c.st === 'reel') {
      if (c.runs > 0) { c.runs -= dt; c.ran += dt; c.m -= .07 * q.pull * dt; if (c.runs <= 0) c.t = .8 + Math.random() * .8; } else { c.m -= .05 * dt; if (c.t < 0) { c.runs = (.65 + Math.random() * .5) * q.pull; c.ran = 0; } }
      note(c.runs > 0 ? 'It\'s running! Let it go...' : 'Reel! Reel! Reel!'); if (c.m >= 1) this.land(); else if (c.m <= 0) this.lose('It got away. It will be bigger every time you tell this.');
    } else if (c.t < 0) dropMini();
  },
  land() {
    const c = C, q = FISH[c.f], inch = Math.round((q.min + Math.pow(Math.random(), 1.5) * (q.max - q.min)) * 2) / 2, old = S.fish[c.f], isBig = !old || inch > old.best; S.fish[c.f] = { n: (old ? old.n : 0) + 1, best: isBig ? inch : old.best }; Snd.sfx('win'); catchArt = A.fishes[q.art];
    endMini(async () => {
      await say('', c.f === 'mayor' ? [`${inch} inches of brown trout. This is the one they call the Mayor.`, 'He looks at you like you owe him taxes. You let him go, and everyone at the hatchery hears about it by supper.'] : `${q.name}, ${inch} inches${!old ? '. Your first one' : isBig ? '. A new best' : ''}! ${{ rainbow: 'Probably grew up in the hatchery just upstream.', brown: 'Spotted, stubborn and beautiful.', brook: 'Iowa\'s only native trout. You are extra careful with this one.', bass: 'The Upper Iowa is known for these. Now you know too.' }[c.f]} You let it go.`);
      catchArt = null;
    });
  },
  over(g, cx, cy) {
    const c = C, hx = P.x - cx + DX[P.dir] * 9, hy = P.y - cy - 24, bx = c.x - cx, by = c.y - cy + (c.st === 'bite' ? 3 + (clock * 20 | 0) % 2 : c.dip * 4); g.strokeStyle = '#e8e0d0'; g.lineWidth = 1; g.beginPath(); g.moveTo(P.x - cx, P.y - cy - 10); g.lineTo(hx, hy); g.quadraticCurveTo((hx + bx) / 2, Math.min(hy, by) + 12, bx, by); g.stroke(); E(g, bx, by, 2, 2, c.st === 'bite' ? '#ff5a4a' : '#fff'); R(g, bx - 1, by - 3, 3, 3, '#d43d3d');
    if (c.st === 'bite') { R(g, bx - 1, by - 20, 3, 8, '#ffd84a'); R(g, bx - 1, by - 10, 3, 3, '#ffd84a'); for (let i = 0; i < 6; i++) R(g, bx + Math.cos(i + clock * 9) * 9, by + Math.sin(i * 2 + clock * 7) * 4, 2, 2, '#d8f0fa'); }
    if (c.st === 'reel') { const w = 100, x = VW / 2 - w / 2 | 0, y = VH * .3 | 0, run = c.runs > 0; R(g, x - 3, y - 3, w + 6, 14, '#2a1c2a'); R(g, x, y, w, 8, run ? '#8d2230' : '#3b5f7a'); R(g, x, y, w * clamp(c.m, 0, 1), 8, run ? '#ff8a5a' : '#7fd08a'); const im = A.fishes[FISH[c.f].art]; g.drawImage(im, x + w * clamp(c.m, 0, 1) - 20 + (run ? Math.sin(clock * 40) * 3 : 0) | 0, y - 5 | 0); for (let i = 0; i < 3; i++) R(g, x + w - 8 - i * 9, y + 14, 6, 4, i < 3 - c.slip ? '#f6efe0' : '#5a4a5a'); }
  }
};
let catchArt = null;

// ---------- the forge ----------
function forge(onEnd) { startMini({ k: 'forge', n: 0, need: 7, heat: 0, off: 0, flash: 0, end: onEnd }); MINI.forge.set(); note('Strike while it glows orange'); }
MINI.forge = {
  label: 'Strike',
  set() { const c = C, k = Math.min(.05, c.off * .008) - (easy() ? 0 : c.n * .008); c.sp = .5 * Math.pow(easy() ? 1.06 : 1.13, c.n); c.z = easy() ? [.56 - k, .86 + k] : [.62 - k, .82 + k]; }, // every good strike tightens it, every miss loosens it
  miss() { C.off++; this.set(); },
  act() {
    const c = C; if (c.wait > 0) return; const [a, b] = c.z; c.wait = .22;
    if (c.heat >= a && c.heat <= b) { c.n++; c.flash = .25; shake = .12; Snd.sfx('clonk'); Snd.sfx('bell', 900 + c.n * 60); puff(29.5 * T, 26.2 * T, 12, '#ffb03a'); c.heat = .08; this.set(); note(`${c.n} of ${c.need}`); if (c.n >= c.need) { Snd.sfx('win'); endMini(c.end); } }
    else if (c.heat < a) { note('Too cold. It just goes thunk.'); Snd.sfx('wrong'); c.heat *= .5; this.miss(); } else { note('Too hot! Sparks everywhere.'); Snd.sfx('wrong'); puff(29.5 * T, 26.2 * T, 20, '#fff2a8'); c.n = Math.max(0, c.n - 1); c.heat = 0; this.miss(); }
  },
  step(dt) { const c = C; c.wait -= dt; c.flash -= dt; c.heat += c.sp * dt; if (c.heat > 1.02) { c.heat = 0; c.n = Math.max(0, c.n - 1); this.miss(); note('It burned. Back in the fire.'); Snd.sfx('steam'); } },
  over(g) {
    const c = C, w = 120, x = VW / 2 - w / 2 | 0, y = VH * .3 | 0; R(g, x - 3, y - 3, w + 6, 16, '#2a1c2a'); for (let i = 0; i < w; i++) { const u = i / w; R(g, x + i, y, 1, 10, u < .3 ? '#4a4550' : u < c.z[0] ? '#8d2230' : u <= c.z[1] ? '#ff9a2a' : '#fff6d8'); }
    R(g, x + w * Math.min(1, c.heat) - 1, y - 4, 3, 18, '#fff'); for (let i = 0; i < c.need; i++) R(g, x + i * 11, y + 16, 8, 4, i < c.n ? '#ff9a2a' : '#5a4a5a'); if (c.flash > 0) { g.globalAlpha = c.flash; R(g, 0, 0, VW, VH, '#ffd08a'); g.globalAlpha = 1; }
  }
};

// ---------- tunes: hit the arrows in time and your notes are the melody ----------
const LANES = { g4: 3, a4: 0, b4: 1, 'c#5': 2, d5: 2, e5: 3, 'f#5': 0, 'g#5': 1, g5: 1, a5: 2, b5: 3, d6: 0 }, LCOL = ['#4a8ff0', '#e8b83a', '#46b85a', '#e8504a'];
const TUNES = { // eighth notes, as in audio.js. A ' after a note leaves it to the band.
  clog: { bpm: 94, echo: 1, chords: 'D D G D A D D G A D', name: 'The waterfall', lead: ['d5 - a4 - d5 - a4 -', 'd5 - e5 - f#5 - d5 -', 'a4 - b4 - d5 d5 e5 -', 'f#5 - d5 e5 d5 - a4 -', 'b4 d5 e5 - f#5 e5 d5 -'] },
  other: { bpm: 108, chords: 'D D D A D G A D D D D A D G Bm D D A G D D Bm A D G D A D D G A D', name: 'Nine Hundred Miles the Other Way', lead: [
    'd5 - b4 a4 d5 - e5 -', "f#5 - e5' d5 b4 - a4 -", "d5 - b4 a4 d5 - e5' f#5", 'a5 - f#5 - e5 - - -', "a5 - b5 a5' f#5 - e5 -", "d5 - e5' f#5 b4 - a4 -", "b4 - d5' e5 f#5 - e5 -", 'd5 - - - d5 - . .',
    'd5 - b4 a4 d5 - e5 -', "f#5 - e5' d5 b4 - a4 -", 'd5 - b4 a4 d5 - f#5 a5', 'b5 - a5 - e5 - - -', "a5 - b5 a5' f#5 - e5 -", "d5 - e5' f#5 b4 - d5 -", "a4 b4 d5 - f#5 e5' d5 -", 'd5 - - - d5 - . .',
    "a5 - f#5 a5' g#5 - e5 -", "f#5 - d5 f#5' e5 - - -", "b5 - a5 g#5' a5 - f#5 -", 'e5 - f#5 - d5 - - -', "a5 - f#5 a5' g#5 - e5 -", "f#5 - a5 - b5 - d6 -", "a5 f#5' e5 d5' b4 - e5 -", 'd5 - a4 - d5 - . .',
    'b5 - b5 a5 f#5 - a5 -', "b5 - d6 b5' a5 - f#5 -", 'e5 - f#5 - a5 - e5 -', 'f#5 - - - d5 - - -', "d5 - b4 a4' d5 - e5 f#5", "a5 - b5 a5' f#5 - d5 -", "e5 f#5' e5 d5 b4 - e5 -", 'd5 a4 d5 - d5 - . .'] }
};
function jam(id, onEnd) {
  const s = TUNES[id], st = 30 / s.bpm, raw = s.lead.join(' ').split(/\s+/), notes = []; let last = -9;
  const put = (tok, i, len, auto) => { const n = tok.replace("'", ''), t = i * st, soft = tok.endsWith("'") || (easy() && !auto && t - last < .5); if (!auto && !soft) last = t; notes.push({ t, lane: LANES[n], f: Snd.hz(n), len: len * st, auto: auto || soft, call: auto }); };
  raw.forEach((tok, i) => { if (tok === '-' || tok === '.') return; let len = 1; while (raw[i + len] === '-') len++; if (s.echo) { const bar = i / 8 | 0; put(tok, bar * 16 + i % 8, len, true); put(tok, bar * 16 + 8 + i % 8, len, false); } else put(tok, i, len, false); });
  notes.sort((a, b) => a.t - b.t); const total = notes.filter(n => !n.auto).length;
  startMini({ k: 'jam', id, s, st, notes, t: -8 * st, i: -8, end: raw.length * (s.echo ? 2 : 1) * st + .6, hit: 0, perfect: 0, miss: 0, total, combo: 0, top: 0, crowd: .5, down: [0, 0, 0, 0], word: '', wordT: 0, fin: onEnd }, ''); note(s.echo ? 'Listen first, then stomp it back' : 'Play!');
}
MINI.jam = {
  label: '', taps: 1, notint: 1, win: () => easy() ? .19 : .14,
  act() {}, // Space does nothing here, the arrows are the instrument
  key(l) {
    const c = C; c.down[l] = .14; const n = c.notes.find(q => !q.auto && !q.done && q.lane === l && Math.abs(q.t - c.t) < this.win()); if (!n) { Snd.sfx('mute'); return; }
    const off = Math.abs(n.t - c.t); n.done = 1; n.good = 1; c.hit++; c.combo++; c.top = Math.max(c.top, c.combo); if (off < .06) c.perfect++; c.word = off < .06 ? 'Perfect' : 'Good'; c.wordT = .4; c.crowd = Math.min(1, c.crowd + .018); this.pluck(n, c.id === 'clog'); const [x, , w, hy] = this.box(); puff(x + (l + .5) * w, hy, 5, LCOL[l]);
  },
  pluck(n, stomp) { if (stomp) Snd.sfx('stomp', n.f); else Snd.sfx('banjo', n.f, n.len); },
  tap(x) { const [bx, , w] = this.box(); this.key(clamp(Math.floor((x - bx) / w), 0, 3)); },
  box() { const touch = document.body.classList.contains('touch'), w = touch ? Math.min(58, VW / 4.3) : 30; return [(VW - w * 4) / 2 | 0, 0, w, VH - (touch ? 62 : 40)]; },
  step(dt) {
    const c = C; c.t += dt; c.wordT -= dt; for (let i = 0; i < 4; i++) c.down[i] -= dt; const now = Snd.ctx && Snd.ctx.state === 'running' ? Snd.ctx.currentTime : 0;
    while (c.i * c.st < c.t + .12) { const when = now + Math.max(0, c.i * c.st - c.t); if (now) { if (c.i < 0) { if (c.i % 2 === 0) Snd.hiss(when, .05, .3, 2600, 2); } else if (c.t < c.end - 1) { const ch = c.s.chords.split(' '); Snd.back({ style: 'jam', drone: 146.8 }, ch[(c.i / 8 | 0) % ch.length], c.i % 8, 8, when, c.st); } } c.i++; }
    for (const n of c.notes) { if (n.done) continue; if (n.auto) { if (n.t <= c.t) { n.done = 1; if (now) Snd.tone(n.f, now, n.len * .9, 'sawtooth', n.call ? .13 : .07, { at: .02, vib: n.len > .4, lp: 2600, fx: 1 }); } } else if (c.t - n.t > this.win()) { n.done = 1; c.miss++; c.combo = 0; c.crowd = Math.max(.05, c.crowd - .03); c.word = 'Missed'; c.wordT = .4; } }
    if (c.s.echo && c.t > 0) { const mine = (c.t / c.st / 8 | 0) % 2; note(mine ? 'Your turn!' : 'Listen...'); } else if (c.t > 2) note(c.combo > 7 ? `${c.combo} in a row` : '');
    if (c.t > c.end) { const score = Math.round(c.hit / c.total * 100), f = c.fin; record('jam-' + c.id, score, false); Snd.sfx('win'); endMini(() => f(score, c.top)); }
  },
  over(g) { this.lanes(g); },
  lanes(g) {
    const c = C, [x, , w, hy] = this.box(), sp = 92; g.globalAlpha = VW < w * 4 + 60 ? .5 : .78; // on a phone the lanes cover the stage, so let it show through
    R(g, x - 4, 0, w * 4 + 8, VH, '#1c1626'); g.globalAlpha = 1;
    for (let i = 0; i < 4; i++) { R(g, x + i * w, 0, 1, VH, '#4a3f5a'); arrow(g, x + (i + .5) * w, hy, i, c.down[i] > 0 ? '#ffffff' : '#7a6f8a', 1); } R(g, x + 4 * w, 0, 1, VH, '#4a3f5a');
    for (const n of c.notes) { if (n.done || (n.auto && !n.call)) continue; const y = hy - (n.t - c.t) * sp; if (y < -12 || y > VH + 12) continue; arrow(g, x + (n.lane + .5) * w, y, n.lane, n.call ? '#a8c8e8' : LCOL[n.lane], n.call ? 1 : 0); }
    if (c.wordT > 0) { const col = { Perfect: '#ffd84a', Good: '#7fd08a', Missed: '#e8504a' }[c.word]; R(g, x - 2, hy + 14, w * 4 + 4, 3, col); }
  },
  draw(g) { if (C.id === 'clog') return false; stageScene(g); this.lanes(g); return true; }
};
const ARROWS = {};
function arrow(g, x, y, d, col, hollow) { // d: 0 left 1 down 2 up 3 right. Painted once, then reused
  const im = ARROWS[d + col + hollow] || (ARROWS[d + col + hollow] = arrowArt(d, col, hollow)); g.drawImage(im, (x | 0) - 9, (y | 0) - 9);
}
function arrowArt(d, col, hollow) {
  const m = mk(19, 19), px = (a, b, c) => { const [u, v] = d === 0 ? [a, b] : d === 3 ? [-a, b] : d === 2 ? [b, a] : [b, -a]; R(m.g, 9 + u, 9 + v, 1, 1, c); };
  for (let a = -8; a <= 7; a++) for (let b = -8; b <= 8; b++) { const head = a < 0 && Math.abs(b) <= a + 8, shaft = a >= 0 && Math.abs(b) <= 3; if (!head && !shaft) continue; const edge = a === -8 || a === 7 || (head && (Math.abs(b) >= a + 7 || (a === -1 && Math.abs(b) > 3))) || (shaft && Math.abs(b) === 3); px(a, b, edge ? (hollow ? col : '#1c1626') : hollow ? '#2b2233' : col); }
  return m;
}
function stageScene(g) {
  const c = C, h = VH * .42 | 0; ['#1b2050', '#262a62', '#3a3478', '#5a4488'].forEach((col, i) => R(g, 0, i * h / 4, VW, h / 4 + 1, col)); for (let i = 0; i < 40; i++) R(g, (i * 97) % VW, (i * 41) % h, 1, 1, i % 3 ? '#cfd6ff' : '#fff');
  if (A.tCourt) g.drawImage(A.tCourt, VW / 2 - 48 | 0, h - A.tCourt.height + 6 | 0); R(g, 0, h, VW, VH - h, '#96543f'); R(g, 0, h - 2, VW, 22, '#3a2417');
  for (let i = 0; i < VW / 9; i++) R(g, i * 9, 14 + Math.sin(i / (VW / 9) * 9.4) * 5 + Math.sin(clock * 2 + i) * .6, 3, 3, (clock * 3 + i | 0) % 4 ? '#ffd98a' : '#fff6d8');
  R(g, 0, h + 10, VW, 6, '#b98652'); R(g, 0, h + 16, VW, 20, '#7a5234'); for (let x = 0; x < VW; x += 8) R(g, x, h + 16, 1, 20, '#5b3a24');
  const beat = Math.abs(Math.sin(c.t / c.st * Math.PI / 4)) * 3 | 0, who = [[.1, A.fiddler, 0], [.24, A.alton, 1], [.76, A.halvard, 0], [.9, A.arne, 0]]; for (const [u, sh, me] of who) { const x = VW * u | 0, y = h + 12 - (me && c.combo > 3 ? beat : 0); sprite(g, sh, x, y, 0, me ? 0 : (clock * 4 + u * 9) % 4); if (me) { g.save(); g.translate(x - 8, y - 3); g.rotate(-.42); g.drawImage(A.banjo, 0, -6); g.restore(); } else if (sh === A.fiddler) { R(g, x - 8, y - 13, 9, 3, '#a8733f'); R(g, x - 9 + Math.sin(clock * 12) * 4, y - 16, 1, 9, '#f6efe0'); } }
  for (let r = 0; r < 4; r++) for (let i = 0; i < VW / 18 + 1; i++) { const k = i * 7 + r * 3, x = i * 18 + r % 2 * 9, y = h + 62 + r * 24, up = c.crowd > .35 + (k % 5) * .1 ? Math.abs(Math.sin(clock * 7 + k)) * 5 : 0; if (y - 26 < VH) sprite(g, A.folk[k % 9], x, y - up, 3, 0); }
}

// ---------- timed rides and the paper route, played on the town map ----------
let ride = null;
const RIDES = {
  loop: { limit: 180, key: 'best', done: () => P.x < 30 * T && P.y > 98 * T },
  single: {
    limit: 150, start(r) { r.i = 0; r.pts = [...SINGLE, ...SINGLE.slice(0, -1).reverse()]; }, // out and back
    step(r) { const q = r.pts[r.i]; if (q && dist(P.x, P.y, q[0] * T + 8, q[1] * T + 8) < 24) { r.i++; Snd.sfx('bell', 600 + r.i % 19 * 40); } }, done: r => r.i >= r.pts.length, goal: r => r.pts[r.i],
    draw(r, g, cx, cy, L) { for (let i = r.i; i < Math.min(r.pts.length, r.i + 4); i++) { const [x, y] = r.pts[i]; L.push({ y: y * T + 14, d: () => { g.globalAlpha = i === r.i ? 1 : .5; g.drawImage(A.gateFlag[i === r.i ? 1 : 0], x * T + 4 - cx | 0, y * T - 12 - cy | 0); g.globalAlpha = 1; } }); } }
  },
  papers: {
    limit: 240, start(r) { r.left = PORCHES.map((_, i) => i); r.n = 12; r.air = []; note('8 porches to go'); }, near: r => r.left.map(i => [dist(P.x, P.y - 6, PORCHES[i][0] * T, PORCHES[i][1] * T), i]).sort((a, b) => a[0] - b[0])[0],
    act(r) {
      if (r.wait > 0 || !r.n) return; r.wait = .22; r.n--; const q = this.near(r), hit = q && q[0] < 66; Snd.sfx('swing'); const to = hit ? [PORCHES[q[1]][0] * T, PORCHES[q[1]][1] * T - 2] : [P.x + DX[P.dir] * 52, P.y + DY[P.dir] * 52]; r.air.push({ x0: P.x, y0: P.y - 14, x1: to[0], y1: to[1], t: 0, i: hit ? q[1] : -1 }); if (hit) r.left = r.left.filter(i => i !== q[1]); note(r.left.length ? `${r.left.length} to go, ${r.n} papers` : '');
    },
    step(r, dt) { r.wait -= dt; for (const a of r.air) { if (a.t < 1 && (a.t += dt * 3.2) >= 1) { Snd.sfx(a.i < 0 ? 'wrong' : 'pick'); if (a.i < 0) toast('Into the flower bed'); else puff(a.x1, a.y1, 6, '#fff'); } } if (r.left.length > r.n && !r.air.some(a => a.t < 1)) return 'Out of papers. Dagny has more.'; },
    done: r => !r.left.length && r.air.every(a => a.t >= 1), goal: r => { const q = RIDES.papers.near(r); return q && PORCHES[q[1]]; },
    draw(r, g, cx, cy, L) { for (const i of r.left) { const [x, y] = PORCHES[i], b = Math.sin(clock * 5 + i) * 2; L.push({ y: 9998, d: () => { E(g, x * T - cx, y * T - cy - 26 + b, 9, 7, '#2a1c2a'); E(g, x * T - cx, y * T - cy - 26 + b, 8, 6, '#ffd84a'); g.drawImage(A.paper, x * T - cx - 6 | 0, y * T - cy - 30 + b | 0); } }); } for (const a of r.air) { const k = Math.min(1, a.t), px = a.x0 + (a.x1 - a.x0) * k, py = a.y0 + (a.y1 - a.y0) * k - Math.sin(k * 3.14) * 20; L.push({ y: a.t < 1 ? 9999 : a.y1 + 1, d: () => g.drawImage(A.paper, px - cx - 6 | 0, py - cy - 4 | 0) }); } }
  }
};
function startRide(k, onEnd) { ride = { k, t: S.time, end: onEnd }; P.bike = true; const q = RIDES[k]; if (q.start) q.start(ride); Snd.sfx('ring'); toast('Go!'); hud(); }
function stopRide(msg) { ride = null; note(''); bossBar(); lastLabel = '-'; $('place').classList.remove('on'); if (msg) toast(msg, 3400); }
function rideStep(dt) {
  if (!ride) return; const r = ride, q = RIDES[r.k], t = S.time - r.t; if (S.map !== 'town') return stopRide('Ride over. Try again any time.'); if (!P.bike) return stopRide(q.quit || 'You hopped off, so the clock stops. Try again any time.');
  if (r.k !== 'parade') { $('place').textContent = t.toFixed(1) + ' s'; $('place').classList.add('on'); } const bad = q.step && q.step(r, dt); if (!ride) return; if (bad) return stopRide(bad); if (q.limit && t > q.limit) return stopRide('That took a while. Try again any time.');
  if (q.done(r)) { const first = q.key ? (S.best ? t < S.best : true) : r.k === 'parade' || record(r.k, t), f = r.end; if (q.key && first) S.best = t; stopRide(); Snd.sfx('win'); if (f) run2(() => f(t, first)); else toast(`${t.toFixed(1)} seconds${first ? ', a new best!' : ''}`, 4000); }
}
function ringBell() { // geese do not care for the bell
  if (P.bell > clock) return; P.bell = clock + .3; Snd.sfx('ring'); if (ride && RIDES[ride.k].bell) { RIDES[ride.k].bell(ride); return; }
  for (const c of crit) if (c.k === 'goose' && !c.gone && dist(c.x, c.y, P.x, P.y) < 78) { const a = Math.atan2(c.y - P.y, c.x - P.x); c.vx = Math.cos(a) * 140; c.vy = Math.sin(a) * 140; c.st = .8; }
}
