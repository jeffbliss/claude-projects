#!/usr/bin/env node
/* Proves the helpers in act.js on a served copy of the site.
 *
 *   node tests/lib/selftest.js http://localhost:8814/            the site as last committed before the menu was rebuilt
 *   node tests/lib/selftest.js http://localhost:8814/ --new      any later build: leaves out the two checks that rely on the old menu
 *
 * One PASS or FAIL line per check; exits with 1 if any failed. Without an address it does nothing and exits with 0,
 * because tests/validate.py runs every "*test*" file it finds and has no server to give this one.
 * This is a desktop browser set to other sizes and given a pretend finger, not a test on real devices.
 */
'use strict';
const { chromium } = require('playwright');
const act = require('./act.js');

const base = process.argv.slice(2).find((a) => /^https?:/.test(a));
const NEW = process.argv.includes('--new');
if (!base) { console.log('SKIP  tests/lib/selftest.js needs the address of a served copy: node tests/lib/selftest.js http://localhost:PORT/'); process.exit(0); }

let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (note ? '   ' + note : '')); };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ready = async (page, file) => { await page.goto(new URL(file, base).href); await page.waitForFunction(() => window.farmMap, null, { timeout: 30000 }); await wait(1200); };
const near = (a, b) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6;
const scrollTop = (page, s) => page.evaluate((x) => document.querySelector(x).scrollTop, s);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    // ---- A desktop screen, flat map ------------------------------------------------------------------------------------
    let ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } }), page = await ctx.newPage();
    await ready(page, 'index.html');
    let h = await act.hit(page, '#collapse');
    check('hit: a control in plain sight', h.found && h.visible && h.inViewport && !h.covered && h.box.width > 40, JSON.stringify(h.box));
    h = await act.hit(page, '#no-such-thing');
    check('hit: something that is not there', !h.found && !h.visible);
    h = await act.hit(page, '#trouble');
    check('hit: something hidden', h.found && !h.visible);
    let threw = null;
    try { await act.press(page, '#trouble-close'); } catch (e) { threw = e; }
    check('press: refuses a hidden control, in words', !!threw && /not visible/.test(threw.message), threw && threw.message);

    await act.press(page, '#collapse');
    check('press: a real click closes the menu', await page.evaluate(() => document.getElementById('collapse').getAttribute('aria-expanded')) === 'false');
    await act.press(page, '#collapse');
    check('press: and opens it again', await page.evaluate(() => document.getElementById('collapse').getAttribute('aria-expanded')) === 'true');

    const s0 = await act.mapState(page);
    check('mapState: the flat map', s0 && s0.host === 'flat' && s0.lat > 43.2 && s0.lat < 43.3 && s0.lon < -91.6 && s0.lon > -91.7 && s0.zoom > 10 && s0.zoom < 21 && s0.pitch === 0, s0 && 'zoom ' + s0.zoom.toFixed(2));

    // Lines on the flat map. Whatever they start as, switch each on, look, switch it off, look.
    const set = async (id, want) => { if (await page.evaluate((i) => document.getElementById(i).checked, id) !== want) await act.press(page, '#' + id, { scroll: true }); await wait(900); };
    for (const id of ['parcels', 'track']) {
      if (await act.hit(page, '#' + id).then((x) => !x.visible)) { check('layers: ' + id + ' (flat)', NEW, 'its box is not in the open menu here; try it where the new menu keeps it'); continue; }
      await set(id, true);
      const on = (await act.layers(page)).drawings[id];
      await set(id, false);
      const off = (await act.layers(page)).drawings[id];
      check('layers: ' + id + ' comes and goes (flat)', on.on && on.features > 0 && !off.on && off.features === 0, 'on: ' + JSON.stringify(on) + ' off: ' + JSON.stringify(off));
    }
    const l0 = await act.layers(page);
    check('layers: the picture on the map (flat)', l0.host === 'flat' && /^naip_\d+_nc$/.test(l0.picture || ''), l0.picture);

    // The whole farm, and how far its outlines stay from things.
    const entire = (await act.hit(page, '#entire')).visible ? '#entire' : null;
    if (entire) { await act.press(page, entire, { scroll: true }); await wait(2500); }
    const c = await act.clearance(page, ['#panel', '#dock', '#legend', '.leaflet-bottom.leaflet-right', '#no-such-thing']);
    const panel = c.elements[0];
    check('clearance: the outlines against the window and the menu', c.vertices > 100 && c.edges > 100 && Number.isFinite(c.viewport.min) && panel.visible && Number.isFinite(panel.distance) && !c.elements[4].found,
      'vertices ' + c.vertices + ', window ' + JSON.stringify(c.viewport) + ', ' + c.elements.filter((e) => e.visible).map((e) => e.selector + ' ' + e.distance + (e.overFarm ? ' (over the farm)' : '')).join(', '));
    if (!NEW) check('clearance: "Show entire farm" keeps every outline on the screen and clear of the menu', c.viewport.min > 0 && panel.distance > 0 && !panel.overFarm, 'smallest ' + c.min);
    // Close in, the outlines must run off the screen, and the helper must say so.
    await page.evaluate(() => window.farmMap.fly([43.2437, -91.6671], 18, { left: 0, top: 0, right: 0, bottom: 0 }, { animate: false }));
    await wait(500);
    const close = await act.clearance(page, ['#panel']);
    check('clearance: says when the outlines leave the screen', close.viewport.min < 0, JSON.stringify(close.viewport));

    const tabs = await act.tabOrder(page, 14);
    check('tabOrder: Tab moves through the page', tabs.length >= 8 && tabs.every((t) => t.width > 0 && t.height > 0 && t.name) && new Set(tabs.map((t) => t.name + t.text)).size === tabs.length,
      tabs.map((t) => t.name + ' ' + t.width + 'x' + t.height + ' ' + t.indicator).join(' | '));
    check('tabOrder: sees a focus indicator', tabs.filter((t) => t.indicator !== 'none').length >= tabs.length - 2, tabs.filter((t) => t.indicator === 'none').map((t) => t.name).join(', ') || 'every stop has one');
    await ctx.close();

    // ---- A laptop: the known fault of the old menu ----------------------------------------------------------------------
    if (!NEW) {
      ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      page = await ctx.newPage();
      await ready(page, 'index.html');
      await act.press(page, '#groups > details:nth-of-type(2) > summary', { scroll: true });
      await wait(400);
      threw = null;
      try { await act.press(page, '#tour-start'); } catch (e) { threw = e; }
      check('press: FAILS on "Take the tour" at 1366x768, covered by "See the hills in 3D"', !!threw && threw.hit && threw.hit.coveredBy === '#swap' && await page.evaluate(() => document.getElementById('tour').hidden), threw ? threw.message : 'it was pressed');
      // What the older tests did: a click made inside the page goes through all the same.
      await page.evaluate(() => document.getElementById('tour-start').click());
      check('press: where element.click() inside the page goes through regardless', await page.evaluate(() => !document.getElementById('tour').hidden));
      await page.keyboard.press('Escape');
      await wait(400);
      const under = (await act.hit(page, '#tour-start')).box.y;
      h = await act.press(page, '#tour-start', { scroll: true });
      check('press: { scroll: true } turns the wheel over the menu first, then presses', h.box.y < under && !h.covered && await page.evaluate(() => !document.getElementById('tour').hidden), 'the button moved up from ' + under + ' to ' + h.box.y);
      await ctx.close();
    }

    // ---- A tablet on its side, with a finger -------------------------------------------------------------------------------
    ctx = await browser.newContext({ viewport: { width: 1180, height: 745 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    page = await ctx.newPage();
    await ready(page, 'index.html');
    // Open a group of the old menu, so there is more menu than screen.
    if (!NEW) { await act.tap(page, '#groups > details:nth-of-type(1) > summary', { scroll: true }); await wait(400); }
    const box = (await act.hit(page, '#panel')).box, x = box.x + box.width / 2;
    const room = await page.evaluate(() => { const p = document.getElementById('panel'); return p.scrollHeight - p.clientHeight; });
    const at0 = await act.mapState(page), top0 = await scrollTop(page, '#panel');
    await act.swipe(page, { x, y: box.y + box.height * 0.8 }, { x, y: box.y + box.height * 0.3 });
    await wait(900);
    const at1 = await act.mapState(page), top1 = await scrollTop(page, '#panel');
    check('swipe: a finger dragged up the menu scrolls the menu', room > 0 && top1 > top0, 'scrollTop ' + top0 + ' to ' + top1 + ' of ' + room);
    check('swipe: and the map under it stays where it was', near(at0, at1), at0.lat.toFixed(6) + ', ' + at0.lon.toFixed(6));
    await act.swipe(page, { x: 800, y: 500 }, { x: 800, y: 300 });
    await wait(900);
    const at2 = await act.mapState(page);
    check('swipe: a finger dragged on the map moves the map', !near(at1, at2) && at2.lat < at1.lat, 'moved ' + ((at1.lat - at2.lat) * 111132).toFixed(0) + ' m south');
    await act.swipe(page, { x, y: box.y + box.height * 0.3 }, { x, y: box.y + box.height * 0.8 });
    await wait(900);
    const closed = () => page.evaluate(() => document.getElementById('collapse').getAttribute('aria-expanded'));
    const was = await closed();
    await act.tap(page, '#collapse', { scroll: true });
    await wait(300);
    check('tap: a finger on "Hide menu" hides it', (await closed()) !== was, was + ' to ' + await closed());
    await ctx.close();

    // ---- The map with hills ------------------------------------------------------------------------------------------------------
    ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    page = await ctx.newPage();
    await ready(page, 'maplibre.html#hills');
    await page.waitForFunction(() => window.farmMap.map.loaded(), null, { timeout: 60000 }).catch(() => {});
    const s1 = await act.mapState(page);
    check('mapState: the map with hills', s1 && s1.host === 'hills' && s1.hillsUp && s1.pitch > 40 && s1.lat > 43.2 && s1.lat < 43.3 && s1.zoom > 10, s1 && 'zoom ' + s1.zoom.toFixed(2) + ', pitch ' + s1.pitch);
    for (const id of ['parcels', 'track']) {
      if (await act.hit(page, '#' + id).then((v) => !v.visible)) { check('layers: ' + id + ' (hills)', NEW, 'its box is not in the open menu here; try it where the new menu keeps it'); continue; }
      const tick = async (want) => {
        if (await page.evaluate((i) => document.getElementById(i).checked, id) !== want) await act.press(page, '#' + id, { scroll: true });
        await page.waitForFunction(([i, w]) => { const m = window.farmMap.map, d = m.getStyle().sources[i].data; return ((d && d.features) || []).length > 0 === w && m.loaded(); }, [id, want], { timeout: 30000 }).catch(() => {});
        await wait(600);
      };
      await tick(true);
      const on = (await act.layers(page)).drawings[id];
      await tick(false);
      const off = (await act.layers(page)).drawings[id];
      check('layers: ' + id + ' comes and goes (hills)', on.on && on.features > 0 && on.onScreen && !off.on && !off.onScreen, 'on: ' + JSON.stringify(on) + ' off: ' + JSON.stringify(off));
    }
    const l1 = await act.layers(page);
    check('layers: the picture on the map (hills)', l1.host === 'hills' && /^naip_\d+_nc$/.test(l1.picture || ''), l1.picture);
    const c1 = await act.clearance(page, ['#panel']);
    check('clearance: works on the map with hills too', c1.vertices > 100 && Number.isFinite(c1.viewport.min), JSON.stringify(c1.viewport));
    await ctx.close();
  } catch (e) {
    failed++;
    console.log('FAIL  the self-test stopped: ' + (e.stack || e));
  }
  await browser.close();
  console.log(failed ? failed + ' failed' : 'All passed');
  process.exit(failed ? 1 : 0);
})();
