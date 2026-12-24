// Checks the framing of the property outlines (fit.js). Run from the project folder: node tests/fit/test.js
// Everything here is measured a second time with its own arithmetic: nothing below uses fit.js except FarmFit.frame itself.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '../..');
const Fit = require(path.join(root, 'fit.js'));
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const parcels = read('data/parcels.geojson');
const GAP = 12;

// ---- The map's arithmetic, written out again -----------------------------------
const X = (lon) => (lon + 180) / 360, Y = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI);
const lonOf = (x) => x * 360 - 180, latOf = (y) => 90 - 360 * Math.atan(Math.exp((y - 0.5) * 2 * Math.PI)) / Math.PI;
const ringsOf = (shapes) => shapes.features.flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []).flat());
const boxOf = (places) => places.reduce(([[s, w], [n, e]], [lon, lat]) => [[Math.min(s, lat), Math.min(w, lon)], [Math.max(n, lat), Math.max(e, lon)]], [[90, 180], [-90, -180]]);
// The outlines as they land on a map of this size with this middle and zoom: rings of [x, y] in pixels.
function drawn(shapes, { center, zoom }, { width, height }) {
  const s = 256 * 2 ** zoom, x0 = X(center[1]), y0 = Y(center[0]);
  return ringsOf(shapes).map((ring) => ring.map(([lon, lat]) => [(X(lon) - x0) * s + width / 2, (Y(lat) - y0) * s + height / 2]));
}
function boxAround(rings) {
  const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (const ring of rings) for (const [x, y] of ring) { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); }
  return b;
}
const middleOf = (rings) => { const b = boxAround(rings); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };

// ---- Distance from an edge to a rectangle, two ways --------------------------
const toRect = (x, y, r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
// Slow and plain: the distance from a point sliding along the edge is convex, so close in on its lowest value.
function slow(a, b, r) {
  const f = (t) => toRect(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), r);
  let lo = 0, hi = 1;
  for (let i = 0; i < 200; i++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (f(m1) <= f(m2)) hi = m2; else lo = m1; }
  return Math.min(f(0), f(1), f((lo + hi) / 2));
}
// Quick: they cross, or the nearest pair is an end and the rectangle, or a corner and the edge.
const turn = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const between = (p, q, r) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
function cross(p1, p2, p3, p4) {
  const d1 = turn(p3, p4, p1), d2 = turn(p3, p4, p2), d3 = turn(p1, p2, p3), d4 = turn(p1, p2, p4);
  if (d1 !== d2 && d3 !== d4) return true;
  return (d1 === 0 && between(p3, p4, p1)) || (d2 === 0 && between(p3, p4, p2)) || (d3 === 0 && between(p1, p2, p3)) || (d4 === 0 && between(p1, p2, p4));
}
function toEdge(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy, t = long ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long)) : 0;
  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
}
function quick(a, b, r) {
  const c = [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]];
  if (toRect(a[0], a[1], r) === 0 || toRect(b[0], b[1], r) === 0 || c.some((p, i) => cross(a, b, p, c[(i + 1) % 4]))) return 0;
  return Math.min(toRect(a[0], a[1], r), toRect(b[0], b[1], r), ...c.map((p) => toEdge(p, a, b)));
}
// Is a point inside a ring? By how many times the ring winds around it.
function wound(ring, x, y) {
  let n = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], side = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]);
    if (a[1] <= y) { if (b[1] > y && side > 0) n++; } else if (b[1] <= y && side < 0) n--;
  }
  return n !== 0;
}
const edgesOf = (rings) => rings.flatMap((ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]]));

