'use strict';
// festival.js: the festival itself. Thursday night, Friday in Heritage Park and on the river, and Saturday's parade and stage.
// The events are on the real Nordic Fest schedule. What happens at them here is made up.

// ---------- Friday: Heritage Park ----------
const TASKS = ['mill', 'school', 'stabbur', 'smithy'], tasks = () => TASKS.filter(flag).length;
const taskAt = () => ['park', ...({ mill: [15, 22], school: [40, 26], stabbur: [18, 34], smithy: [31, 26] })[TASKS.find(t => !flag(t)) || 'mill']];
async function taskDone(id, lines) {
  S.flags[id] = 1; Snd.sfx('win'); hud(); await say('', lines); save(1); if (tasks() < 4) { toast(`${tasks()} of 4 done in Heritage Park`); return; }
  await wait(300); await say('Marit', ['That\'s everything! The wheel turns, the slates are up, the storehouse is mouse-free and we have a latch that latches.', 'Now I have forty children waiting for a story about three goats, and three goats who won\'t let anybody over the bridge.', 'You have a paddle and a reputation. Would you?']); setStep(26);
}
// Water runs from the millrace, trough by trough, for as long as the ends meet
const TURNS = { L: [[1, 2], [2, 4], [4, 8], [8, 1]], I: [[1, 4], [2, 8]] }; // open ends: 1 up, 2 right, 4 down, 8 left
function flow() {
  const m = MAPS.park, at = (i, j) => m.things.find(t => t.i === i && t.j === j), was = new Set(m.things.filter(t => t.wet)); m.things.forEach(t => { if (t.k === 'pipe' && !t.feed) t.wet = 0; });
  let i = 4, j = 0, from = 1, fresh = 0; m.wheelOn = false;
  for (;;) { const t = at(i, j), o = t && TURNS[t.shape][t.rot]; if (!t || t.wet || !o.includes(from)) return false; t.wet = 1; if (!was.has(t)) t.wetAt = clock + fresh++ * .09; const to = o[0] === from ? o[1] : o[0]; if (i === 0 && j === 2 && to === 8) { m.wheelAt = clock + fresh * .09; return m.wheelOn = true; } i += to === 2 ? 1 : to === 8 ? -1 : 0; j += to === 4 ? 1 : to === 1 ? -1 : 0; from = { 1: 4, 4: 1, 2: 8, 8: 2 }[to]; }
}
Object.assign(THING, {
  pipe: {
    label: 'Turn', off: t => t.feed || flag('mill') || S.step < 25, d(t, fx, fy) { const r = { x: t.x * T, y: t.y * T, w: 32, h: 32 }; return inside(P.x, P.y - 4, r) ? 0 : inside(fx, fy, r) ? 6 : 99; },
    async use(t) { if (t.fixed) { Snd.sfx('clonk'); toast('This one is stone, and bolted down.'); return; } t.rot = (t.rot + 1) % TURNS[t.shape].length; t.spin = 1; Snd.sfx('door'); if (!flow()) return; await wait(1500); await taskDone('mill', ['The water finds its way through. The wheel groans, thinks about it for a second, and starts to turn.', 'Inside, the millstones wake up. It sounds like a very slow argument.']); },
    step(t, dt) { if (t.spin > 0) t.spin = Math.max(0, t.spin - dt * 7); if (t.glow > 0) t.glow -= dt; },
    art(g, t, x, y) { const wet = t.feed || (t.wet && clock > t.wetAt), im = A.pipe[t.shape][t.fixed ? 1 : 0][wet ? 1 + (clock * 5 + (t.i || 0) | 0) % 2 : 0]; g.save(); g.translate(x + 16, y + 16); g.rotate((t.rot - (t.spin || 0)) * Math.PI / 2); g.drawImage(im, -16, -16); g.restore(); if ((aimAt && aimAt.t === t) || t.glow > 0) { g.strokeStyle = t.glow > 0 ? '#fff' : '#ffd84a'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, 28, 28); } }
  },
  wheel: { solid: true, art(g, t, x, y, L) { const on = M().wheelOn && clock > M().wheelAt; L.push({ y: (t.y + 3) * T - 2, d: () => { g.drawImage(A.wheel[on ? (clock * 8 | 0) % 4 : 0], x - 12, y + 3); if (on) for (let i = 0; i < 6; i++) { const q = (clock * 1.6 + i / 6) % 1; R(g, x + 22 - q * 16, y + 22 + q * 26, 2, 3, i % 2 ? '#e8f6fc' : '#a9d8f0'); } } }); } },
  nail: {
    label: 'Hang slate', off: t => !flag('slates') || flag('sl_' + t.id),
    async use(t) {
      const left = SLATE_ORDER.filter(k => !flag('sl_' + k)), pick = await ask('', `Which slate goes on ${SLATES[t.id].on}?`, [...left.map(k => SLATES[k].word), 'Not yet']); if (pick >= left.length) return;
      if (left[pick] !== t.id) { Snd.sfx('wrong'); await say('', `You hang ${SLATES[left[pick]].word} on ${SLATES[t.id].on}. ${SLATES[t.id].no}`); return; }
      S.flags['sl_' + t.id] = 1; Snd.sfx('pick'); await say('', `${SLATES[t.id].word} is ${SLATES[t.id].en}. ${SLATES[t.id].yes}`); const n = SLATE_ORDER.filter(k => flag('sl_' + k)).length; if (n < 6) toast(`${n} of 6 slates`); else await taskDone('school', 'Somewhere behind you, a teacher blows a whistle in triumph. All six slates are up. You are ready for the first grade.'); save(1);
    },
    art(g, t, x, y, L) { if (!flag('slates')) return; const up = flag('sl_' + t.id); L.push({ y: (t.y + 1) * T + 1, d: () => { g.drawImage(up ? A.slate : A.nail, x - 2, y - 4 + (up ? 0 : Math.round(Math.sin(clock * 3)))); } }); }
  },
  anvil: { solid: true, art(g, t, x, y, L) { L.push({ y: (t.y + 1) * T, d: () => g.drawImage(A.anvil, x - 4, y - 4) }); } },
  goats: {
    solid: () => !flag('goats'),
    art(g, t, x, y, L) { if (B && B.type === 'goats') return; const won = flag('goats'); [2, 1, 0].forEach(i => { const [px, py] = won ? PEN[i] : [[23.6, 17.2], [25.1, 16.5], [24.3, 15.7]][i], im = (won || i ? A.goats : A.goatsR)[i][(clock * 1.5 + i * 2 | 0) % 6 ? 0 : 1], X = px * T + (x - t.x * T), Y = py * T + (y - t.y * T); L.push({ y: py * T, d: () => { R(g, X - im.width / 3, Y - 1, im.width / 1.5, 3, 'rgba(20,16,30,.25)'); g.drawImage(im, X - im.width / 2 | 0, Y - im.height + 2 | 0); } }); }); }
  },
  order: { label: 'Order', c: t => [t.x * T + 16, t.y * T + 8, 22], async use() { if (P.fast > 0) { await say('Scooper', 'You still have one. It\'s running down your arm.'); return; } if (await ask('Scooper', ['What\'ll it be?', 'Back again! What\'ll it be?'][flag('cone') ? 1 : 0], ['One cone', 'Just looking']) !== 0) return; S.flags.cone = 1; S.hp = S.max; P.fast = 60; Snd.sfx('heal'); hud(); await say('', 'You ask for a small. It is the size of your head. You feel fast, and it isn\'t only the sugar. Eat it before it melts!'); } }
});
const PEN = [[35.2, 8.4], [36.6, 6.4], [40, 7.2]];
const SLATES = {
  ku: { word: 'KU', en: 'cow', on: 'the cow\'s fence', yes: 'She licks it. It stays up.', no: 'The cow reads it, disagrees, and eats one corner.' }, smie: { word: 'SMIE', en: 'smithy', on: 'the blacksmith\'s shop', yes: 'Torkel gives you a thumbs up. It\'s a very sooty thumb.', no: 'Torkel shakes his head so hard that it falls off the nail.' },
  kirke: { word: 'KIRKE', en: 'church', on: 'the church', yes: 'The door creaks. You choose to hear it as an amen.', no: 'It slides down the siding in a disappointed way.' }, bronn: { word: 'BR\u00d8NN', en: 'well', on: 'the well', yes: 'You say it down the well. The well says it back, with better pronunciation.', no: 'It nearly goes down the well. You catch it by one corner.' },
  hone: { word: 'H\u00d8NE', en: 'hen', on: 'the henhouse', yes: 'The hens gather to look at it. It seems to go over well.', no: 'A hen knocks it down with one peck. She\'s right.' }, epletre: { word: 'EPLETRE', en: 'apple tree', on: 'the apple tree', yes: 'An apple falls on your hat. You call it applause.', no: 'A branch lets go of it on purpose, as far as you can tell.' }
}, SLATE_ORDER = ['kirke', 'hone', 'bronn', 'ku', 'epletre', 'smie'];

