'use strict';
// world.js: Decorah and its interiors. Landmarks sit roughly where they do in real life, squeezed to a walkable size.
const MAPS = {};
function newMap(id, w, h, fill, o = {}) { return MAPS[id] = { id, w, h, g: new Uint8Array(w * h).fill(fill), solid: new Uint8Array(w * h), objs: [], warps: [], crit: [], things: [], labels: [], ...o }; }
const F = (m, x, y, w, h, t) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < m.w && j < m.h) m.g[j * m.w + i] = t; };
const gAt = (m, x, y) => x < 0 || y < 0 || x >= m.w || y >= m.h ? VOID : m.g[y * m.w + x];
const block = (m, x, y, w = 1, h = 1) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < m.w && j < m.h) m.solid[j * m.w + i] = 2; };
// put(): x,y is the tile the object stands on. sw = solid width in tiles (0 = walk through)
function put(m, img, x, y, o = {}) { const ob = { img, x: x * T + 8 - (img.width >> 1), y: (y + 1) * T, ...o }; m.objs.push(ob); const sw = o.sw == null ? 1 : o.sw; if (sw) block(m, x - (sw - 1 >> 1), y - ((o.sh || 1) - 1), sw, o.sh || 1); return ob; }
function bld(m, x, y, o) {
  const img = building(o), d = o.d || Math.max(2, Math.round(img.height / 16) - 2);
  m.objs.push({ img, x: x * T, y: (y + 1) * T }); block(m, x, y - d + 1, o.w, d);
  const dx = x * T + (o.dx == null ? o.w * T / 2 : o.dx * T + 8), dy = (y + 1) * T;
  if (o.name) m.labels.push({ name: o.name, x: dx, y: dy + 6 });
  if (o.to) m.warps.push({ x: dx - 11, y: dy - 2, w: 22, h: 12, up: 1, to: o.to, tx: o.tx2, ty: o.ty2 });
  return { dx, dy };
}
function line(m, pts, r, t) { for (let i = 0; i < pts.length - 1; i++) { const [a, b] = pts[i], [c, d] = pts[i + 1], n = Math.hypot(c - a, d - b) * 2; for (let k = 0; k <= n; k++) { const x = a + (c - a) * k / n, y = b + (d - b) * k / n; for (let j = Math.floor(y - r); j <= y + r; j++) for (let q = Math.floor(x - r); q <= x + r; q++) if (Math.hypot(q - x, j - y) <= r && q >= 0 && j >= 0 && q < m.w && j < m.h) m.g[j * m.w + q] = t; } } }
function forest(m, x, y, w, h, p, kinds) {
  const ok = (a, b) => { const t = gAt(m, a, b); return t === G || t === WD || t === FL; };
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
    if (rnd() > p || !ok(i, j) || m.solid[j * m.w + i] || !ok(i - 1, j) || !ok(i + 1, j) || !ok(i, j + 1) || !ok(i, j - 1) || !ok(i, j - 2)) continue;
    if (m.keep.some(k => Math.abs(k[0] - i) < 2 && Math.abs(k[1] - j) < 2) || m.solid[j * m.w + i - 1] === 3 || m.solid[(j - 1) * m.w + i] === 3) continue;
    const k = kinds[rnd() * kinds.length | 0], img = k === 'bush' ? A.bush : k === 'rock' ? A.rock : A[k][rnd() * A[k].length | 0];
    m.objs.push({ img, x: i * T + 8 - (img.width >> 1) + (rnd() * 4 - 2 | 0), y: (j + 1) * T - 1, tree: k !== 'bush' && k !== 'rock' }); m.solid[j * m.w + i] = 3;
  }
}
const finish = m => { for (let i = 0; i < m.g.length; i++) if (SOLID.has(m.g[i])) m.solid[i] = 1; return m; };

