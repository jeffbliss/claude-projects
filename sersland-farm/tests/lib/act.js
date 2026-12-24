/* Ways to use a page the way a person does, for Playwright tests of this site.
 *
 *   const act = require('../lib/act.js');
 *
 * A test that calls element.click() inside the page passes even when the control is under another one or off the screen.
 * These helpers look first, and fail in words when a person could not have done it. They never scroll unless asked.
 *
 *   hit(page, selector)                      -> { found, visible, inViewport, box, covered, coveredBy, ... }
 *   press(page, selector, { scroll, partial })    a real mouse click at the middle of the control; throws if it cannot be reached
 *   tap(page, selector, { scroll, partial })      the same with a finger (the browser context needs hasTouch: true)
 *   swipe(page, from, to, { steps, hold, pause })  a one-finger drag, as raw touch events
 *   mapState(page)                           -> { host, lat, lon, scale, zoom, bearing, pitch }
 *   layers(page)                             -> { host, picture, compare, drawings, images, markers }
 *   clearance(page, selectors)               -> how far the property outlines stay from the screen's edges and from each element
 *   tabOrder(page, limit, { fromTop })       -> what Tab reaches, in order, with its size and whether focus can be seen
 *
 * What these cannot see: a cover that lets clicks through (pointer-events: none) counts as no cover, because the click
 * would land; and a desktop browser set to a phone's size is not a phone.
 */
'use strict';