// Mice run from Alton and slip along the fence. A swing of the paddle sends them farther.
Object.assign(CRIT, {
  mouse: {
    skip: i => flag('stabbur') || i < S.mice, art: c => (c.vx > 0 ? A.mouseR : A.mouse)[Math.hypot(c.vx, c.vy) > 20 ? (clock * 12 | 0) % 2 : 0],
    step(c, dt, d) {
      if (c.out) { c.vx = -95; c.vy = 0; c.x -= 95 * dt; if ((c.out -= dt) <= 0) c.dead = 1; return; }
      const gap = 34 * T, a = Math.atan2(c.y - P.y + 3, c.x - P.x), whoosh = P.swing > 0 && swingHit(c.x, c.y - 4, 24); if (whoosh) c.run = .6; else if (d < 46) c.run = Math.max(c.run || 0, .12);
      if (c.run > 0) {
        c.run -= dt; let ang = a; if (c.slip > 0) { c.slip -= dt; ang = c.sa; } else if (c.x < 7 * T && P.x > c.x + 6 && Math.abs(c.y - gap) < 44) ang = Math.atan2(gap - c.y, 2.4 * T - c.x); // near the gap, with Alton behind: go for it
        const s = whoosh || c.fastT > 0 ? 122 : 84; c.fastT = whoosh ? .5 : (c.fastT || 0) - dt; c.vx = Math.cos(ang) * s; c.vy = Math.sin(ang) * s; const x = c.x, y = c.y; mv(c, dt); c.x = Math.min(c.x, 18.4 * T);
        if (Math.hypot(c.x - x, c.y - y) < s * dt * .45) { c.stuck = (c.stuck || 0) + dt; if (c.stuck > .12) { c.stuck = 0; c.slip = .45; const side = Math.abs(Math.cos(a)) > .7 ? (c.y > P.y ? 1 : -1) * 1.57 : c.x > P.x ? 0 : 3.14; c.sa = side + (Math.random() < .25 ? 3.14 : 0); } } else c.stuck = 0;
      } else { if (c.t > 1.4 + c.hx % 7 * .1) { c.t = 0; const b = Math.random() * 6.3, s = Math.random() < .5 ? 0 : 26; c.vx = Math.cos(b) * s; c.vy = Math.sin(b) * s; } if (c.x < 5 * T) c.vx = Math.abs(c.vx); mv(c, dt); c.x = Math.min(c.x, 18.4 * T); }
      if (c.x < 3.3 * T) { c.out = .8; S.mice++; Snd.sfx('squeak'); if (S.mice >= 7) run2(() => taskDone('stabbur', 'The last mouse leaves with a crumb bigger than its head. The cat wakes up, inspects the empty yard, and takes full credit.')); else { toast(`${S.mice} of 7 mice out`); save(1); } }
    }
  },
  hen: { art: c => (c.vx > 0 ? A.henR : A.hen)[Math.abs(c.vx) > 4 ? (clock * 8 | 0) % 2 : 0], step(c, dt, d) { if (d < 26) { const a = Math.atan2(c.y - P.y, c.x - P.x); c.vx = Math.cos(a) * 66; c.vy = Math.sin(a) * 66; c.t = 0; } else if (c.t > 1.6) { c.t = Math.random() * .8; const home = dist(c.x, c.y, c.hx, c.hy) > 34, a = home ? Math.atan2(c.hy - c.y, c.hx - c.x) : Math.random() * 6.3, s = Math.random() < .4 ? 0 : 18; c.vx = Math.cos(a) * s; c.vy = Math.sin(a) * s; } mv(c, dt); } }
});
async function goatsWon() {
  S.flags.goats = 1; delete S.flags.goatk; await say('', ['Big Bruse steps back, looks at your paddle, and nods once. It is like being nodded at by a piano.', 'Then he walks over to the new latch and tries it. He tries it again. He nods at that, too.']); await fadeTo(1);
  await say('', ['Marit reads "De tre bukkene Bruse" to forty children in the meadow. The goats play themselves. You are asked, very politely, to be the troll.', 'You give it everything. One four-year-old cries. It goes down as the best story hour in years.']); P.x = 27 * T; P.y = 12 * T; P.dir = 2; S.max += 2; S.hp = S.max; setStep(27); camSnap(); await fadeTo(0);
  await say('Marit', ['The park is open, and it isn\'t even noon. Now go see about your banjo. Yes, I know about the banjo. Berit knows, so everybody knows.', 'Three strings, was it? Try Dagny at the Decorah Leader, the angler down on Trout Run, and the fiddler up at Dunning\'s Spring.', 'One string each, I should think. And each of them will want something for it.']); toast('Your energy went up!');
}

