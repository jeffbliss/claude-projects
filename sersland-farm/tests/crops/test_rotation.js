/* Turns a tablet while "Crop history" is open on the real maps, and checks that the colored picture, the year in the panel, the legend
   and the chosen field stay in step.   node tests/crops/test_rotation.js [http://localhost:8813/] [--root=folder] [--shots=folder] [--only=index.html]

   With no address the project folder is served to the browser directly, with no server. The hill map needs WebGL, which a headless
   browser draws in software, so that half is slow. Buttons are pressed with real pointer clicks and the map is tapped as a finger would.

   HOW IT FINDS THE PANEL: it presses a button named "Crop history", pressing the buttons named in WAYS first, in turn, until one is in
   sight. If the menu's words change, change WAYS. What the picture should look like is worked out here from data/crops/crops.json: a field
   read as one crop is that crop's color at 78% over the photo, a field read as several is stripes of their colors. */
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const args = process.argv.slice(2), given = args.find((a) => /^https?:/.test(a)), base = given || 'http://farm.test/', named = (word) => (args.find((a) => a.startsWith('--' + word + '=')) || '').slice(word.length + 3);
const shots = named('shots'), only = named('only'), root = named('root') || path.join(__dirname, '..', '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data/crops/crops.json'), 'utf8'));
const WAYS = [/^Show menu$/, /^More views and map details$/, /^Map tools and prints$/, /^Fields and soil$/];
const LAND = { width: 1180, height: 820 }, TALL = { width: 820, height: 1180 };