// Real facts, checked against Wikipedia, Visit Decorah, Vesterheim and Luther College.
const CARDS = [
  ['vest', 'town', 46, 61, 'Vesterheim', 'The name means "western home" in Norwegian. The museum holds more than 33,000 artifacts and 12 historic buildings.'],
  ['water', 'town', 74, 66, 'Water Street', 'Downtown Decorah has more than 75 shops and businesses. The district joined the National Register of Historic Places in 2017.'],
  ['court', 'town', 86, 79, 'The county seat', 'Decorah became the seat of Winneshiek County in 1851. The 2020 census counted 7,587 people.'],
  ['mill', 'town', 40, 60, 'The Old Stone Mill', 'Built in 1851 and now part of Heritage Park, the Painter-Bernatz Mill is commonly believed to be the oldest building in town.'],
  ['porter', 'town', 56, 82, 'Porter House', 'A brick Italianate house built in 1867. The Porters loved to travel, and the museum keeps their natural history collection.'],
  ['phelps', 'town', 19, 57, 'Phelps Park', 'The city\'s oldest park sits on the river bluff. The neighborhood beside it is a historic district with houses from the 1850s on.'],
  ['river', 'town', 52, 51, 'The Upper Iowa River', 'It runs 156 miles from southeastern Minnesota to the Mississippi. Eagles, herons, vultures and swallows are common along the way.'],
  ['luther', 'town', 24, 17, 'Luther College', 'Norwegian immigrants founded it in 1861 with 16 students. Classes moved to Decorah the next year.'],
  ['organ', 'town', 33, 31, 'The organ', 'The big organ in the Center for Faith and Life has 65 ranks of pipes and three keyboards. It was built in 1978, with a case of solid oak.'],
  ['library', 'town', 40, 18, 'Preus Library', 'About 320,000 volumes live here. Before 1969 the college library was Koren Hall, just across the lawn.'],
  ['spring', 'town', 58, 19, 'Dunning\'s Spring', 'The first mill in Decorah was built here in 1849. Later it became the Decorah Marble Works. The waterfall outlasted them both.'],
  ['ice', 'icecave', 7, 5, 'The Ice Cave', 'Ice starts forming in January or February and usually lasts until late August. It is one of the largest ice caves in the Midwest.'],
  ['crater', 'town', 117, 26, 'The crater', 'About 470 million years ago a meteorite landed here. The crater is nearly four miles wide, and it is buried, so nobody noticed until recently.'],
  ['fossil', 'town', 116, 46, 'Named after the town', 'Fossils from the buried crater include a sea creature called Pentecopterus decorahensis.'],
  ['trail', 'town', 114, 66, 'Trout Run Trail', 'A paved loop of about 11 miles. It crosses trout streams five times, and it is open all year.'],
  ['hatch', 'town', 98, 105, 'The fish hatchery', 'Visitors can buy a handful of fish feed for 25 cents. The eagles\' nest is just across the road.'],
  ['name', 'town', 52, 97, 'Where the name comes from', 'The town is named for Waukon Decorah, a Ho-Chunk leader. A Ho-Chunk village stood here from about 1840 until the U.S. government forced its people out in 1848.'],
  ['paper', 'town', 101, 85, 'The Decorah Posten', 'Until 1972, one of the largest Norwegian-language newspapers in the country was published right here.'],
  ['fest', 'town', 70, 80, 'Nordic Fest', 'It began in 1967 and grew out of the Luther College Women\'s Club\'s yearly party for Norwegian Constitution Day.'],
  ['seed', 'town', 104, 74, 'Seed Savers Exchange', 'Six miles from town, the 890-acre Heritage Farm keeps heirloom seeds alive. It has more than 13,000 members around the world.'],
  ['drift', 'town', 8, 104, 'The Driftless Area', 'The last glaciers missed this corner of Iowa. That is why it has bluffs and springs instead of flat fields.'],
  // added with the festival days
  ['stabbur', 'park', 16, 36, 'The stabbur', 'A storehouse for food, built on stone pillars to keep out mice. Hans Erikson built this one in Byron, Minnesota. It moved here in 1988.'],
  ['koren', 'park', 35, 32, 'One room, one winter', 'In the winter of 1853 to 1854, four adults and two children shared this one-room log house. Elisabeth Koren wrote it all down in her diary.'],
  ['church', 'park', 45, 36, 'The church that came along', 'The museum was looking for an altar carved by Osten Pladsen, and ended up with the whole church. It moved here from North Dakota in 1992.'],
  ['school', 'park', 44, 20, 'The Rovang schoolhouse', 'Built in 1879. Children of Norwegian immigrants came for two weeks each term to keep up their language, reading, writing and religion.'],
  ['gruff', 'park', 38, 7, 'De tre bukkene Bruse', 'That is "The Three Billy Goats Gruff" in Norwegian. Asbj\u00f8rnsen and Moe printed it with their other folktales in the 1840s.'],
  ['mabes', 'town', 101, 61, 'Mabe\'s Pizza', 'It began in 1953 as a small lunchroom. Four generations of the same family later, it is on Water Street and still going.'],
  ['troutrun', 'town', 116, 103, 'Trout Run', 'The stream is stocked every week from April through October. Of all the trout in Iowa, only the brook trout is native.'],
  ['kano', 'town', 34, 51, 'Kanol\u00f8pet', 'The Nordic Fest canoe race runs on Friday evening, from Pulpit Rock Campground to the Twin Bridges. Two people to a canoe.'],
  ['single', 'town', 82, 24, 'Dirt trails', 'The wooded hills north of the river are laced with mountain bike trails. Van Peenen, the largest park in town, covers 120 acres.']
].map(a => ({ id: a[0], map: a[1], x: a[2], y: a[3], title: a[4], text: a[5] }));
const NISSER = [['n1', 'town', 12, 22], ['n2', 'town', 43, 33], ['n3', 'town', 68, 15], ['n4', 'town', 94, 26], ['n5', 'town', 122, 9], ['n6', 'town', 10, 70], ['n7', 'town', 36, 74], ['n8', 'town', 108, 58], ['n9', 'town', 119, 96], ['n10', 'town', 26, 106], ['n11', 'museum', 42, 3], ['n12', 'luther', 57, 4], ['n13', 'park', 9, 6], ['n14', 'park', 36, 25], ['n15', 'town', 71, 25], ['n16', 'town', 43, 53]].map(a => ({ id: a[0], map: a[1], x: a[2], y: a[3] }));
const LAMPS = [50, 56, 62, 68, 74, 82, 88, 94];