// ---------- Friday: three strings and a canoe ----------
const STRINGS = ['str_fiddle', 'str_paper', 'str_trout'], strung = () => STRINGS.filter(flag).length;
const stringAt = () => ['town', ...({ str_fiddle: [58, 22], str_paper: [64, 75], str_trout: trouts() ? [117, 100] : [119, 97] })[STRINGS.find(k => !flag(k)) || 'str_paper']];
async function gotString(k, line) {
  S.flags[k] = 1; Snd.sfx('win'); hud(); await say('', line); save(1); if (strung() < 3) { toast(`${2 + strung()} of 5 banjo strings`); return; }
  await say('', ['That\'s five. Two from Asheville. The rest came from a newspaper, a trout stream and a fiddle.', 'You sit down and put them on right there. It sounds like a banjo that has been through something. It sounds good.']); setStep(28); toast('It\'s nearly dusk. The canoe race!', 3500);
}
async function raceTalk() {
  await say('Solveig', ['There you are! This is Kanol\u00f8pet, the canoe race. Two to a canoe, from here to the Twin Bridges.', 'Dad and Nels won it last year. Dad has mentioned this. Dad has mentioned it at breakfast.', 'I steer with you, you paddle with me. Hit it when the mark is in the gold. Up and down to get around the rocks, and use the fast water.']);
  if (await ask('Solveig', 'Ready?', ['Ready', 'Give me a minute']) === 0) setTimeout(() => canoe(raceDone), 60);
}
async function raceDone(place, time) {
  P.x = 40 * T; P.y = 52.6 * T; P.dir = 0; await say('', `${ord(place)} place, in ${time.toFixed(1)} seconds.`);
  if (place === 1) { await say('', 'Solveig stands up in the canoe to celebrate. You are both in the river for a while after that. It still counts.'); await say('Arne', ['Well. It was the wind.', 'There is no wind. Nels points this out.']); }
  else if (place === 2) await say('Arne', ['Second! That\'s the best place to be. Nobody asks you to give a speech.', 'You two paddle like you\'ve been married longer than you have.']); else await say('Arne', ['You finished pointing the right way. Our first year, we did not.', 'Next summer I\'ll show you the trick with the rocks. The trick is not hitting them.']);
  await fadeTo(1); await say('', 'You let the canoe drift. The bluffs go orange, then pink, then blue. A heron passes over without checking who won.'); await say('Solveig', 'Still not your mountains.'); await say('', 'You tell her you stopped checking around Tuesday.'); setStep(29); camSnap(); await fadeTo(0);
}