// The smallest distance between any edge of the drawn outlines and the sides of the map or a keepOut rectangle.
// A rectangle lying inside an outline counts as touching.
function clearance(rings, view, distance = slow) {
  let least = Infinity;
  for (const ring of rings) for (const [x, y] of ring) least = Math.min(least, x, view.width - x, y, view.height - y);
  for (const r of view.keepOut || []) {
    for (const [a, b] of edgesOf(rings)) least = Math.min(least, distance(a, b, r));
    if (rings.some((ring) => wound(ring, (r.left + r.right) / 2, (r.top + r.bottom) / 2))) least = 0;
  }
  return least;
}
// The same question for many placements of the same outlines: is this one allowed? Rings are in pixels around their own middle.
function judge(rings, view) {
  const edges = edgesOf(rings).map(([a, b]) => ({ a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) }));
  const box = boxAround(rings), gap = view.gap == null ? GAP : view.gap, keep = view.keepOut || [];
  const allowed = (x, y, slack = 1e-6) => {
    if (x + box.x0 < gap - slack || x + box.x1 > view.width - gap + slack || y + box.y0 < gap - slack || y + box.y1 > view.height - gap + slack) return false;
    for (const k of keep) {
      const r = { left: k.left - x, right: k.right - x, top: k.top - y, bottom: k.bottom - y };
      if (box.x0 - r.right >= gap || r.left - box.x1 >= gap || box.y0 - r.bottom >= gap || r.top - box.y1 >= gap) continue;      // nowhere near
      for (const e of edges) {
        if (e.x0 - r.right >= gap || r.left - e.x1 >= gap || e.y0 - r.bottom >= gap || r.top - e.y1 >= gap) continue;
        if (quick(e.a, e.b, r) < gap - slack) return false;
      }
      if (rings.some((ring) => wound(ring, (r.left + r.right) / 2, (r.top + r.bottom) / 2))) return false;
    }
    return true;
  };
  // Every placement on a grid that keeps the outlines on the map at all.
  const grid = (step) => {
    const out = [], x0 = gap - box.x0, x1 = view.width - gap - box.x1, y0 = gap - box.y0, y1 = view.height - gap - box.y1;
    const line = (a, b) => { const l = []; for (let v = a; v < b; v += step) l.push(v); if (b >= a - 1e-6) l.push(Math.max(a, b)); return l; };
    for (const y of line(y0, y1)) for (const x of line(x0, x1)) out.push([x, y]);
    return out;
  };
  return { allowed, grid };
}
// The outlines at a zoom, in pixels around the middle of the box around them.
function sized(shapes, zoom) {
  const s = 256 * 2 ** zoom, rings = ringsOf(shapes).map((ring) => ring.map(([lon, lat]) => [X(lon) * s, Y(lat) * s])), [mx, my] = middleOf(rings);
  return rings.map((ring) => ring.map(([x, y]) => [x - mx, y - my]));
}

// ---- What lies over the map -----------------------------------------------------
// A menu at the top left (across the top on a phone), a dock at the bottom right, a chip at the bottom left beside the menu,
// a button at the top right, the credits along the bottom right, and a card 34rem wide at the bottom in the middle.
function overlays(W, H, { menuWide = 352, menuTall = 0.5, card = 0 } = {}) {
  const phone = W < 768, wide = phone ? W : menuWide, tall = Math.round(H * menuTall), cardWide = Math.min(544, W - 24);
  const beside = phone || tall < H - 70 ? 12 : wide + 12, top = phone ? tall + 12 : 12;
  const keep = [
    { left: 0, top: 0, right: wide, bottom: tall },
    { left: W - 12 - 66, top: H - 36 - 200, right: W - 12, bottom: H - 36 },
    { left: beside, top: H - 12 - 46, right: beside + 260, bottom: H - 12 },
    { left: W - 12 - 140, top, right: W - 12, bottom: top + 48 },
    { left: W - 420, top: H - 24, right: W, bottom: H },
  ];
  if (card) keep.push({ left: (W - cardWide) / 2, top: H - card, right: (W + cardWide) / 2, bottom: H });
  return { width: W, height: H, keepOut: keep };
}
const SIZES = [[1920, 1080], [1366, 768], [1280, 720], [1180, 820], [820, 1180], [1024, 768], [768, 1024], [390, 780]];
const SETS = [
  ['short menu', { menuWide: 336, menuTall: 0.42 }], ['tall menu', { menuWide: 368, menuTall: 1 }], ['menu and card', { menuWide: 352, menuTall: 0.7, card: 230 }],
  ['menu and low card', { menuWide: 360, menuTall: 0.55, card: 150 }],
];
// On a phone the menu takes at most 60% of the height, and less with a card open.
const cases = SIZES.flatMap(([W, H]) => SETS.map(([name, set]) => ({ name: W + '×' + H + ' ' + name, view: overlays(W, H, W < 768 ? { ...set, menuTall: Math.min(set.menuTall, 0.6) / (set.card ? 2 : 1) } : set) })));

