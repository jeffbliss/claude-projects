/* Drives the "See what changed" panel in a headless browser, with no map and no server.   node tests/change/test_component.js
   Needs Playwright (NODE_PATH=$(npm root -g) if it is installed globally). */
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const root = path.join(__dirname, '..', '..'), dir = path.join(root, 'data', 'change');
const data = JSON.parse(fs.readFileSync(path.join(dir, 'change.json'), 'utf8'));
(async () => {
  const browser = await chromium.launch();
  for (const size of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1024, height: 768 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' }), errors = [];
    let broken = false, asked = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('http://farm.test/**', (r) => {
      const name = new URL(r.request().url()).pathname.slice(1);
      if (!name) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><button id="opener">Open</button>' });
      asked++;
      return broken ? r.abort() : r.fulfill({ path: path.join(dir, name) });
    });
    await page.goto('http://farm.test/');
    for (const f of ['style.css', 'change.css']) await page.addStyleTag({ path: path.join(root, f) });
    await page.addScriptTag({ path: path.join(root, 'change.js') });
    await page.evaluate((d) => {
      Object.assign(window, { shows: [], marks: [], closes: 0, toggles: [] });
      window.change = FarmChange.create(document.body, d, { base: '/', onShow: (p) => shows.push(p), onMark: (m) => marks.push(m), onClose: () => closes++, onToggle: (o, h) => toggles.push([o, h]) });
      document.querySelector('#opener').onclick = () => change.open();
    }, data);
    const press = (name) => page.getByRole('button', { name, exact: true }).click();
    const seen = () => page.evaluate(() => shows.length), after = (n) => page.waitForFunction((n) => shows.length > n, n, { timeout: 20000 });
    /* Colors in the drawing at a cell, 0 when see-through. */
    const ink = (col, row) => page.evaluate(([x, y]) => [...change.position().image.getContext('2d').getImageData(x * 2, y * 2, 2, 2).data].reduce((a, b) => a + b, 0), [col, row]);
    const spot = (col, row) => page.evaluate(([x, y, g]) => {
      const m = (v) => Math.log(Math.tan(Math.PI / 4 + v * Math.PI / 360)), [[s, w], [n, e]] = g.bounds, t = m(n) - (y + .5) / g.height * (m(n) - m(s));
      return change.tap((2 * Math.atan(Math.exp(t)) - Math.PI / 2) * 180 / Math.PI, w + (x + .5) / g.width * (e - w));
    }, [col, row, data.grid]);

    assert.equal(asked, 0, 'nothing loads until opened');
    assert.equal(await page.evaluate(() => change.tap(43.25, -91.66)), null, 'a tap while closed does nothing');
    broken = true;
    await page.focus('#opener');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Try again' }).waitFor();
    broken = false;
    await press('Try again');
    await after(0);
    const first = await page.evaluate(() => change.position());
    assert.deepEqual([first.showing, first.before, first.after, first.photo], ['change', 'photo_1930s', 'naip_2025_nc', 'naip_2025_nc']);
    assert.deepEqual(first.bounds, data.grid.bounds);
    assert.match(await page.locator('.fc-answer').innerText(), /^Since the 1930s, woods have spread onto about \d+ to \d+ acres of the farm and been cleared from about \d+ to \d+ acres\.$/);
    assert.match(await page.locator('.fc-period').innerText(), /^1930s to 2025/);
    const bad = await page.evaluate(() => {
      const f = document.querySelector('.fc'), r = f.getBoundingClientRect(), out = [];
      for (const n of f.querySelectorAll('button, select, summary, label')) if (n.offsetParent && (n.offsetHeight < 44 || n.offsetWidth < 44)) out.push('small target: ' + n.textContent);
      for (const n of f.querySelectorAll('*')) if (n.offsetParent && n.textContent.trim() && parseFloat(getComputedStyle(n).fontSize) < 16) out.push('small type: ' + n.textContent.slice(0, 30));
      if (f.scrollWidth > f.clientWidth) out.push('too wide');
      if (r.left < 0 || r.right > innerWidth + .5 || r.top < 0 || r.bottom > innerHeight + .5) out.push('outside the window');
      const legend = f.querySelector('.fc-rows').getBoundingClientRect();
      if (legend.bottom > r.bottom) out.push('the legend is out of sight');
      return out;
    });
    assert.equal(bad.join('; '), '', 'fit at ' + size.width);
    assert(await page.evaluate(() => toggles.at(-1)[0] && toggles.at(-1)[1] === document.querySelector('.fc').offsetHeight), 'the host knows the height');

    /* The drawing and its tick boxes: a lost wood, a gained wood. */
    const lost = [834, 828], gained = [241, 1195];
    assert(await ink(...lost) > 0 && await ink(...gained) > 0, 'both are drawn');
    let n = await seen();
    await page.getByRole('checkbox', { name: /Woods lost/ }).focus();
    await page.keyboard.press('Space');
    await after(n);
    assert.equal(await ink(...lost), 0, 'ticked off');
    assert(await ink(...gained) > 0);
    n = await seen();
    await page.getByRole('checkbox', { name: /Woods lost/ }).check();
    await after(n);

    /* Before and after. */
    await press('1930s photo');
    assert.deepEqual(await page.evaluate(() => [change.position().showing, change.position().photo, change.position().url]), ['before', 'photo_1930s', null]);
    await press('2025 photo');
    assert.deepEqual(await page.evaluate(() => [change.position().showing, change.position().photo, change.position().url]), ['after', 'naip_2025_nc', null]);
    n = await seen();
    await press('What changed');
    await after(n);

    /* Reading spots. */
    const a = await spot(...lost);              // the 1960s and 1970s photos are out of place here
    assert.match(a.text, /^There were woods here in the 1930s and the 1950s\. By 2006 they were gone, and it has been open ground since\.$/);
    assert(a.notes.some((t) => /between the 1950s and 2006/.test(t)));
    assert.equal(a.dates.length, data.dates.length);
    assert.equal(await page.locator('.fc-history').innerText(), a.text);
    const kinds = await page.evaluate((g) => {
      const out = {}, m = (v) => Math.log(Math.tan(Math.PI / 4 + v * Math.PI / 360)), [[s, w], [nn, e]] = g.bounds;
      for (let y = 8; y < g.height; y += 45) for (let x = 8; x < g.width; x += 45) {
        const t = m(nn) - (y + .5) / g.height * (m(nn) - m(s)), r = change.tap((2 * Math.atan(Math.exp(t)) - Math.PI / 2) * 180 / Math.PI, w + (x + .5) / g.width * (e - w));
        const k = r.text.startsWith('There have been woods') ? 'always' : r.text.startsWith('This has been open') ? 'never' : 'changed';
        out[k] = (out[k] || 0) + 1;
        if (r.notes.some((q) => q.startsWith('Not used here'))) out.masked = (out.masked || 0) + 1;
        if (r.notes.some((q) => q.includes('outside the mapped property'))) out.outside = (out.outside || 0) + 1;
        if (/undefined|null|NaN|  /.test(r.text + r.notes.join(' '))) out.broken = r;
      }
      return out;
    }, data.grid);
    for (const k of ['always', 'never', 'changed', 'masked', 'outside']) assert(kinds[k] > 0, k);
    assert(!kinds.broken, JSON.stringify(kinds.broken));
    assert.equal(await page.evaluate(() => change.tap(40, -91).text), 'That spot is off this map.');
    assert.equal(await page.evaluate(() => marks.at(-1)), null);

    /* Every pair reads properly, whichever way round it is asked for. */
    for (const x of data.dates) for (const y of data.dates) if (x !== y) {
      assert(await page.evaluate(([p, q]) => change.compare(p, q), [y.id, x.id]));
      const text = await page.evaluate(() => document.querySelector('.fc-answer').textContent + ' ' + document.querySelector('.fc-picks > p').textContent + ' ' + document.querySelector('.fc-rows').textContent);
      assert(!/undefined|NaN|  |-\d/.test(text), text);
    }
    assert.equal(await page.evaluate(() => change.compare('1930s', '1899')), false);
    await page.locator('summary', { hasText: 'Pick two dates' }).click();
    n = await seen();
    await page.getByLabel('Earlier date').selectOption('1970s');
    await after(n);
    await page.waitForFunction(() => change.position().before === 'photo_1970s');
    assert.equal(await page.locator('.fc-pick option:disabled').count() > 0, true, 'the later date must be later');
    await page.locator('summary', { hasText: 'How sure is this?' }).click();
    assert.equal(await page.locator('.fc-about a').getAttribute('href'), 'traces.html');
    for (const c of data.confidence) assert(await page.locator('.fc-levels').getByText(c.name, { exact: true }).isVisible());

    /* Back. */
    await press('Back to the photos');
    assert.deepEqual(await page.evaluate(() => [closes, marks.at(-1), toggles.at(-1), document.activeElement.id, change.isOpen(), change.position()]), [1, null, [false, 0], 'opener', false, null]);
    await page.evaluate(() => { change.close(); change.destroy(); });
    assert.equal(await page.evaluate(() => closes + document.querySelectorAll('.fc').length), 1);
    assert.deepEqual(errors, []);
    await page.close();
  }
  await browser.close();
  console.log('change panel: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