// ---------- Saturday: the parade ----------
const UNITS = {
  engine: { name: 'Fire engine', w: 86, at: [46.4, 70.6], who: ['Firefighter', 'driver'], rule: 'We go first. Siren, lights, toddlers crying with joy. It\'s tradition.', note: 'The fire engine goes first.' },
  ship: { name: 'Viking ship', w: 80, at: [52.6, 70.6], who: ['Captain', 'captain'], rule: ['Put us anywhere. I\'m a dentist fifty-one weeks a year. This week I have a ship.', 'She does cast a lot of shade, though. Somebody back there will thank me.'], note: 'The Viking ship will go anywhere, and casts a lot of shade.' },
  cow: { name: 'Butter cow', w: 56, at: [58.4, 70.6], who: ['Tove', 'tove'], rule: 'She\'s solid butter, Alton, and it\'s July. I want to be right behind that big sail, in the shade. Right behind it.', note: 'The butter cow goes right behind the sail.' },
  band: { name: 'Marching band', w: 74, at: [46.4, 74.8], who: ['Halvard', 'halvard'], rule: ['Every year they ask me to conduct a marching band, and every year I say never again.', 'I have one condition. Not directly behind that siren. I have three flutes and a great deal of pride.'], note: 'The band will not go right behind the siren.' },
  dance: { name: 'Dancers', w: 66, at: [52.6, 74.8], who: ['Dancer', 6], rule: 'We dance to the band, so we go right behind the band. Not near it. Right behind it. Otherwise we\'re just people jumping.', note: 'The dancers go right behind the band.' },
  horse: { name: 'Horses', w: 92, at: [58.6, 74.8], who: ['Teamster', 'teamster'], rule: 'Horses go last. You\'ll see why about a minute after they pass.', note: 'The horses go last.' }
}, ORDER = ['engine', 'ship', 'cow', 'band', 'dance', 'horse'], heard = () => ORDER.filter(k => flag('n_' + k)).length;
const RULES = [
  [o => o[0] === 'engine', 'Hold on. The siren goes first. The siren has always gone first.'], [o => o[5] === 'horse', 'The horses aren\'t last? Then who walks behind the horses? Would you?'],
  [o => o[1] !== 'band', 'Halvard, right behind the siren? He\'ll quit. He quits every year, but this time he\'d mean it.'], [o => o.indexOf('dance') === o.indexOf('band') + 1, 'The dancers have to be right behind the band. That\'s where they keep the music.'],
  [o => o.indexOf('cow') === o.indexOf('ship') + 1, 'Tove wanted the shade of that sail. Without it, the cow is gravy by the second block.']
];
async function lineup() {
  if (!flag('lineup')) { S.flags.lineup = 1; await say('Berit', ['Good, you\'re up! The Grand Parade starts at ten thirty. I have six entries on this lawn and no order.', 'They each told me one thing about where they need to be, and I wrote them all on my hand, and then I washed my hands.', 'Would you ask them again? Then come tell me who goes where.']); hud(); return; }
  if (heard() < 6 && await ask('Berit', `You've talked to ${heard()} of 6. Want to try anyway?`, ['I have a feeling', 'Not yet']) !== 0) return; if (heard() === 6 && await ask('Berit', 'All six! So, who goes where?', ['Let me tell you', 'Still thinking']) !== 0) return;
  const o = []; while (o.length < 5) { const left = ['ship', 'horse', 'band', 'engine', 'dance', 'cow'].filter(k => !o.includes(k)), i = await ask('Berit', o.length ? `${o.map(k => UNITS[k].name).join(', ')}. ${['', 'Then?', 'And then?', 'Fourth?', 'And fifth?'][o.length]}` : 'Who leads the parade?', [...left.map(k => UNITS[k].name), 'Start over']); if (i >= left.length) o.length = 0; else o.push(left[i]); }
  o.push(ORDER.find(k => !o.includes(k))); const bad = RULES.find(r => !r[0](o)); if (bad) { Snd.sfx('wrong'); await say('Berit', bad[1]); return; }
  Snd.sfx('win'); await say('Berit', ['Siren, sail, butter, brass, boots and hooves. Alton, that\'s a parade!', 'One more thing. The street is full of geese. I think they think it\'s for them.', 'Ride ahead of us and ring your bell at them. And grab any popcorn that gets dropped, because that\'s what they come for.']);
  await fadeTo(1); setStep(31); paradeStart(); camSnap(); await fadeTo(0);
}
function paradeStart() { P.x = 57 * T; P.y = 64 * T; P.dir = 2; startRide('parade', paradeDone); }
let retakes = 0; // every retake makes the geese a little more forgiving
const HEAD0 = 53 * T, HEAD1 = 84 * T, MIDST = 64.3 * T; // where the front bumper starts and stops, and the middle of the street
RIDES.parade = {
  quit: 'You hopped off, so the parade stops too. Berit can start it again.',
  start(r) { Object.assign(r, { name: 'The crowd', max: 100, hp: 100, x: HEAD0, geese: [], pop: [], next: 1.2, say: 0, wave: 0 }); bossBar(); note('Ring the bell at the geese'); },
  bell(r) { let n = 0; for (const q of r.geese) if (!q.gone && q.z < 14 && dist(q.x, q.y, P.x, P.y) < (easy() ? 66 : 48)) { if (--q.nerve > 0) { q.hop = .3; Snd.sfx('honk'); } else { q.gone = 1; q.vx = (q.x < P.x ? -1 : 1) * 90; n++; } } if (n) Snd.sfx('hit'); },
  step(r, dt) {
    const u = (r.x - HEAD0) / (HEAD1 - HEAD0), hard = (easy() ? .6 : 1) * Math.pow(.85, retakes); P.x = clamp(P.x, 44 * T, 100 * T); r.next -= dt;
    if (r.next < 0 && u < .93) { r.next = (1.1 - u * .4) / (easy() ? .6 : 1); const x = r.x + (easy() ? 60 : 34) + Math.pow(Math.random(), 1.4) * 170, y = (62.7 + Math.random() * 2.2) * T; if (Math.random() < .6) r.pop.push({ x, y, t: 4.6 - u }); else this.land(r, x, y, u); }
    if (u > [.28, .55, .8, 9][r.wave]) { r.wave++; Snd.sfx('honk'); toast('Here comes the whole flock!', 1600); for (let i = 0; i < (easy() ? 2 : 4); i++) this.land(r, r.x + 92 + i % 2 * 26, (62.5 + i * .8) * T, u); }
    for (const p of r.pop) { p.t -= dt; if (dist(p.x, p.y, P.x, P.y - 4) < 19) { p.t = -9; r.hp = Math.min(100, r.hp + 2); Snd.sfx('pick'); bossBar(); } else if (p.t < 0 && p.t > -5) { p.t = -9; this.land(r, p.x, p.y, u); } } r.pop = r.pop.filter(p => p.t > -5);
    let stuck = false; for (const q of r.geese) { q.hop = Math.max(0, (q.hop || 0) - dt); if (q.gone) { q.z += 95 * dt; q.x += q.vx * dt; continue; } q.z = Math.max(0, q.z - 62 * dt); if (q.z < 6 && q.x > r.x - 20 && q.x < r.x + 26) stuck = true; } r.geese = r.geese.filter(q => q.z < 130);
    if (stuck) { r.hp -= 15 * hard * dt; if ((r.say -= dt) < 0) { r.say = 2.4; Snd.sfx('honk'); } note('The parade is stuck!'); } else { r.x += 12.5 * dt; if (u > .06) note(''); } r.stuck = stuck; bossBar(); if (r.hp <= 0) { stopRide(); retakes++; run2(paradeFail); }
  },
  land(r, x, y, u) { r.geese.push({ x, y, z: 74, nerve: !easy() && Math.random() < .1 + u * .6 ? 2 : 1, r: Math.random() < .5 }); },
  done: r => r.x >= HEAD1,
  draw(r, g, cx, cy, L) {
    drawParade(g, cx, cy, L, r.x, !r.stuck); for (const p of r.pop) L.push({ y: p.y, d: () => { R(g, p.x - 6 - cx, p.y - 1 - cy, 12, 2, 'rgba(20,16,30,.25)'); for (let i = 0; i < 7; i++) R(g, p.x - 5 + (i * 5) % 11 - cx, p.y - 6 + (i * 3) % 6 - cy, 3, 3, i % 3 ? '#fff6d8' : '#ffe08a'); } });
    for (const q of r.geese) L.push({ y: q.y, d: () => { const up = q.z > 3, sh = q.gone ? (q.vx > 0 ? A.gooseR : A.goose) : q.r ? A.gooseR : A.goose, im = sh[up ? 3 : (clock * 3 + q.x | 0) % 7 ? 0 : 1], h = q.z + Math.sin(q.hop * 10) * 8; R(g, q.x - 9 - cx, q.y - 1 - cy, 18, 3, 'rgba(20,16,30,.3)'); g.drawImage(im, 0, 0, 40, 36, q.x - 16 - cx | 0, q.y - 28 - h - cy | 0, 32, 29); if (q.nerve > 1) { R(g, q.x - 1 - cx, q.y - 38 - h - cy, 3, 5, '#ff5a4a'); R(g, q.x - 1 - cx, q.y - 32 - h - cy, 3, 2, '#ff5a4a'); } } });
  }
};
async function paradeFail() { await say('Berit', ['Okay! Okay. Everybody back up! From the top!', 'It\'s fine. One year the tuba got stuck in a tree. This is nothing.']); if (await ask('Berit', 'Ready to try again?', ['Ready', 'In a minute']) === 0) { await fadeTo(1); paradeStart(); camSnap(); await fadeTo(0); } }
async function paradeDone() { P.bike = false; P.x = 86.5 * T; P.y = 65 * T; P.dir = 2; setStep(32); }
async function gooseAgain() {
  await pan(94, 64, 900); Snd.sfx('honk'); await say('', ['She is standing in the middle of Water Street with her wings out. Behind her are the rest of the geese.', 'Behind you are a fire engine, a ship, a cow made of butter, a marching band, the dancers, two horses and most of Decorah.', 'Somebody\'s grandmother opens a lawn chair. "Oh, good," she says. "It\'s the goose one."']); unpan(); setTimeout(() => boss('rematch', gooseLeads), 40);
}
async function gooseLeads() {
  await say('', ['She folds her wings. She looks at you for a long time. Then she looks past you, at the band.', 'And she turns around, lifts her head, and starts walking. Right down the middle of the street, in time with the drums.', 'The fire engine falls in behind her. Nobody says anything. It is obviously correct.']); await say('Berit', ['Is the goose... leading my parade?', 'You know what? Put her in the program.']); await fadeTo(1);
  await say('', ['The Grand Parade takes an hour. The goose waves at no one.', 'After that there is lefse, a nap on the lawn, and more lefse. When you wake up the light is long and somebody is testing a microphone.']); S.max += 2; S.hp = S.max; S.cups = 3; P.x = 72 * T; P.y = 66.5 * T; P.dir = 0; setStep(33); camSnap(); await fadeTo(0); toast('Your energy went up!');
}
// Parade art, from the front bumper back
function drawParade(g, cx, cy, L, head, moving) {
  let x = head; for (const k of ORDER) {
    const w = UNITS[k].w, a = clamp((x - w - 40 * T) / 16, 0, 1), from = L.length; // the street starts at tile 42: entries fade in once they are on it
    if (a > 0) drawUnit(g, k, x - w / 2 - cx, MIDST - cy, MIDST, L, moving); if (a < 1) L.slice(from).forEach(o => { const d = o.d; o.d = () => { g.save(); g.globalAlpha = a; d(); g.restore(); }; }); x -= w + 16;
  }
}
function drawUnit(g, k, x, y, sort, L, moving) { // x, y: middle of the unit's feet or wheels on screen
  const f = moving ? clock * 5 : 0, bob = moving ? (clock * 9 | 0) % 2 : 0, img = (im, dx = 0, dy = 0, at = 0) => L.push({ y: sort + at, d: () => g.drawImage(im, x + dx - im.width / 2 | 0, y + dy - im.height + 4 | 0) }), walk = (sh, dx, dy, extra) => L.push({ y: sort + dy, d: () => { sprite(g, sh, x + dx, y + dy, 2, moving ? f + dx : 0); if (extra) extra(x + dx, y + dy); } });
  if (k === 'engine') { img(A.engine, 0, 4 - bob, 4); if (moving && (clock * 6 | 0) % 2) L.push({ y: sort + 5, d: () => { g.globalAlpha = .35; E(g, x + 26, y - 40, 9, 5, '#8fd0ff'); g.globalAlpha = 1; } }); }
  if (k === 'ship') img(A.ship, 0, 4 - bob, 4); if (k === 'cow') { img(A.cart, 0, 4, 4); img(A.cowButterOnly, 0, -14 - bob, 5); }
  if (k === 'band') { [[-24, -8, A.drum], [0, -8, A.tuba], [24, -8, null], [-24, 9, A.tuba], [0, 9, null], [24, 9, A.drum]].forEach(p => walk(A.band, p[0], p[1], p[2] && ((a, b) => g.drawImage(p[2], a - 1 | 0, b - 20 | 0)))); }
  if (k === 'dance') [[-22, -8, 6], [0, -10, 7], [22, -8, 6], [-11, 9, 7], [11, 9, 6]].forEach(p => L.push({ y: sort + p[1], d: () => sprite(g, A.folk[p[2]], x + p[0], y + p[1] - (moving ? Math.abs(Math.sin(clock * 6 + p[0])) * 5 : 0), moving ? [0, 2, 3, 1][(clock * 3 + p[0] | 0) & 3] : 0, f) }));
  if (k === 'horse') { const h = moving ? (clock * 4 | 0) % 2 : 0; img(A.horse[h], -22, -4, -4); img(A.horse[1 - h], 22, 6, 6); }
}

