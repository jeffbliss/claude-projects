// Checks the water tracer (water.js) and the model it reads (data/flow.png). Run: node tests/water/test.js
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const W = require('../../water.js');
const data = (f) => path.join(__dirname, '../../data', f);

// Just enough PNG for flow.png: 8-bit RGB, not interlaced.
function readPng(file) {
  const b = fs.readFileSync(file), idat = [];
  let width, height;
  for (let p = 8; p < b.length;) {
    const n = b.readUInt32BE(p), kind = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + n);
    if (kind === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); assert.deepStrictEqual([...body.subarray(8)], [8, 2, 0, 0, 0]); }
    if (kind === 'IDAT') idat.push(body);
    p += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = width * 3, px = Buffer.alloc(row * height), out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const a = x >= 3 ? px[y * row + x - 3] : 0, u = y ? px[(y - 1) * row + x] : 0, c = x >= 3 && y ? px[(y - 1) * row + x - 3] : 0;
      const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c);
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f];
    }
  }
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) { out[j] = px[i]; out[j + 1] = px[i + 1]; out[j + 2] = px[i + 2]; out[j + 3] = 255; }
  return { width, height, out };
}

const tests = [];
const test = (name, run) => tests.push([name, run]);

// A one-row strip of ground: each cell is [direction, end code]. 3 is east, 7 is west.
const real = JSON.parse(fs.readFileSync(data('flow.json')));
function strip(cells) {
  const info = { ...real, width: cells.length, height: 1, baseFeet: 900 };
  return { info, data: Uint8Array.from(cells.flatMap(([down, end], i) => [50 - i, down, end, 255])) };
}
const from = (flow, c, ...more) => W.trace(flow, ...W.place(flow, c, 0), ...more);

test('each end reason is the one recorded where the drop stops, however short the path', () => {
  ['unknown', 'sinkhole', 'edge', 'hollow', 'nodata'].forEach((reason, code) => {
    for (const steps of [0, 1, 2, 5]) {
      const flow = strip([...Array(steps).fill([3, code]), [0, code]]), r = from(flow, 0);
      assert.strictEqual(r.end, reason);
      assert.strictEqual(r.path.length, steps + 1);
      assert.strictEqual(r.fall, steps);
      assert.strictEqual(W.sentence(r).includes('end in a sinkhole') || W.sentence(r).includes('low point of a sinkhole'), reason === 'sinkhole');
    }
  });
});
test('a model that sends water off the grid, or round in circles, is not called a sinkhole', () => {
  assert.strictEqual(from(strip([[3, 1], [3, 1]]), 0).end, 'unknown');
  assert.strictEqual(from(strip([[3, 1], [7, 1]]), 0).end, 'limit');
  assert.strictEqual(from(strip([[3, 1], [3, 1], [0, 1]]), 0, 2).end, 'sinkhole', 'reaching the end in exactly the last allowed step counts');
  assert.strictEqual(from(strip([[3, 1], [3, 1], [0, 1]]), 0, 1).end, 'limit');
});
test('a start off the grid is outside', () => {
  for (const at of [[43.2, -91.667], [43.3, -91.667], [43.25, -91.8], [43.25, -91.5]]) assert.strictEqual(W.trace(flow, ...at).end, 'outside');
});
test('every reason has its own plain sentence', () => {
  const all = W.ENDS.filter((e) => e !== 'limit').map((end) => W.sentence({ end, path: [[0, 0], [0, 0]], run: 100, fall: 1 }));
  assert.strictEqual(new Set(all).size, all.length);
  for (const s of all) assert.ok(/^[A-Z].*\.$/.test(s) && !/undefined|NaN|1 feet/.test(s), s);
});

const png = readPng(data('flow.png')), flow = { info: real, data: png.out };
const { width, height } = png, N = width * height;
test('the model matches its description', () => {
  assert.deepStrictEqual([width, height], [real.width, real.height]);
  assert.deepStrictEqual(real.ends, W.ENDS.slice(0, 5));
});

// Follow every cell at once: a cell ends where its downhill neighbour ends. Loops would leave cells unvisited.
const DC = [0, 0, 1, 1, 1, 0, -1, -1, -1], DR = [0, -1, -1, 0, 1, 1, 1, 0, -1];
test('all ' + N.toLocaleString('en-US') + ' cells reach a stopping cell with the end recorded for them', () => {
  const stop = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    const seen = [];
    let j = i;
    while (stop[j] < 0) {
      const d = png.out[j * 4 + 1] & 15;
      assert.ok(d <= 8);
      seen.push(j);
      if (!d) { stop[j] = j; break; }
      const c = j % width + DC[d], r = Math.floor(j / width) + DR[d];
      assert.ok(c >= 0 && r >= 0 && c < width && r < height, 'cell ' + j + ' points off the grid');
      j = r * width + c;
      assert.ok(seen.length <= 30000, 'loop, or a path longer than the tracer follows, from cell ' + i);
    }
    for (const k of seen) stop[k] = stop[j];
  }
  for (let i = 0; i < N; i++) if (png.out[i * 4 + 2] !== png.out[stop[i] * 4 + 2]) assert.fail('cell ' + i + ' is recorded wrongly');
  // Stopping cells are on the rim, or were marked as a sinkhole or a hollow on purpose.
  const ends = {};
  for (let i = 0; i < N; i++) {
    if (stop[i] !== i) continue;
    const c = i % width, r = Math.floor(i / width), rim = !c || !r || c === width - 1 || r === height - 1, { end } = W.cell(flow, c, r);
    assert.ok(end === 'sinkhole' || (rim ? end === 'edge' : end === 'hollow'), end + ' at ' + c + ',' + r);
    ends[end] = (ends[end] || 0) + 1;
  }
  // Two outlines that overlap can share one low point.
  assert.ok(ends.sinkhole <= real.sinkholes && ends.sinkhole >= real.sinkholes - 12, JSON.stringify(ends) + ' for ' + real.sinkholes);
  assert.strictEqual(ends.hollow, real.hollows);
});
const agree = (c, r) => {
  const t = W.trace(flow, ...W.place(flow, c, r));
  assert.strictEqual(t.end, W.cell(flow, c, r).end, c + ',' + r);
  return t;
};
test('the tracer agrees with the record at every cell on the rim and one step in', () => {
  let short = 0;
  for (let c = 0; c < width; c++) for (const r of [0, 1, height - 2, height - 1]) { const t = agree(c, r); if (t.end === 'edge' && t.path.length === 2) short++; }
  for (let r = 0; r < height; r++) for (const c of [0, 1, width - 2, width - 1]) { const t = agree(c, r); if (t.end === 'edge' && t.path.length === 2) short++; }
  assert.ok(short > 2000, 'one-step paths off the edge, the ones once called sinkholes: ' + short);
});
test('the tracer agrees with the record on a scatter of 6,000 cells', () => {
  const seen = {};
  for (let i = 0, k = 7; i < 6000; i++) { k = (k * 48271) % 2147483647; const t = agree(k % width, Math.floor(k / width) % height); seen[t.end] = (seen[t.end] || 0) + 1; }
  assert.ok(seen.sinkhole && seen.edge && seen.hollow, JSON.stringify(seen));
});

let bad = 0;
for (const [name, run] of tests) {
  try { run(); console.log('ok    ' + name); } catch (e) { bad++; console.log('FAIL  ' + name + '\n      ' + e.message); }
}
console.log(bad ? bad + ' failed' : tests.length + ' passed');
process.exitCode = bad ? 1 : 0;