// Shapes for the made-up cases, given in pixels at zoom 14 around a spot on the farm.
const Z0 = 14, S0 = 256 * 2 ** Z0, HOME = [X(-91.668), Y(43.25)];
const shape = (...rings) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon',
  coordinates: rings.map((ring) => [...ring, ring[0]].map(([x, y]) => [lonOf(HOME[0] + x / S0), latOf(HOME[1] + y / S0)])) } }] });
const square = (half) => shape([[-half, -half], [half, -half], [half, half], [-half, half]]);
const DIAMOND = shape([[0, -200], [200, 0], [0, 200], [-200, 0]]), ELL = shape([[-200, -200], [0, -200], [0, 0], [200, 0], [200, 200], [-200, 200]]);
// The ride as data/route.json packs it, and a made-up one far outside the outlines.
const unpack = (file) => file.segments.map((flat) => { let lat = 0, lon = 0; const line = []; for (let i = 0; i < flat.length; i += 2) { lat += flat[i]; lon += flat[i + 1]; line.push([lon / 1e6, lat / 1e6]); } return line; });
const FAR = [Array.from({ length: 200 }, (_, i) => [-91.55 + i * 0.0004, 43.31 + Math.sin(i / 9) * 0.002])];

// The answers for the real outlines, worked out before any ride is read (see "the ride plays no part").
const VIEWS = cases.map((c) => c.view);
const before = VIEWS.map((v) => JSON.stringify(Fit.frame(parcels, v)));
const answers = VIEWS.map((v) => Fit.frame(parcels, v));

const tests = [];
const test = (name, run) => tests.push([name, run]);

// ---- The measuring sticks themselves ------------------------------------------
test('the two ways of measuring an edge against a rectangle agree', () => {
  let k = 11;
  const next = () => { k = (k * 48271) % 2147483647; return k / 2147483647; };
  for (let i = 0; i < 4000; i++) {
    const r = { left: 40, top: 30, right: 40 + next() * 60, bottom: 30 + next() * 60 }, a = [next() * 200 - 30, next() * 200 - 30], b = i % 9 ? [next() * 200 - 30, next() * 200 - 30] : [a[0] + next() * 80, a[1]];
    assert.ok(Math.abs(slow(a, b, r) - quick(a, b, r)) < 1e-7, JSON.stringify([a, b, r, slow(a, b, r), quick(a, b, r)]));
  }
  assert.strictEqual(quick([0, 0], [100, 100], { left: 40, top: 40, right: 60, bottom: 60 }), 0);
  assert.ok(Math.abs(quick([0, 50], [50, 0], { left: 40, top: 40, right: 60, bottom: 60 }) - Math.hypot(15, 15)) < 1e-12);
});