// ---- Code that runs inside the page ----------------------------------------------------------------------------------
// Installed once per document as window.__act. Kept as one function so every helper measures the same way.
function inPage() {
  if (window.__act) return;
  const name = (e) => {
    if (!e || e.nodeType !== 1) return null;
    if (e.id) return '#' + e.id;
    const cls = typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : '';
    return e.tagName.toLowerCase() + cls;
  };
  // What a control is called: its spoken label, the label it belongs to, or the words in it.
  const words = (e) => (e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.tagName !== 'SELECT' ? e.labels[0].textContent : '') || (e.tagName === 'SELECT' ? (e.labels && e.labels[0] ? [...e.labels[0].childNodes].filter((n) => n !== e).map((n) => n.textContent).join(' ') : '') : e.textContent) || e.id || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const round = (r) => ({ x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 });
  // The part of the page an ancestor lets through: anything that scrolls or clips cuts its children off at its own edge.
  function clipper(e, x, y) {
    // Something fixed to the window is cut off by nothing above it; something placed "absolute" only by what it is placed against, and above.
    let loose = false;
    for (let c = e, p = e.parentElement; p; c = p, p = p.parentElement) {
      const at = getComputedStyle(c).position, s = getComputedStyle(p);
      if (at === 'fixed') break;
      if (at === 'absolute') loose = true;
      if (loose && s.position === 'static') continue;
      loose = false;
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX + ' ' + s.overflowY)) {
        const r = p.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) return p;
      }
    }
    return null;
  }
  // Is this what a click at (x, y) would reach, when aiming for e?
  function reaches(e, got) {
    if (!got) return false;
    if (got === e || e.contains(got)) return true;
    const label = got.closest('label');
    return !!label && (label.control === e || label.contains(e));        // a label passes the click on to its box
  }
  function hit(e) {
    if (!e) return { found: false, visible: false, inViewport: false, box: null, covered: false, coveredBy: null };
    // A link that wraps over two lines has a box with holes in it; aim at its first line.
    const rects = e.getClientRects(), inline = getComputedStyle(e).display === 'inline' && rects.length > 1;
    const r = inline ? rects[0] : e.getBoundingClientRect();
    const visible = r.width > 0 && r.height > 0 && (!e.checkVisibility || e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
    const out = { found: true, name: name(e), text: words(e), visible, inViewport: false, box: round(r), covered: false, coveredBy: null, coveredText: null, clippedBy: null, probes: [] };
    if (!visible) return out;
    // The middle, four corners a quarter of the way in (inside any rounding), and the middle of each side a hair in.
    const qx = r.width / 4, qy = r.height / 4, cx = r.left + r.width / 2, cy = r.top + r.height / 2, hair = Math.min(2, r.width / 4, r.height / 4);
    const points = [['middle', cx, cy], ['top left', r.left + qx, r.top + qy], ['top right', r.right - qx, r.top + qy], ['bottom left', r.left + qx, r.bottom - qy], ['bottom right', r.right - qx, r.bottom - qy],
      ['top', cx, r.top + hair], ['bottom', cx, r.bottom - hair], ['left', r.left + hair, cy], ['right', r.right - hair, cy]];
    let inside = 0, free = 0;
    const covers = [];
    for (const [where, x, y] of points) {
      const onScreen = x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight, cut = onScreen ? clipper(e, x, y) : null;
      const got = onScreen && !cut ? document.elementFromPoint(x, y) : null, ok = reaches(e, got);
      if (onScreen && !cut) inside++;
      if (ok) free++;
      if (cut && !out.clippedBy) out.clippedBy = name(cut);
      if (got && !ok) covers.push(got);
      out.probes.push({ where, x: Math.round(x), y: Math.round(y), onScreen, clippedBy: cut ? name(cut) : null, reaches: ok, got: got && !ok ? name(got) : null });
    }
    // Name the cover a click would set off (a link or button) before the plain box it may sit in.
    const live = covers.find((c) => c.closest('a[href], button, input, select, summary, [role=button], [role=slider], [tabindex]'));
    const first = live ? live.closest('a[href], button, input, select, summary, [role=button], [role=slider], [tabindex]') : covers[0];
    if (first) { out.coveredBy = name(first); out.coveredText = words(first); out.coveredByAll = [...new Set([first, ...covers].map(name))]; }
    out.inViewport = inside === points.length;
    out.partlyInViewport = inside > 0;
    out.covered = out.probes.some((p) => p.got);
    out.middleFree = out.probes[0].reaches;
    out.at = { x: cx, y: cy };
    return out;
  }
  // The nearest ancestor that can be scrolled up and down, or the page itself.
  function scroller(e) {
    for (let p = e.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
    }
    return document.scrollingElement;
  }
  const look = (e) => {
    const s = getComputedStyle(e);
    return { outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.outlineColor) ? s.outlineWidth + ' ' + s.outlineStyle + ' ' + s.outlineColor : '',
      shadow: s.boxShadow === 'none' ? '' : s.boxShadow, border: s.borderTopColor + ' ' + s.borderTopWidth, background: s.backgroundColor, color: s.color, decoration: s.textDecorationLine };
  };
  window.__act = { name, words, hit, scroller, look, round };
}
const install = (page) => page.evaluate(inPage);
const xy = (p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---- Looking -----------------------------------------------------------------------------------------------------------
/** Where a control is and whether a person could reach it right now. Does not scroll. */
async function hit(page, selector) {
  await install(page);
  return page.evaluate((s) => window.__act.hit(document.querySelector(s)), selector);
}

function why(h) {
  if (!h.found) return 'it is not on the page';
  if (!h.visible) return 'it is not visible (hidden, or it has no size)';
  if (!h.inViewport) {
    return h.clippedBy ? 'it is scrolled out of sight inside ' + h.clippedBy + (h.partlyInViewport ? ' (part of it shows)' : '')
      : 'it is ' + (h.partlyInViewport ? 'partly ' : '') + 'outside the viewport, at ' + JSON.stringify(h.box);
  }
  if (h.covered) return 'it is covered by ' + h.coveredBy + (h.coveredText ? ' ("' + h.coveredText + '")' : '') + (h.coveredByAll.length > 1 ? ' and ' + h.coveredByAll.slice(1).join(', ') : '') + ' at its ' + h.probes.filter((p) => p.got).map((p) => p.where).join(', ');
  return '';
}

// Brings a control into sight the way a hand would: the wheel over the list it is in, or a finger dragged along it.
async function bring(page, selector, finger) {
  for (let turn = 0; turn < 12; turn++) {
    const h = await hit(page, selector);
    if (!h.found || !h.visible || (h.inViewport && !h.covered)) return h;
    const plan = await page.evaluate((s) => {
      const e = document.querySelector(s), box = window.__act.scroller(e), page_ = box === document.scrollingElement;
      const b = page_ ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : box.getBoundingClientRect(), r = e.getBoundingClientRect();
      const top = Math.max(0, b.top), bottom = Math.min(innerHeight, b.bottom);
      // Aim to put the control in the middle of the part of its list that shows.
      return { by: Math.round(r.top + r.height / 2 - (top + bottom) / 2), x: (Math.max(0, b.left) + Math.min(innerWidth, b.right)) / 2, top, bottom, was: page_ ? scrollY : box.scrollTop, box: window.__act.name(box) };
    }, selector);
    if (!plan.by) return h;
    if (finger) {
      const reach = Math.max(40, Math.min(Math.abs(plan.by), (plan.bottom - plan.top) * 0.6)), mid = (plan.top + plan.bottom) / 2, sign = Math.sign(plan.by);
      await swipe(page, { x: plan.x, y: mid + sign * reach / 2 }, { x: plan.x, y: mid - sign * reach / 2 });
    } else {
      await page.mouse.move(plan.x, (plan.top + plan.bottom) / 2);
      await page.mouse.wheel(0, plan.by);
    }
    await wait(350);
    const now = await page.evaluate((s) => { const box = window.__act.scroller(document.querySelector(s)); return box === document.scrollingElement ? scrollY : box.scrollTop; }, selector);
    if (now === plan.was) return hit(page, selector);          // it would not move any further
  }
  return hit(page, selector);
}

async function reach(page, selector, opts, verb) {
  let h = await hit(page, selector);
  if (opts.scroll && h.found && h.visible && (!h.inViewport || h.covered)) h = await bring(page, selector, verb === 'tap');
  const problem = why(h);
  if (problem && !(opts.partial && h.visible && h.middleFree)) {
    const e = new Error(verb + '(' + selector + ') could not be done: ' + problem + '.');
    e.hit = h;
    throw e;
  }
  return h;
}

// ---- Doing ---------------------------------------------------------------------------------------------------------------
/** Clicks the middle of a control with the real mouse. Throws, saying why, when it is hidden, off the screen or covered.
 *  { scroll: true } first turns the wheel over the list the control is in; { partial: true } accepts a control whose middle is free. */
async function press(page, selector, opts = {}) {
  const h = await reach(page, selector, opts, 'press');
  await page.mouse.move(h.at.x, h.at.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
  return h;
}

/** The same with one finger. The browser context must have been made with hasTouch: true. */
async function tap(page, selector, opts = {}) {
  const h = await reach(page, selector, opts, 'tap');
  await page.touchscreen.tap(h.at.x, h.at.y);
  return h;
}

const sessions = new WeakMap();
async function cdp(page) {
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page));
  return sessions.get(page);
}
/** Drags one finger from one place to another: touchStart, several touchMoves, touchEnd, sent straight to the browser.
 *  from and to are { x, y } or [x, y] in CSS pixels. hold: milliseconds to rest before moving. Read scroll positions before and after. */
