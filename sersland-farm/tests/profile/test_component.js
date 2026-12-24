/* Drives the panel in a headless browser, with no map and no server.   node tests/profile/test_component.js
   Needs Playwright (NODE_PATH=$(npm root -g) if it is installed globally). */
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const root = path.join(__dirname, '..', '..');
(async () => {
  const browser = await chromium.launch();
  for (const size of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
    const page = await browser.newPage({ viewport: size, reducedMotion: 'reduce' }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setContent('<!doctype html><html><head></head><body></body></html>');
    await page.addStyleTag({ path: path.join(root, 'style.css') });
    await page.addStyleTag({ path: path.join(root, 'profile.css') });
    await page.addScriptTag({ path: path.join(root, 'profile.js') });
    await page.evaluate((data) => {
      window.calls = { move: 0, follow: [], play: [], toggle: [] };
      window.trip = FarmProfile.create(document.body, data, { onMove: (p) => { calls.move++; calls.last = p; }, onFollow: (v) => calls.follow.push(v), onPlay: (v) => calls.play.push(v), onToggle: (o) => calls.toggle.push(o) });
    }, JSON.parse(fs.readFileSync(path.join(root, 'data', 'profile.json'), 'utf8')));
    const at = () => page.evaluate(() => trip.position());
    await page.waitForTimeout(300);
    assert.equal((await at()).playing, false, 'nothing plays by itself');
    assert.equal((await at()).miles, 0);

    const small = await page.evaluate(() => [...document.querySelectorAll('.fp button, .fp select, .fp-check')].filter((n) => n.offsetParent && (n.offsetHeight < 44 || n.offsetWidth < 44)).map((n) => n.textContent));
    assert.deepEqual(small, [], 'controls are at least 44 px');
    const box = await page.locator('.fp').boundingBox();
    if (size.width < 700) assert(box.height < size.height * .37, 'a phone keeps two thirds of the screen for the map');
    assert(box.x >= 0 && box.x + box.width <= size.width, 'inside the window');

    /* Hover previews and lets go; a click stays. */
    const c = await page.locator('.fp-chart').boundingBox();
    await page.mouse.move(c.x + c.width / 2, c.y + 40);
    assert((await at()).preview && (await at()).miles > 4);
    await page.mouse.move(2, 2);
    assert.equal((await at()).miles, 0);
    await page.mouse.click(c.x + c.width / 2, c.y + 40);
    assert((await at()).miles > 4);

    /* Keys. */
    await page.locator('.fp-chart').focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    assert(Math.abs((await at()).miles - .05) < .001);
    await page.keyboard.press('End');
    assert(Math.abs((await at()).seconds - 5752) < .2);

    /* Playback keeps real time, and runs through a long stop quickly. */
    const run = await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      trip.seek(3);
      const s0 = trip.position().seconds, t0 = performance.now();
      trip.play(); await wait(1500);
      const rate = (trip.position().seconds - s0) / (performance.now() - t0) * 1000;
      document.querySelector('.fp-speed select').value = '15';
      document.querySelector('.fp-speed select').dispatchEvent(new Event('change'));
      trip.seek(5.355);
      const s1 = performance.now();
      let note = '';
      while (trip.position().seconds < 2424 && performance.now() - s1 < 9000) { if (trip.position().stopped > 100) note = document.querySelector('.fp-note').textContent; await wait(20); }
      const took = performance.now() - s1;
      trip.pause();
      const held = trip.position().seconds; await wait(200);
      return { rate, took, note, held: trip.position().seconds === held };
    });
    assert(Math.abs(run.rate - 60) < 6, 'plays at 60 times: ' + run.rate);
    assert(/^Stopped here 1 min 53 s/.test(run.note), run.note);
    assert(run.took < 5000, 'a two-minute stop at 15 times would take 7.5 s: ' + run.took);
    assert(run.held);

    /* Where the route was driven twice, the nearest pass to the current place wins. */
    const pass = await page.evaluate(() => {
      const spot = (m) => { trip.seek(m); return trip.position(); }, p = spot(9.05);
      trip.seek(4); const early = trip.seekToNearest(p.lat, p.lon).miles;
      trip.seek(11); const late = trip.seekToNearest(p.lat, p.lon);
      return { early, late: late.miles, others: late.others, hinted: trip.seekToNearest(p.lat, p.lon, 0).miles };
    });
    assert(Math.abs(pass.early - 5.32) < .05 && Math.abs(pass.late - 9.05) < .05 && Math.abs(pass.hinted - 5.32) < .05 && pass.others.length === 1, JSON.stringify(pass));

    /* Follow, close, reopen, remove. */
    await page.locator('.fp-check input').click();
    await page.click('.fp-toggle');
    assert(!(await page.locator('.fp-chart').isVisible()));
    await page.click('.fp-toggle');
    assert(await page.locator('.fp-chart').isVisible());
    const calls = await page.evaluate(() => calls);
    assert.deepEqual(calls.follow, [false]);
    assert(calls.toggle.includes(false) && calls.toggle.at(-1) === true);
    await page.evaluate(() => trip.destroy());
    assert.equal(await page.locator('.fp').count(), 0);
    assert.deepEqual(errors, []);
    console.log('ok', size.width + 'x' + size.height);
    await page.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
