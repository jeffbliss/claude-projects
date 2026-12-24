/* The two maps as a visitor uses them: the opening, the tour, the 2021 ride, "Start over", the way back from other pages,
   slow and failed downloads, and the menu under a finger.   node tests/site/test.js [http://localhost:8808/] [--only=word] [--shots=folder]

   Serve the project folder first (python3 -m http.server 8808). Needs Playwright with Chromium. Every action is a real click, key,
   tap or swipe on something in sight (tests/lib/act.js refuses a control that is covered or off the screen); the page is only asked
   what it shows. The map with hills is drawn in software here, so that half is slow. This is a desktop browser set to the sizes of
   a tablet and a phone with touch switched on: it is not a test on an iPad or in Safari. */
const { chromium } = require('playwright'), path = require('path'), act = require('../lib/act.js');
const args = process.argv.slice(2), base = args.find((a) => /^https?:/.test(a)) || 'http://localhost:8808/';
const named = (w) => (args.find((a) => a.startsWith('--' + w + '=')) || '').slice(w.length + 3), only = named('only'), shots = named('shots');
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const OVER = ['#panel', '#dock', '#legend', '#reset', '.leaflet-control-attribution, .maplibregl-ctrl-attrib', '.leaflet-control-scale, .maplibregl-ctrl-scale'];
let passed = 0, failed = 0;
const say = (ok, what, note) => { ok ? passed++ : failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + what + (note ? '  [' + note + ']' : '')); };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  // One visit: a page at a size, with what went wrong on it and what it asked for.
  async function visit(file, [width, height], o = {}) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: o.motion ? 'no-preference' : 'reduce', ...(o.touch ? { hasTouch: true, isMobile: true, userAgent: IPAD } : {}) });
    const page = await context.newPage();
    page.errors = []; page.asked = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('request', (r) => page.asked.push(r.url().replace(base, '').split('?')[0]));
    if (o.before) await o.before(page);
    await page.goto(base + file);
    await page.waitForFunction(() => window.farmMap, null, { timeout: 90000 });
    await still(page);
    return page;
  }
  // Until the map has stopped moving.
  async function still(page, most = 9000) {
    let last = '';
    for (const began = Date.now(); Date.now() - began < most;) {
      await page.waitForTimeout(350);
      const now = JSON.stringify(await act.mapState(page));
      if (now === last) return;
      last = now;
    }
  }
  const state = (page) => page.evaluate(() => {
    const seen = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && e.getClientRects().length > 0; }, text = (id) => (seen(id) ? document.getElementById(id).textContent.trim() : null);
    return { hash: location.hash, file: location.pathname.split('/').pop(), pane: [...document.querySelectorAll('.pane')].filter((e) => !e.hidden && e.getClientRects().length).map((e) => e.id).join(),
      stop: text('tour-count'), words: text('tour-text'), picture: document.getElementById('legend-name').textContent, ride: text('ride-toggle'), rideWords: text('ride-text'),
      lines: document.getElementById('parcels').checked, track: document.getElementById('track').checked, focus: document.activeElement && (document.activeElement.id || document.activeElement.tagName), trouble: text('trouble-text') };
  });
  const drawn = async (page) => { const l = await act.layers(page); return { lines: l.drawings.parcels.on, ride: l.drawings.track.on, picture: l.picture, compare: l.compare }; };
  const same = (a, b, slack = 0.002) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4 && Math.abs(a.zoom - b.zoom) < slack + 0.02;
  // The same field in view again: fitted afresh on return, the map may stand a few pixels from where it stood (the sheet's height is measured again).
  const near = (a, b) => Math.abs(a.lat - b.lat) < 3e-4 && Math.abs(a.lon - b.lon) < 3e-4 && Math.abs(a.zoom - b.zoom) < 0.12;
  const part = async (name, run) => {
    if (only && !name.includes(only)) return;
    try { await run(); } catch (e) { say(false, name + ': could not be carried out', String(e.message || e).split('\n')[0].slice(0, 300)); }
  };
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
  const errors = (page, what) => say(!page.errors.length, what + ': no script errors', page.errors.join('; ').slice(0, 200));

  // ---- The opening: every parcel in sight and clear of everything, lines on, ride off and not even asked for -----------------
  const SIZES = [['desktop 1920', 1920, 1080], ['laptop 1366', 1366, 768], ['laptop 1280', 1280, 720], ['125% zoom', 1093, 614], ['200% zoom', 683, 384],
    ['tablet on its side', 1180, 820, true], ['tablet upright', 820, 1180, true], ['small tablet on its side', 1024, 768, true], ['small tablet upright', 768, 1024, true], ['tablet, toolbars showing', 1180, 700, true], ['phone', 390, 844, true]];
  await part('opening', async () => {
    for (const file of ['index.html', 'maplibre.html']) for (const [name, w, h, touch] of file === 'index.html' ? SIZES : [SIZES[1], SIZES[5], SIZES[6]]) {
      const page = await visit(file, [w, h], { touch, motion: true }), at = file + ', ' + name + ': ';
      await page.waitForTimeout(1200);
      await still(page);
      const s = await state(page), d = await drawn(page), c = await act.clearance(page, OVER), menu = w >= 768;
      const near = c.elements.filter((e) => e.visible).map((e) => [e.selector.split(',')[0], e.distance]).sort((a, b) => a[1] - b[1])[0] || ['', Infinity];
      say(d.lines && !d.ride && s.lines && !s.track && /2023/.test(s.picture), at + 'the 2023 photo, property lines on, ride off', JSON.stringify([s.picture, d]));
      say(!page.asked.some((u) => /route\.json|\.gpx/.test(u)), at + 'the ride is not asked for');
      say(menu ? s.pane === 'home-pane' : s.pane === '', at + (menu ? 'the menu is open at its start' : 'the menu starts closed'), s.pane);
      // Leaflet draws to whole pixels, so half a pixel is allowed.
      say(c.viewport.min >= 11.5 && near[1] >= 11.5, at + 'every parcel at least 12 px clear of the edges and of everything over the map', 'edge ' + c.viewport.min + ', nearest ' + near[0] + ' ' + (near[1] === Infinity ? '' : Math.round(near[1] * 10) / 10));
      errors(page, at.slice(0, -2));
      await shot(page, 'opening-' + file.replace('.html', '') + '-' + w + 'x' + h);
      await page.context().close();
    }
  });

  // ---- The tour with "Next" alone, and the one stop that shows the ride ------------------------------------------------------
  await part('tour', async () => {
    for (const file of ['index.html', 'maplibre.html']) {
      const page = await visit(file, [1366, 768]), at = file + ', tour: ', began = await act.mapState(page);
      await act.press(page, '#tour-start');
      const seen = [];
      for (let n = 1; n <= 9; n++) {
        await still(page);
        const s = await state(page), d = await drawn(page);
        seen.push(s.stop);
        if (n === 5) {
          const a = await act.mapState(page), c = await act.clearance(page, [...OVER, '#tour']);
          await page.waitForTimeout(1500);
          const near = Math.min(c.viewport.min, ...c.elements.filter((e) => e.visible).map((e) => e.distance)), words = (await state(page)).words;
          say(d.ride && /yellow line/.test(words) && near >= 11.5 && same(a, await act.mapState(page)), at + 'stop 5 shows the ride, still, over the whole farm, clear of the card', JSON.stringify([d.ride, near, words.slice(0, 40)]));
          await shot(page, 'tour-stop5-' + file.replace('.html', ''));
        }
        if (n === 6) say(!d.ride && !s.track, at + 'the ride is gone again at stop 6');
        if (n !== 5) say(!/yellow line/.test(s.words || '') || d.ride, at + 'stop ' + n + ' speaks of the yellow line only when it is there');
        await act.press(page, '#tour-next');
      }
      await still(page);
      const end = await state(page);
      say(seen.join() === [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => 'Stop ' + n + ' of 9').join(), at + '"Next" alone shows all nine stops', seen.join());
      say(end.pane === 'home-pane' && end.hash === '' && end.stop === null && same(await act.mapState(page), began, 0.05), at + '"Done" returns to the start and the whole farm', JSON.stringify(end));
      // With the ride switched on by the reader, stop 5 leaves it as it was; leaving by Back and by Close as well.
      await act.press(page, '#tools-open');
      await act.press(page, '#track', { scroll: true });
      await act.press(page, '#tools-back', { scroll: true });
      await act.press(page, '#tour-start');
      for (let n = 1; n < 5; n++) await act.press(page, '#tour-next');
      await still(page);
      await act.press(page, '#tour-next');
      await still(page);
      say((await drawn(page)).ride, at + 'a ride the reader switched on stays on after stop 5');
      await act.press(page, '#tour-back');
      await act.press(page, '#tour-close');
      await still(page);
      say((await drawn(page)).ride && (await state(page)).pane === 'home-pane', at + 'and after closing the tour from stop 5');
      errors(page, at.slice(0, -2));
      await page.context().close();
    }
  });

  // ---- The 2021 ride: two clicks from the start, and "Hide" puts everything back --------------------------------------------
  await part('ride', async () => {
    for (const [name, w, h, touch] of [SIZES[1], SIZES[2], SIZES[5], SIZES[6]]) {
      const page = await visit('index.html', [w, h], { touch }), at = 'ride, ' + name + ': ', go = touch ? act.tap : act.press;
      await go(page, '[data-topic=woods]');
      await still(page);
      const before = await act.mapState(page), reach = await act.hit(page, '#ride-toggle');
      say(reach.visible && reach.inViewport && !reach.covered, at + '"Show 2021 ride" is in sight without scrolling', act.why(reach));
      await go(page, '#ride-toggle');
      await still(page);
      const s = await state(page), d = await drawn(page), c = await act.clearance(page, []);
      say(d.ride && s.ride === 'Hide 2021 ride' && s.track, at + 'one press shows the line and the button becomes "Hide 2021 ride"', JSON.stringify([d.ride, s.ride]));
      say(/^The yellow line shows where the side-by-side went on June 13, 2021\. The dashed lines mark the property\. It covers [\d.]+ miles\.$/.test(s.rideWords || ''), at + 'the words name both lines', s.rideWords);
      say(c.viewport.min >= 0, at + 'the whole farm is in view with it', 'edge ' + c.viewport.min);
      if (name === 'laptop 1366') await shot(page, 'ride-1366x768');
      await go(page, '#ride-toggle');
      await still(page);
      const t = await state(page);
      say(!(await drawn(page)).ride && t.ride === 'Show 2021 ride' && !t.track && same(await act.mapState(page), before, 0.05), at + '"Hide 2021 ride" removes it and puts the map back');
      errors(page, at.slice(0, -2));
      await page.context().close();
    }
    // Without the property lines the words do not speak of them.
    const page = await visit('index.html#parcels=0', [1366, 768]);
    await act.press(page, '[data-topic=woods]');
    await act.press(page, '#ride-toggle');
    await still(page);
    const s = await state(page);
    say(/yellow line/.test(s.rideWords) && !/dashed/.test(s.rideWords), 'ride: with the lines off, the words leave the dashed lines out', s.rideWords);
    await page.context().close();
  });

  // ---- "Start over" from the middle of things --------------------------------------------------------------------------------
  await part('start over', async () => {
    const page = await visit('index.html', [1366, 768]), began = await act.mapState(page);
    const opening = async (what) => {
      await act.press(page, '#reset');
      await still(page);
      await page.waitForTimeout(6000);                      // anything that was still playing or loading would show by now
      const s = await state(page), d = await drawn(page);
      say(s.pane === 'home-pane' && s.hash === '' && /2023 photo/.test(s.picture) && d.lines && !d.ride && !d.compare && s.stop === null && same(await act.mapState(page), began, 0.05) && s.focus === 'H1',
        'start over, ' + what + ': the opening is back, with the focus on the title', JSON.stringify([s, d]));
    };
    await act.press(page, '[data-topic=woods]');
    await act.press(page, '#ride-toggle');
    await still(page);
    await act.press(page, '#ride-replay');
    await page.waitForTimeout(2500);
    await opening('during the replay');
    await act.press(page, '[data-topic=photos]');
    await still(page);
    await act.press(page, '#topic-main');                    // Play the years
    await page.waitForTimeout(1500);
    await opening('while the years play');
    await act.press(page, '[data-topic=photos]');
    await still(page);
    await page.getByRole('button', { name: /^Compare two years/ }).click();
    await still(page);
    await opening('while comparing');
    await act.press(page, '[data-topic=fields]');
    await page.locator('.fk').waitFor();
    await act.press(page, '#topic-main');
    await still(page);
    await opening('with a field open');
    errors(page, 'start over');
    await page.context().close();
    const hills = await visit('maplibre.html', [1366, 768]);
    await act.press(hills, '[data-topic=woods]');
    await still(hills);
    await act.press(hills, '#reset');
    await hills.waitForFunction(() => /index\.html$|\/$/.test(location.pathname) && window.farmMap, null, { timeout: 60000 });
    await still(hills);
    const s = await state(hills);
    say(s.pane === 'home-pane' && s.hash === '', 'start over on the map with hills leads to the flat map as it opens', JSON.stringify(s));
    await hills.context().close();
  });

  // ---- Leaving for another page and coming back ------------------------------------------------------------------------------
  await part('return', async () => {
    for (const file of ['index.html', 'maplibre.html']) {
      const page = await visit(file, [1366, 768]), at = file + ', return: ';
      await act.press(page, '#tour-start');
      await act.press(page, '#tour-next');
      await act.press(page, '#tour-next');
      await still(page);
      await act.press(page, '#tour-pics button:nth-child(2)');                 // the same place in 2023
      await still(page);
      const stop = await act.mapState(page);
      await act.press(page, '#tour-acts button');                             // this field's crop history
      await page.locator('.fk').waitFor();
      await still(page);
      for (let i = 0; i < 2; i++) await page.locator('.fk button[aria-label*="arlier"], .fk button[aria-label*="revious"]').first().click();
      const field = await act.mapState(page), year = await page.locator('.fk-year').textContent();
      const link = page.locator('.fk a[href*="fields.html"]');
      say(/from=tour-3-1/.test(await link.getAttribute('href')), at + 'the link to the field record says which stop it came from', await link.getAttribute('href'));
      await link.click();
      await page.waitForURL(/fields\.html/);
      const back = page.getByRole('link', { name: /Back to the tour/ });
      say(/#tour=3&pic=1$/.test(await back.getAttribute('href')), at + 'the record offers "Back to the tour", to the same stop and picture', await back.getAttribute('href'));
      await page.goBack();
      await page.waitForFunction(() => window.farmMap, null, { timeout: 90000 });
      await page.locator('.fk').waitFor();
      await still(page);
      const s = await state(page);
      say(s.hash === '#tour=3&pic=1' && s.pane === 'detail-pane' && (await page.locator('.fk-year').textContent()) === year && near(await act.mapState(page), field), at + 'the browser\'s Back puts the field, its year and the map back', JSON.stringify([s.hash, s.pane, year, field, await act.mapState(page)]));
      await page.keyboard.press('Escape');
      await still(page);
      const t = await state(page);
      say(t.stop === 'Stop 3 of 9' && /2023 photo/.test(t.picture) && same(await act.mapState(page), stop, 0.05), at + 'Escape returns to the same stop, picture and place', JSON.stringify([t.stop, t.picture]));
      await shot(page, 'tour-return-' + file.replace('.html', ''));
      errors(page, at.slice(0, -2));
      await page.context().close();
    }
    // Names that are not on the list lead nowhere but the start of the map.
    const page = await visit('index.html#tour=99', [1366, 768]);
    for (const bad of ['fields.html?from=javascript:alert(1)', 'traces.html?from=https://example.com', 'ribbon.html?from=tour-99', '3d.html?from=//example.com', 'poster.html?from=topic-nope']) {
      await page.goto(base + bad);
      await page.waitForTimeout(800);
      const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')));
      say(hrefs.every((h) => !/^(javascript:|\/\/)|example\.com/.test(h)) && hrefs.some((h) => /^(index\.html|\.\/)$/.test(h)), 'return: ' + bad.split('?')[0] + ' ignores a "from" that is not on the list', hrefs.filter((h) => /javascript|example/.test(h)).join());
    }
    for (const bad of ['#tour=99', '#tour=abc', '#topic=nope', '#topic=fields&near=nope']) {
      await page.goto('about:blank');
      await page.goto(base + 'index.html' + bad);
      await page.waitForFunction(() => window.farmMap);
      await still(page);
      const s = await state(page);
      say((/near/.test(bad) ? s.pane === 'topic-pane' : s.pane === 'home-pane') && !page.errors.length, 'return: index.html' + bad + ' opens something sensible', s.pane + ' ' + page.errors.join());
    }
    await page.context().close();
  });

  // ---- Slow and failed downloads ---------------------------------------------------------------------------------------------
  // ---- A field's sheet: "Close", the way back in the menu and Escape all lead to the same place ------------------------------------
  await part('closing', async () => {
    for (const file of ['index.html', 'maplibre.html']) for (const [how, close] of [['"Close"', (p) => act.press(p, '.fk-one .fk-solid')], ['the way back in the menu', (p) => act.press(p, '#detail-back')], ['Escape', (p) => p.keyboard.press('Escape')]]) {
      const page = await visit(file, [1366, 768]), at = file + ', closing a field with ' + how + ': ';
      await act.press(page, '[data-topic="fields"]');
      await still(page);
      const bar = await act.mapState(page);
      await act.press(page, '#topic-main');
      await page.waitForSelector('.fk-one:not([hidden])');
      await still(page);
      await close(page);
      await page.waitForTimeout(600);
      await still(page);
      const s = await state(page), now = await act.mapState(page);
      const seen = await page.evaluate(() => ({ bar: !!document.querySelector('.fk-all:not([hidden])'), sheet: !!document.querySelector('.fk-one:not([hidden])'),
        buttons: ['entire', 'zoom-in', 'zoom-out', 'legend-button', 'reset'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight; }) }));
      say(s.pane === 'topic-pane' && seen.bar && !seen.sheet, at + 'back at the topic with all the fields', JSON.stringify([s.pane, seen]));
      say(seen.buttons && same(now, bar, 0.05), at + 'the map shows the whole farm again and its buttons are in sight', JSON.stringify([bar, now]));
      // From the tools pane opened inside a topic, the way back names that topic.
      if (how === 'Escape') {
        await act.press(page, '#all-topics');
        await act.press(page, '[data-topic="photos"]');
        await still(page);
        await page.locator('#topic-more button', { hasText: 'Choose any year' }).click();
        say(/Photos over time/.test(await page.locator('#tools-back').textContent()), at + 'the tools opened from a topic offer the way back to it', await page.locator('#tools-back').textContent());
        await act.press(page, '#tools-back');
        await page.waitForTimeout(800);
        say((await state(page)).hash === '#topic=photos', at + 'and it leads there');
      }
      errors(page, at.slice(0, -2));
      await page.context().close();
    }
  });

  await part('downloads', async () => {
    let broken = true;
    const lines = await visit('index.html', [1366, 768], { before: (p) => p.route('**/data/parcels.geojson*', (r) => (broken ? r.abort() : r.continue())) });
    await lines.waitForTimeout(3000);
    let s = await state(lines), d = await drawn(lines);
    say(/property lines did not load/.test(s.trouble || '') && !d.lines && !d.ride && s.pane === 'home-pane' && !lines.asked.some((u) => /route\.json/.test(u)), 'downloads: when the outlines fail the page says so, stays usable and does not show the ride instead', JSON.stringify([s.trouble, d]));
    broken = false;
    await act.press(lines, '#again');
    await lines.waitForTimeout(1500);
    await still(lines);
    d = await drawn(lines);
    const c = await act.clearance(lines, OVER);
    say(d.lines && (await state(lines)).trouble === null && c.viewport.min >= 11.5, 'downloads: "Try again" brings the outlines and the fitted farm', JSON.stringify([d.lines, c.viewport.min]));
    await lines.context().close();

    const slow = await visit('index.html', [1366, 768], { before: (p) => p.route('**/data/route.json*', async (r) => { await new Promise((k) => setTimeout(k, 3000)); r.continue().catch(() => {}); }) });
    await act.press(slow, '[data-topic=woods]');
    await still(slow);
    await act.press(slow, '#ride-toggle');
    await slow.waitForTimeout(400);
    say(/Loading the 2021 ride/.test((await state(slow)).rideWords || ''), 'downloads: a slow ride says it is loading');
    await act.press(slow, '#ride-toggle');
    await slow.waitForTimeout(4500);
    say(!(await drawn(slow)).ride && (await state(slow)).ride === 'Show 2021 ride', 'downloads: a ride that arrives after "Hide" is not drawn');
    await slow.context().close();
    const late = await visit('index.html', [1366, 768], { before: (p) => p.route('**/data/route.json*', async (r) => { await new Promise((k) => setTimeout(k, 3000)); r.continue().catch(() => {}); }) });
    await act.press(late, '[data-topic=woods]');
    await act.press(late, '#ride-toggle');
    await late.waitForTimeout(300);
    await act.press(late, '#reset');
    await late.waitForTimeout(5000);
    s = await state(late);
    say(!(await drawn(late)).ride && s.pane === 'home-pane' && !s.track, 'downloads: a ride that arrives after "Start over" is not drawn and opens nothing', JSON.stringify(s));
    await late.context().close();

    const none = await visit('index.html', [1366, 768], { before: (p) => p.route('**/data/route.json*', (r) => r.abort()) });
    await act.press(none, '[data-topic=woods]');
    await act.press(none, '#ride-toggle');
    await none.waitForTimeout(2500);
    s = await state(none);
    say(/did not load/.test(s.rideWords || '') && !/yellow line/.test(s.rideWords || '') && !(await drawn(none)).ride, 'downloads: a ride that fails is not said to be on the map', s.rideWords);
    await act.press(none, '#all-topics');
    await act.press(none, '#tour-start');
    for (let n = 1; n <= 5; n++) await act.press(none, '#tour-next');
    say((await state(none)).stop === 'Stop 6 of 9' && !none.errors.length, 'downloads: the tour goes on past stop 5 without the ride');
    await none.context().close();
  });

  // ---- The menu under one finger ---------------------------------------------------------------------------------------------
  await part('touch', async () => {
    for (const [name, w, h] of [SIZES[5], SIZES[6], SIZES[7], SIZES[8], SIZES[9]]) {
      const page = await visit('index.html', [w, h], { touch: true }), at = 'touch, ' + name + ': ';
      await act.tap(page, '#tools-open');
      await page.waitForTimeout(600);
      const read = () => page.evaluate(() => { const c = document.getElementById('controls'), s = document.getElementById('slider'); return { top: Math.round(c.scrollTop), most: c.scrollHeight - c.clientHeight, page: document.scrollingElement.scrollTop + window.scrollY, slider: s.value,
        pane: [...document.querySelectorAll('.pane')].filter((e) => !e.hidden).map((e) => e.id).join(), title: Math.round(document.querySelector('#panel h1').getBoundingClientRect().top), open: document.querySelectorAll('#tools-pane details[open]').length, boxes: [...document.querySelectorAll('#tools-pane input[type=checkbox]')].map((b) => b.checked).join() }; });
      const map = await act.mapState(page), first = await read();
      const box = await page.evaluate(() => { const r = document.getElementById('controls').getBoundingClientRect(); return { x: r.left + r.width / 2, left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
      const from = async (selector) => page.evaluate(([s, top, bottom]) => { const e = [...document.querySelectorAll(s)].find((x) => { const r = x.getBoundingClientRect(); return r.height && r.top > top + 10 && r.bottom < bottom - 10; }); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, [selector, box.top, box.bottom]);
      // Up from a slider, from a button, from plain words, then on until the end; an extra swipe at the end must do nothing else either.
      const starts = [await from('#slider'), await from('#tools-pane button'), await from('#tools-pane h2, #tools-pane label'), { x: box.x, y: box.bottom - 30 }, { x: box.x, y: box.bottom - 30 }, { x: box.x, y: box.bottom - 30 }].filter(Boolean);
      for (const p of starts) { await act.swipe(page, p, { x: p.x, y: Math.max(box.top + 5, p.y - 320) }); await page.waitForTimeout(450); }
      const low = await read();
      const last = await page.evaluate(() => { const all = [...document.querySelectorAll('#tools-pane a, #tools-pane button, #tools-pane summary')].filter((e) => e.getClientRects().length), e = all[all.length - 1], r = e.getBoundingClientRect(), c = document.getElementById('controls').getBoundingClientRect(); return { name: e.textContent.trim().slice(0, 30), seen: r.top >= c.top - 1 && r.bottom <= c.bottom + 1 }; });
      say(first.most > 40 ? low.top >= first.most - 2 && last.seen : last.seen, at + 'swiping up from a slider, a button and the words reaches the last item', JSON.stringify([low.top, first.most, last]));
      for (let i = 0; i < starts.length + 1; i++) { await act.swipe(page, { x: box.x, y: box.top + 30 }, { x: box.x, y: Math.min(box.bottom - 5, box.top + 350) }); await page.waitForTimeout(450); }
      const up = await read();
      say(up.top === 0, at + 'swiping down returns to the first item', String(up.top));
      say(same(await act.mapState(page), map, 0) && up.page === 0, at + 'the map and the page behind did not move');
      say(up.pane === first.pane && up.slider === first.slider && up.open === first.open && up.boxes === first.boxes && up.title === first.title, at + 'no button was pressed, no slider or switch changed, and the title stayed put', JSON.stringify([up, first]));
      // A drag along the slider still moves it.
      const s = await page.evaluate(() => { const r = document.getElementById('slider').getBoundingClientRect(); return { left: r.left, right: r.right, y: r.top + r.height / 2 }; });
      await act.swipe(page, { x: s.right - 12, y: s.y }, { x: s.left + (s.right - s.left) * 0.4, y: s.y }, { steps: 14, hold: 60 });
      await page.waitForTimeout(500);
      say((await read()).slider !== first.slider, at + 'a drag along the year slider still changes the year', (await read()).slider + ' from ' + first.slider);
      errors(page, at.slice(0, -2));
      await page.context().close();
    }
    // Fields on a tablet, turned both ways: nothing over anything else, and the credits in sight.
    const page = await visit('index.html', [1180, 820], { touch: true });
    await act.tap(page, '[data-topic=fields]');
    await page.locator('.fk').waitFor();
    for (const [w, h, name] of [[1180, 820, 'on its side'], [820, 1180, 'upright']]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(1500);
      await still(page);
      const r = await page.evaluate(() => { const box = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const q = e.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; }, hit = (a, b) => a && b && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
        const credit = box('.leaflet-control-attribution'), over = ['#panel', '.fk', '#legend', '#reset', '.leaflet-control-zoom', '#entire'].filter((s) => hit(credit, box(s)));
        return { credit, over, on: credit && credit[0] >= 0 && credit[3] <= innerHeight + 1, name: document.getElementById('legend-name').textContent, year: document.querySelector('.fk-year') && document.querySelector('.fk-year').textContent }; });
      say(r.on && !r.over.length && /^2025 crop estimates over the 2023 photo$/.test(r.name), 'touch, fields on a tablet ' + name + ': the credits are in sight, under nothing, and the estimates are named apart from the photo', JSON.stringify(r));
      await shot(page, 'fields-tablet-' + w + 'x' + h);
    }
    await page.context().close();
  });

  await browser.close();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
