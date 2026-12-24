#!/usr/bin/env node
/* Pictures of every page and every view of the main map, with a check for obvious breakage; and a way to compare two sets.
 *
 * Usage: node tests/visual/shots.js take BASE_URL FOLDER [--only=WORD]
 *        node tests/visual/shots.js compare BEFORE_FOLDER AFTER_FOLDER [--limit=1]      (percent of pixels allowed to differ)
 *   node tests/visual/shots.js take http://localhost:8808/ /tmp/shots_after
 *   node tests/visual/shots.js compare /tmp/shots_before /tmp/shots_after
 *
 * Views, overlays and pages are found on the page itself, so new and renamed ones are picked up. Each picture starts
 * from a fresh load. Keep the folders outside the repository. Exits with 1 if anything was flagged.
 * This is a desktop browser set to phone and tablet sizes, not a test on real devices.
 */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const SIZES = { laptop: [1280, 800], phone: [390, 780], tablet: [768, 1024], wide: [1024, 768] };
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const launch = () => chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

// ---- Things to do on the main map -----------------------------------------
const click = (page, selector) => page.evaluate((s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, selector);
const openPanel = (page, open) => page.evaluate((want) => {
  const b = document.getElementById('collapse');
  if (b && (b.getAttribute('aria-expanded') === 'true') !== want) b.click();
}, open);
// The views, the switches and the prints are in "Map tools and prints"; the less used views are under "More views and map details".
const tools = async (page) => {
  await page.evaluate(() => {
    const pane = document.getElementById('tools-pane'), more = document.getElementById('more');
    if (pane && pane.hidden) document.getElementById('tools-open').click();
    if (more && more.getAttribute('aria-expanded') !== 'true') more.click();
  });
};
const view = (id) => async (page) => { await tools(page); await click(page, `#view-list button[data-id="${id}"]`); };
const tick = (id) => async (page) => { await tools(page); await page.waitForSelector('#' + id, { state: 'attached' }); await click(page, '#' + id); };
const topic = (id) => (page) => click(page, `[data-topic="${id}"]`);
const stop = (n) => async (page) => { await click(page, '#tour-start'); for (let i = 1; i < n; i++) { await page.waitForTimeout(250); await click(page, '#tour-next'); } };
const tapMap = async (page) => {
  const [w, h] = [page.viewportSize().width, page.viewportSize().height];
  await page.mouse.click(w >= 700 ? w * 0.7 : w / 2, h * 0.55);
  await page.waitForTimeout(8000);          // a drop of rain can run for seven seconds, part of it off the screen
};
const setValue = (id, pick) => (page) => page.evaluate(([i, p]) => {
  const e = document.getElementById(i);
  if (!e) return;
  e.value = p === 'first' ? e.min || 0 : e.options[e.options.length - 1].value;
  e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}, [id, pick]);
const nextCard = async (page) => { await settle(page); await click(page, '#tour-next'); };

/** What the main map offers, read from the page. */
async function discover(page) {
  await tools(page);
  return page.evaluate(() => ({
    topics: [...document.querySelectorAll('[data-topic]')].map((b) => b.dataset.topic),
    stops: +(/of (\d+)/.exec((document.getElementById('tour-count') || {}).textContent || '') || [])[1] || 9,
    views: [...document.querySelectorAll('#view-list button')].filter((b) => !b.hidden).map((b) => [b.dataset.id, b.textContent.trim()]),
    overlays: [...document.querySelectorAll('#controls input[type=checkbox]')].filter((c) => !c.checked && !c.closest('label[hidden], div[hidden]:not(.pane)')).map((c) => c.id),
    pages: [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => /^[\w-]+\.html$/.test(h)))],
  }));
}