// ---- (a) Clear of everything ----------------------------------------------------
test('(a) the real outlines stay ' + GAP + ' px clear of the map\'s sides and of everything over it, at ' + cases.length + ' sizes and layouts', () => {
  assert.strictEqual(ringsOf(parcels).length, 22, 'rings in data/parcels.geojson');
  assert.strictEqual(ringsOf(parcels).flat().length, 426, 'corners in data/parcels.geojson');
  const zooms = [];
  cases.forEach((c, i) => {
    const out = answers[i];
    assert.ok(out && out.clear > 0, c.name + ': no placement was found: ' + JSON.stringify(out));
    const rings = drawn(parcels, out, c.view), least = clearance(rings, c.view);
    assert.ok(least >= GAP - 1e-6, c.name + ': an outline comes within ' + least + ' px');
    assert.ok(Math.abs(least - out.clear) < 1e-4, c.name + ': "clear" says ' + out.clear + ', measured ' + least);
    assert.ok(Math.abs(clearance(rings, c.view, quick) - least) < 1e-6, c.name + ': the two measures disagree');
    zooms.push(out.zoom);
  });
  assert.ok(Math.min(...zooms) > 12 && Math.max(...zooms) < 16, 'zooms ' + zooms);
  return 'zooms ' + Math.min(...zooms).toFixed(3) + ' to ' + Math.max(...zooms).toFixed(3);
});
test('(a) whole edges are measured, not only their corners', () => {
  // A diamond: its slanting edges pass the corner of the rectangle far from any of its own corners.
  const view = { width: 800, height: 800, keepOut: [{ left: 0, top: 0, right: 330, bottom: 330 }] };
  const out = Fit.frame(DIAMOND, view), rings = drawn(DIAMOND, out, view), least = clearance(rings, view);
  const corners = Math.min(...rings.flat().map(([x, y]) => toRect(x, y, view.keepOut[0])));
  assert.ok(least >= GAP - 1e-6 && least < GAP + 1e-3, 'clearance ' + least);
  assert.ok(corners > 5 * GAP, 'the nearest corner is ' + corners + ' px away, so only an edge can be what touches');
  const plain = Fit.frame(DIAMOND, { width: 800, height: 800 });
  assert.ok(out.zoom < plain.zoom - 0.05, 'the rectangle must cost some zoom: ' + out.zoom + ' against ' + plain.zoom);
});
test('(a) a rectangle may sit in a notch of the outlines, but not inside one', () => {
  // An L: a 400 px square with its top right quarter missing. The block in the corner of the map fits in the notch at the plain fit.
  const view = { width: 600, height: 600, keepOut: [{ left: 400, top: 0, right: 600, bottom: 200 }] };
  const out = Fit.frame(ELL, view), plain = Fit.frame(ELL, { width: 600, height: 600 });
  assert.ok(Math.abs(out.zoom - plain.zoom) < 1e-9 && Math.abs(out.zoom - (Z0 + Math.log2(576 / 400))) < 1e-9, 'zoom ' + out.zoom);
  assert.ok(clearance(drawn(ELL, out, view), view) >= GAP - 1e-6);
  // A small rectangle in the middle of the map: every edge of a big square would be far from it, yet it would lie inside the square.
  const big = square(200), inner = { width: 800, height: 800, keepOut: [{ left: 380, top: 380, right: 420, bottom: 420 }] };
  const beside = Fit.frame(big, inner), rings = drawn(big, beside, inner);
  assert.ok(clearance(rings, inner) >= GAP - 1e-6, 'clearance ' + clearance(rings, inner));
  // The square ends up cornerwise from the rectangle, its corner 12 px from the rectangle's corner: its side is 380 - 12 - 12 / √2.
  assert.ok(Math.abs(beside.zoom - (Z0 + Math.log2((368 - GAP / Math.SQRT2) / 400))) < 1e-6, 'the square must shrink to fit beside it: zoom ' + beside.zoom);
  assert.ok(beside.zoom < Fit.frame(big, { width: 800, height: 800 }).zoom - 0.1);
});

