// Builds data/lakes.json: the outlines of the world's larger lakes, as TopoJSON, from Natural Earth (public domain).
//
//   node tools/build-lakes.mjs [folder for the download]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SOURCE = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_10m_lakes.geojson';
const OUTPUT = new URL('../data/lakes.json', import.meta.url);
const MIN_LAKE = 400, MIN_ISLAND = 25; // Square kilometres.
const TOLERANCE = 0.004, STEP = 0.001; // Degrees: how far a simplified shore may stray, and the grid it is stored on.

const folder = process.argv[2] ?? join(tmpdir(), 'city-atlas'), file = join(folder, 'lakes.json');
await mkdir(folder, { recursive: true });
const text = await readFile(file, 'utf8').catch(async () => {
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`${SOURCE} answered ${response.status}`);
  const body = await response.text();
  await writeFile(file, body);
  return body;
});

/** Square kilometres inside a ring, taking the Earth as flat across it. */
function area(ring) {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  return Math.abs(sum) / 2 * 111.2 ** 2 * Math.cos(ring[0][1] * Math.PI / 180);
}

/** Drops the points that a straight line between their neighbours comes close enough to (Douglas-Peucker). */
function simplify(points) {
  const keep = new Set([0, points.length - 1]), spans = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop(), [ax, ay] = points[from], [bx, by] = points[to], squash = Math.cos(ay * Math.PI / 180);
    const dx = (bx - ax) * squash, dy = by - ay, length = dx * dx + dy * dy;
    let worst = TOLERANCE, at = 0;
    for (let i = from + 1; i < to; i++) {
      const x = (points[i][0] - ax) * squash, y = points[i][1] - ay, t = length ? Math.max(0, Math.min(1, (x * dx + y * dy) / length)) : 0;
      const off = Math.hypot(x - t * dx, y - t * dy);
      if (off > worst) { worst = off; at = i; }
    }
    if (at) { keep.add(at); spans.push([from, at], [at, to]); }
  }
  return points.filter((_, i) => keep.has(i));
}

const arcs = [], geometries = [];
for (const { geometry } of JSON.parse(text).features) {
  for (const [shore, ...islands] of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) {
    if (area(shore) < MIN_LAKE) continue;
    const rings = [shore, ...islands.filter(island => area(island) >= MIN_ISLAND)].map(ring => {
      let px = 0, py = 0;
      const steps = simplify(ring).map(([lon, lat]) => { const x = Math.round(lon / STEP), y = Math.round(lat / STEP), step = [x - px, y - py]; px = x; py = y; return step; });
      return [arcs.push(steps.filter(([dx, dy], i) => !i || dx || dy)) - 1];
    });
    geometries.push({ type: 'Polygon', arcs: rings });
  }
}
await writeFile(OUTPUT, JSON.stringify({ type: 'Topology', transform: { scale: [STEP, STEP], translate: [0, 0] }, objects: { lakes: { type: 'GeometryCollection', geometries } }, arcs }) + '\n');
console.log(`${geometries.length} lakes, ${arcs.reduce((sum, arc) => sum + arc.length, 0)} points.`);
