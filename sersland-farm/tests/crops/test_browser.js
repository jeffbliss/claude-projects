/* Drives the "Crop history" panel and the field record page in a headless browser, with no server.   node tests/crops/test_browser.js */
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const root = path.join(__dirname, '..', '..'), data = JSON.parse(fs.readFileSync(path.join(root, 'data/crops/crops.json'), 'utf8'));
(async () => {
  const browser = await chromium.launch();
  const open = async (size) => {
    const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('http://farm.test/**', (r) => {
      const name = new URL(r.request().url()).pathname.slice(1);
      return name ? r.fulfill({ path: path.join(root, name) }) : r.fulfill({ contentType: 'text/html', body: '<!doctype html><button id="opener">Open</button>' });
    });
    return { page, errors };
  };
  // Without a panel: the field around a place, and the address of a field's record.
  {
    const { page, errors } = await open({ width: 800, height: 600 });
    await page.goto('http://farm.test/');
    await page.addScriptTag({ path: path.join(root, 'crops.js') });
    const got = await page.evaluate((d) => ({
      at: d.fields.features.map((f) => FarmCrops.fieldAt(d, ...f.properties.label)), out: FarmCrops.fieldAt(d, 43.0, -91.0),
      pieces: d.fields.features.filter((f) => f.geometry.type === 'MultiPolygon').map((f) => f.geometry.coordinates.map((poly) => {
        // a place just inside each piece: the middle of its first edge, nudged toward the middle of the piece
        const ring = poly[0], mid = [ring.reduce((t, q) => t + q[0], 0) / ring.length, ring.reduce((t, q) => t + q[1], 0) / ring.length];
        const edge = [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2], q = [edge[0] + (mid[0] - edge[0]) * .5, edge[1] + (mid[1] - edge[1]) * .5];
        return [f.properties.field, FarmCrops.fieldAt(d, q[1], q[0])];
      })),
      links: [{}, { version: '?v=1' }, { version: '?v=1', from: 'topic-fields' }, { version: '?v=1', from: 'tour-3', hills: true }, { from: 'tour-3-1', hills: true }, { from: 'tools' },
        { version: '?v=1', from: 'https://example.com/', hills: true }, { from: 'tour-0' }, { from: 'topic-Fields' }, { from: 'tour-3&x=1' }, { from: 5 }].map((o) => FarmCrops.record(5, o)),
    }), data);
    assert.deepEqual(got.at, data.fields.features.map((f) => f.properties.field), 'the middle of each field is in that field');
    assert.equal(got.out, null);
    assert(got.pieces.length && got.pieces.flat().length > 1, 'a field in several pieces is tried');
    for (const [want, found] of got.pieces.flat()) assert(found === want || found === null, 'a piece of field ' + want + ' answers ' + found);      // null: the nudged place fell in a bend of the outline
    assert(got.pieces.every((list) => list.filter(([want, found]) => want === found).length >= 2), 'more than one piece of a field in pieces is found: ' + JSON.stringify(got.pieces));
    assert.deepEqual(got.links, ['fields.html?field=5', 'fields.html?v=1&field=5', 'fields.html?v=1&field=5&from=topic-fields', 'fields.html?v=1&field=5&from=tour-3&map=hills',
      'fields.html?field=5&from=tour-3-1&map=hills', 'fields.html?field=5&from=tools', 'fields.html?v=1&field=5', 'fields.html?field=5', 'fields.html?field=5', 'fields.html?field=5', 'fields.html?field=5']);
    assert.deepEqual(errors, []);
    await page.close();
  }

  const last = data.years.at(-1).year, count = data.fields.features.length;
  // 683 by 384 is a 1366 by 768 screen with the page zoomed to 200%.
  for (const size of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1180, height: 820 }, { width: 820, height: 1180 }, { width: 768, height: 1024 }, { width: 683, height: 384 }, { width: 360, height: 740 }]) {
    const { page, errors } = await open(size), at = size.width + ' by ' + size.height + ': ';
    await page.goto('http://farm.test/');
    for (const f of ['style.css', 'crops.css']) await page.addStyleTag({ path: path.join(root, f) });
    await page.addScriptTag({ path: path.join(root, 'crops.js') });
    await page.evaluate((d) => {
      window.shows = []; window.picks = []; window.closes = 0; window.toggles = [];
      window.make = (more) => FarmCrops.create(document.body, d, { version: '?v=1', onShow: (s) => shows.push(s), onSelect: (f, b) => picks.push([f, b]), onClose: () => closes++, onToggle: (o, h) => toggles.push([o, h]), ...more });
      window.crops = make();
      document.querySelector('#opener').onclick = () => crops.open();
    }, data);
    await page.click('#opener');
    const shown = (year, field) => page.waitForFunction(([y, f]) => shows.length && shows.at(-1).year === y && shows.at(-1).field === f, [year, field]);
    await shown(last, null);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), last + ' crop estimates');
    const fits = async (what) => {
      const bad = await page.evaluate(() => {
        const f = document.querySelector('.fk'), r = f.getBoundingClientRect(), out = [], seen = (n) => n.getClientRects().length && !n.closest('.fk-said');
        for (const n of f.querySelectorAll('button, select, input, a, summary')) if (seen(n) && (n.offsetHeight < 44 || n.offsetWidth < 43.5)) out.push('small ' + n.textContent + n.offsetWidth + 'x' + n.offsetHeight);
        for (const n of f.querySelectorAll('.fk-pill')) if (seen(n) && n.offsetHeight < 48) out.push('a main button under 48: ' + n.textContent);
        for (const n of f.querySelectorAll('*')) {
          if (!seen(n) || ![...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
          const style = getComputedStyle(n);
          if (parseFloat(style.fontSize) < 16) out.push('tiny text ' + n.textContent);
          if (style.display !== 'inline' && n.scrollWidth > n.clientWidth + 1) out.push('cut off: ' + n.textContent);
        }
        if (r.left < 0 || r.right > innerWidth + .5 || r.top < 0 || r.bottom > innerHeight + .5 || f.scrollWidth > f.clientWidth) out.push('does not fit: ' + [r.left, r.top, r.right, r.bottom]);
        return out;
      });
      assert.deepEqual(bad, [], at + what);
    };
    await fits('no field chosen');
    // The keyboard can be seen: each control it reaches is ringed.
    for (let i = 0; i < 4; i++) {            // Close, Earlier year, the list of fields, Whole-farm acres ("Later year" is gray in the last year)
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => { const a = document.activeElement, c = getComputedStyle(a); return [a.closest('.fk') ? 1 : 0, a.textContent.trim() || a.tagName, c.outlineStyle, parseFloat(c.outlineWidth)]; });
      assert(ring[0] && ring[2] === 'solid' && ring[3] >= 2, at + 'no ring on ' + ring[1] + ': ' + ring);
    }

    // No field chosen: a small bar that names the year, steps it, asks for a field, and keeps the acres one press away.
    const bar = await page.evaluate(() => { const f = document.querySelector('.fk'); return { w: f.offsetWidth, h: f.offsetHeight, text: f.innerText, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) }; });
    if (size.width >= 700) assert(bar.w <= 22 * bar.rem + 1 && bar.h <= 12 * bar.rem, at + 'the bar is ' + bar.w + ' by ' + bar.h);
    assert(bar.h <= .35 * size.height || size.height < 600, at + 'the bar is ' + bar.h + ' high');
    assert(bar.text.includes(last + ' crop estimates') && bar.text.includes('Choose a field on the map') && !/\d acres/.test(bar.text), at + bar.text);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.fk button')].filter((b) => /close|back|done|hide|✕|×/i.test(b.textContent + (b.getAttribute('aria-label') || ''))).map((b) => b.textContent)), ['Close'], at + 'one way out');
    await page.getByRole('button', { name: 'Whole-farm acres' }).click();
    const acres = await page.locator('.fk').innerText();
    assert(/Corn\s+\d+ acres/.test(acres) && acres.includes('not the farm\'s records') && acres.includes('more than one crop') && acres.includes('How this was made'), at + acres);
    await fits('the acres open');
    await page.getByRole('button', { name: 'Whole-farm acres' }).click();
    assert.equal(await page.locator('.fk-acres').isVisible(), false);

    // Every year, the estimates are named apart from the photo, and every letter on the map is explained in words in the legend.
    const group = Object.fromEntries(data.groups.map((g) => [g.letter, g]));
    for (const { year } of data.years) {
      assert(await page.evaluate((y) => crops.showYear(y), year));
      await shown(year, null);
      const s = await page.evaluate(() => { const s = shows.at(-1); return { title: s.title, drawn: s.drawn, legend: s.legend, letters: [...new Set(s.fields.features.flatMap((f) => f.properties.letters.split('+')))], panel: document.querySelector('.fk-title').textContent }; });
      assert.deepEqual([s.title, s.legend[0].title, s.panel, s.drawn], [year + ' crop estimates', year + ' crop estimates', year + ' crop estimates', true], at + year);
      const keys = s.legend[0].keys.map((k) => k.text), how = s.legend[0].how;
      assert.deepEqual(s.letters.filter((l) => !keys.some((k) => k.startsWith(l + ':'))), [], at + year);
      for (const l of s.letters) if (l !== '?') assert(how.includes(l + ' is ' + group[l].name.toLowerCase().split(',')[0]), at + year + ': the legend does not spell out ' + l + ': ' + how);
      assert(how.includes('not the farm\'s records'), at + year);
      const striped = data.fields.features.some((f) => f.properties.reading[data.years.findIndex((y) => y.year === year)].length > 1);
      assert.equal(keys.some((k) => /^Stripes .*more than one crop/.test(k)), striped, at + year + ' stripes');
    }
    assert.equal(await page.evaluate(() => crops.showYear(1999)), false);

    // The picture lands where the outlines are: the label point of field 1 is painted, a corner is clear.
    const alpha = await page.evaluate(async () => {
      const { picture, fields } = shows.at(-1), im = new Image();
      im.src = picture.url;
      await im.decode();
      const c = document.createElement('canvas'), x = c.getContext('2d'), m = (v) => Math.log(Math.tan(Math.PI / 4 + v * Math.PI / 360)), [[s, w], [n, e]] = picture.bounds;
      [c.width, c.height] = [im.width, im.height];
      x.drawImage(im, 0, 0);
      return [...fields.features.map((f) => { const [la, lo] = f.properties.label; return x.getImageData((lo - w) / (e - w) * im.width, (m(n) - m(la)) / (m(n) - m(s)) * im.height, 1, 1).data[3]; }), x.getImageData(2, 2, 1, 1).data[3]];
    });
    assert.equal(alpha.pop(), 0);
    assert(alpha.every((a) => a > 150), at + alpha);

    // Every field: a tap at its label opens it, its sheet leads with the field, the year and one finding, and fits.
    for (const { properties: p } of data.fields.features) {
      assert.equal(await page.evaluate(([a, b]) => crops.fieldAt(a, b), p.label), p.field);
      assert(await page.evaluate(([a, b]) => crops.tap(a, b), p.label), at + p.field);
      assert.deepEqual(await page.evaluate(() => [crops.position().field, picks.at(-1)]), [p.field, [p.field, p.bounds]]);
      await fits('field ' + p.field);
      const sheet = await page.evaluate(() => ({ title: document.querySelector('.fk-title').textContent, now: document.querySelector('.fk-now').innerText, bold: document.querySelectorAll('.fk-now b').length, cells: document.querySelectorAll('.fk-cell').length, key: document.querySelector('.fk-key').textContent }));
      assert.equal(sheet.title, 'Field ' + p.field + ' · ' + p.acres + ' acres as mapped');
      assert(sheet.now.startsWith(last + ' estimate: ') && sheet.bold === 1 && sheet.cells === data.years.length, at + JSON.stringify(sheet));
      for (const id of new Set(p.reading.flat())) { const g = data.groups.find((x) => x.id === (id === 'green' ? 'hay' : id)); assert(sheet.key.includes(g.letter + ' is '), at + 'field ' + p.field + ' does not spell out ' + g.letter); }
    }
    const all = await page.locator('.fk').innerText(), field = data.fields.features.at(-1).properties;
    for (const part of [field.summary, 'In the air photos', 'not the farm\'s records', 'How this was made', 'Year by year', 'Today\'s field outlines']) assert(all.includes(part), at + 'the sheet has lost: ' + part);
    assert.deepEqual(await page.evaluate(() => { const a = document.querySelector('.fk-print'); return [a.getAttribute('href'), a.getAttribute('target'), a.textContent]; }), ['fields.html?v=1&field=' + count, null, 'Print this field’s record']);
    assert.equal(await page.getByRole('button', { name: 'Close' }).count(), 1);
    assert.equal(await page.getByText('Back to the whole farm').count(), 0);
    await page.getByRole('button', { name: /^2010:/ }).click();
    await shown(2010, count);
    await page.getByRole('button', { name: 'Later year' }).press('Enter');
    await shown(2011, count);
    assert.match(await page.textContent('.fk-now'), /^2011 estimate: /);

    // Escape is the host's to answer. Whatever the panel does with it must be what "Close" does.
    await page.locator('.fk-slider').focus();
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => [crops.isOpen(), closes]).then(([o, c]) => o === (c === 0)), true, at + 'Escape closed the panel without saying so');
    assert.equal(await page.evaluate(() => crops.isOpen()), true);

    // Turning the window keeps the year, the field and the picture, and lets the map fit the field again.
    if (size.width === 1180) {
      const before = await page.evaluate(() => [shows.length, picks.length, shows.at(-1).picture.url]);
      await page.setViewportSize({ width: size.height, height: size.width });
      await page.waitForFunction((n) => picks.length === n + 1, before[1]);
      await fits('turned upright');
      assert.deepEqual(await page.evaluate(() => [crops.position(), picks.at(-1)[0], shows.at(-1).picture.url, shows.at(-1).year, shows.at(-1).field, document.querySelector('.fk-year').textContent]), [{ year: 2011, field: count }, count, before[2], 2011, count, '2011']);
      await page.setViewportSize(size);
      await page.waitForFunction((n) => picks.length === n + 2, before[1]);
      await fits('turned back');
    }

    // "Show all fields" goes back to the bar, and the keyboard is not left on a button that has gone.
    await page.getByRole('button', { name: 'Show all fields', exact: true }).click();
    await shown(2011, null);
    assert.deepEqual(await page.evaluate(() => [picks.at(-1), document.activeElement.textContent, document.querySelector('.fk-card').hidden]), [[null, null], '2011 crop estimates', true]);
    await fits('all fields again');
    assert.equal(await page.evaluate(() => crops.tap(43.0, -91.0)), false);
    assert.match(await page.textContent('.fk-hint'), /not in one of the fields/);
    await fits('a tap outside');
    await page.getByRole('button', { name: 'Later year' }).click();
    await shown(2012, null);
    assert.match(await page.textContent('.fk-hint'), /^Choose a field on the map$/);
    assert.equal(await page.textContent('.fk-said'), '2012 crop estimates');

    await page.getByRole('button', { name: 'Close' }).click();
    assert.deepEqual(await page.evaluate(() => [closes, toggles.at(-1), document.activeElement.id, crops.isOpen()]), [1, [false, 0], 'opener', false]);
    await page.evaluate(() => crops.destroy());
    assert.equal(await page.locator('.fk').count(), 0);

    // When the colored picture cannot be made, the panel says so and the legend stops describing colors. A smaller picture is tried first.
    await page.evaluate(() => {
      window.realBlob = HTMLCanvasElement.prototype.toBlob; window.tried = [];
      HTMLCanvasElement.prototype.toBlob = function (done) { tried.push(this.width); done(null); };
      shows.length = 0; window.crops = make(); crops.open({ year: 2003 });
    });
    await shown(2003, null);
    const lost = await page.evaluate(() => { const s = shows.at(-1); return { picture: s.picture, drawn: s.drawn, title: s.title, legend: s.legend, tried, said: document.querySelector('.fk-trouble').innerText, seen: document.querySelector('.fk-trouble').getClientRects().length, outlines: s.fields.features.length }; });
    assert.deepEqual([lost.picture, lost.drawn, lost.title, lost.seen, lost.outlines], [null, false, '2003 crop estimates', 1, count], at + 'a picture that failed');
    assert(lost.tried.length === 2 && lost.tried[1] < lost.tried[0] * .6, at + 'a smaller picture is tried: ' + lost.tried);
    assert.match(lost.said, /could not be drawn/);
    assert(lost.legend[0].title === '2003 crop estimates' && !lost.legend[0].keys.length && /could not be drawn/.test(lost.legend[0].how) && !/color and the letter/.test(lost.legend[0].how), at + JSON.stringify(lost.legend));
    await fits('no picture');
    assert(await page.evaluate(([a, b]) => crops.tap(a, b), data.fields.features[4].properties.label), at + 'a field can still be chosen');
    await shown(2003, 5);
    assert.equal(await page.locator('.fk-trouble').isVisible(), true);
    await fits('no picture, a field chosen');
    // Only the full size fails: the smaller picture is used, and nothing is said.
    await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = function (done, ...rest) { return this.width > 1500 ? done(null) : realBlob.call(this, done, ...rest); }; crops.showYear(2004); });
    await shown(2004, 5);
    const small = await page.evaluate(async () => { const s = shows.at(-1), im = new Image(); im.src = s.picture.url; await im.decode(); return [s.drawn, im.width <= 1500, document.querySelector('.fk-trouble').getClientRects().length, s.legend[0].keys.length > 0]; });
    assert.deepEqual(small, [true, true, 0, true], at + 'the smaller picture');
    // Whole again: what failed is tried afresh.
    await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = realBlob; crops.select(null); crops.showYear(2003); });
    await shown(2003, null);
    await page.waitForFunction(() => shows.at(-1).drawn);
    assert.equal(await page.locator('.fk-trouble').isVisible(), false, at + 'the picture comes back');
    await page.evaluate(() => crops.destroy());

    // Opened straight onto a field and a year: that is the first thing drawn, with no other picture before it. "from" goes into the print link.
    await page.evaluate(() => { shows.length = 0; picks.length = 0; window.crops = make({ from: 'topic-fields', hills: true }); crops.open({ field: 5, year: 2019 }); });
    await shown(2019, 5);
    await page.waitForTimeout(200);
    const first = data.fields.features[4].properties;
    assert.deepEqual(await page.evaluate(() => [shows.map((s) => [s.year, s.field]), picks, document.querySelector('.fk-title').textContent, document.querySelector('.fk-print').getAttribute('href')]),
      [[[2019, 5]], [[5, first.bounds]], 'Field 5 · ' + first.acres + ' acres as mapped', 'fields.html?v=1&field=5&from=topic-fields&map=hills']);
    await fits('opened on field 5');
    await page.evaluate(() => crops.open({ field: 7, year: 2020 }));
    await shown(2020, 7);
    await page.evaluate(() => { crops.destroy(); window.crops = make({ from: 'javascript:alert(1)', hills: true }); crops.open({ field: 99, year: 1492 }); });
    await shown(last, null);
    await page.evaluate(() => crops.select(5));
    assert.equal(await page.getAttribute('.fk-print', 'href'), 'fields.html?v=1&field=5');
    await page.evaluate(() => crops.destroy());
    assert.deepEqual(errors, []);
    await page.close();
  }

  // The printed cards: one sheet each, nothing cut off, room to write.
  const { page, errors } = await open({ width: 720, height: 960 });
  await page.emulateMedia({ media: 'print' });
  await page.goto('http://farm.test/fields.html');
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 120000 });
  assert.match(await page.textContent('#state'), new RegExp('^' + data.fields.features.length + ' pages'));
  const cards = await page.evaluate(() => [...document.querySelectorAll('.card')].map((c) => [c.id, c.scrollHeight - c.clientHeight, c.querySelector('.lines').offsetHeight, c.querySelectorAll('.strip > div').length]));
  assert.equal(cards.length, data.fields.features.length);
  for (const [id, over, lines, years] of cards) assert(over <= 0 && lines >= 56 && years === data.years.length, id + ' is over by ' + over + ', lines ' + lines);
  await page.goto('http://farm.test/fields.html?field=3');
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 60000 });
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
  assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, 1);
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('crop panel and cards: ok');
})().catch((e) => { console.error(e); process.exit(1); });