function plan({ views, overlays, pages, topics, stops }) {
  const list = [];
  const add = (name, sizes, ...steps) => { for (const s of sizes) list.push({ name: name + '_' + s, size: s, file: 'index.html', steps }); };
  const all = Object.keys(SIZES), big = ['laptop'];
  add('main_start', all);
  add('main_panel-open', ['phone'], (p) => openPanel(p, true));
  add('main_tools', all, (p) => openPanel(p, true), tools);
  add('main_oldest-photo', all, tools, setValue('slider', 'first'));
  add('main_then-and-now', all, tools, setValue('compare', 'last'));
  for (let n = 1; n <= stops; n++) add('main_tour-stop-' + n, n === 1 || n === 5 ? all : big, stop(n));
  for (const id of topics) add('main_topic-' + slug(id), all, (p) => openPanel(p, true), topic(id));
  add('main_ride', all, (p) => openPanel(p, true), topic('woods'), settle, (p) => click(p, '#ride-toggle'));
  add('main_field', ['laptop', 'tablet', 'wide'], topic('fields'), settle, (p) => click(p, '#topic-main'));
  add('main_facts', all, (p) => click(p, '#facts-start'));
  add('main_facts-second', big, (p) => click(p, '#facts-start'), nextCard);
  add('main_stories', all, (p) => click(p, '#storms-start'));
  for (const [id, label] of views) {
    add('main_view-' + slug(id || label), big, view(id));
    if (/water/i.test(id)) add('main_view-' + slug(id) + '-tapped', ['laptop', 'phone'], view(id), settle, tapMap);
    if (/soil/i.test(id)) {
      add('main_view-' + slug(id) + '-tapped', ['laptop', 'phone'], view(id), settle, tapMap);
      add('main_view-' + slug(id) + '-land-cover', big, view(id), settle, tick('cover'));
    }
  }
  for (const id of overlays) add('main_overlay-' + slug(id), big, tick(id));
  for (const file of pages) for (const s of all) list.push({ name: slug(file.replace('.html', '')) + '_' + s, size: s, file, steps: [] });
  return list;
}

// ---- Waiting ---------------------------------------------------------------
/** Until nothing is downloading and two pictures in a row are the same. */
async function settle(page) {
  const net = page.net;
  let quiet = Date.now();
  const began = Date.now();
  while (Date.now() - quiet < 600 && Date.now() - began < 30000) { if (net.open.size) quiet = Date.now(); await page.waitForTimeout(100); }
  let last = null;
  for (let i = 0; i < 25; i++) {
    const now = await page.screenshot();
    if (last && now.equals(last) && !net.open.size) return now;
    last = now;
    await page.waitForTimeout(350);
  }
  net.notes.push('the picture never stopped changing');
  return last;
}