// ---- What should be on the map, from the data -----------------------------------------------------------------------------
const years = data.years.map((y) => y.year), fields = data.fields.features, color = Object.fromEntries(data.groups.map((g) => [g.id, g.color]));
color.green = color.hay;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const colorsOf = (p, i) => (p.reading[i].length ? p.reading[i].map((k) => color[k]) : ['#e9ece9', '#9aa39d']).map(rgb);
const ringsOf = (g) => (g.type === 'MultiPolygon' ? g.coordinates.flat() : g.coordinates);
const KY = 111132, KX = 111320 * Math.cos(43.24 * Math.PI / 180);
function inside(f, la, lo) {
  let inn = false;
  for (const r of ringsOf(f.geometry)) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [c, d] = r[j];
    if ((b > la) !== (d > la) && lo < (c - a) * (la - b) / (d - b) + a) inn = !inn;
  }
  return inn;
}
function toEdge(f, la, lo) {              // meters to the nearest outline
  let best = Infinity;
  for (const r of ringsOf(f.geometry)) for (let i = 1; i < r.length; i++) {
    const ax = (r[i - 1][0] - lo) * KX, ay = (r[i - 1][1] - la) * KY, dx = (r[i][0] - r[i - 1][0]) * KX, dy = (r[i][1] - r[i - 1][1]) * KY, long = dx * dx + dy * dy;
    const t = long ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / long)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
// The property lines are on the map when it opens, drawn over the colors, and several cross a field. Keep clear of them too.
const lines = JSON.parse(fs.readFileSync(path.join(root, 'data/parcels.geojson'), 'utf8')).features;
const toLine = (la, lo) => Math.min(...lines.map((f) => toEdge(f, la, lo)));
// Up to three places well inside each field, clear of its outline, of the property lines and of the letters painted at its middle.
const spots = fields.map((f) => {
  const [[s, w], [n, e]] = f.properties.bounds, [la0, lo0] = f.properties.label, found = [];
  for (let la = s; la <= n; la += 15 / KY) for (let lo = w; lo <= e; lo += 15 / KX) {
    if (!inside(f, la, lo)) continue;
    const edge = toEdge(f, la, lo), dx = Math.abs(lo - lo0) * KX, dy = Math.abs(la - la0) * KY;
    if (edge < 30 || (dx < 150 && dy < 70)) continue;
    found.push({ at: [la, lo], edge });
  }
  found.sort((a, b) => b.edge - a.edge);
  const kept = [];
  for (const c of found) if (kept.length < 3 && kept.every((k) => Math.hypot((k.at[0] - c.at[0]) * KY, (k.at[1] - c.at[1]) * KX) > 60) && toLine(c.at[0], c.at[1]) > 45) kept.push(c);
  return kept.map((k) => k.at);
});

// Is this pixel one of these colors laid at "alpha" over a photo of any color?
const fitsColor = (px, c, alpha, slack) => c.every((v, k) => px[k] >= alpha * v - slack && px[k] <= alpha * v + (1 - alpha) * 255 + slack);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const lab = await browser.newPage();                // reads the screenshots
  const pixels = (png, blocks) => lab.evaluate(async ([b64, blocks]) => {
    const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const c = new OffscreenCanvas(bitmap.width, bitmap.height), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bitmap, 0, 0);
    return blocks.map(([px, py, half]) => { const d = x.getImageData(px - half, py - half, 2 * half + 1, 2 * half + 1).data, out = []; for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]); return out; });
  }, [png.toString('base64'), blocks]);
  let checked = 0;

  for (const name of ['index.html', 'maplibre.html'].filter((n) => !only || n === only)) {
    const context = await browser.newContext({ viewport: LAND, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (!given) await page.route(base + '**', (r) => {
      const file = path.join(root, decodeURIComponent(new URL(r.request().url()).pathname));
      return fs.existsSync(file) && fs.statSync(file).isFile() ? r.fulfill({ path: file }) : r.fulfill({ status: 404, body: '' });
    });
    // Listens to what the panel tells the map, without changing it.
    await page.addInitScript(() => {
      window.cropShows = [];
      let real;
      Object.defineProperty(window, 'FarmCrops', { configurable: true, get: () => real, set(v) {
        real = { ...v, create(place, d, options) {
          const told = { ...options, onShow(s) { window.cropShows.push({ year: s.year, field: s.field, title: s.title, drawn: Boolean(s.picture), legend: s.legend.map((l) => l.title) }); if (options.onShow) options.onShow(s); } };
          return (window.cropPanel = v.create(place, d, told));
        } };
      } });
    });
    const at = (what) => name + ', ' + what + ': ';
    await page.goto(base + name);
    await page.waitForFunction(() => window.farmMap, null, { timeout: 90000 }).catch(() => assert.fail(at('loading') + 'the map did not start. ' + errors.join('; ')));

    // Open it the way a visitor does.
    const crop = page.getByRole('button', { name: 'Crop history', exact: true }).first(), there = () => crop.isVisible().catch(() => false);
    for (let pass = 0; pass < 2 && !(await there()); pass++) {
      for (const way of WAYS) {
        if (await there()) break;
        const b = page.getByRole('button', { name: way }).or(page.locator('summary', { hasText: way })).first();
        if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(300); }
      }
    }
    assert(await there(), at('opening') + 'no button named "Crop history" was found. See WAYS at the top of this test.');
    await crop.click();
    await page.locator('.fk').waitFor({ timeout: 60000 });
    await page.waitForFunction(() => window.cropPanel && cropShows.length, null, { timeout: 30000 });
    // A menu may open it straight onto a field. Start from all of them.
    if (await page.evaluate(() => cropPanel.position().field)) await page.getByRole('button', { name: 'Show all fields', exact: true }).click();
    if (await page.evaluate((y) => cropPanel.position().year !== y, years.at(-1))) await page.evaluate((y) => cropPanel.showYear(y), years.at(-1));

    // The picture, the panel and the legend all tell the same year and field.
    async function inStep(what, year, field) {
      await page.waitForFunction(([y, f]) => { const s = cropShows.at(-1); return s && s.year === y && s.field === f; }, [year, field], { timeout: 30000 }).catch(() => {});
      const told = await page.evaluate(() => ({
        last: cropShows.at(-1), position: cropPanel.position(), year: document.querySelector('.fk-year').textContent.trim(), panel: document.querySelector('.fk').innerText,
        legend: (document.querySelector('#legend') || document.body).textContent, size: [innerWidth, innerHeight],
        fk: (() => { const r = document.querySelector('.fk').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })(),
      }));
      const i = years.indexOf(year), label = year + ' crop estimates';
      assert.deepEqual(told.position, { year, field }, at(what) + 'the panel is on another year or field');
      assert.deepEqual([told.last.year, told.last.field, told.last.drawn, told.last.title], [year, field, true, label], at(what) + 'the map was told something else');
      assert(told.last.legend.includes(label), at(what) + 'legend sections are ' + told.last.legend);
      assert.equal(told.year, String(year), at(what) + 'year in the panel');
      assert(told.legend.includes(label), at(what) + 'the legend on the page does not say "' + label + '"');
      for (const y of years) if (y !== year) assert(!told.legend.includes(y + ' crop estimates'), at(what) + 'the legend on the page still says ' + y);
      if (field) assert(told.panel.includes('Field ' + field + ' · '), at(what) + 'the panel does not lead with the field');
      else assert(/Choose a field on the map/.test(told.panel), at(what) + 'the panel does not ask for a field');
      assert(told.fk[0] >= 0 && told.fk[1] >= 0 && told.fk[2] <= told.size[0] + .5 && told.fk[3] <= told.size[1] + .5, at(what) + 'the panel is off the screen: ' + told.fk);
      assert(!/could not be drawn/.test(told.panel), at(what) + 'the panel says the picture failed');

      // The colors on the screen. The map may still be moving or loading, so look again for a while.
      let seen = 0, bad = [];
      for (let tries = 0; tries < 14; tries++) {
        await page.waitForTimeout(tries ? 700 : 300);
        const where = await page.evaluate(([spots, striped]) => spots.map((list, k) => list.map((p) => {
          const q = farmMap.point(p), x = Math.round(q.x), y = Math.round(q.y), r = farmMap.point([p[0] + 20 / 111132, p[1]]), m20 = Math.hypot(r.x - q.x, r.y - q.y);     // 20 meters on the screen
          // Stripes are about 20 meters wide, so a striped field needs a wider look to meet each of its colors.
          const half = Math.max(1, Math.floor(striped[k] ? Math.min(40, m20 * 2.25) : Math.min(6, m20)));
          if (!(x > half && y > half && x < innerWidth - half && y < innerHeight - half)) return null;
          // Only where the map itself is on top: not under the menu, the panel, the legend, or the map's own credit line and buttons.
          const map = document.querySelector('#map'), clear = (h) => h && map.contains(h) && !h.closest('.leaflet-control-container, .maplibregl-control-container');
          for (const [dx, dy] of [[0, 0], [-half, -half], [half, -half], [-half, half], [half, half]]) if (!clear(document.elementFromPoint(x + dx, y + dy))) return null;
          return [x, y, half, m20];
        })), [spots, fields.map((f) => f.properties.reading[i].length !== 1)]);
        const blocks = [], whose = [];
        where.forEach((list, k) => list.forEach((q) => { if (q) { blocks.push(q); whose.push(k); } }));
        const got = blocks.length ? await pixels(await page.screenshot(), blocks) : [];
        seen = new Set(whose).size;
        bad = [];
        for (const k of new Set(whose)) {
          const p = fields[k].properties, colors = colorsOf(p, i), alpha = field && p.field !== field ? .4 : .78, mine = got.filter((_, n) => whose[n] === k), all = mine.flat();
          // Seen from far off the stripes run together, and then only their mixture can be checked.
          const fine = blocks[whose.indexOf(k)][3] >= 4, low = colors[0].map((_, c) => Math.min(...colors.map((v) => v[c]))), high = colors[0].map((_, c) => Math.max(...colors.map((v) => v[c])));
          const mixed = (px) => px.every((v, c) => v >= alpha * low[c] - 14 && v <= alpha * high[c] + (1 - alpha) * 255 + 14);
          const one = (px) => colors.some((c) => fitsColor(px, c, alpha, 14));
          const hits = colors.map((c) => all.filter((px) => fitsColor(px, c, alpha, 14)).length / all.length);
          const any = Math.min(...mine.map((block) => block.filter(fine || colors.length < 2 ? one : mixed).length / block.length));
          if (any < (colors.length > 1 ? .5 : fine ? .8 : .6) || (fine && hits.some((h) => h < .04))) bad.push('field ' + p.field + ' (' + (p.reading[i].join('+') || 'unclear') + ': ' + hits.map((h) => Math.round(100 * h) + '%').join(', ') + ' of the pixels looked at, the worst place ' + Math.round(100 * any) + '%)');
        }
        if (seen >= (field ? 1 : 3) && !bad.length) break;
      }
      if (shots) await page.screenshot({ path: path.join(shots, name.replace('.html', '') + '-' + what.replace(/\W+/g, '-') + '.png') });
      assert(seen >= (field ? 1 : 3), at(what) + 'only ' + seen + ' fields could be looked at');
      assert(!bad.length, at(what) + 'the colors on the map are not those of ' + year + ': ' + bad.join('; '));
      if (field) assert(spots[field - 1].length, 'field ' + field + ' has no place to look at');
      checked++;
    }
    const turn = async (size, what, year, field) => { await page.setViewportSize(size); await inStep(what, year, field); };

    const last = years.at(-1), earlier = years.at(-2);
    await inStep('opened', last, null);
    await turn(TALL, 'turned upright', last, null);
    await turn(LAND, 'turned back', last, null);
    await page.getByRole('button', { name: 'Earlier year' }).click();
    await inStep('a year earlier', earlier, null);
    await turn(TALL, 'a year earlier, upright', earlier, null);
    await turn(LAND, 'a year earlier, turned back', earlier, null);

    // Pick a field with a finger on the map: the largest whose middle is in sight.
    const pickable = await page.evaluate((list) => list.map(([n, p]) => {
      const q = farmMap.point(p), h = document.elementFromPoint(q.x, q.y);
      return h && document.querySelector('#map').contains(h) && !h.closest('.leaflet-control-container, .maplibregl-control-container') ? [n, q.x, q.y] : null;
    }).filter(Boolean), fields.map((f) => [f.properties.field, f.properties.label]));
    pickable.sort((a, b) => fields[b[0] - 1].properties.acres - fields[a[0] - 1].properties.acres);
    assert(pickable.length, at('picking') + 'no field is in sight');
    const [n, x, y] = pickable[0];
    await page.touchscreen.tap(x, y);
    await inStep('field ' + n, earlier, n);
    await turn(TALL, 'field ' + n + ', upright', earlier, n);
    await page.getByRole('button', { name: 'Later year' }).click();
    await inStep('field ' + n + ', upright, a year later', last, n);
    await turn(LAND, 'field ' + n + ', turned back', last, n);
    await page.getByRole('button', { name: 'Show all fields', exact: true }).click();
    await inStep('all fields again', last, null);

    // The check can tell one year from another: the same screen does not pass for a year whose crops were different.
    const i = years.length - 1, other = years.findIndex((_, k) => fields.filter((f) => String(f.properties.reading[k]) !== String(f.properties.reading[i])).length > 8);
    const where = await page.evaluate((spots) => spots.map((list) => list.map((p) => { const q = farmMap.point(p), h = document.elementFromPoint(q.x, q.y); return h && document.querySelector('#map').contains(h) && !h.closest('.leaflet-control-container, .maplibregl-control-container') ? [Math.round(q.x), Math.round(q.y)] : null; })), spots);
    const blocks = [], whose = [];
    where.forEach((list, k) => list.forEach((q) => { if (q) { blocks.push([q[0], q[1], 1]); whose.push(k); } }));
    const got = await pixels(await page.screenshot(), blocks);
    const wrong = got.filter((block, k) => { const colors = colorsOf(fields[whose[k]].properties, other); return block.filter((px) => colors.some((c) => fitsColor(px, c, .78, 14))).length / block.length < .5; }).length;
    assert(wrong > 5, at('control') + 'the picture of ' + years[i] + ' also passes for ' + years[other]);

    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('.fk').waitFor({ state: 'detached', timeout: 10000 });
    assert.deepEqual(errors, [], name);
    await context.close();
  }
  await browser.close();
  console.log('crop history through ' + checked + ' turns and steps on ' + (only || 'both maps') + ': ok');
})().catch((e) => { console.error(e); process.exit(1); });
