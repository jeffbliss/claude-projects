#!/usr/bin/env node
/* How long each page takes to load, and how much it downloads.
 *
 * Usage: node tests/perf/measure.js BASE_URL OUT.json [--pages=index.html,3d.html] [--speed=home,full] [--runs=1]
 *   node tests/perf/measure.js https://jeffbliss.github.io/claude-projects/sersland-farm/ /tmp/live.json
 *   node tests/perf/measure.js http://localhost:8808/ /tmp/local.json
 *
 * Every load starts with an empty cache. "home" limits the browser to 25 Mbit/s down, 3 up, with 40 ms added
 * to each request; "full" is whatever the machine has. Times are from the start of navigation:
 *   usable       the page's own "loading" message has gone and its main picture is on screen
 *   first tile   the first map tile (or main picture) has arrived
 *   settled      the last download finished, with none started for 1.5 s after it
 * Drawing is done in software here (no graphics card), so the 3D pages are slower than on a real device.
 * This is a desktop browser set to phone and laptop sizes, not a test on real devices.
 */
const fs = require('fs');
const { chromium } = require('playwright');

const SIZES = { laptop: { width: 1280, height: 800 }, phone: { width: 390, height: 780 } };
const SPEEDS = { home: { downloadThroughput: 25e6 / 8, uploadThroughput: 3e6 / 8, latency: 40, offline: false }, full: null };
const PICTURE = /\/tiles\/(?!.*\.json).*\.(webp|png)|\/poster\/.*\.jpg|\/ribbon\/.*\.webp|\/3d\/.*\.jpg/;

// True once the page can be used. Runs in the page; must not assume an element exists.
const usable = () => {
  const shown = (e) => e && !e.hidden && getComputedStyle(e).display !== 'none';
  const waiting = ['status', 'loading'].some((id) => shown(document.getElementById(id)));
  if (waiting || !window.__picture) return false;
  if (document.querySelector('.leaflet-container')) return !!document.querySelector('.leaflet-tile-loaded');
  const main = document.querySelector('img.main');
  return main ? main.complete && main.naturalWidth > 0 : true;
};

async function measure(browser, url, size, speed) {
  const context = await browser.newContext({ viewport: SIZES[size], hasTouch: size === 'phone', isMobile: size === 'phone' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (SPEEDS[speed]) await cdp.send('Network.emulateNetworkConditions', SPEEDS[speed]);

  const live = new Map(), done = [], failed = [], errors = [];
  let start = null, last = 0, firstPicture = null;
  cdp.on('Network.requestWillBeSent', (e) => {
    if (e.request.url.startsWith('data:') || e.request.url.startsWith('blob:')) return;
    if (start === null) start = e.timestamp;
    live.set(e.requestId, { url: e.request.url, from: e.timestamp - start });
  });
  cdp.on('Network.loadingFinished', (e) => {
    const r = live.get(e.requestId);
    if (!r) return;
    live.delete(e.requestId);
    last = e.timestamp - start;
    done.push({ ...r, to: last, bytes: e.encodedDataLength });
    if (firstPicture === null && PICTURE.test(r.url)) { firstPicture = last; page.evaluate(() => { window.__picture = true; }).catch(() => {}); }
  });
  cdp.on('Network.loadingFailed', (e) => {
    const r = live.get(e.requestId);
    live.delete(e.requestId);
    if (r && !e.canceled) failed.push(r.url + ' ' + e.errorText);
  });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(r.url() + ' ' + r.status()); });
  page.on('pageerror', (e) => errors.push(e.message));

  const began = Date.now();
  await page.goto(url, { waitUntil: 'commit', timeout: 90000 });
  let ready = null;
  try {
    await page.waitForFunction(usable, null, { polling: 50, timeout: 90000 });
    ready = await page.evaluate(() => performance.now() / 1000);
  } catch (e) { errors.push('never became usable'); }
  const before = done.filter((r) => ready !== null && r.to <= ready);
  let quiet = Date.now(), count = -1;
  while (Date.now() - quiet < 1500 && Date.now() - began < 120000) {
    const now = done.length * 1e4 + live.size;
    if (now !== count || live.size) { count = now; quiet = Date.now(); }
    await page.waitForTimeout(100);
  }
  const heap = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize').value;
  await context.close();
  const sum = (list) => list.reduce((n, r) => n + r.bytes, 0);
  const seen = {};
  for (const r of done) seen[r.url] = (seen[r.url] || 0) + 1;
  return {
    size, speed, usable: ready, firstTile: firstPicture, settled: last,
    requestsBeforeUsable: before.length, bytesBeforeUsable: sum(before), requests: done.length, bytes: sum(done), heap,
    largest: done.slice().sort((a, b) => b.bytes - a.bytes).slice(0, 6).map((r) => [r.url.replace(/^https?:\/\/[^/]+/, ''), r.bytes]),
    repeated: Object.entries(seen).filter(([, n]) => n > 1).map(([u, n]) => [u.replace(/^https?:\/\/[^/]+/, ''), n]),
    failed, errors,
  };
}

(async () => {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
  if (args.length !== 2) { console.error('Usage: node measure.js BASE_URL OUT.json [--pages=a,b] [--speed=home,full] [--runs=1]'); process.exit(2); }
  const base = args[0].replace(/\/?$/, '/');
  const pages = (opt.pages || 'index.html,maplibre.html,3d.html,poster.html,ribbon.html').split(',');
  const runs = Number(opt.runs || 1);
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const out = [];
  console.log('page            size    speed  usable  1st tile  settled   before usable     all told        heap');
  for (const name of pages) for (const size of Object.keys(SIZES)) for (const speed of (opt.speed || 'home,full').split(',')) {
    const all = [];
    for (let i = 0; i < runs; i++) all.push(await measure(browser, base + name, size, speed));
    const m = all.sort((a, b) => (a.usable || 1e9) - (b.usable || 1e9))[Math.floor(all.length / 2)];      // the middle run
    out.push({ page: name, ...m });
    const s = (v) => (v == null ? '  -  ' : v.toFixed(1) + ' s').padStart(7), mb = (v) => (v / 1e6).toFixed(2) + ' MB';
    console.log(name.padEnd(15), size.padEnd(7), speed.padEnd(5), s(m.usable), s(m.firstTile), ' ', s(m.settled), '  ',
      (m.requestsBeforeUsable + ' / ' + mb(m.bytesBeforeUsable)).padEnd(15), (m.requests + ' / ' + mb(m.bytes)).padEnd(15), mb(m.heap),
      m.failed.length ? 'FAILED ' + m.failed.length : '', m.errors.length ? 'ERRORS ' + m.errors.join('; ') : '');
  }
  await browser.close();
  fs.writeFileSync(args[1], JSON.stringify({ base, taken: new Date().toISOString(), results: out }, null, 1));
})();