// ---- Looking for breakage --------------------------------------------------
/** Runs in the page: controls that are off the screen, covered up, or whose words are cut off. */
function inspect() {
  const out = [], [W, H] = [innerWidth, innerHeight];
  const dialog = [...document.querySelectorAll('[role=dialog], dialog[open]')].find((d) => d.getClientRects().length);
  const name = (e) => (e.id ? '#' + e.id + ' ' : '') + '"' + (e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40) + '"';
  const scroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX + getComputedStyle(p).overflowY)) return p; return null; };
  const pageScrolls = document.documentElement.scrollHeight > H + 1;
  const controls = [...(dialog || document).querySelectorAll('button, a.button, a[href], select, summary, input:not([type=checkbox]), label.check, .leaflet-control-zoom a, [role=status], .side-label')];
  // Notes let taps through, which also hides them from elementFromPoint, so make everything solid while looking.
  const solid = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '#caution, .side-label, [role=status] { pointer-events: auto !important; }' }));
  const seenAt = (px, py) => document.elementFromPoint(px, py);
  for (const e of controls) {
    const r = e.getBoundingClientRect(), css = getComputedStyle(e);
    if (!r.width || !r.height || css.visibility === 'hidden' || (r.width <= 1 && r.height <= 1)) continue;
    if (e.tagName !== 'SUMMARY' && e.closest('details:not([open])')) continue;      // folded away: a browser may still give it a size      // nothing, or words kept only for a screen reader
    if (css.display !== 'inline' && e.scrollWidth > e.clientWidth + 2 && e.tagName !== 'INPUT' && e.tagName !== 'SELECT') out.push('words cut off: ' + name(e));
    const box = scroller(e), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (box) {
      const b = box.getBoundingClientRect();
      if (y < b.top || y > b.bottom || x < b.left || x > b.right) continue;                     // scrolled out of its box, which is fine
    } else if (r.left < -1 || r.right > W + 1 || (!pageScrolls && (r.top < -1 || r.bottom > H + 1))) { out.push('off the screen: ' + name(e)); continue; }
    // Look at both ends as well as the middle: a note can slide halfway under the panel.
    for (const at of [r.left + Math.min(8, r.width / 4), x, r.right - Math.min(8, r.width / 4)]) {
      if (at < 0 || y < 0 || at >= W || y >= H) continue;
      const top = seenAt(at, y);
      if (top && !e.contains(top) && !top.contains(e)) { out.push((at === x ? 'covered up: ' : 'partly covered: ') + name(e) + ' by ' + name(top)); break; }
    }
  }
  solid.remove();
  if (document.documentElement.scrollWidth > W + 1) out.push('the page is ' + document.documentElement.scrollWidth + ' px wide on a ' + W + ' px screen');
  const map = document.querySelector('#map, canvas');
  const panel = document.querySelector('#panel');
  const p = panel && panel.getBoundingClientRect();
  return { problems: [...new Set(out)], map: map && { left: p && p.width < W * 0.6 ? Math.round(p.right) : 0, width: W, height: H } };
}

/** Runs in a blank page: how much of a picture is one flat color, or how much two pictures differ. */
async function study({ a, b, map }) {
  const load = async (src) => {
    const i = new Image();
    i.src = 'data:image/png;base64,' + src;
    await i.decode();
    const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(i, 0, 0);
    return { c, g, w: i.width, h: i.height, px: g.getImageData(0, 0, i.width, i.height).data };
  };
  const one = await load(a);
  if (!b) {
    let flat = 0, all = 0;
    for (let y = 0; y + 24 <= one.h; y += 24) for (let x = map.left; x + 24 <= one.w; x += 24) {
      let lo = 255, hi = 0;
      for (let j = y; j < y + 24; j += 3) for (let i = x; i < x + 24; i += 3) { const v = one.px[(j * one.w + i) * 4 + 1]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      all++;
      if (hi - lo <= 2) flat++;
    }
    return { flat: flat / all };
  }
  const two = await load(b);
  if (one.w !== two.w || one.h !== two.h) return { share: 1 };
  const mark = one.g.createImageData(one.w, one.h);
  let n = 0;
  for (let i = 0; i < one.px.length; i += 4) {
    const far = Math.max(Math.abs(one.px[i] - two.px[i]), Math.abs(one.px[i + 1] - two.px[i + 1]), Math.abs(one.px[i + 2] - two.px[i + 2])) > 24;
    if (far) n++;
    mark.data.set(far ? [255, 0, 80, 255] : [two.px[i] / 3, two.px[i + 1] / 3, two.px[i + 2] / 3, 255], i);
  }
  one.g.putImageData(mark, 0, 0);
  return { share: n / (one.w * one.h), picture: one.c.toDataURL('image/png').split(',')[1] };
}

// ---- Commands ----------------------------------------------------------------
async function open(browser, base, job) {
  const [width, height] = SIZES[job.size];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'reduce', hasTouch: job.size !== 'laptop' });
  const page = await context.newPage();
  const net = page.net = { open: new Set(), notes: [] };
  page.on('request', (r) => { if (/^https?:/.test(r.url())) net.open.add(r); });
  page.on('requestfinished', (r) => net.open.delete(r));
  page.on('requestfailed', (r) => { net.open.delete(r); if (!/ABORTED/.test((r.failure() || {}).errorText)) net.notes.push('did not load: ' + r.url() + ' ' + r.failure().errorText); });
  page.on('response', (r) => { if (r.status() >= 400) net.notes.push('did not load: ' + r.url() + ' ' + r.status()); });
  page.on('pageerror', (e) => net.notes.push('script error: ' + e.message));
  await page.goto(base + job.file, { waitUntil: 'load' });
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
  await settle(page);
  if (!job.welcome) await page.evaluate(() => { const w = document.getElementById('welcome'), b = document.getElementById('welcome-go'); if (w && b && !w.hidden) b.click(); });
  return { context, page };
}