// ---------- Saturday night ----------
async function onStage() {
  await say('Berit', ['There you are! Banjo? Strings? All five?', 'You\'re on right after the accordions. Nobody wants to follow the accordions. You\'ll do fine.']); if (await ask('Berit', 'Ready?', ['I\'m ready', 'One minute']) !== 0) return;
  await fadeTo(1); await say('', ['You sit down on a folding chair in front of most of Winneshiek County and one goose.', 'There\'s an old song called "Nine Hundred Miles." Everybody back home knows it. It\'s about being that far from home and wanting to go back.', 'You start to play it. Then your hands go somewhere else.']); fade = 0; setTimeout(() => jam('other', played), 60);
}
async function played(score) {
  if (S.step >= FREE) { await say('', `${score}% of the notes, and ${score > 85 ? 'all of the feeling.' : 'plenty of the feeling.'} The square wants another one.`); return; }
  await say('', score >= 88 ? 'When it ends there\'s a half second of nothing. Then the whole square is on its feet. Halvard is standing on a chair. Halvard has never stood on a chair.' : score >= 55 ? 'People are clapping along by the second verse. Some of them are even clapping on the beat.' : 'You miss a few. Nobody minds. Somebody\'s uncle yells, "Play the wrong ones again!" He means it kindly.'); await say('Sunniva', 'I don\'t know that one. What\'s it called?'); await say('', 'You think about it for a second. "Nine Hundred Miles the Other Way."');
  P.x = 79 * T; P.y = 82 * T; P.dir = 3; S.flags.played = 1; setStep(FREE); camSnap(); await wait(1200); await say('Solveig', 'So? One week in. What do you think?'); await say('', 'You look at the lights, the bluffs and the whole town out in the street.'); await say('Solveig', 'Me too.');
  await say('', [`Driftless. ${Math.round(S.time / 60)} minutes, ${S.cards.length} of ${CARDS.length} postcards, ${S.nisser.length} of ${NISSER.length} nisser, ${caught()} fish let go, ${S.falls} ${S.falls === 1 ? 'nap' : 'naps'} on the curb.`, 'The festival stays open as long as you like. There are rides to beat, fish to meet, a canoe with your name on it, and an encore if you want one.']); save(1);
}

