'use strict';
// bosses.js: the animal stand-offs. Nobody gets hurt. Somebody just loses the argument.
// A boss is a set of states. step() runs the current one, draw() says which picture to show.
const bossBar = () => { const b = B || (C && C.max ? C : null) || (ride && ride.max ? ride : null); $('boss').hidden = !b; if (b) { $('bname').textContent = b.name; $('bfill').style.width = clamp(b.hp / b.max * 100, 0, 100) + '%'; } };
const face = (b, x) => { b.right = x > b.x; };
const aim = (b, a, sp, o = {}) => proj.push({ x: b.x, y: b.y - 16, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 3, ...o }), toP = b => Math.atan2(P.y - 9 - (b.y - 16), P.x - b.x);
const low = b => b.hp < b.max * .55, pace = () => easy() ? .78 : 1;
function drift(b, vx, vy, dt) { const x = b.x + vx * dt, y = b.y + vy * dt; b.x = clamp(x, b.r[0] + 14, b.r[2] - 14); b.y = clamp(y, b.r[1] + 20, b.r[3] - 2); return b.x !== x || b.y !== y; }
function wound(b, n) { b.hp -= n; b.flash = .12; Snd.sfx('hit'); puff(b.x, b.y - 16, 8); bossBar(); if (b.hp <= 0) { const d = BOSS[b.type]; if (!(d.down && d.down(b))) beaten(b); } }
// Does this swing land on b? n is what it costs them, and 0 means it glances off.
function strike(b, n) {
  if (!(P.swing > 0) || P.hits.has(b) || !swingHit(b.x, b.y - 14, b.size || 14)) return false;
  P.hits.add(b); if (n) { wound(b, n); return true; } Snd.sfx('clonk'); P.kx = -DX[P.dir] * 110; P.ky = -DY[P.dir] * 110; return false;
}
function beaten(b) { B = null; proj = []; rings = []; bossBar(); P.inv = 2; P.sip = 0; Snd.play(''); Snd.sfx('win'); run(async () => { await wait(700); await b.win(b); refresh(); save(1); }); }
function boss(type, onWin, lost = 0, k = 0) {
  const d = BOSS[type], hp = Math.round(d.hp * (easy() ? .6 : 1)), px = v => v * T;
  B = { type, name: d.name, hp, max: hp, x: px(d.at[0]), y: px(d.at[1]), st: 'intro', t: 1, r: d.r.map(px), n: 0, k, win: onWin, lost, tip: d.tip, start: d.from.map(px), exit: d.exit.map(px), size: d.size };
  [P.x, P.y] = B.start; P.bike = false; P.hits = new Set(); { const x = B.x - P.x, y = B.y - P.y; P.dir = Math.abs(x) > Math.abs(y) ? (x > 0 ? 2 : 1) : y > 0 ? 0 : 3; } proj = []; rings = []; if (d.init) d.init(B); bossBar(); Snd.play('boss'); hud();
}

