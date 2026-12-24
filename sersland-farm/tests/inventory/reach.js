/* Every view, photo, switch, tool, card, story, print and link of the two maps, reached the way a visitor reaches it in the menu
   and seen to do something.   node tests/inventory/reach.js [http://localhost:8808/] [--only=index.html]

   compare.js shows that nothing in the baseline list has left the sources. This shows that each thing can still be got to and used:
   it opens "Map tools and prints" and each topic, presses every control it finds there with a real click, and looks at what the page
   and the map then show. Links are followed far enough to see that the page or file is there. It never presses "Show where I am". */
const { chromium } = require('playwright'), act = require('../lib/act.js');
const args = process.argv.slice(2), base = args.find((a) => /^https?:/.test(a)) || 'http://localhost:8808/', only = (args.find((a) => a.startsWith('--only=')) || '').slice(7);
let passed = 0, failed = 0;
const say = (ok, what, note) => { ok ? passed++ : failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (note ? '  [' + note + ']' : '')); };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const file of ['index.html', 'maplibre.html'].filter((f) => !only || f === only)) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' }), page = await context.newPage(), errors = [], at = file + ': ';
    page.on('pageerror', (e) => errors.push(e.message));
    const still = async () => { let last = ''; for (let i = 0; i < 20; i++) { await page.waitForTimeout(300); const now = JSON.stringify(await act.mapState(page)); if (now === last) return; last = now; } };
    const start = async () => { await page.goto('about:blank'); await page.goto(base + file); await page.waitForFunction(() => window.farmMap, null, { timeout: 90000 }); await still(); };
    const name = () => page.evaluate(() => document.getElementById('legend-name').textContent);
    const seen = (selector) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length > 0), selector);
    const tools = async () => { await start(); await act.press(page, '#tools-open'); for (const s of await page.locator('#tools-pane summary').all()) if (!(await s.evaluate((e) => e.parentElement.open))) await s.click(); if ((await page.locator('#more').getAttribute('aria-expanded')) !== 'true') await act.press(page, '#more', { scroll: true }); };
    // The groups at the foot of the tools open one at a time, so the one that holds a control is opened first.
    const reveal = (locator) => locator.evaluate((e) => { const d = e.closest('details'); if (d && !d.open) d.querySelector('summary').click(); });
    const attempt = async (what, run) => { try { await run(); } catch (e) { say(false, at + what, String(e.message || e).split('\n')[0].slice(0, 220)); } };

    // ---- "Map tools and prints": the views, the years, the switches ----
    await tools();
    const views = await page.evaluate(() => [...document.querySelectorAll('#view-list button, #tools-pane button[data-id]')].filter((b) => b.dataset.id && !b.hidden).map((b) => [b.dataset.id, b.textContent.trim()]));
    const names = new Set();
    for (const [id, label] of views) await attempt('view "' + label + '"', async () => {
      await act.press(page, '#tools-pane button[data-id="' + id + '"]', { scroll: true });
      await page.waitForTimeout(500);
      const l = await act.layers(page), n = await name();
      names.add(n);
      say(!!n && !!l.picture && (await page.locator('#tools-pane button[data-id="' + id + '"]').getAttribute('aria-pressed')) === 'true', at + 'view "' + label + '" shows a picture and is marked as chosen', n + ' / ' + l.picture);
    });
    say(names.size >= views.length - 1, at + views.length + ' views give ' + names.size + ' different pictures');
    await attempt('photo years', async () => {
      await act.press(page, '#tools-pane button[data-id="photo"]', { scroll: true });
      const years = new Set(), pictures = new Set();
      for (let i = 0; i < 40 && !(await page.locator('#prev').isDisabled()); i++) await act.press(page, '#prev', { scroll: true });
      for (let i = 0; i < 40; i++) {
        for (let w = 0, was = [...pictures].pop(); w < 16; w++) { await page.waitForTimeout(250); if ((await act.layers(page)).picture !== was) break; }      // the map with hills fades from one photo to the next
        years.add(await name());
        pictures.add((await act.layers(page)).picture);
        if (await page.locator('#next').isDisabled()) break;
        await act.press(page, '#next', { scroll: true });
      }
      const most = await page.evaluate(() => +document.getElementById('slider').max - +document.getElementById('slider').min + 1);
      say(years.size === most && pictures.size === most, at + 'the arrows reach all ' + most + ' photo years, each with its own picture', years.size + ' names, ' + pictures.size + ' pictures');
    });
    await attempt('comparing', async () => {
      const options = await page.locator('#compare option').count();
      await page.locator('#compare').selectOption({ index: options - 1 });
      await page.waitForTimeout(600);
      const l = await act.layers(page);
      say(options > 2 && (!!l.compare || / and /.test(await name())) && await seen('#compare-done'), at + 'comparing two years (' + (options - 1) + ' choices) shows a second picture and "Done comparing"', String(l.compare));
      await act.press(page, '#compare-done', { scroll: true });
      await page.waitForTimeout(400);
      say(!(await act.layers(page)).compare && !/ and /.test(await name()), at + '"Done comparing" ends it');
    });
    for (const [id, draws] of [['parcels', 'parcels'], ['track', 'track'], ['sinks', 'sinks'], ['tornado', 'tornado']]) await attempt('switch ' + id, async () => {
      if (!(await seen('#' + id))) { await act.press(page, '#tools-pane button[data-id="ground"]', { scroll: true }); await page.waitForTimeout(300); }
      const was = await page.locator('#' + id).isChecked();
      await act.press(page, '#' + id, { scroll: true });
      await page.waitForTimeout(1500);
      const now = await page.locator('#' + id).isChecked(), l = await act.layers(page);
      say(now !== was && l.drawings[draws].on === now, at + 'the switch "' + id + '" turns its lines ' + (now ? 'on' : 'off'), JSON.stringify(l.drawings[draws]));
      await act.press(page, '#' + id, { scroll: true });
      await page.waitForTimeout(400);
    });
    await attempt('land cover', async () => {
      await act.press(page, '#tools-pane button[data-id="soil"]', { scroll: true });
      await page.waitForTimeout(500);
      await act.press(page, '#cover', { scroll: true });
      await page.waitForTimeout(1500);
      say(await page.locator('#cover').isChecked() && !errors.length, at + 'the land cover switch under "Soil colors" turns on');
    });

    // ---- The tools that open along the bottom ----
    for (const [label, panel] of [['Satellite pictures', '.fs'], ['Where woods changed', '.fw, .fg, [class^="fch"], .change'], ['Crop history', '.fk'], ['Hills along the ride', '.fp']]) await attempt('tool ' + label, async () => {
      await tools();
      const b = page.locator('#tools-pane button', { hasText: new RegExp('^' + label + '$') }).first();
      await reveal(b);
      await b.click();
      await page.waitForTimeout(3500);
      const pane = await page.evaluate(() => [...document.querySelectorAll('.pane')].filter((e) => !e.hidden).map((e) => e.id).join());
      say(pane === 'detail-pane' && await seen('#detail-back'), at + '"' + label + '" opens with one way back in the menu', pane);
      await act.press(page, '#detail-back');
      await page.waitForTimeout(800);
      say((await page.evaluate(() => [...document.querySelectorAll('.pane')].filter((e) => !e.hidden).map((e) => e.id).join())) === 'tools-pane', at + 'and that way back returns to "Map tools and prints"');
    });
    for (const [id, label, count] of [['facts-start', 'Facts about this land', null], ['storms-start', 'Storms and floods', 3]]) await attempt(label, async () => {
      await tools();
      await reveal(page.locator('#' + id));
      await act.press(page, '#' + id, { scroll: true });
      await page.waitForTimeout(1500);
      const total = +(/of (\d+)/.exec(await page.locator('#tour-count').textContent()) || [])[1], texts = new Set();
      for (let i = 0; i < total; i++) { texts.add(await page.locator('#tour-body').textContent()); if (i < total - 1) await act.press(page, '#tour-next'); await page.waitForTimeout(500); }
      say(total > 0 && texts.size === total && (!count || total === count), at + '"' + label + '": ' + total + ' cards, each different, reached with "Next"', texts.size + ' texts');
      await page.keyboard.press('Escape');
    });

    // ---- Every link in the menu leads to a page or a file that is there ----
    await tools();
    const links = await page.evaluate(() => [...document.querySelectorAll('#controls a[href]')].map((a) => [a.textContent.trim().replace(/\s+/g, ' ').slice(0, 50), a.getAttribute('href')]));
    for (const [label, href] of links) { const r = await page.request.get(base + href.split('#')[0]); say(r.ok(), at + 'link "' + label + '" leads to ' + href.split('?')[0], String(r.status())); }
    say(await seen('#here'), at + '"Show where I am" is offered (not pressed here)');

    // ---- The five topics: the prepared picture, the main button, and each thing under "More" ----
    await start();
    const topics = await page.evaluate(() => [...document.querySelectorAll('[data-topic]')].map((b) => b.dataset.topic));
    say(topics.length === 5, at + 'five topics at the start of the menu', topics.join());
    for (const id of topics) await attempt('topic ' + id, async () => {
      await start();
      await act.press(page, '[data-topic="' + id + '"]');
      await still();
      const title = await page.locator('#topic-name').textContent(), rows = await page.locator('#topic-more button, #topic-more a').count();
      say(!!(await page.locator('#topic-text').textContent()).trim() && await seen('#topic-main') && rows > 0 && await seen('#topic-next'), at + 'topic "' + title + '": words, a main button, ' + rows + ' more things and "Next topic"');
      for (let i = 0; i < rows; i++) {
        const row = page.locator('#topic-more button, #topic-more a').nth(i), label = (await row.textContent()).trim().replace(/\s+/g, ' ').slice(0, 44), href = await row.getAttribute('href');
        if (href) { const r = await page.request.get(base + href.split('#')[0]); say(r.ok(), at + title + ' › "' + label + '" leads to ' + href.split('?')[0], String(r.status())); continue; }
        const before = JSON.stringify([await name(), await act.mapState(page), await page.evaluate(() => [...document.querySelectorAll('.pane')].filter((e) => !e.hidden).map((e) => e.id).join() + document.querySelectorAll('#topic-pane [aria-pressed=true]').length + document.querySelectorAll('.leaflet-popup, .maplibregl-popup, #legend-body:not([hidden]), [aria-expanded=true]').length)]);
        await row.scrollIntoViewIfNeeded();
        await row.click();
        await page.waitForTimeout(2500);
        await still();
        if (!/index\.html$|maplibre\.html$|\/$/.test(new URL(page.url()).pathname)) { say(true, at + title + ' › "' + label + '" opens ' + new URL(page.url()).pathname.split('/').pop()); await page.goBack(); await page.waitForFunction(() => window.farmMap); await still(); continue; }
        const after = JSON.stringify([await name(), await act.mapState(page), await page.evaluate(() => [...document.querySelectorAll('.pane')].filter((e) => !e.hidden).map((e) => e.id).join() + document.querySelectorAll('#topic-pane [aria-pressed=true]').length + document.querySelectorAll('.leaflet-popup, .maplibregl-popup, #legend-body:not([hidden]), [aria-expanded=true]').length)]);
        say(after !== before, at + title + ' › "' + label + '" changes what is shown');
        // Back to the topic as it opens, for the next row.
        if (await seen('#detail-back')) { await act.press(page, '#detail-back'); await page.waitForTimeout(600); }
        if (!(await seen('#topic-more'))) { await start(); await act.press(page, '[data-topic="' + id + '"]'); await still(); }
      }
    });
    say(!errors.length, at + 'no script errors on the way', errors.join('; ').slice(0, 300));
    await context.close();
  }
  await browser.close();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