function buildTown() {
  const m = newMap('town', 128, 112, G, { music: 'town', keep: [] });
  m.keep = [...CARDS.slice(0, 21), ...NISSER.slice(0, 12)].filter(c => c.map === 'town').map(c => [c.x, c.y]); // later finds get their own clearings
  // woods and bluffs
  F(m, 48, 2, 80, 35, WD); F(m, 0, 0, 128, 3, WD); F(m, 0, 0, 4, 112, WD); F(m, 7, 54, 28, 22, G); F(m, 0, 103, 94, 9, WD);
  F(m, 52, 8, 22, 6, CL); F(m, 80, 10, 18, 7, CL); F(m, 102, 5, 14, 5, CL); F(m, 108, 18, 18, 4, CL); F(m, 8, 52, 26, 3, CL); F(m, 6, 52, 3, 14, CL);
  F(m, 12, 56, 3, 1, G);
  // water
  const river = [[-2, 41], [14, 43], [26, 46], [38, 47], [50, 45], [62, 44], [76, 46], [92, 44], [108, 40], [130, 38]];
  line(m, river, 2.8, WA); line(m, [[63, 14], [63, 24], [61, 32], [62, 44]], 1.1, WA); F(m, 61, 13, 5, 4, WA);
  line(m, [[121, 112], [121, 98], [118, 84], [122, 64], [120, 40]], 1.2, WA);
  // roads, walks and the trail loop
  F(m, 42, 62, 60, 3, RD); F(m, 42, 60, 60, 2, SW); F(m, 42, 65, 60, 2, SW);
  F(m, 30, 83, 80, 3, RD); F(m, 30, 82, 80, 1, SW); F(m, 30, 86, 80, 1, SW); F(m, 40, 96, 62, 2, RD); F(m, 40, 95, 62, 1, SW);
  F(m, 46, 34, 3, 28, RD); F(m, 6, 34, 43, 3, RD); F(m, 40, 65, 3, 33, RD); F(m, 66, 65, 3, 33, RD); F(m, 98, 65, 3, 33, RD); F(m, 42, 62, 3, 3, RD);
  F(m, 50, 50, 62, 2, TR); F(m, 111, 50, 2, 52, TR); F(m, 5, 100, 108, 2, TR); F(m, 4, 38, 2, 64, TR); F(m, 4, 36, 2, 3, TR); F(m, 49, 37, 55, 2, TR); F(m, 48, 50, 3, 2, TR);
  F(m, 88, 38, 2, 13, TR); F(m, 88, 51, 2, 9, SW); F(m, 70, 98, 2, 3, TR);
  F(m, 24, 14, 3, 20, SW); F(m, 10, 20, 2, 14, SW); F(m, 33, 17, 3, 17, SW); F(m, 10, 21, 26, 2, SW); F(m, 60, 18, 2, 19, DT); F(m, 87, 17, 2, 21, DT); F(m, 113, 22, 2, 16, DT); F(m, 104, 36, 10, 2, DT);
  F(m, 34, 83, 7, 2, SW); F(m, 26, 72, 2, 12, SW); F(m, 26, 83, 8, 2, SW); F(m, 14, 64, 14, 2, SW); F(m, 14, 57, 2, 8, SW); F(m, 72, 77, 14, 5, PZ); F(m, 68, 78, 4, 2, SW);
  F(m, 12, 93, 28, 2, SW); F(m, 94, 98, 2, 3, SW); F(m, 96, 107, 14, 2, SW); F(m, 110, 100, 3, 9, SW);
  // bridges
  for (let y = 40; y < 51; y++) for (const [x, w] of [[46, 3], [88, 2], [4, 2]]) for (let i = 0; i < w; i++) if (gAt(m, x + i, y) === WA || gAt(m, x + i, y) === RD && y > 41 && y < 49 && x === 46) F(m, x + i, y, 1, 1, BR);
  F(m, 60, 37, 5, 2, BR); F(m, 4, 38, 2, 9, BR); F(m, 119, 100, 5, 2, BR);
  for (let x = 116; x < 126; x++) if (gAt(m, x, 101) === WA) F(m, x, 100, 1, 2, BR);
  // Luther College
  bld(m, 19, 13, { w: 13, f: 3, wall: 'brick', col: '#a5533f', rc: '#4f5a6b', tower: 'tower', roof: 'gable', name: 'Main, Luther College', arch: 1, cols: 1 });
  bld(m, 7, 19, { w: 8, f: 2, col: '#c49a6a', roof: 'flat', name: 'Koren Hall', arch: 1, cols: 1 });
  bld(m, 31, 16, { w: 9, f: 2, wall: 'stone', col: '#cfc3a6', roof: 'flat', name: 'Preus Library', n: 7 });
  bld(m, 19, 32, { w: 13, f: 2, col: '#b67a55', rc: '#5a6a72', rh: 34, steep: .8, name: 'Center for Faith and Life', to: 'luther', tx2: 30, ty2: 36, tower: 'steeple', tx: 11, noground: 1, door: '#6d95b8' });
  bld(m, 6, 32, { w: 9, f: 4, col: '#a8674c', roof: 'flat', name: 'Residence hall' }); bld(m, 36, 32, { w: 8, f: 2, col: '#b98a68', roof: 'flat', name: 'Dahl Centennial Union', awn: '#24407e' });
  // Vesterheim and Heritage Park
  bld(m, 48, 59, { w: 11, f: 3, col: '#a84f3a', roof: 'flat', name: 'Vesterheim', arch: 1, sign: 'rose', to: 'museum', tx2: 22, ty2: 25, d: 4, dx: 5 });
  bld(m, 34, 59, { w: 5, f: 2, wall: 'stone', col: '#c9b48a', rc: '#6b5846', name: 'Old Stone Mill, 1851', d: 3 }); put(m, A.canoe, 36, 63, { sw: 3 });
  bld(m, 34, 70, { w: 5, f: 1, wall: 'log', col: '#7d5a3c', rc: '#5d8f4a', name: 'Valdres House, about 1795', d: 3 });
  // Water Street shops
  bld(m, 60, 59, { w: 5, f: 2, col: '#8a5a7a', roof: 'flat', awn: '#5a3a8a', sign: 'quilt', name: 'Red-Roxy Quilt Co.', to: 'quilt', tx2: 7, ty2: 8, d: 3 });
  bld(m, 66, 59, { w: 5, f: 2, col: '#4f7a72', roof: 'flat', awn: '#2f5f57', sign: 'book', name: 'Dragonfly Books', to: 'books', tx2: 7, ty2: 8, d: 3 });
  bld(m, 72, 59, { w: 5, f: 2, col: '#c98a5a', roof: 'flat', awn: '#d9507a', sign: 'candy', name: 'Pinter\'s Candies & Gifts', to: 'candy', tx2: 7, ty2: 8, d: 3 });
  bld(m, 78, 59, { w: 9, f: 4, col: '#9c4a3a', roof: 'flat', arch: 1, awn: '#24407e', sign: 'bed', name: 'Hotel Winneshiek', to: 'hotel', tx2: 7, ty2: 8, d: 5 });
  bld(m, 91, 59, { w: 7, f: 2, col: '#6f8f5a', roof: 'flat', awn: '#3f7f42', sign: 'leaf', name: 'Oneota Community Food Co-op', to: 'coop', tx2: 7, ty2: 8, d: 3 });
  // courthouse, Porter House, church
  bld(m, 73, 76, { w: 12, f: 3, wall: 'stone', col: '#d3c4a0', rc: '#7a7f8a', roof: 'gable', rh: 18, tower: 'clock', cols: 1, name: 'Winneshiek County Courthouse', d: 5 });
  bld(m, 57, 81, { w: 7, f: 2, col: '#b8644a', rc: '#5a4a5a', arch: 1, name: 'Porter House Museum', chim: 1, d: 4 }); bld(m, 47, 81, { w: 7, f: 2, wall: 'stone', col: '#cdbb93', rc: '#5b6a4f', tower: 'steeple', arch: 1, name: 'Broadway church', d: 4 });
  // homes
  bld(m, 57, 94, { w: 7, f: 2, wall: 'siding', col: '#e8d9a8', rc: '#8a4f3f', chim: 1, name: 'Home', to: 'home', tx2: 8, ty2: 10, door: '#2f6f5e', d: 4 }); bld(m, 71, 94, { w: 4, f: 1, wall: 'siding', col: '#cfd8d8', rc: '#5a6a72', name: 'Garage', d: 3, door: '#8a8f9b' });
  [[44, '#a8c4c8', '#4f5a6b'], [77, '#d8a48a', '#5a4a5a'], [86, '#b8c8a0', '#6b4a3a']].forEach(a => bld(m, a[0], 94, { w: 7, f: 2, wall: 'siding', col: a[1], rc: a[2], chim: 1, d: 4 }));
  [[32, 81, '#d8c0c8', '#5a6a72'], [88, 81, '#c8b48a', '#7a3f3a'], [103, 81, '#a8b8d0', '#4a4a5a']].forEach(a => bld(m, a[0], a[1], { w: 6, f: 2, wall: 'siding', col: a[2], rc: a[3], chim: 1, d: 4 }));
  // west side, farm and hatchery
  bld(m, 14, 91, { w: 11, f: 2, wall: 'barn', col: '#5b5b66', rc: '#3a3a46', roof: 'flat', sign: 'mug', name: 'Toppling Goliath Brewing', d: 4 });
  F(m, 102, 54, 8, 14, CR); F(m, 114, 70, 3, 12, CR); bld(m, 102, 73, { w: 6, f: 2, wall: 'barn', col: '#b03a34', rc: '#6b6b78', name: 'Seed Savers seed stand', d: 4 });
  bld(m, 100, 104, { w: 7, f: 1, wall: 'stone', col: '#c9b48a', rc: '#4f6a5a', sign: 'fish', name: 'Decorah Fish Hatchery', d: 3 }); F(m, 86, 104, 3, 6, WA); F(m, 91, 104, 3, 6, WA); F(m, 85, 103, 11, 1, SW); F(m, 85, 110, 11, 1, SW); F(m, 95, 103, 1, 8, SW);
  put(m, A.nest, 115, 95, {}); m.labels.push({ name: 'The eagles\' nest', x: 115 * T, y: 97 * T });
  put(m, A.gazebo, 22, 61, { sw: 3 }); put(m, A.bench, 14, 57, { sw: 0 }); m.labels.push({ name: 'Phelps Park overlook', x: 15 * T, y: 58 * T }, { name: 'Dunning\'s Spring', x: 61 * T, y: 20 * T }, { name: 'College Drive bridge', x: 47.5 * T, y: 49 * T }, { name: 'Courthouse Square', x: 79 * T, y: 80 * T }, { name: 'Heritage Park', x: 40 * T, y: 65 * T });
  // ice cave mouth
  m.objs.push({ img: paint(30, 26, g => { E(g, 15, 16, 12, 12, '#6b5b40'); E(g, 15, 17, 9, 10, '#1a2433'); R(g, 8, 23, 15, 2, '#a9d8ea'); }, 0), x: 88 * T - 15, y: 17 * T }); m.warps.push({ x: 87.4 * T, y: 17 * T - 3, w: 20, h: 12, up: 1, to: 'icecave', tx: 7, ty: 9 }); m.labels.push({ name: 'Decorah Ice Cave', x: 88 * T, y: 18 * T });
  // street furniture
  LAMPS.forEach((x, i) => put(m, A.lamp, x, 61, { lamp: i })); [53, 71, 85].forEach(x => put(m, A.bench, x, 66, { sw: 0 }));
  [[30, 24], [15, 24], [40, 24]].forEach(p => put(m, A.lamp, ...p)); [[45, 88], [62, 88], [82, 88], [96, 88]].forEach(p => put(m, A.lamp, ...p));
  [[108, 61], [105, 77]].forEach(() => 0); m.cows = [[116, 58], [118, 74], [115, 78]];
  forest(m, 0, 0, 128, 7, .5, ['oak', 'pine', 'oak']); forest(m, 0, 0, 4, 112, .5, ['oak', 'pine']); forest(m, 48, 14, 80, 24, .28, ['oak', 'pine', 'birch', 'bush']); forest(m, 0, 102, 84, 10, .34, ['oak', 'pine', 'birch']); forest(m, 124, 36, 4, 76, .5, ['oak', 'pine']);
  forest(m, 6, 15, 38, 18, .07, ['oak', 'birch', 'oak', 'bush']); forest(m, 7, 55, 27, 36, .1, ['oak', 'birch', 'bush', 'rock']); forest(m, 43, 67, 56, 15, .05, ['oak', 'bush', 'birch']); forest(m, 28, 87, 82, 14, .05, ['oak', 'bush']); forest(m, 96, 40, 28, 72, .07, ['oak', 'birch', 'bush', 'rock']); forest(m, 50, 52, 36, 3, .1, ['bush', 'birch']);
  for (let i = 0; i < 260; i++) { const x = rnd() * 128 | 0, y = rnd() * 112 | 0; if (gAt(m, x, y) === G) F(m, x, y, 1, 1, FL); }
  festivalSites(m);
  for (let x = 0; x < 128; x++) { block(m, x, 0); block(m, x, 111); } for (let y = 0; y < 112; y++) { block(m, 0, y); block(m, 127, y); }
  return finish(m);
}
// Takes trees, bushes and rocks out of an area
function clearing(m, x, y, w, h) { m.objs = m.objs.filter(o => { const tx = (o.x + o.img.width / 2) / T | 0, ty = Math.round(o.y / T) - 1, hit = tx >= x && tx < x + w && ty >= y && ty <= y + h && (o.tree || o.img === A.bush || o.img === A.rock); if (hit) m.solid[ty * m.w + tx] = 0; return !hit; }); }