// ---- (b) No closer view exists ----------------------------------------------------
test('(b) 2% closer, no placement on a 1 px grid is allowed, for the real outlines at every size and layout', () => {
  let tried = 0, control = 0;
  cases.forEach((c, i) => {
    const out = answers[i], closer = judge(sized(parcels, out.zoom + Math.log2(1.02)), c.view);
    for (const [x, y] of closer.grid(1)) { tried++; assert.ok(!closer.allowed(x, y), c.name + ': 2% closer still fits with the middle of the outlines at ' + x + ', ' + y); }
    // The same search does find a placement at the answer's own zoom, and plenty 2% farther out.
    const at = middleOf(drawn(parcels, out, c.view)), here = judge(sized(parcels, out.zoom), c.view), farther = judge(sized(parcels, out.zoom - Math.log2(1.02)), c.view);
    assert.ok(here.allowed(at[0], at[1], 1e-4), c.name + ': the answer itself is not allowed');
    const found = farther.grid(1).filter(([x, y]) => farther.allowed(x, y)).length;
    assert.ok(found > 0, c.name + ': the grid search finds nothing even 2% farther out');
    control += found;
  });
  return tried + ' placements tried, none allowed; ' + control + ' allowed 2% farther out';
});
test('(b) 0.2% closer, nothing within 5 px of the answer is allowed on a 0.1 px grid', () => {
  let tried = 0;
  cases.forEach((c, i) => {
    const out = answers[i], at = middleOf(drawn(parcels, out, c.view)), closer = judge(sized(parcels, out.zoom + Math.log2(1.002)), c.view);
    for (let y = at[1] - 5; y <= at[1] + 5; y += 0.1) for (let x = at[0] - 5; x <= at[0] + 5; x += 0.1) { tried++; assert.ok(!closer.allowed(x, y), c.name + ': 0.2% closer still fits at ' + x + ', ' + y); }
  });
  return tried + ' placements tried';
});
test('(b) the made-up shapes are as close as they can be', () => {
  for (const [name, shapes, view] of [
    ['diamond', DIAMOND, { width: 800, height: 800, keepOut: [{ left: 0, top: 0, right: 330, bottom: 330 }] }],
    ['L with a block too big for its notch', ELL, { width: 600, height: 600, keepOut: [{ left: 250, top: 0, right: 600, bottom: 350 }] }],
    ['square beside a rectangle', square(200), { width: 800, height: 800, keepOut: [{ left: 380, top: 380, right: 420, bottom: 420 }] }],
  ]) {
    const out = Fit.frame(shapes, view), closer = judge(sized(shapes, out.zoom + Math.log2(1.02)), view);
    assert.ok(out.clear > 0 && clearance(drawn(shapes, out, view), view) >= GAP - 1e-6, name + ': not clear');
    for (const [x, y] of closer.grid(1)) assert.ok(!closer.allowed(x, y), name + ': 2% closer still fits at ' + x + ', ' + y);
  }
});

// ---- (c) The ride plays no part ---------------------------------------------------
test('(c) the ride plays no part in the view', () => {
  // Read the real ride only now.
  const real = unpack(read('data/route.json'));
  assert.ok(real.flat().length > 1000 && FAR[0].length === 200);
  globalThis.route = { real, far: FAR };          // loaded, and in plain sight
  try {
    // 1. With the rides loaded, every answer is the same, to the byte.
    VIEWS.forEach((v, i) => assert.strictEqual(JSON.stringify(Fit.frame(parcels, v)), before[i], 'the answer changed once the ride was loaded'));
    // 2. Handed the rides along with the outlines, as lines and points, it still answers the same: only outlines are read.
    const lines = (ride) => ride.map((line) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }));
    const extra = [...lines(real), ...lines(FAR), { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: FAR } }, { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: FAR[0][0] } }];
    const mixed = { type: 'FeatureCollection', features: [...parcels.features, ...extra], route: real, track: FAR };
    VIEWS.forEach((v, i) => assert.strictEqual(JSON.stringify(Fit.frame(mixed, { ...v, route: real, track: FAR, bounds: boxOf(FAR.flat()) })), before[i], 'a ride handed in beside the outlines changed the answer'));
    // 3. The check above can tell: drawn as an outline, the far ride does change the answer.
    const wrong = { type: 'FeatureCollection', features: [...parcels.features, { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...FAR[0], FAR[0][0]]] } }] };
    assert.ok(Fit.frame(wrong, VIEWS[0]).zoom < JSON.parse(before[0]).zoom - 0.5, 'an outline far away should have changed the answer');
    // 4. frame() takes the outlines and the view, and its file names nothing else that could reach it.
    assert.strictEqual(Fit.frame.length, 2);
    const named = fs.readFileSync(path.join(root, 'fit.js'), 'utf8').match(/\b(route|gpx|track|ride|trail|tiles?|fields?|crops?|fetch|document|require|import)\b/gi);
    assert.strictEqual(named, null, 'fit.js mentions ' + named);
  } finally { delete globalThis.route; }
});
test('(c) farm.box in data/stats.json is the box around the outlines, and nothing of the ride', () => {
  const box = read('data/stats.json').farm.box, corners = ringsOf(parcels).flat(), round = (b) => b.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6));
  assert.deepStrictEqual(box, round(boxOf(corners)));
  assert.notDeepStrictEqual(box, round(boxOf([...corners, ...FAR[0]])), 'the box must not take in a ride outside the outlines');
  assert.notDeepStrictEqual(box, round(boxOf(unpack(read('data/route.json')).flat())), 'the box must not be the box of the ride');
  for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) assert.ok(corners.some((p) => Math.abs(p[1 - j] - box[k][j]) < 1e-9), 'each side of the box touches a corner of an outline');
  return JSON.stringify(box);
});

