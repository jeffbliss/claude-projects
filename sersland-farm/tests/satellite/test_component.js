/* Drives the "Satellite years" panel in a headless browser, with no map and no server.   node tests/satellite/test_component.js
   Needs Playwright (NODE_PATH=$(npm root -g) if it is installed globally). */
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const root = path.join(__dirname, '..', '..'), data = path.join(root, 'data', 'satellite');
const meta = JSON.parse(fs.readFileSync(path.join(data, 'satellite.json'), 'utf8'));
(async () => {
  const browser = await chromium.launch();
  for (const size of [{ width: 1280, height: 800 }, { width: 768, height: 1024 }, { width: 360, height: 740 }]) {
    const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' }), errors = [];
    let broken = null;
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('http://farm.test/**', (r) => {
      const name = new URL(r.request().url()).pathname.slice(1);
      if (!name) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><button id="opener">Open</button>' });
      return name === broken ? r.abort() : r.fulfill({ path: path.join(data, name) });
    });
    await page.goto('http://farm.test/');
    for (const f of ['style.css', 'satellite.css']) await page.addStyleTag({ path: path.join(root, f) });
    await page.addScriptTag({ path: path.join(root, 'satellite.js') });
    await page.evaluate((m) => {
      window.shows = []; window.closes = 0; window.toggles = [];
      window.years = FarmSatellite.create(document.body, m, { base: '/', onShow: (p) => shows.push(p), onClose: () => closes++, onToggle: (o, h) => toggles.push([o, h]) });
      document.querySelector('#opener').onclick = () => years.open();
    }, meta);
    const is = (date) => page.waitForFunction((d) => (years.position() || {}).date === d, date, { timeout: 10000 });
    const press = (name) => page.getByRole('button', { name, exact: true }).click();
    const checkFit = async (what) => {
      const bad = await page.evaluate(() => {
        const f = document.querySelector('.fs'), out = [...f.querySelectorAll('button, select, input')].filter((n) => n.offsetParent && (n.offsetHeight < 44 || n.offsetWidth < 44)).map((n) => n.textContent || n.type);
        const r = f.getBoundingClientRect();
        for (const n of f.querySelectorAll('*')) if (n.getClientRects().length && [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(n).fontSize) < 16) out.push('tiny text: ' + n.textContent);
        if (f.scrollHeight > f.clientHeight + 1 || f.scrollWidth > f.clientWidth) out.push('needs scrolling by ' + (f.scrollHeight - f.clientHeight));
        if (r.left < 0 || r.right > innerWidth || r.top < 0) out.push('outside the window');
        return out;
      });
      assert.deepEqual(bad, [], what + ' at ' + size.width + ': ' + bad.join('; '));
    };

    assert.equal(await page.evaluate(() => shows.length), 0, 'nothing loads until opened');
    await page.click('#opener');
    await is('1984-07-07');
    await checkFit('years');
    await page.waitForTimeout(2200);
    assert.equal(await page.evaluate(() => shows.length), 1, 'nothing plays by itself');
    assert.deepEqual(await page.evaluate(() => years.position().bounds), meta.bounds);

    /* "The farm in the 1980s": opened and sent straight to July 7, 1984. The panel names the day and where the picture came from,
       no other picture is drawn on the way, and the other years are one press away. */
    await page.evaluate(() => { years.close(); shows.length = 0; years.open(); years.show('1984-07-07'); });
    await is('1984-07-07');
    await page.waitForTimeout(400);
    const scene = meta.scenes.find((s) => s.date === '1984-07-07'), told = await page.locator('.fs').innerText();
    assert.deepEqual(await page.evaluate(() => shows.map((p) => p.date)), ['1984-07-07'], 'one picture, the one asked for');
    assert.equal(await page.locator('.fs-date').innerText(), 'July 7, 1984');
    for (const part of [scene.satellite + ', ' + scene.sensor, meta.credit, scene.caption]) assert(told.includes(part), 'the panel does not say: ' + part + ' at ' + size.width);
    assert.equal(/\b(owne[dr]|farmed|lived|belonged|bought|sold|family)\b/i.test(told), false, 'only a dated picture');
    assert.equal(await page.getByRole('button', { name: 'Next picture', exact: true }).isEnabled(), true);
    assert.equal(await page.locator('.fs-slider').isVisible(), true);
    await checkFit('1984');
    /* The same in one call, on a picture that is not the first: nothing else is drawn before it. A date that does not exist changes nothing. */
    await page.evaluate(() => { years.close(); shows.length = 0; years.open({ date: '1991-08-12' }); });
    await is('1991-08-12');
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(() => [shows.map((p) => p.date), document.querySelector('.fs-date').textContent]), [['1991-08-12'], 'August 12, 1991']);
    await page.evaluate(() => years.open({ date: '1899-01-01' }));
    assert.equal(await page.evaluate(() => years.position().date), '1991-08-12');
    await page.evaluate(() => { years.close(); years.open({ date: '1984-07-07' }); });
    await is('1984-07-07');
    await page.evaluate(() => { closes = 0; });

    /* Playback: in order, skipping haze and snow, stopping at the end. */
    await page.evaluate(() => years.show('1991-08-12'));
    await is('1991-08-12');
    await press('▶ Play');
    await is('1993-06-14');
    await press('❚❚ Pause');
    await page.evaluate(() => years.show('2002-08-18'));
    await is('2002-08-18');
    await press('▶ Play');
    await is('2003-09-23');
    await page.getByRole('button', { name: '▶ Play', exact: true }).waitFor({ timeout: 5000 });

    /* Keys and buttons. */
    await page.locator('.fs-slider').focus();
    await page.keyboard.press('Home');
    await is('1984-07-07');
    await page.keyboard.press('ArrowRight');
    await is('1985-08-11');
    await press('Next picture');
    await is('1986-09-08');
    /* Moving fast ends on the last place asked for. */
    await page.evaluate(() => { for (const d of ['1996-06-15', '1997-08-05', '1998-06-28']) years.show(d); });
    await is('1998-06-28');

    await press('Winter views');
    await is('1982-11-15');
    await checkFit('winter');
    assert.equal(await page.locator('.fs-play').isVisible(), false);
    await press('Winter views');
    await is('1998-06-28');

    await press('Compare two dates');
    await page.waitForFunction(() => years.position().compare);
    await checkFit('compare');
    await page.locator('.fs-pick select').nth(1).selectOption('1984-07-07');
    await is('1984-07-07');
    assert.equal(await page.evaluate(() => years.position().compare.date), '1998-06-28');

    await press('Before and after the 1987 tornado');
    await is('1987-07-16');
    await checkFit('tornado');
    await press('August 1, 1987');
    await is('1987-08-01');
    assert.equal(await page.evaluate(() => years.position().compare.date), '1987-07-16');
    const words = await page.locator('.fs').innerText();
    assert(words.includes('July 29, 1987') && words.includes('about 100 feet across'));

    /* A picture that does not arrive says so, keeps the old one, and can be tried again. */
    broken = '1989-07-05.webp';
    await page.evaluate(() => years.show('1989-07-05'));
    await page.waitForFunction(() => document.querySelector('.fs-note').textContent.includes('did not load'));
    assert.equal(await page.evaluate(() => years.position().date), '1987-08-01');
    broken = null;
    await page.evaluate(() => years.show('1989-07-05'));
    await is('1989-07-05');

    assert.equal(await page.evaluate(() => years.show('1899-01-01')), false);
    await page.evaluate(() => years.open());
    await press('Back to the aerial photos');
    assert.deepEqual(await page.evaluate(() => [closes, years.isOpen(), years.position(), toggles[toggles.length - 1][0]]), [1, false, null, false]);
    await page.evaluate(() => years.destroy());
    assert.equal(await page.locator('.fs').count(), 0);
    assert.equal(await page.evaluate(() => closes), 1, 'destroying a closed panel does not close it twice');
    assert.deepEqual(errors, []);
    await page.close();
  }
  await browser.close();
  console.log('satellite panel: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