// ---------- the goose ----------
// She has two fights in her: level 0 is Monday on College Drive, level 1 is Saturday on Water Street.
const GOOSE_PLAN = [[['charge', 'charge', 'honk'], ['charge', 'plume', 'charge', 'honk'], ['charge', 'fly', 'plume', 'charge', 'honk']], [['charge', 'plume', 'fly'], ['charge', 'fly', 'charge', 'plume', 'honk'], ['charge', 'plume', 'fly', 'charge', 'honk']]];
const goosePhase = b => b.hp > b.max * .66 ? 0 : b.hp > b.max * .33 ? 1 : 2;
function gooseStep(b, dt, lv) {
  b.t -= dt; b.flash = (b.flash || 0) - dt; if (b.fly) flyStep(b, dt);
  const d = dist(b.x, b.y, P.x, P.y), a = Math.atan2(P.y - b.y, P.x - b.x), ph = goosePhase(b), pc = pace() * (1 + lv * .07), to = (st, t) => { b.st = st; b.t = t; };
  const wind = first => { to('wind', (first ? .66 : lv ? .44 : .52) / pc); if (first) Snd.sfx('honk'); };
  if (b.st !== 'charge' && b.st !== 'dizzy') face(b, P.x);
  if (b.st === 'intro') { b.f = 0; if (b.t < 0) { to('walk', 1.2); Snd.sfx('honk'); } }
  else if (b.st === 'walk') {
    b.f = (clock * 5 | 0) % 2; drift(b, Math.cos(a) * 44 * pc, Math.sin(a) * 44 * pc, dt);
    if (strike(b, 1)) { if (B) { b.left = ph + 1; wind(1); } } // she does not care for that
    else if (d < 17) hurt(1, b.x, b.y);
    else if (b.t < 0) { const plan = GOOSE_PLAN[lv][ph], k = plan[b.n++ % plan.length]; if (k === 'charge') { b.left = ph + 1; b.fake = lv && ph && Math.random() < .5; wind(1); } else if (k === 'fly') { to('call', 2.1); flock(b, lv ? 3 : 5); Snd.sfx('honk'); } else to(k, .6 / pc); }
  }
  else if (b.st === 'wind') { b.f = 2; if (b.t > (lv ? .12 : .18)) b.a = a; if (b.t < 0) { if (b.fake) { b.fake = 0; to('feint', .34); } else to('charge', .85); } } // she picks her line a moment before she goes
  else if (b.st === 'feint') { b.f = 0; drift(b, -Math.cos(a) * 60, -Math.sin(a) * 60, dt); if (b.t < 0) wind(0); }
  else if (b.st === 'charge') {
    b.f = 3; b.right = Math.cos(b.a) > 0; const s = (222 + ph * (lv ? 16 : 10)) * pc, wall = drift(b, Math.cos(b.a) * s, Math.sin(b.a) * s, dt); if (d < 18) hurt(2, b.x, b.y);
    if (wall || b.t < 0) { if (wall) { shake = .15; Snd.sfx('clonk'); } if (--b.left > 0) wind(0); else { to('dizzy', wall ? 1.75 : 1.3); b.h = 0; } }
  }
  else if (b.st === 'dizzy') { b.f = 4; if (strike(b, 2) && ++b.h >= 3 && B) to('flap', .42 / pc); else if (b.t < 0) to('walk', 1 + Math.random() * .5); }
  else if (b.st === 'flap') { b.f = (clock * 14 | 0) % 2 ? 3 : 2; if (b.t < 0) { Snd.sfx('honk'); rings.push({ x: b.x, y: b.y - 6, r: 8, max: 54, sp: 150 * pc }); to('walk', 1.1); } } // three hits is plenty, back off
  else if (b.st === 'honk') { b.f = 2; if (b.t < 0) { Snd.sfx('honk'); rings.push({ x: b.x, y: b.y - 6, r: 8, max: 96, sp: 112 * pc }); if (ph > 1 && !b.twice) { b.twice = 1; b.t = .5; } else { b.twice = 0; to('dizzy', .8); b.h = 1; } } }
  else if (b.st === 'plume') { b.f = 3; if (b.t < 0) { const n = ph > 1 ? 3 : 2; for (let i = -n; i <= n; i++) aim(b, toP(b) + i * .27, 128 * pc, { img: 'feather' }); Snd.sfx('swing'); to('walk', 1.25); } }
  else if (b.st === 'call') { b.f = (clock * 4 | 0) % 2 ? 2 : 0; if (b.t < 0) to('walk', .8); }
}
// A feather knocked back at her tickles
function gooseShot(b) { if (b.st === 'charge') return; b.st = 'dizzy'; b.t = .9; b.h = 1; wound(b, 2); }
// Her friends fly through in rows. The shadows come first, and at least one row is always clear.
function flock(b, n) { const safe = Math.random() * n | 0; b.fly = { n, h: (b.r[3] - b.r[1]) / n, safe: easy() ? [safe, (safe + 1) % n] : [safe], dir: Math.random() < .5 ? 1 : -1, t: easy() ? -1.3 : -.95, x: -999 }; }
function flyStep(b, dt) {
  const f = b.fly, sp = 300 * pace(); f.t += dt; if (f.t < 0) return; f.x = f.dir > 0 ? b.r[0] - 30 + f.t * sp : b.r[2] + 30 - f.t * sp;
  const lane = clamp((P.y - 4 - b.r[1]) / f.h | 0, 0, f.n - 1); if (!f.safe.includes(lane)) for (const k of [0, 44]) if (Math.abs(P.x - f.x + f.dir * k) < 14) hurt(1, f.x - f.dir * k, P.y);
  if (f.t * sp > b.r[2] - b.r[0] + 110) b.fly = null;
}
function flyDraw(b, g, cx, cy, L) {
  const f = b.fly; if (!f) return; const x0 = b.r[0] - cx, w = b.r[2] - b.r[0];
  for (let i = 0; i < f.n; i++) {
    if (f.safe.includes(i)) continue; const y = b.r[1] + (i + .5) * f.h, sy = y - cy;
    if (f.t < 0) L.push({ y: -1, d: () => { g.globalAlpha = .16 + .12 * Math.sin(clock * 16); R(g, x0, sy - f.h / 2 + 2, w, f.h - 4, '#1c1626'); g.globalAlpha = .7; for (let k = 0; k < 6; k++) { const q = ((clock * 130 + k * w / 6) % w), x = f.dir > 0 ? x0 + q : x0 + w - q; for (let j = -4; j <= 4; j++) R(g, x - f.dir * Math.abs(j), sy + j, 2, 1, '#ffd84a'); } g.globalAlpha = 1; } });
    else for (const k of [0, 44]) L.push({ y: y + 40, d: () => { const x = f.x - f.dir * k - cx, im = (f.dir > 0 ? A.gooseR : A.goose)[3]; R(g, x - 9, sy + 2, 18, 3, 'rgba(20,16,30,.3)'); g.drawImage(im, x - 20 | 0, sy - 34 + (Math.sin(clock * 20 + k) * 2) | 0); } });
  }
}