// ---- (d) In the middle of what is allowed --------------------------------------------
// The rule, worked out by trying every placement on a grid: the middle of the box around all allowed placements, or the
// allowed placement nearest to it.
function expected(shapes, view, zoom, step) {
  const j = judge(sized(shapes, zoom), view), ok = j.grid(step).filter(([x, y]) => j.allowed(x, y, 1e-4));
  if (!ok.length) return null;
  const b = boxAround([ok]), mid = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  if (j.allowed(mid[0], mid[1])) return { at: mid, count: ok.length, nearest: false };
  return { at: ok.reduce((a, p) => (Math.hypot(p[0] - mid[0], p[1] - mid[1]) < Math.hypot(a[0] - mid[0], a[1] - mid[1]) ? p : a)), count: ok.length, nearest: true };
}
test('(d) a square with room to spare sits in the middle of the room', () => {
  const sq = square(50), open = { width: 1000, height: 400 }, out = Fit.frame(sq, open), at = middleOf(drawn(sq, out, open));
  assert.ok(Math.abs(out.zoom - (Z0 + Math.log2(376 / 100))) < 1e-9, 'zoom ' + out.zoom);
  assert.ok(Math.abs(at[0] - 500) < 1e-6 && Math.abs(at[1] - 200) < 1e-6, 'at ' + at);
  assert.strictEqual(out.clear, GAP);
  // A menu 300 px wide down the left side: the square may be anywhere from 500 to 800 across, so it goes at 650.
  const menu = { ...open, keepOut: [{ left: 0, top: 0, right: 300, bottom: 400 }] }, beside = Fit.frame(sq, menu), to = middleOf(drawn(sq, beside, menu));
  assert.ok(Math.abs(beside.zoom - out.zoom) < 1e-9);
  assert.ok(Math.abs(to[0] - 650) < 0.01 && Math.abs(to[1] - 200) < 1e-6, 'at ' + to);
  // Two things over the map, and a gap of 20: from 100 + 20 + 180 to 850 - 20 - 180, so at 475.
  const both = { ...open, gap: 20, keepOut: [{ left: 0, top: 0, right: 100, bottom: 400 }, { left: 850, top: 100, right: 1000, bottom: 300 }] }, mid = Fit.frame(sq, both), spot = middleOf(drawn(sq, mid, both));
  assert.ok(Math.abs(mid.zoom - (Z0 + Math.log2(360 / 100))) < 1e-9 && Math.abs(spot[0] - 475) < 0.01, 'zoom ' + mid.zoom + ' at ' + spot);
});
test('(d) where the middle is not allowed, the nearest allowed placement is taken', () => {
  // A small square held at zoom 14 by maxZoom, and a card a little above the middle of the map. The middle of all allowed placements
  // is the middle of the map, under the card; the nearest way out is down: 230 + 12 + 20 = 262.
  const sq = square(20), view = { width: 600, height: 400, maxZoom: 14, keepOut: [{ left: 200, top: 150, right: 400, bottom: 230 }] };
  const out = Fit.frame(sq, view), at = middleOf(drawn(sq, out, view));
  assert.strictEqual(out.zoom, 14);
  assert.ok(Math.abs(at[0] - 300) < 0.01 && Math.abs(at[1] - 262) < 0.01, 'at ' + at);
  const grid = expected(sq, view, 14, 1);
  assert.ok(grid.nearest && Math.hypot(grid.at[0] - at[0], grid.at[1] - at[1]) < 1.5, 'the grid says ' + grid.at + ', frame() says ' + at);
});
test('(d) the real outlines sit in the middle of what each layout allows', () => {
  let roomy = 0, tight = 0;
  cases.forEach((c, i) => {
    // Where the outlines fill the map from top to bottom or from side to side, the placements left lie along one line: try them 0.1 px apart.
    const out = answers[i], at = middleOf(drawn(parcels, out, c.view)), b = boxAround(sized(parcels, out.zoom));
    const line = Math.min(c.view.width - 2 * GAP - (b.x1 - b.x0), c.view.height - 2 * GAP - (b.y1 - b.y0)) < 1e-3, grid = expected(parcels, c.view, out.zoom, line ? 0.1 : 1);
    // Where the outlines are wedged in, a grid finds nothing or next to nothing, and there is no middle to choose.
    if (!grid || grid.count < 40) { tight++; return; }
    roomy++;
    assert.ok(Math.hypot(grid.at[0] - at[0], grid.at[1] - at[1]) < (line ? 0.2 : 1.5), c.name + ': the grid says ' + grid.at + (grid.nearest ? ' (nearest allowed)' : '') + ', frame() says ' + at);
  });
  assert.ok(roomy >= 6, 'only ' + roomy + ' layouts with room to choose in');
  return roomy + ' layouts with room to choose in, ' + tight + ' wedged in';
});