// ---------- who is around ----------
const TIPS = { loop: 40, single: 52, papers: 40 };
function festivalPeople(n, tell, s) {
  const shot = async (who, k, line) => { if (!flag('bike')) return say(who, 'Come back with a bike and we\'ll talk.'); if (S.times[k]) toast(`Your best: ${S.times[k].toFixed(1)} s`); if (await ask(who, line, ['Go!', 'Not now']) === 0) startRide(k, async (t, best) => { await say(who, `${t.toFixed(1)} seconds${best ? ', your best yet' : ''}! ${t < TIPS[k] ? { single: 'That\'s it, we\'re naming a corner after you. It\'s the one you nearly hit.', papers: 'I have never seen a paper travel like that.' }[k] : { single: 'Smooth. Look at the next flag, not at the tree.', papers: 'Every porch! That\'s a real route.' }[k]}`); if (k === 'papers') { S.flags.route = 1; if (s >= 27 && !flag('str_paper')) await dagnyString(); } }); };
  const dagnyString = () => gotString('str_paper', 'Dagny digs in her desk. "A real banjo string. It\'s been in this drawer since before the computers. A reporter left it. We never found out why."');
  const str = s >= 27;
  n('Dagny', A.editor, 'town', 64, 75, 0, async () => {
    if (str && flag('route') && !flag('str_paper')) { await say('Dagny', 'You already did my route once, so we\'re even. A banjo string? As it happens...'); return dagnyString(); }
    await say('Dagny', str && !flag('str_paper') ? ['A banjo string? As it happens, yes. But the paper is late, and my carrier is off practicing the tuba for the parade.', 'Do my route and it\'s yours.'] : 'The Decorah Leader. I write it, I edit it, and this week I deliver it. My carrier is off practicing the tuba for the parade.'); await shot('Dagny', 'papers', 'Eight porches, twelve papers. Ride close and throw with Space. Want the route?');
  }, { mark: str && !flag('str_paper') });
  n('Angler', A.angler, 'town', 117, 99, 1, async () => {
    if (!flag('rod')) { S.flags.rod = 1; Snd.sfx('pick'); await say('Angler', ['Cold spring water, year round. The trout love it. My feet don\'t.', 'Here, take my spare rod. Wherever you see a fish on a sign, face the water and cast. Wait for the bobber to go under, then hit it.', 'Reel when it\'s calm. When the fish runs, let it. Everybody forgets that part. And we put them all back.']); toast('You got a FISHING ROD'); if (!str) return; }
    if (str && !flag('str_trout')) { if (!trouts()) return say('Angler', ['Line for a banjo? I tie my own leaders, and a good one does hum. But I don\'t give line to people who don\'t fish.', 'Catch one trout. Any trout. There\'s a spot right there by the sign.']); await say('Angler', 'I saw how you let that one go. Gently. That\'s the whole sport, right there.'); return gotString('str_trout', 'The angler cuts you a length of leader. "That\'s the good stuff. Tune it low, and don\'t tell it what it\'s for."'); }
    const kinds = Object.keys(S.fish).length; await say('Angler', flag('rod') && !caught() ? 'Wait for the bobber to go all the way under. Little dips are just the fish reading the menu.' : S.fish.mayor ? 'You met the Mayor. I\'ve been trying for eleven years. What did he say?' : kinds >= 3 ? 'Now you know most of them. There\'s one more in here, a big brown. We call him the Mayor. He\'s only home if you\'ve been at it a while.' : 'Rainbows, browns, and brook trout if you\'re lucky. The brook trout were here before any of us. For bass you want the big river.');
  }, { mark: str && !flag('str_trout') && trouts() > 0 });
  if (s >= 14) n('Sunniva', A.fiddler, 'town', 58, 21, 0, async () => {
    if (!str) return say('Sunniva', ['I practice up here because the waterfall doesn\'t complain.', 'It\'s a Hardanger fiddle. Four strings on top that I bow, and more underneath that I never touch. They ring because the others do.']);
    if (!flag('str_fiddle')) await say('Sunniva', ['See these thin strings underneath? I never touch them. They ring because the others do.', 'Your banjo has that short one up by your thumb that just hums along. Same idea. I have a spare that would fit.', 'But first, I\'ve heard about this clogging. I play a line, your feet play it back. Use the arrow keys, or tap the arrows.']);
    if (await ask('Sunniva', flag('str_fiddle') ? 'Again? My fiddle likes you.' : 'Shall we?', ['Let\'s dance', 'Later']) !== 0) return; setTimeout(() => jam('clog', async score => { if (score < 50 && !S.flags.clog && !flag('str_fiddle')) { S.flags.clog = 1; return say('Sunniva', `${score}%. Your feet had a disagreement. Take a breath and we'll go again.`); } await say('Sunniva', score > 85 ? `${score}%! That's a halling with a southern accent. I love it.` : score > 45 ? `${score}%. That was half halling and half falling, and I enjoyed all of it.` : `${score}%. You know what? The waterfall liked it, and it's a tough crowd.`); if (!flag('str_fiddle')) await gotString('str_fiddle', 'Sunniva unwinds a thin bright string from a paper envelope. "It doesn\'t need to do much," she says. "Just keep the others company."'); }), 60);
  }, { mark: str && !flag('str_fiddle') });
  n('Trail builder', A.builder, 'town', 113, 35, 1, async () => { await say('Trail builder', 'I dug most of this myself. Out to the spring and back, on dirt, through the trees. Follow the green flag.'); await shot('Trail builder', 'single', 'Under a minute is good. Under 52 seconds and people will talk. Want a run?'); });
  if (s >= 29) n('Race starter', A.folk[4], 'town', 39, 52, 0, async () => { if (await ask('Race starter', `The river's open. ${S.times.canoe ? `Your best is ${S.times.canoe.toFixed(1)} seconds.` : 'Nobody\'s timed you yet.'} Another run?`, ['Launch', 'Not now']) === 0) setTimeout(() => canoe(async (place, t, best) => { P.x = 40 * T; P.y = 52.6 * T; await say('Race starter', `${ord(place)} place, ${t.toFixed(1)} seconds${best ? '. New best' : ''}!`); }), 60); });
  if (s >= 22) n('Karin', A.mom, 'town', 64, 69, 0, async () => { await say('Karin', [['I\'m Solveig\'s mother. You\'re too thin. Here, this is lefse. No, that\'s one. Take three.', 'Does the sweater itch? Good. That means it\'s real wool.'], ['You came all this way with her, and you hang flags, and you eat. That\'s all I ever wanted.', 'Here. Lefse for the road.'], ['Arne tells everyone about you. He doesn\'t tell you that, so I\'m telling you.', 'Eat.']][s % 3]); S.hp = S.max; Snd.sfx('heal'); hud(); });

  // Heritage Park
  if (s >= 24) {
    const day = s < 27;
    n('Marit', A.marit, 'park', 25, 31, 0, at(24) ? async () => { await say('Marit', ['Good morning! Welcome to the outside half of the museum. Most of these buildings were somewhere else first.', 'We open at eleven, and four things still need hands. The mill wheel is dry. The school lost its slates. There are mice in the storehouse yard. And Torkel wants an arm at the forge.', 'Start anywhere. Only don\'t cross the bridge yet. The goats are getting into character.']); setStep(25); } : tell('Marit', at(25) ? `${tasks()} of 4 done. The mill is up on the left, the forge and the school are on the right, and the storehouse is behind that fence.` : at(26) ? 'They\'re on the bridge. They have been there since breakfast. They seem to be enjoying it.' : 'Every one of these buildings was somebody\'s whole world. I like to stand here after closing and listen.'), { mark: at(24) });
    n('Miller', A.folk[4], 'park', 9, 27, 0, async () => { if (flag('mill')) return say('Miller', 'Hear that? Those stones crossed an ocean to get here. They\'d want to be working.'); if (!at(25)) return say('Miller', 'Dry as toast. The water\'s right up there, too. Somebody turned all the troughs for cleaning.'); if (await ask('Miller', 'The water comes in up top, by the race, and it has to come out by the wheel. Stand on a trough and give it a turn.', ['Got it', 'Could I get a hint?']) === 1) { const q = MILL_PATH.map(p => M().things.find(t => t.i === p[0] && t.j === p[1])).find(t => t.rot !== t.done); if (q) { q.glow = 6; Snd.sfx('bell', 880); toast('One of the troughs is flashing. That one is turned wrong.'); } } });
    n('Liv', A.teacher, 'park', 40, 26, 0, async () => { if (flag('school')) return say('Liv', ['Six for six! In 1879 the children got two weeks a term to learn that. You took one morning.', 'I\'d put you in the front row.']); if (!at(25)) return say('Liv', 'Class starts when the park does. I have chalk everywhere.'); if (!flag('slates')) { S.flags.slates = 1; Snd.sfx('pick'); await say('Liv', ['You\'re a sight for sore eyes. I wrote six slates, one Norwegian word on each, to hang on things around the park.', 'Then I dropped the box. Now I\'ve got six slates, six empty nails, and a line at the door.', 'Take them. The nails are on the church, the smithy, the well, the henhouse, the apple tree and the cow. Well, on her fence.', 'If a word stumps you, ask around. People here love to be asked.']); toast('You got six SLATES'); hud(); return; } const left = SLATE_ORDER.filter(k => !flag('sl_' + k)); await say('Liv', `Still to hang: ${left.map(k => SLATES[k].word).join(', ')}. Say them out loud. Some of them give themselves away.`); });
    n('Torkel', A.smith, 'park', 31, 26, 0, async () => { if (flag('smithy')) return say('Torkel', 'My sign says SMIE now. People keep telling me I left the L out of SMILE.'); if (!at(25)) return say('Torkel', 'This shop was built around 1854. The goats have opened every latch we\'ve ever put on it.'); await say('Torkel', ['The goats have opened every latch we\'ve ever made. So today we make one with a trick in it. I\'ll hold, you hit.', 'Hit it while it\'s orange. Too dark, and nothing happens. Too bright, and it burns and we lose ground.']); if (await ask('Torkel', 'Seven good strikes. Ready?', ['Ready', 'Not yet']) === 0) setTimeout(() => forge(() => taskDone('smithy', ['Torkel drops the latch in the bucket. It hisses for a long time.', '"There," he says. "Push, lift, turn, and then you have to say please."'])), 60); });
    if (s >= 25) [['Grandmother', A.mom, 26.4, 33, 'My grandmother sent us to the BR\u00d8NN every morning with two buckets. It didn\'t matter if it was raining. "You\'re getting water anyway," she said.'], ['Boy', A.kid, 31.5, 36, 'H\u00d8NE! H\u00d8NE! H\u00d8NE! ... She won\'t come when I call her. I think she knows I want an egg.'], ['Visitor', A.folk[1], 22.4, 32, 'In Norwegian an apple is an EPLE and a tree is a TRE. They don\'t waste time on that sort of thing.'], ['Organist', A.folk[3], 40, 36, 'People from Scotland come by and say "kirk," and people from Norway say KIRKE, and they\'re both pointing at my organ.'], ['Farmhand', A.folk[0], 35.6, 23.2, 'She answers to KU. She answers to anything, if you\'re holding hay.']].forEach(a => n(a[0], a[1], 'park', a[2], a[3], 0, tell(a[0], a[4])));
    n('Storekeeper', A.folk[2], 'park', 20.6, 34, 1, async () => say('Storekeeper', flag('stabbur') ? 'Not a whisker. The cat wants a raise.' : at(25) ? ['The storehouse is on stone legs so mice can\'t get in. It works! They\'re all in the yard instead.', 'Chase them out through the gap in the west fence. Get behind them and walk. A swing of that paddle moves them right along.'] : 'The storehouse is on stone legs so mice can\'t get in. The yard has no legs at all.'));
    if (!day) [[37, 10], [38, 10], [40, 10], [41, 10], [37, 12], [40, 12]].forEach((p, i) => n('Listener', i % 2 ? A.kid : A.folk[i % 6], 'park', p[0], p[1], 3, tell('Listener', ['You were a really good troll.', 'Are you going to be the troll tomorrow?', 'The big goat ate my program.'][i % 3])));
  }
  // the canoe race
  if (at(28)) { n('Solveig', A.solveig, 'town', 39, 52, 0, raceTalk, { mark: 1 }); n('Arne', A.arne, 'town', 42, 53, 1, tell('Arne', 'I\'m not going to go easy on you just because you\'re family. I\'m going to go harder.')); n('Nels', A.nels, 'town', 43, 54, 1, tell('Nels', 'He\'s been waxing that canoe since Wednesday. I\'m only the engine.')); [[34, 53], [45, 54], [44, 52], [32, 55]].forEach((p, i) => n('Paddler', A.folk[i], 'town', ...p, 0, tell('Paddler', ['We\'re only here to beat the other cousins.', 'If you tip over, smile. Somebody\'s always filming.', 'I brought a life jacket and a sandwich. Both are essential.', 'Last year a turtle came in third.'][i]))); }
  // Saturday
  if (at(30)) { n('Berit', A.berit, 'town', 49, 66, 0, lineup, { mark: 1 }); for (const k of ORDER) { const u = UNITS[k], [w, sh] = u.who; n(w, typeof sh === 'number' ? A.folk[sh] : A[sh], 'town', u.at[0] - .5 + (k === 'cow' ? 1.4 : 0), u.at[1] + .7, 0, async () => { await say(w, u.rule); if (flag('lineup') && !flag('n_' + k)) { S.flags['n_' + k] = 1; Snd.sfx('talk', 700); toast(`${heard()} of 6 rules. They're in your journal.`); hud(); } }, { mark: flag('lineup') && !flag('n_' + k) }); } }
  if (at(31, 32)) { n('Berit', A.berit, 'town', at(31) ? 51 : 82, 66, 3, at(31) ? async () => { if (await ask('Berit', 'The band\'s warm, and so is the butter. Shall we go?', ['Let\'s go', 'Not yet']) === 0) { if (!flag('bike')) return; await fadeTo(1); paradeStart(); camSnap(); await fadeTo(0); } } : tell('Berit', 'The whole parade is waiting on one goose. Again!'), { mark: at(31) }); n('Solveig', A.bunadS, 'town', 70, 66, 3, tell('Solveig', 'I\'ve watched this parade from this exact spot since I was four. Go! I\'ll wave!')); n('Arne', A.arne, 'town', 69, 66, 3, tell('Arne', 'Good street. Wide enough for a goose.')); }
  if (at(30, 32)) [...Array.from({ length: 13 }, (_, i) => [52.7 + i * 3.6, 60.2, 0]), ...[52, 55.9, 60.3, 61.2, 65.2, 66.2, 67.2, 73.4, 74.4, 80.2, 81.2, 83.3].map(x => [x, 66, 3]), ...[86, 90.2, 95, 96, 97.4].map(x => [x, 67.8, 3])].forEach((p, i) => n('Paradegoer', A.folk[i * 5 % 9], 'town', ...p, tell('Paradegoer', ['We put our lawn chairs out last night. Everybody does.', 'Is that the goose one? That\'s the goose one!', 'I\'m only here for the horses. And the pie.', 'My niece is a tuba. She plays the tuba, I mean.'][i % 4]), { dance: i % 5 === 0 }));
  if (s >= 33) { n('Berit', A.berit, 'town', 76, 81, 0, at(33) ? onStage : async () => { if (await ask('Berit', 'They want an encore. They always want an encore. Will you?', ['Play it again', 'Let them wait']) === 0) setTimeout(() => jam('other', played), 60); }, { mark: at(33) }); n('Sunniva', A.fiddler, 'town', 83, 81, 0, tell('Sunniva', at(33) ? 'Don\'t look at the crowd. Look at one person in the crowd. I always pick somebody\'s dog.' : 'I\'ve been humming your tune. You\'ll be hearing it in Norway by spring.')); n('Tove', A.tove, 'town', 88, 82, 1, tell('Tove', 'She made it the whole parade route! She only lost an ear.')); }
}
const MILL_PATH = [[4, 0], [3, 0], [3, 1], [4, 1], [4, 2], [2, 2], [2, 1], [1, 1], [1, 0], [0, 0], [0, 2]];
function festivalTriggers(x, y) {
  if (S.map === 'park' && at(26) && y < 20.2 && y > 17 && x > 21.5 && x < 27.5) run(async () => { const again = flag('troll'); S.flags.troll = 1; if (!again) await say('', ['Three goats are standing on the bridge. One is small, one is medium, and one is mostly goat.', 'You know this story. Three goats want to cross. Somebody at the end of the bridge says no.', 'You look at the end of the bridge. It\'s you. You\'re the troll.']); else await say('', 'The goats have been waiting for you. They\'re very committed to the material.'); await fadeTo(1); boss('goats', goatsWon, 0, +S.flags.goatk || 0); camSnap(); await fadeTo(0); });
  if (S.map === 'town' && at(32) && x > 84 && y > 61 && y < 67.6) run(gooseAgain);
}
// things that stand around for a day: parade entries on the lawn, the parade waiting in the street
function festivalDecor(g, cx, cy, L) {
  if (S.map !== 'town') return; if (at(30)) for (const k of ORDER) { const u = UNITS[k]; drawUnit(g, k, u.at[0] * T - cx, u.at[1] * T - cy, u.at[1] * T, L, false); }
  if (at(31) && !(ride && ride.k === 'parade')) drawParade(g, cx, cy, L, HEAD0, false); if (at(32)) drawParade(g, cx, cy, L, HEAD1 - 8, false);
  if (at(28)) ['red', 'blue', 'gold', 'green'].forEach((k, i) => { const x = (31 + i * 4.1) * T - cx, y = (i === 3 ? 48 : 49.6) * T - cy + Math.sin(clock * 2 + i) * 1.5; L.push({ y: (i === 3 ? 47 : 49) * T, d: () => g.drawImage(A.hulls[k], x - 34 | 0, y - 12 | 0) }); });
}
function journalExtras() {
  const li = a => a.map(q => `<li>${q}</li>`).join(''), t = S.times, s = v => v.toFixed(1) + ' seconds', best = []; if (S.best) best.push(`<b>Trout Run loop</b> ${s(S.best)}`); if (t.single) best.push(`<b>Dirt trail</b> ${s(t.single)}`); if (t.papers) best.push(`<b>Paper route</b> ${s(t.papers)}`); if (t.canoe) best.push(`<b>Canoe race</b> ${s(t.canoe)}, best place ${ord(t.place)}`); if (t['jam-clog']) best.push(`<b>Clogging with Sunniva</b> ${t['jam-clog']}%`); if (t['jam-other']) best.push(`<b>Banjo at the festival</b> ${t['jam-other']}%`);
  return (at(30) && flag('lineup') ? `<h3>Parade notes</h3><ul>${li(ORDER.filter(k => flag('n_' + k)).map(k => esc(UNITS[k].note))) || '<li>Nobody asked yet.</li>'}</ul>` : '') + (flag('rod') ? `<h3>Fish met</h3><ul>${li(Object.keys(FISH).filter(k => S.fish[k]).map(k => `<b>${FISH[k].name}</b> ${S.fish[k].n} caught, best ${S.fish[k].best} inches`)) || '<li>None yet. Look for signs with a fish on them.</li>'}</ul>` : '') + (best.length ? `<h3>Best runs</h3><ul>${li(best)}</ul>` : '');
}
function festivalSetup() { const m = MAPS.town; clearing(m, 43, 67, 18, 10); clearing(m, 115, 97, 5, 5); clearing(m, 34, 48, 14, 8); }
boot();
