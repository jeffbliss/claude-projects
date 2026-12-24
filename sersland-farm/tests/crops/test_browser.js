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
  for (const size of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 768, height: 1024 }, { width: 360, height: 740 }]) {
    const { page, errors } = await open(size), at = size.width + ': ';
    await page.goto('http://farm.test/');
    for (const f of ['style.css', 'crops.css']) await page.addStyleTag({ path: path.join(root, f) });
    await page.addScriptTag({ path: path.join(root, 'crops.js') });
    await page.evaluate((d) => {
      window.shows = []; window.picks = []; window.closes = 0; window.toggles = [];
      window.crops = FarmCrops.create(document.body, d, { version: '?v=1', onShow: (s) => shows.push(s), onSelect: (f, b) => picks.push([f, b]), onClose: () => closes++, onToggle: (o, h) => toggles.push([o, h]) });
      document.querySelector('#opener').onclick = () => crops.open();
    }, data);
    await page.click('#opener');
    const shown = (year, field) => page.waitForFunction(([y, f]) => shows.length && shows.at(-1).year === y && shows.at(-1).field === f, [year, field]);
    await shown(2025, null);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Crop history');
    const fits = async (what) => {
      const bad = await page.evaluate(() => {
        const f = document.querySelector('.fk'), r = f.getBoundingClientRect(), out = [];
        for (const n of f.querySelectorAll('button, select, input, a')) if (n.offsetParent && (n.offsetHeight < 44 || n.offsetWidth < 43.5)) out.push('small ' + n.textContent + n.offsetWidth);
        for (const n of f.querySelectorAll('p, li, h3')) if (n.offsetParent && parseFloat(getComputedStyle(n).fontSize) < 16) out.push('tiny text ' + n.textContent);
        if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || f.scrollWidth > f.clientWidth) out.push('does not fit');
        return out;
      });
      assert.deepEqual(bad, [], at + what);
    };
    await fits('whole farm');

    // Every year, every letter on the map is explained in the legend.
    for (const { year } of data.years) {
      assert(await page.evaluate((y) => crops.showYear(y), year));
      await shown(year, null);
      const missing = await page.evaluate(() => {
        const s = shows.at(-1), keys = s.legend[0].keys.map((k) => k.text), letters = new Set(s.fields.features.flatMap((f) => f.properties.letters.split('+')));
        return [...letters].filter((l) => !keys.some((k) => k.startsWith(l + ':')));
      });
      assert.deepEqual(missing, [], at + year);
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

    // Every field: a tap at its label opens it, and its card fits.
    for (const { properties: p } of data.fields.features) {
      assert(await page.evaluate(([a, b]) => crops.tap(a, b), p.label), at + p.field);
      assert.deepEqual(await page.evaluate(() => [crops.position().field, picks.at(-1)]), [p.field, [p.field, p.bounds]]);
      await fits('field ' + p.field);
    }
    assert.equal(await page.getAttribute('.fk-print', 'href'), 'fields.html?v=1&field=' + data.fields.features.length);
    await page.getByRole('button', { name: /^2010:/ }).click();
    await shown(2010, data.fields.features.length);
    await page.getByRole('button', { name: 'Later year' }).press('Enter');
    await shown(2011, data.fields.features.length);
    assert.equal(await page.evaluate(() => crops.tap(43.0, -91.0)), false);
    assert.match(await page.textContent('.fk-hint'), /not in one of the fields/);
    await page.getByRole('button', { name: 'Close' }).click();
    assert.deepEqual(await page.evaluate(() => [closes, toggles.at(-1), document.activeElement.id, crops.isOpen()]), [1, [false, 0], 'opener', false]);
    await page.evaluate(() => crops.destroy());
    assert.equal(await page.locator('.fk').count(), 0);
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