async function swipe(page, from, to, { steps = 12, hold = 0, pause = 16 } = {}) {
  const a = xy(from), b = xy(to), client = await cdp(page);
  const point = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(a.x, a.y) });
  if (hold) await wait(hold);
  for (let i = 1; i <= steps; i++) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps) });
    await wait(pause);
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

// ---- The map -----------------------------------------------------------------------------------------------------------------
/** Where the map is: the middle of it, meters per pixel there, and the zoom in the flat map's numbering on both maps. */
async function mapState(page) {
  return page.evaluate(() => {
    const host = window.farmMap;
    if (!host) return null;
    const c = host.center(), m = host.map, hills = !!(m && m.getPitch);
    return { host: hills ? 'hills' : 'flat', lat: c.lat, lon: c.lon, scale: c.scale, zoom: Math.log2(40075016.7 * Math.cos(c.lat * Math.PI / 180) / c.scale) - 8,
      bearing: hills ? m.getBearing() : 0, pitch: hills ? m.getPitch() : 0, hillsUp: host.hills ? host.hills.on : false };
  });
}

/** What is drawn on the map right now.
 *  drawings: { track, parcels, sinks, tornado, drops, ring }, each { on, features, onScreen }. "on" means there is something to draw; "onScreen" that some of it is in the window.
 *  picture, compare: the layer ids of the picture and of the one it is compared with. images: see-through pictures laid over it. markers: class names of the markers. */