// ---- The rest of what it promises -----------------------------------------------------
test('the same question always gets the same answer, and Polygon or MultiPolygon makes no difference', () => {
  VIEWS.forEach((v, i) => assert.strictEqual(JSON.stringify(Fit.frame(parcels, v)), before[i]));
  const one = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: parcels.features.map((f) => f.geometry.coordinates) } }] };
  VIEWS.forEach((v, i) => assert.strictEqual(JSON.stringify(Fit.frame(one, v)), before[i]));
});
test('with the whole map covered, it falls back to the sides of the map and says clear: 0', () => {
  const view = { width: 1366, height: 768, keepOut: [{ left: 0, top: 0, right: 1366, bottom: 768 }] }, out = Fit.frame(parcels, view), plain = Fit.frame(parcels, { width: 1366, height: 768 });
  assert.strictEqual(out.clear, 0);
  assert.strictEqual(plain.clear, GAP);
  assert.deepStrictEqual([out.center, out.zoom], [plain.center, plain.zoom]);
  const b = boxAround(drawn(parcels, out, view));
  assert.ok(b.x0 >= GAP - 1e-6 && b.y0 >= GAP - 1e-6 && b.x1 <= 1366 - GAP + 1e-6 && b.y1 <= 768 - GAP + 1e-6, JSON.stringify(b));
  assert.strictEqual(Fit.frame({ type: 'FeatureCollection', features: [] }, view), null);
  assert.strictEqual(Fit.frame(parcels, { width: 0, height: 768 }), null);
});
test('maxZoom is never passed, and things off the map are ignored', () => {
  const sq = square(20), out = Fit.frame(sq, { width: 800, height: 600, maxZoom: 15.25, keepOut: [{ left: -300, top: 0, right: 0, bottom: 600 }, { left: 0, top: 600, right: 800, bottom: 700 }] }), at = middleOf(drawn(sq, out, { width: 800, height: 600 }));
  assert.strictEqual(out.zoom, 15.25);
  assert.ok(Math.abs(at[0] - 400) < 1e-6 && Math.abs(at[1] - 300) < 1e-6, 'at ' + at);
  assert.ok(Fit.frame(sq, { width: 800, height: 600 }).zoom <= 18);
});
test('it is quick enough to run on every resize: under 30 ms for the real outlines', () => {
  const times = cases.map((c) => { let best = Infinity; for (let i = 0; i < 5; i++) { const t = process.hrtime.bigint(); Fit.frame(parcels, c.view); best = Math.min(best, Number(process.hrtime.bigint() - t) / 1e6); } return best; });
  const worst = Math.max(...times), slowest = cases[times.indexOf(worst)].name;
  assert.ok(worst < 30, 'the slowest layout took ' + worst.toFixed(1) + ' ms (' + slowest + ')');
  return 'slowest ' + worst.toFixed(1) + ' ms (' + slowest + '), typical ' + times.sort((a, b) => a - b)[times.length >> 1].toFixed(1) + ' ms';
});

let bad = 0;
for (const [name, run] of tests) {
  try { const note = run(); console.log('PASS  ' + name + (note ? '  [' + note + ']' : '')); } catch (e) { bad++; console.log('FAIL  ' + name + '\n      ' + e.message); }
}
console.log(bad ? bad + ' failed' : tests.length + ' passed');
process.exitCode = bad ? 1 : 0;