// ---------- the billy goats ----------
const BRUSE = [{ name: 'Little Bruse', hp: 8, wind: .52, sp: 250, dmg: 1, size: 11 }, { name: 'Middle Bruse', hp: 12, wind: .6, sp: 240, dmg: 1, size: 14 }, { name: 'Big Bruse', hp: 18, wind: .68, sp: 250, dmg: 2, size: 17 }];
const HAY = [[16.5, 5], [16.5, 12.6], [32.5, 5], [32.5, 12.6]].map(p => p.map(v => v * T));

const BOSS = {
  goose: { name: 'The goose on College Drive', hp: 26, at: [47.5, 38], from: [47.5, 40.6], r: [40, 33, 57, 41.4], size: 14, exit: [47.5, 46.8], tip: 'She lowers her head before she charges. Step sideways, count her charges, then swing while she is dizzy. After three hits, get out of there.', step(b, dt) { gooseStep(b, dt, 0); }, shot: gooseShot, draw: b => [b.right ? A.gooseR : A.goose, b.f || 0], extra: flyDraw },
  rematch: { name: 'The goose, again', hp: 34, at: [96, 65], from: [88, 65.5], r: [84, 61.8, 101, 67.2], size: 14, exit: [80, 65], tip: 'She fakes now. Wait for the real charge. When her friends fly over, stand in the row without shadows, and swing her own feathers back at her.', step(b, dt) { gooseStep(b, dt, 1); }, shot: gooseShot, draw: b => [b.right ? A.gooseR : A.goose, b.f || 0], extra: flyDraw },
  raccoon: {
    name: 'The gallery raccoon', hp: 26, at: [17.5, 6], from: [22.5, 11.6], r: [15, 3, 30, 12], size: 13, exit: [22.5, 20], tip: 'He throws apples from the pedestals. Swing to send one back, then get him while he is down. Once he is annoyed he bats them right back at you, so keep the rally going.',
    init(b) { b.p = 0; this.sit(b); }, sit(b) { const p = M().pads[b.p]; b.x = p[0] * T + 8; b.y = p[1] * T + 4; b.up = 1; }, hop(b, p) { b.st = 'hop'; b.t = .5; b.sx = b.x; b.sy = b.y; b.p = p; b.up = 0; },
    step(b, dt) {
      b.t -= dt; b.flash = (b.flash || 0) - dt; const pads = M().pads, other = () => (b.p + 1 + (Math.random() * 3 | 0)) % 4; if (b.st !== 'hop' && b.st !== 'dash') face(b, P.x);
      if (b.st === 'intro') { b.f = 0; if (b.t < 0) { b.st = 'perch'; b.t = .7; b.n = 0; } }
      else if (b.st === 'perch') {
        b.f = b.t < .3 ? 3 : 0; if (b.t >= 0) return; const a = toP(b), k = low(b) ? 1 : 0; for (let i = -k; i <= k; i++) aim(b, a + i * .32, (130 + k * 14) * pace(), { img: 'apple' }); Snd.sfx('swing'); b.vol = 0; b.t = (low(b) ? .85 : .98) / pace();
        if (++b.n >= 3) { b.n = 0; const dash = low(b) && Math.random() < .65; this.hop(b, other()); if (dash) { b.st = 'dash'; b.t = 1.3; b.a = Math.atan2(P.y - b.y, P.x - b.x); } }
      }
      else if (b.st === 'hop') { b.f = 1 + (clock * 9 | 0) % 2; const k = 1 - Math.max(0, b.t) / .5, p = pads[b.p]; b.x = b.sx + (p[0] * T + 8 - b.sx) * k; b.y = b.sy + (p[1] * T + 4 - b.sy) * k; b.z = Math.sin(k * 3.14) * 26; b.right = p[0] * T > b.sx; if (b.t < 0) { b.z = 0; this.sit(b); b.st = 'perch'; b.t = .7; } }
      else if (b.st === 'dash') { b.f = 1 + (clock * 12 | 0) % 2; const w = drift(b, Math.cos(b.a) * 184 * pace(), Math.sin(b.a) * 184 * pace(), dt); b.right = Math.cos(b.a) > 0; if (w) b.a = Math.atan2(P.y - b.y, P.x - b.x); if (dist(b.x, b.y, P.x, P.y) < 16) hurt(1, b.x, b.y); if (strike(b, 1)) { b.st = 'down'; b.t = 1.2; b.h = 0; } else if (b.t < 0) this.hop(b, b.p); }
      else if (b.st === 'down') { b.f = 4; if (strike(b, 2)) b.h++; if (b.t < 0 || b.h >= 3) this.hop(b, (b.p + 1) % 4); }
    },
    shot(b) {
      if (b.st !== 'perch' && b.st !== 'hop') return; const most = easy() || !low(b) ? 0 : b.hp > b.max * .25 ? 1 : 2;
      if (b.st === 'perch' && b.vol < most) { b.vol++; b.t = 1.5; Snd.sfx('hit'); puff(b.x, b.y - 18, 4); aim(b, toP(b), (138 + b.vol * 24) * pace(), { img: 'apple' }); return; }
      b.st = 'down'; b.t = easy() ? 3.2 : 2.4; b.up = 0; b.z = 0; b.h = 0; b.y = Math.min(b.r[3] - 8, b.y + 20); shake = .2; wound(b, 1);
    }, draw: b => [b.right ? A.racR : A.rac, b.f || 0]
  },
  bats: {
    name: 'The bats in the organ loft', hp: 24, at: [30.5, 7], from: [30.5, 14], r: [22, 5, 39, 15], size: 10, exit: [30.5, 32], tip: 'Play the pedals as they light up. The blast knocks the bats to the floor for a moment. When one flashes, it is about to dive, and a good swing stops it.',
    init(b) { const n = easy() ? 2 : 4; b.bats = Array.from({ length: 6 }, (_, i) => ({ a: i * 1.05, x: b.x, y: b.y, hp: n, down: 0 })); b.hp = b.max = n * 6; this.score(b); },
    // the closer they are to leaving, the longer the tune and the busier the bats
    part: b => b.hp > b.max * .66 ? 0 : b.hp > b.max * .33 ? 1 : 2, most: () => easy() ? 2 : 1, // hits one bat takes per blast
    score(b) { const n = this.part(b) + 1, seq = []; while (seq.length < n) { const c = Math.random() * 3 | 0; if (c !== seq[seq.length - 1] && (seq.length || c !== b.was)) seq.push(c); } b.seq = seq; b.i = 0; this.light(b, seq[0]); },
    light(b, c) { b.lit = c; for (const t of M().things) if (t.k === 'pedal' && t.c === c) t.on = false; }, // already standing on it counts
    pedal(b, c) {
      if (b.st === 'intro' || b.st === 'stun') return; if (c !== b.lit) { Snd.sfx('wrong'); if (b.i) toast('Sour note. Start the tune again.'); b.i = 0; this.light(b, b.seq[0]); b.next = Math.min(b.next, .2); return; }
      Snd.sfx('organ', [196, 262, 330][c]); b.gust = .5; b.i++; if (b.i < b.seq.length) { this.light(b, b.seq[b.i]); return; }
      b.lit = -1; b.was = c; b.st = 'stun'; b.t = easy() ? 3.4 : 2.2; shake = .3; Snd.sfx('boom'); const spots = []; for (const w of b.bats) { let q, n = 0; do q = [b.r[0] + 24 + Math.random() * (b.r[2] - b.r[0] - 48), b.r[1] + 50 + Math.random() * (b.r[3] - b.r[1] - 62)]; while (n++ < 40 && spots.some(s => dist(...s, ...q) < 46)); spots.push(q); w.gx = q[0]; w.gy = q[1]; w.h = 0; w.dive = w.mark = 0; }
    },
    smack(b, w) { w.hp--; b.hp--; Snd.sfx('hit'); puff(w.x, w.y); bossBar(); if (w.hp > 0) return; w.gone = 1; fxs.push({ x: w.x, y: w.y, vx: 60, vy: -120, t: .8, c: '#4d3b45', s: 6, gv: 0 }); b.bats = b.bats.filter(q => !q.gone); if (!b.bats.length) { b.hp = 0; beaten(b); } else if (b.i === 0 && b.st !== 'stun') this.score(b); },
    step(b, dt) {
      b.t -= dt; b.gust = (b.gust || 0) - dt; b.next = (b.next == null ? 1.4 : b.next) - dt; const n = b.bats.length, part = this.part(b), cx = 30.5 * T + Math.sin(clock * .8) * 62, cy = 8.4 * T + Math.cos(clock * 1.1) * 20, r = 22 + n * 1.5, hit = (w, s) => P.swing > 0 && !P.hits.has(w) && swingHit(w.x, w.y, s);
      if (b.st === 'intro' && b.t < 0) { b.st = 'fly'; this.light(b, b.lit); }
      if (b.st === 'stun') {
        for (const w of [...b.bats]) { w.x += (w.gx - w.x) * dt * 7; w.y += (w.gy - w.y) * dt * 7; if (w.h < this.most() && hit(w, 7)) { P.hits.add(w); w.h++; this.smack(b, w); if (!B) return; } }
        if (b.t < 0) { b.st = 'fly'; b.next = 1; this.score(b); } b.x = b.bats[0].x; b.y = b.bats[0].y + 16; return;
      }
      if (b.st === 'fly' && b.next < 0) { const free = b.bats.filter(w => !w.dive && !w.mark && !w.down), k = part && !easy() ? 2 : 1; for (let i = 0; i < k && free.length; i++) { const w = free.splice(Math.random() * free.length | 0, 1)[0]; w.mark = .52 / pace() + i * .34; } Snd.sfx('squeak'); b.next = [1.15, 1.45, 1.3][part] / pace(); }
      for (const w of [...b.bats]) {
        if (w.down > 0) { w.down -= dt; if (hit(w, 7)) { P.hits.add(w); this.smack(b, w); if (!B) return; w.down = Math.min(w.down, .15); } continue; }
        if (w.dive) { w.dive -= dt; w.x += w.vx * dt; w.y += w.vy * dt; if (hit(w, 8)) { P.hits.add(w); this.smack(b, w); if (!B) return; w.dive = 0; w.down = 1; continue; } if (w.dive <= 0) w.dive = 0; }
        else { w.a += dt * 2.5 * pace(); w.x += (cx + Math.cos(w.a) * r * 1.8 - w.x) * Math.min(1, dt * 5); w.y += (cy + Math.sin(w.a) * r * .8 - w.y) * Math.min(1, dt * 5); if (w.mark > 0 && (w.mark -= dt) <= 0) { const a = Math.atan2(P.y - 9 - w.y, P.x - w.x), s = 222 * pace(); w.mark = 0; w.vx = Math.cos(a) * s; w.vy = Math.sin(a) * s; w.dive = Math.min(1.1, (dist(w.x, w.y, P.x, P.y - 9) + 40) / s); Snd.sfx('squeak'); } }
        if (b.st !== 'intro' && dist(w.x, w.y, P.x, P.y - 9) < 11) hurt(1, w.x, w.y);
      }
      if (b.bats[0]) { b.x = b.bats[0].x; b.y = b.bats[0].y + 16; }
    },
    paint(b, g, cx, cy, L) {
      for (const w of b.bats) L.push({ y: 9000 + w.y, d: () => { const flat = b.st === 'stun' || w.down > 0, im = A.bat[(clock * (flat ? 4 : 10) + w.a | 0) % 2], x = w.x - 12 - cx | 0, y = w.y - 7 - cy | 0; R(g, w.x - 6 - cx, w.y + (flat ? 7 : 20) - cy, 12, 2, 'rgba(20,16,30,.25)'); g.drawImage(im, x, y); if (w.mark > 0 && (clock * 14 | 0) % 2) { g.globalCompositeOperation = 'lighter'; g.drawImage(im, x, y); g.drawImage(im, x, y); g.globalCompositeOperation = 'source-over'; R(g, w.x - 1 - cx, w.y - 20 - cy, 3, 6, '#ff5a4a'); R(g, w.x - 1 - cx, w.y - 12 - cy, 3, 2, '#ff5a4a'); } if (flat && !(w.h >= this.most())) for (let i = 0; i < w.hp; i++) R(g, w.x - 5 - cx + i * 4, w.y - 12 - cy, 3, 2, '#ffd84a'); } });
    }
  },
  turtle: {
    name: 'The snapping turtle', hp: 20, at: [94, 98], from: [86.5, 98.5], r: [83, 94, 99, 102.6], size: 20, exit: [80, 101], tip: 'The shell is too hard. Stand by a fence post and dodge the bite, so the turtle clamps down on the post instead. When it is annoyed, it snaps twice.',
    init(b) { b.posts = [[87, 96.5], [95, 96.5], [87, 101.5], [95, 101.5]].map(p => [p[0] * T, p[1] * T]); },
    step(b, dt) {
      b.t -= dt; b.flash = (b.flash || 0) - dt; const a = Math.atan2(P.y - b.y, P.x - b.x), d = dist(b.x, b.y, P.x, P.y); for (const p of b.posts) { const q = dist(P.x, P.y, p[0], p[1]); if (q < 10) { P.x = p[0] + (P.x - p[0]) / (q || 1) * 10; P.y = p[1] + (P.y - p[1]) / (q || 1) * 10; } }
      if (b.st === 'intro') { b.f = 0; if (b.t < 0) { b.st = 'crawl'; b.t = 2.4; } }
      else if (b.st === 'crawl') { face(b, P.x); b.f = (clock * 3 | 0) % 2; const s = (low(b) ? 36 : 26) * pace(); drift(b, Math.cos(a) * s, Math.sin(a) * s, dt); strike(b, 0); if (d < 74 && b.t < 1.6) { b.st = 'aim'; b.t = .8 / pace(); } else if (b.t < 0) { b.t = 2.2; if (low(b)) { b.st = 'stomp'; b.t = .7; } } }
      else if (b.st === 'aim') { b.f = 2; if (b.t > .22) { b.a = a; face(b, P.x); } strike(b, 0); if (b.t < 0) { b.st = 'lunge'; b.t = .24; Snd.sfx('clonk'); } }
      else if (b.st === 'lunge') { b.f = 3; drift(b, Math.cos(b.a) * 300, Math.sin(b.a) * 300, dt); const mx = b.x + Math.cos(b.a) * 26, my = b.y + Math.sin(b.a) * 20; if (dist(mx, my, P.x, P.y) < 17 || dist(b.x, b.y, P.x, P.y) < 20) hurt(2, b.x, b.y); const p = b.posts.find(q => dist(mx, my, q[0], q[1]) < 25); if (p) { b.st = 'latched'; b.t = easy() ? 4.2 : 2.9; b.h = b.again = 0; shake = .3; Snd.sfx('hit'); puff(p[0], p[1] - 10, 8, '#c08a50'); } else if (b.t < 0) { if (low(b) && !b.again) { b.again = 1; b.st = 'aim'; b.t = .5 / pace(); } else { b.again = 0; b.st = 'rest'; b.t = .9; } } }
      else if (b.st === 'latched') { b.f = 3; if (strike(b, 1)) b.h++; if (b.t < 0 || b.h >= 4) { b.st = low(b) ? 'stomp' : 'crawl'; b.t = low(b) ? .7 : 2; } }
      else if (b.st === 'rest') { b.f = 0; strike(b, 0); if (b.t < 0) { b.st = 'crawl'; b.t = 1.5; } }
      else if (b.st === 'stomp') { b.f = 2; if (b.t < 0) { Snd.sfx('splash'); shake = .25; for (let i = 0; i < 8; i++) aim(b, i * .785 + b.n * .4, 90 * pace(), { img: 'drop' }); b.n++; b.st = 'crawl'; b.t = 2; } }
    }, draw: b => [b.right ? A.turtleR : A.turtle, b.f || 0]
  },
  goats: {
    name: '', hp: 8, at: [24.5, 6], from: [24.5, 12], r: [15.5, 4, 33.5, 13.4], size: 12, exit: [24.5, 20.6], tip: 'One swing, right as he reaches you, so the paddle meets his horns. Swing early and he sees it coming. Or stand by the hay and step aside. No goat can pass up hay.',
    init(b) { this.enter(b, b.k); },
    enter(b, k) { const q = BRUSE[k]; Object.assign(b, { k, name: q.name, size: q.size, x: 24.5 * T, y: 5.4 * T, st: 'intro', t: 1.1, c: 0, tries: 0, flash: 0, mark: null }); b.hp = b.max = Math.round(q.hp * (easy() ? .6 : 1)); S.flags.goatk = k; bossBar(); },
    // each goat sends in the next one, as in the story
    down(b) {
      if (b.k === 2) return false; const k = b.k + 1; proj = []; rings = []; b.st = 'wait'; b.t = 9;
      run(async () => { Snd.sfx('bleat', k === 1 ? 1.3 : 1); await say('', k === 1 ? 'Little Bruse shakes himself off and looks over his shoulder. "Wait for my brother," the look says. "He\'s bigger."' : 'Middle Bruse sneezes, embarrassed, and steps aside. The bridge creaks. It creaks again. That is a lot of creaking for one goat.'); S.hp = Math.min(S.max, S.hp + 3); hud(); if (B) this.enter(B, k); Snd.sfx('bleat', k === 2 ? .7 : 1); }); return true;
    },
    step(b, dt) {
      const q = BRUSE[b.k], d = dist(b.x, b.y, P.x, P.y), a = Math.atan2(P.y - b.y, P.x - b.x), pc = pace(), to = (st, t) => { b.st = st; b.t = t; }; b.t -= dt; b.flash -= dt;
      if (P.swing > 0 && P.hits !== b.seen) { b.seen = P.hits; if (b.st === 'wind' || b.st === 'charge' || b.st === 'feint') b.tries++; } // only the first swing at a charge counts
      const wind = t => { to('wind', t / pc); b.tries = 0; };
      if (b.st !== 'charge' && b.st !== 'recoil') face(b, P.x);
      if (b.st === 'intro') { b.f = (clock * 6 | 0) % 2; drift(b, 0, 20, dt); if (b.t < 0) to('pace', .6); }
      else if (b.st === 'pace') { // trots off to get a good run at you, usually from the side with the most room
        if (!b.mark) { const here = b.x < P.x ? -1 : 1, room = v => v < 0 ? P.x - b.r[0] : b.r[2] - P.x, v = room(here) > 105 ? here : -here; b.mark = [clamp(P.x + v * (122 + Math.random() * 24), b.r[0] + 16, b.r[2] - 16), clamp(P.y + (Math.random() - .5) * 70, b.r[1] + 24, b.r[3] - 4)]; }
        const m = Math.atan2(b.mark[1] - b.y, b.mark[0] - b.x), far = dist(b.x, b.y, ...b.mark), s = Math.min(far * 8, (112 + b.k * 8) * pc); b.f = far > 4 ? (clock * 8 | 0) % 2 : 0; drift(b, Math.cos(m) * s, Math.sin(m) * s, dt); strike(b, 0);
        if (b.t < 0 && (far < 8 || b.t < -1.6)) { b.mark = null; b.c = 0; if (b.k === 2 && b.n++ % 3 === 2) to('stomp', .6 / pc); else { b.fake = b.k > 0 && Math.random() < (b.k === 1 ? .4 : .3); wind(q.wind); Snd.sfx('bleat', [1.5, 1.1, .75][b.k]); } }
      }
      else if (b.st === 'wind') { b.f = 2; if (b.t > .08) b.a = a; if (b.t < 0) { if (b.fake) { b.fake = 0; to('feint', .3); b.side = Math.random() < .5 ? 1 : -1; } else to('charge', 1.05); } }
      else if (b.st === 'feint') { b.f = 1; drift(b, -Math.sin(a) * 150 * b.side, Math.cos(a) * 150 * b.side, dt); if (b.t < 0) { const n = b.tries; wind(.36); b.tries = n; } }
      else if (b.st === 'charge') {
        b.f = 3; b.right = Math.cos(b.a) > 0; const s = (q.sp + b.c * 14) * pc, wall = drift(b, Math.cos(b.a) * s, Math.sin(b.a) * s, dt), good = P.swing > (easy() ? .04 : .12) && b.tries <= (easy() ? 3 : 1) && !P.hits.has(b) && swingHit(b.x, b.y - 10, 9 + b.k * 3), hay = HAY.find(h => dist(b.x, b.y, h[0], h[1]) < 24);
        if (good) { // clash
          P.hits.add(b); b.c++; Snd.sfx('clash'); shake = .22; puff((b.x + P.x) / 2, (b.y + P.y) / 2 - 12, 10, '#ffd84a'); P.kx = Math.cos(b.a) * 90; P.ky = Math.sin(b.a) * 90; P.inv = Math.max(P.inv, .25);
          if (b.c > b.k) { to('dizzy', easy() ? 2.9 : 2.2); b.h = 0; Snd.sfx('plate'); } else to('recoil', .36);
        } else if (d < 14 + b.k * 3) { hurt(q.dmg, b.x, b.y); b.c = 0; to('turn', .5); }
        else if (hay && d > 20 && b.t < .9) { to('munch', easy() ? 2.4 : 1.8); b.h = 0; b.c = 0; Snd.sfx('door'); puff(hay[0], hay[1] - 8, 10, '#f0d078'); }
        else if (wall || b.t < 0) { if (wall) shake = .1; b.c = 0; to('turn', .45); }
      }
      else if (b.st === 'recoil') { b.f = 2; drift(b, -Math.cos(b.a) * 260, -Math.sin(b.a) * 260, dt); if (b.t < 0) { wind(.42); Snd.sfx('clonk'); } }
      else if (b.st === 'turn') { b.f = 0; if (b.t < 0) to('pace', .5 + Math.random() * .5); }
      else if (b.st === 'dizzy' || b.st === 'munch') { b.f = b.st === 'dizzy' ? 4 : 2; const most = b.st === 'dizzy' ? 3 : 2; if (strike(b, 2)) { if (!B || b.st === 'wait') return; b.h++; } if (b.st !== 'intro' && (b.t < 0 || b.h >= most)) { b.h = 0; b.c = 0; to('pace', 1); } }
      else if (b.st === 'stomp') { b.f = (clock * 12 | 0) % 2 ? 2 : 0; if (b.t < 0) { shake = .25; Snd.sfx('boom'); rings.push({ x: b.x, y: b.y - 2, r: 10, max: 120, sp: 125 * pc }); to('pace', .9); } }
    },
    draw: b => [(b.right ? A.goatsR : A.goats)[b.k], b.f || 0],
    extra(b, g, cx, cy, L) {
      PEN.forEach((p, i) => { if (i === b.k) return; const im = A.goats[i][(clock * 2 + i | 0) % 5 ? 0 : 1], x = p[0] * T, y = p[1] * T; L.push({ y, d: () => g.drawImage(im, x - cx - im.width / 2 | 0, y - cy - im.height + 3 | 0) }); });
      if (b.st !== 'pace' && b.st !== 'turn') for (let i = 0; i <= b.k; i++) L.push({ y: 9999, d: () => { const x = b.x - cx - b.k * 4 + i * 8 - 3, y = b.y - cy + 5; R(g, x - 1, y - 1, 7, 5, '#2a1c2a'); R(g, x, y, 5, 3, i < b.c ? '#ffd84a' : '#6a5a6a'); } });
    }
  }
};
// Draws the current boss, plus whatever comes with it
function drawBoss(g, cx, cy, L) {
  const b = B, d = BOSS[b.type]; if (b.posts) b.posts.forEach(p => L.push({ y: p[1], d: () => g.drawImage(A.post, p[0] - 6 - cx | 0, p[1] - 24 - cy | 0) })); if (d.extra) d.extra(b, g, cx, cy, L); if (d.paint) { d.paint(b, g, cx, cy, L); return; }
  L.push({ y: b.y + (b.up ? 20 : 0), d: () => {
    const [sh, f] = d.draw(b), im = sh[f], tell = b.st === 'wind' || b.st === 'aim', x = b.x - cx - im.width / 2 | 0, y = b.y - cy - im.height + 3 - (b.up ? 12 : 0) - (b.z || 0) | 0; R(g, b.x - cx - im.width / 3, b.y - cy, im.width / 1.5, 3, 'rgba(20,16,30,.3)'); g.drawImage(im, x + (tell ? (clock * 30 | 0) % 2 : 0), y);
    if (b.flash > 0) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = .6; g.drawImage(im, x, y); g.drawImage(im, x, y); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    if (tell) { R(g, b.x - cx - 1, y - 10, 3, 6, '#ff5a4a'); R(g, b.x - cx - 1, y - 2, 3, 2, '#ff5a4a'); }
  } });
}