async function take(base, folder) {
  base = base.replace(/\/?$/, '/');
  fs.mkdirSync(folder, { recursive: true });
  const browser = await launch();
  const first = await open(browser, base, { file: 'index.html', size: 'laptop' });
  const found = await discover(first.page);
  // Pages in this project that the main map does not link to, if the site being pictured has them.
  for (const file of fs.readdirSync(path.join(__dirname, '..', '..')).filter((n) => n.endsWith('.html') && n !== 'index.html' && !found.pages.includes(n))) {
    if ((await first.context.request.get(base + file)).ok()) found.pages.push(file);
  }
  await first.context.close();
  if (!found.views.length) throw new Error('no buttons found in #view-list on index.html');
  const jobs = plan(found).filter((j) => j.name.includes(opt.only || '')), report = {};
  const blank = await browser.newPage();
  for (const job of jobs) {
    const { context, page } = await open(browser, base, job);
    try {
      for (const step of job.steps) await step(page);
      const shot = await settle(page);
      fs.writeFileSync(path.join(folder, job.name + '.png'), shot);
      const seen = await page.evaluate(inspect);
      if (seen.map && !job.welcome) {
        const { flat } = await blank.evaluate(study, { a: shot.toString('base64'), map: seen.map });
        if (flat > (job.file === 'index.html' ? 0.5 : 0.75)) page.net.notes.push('the picture area is ' + Math.round(flat * 100) + '% blank');
      }
      report[job.name] = [...new Set([...page.net.notes, ...seen.problems])];
    } catch (e) { report[job.name] = ['could not be taken: ' + e.message.split('\n')[0]]; }
    console.log((report[job.name].length ? 'FLAG  ' : 'ok    ') + job.name + report[job.name].map((n) => '\n        ' + n).join(''));
    await context.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(folder, 'checks.json'), JSON.stringify(report, null, 1));
  const bad = Object.values(report).filter((n) => n.length).length;
  console.log('\n' + jobs.length + ' pictures, ' + bad + ' flagged');
  return bad;
}

async function compare(before, after) {
  const names = (f) => fs.readdirSync(f).filter((n) => n.endsWith('.png'));
  const old = names(before), now = names(after), limit = Number(opt.limit || 1) / 100;
  const folder = path.join(after, 'differences');
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const browser = await launch(), page = await browser.newPage();
  let bad = 0;
  for (const n of now.filter((x) => old.includes(x))) {
    const { share, picture } = await page.evaluate(study, { a: fs.readFileSync(path.join(before, n), 'base64'), b: fs.readFileSync(path.join(after, n), 'base64') });
    const over = share > limit;
    if (over) { bad++; if (picture) fs.writeFileSync(path.join(folder, n), Buffer.from(picture, 'base64')); }
    console.log((over ? 'DIFF  ' : 'same  ') + (share * 100).toFixed(2).padStart(6) + '%  ' + n);
  }
  for (const n of old.filter((x) => !now.includes(x))) { bad++; console.log('GONE           ' + n); }
  for (const n of now.filter((x) => !old.includes(x))) console.log('new            ' + n);
  await browser.close();
  console.log('\n' + bad + ' flagged; marked pictures are in ' + folder);
  return bad;
}

(async () => {
  const run = { take, compare }[args[0]];
  if (!run || args.length !== 3) { console.error('Usage: node shots.js take BASE_URL FOLDER | compare BEFORE AFTER'); process.exit(2); }
  process.exit((await run(args[1], args[2])) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