// Places the festival days need. They go in after the woods, so the rest of town keeps its shape.
const SINGLE = [[111, 34], [107, 31], [110, 27], [105, 23], [100, 26], [103, 31], [97, 33], [92, 29], [96, 23], [91, 20], [84, 21], [80, 26], [84, 31], [77, 33], [72, 29], [76, 23], [70, 21], [67, 27], [70, 34]];
const PORCHES = [[47.5, 95], [80.5, 95], [89.5, 95], [35, 82], [50.5, 82], [60.5, 82], [91, 82], [106, 82]];
function festivalSites(m) {
  [...CARDS.slice(21), ...NISSER.slice(12)].forEach(c => { if (c.map === 'town') clearing(m, c.x - 1, c.y - 1, 3, 4); });
  // Heritage Park gate, beside the Old Stone Mill
  clearing(m, 26, 57, 15, 8); F(m, 30, 61, 12, 2, DT); [27, 28, 33].forEach(x => put(m, A.fenceH, x, 60)); m.objs.push({ img: A.gate, x: 31 * T - 28, y: 61 * T }); block(m, 29, 60); block(m, 32, 60);
  m.labels.push({ name: 'Heritage Park gate', x: 31 * T, y: 62 * T }); m.warps.push({ x: 30 * T, y: 60 * T, w: 32, h: 15, up: 1, to: 'park', tx: 24, ty: 36 });
  // Pulpit Rock Campground, where the canoe race starts
  clearing(m, 33, 50, 12, 7); put(m, A.tent[0], 36, 53, { sw: 2 }); put(m, A.tent[1], 40, 54, { sw: 2 }); put(m, A.canoe, 38, 50, { sw: 3 }); m.labels.push({ name: 'Pulpit Rock Campground', x: 40 * T, y: 52 * T });
  // College Drive and downtown
  bld(m, 41, 58, { w: 4, f: 1, wall: 'siding', col: '#f3ead6', roof: 'flat', awn: '#d9507a', sign: 'cone', name: 'The Whippy Dip' }); m.things.push({ k: 'order', x: 42, y: 58, w: 2 }); F(m, 41, 59, 5, 1, SW);
  clearing(m, 60, 68, 7, 8); bld(m, 62, 73, { w: 4, f: 2, col: '#7f8a7a', roof: 'flat', awn: '#3a4a5a', sign: 'news', name: 'Decorah Leader', d: 3 }); F(m, 62, 74, 4, 1, SW);
  clearing(m, 94, 52, 8, 8); bld(m, 98, 59, { w: 4, f: 2, col: '#b5543f', roof: 'flat', awn: '#a8232f', sign: 'pizza', name: 'Mabe\'s Pizza', to: 'mabes', tx2: 7, ty2: 8, d: 3 });
  // fishing spots: the thing sits on the water, the sign on the bank
  [[120, 98, 119, 96, 'trout'], [120, 72, 118, 71, 'trout'], [70, 48, 72, 49, 'river'], [27, 50, 25, 51, 'river']].forEach(a => { clearing(m, a[2] - 2, a[3] - 2, 5, 6); m.things.push({ k: 'spot', x: a[0], y: a[1], water: a[4] }); put(m, A.fishSign, a[2], a[3], { sw: 0 }); });
  clearing(m, 56, 17, 5, 6); clearing(m, 109, 33, 5, 5);
  // the singletrack, cut through the woods north of the river
  const dirt = []; for (let i = 0; i < SINGLE.length - 1; i++) { const [a, b] = SINGLE[i], [c, d] = SINGLE[i + 1], n = Math.hypot(c - a, d - b) * 2; for (let k = 0; k <= n; k++) dirt.push([Math.round(a + (c - a) * k / n), Math.round(b + (d - b) * k / n)]); }
  dirt.push([70, 35], [70, 36]); for (const [x, y] of dirt) { clearing(m, x - 1, y - 1, 4, 4); for (const [i, j] of [[0, 0], [1, 0], [0, 1]]) if ([WD, G, FL].includes(gAt(m, x + i, y + j))) F(m, x + i, y + j, 1, 1, DT); }
}