async function layers(page) {
  return page.evaluate(() => {
    const host = window.farmMap, m = host && host.map;
    if (!m) return null;
    const NAMES = ['track', 'parcels', 'sinks', 'tornado', 'drops', 'ring'];
    const drawings = Object.fromEntries(NAMES.map((n) => [n, { on: false, features: 0, onScreen: false }]));
    const markers = [...document.querySelectorAll('#map .leaflet-marker-icon, #map .maplibregl-marker')].map((e) => e.className.split(/\s+/).filter((c) => !/^(leaflet|maplibregl)-/.test(c)).join(' ')).filter(Boolean).sort();
    const idOf = (url) => { const t = /tiles\/([\w-]+)\//.exec(url || ''), s = /satellite\/([\d-]+)\.webp/.exec(url || ''); return t ? t[1] : s ? 'satellite-' + s[1] : /arcgis|wayback/.test(url || '') ? 'esri_spring' : url ? String(url).slice(0, 40) : null; };
    if (m.getPitch) {
      // The map with hills (MapLibre): each drawing is a source of the same name; the pictures are layers named picture-N and film-ID-N.
      const style = m.getStyle(), SHOWS = { track: 'track-line', parcels: 'parcel-line', sinks: 'sink-line', tornado: 'tornado-line', drops: 'drop-line', ring: 'ring-line' };
      for (const n of NAMES) {
        const data = (style.sources[n] || {}).data, features = data && data.features ? data.features.length : data && (data.geometry || data.coordinates) ? 1 : 0;       // one shape alone counts too: the property lines are drawn as one
        let onScreen = false;
        try { onScreen = features > 0 && m.queryRenderedFeatures({ layers: n === 'sinks' ? ['sink-line', 'sink-old'] : [SHOWS[n]] }).length > 0; } catch (e) { /* the style is still loading */ }
        drawings[n] = { on: features > 0, features, onScreen };
      }
      const pictureOf = (map) => {
        const live = map.getStyle().layers.filter((l) => /^picture-/.test(l.id) && map.getPaintProperty(l.id, 'raster-opacity') > 0).pop();
        const src = live && map.getStyle().sources[live.source];
        return src ? idOf(src.url || (src.tiles && src.tiles[0])) : null;
      };
      const second = host.second && host.second();
      return { host: 'hills', picture: pictureOf(m), compare: second ? pictureOf(second) : null, drawings, markers,
        images: style.layers.filter((l) => /^film-/.test(l.id)).map((l) => ({ id: l.id.replace(/^film-/, '').replace(/-\d+$/, ''), opacity: m.getPaintProperty(l.id, 'raster-opacity'), pixelated: m.getPaintProperty(l.id, 'raster-resampling') === 'nearest' })) };
    }
    // The flat map (Leaflet): each drawing is two lines in the "track" or "marks" pane, told apart by the color of the upper one.
    const COLORS = { '#ffffff': 'parcels', '#35e0ff': 'sinks', '#ff5a3c': 'tornado', '#bfe6ff': 'drops', '#1a73e8': 'ring' };
    const seen = (path) => { if (!path || !path.isConnected) return false; const r = path.getBoundingClientRect(); return r.width + r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight; };
    const out = { host: 'flat', picture: null, compare: null, drawings, images: [], markers };
    m.eachLayer((l) => {
      const o = l.options || {};
      if (l._url && l.getTileSize) { if (o.pane === 'base') out.picture = idOf(l._url); if (o.pane === 'compare') out.compare = idOf(l._url); return; }
      if (l._url && l.getBounds && !l.getTileSize) {
        if (o.pane === 'base') out.picture = idOf(l._url); else if (o.pane === 'compare') out.compare = idOf(l._url);
        else out.images.push({ id: null, opacity: o.opacity == null ? 1 : o.opacity, pixelated: /coarse/.test(o.className || '') });
        return;
      }
      if (!l._path && !l._latlng) return;
      const which = o.pane === 'track' ? (o.color === '#ffd23f' ? 'track' : null) : o.pane === 'marks' ? COLORS[o.color] : null;
      if (!which || !l._path) return;
      const d = drawings[which];
      d.on = true;
      d.features++;
      d.onScreen = d.onScreen || seen(l._path);
    });
    // On the flat map the base picture changes by laying the new one over the old; the newest is the one in sight.
    return out;
  });
}

/** How far the property outlines (data/parcels.geojson) stay from the edges of the window and from each listed element, in CSS pixels.
 *  -> { vertices, edges, bounds, viewport: { left, top, right, bottom, min }, elements: [{ selector, found, visible, box, distance, overFarm }], min }
 *  A negative viewport number means the outlines run off that side. distance 0 means an outline touches or passes under the element;
 *  overFarm means the middle of the element sits inside an outline. With the hills up the outlines are placed as the map places them, on the ground. */
async function clearance(page, selectors = []) {
  return page.evaluate(async (selectors) => {
    const host = window.farmMap, v = (document.querySelector('script[src*="ui.js"]') || { src: '' }).src.split('?')[1];
    const geo = await (await fetch('data/parcels.geojson' + (v ? '?' + v : ''))).json();
    const rings = [];
    for (const f of geo.features) {
      const g = f.geometry, polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
      for (const poly of polys) for (const ring of poly) rings.push(ring.map(([lon, lat]) => { const p = host.point([lat, lon]); return [p.x, p.y]; }));
    }
    const all = rings.flat(), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const bounds = { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    const one = (n) => Math.round(n * 10) / 10;
    const viewport = { left: one(bounds.left), top: one(bounds.top), right: one(innerWidth - bounds.right), bottom: one(innerHeight - bounds.bottom) };
    viewport.min = Math.min(viewport.left, viewport.top, viewport.right, viewport.bottom);
    // Distance between two line pieces, and from the outlines to a box.
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const meet = (a, b, c, d) => (cross(a, b, c) > 0) !== (cross(a, b, d) > 0) && (cross(c, d, a) > 0) !== (cross(c, d, b) > 0);
    const toPiece = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy, t = long ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    const pieces = (a, b, c, d) => (meet(a, b, c, d) ? 0 : Math.min(toPiece(a, c, d), toPiece(b, c, d), toPiece(c, a, b), toPiece(d, a, b)));
    const within = (p, r) => p[0] >= r.left && p[0] <= r.right && p[1] >= r.top && p[1] <= r.bottom;
    const inRing = (p, ring) => { let inside = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside; } return inside; };
    let edges = 0;
    for (const ring of rings) edges += Math.max(0, ring.length - 1);
    const elements = selectors.map((selector) => {
      const e = document.querySelector(selector);
      if (!e) return { selector, found: false, visible: false, box: null, distance: null, overFarm: false };
      const r = e.getBoundingClientRect(), visible = r.width > 0 && r.height > 0 && (!e.checkVisibility || e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
      if (!visible) return { selector, found: true, visible: false, box: null, distance: null, overFarm: false };
      const sides = [[[r.left, r.top], [r.right, r.top]], [[r.right, r.top], [r.right, r.bottom]], [[r.right, r.bottom], [r.left, r.bottom]], [[r.left, r.bottom], [r.left, r.top]]];
      let best = Infinity;
      for (const ring of rings) {
        for (let i = 1; i < ring.length && best > 0; i++) {
          const a = ring[i - 1], b = ring[i];
          if (within(a, r) || within(b, r)) { best = 0; break; }
          for (const [c, d] of sides) best = Math.min(best, pieces(a, b, c, d));
        }
      }
      const middle = [r.left + r.width / 2, r.top + r.height / 2];
      return { selector, found: true, visible: true, box: { x: one(r.left), y: one(r.top), width: one(r.width), height: one(r.height) }, distance: one(best), overFarm: rings.some((ring) => inRing(middle, ring)) };
    });
    const shown = elements.filter((e) => e.visible).map((e) => e.distance);
    return { vertices: all.length, edges, bounds: { left: one(bounds.left), top: one(bounds.top), right: one(bounds.right), bottom: one(bounds.bottom) }, viewport, elements, min: Math.min(viewport.min, ...shown) };
  }, selectors);
}

// ---- The keyboard ---------------------------------------------------------------------------------------------------------------
/** Presses Tab up to "limit" times from where focus is now and says what took focus each time:
 *  { name, tag, text, width, height, indicator, inViewport, covered, coveredBy }. indicator is 'outline', 'shadow', 'border', 'background', 'color' or 'none',
 *  found by comparing how the element is drawn with focus and without. Starts from the top of the page unless { fromTop: false }.
 *  Stops early when focus comes round to an element it has met (the last entry then has wrapped: true) or leaves the page. */
async function tabOrder(page, limit = 60, { fromTop = true } = {}) {
  await install(page);
  const out = [];
  // Start from the top of the page, not from the last thing that was clicked.
  // The browser carries on from the last thing clicked, so put a mark at the very top, focus it, and take it away after the first Tab.
  if (fromTop) {
    await page.evaluate(() => {
      const mark = Object.assign(document.createElement('span'), { id: '__act-top', tabIndex: -1 });
      mark.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;outline:0';
      document.body.prepend(mark);
      mark.focus({ preventScroll: true });
    });
  }
  const settle = () => wait(120);                    // outlines may fade in
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab');
    await settle();
    const got = await page.evaluate(() => {
      const A = window.__act, e = document.activeElement, last = window.__actLast, mark = document.getElementById('__act-top');
      if (mark) mark.remove();
      // The one that just lost focus can now be seen without it.
      const before = last && last.isConnected ? A.look(last) : null;
      if (!e || e === document.body || e === document.documentElement) { window.__actLast = null; return { before, left: true }; }
      const h = A.hit(e), again = !!e.__actSeen;
      e.__actSeen = true;
      window.__actLast = e;
      return { before, left: false, again, item: { name: h.name, tag: e.tagName.toLowerCase(), role: e.getAttribute('role') || '', text: h.text, width: h.box.width, height: h.box.height,
        visible: h.visible, inViewport: h.inViewport, covered: h.covered, coveredBy: h.coveredBy, clippedBy: h.clippedBy }, focused: A.look(e) };
    });
    if (out.length && got.before) out[out.length - 1].plain = got.before;
    if (got.left) break;
    if (got.again) { if (out.length) out[out.length - 1].wrapped = true; break; }
    out.push({ ...got.item, focused: got.focused, plain: null });
  }
  // The last one: take focus away to see it plain, then give it back.
  const rest = await page.evaluate(() => {
    const e = window.__actLast;
    for (const x of document.querySelectorAll('*')) delete x.__actSeen;
    window.__actLast = null;
    if (!e || !e.isConnected || document.activeElement !== e) return null;
    e.blur();
    const plain = window.__act.look(e);
    e.focus();
    return plain;
  });
  if (rest && out.length && !out[out.length - 1].plain) out[out.length - 1].plain = rest;
  for (const item of out) {
    const f = item.focused, p = item.plain || {};
    item.indicator = f.outline && f.outline !== p.outline ? 'outline' : f.shadow && f.shadow !== p.shadow ? 'shadow' : f.border !== p.border && item.plain ? 'border'
      : f.background !== p.background && item.plain ? 'background' : (f.color !== p.color || f.decoration !== p.decoration) && item.plain ? 'color' : 'none';
    item.focusStyle = f.outline || f.shadow || '';
    delete item.focused;
    delete item.plain;
  }
  return out;
}

module.exports = { hit, press, tap, swipe, mapState, layers, clearance, tabOrder, why };