// Heritage Park, the outdoor half of Vesterheim. The buildings are real, the floor plan is squeezed to fit.
const TROUGH = ['LLLLL', 'ILLLL', 'LLLIL'], TROUGH_START = ['20321', '01032', '20210'], TROUGH_DONE = ['12013', '00202', '30013'], TROUGH_FIXED = ['01', '32']; // fixed as column, row
function buildPark() {
  const m = newMap('park', 48, 40, G, { music: 'park', keep: [], nobike: 'Bikes wait at the gate. These buildings have been through enough.' });
  F(m, 0, 0, 48, 3, WD); F(m, 0, 0, 3, 15, WD); F(m, 45, 0, 3, 15, WD); F(m, 0, 18, 2, 22, WD); F(m, 46, 18, 2, 22, WD); F(m, 0, 38, 48, 2, WD);
  F(m, 0, 15, 48, 3, WA); F(m, 23, 14, 3, 5, DT); F(m, 23, 15, 3, 3, BR); F(m, 23, 18, 3, 22, DT); F(m, 3, 27, 42, 2, DT); F(m, 19, 33, 5, 2, DT); F(m, 30, 25, 2, 2, DT); F(m, 40, 25, 2, 2, DT); F(m, 33, 35, 12, 1, DT); F(m, 25, 35, 8, 1, DT);
  m.warps.push({ x: 23 * T, y: 38.7 * T, w: 48, h: 14, down: 1, to: 'town', tx: 31, ty: 61 });
  // the mill, its wheel and the troughs that feed it
  bld(m, 3, 25, { w: 5, f: 1, wall: 'log', col: '#7d5a3c', rc: '#5d8f4a', name: 'Norsvin Mill', d: 3 }); F(m, 10, 20, 10, 6, ST); m.things.push({ k: 'wheel', x: 8, y: 23, w: 2, h: 3 }, { k: 'pipe', x: 18, y: 18, w: 2, h: 2, shape: 'I', rot: 0, fixed: 1, feed: 1 });
  TROUGH.forEach((row, j) => [...row].forEach((shape, i) => { const rot = +TROUGH_START[j][i], done = +TROUGH_DONE[j][i], fixed = TROUGH_FIXED.includes(`${i}${j}`); m.things.push({ k: 'pipe', x: 10 + i * 2, y: 20 + j * 2, w: 2, h: 2, i, j, shape, rot: fixed ? done : rot, start: fixed ? done : rot, done, fixed }); }));
  put(m, A.sign, 20, 26, { look: ['TURN THE TROUGHS UNTIL THE WATER REACHES THE WHEEL.', 'The stone ones are bolted down. Knut Norsvin brought these millstones over from Norway, and his grandson gave the museum a mill to keep them in.'] });
  // smithy, school and church
  bld(m, 28, 24, { w: 6, f: 1, wall: 'log', col: '#6b4a34', rc: '#4a4038', chim: 1, name: 'Mikkelson-Skree Blacksmith Shop', d: 3 }); m.things.push({ k: 'anvil', x: 29, y: 26 });
  bld(m, 37, 24, { w: 7, f: 1, wall: 'siding', col: '#efe8d8', rc: '#6a4a44', chim: 1, name: 'Rovang Parochial Schoolhouse, 1879', d: 3 });
  bld(m, 37, 34, { w: 7, f: 2, wall: 'siding', col: '#f6f1e6', rc: '#4f5a6b', tower: 'steeple', arch: 1, name: 'Bethania Lutheran Church', d: 4 });
  bld(m, 29, 33, { w: 5, f: 1, wall: 'log', col: '#8a6544', rc: '#5b4a3a', chim: 1, name: 'Egge-Koren House, 1852', d: 3 });
  // the storehouse and its yard: mice leave through the gap in the west fence
  for (let x = 4; x < 19; x++) { put(m, A.fenceH, x, 30); put(m, A.fenceH, x, 37); } for (let y = 30; y < 38; y++) { if (y !== 33 && y !== 34) { put(m, A.fenceV, 3, y); put(m, A.fenceV, 19, y); } }
  put(m, A.stabbur, 11, 33, { sw: 4, sh: 2 }); m.labels.push({ name: 'Erikson-Hansen Stabbur', x: 11.5 * T, y: 35 * T }); put(m, A.cat, 14, 34, { sw: 0, look: 'The storehouse cat opens one eye, looks at the mice, and closes it again.' });
  put(m, A.sign, 20, 32, { look: 'STABBUR. A storehouse on stone pillars, so mice can\'t climb in. (Someone has added: "Nobody told them about the yard.")' });
  for (let i = 0; i < 7; i++) m.crit.push(['mouse', 5 + i * 2, i % 2 ? 31.8 : 36]);
  // well, hens, apple tree, cow
  put(m, A.well, 27, 31, { sw: 2 }); put(m, A.coop, 28, 37, { sw: 2 }); put(m, A.apples, 21, 37); put(m, A.fenceH, 34, 21); put(m, A.fenceH, 35, 21); put(m, A.fenceH, 36, 21);
  m.crit.push(['hen', 30, 36.6], ['hen', 31, 37], ['hen', 26.8, 36.2], ['cow', 35, 20.6]);
  [['ku', 35, 21], ['smie', 32, 24], ['kirke', 38, 34], ['bronn', 27, 31], ['hone', 28, 37], ['epletre', 21, 37]].forEach(a => m.things.push({ k: 'nail', id: a[0], x: a[1], y: a[2] }));
  // the meadow over the bridge
  m.things.push({ k: 'goats', x: 23, y: 15, w: 3, h: 2 }); [[16, 4], [16, 12], [32, 4], [32, 12]].forEach(p => put(m, A.hay, ...p)); m.objs.push({ img: A.gate, x: 24.5 * T - 28, y: 39 * T }); [[37, 9], [40, 9], [37, 11], [40, 11]].forEach(p => put(m, A.bench, ...p, { sw: 0 })); m.labels.push({ name: 'Story hour meadow', x: 39 * T, y: 10 * T });
  forest(m, 0, 0, 48, 4, .55, ['oak', 'pine', 'oak']); forest(m, 0, 0, 13, 15, .2, ['oak', 'birch', 'pine']); forest(m, 43, 0, 5, 15, .35, ['oak', 'pine']); forest(m, 0, 18, 3, 22, .5, ['oak', 'pine']); forest(m, 45, 18, 3, 22, .4, ['oak', 'birch']);
  CARDS.concat(NISSER).forEach(c => { if (c.map === 'park') clearing(m, c.x - 1, c.y - 1, 3, 4); }); clearing(m, 0, 32, 4, 5);
  for (let i = 0; i < 60; i++) { const x = rnd() * 48 | 0, y = rnd() * 40 | 0; if (gAt(m, x, y) === G) F(m, x, y, 1, 1, FL); }
  for (let x = 0; x < 48; x++) { block(m, x, 0); if (x < 23 || x > 25) block(m, x, 39); } for (let y = 0; y < 40; y++) { block(m, 0, y); block(m, 47, y); }
  return finish(m);
}
function room(m, x, y, w, h, t = WF) { F(m, x, y, w, h, t); }
function buildInteriors() {
  let m = newMap('home', 17, 13, WALL, { indoor: 1, music: 'home', wall: '#cfd9c4', floor: '#c08e5c' }); room(m, 1, 3, 15, 9); F(m, 6, 6, 5, 3, CP);
  put(m, A.sofa, 8, 5, { sw: 2 }); put(m, A.table, 13, 7, { sw: 2 }); put(m, A.bed, 2, 6, { sw: 2, sh: 2, bed: 1 }); put(m, A.rack[0], 5, 3, { sw: 2 }); [[14, 10], [13, 10], [14, 9], [3, 10], [11, 3]].forEach(p => put(m, A.box, ...p, { box: 1 })); m.warps.push({ x: 7.4 * T, y: 11.6 * T, w: 20, h: 10, down: 1, to: 'town', tx: 60, ty: 95 }); F(m, 7, 12, 2, 1, WF);
  const shop = (id, wall, rack, tx, col) => { const s = newMap(id, 15, 11, WALL, { indoor: 1, music: 'shop', wall, floor: '#b98652', carpet: col }); room(s, 1, 3, 13, 7); F(s, 6, 6, 3, 4, CP); put(s, A.counter, 7, 4, { sw: 4 }); [[2, 4], [12, 4], [2, 7], [12, 7]].forEach(p => put(s, A.rack[rack], ...p, { sw: 2 })); F(s, 7, 10, 1, 1, CP); s.warps.push({ x: 6.7 * T, y: 9.7 * T, w: 26, h: 10, down: 1, to: 'town', tx, ty: 60 }); return finish(s); };
  shop('quilt', '#d8c4dc', 1, 62, '#5a3a8a'); shop('books', '#bcd4cc', 0, 68, '#2f5f57'); shop('candy', '#f4d0d8', 2, 74, '#d9507a'); shop('hotel', '#e4d0a4', 0, 82, '#24407e'); shop('coop', '#d4e0b8', 3, 94, '#3f7f42'); shop('mabes', '#f2dcc0', 3, 99, '#b0303a');
  finish(MAPS.home);
  m = newMap('icecave', 15, 11, WALL, { indoor: 1, music: 'hush', wall: '#7d8fa8', trim: '#5b6b84' }); room(m, 2, 3, 11, 7, ST); F(m, 3, 3, 8, 3, ICE); F(m, 7, 10, 1, 1, ST); m.warps.push({ x: 6.7 * T, y: 9.7 * T, w: 26, h: 10, down: 1, to: 'town', tx: 87, ty: 18 }); finish(m);

  // ---- Vesterheim: lobby, crates, timeline, rosemaling, storage, gallery ----
  m = newMap('museum', 45, 28, WALL, { indoor: 1, music: 'museum', wall: '#d8c79c', trim: '#7a3f2a', floor: '#a8743f', carpet: '#8a2a3a' });
  room(m, 15, 15, 15, 11); F(m, 21, 15, 3, 11, CP); F(m, 22, 26, 1, 1, CP); room(m, 1, 15, 12, 11); room(m, 32, 15, 12, 11); room(m, 1, 3, 12, 9); room(m, 32, 3, 12, 9); room(m, 15, 3, 15, 9);
  F(m, 13, 20, 2, 2, WF); F(m, 30, 20, 2, 2, WF); F(m, 6, 12, 2, 3, WF); F(m, 37, 12, 2, 3, WF); F(m, 21, 12, 3, 3, CP);
  m.warps.push({ x: 21.7 * T, y: 25.7 * T, w: 26, h: 10, down: 1, to: 'town', tx: 53, ty: 60 });
  put(m, A.boat, 17, 20, { sw: 5, look: 'The TradeWind, a 25-foot wooden sailboat. Alton tries to picture an ocean in it, and has to look away.' }); put(m, A.case, 27, 17, { sw: 2, look: 'A carved mangle board. Young men once gave these to the women they hoped to marry. "I gave Solveig a waffle iron," you think.' }); put(m, A.loom, 27, 23, { sw: 2, look: 'A loom, strung and ready. The Folk Art School here teaches more than 100 classes a year.' });
  // crates (local grid origin 1,15)
  const Mx = 1, My = 15; [[3, 2], [6, 2], [9, 2]].forEach(p => m.things.push({ k: 'plate', x: Mx + p[0], y: My + p[1], set: 'crates' })); [[4, 6], [7, 6], [9, 6]].forEach(p => m.things.push({ k: 'crate', x: Mx + p[0], y: My + p[1], hx: Mx + p[0], hy: My + p[1] })); [[3, 3], [6, 3], [1, 5]].forEach(p => put(m, A.pedestal, Mx + p[0], My + p[1])); m.things.push({ k: 'reset', x: Mx + 11, y: My + 8 }, { k: 'gate', x: 6, y: 13, w: 2, id: 'crates' });
  // timeline
  [[34, 18, 1967, 'The Folk Art School. It opened in 1967 with two classes: Hardanger embroidery and rosemaling.'], [41, 18, 1795, 'The Valdres House, built about 1795 on a farm in Norway.'], [34, 23, 1877, 'The museum itself, founded in 1877.'], [41, 23, 1851, 'The Old Stone Mill, built in 1851.']].forEach(b => m.things.push({ k: 'bell', x: b[0], y: b[1], yr: b[2], text: b[3] })); m.things.push({ k: 'gate', x: 37, y: 13, w: 2, id: 'time' }); put(m, A.sign, 37, 16, { look: 'RING US FROM OLDEST TO NEWEST. (Whoever wrote this sign was having a nice day.)' });
  // rosemaling
  [[3, 5, 0], [9, 5, 1], [3, 9, 2], [9, 9, 3]].forEach(p => m.things.push({ k: 'pad', x: p[0], y: p[1], c: p[2] })); put(m, A.sign, 6, 3, { look: 'A painter\'s note: "Start with BLUE, then RED. Lay GOLD over both. RED again for the petals. Finish with GREEN."' });
  m.things.push({ k: 'chest', x: 38, y: 5, id: 'mheart', give: 'heart' }, { k: 'gate', x: 21, y: 13, w: 3, id: 'gallery' });
  put(m, A.shelf, 33, 3); put(m, A.crate, 34, 3); put(m, A.shelf, 42, 6); put(m, A.crate, 33, 10);
  m.pads = [[17, 5], [27, 5], [17, 10], [27, 10]]; m.pads.forEach(p => put(m, A.pedestal, ...p)); m.crit.push(['kit', 36, 9], ['kit', 40, 8], ['kit', 10, 24], ['kit', 5, 7]); finish(m);

  // ---- Luther: foyer, library stacks, service tunnel, practice rooms, organ loft ----
  m = newMap('luther', 60, 40, WALL, { indoor: 1, music: 'campus', wall: '#c9b8a0', trim: '#5b4632', floor: '#9c7650', carpet: '#24407e' });
  room(m, 22, 27, 17, 10); F(m, 29, 27, 3, 11, CP); room(m, 22, 3, 17, 12); room(m, 1, 21, 18, 16); room(m, 42, 21, 17, 16, ST); room(m, 2, 3, 15, 13); room(m, 42, 3, 17, 13, ST);
  F(m, 19, 31, 3, 2, WF); F(m, 39, 31, 3, 2, ST); F(m, 29, 15, 3, 12, CP); F(m, 8, 16, 2, 5, WF); F(m, 49, 16, 2, 5, ST); m.warps.push({ x: 29.7 * T, y: 37.4 * T, w: 26, h: 12, down: 1, to: 'town', tx: 25, ty: 33 });
  // library: shelves form three bays, compact shelving opens and closes with cranks
  for (let y = 22; y < 37; y++) for (const x of [13, 7]) if (!(x === 13 && y > 30 && y < 33) && !(x === 7 && y > 25 && y < 28)) put(m, A.shelf, x, y);
  for (let x = 1; x < 19; x += 1) if (x !== 8 && x !== 9) put(m, A.shelf, x, 21); [[16, 24], [16, 27], [10, 24], [10, 35], [3, 35]].forEach(p => put(m, A.shelf, ...p, { sw: 1 }));
  m.things.push({ k: 'lever', x: 17, y: 34, v: 'a' }, { k: 'tog', x: 13, y: 31, w: 1, h: 2, v: 'a', on: 1 }, { k: 'lever', x: 11, y: 33, v: 'b' }, { k: 'tog', x: 7, y: 26, w: 1, h: 2, v: 'b', on: 1 }, { k: 'lever', x: 2, y: 31, v: 'a' }, { k: 'tog', x: 8, y: 20, w: 2, h: 1, v: 'a', on: 0 }, { k: 'page', x: 9, y: 6, id: 'p1' });
  put(m, A.sign, 15, 29, { look: 'COMPACT SHELVING. Cranks move the shelves: one opens, another may close. Please check for freshmen before turning.' });
  F(m, 6, 21, 4, 1, WF); [6, 7, 8, 9].forEach(x => { m.solid[21 * 60 + x] = 0; }); m.objs = m.objs.filter(o => !(o.img === A.shelf && o.y === 22 * T && (o.x === 6 * T || o.x === 7 * T)));
  [[4, 5], [6, 5], [12, 5], [14, 5], [4, 9], [6, 9], [12, 9], [14, 9], [4, 13], [14, 13]].forEach(p => put(m, A.shelf, ...p));
  // tunnel (dark, steam)
  m.darkRect = [41, 2, 19, 36]; [[46, 24], [46, 25], [46, 26], [46, 27], [46, 28], [46, 29], [46, 30], [52, 36], [52, 35], [52, 34], [52, 33], [52, 32], [52, 31], [52, 30], [52, 29], [52, 28], [52, 27]].forEach(p => F(m, ...p, 1, 1, WALL)); F(m, 42, 12, 11, 1, WALL); F(m, 48, 7, 11, 1, WALL);
  [[43, 27, 0], [48, 33, .8], [48, 26, 1.6], [54, 29, .4], [54, 34, 1.2], [49, 17, 0], [54, 12, .9], [50, 9, 1.7], [45, 9, .3]].forEach(s => m.things.push({ k: 'steam', x: s[0], y: s[1], ph: s[2] })); m.things.push({ k: 'page', x: 51, y: 4, id: 'p2' }, { k: 'chest', x: 57, y: 14, id: 'lheart', give: 'heart' });
  m.crit.push(['bat', 48, 23], ['bat', 55, 25], ['bat', 56, 10], ['bat', 45, 5], ['bat', 9, 11]);
  // practice room is the foyer's west wall; the chimes repeat a tune
  [[24, 34, 0], [26, 34, 1], [34, 34, 2], [36, 34, 3]].forEach(c => m.things.push({ k: 'chime', x: c[0], y: c[1], c: c[2] })); m.things.push({ k: 'stand', x: 25, y: 29 }, { k: 'gate', x: 29, y: 25, w: 3, id: 'loft' });
  put(m, A.organ, 30, 5, { sw: 8, sh: 2 }); m.things.push({ k: 'pedal', x: 24, y: 8, c: 0 }, { k: 'pedal', x: 36, y: 8, c: 1 }, { k: 'pedal', x: 30, y: 12, c: 2 }); finish(m);
}
