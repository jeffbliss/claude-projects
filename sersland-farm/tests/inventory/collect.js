#!/usr/bin/env node
/* Lists everything the site offers, two ways, and checks one list against the other.
 *
 *   node tests/inventory/collect.js BASE_URL [--out=FILE] [--static] [--runtime] [--only=flat,hills,messages,pages]
 *   node tests/inventory/collect.js http://localhost:8814/            writes tests/inventory/baseline.json
 *
 * (a) "static": reads the served sources without running them in a browser: content.js (views, cards, stories, names, keys, messages),
 *     the menu markup and tool list in ui.js, tiles/layers.json, the data files, and every link and data address in the pages and scripts.
 * (b) "runtime": opens the pages in Chromium at 1920 x 1080 and uses them: every menu group, button, link, box, list and slider.
 *
 * The result is a flat list of { id, kind, name, where, seen }. "seen" says which way found the item: "static+runtime", "static" (in the
 * sources but never met while using the page) or "runtime". It prints the counts and everything not found both ways.
 *
 * This was written against the menu as it stood before it was rebuilt, and is the record of that site. The static part works on any
 * build; the runtime part presses the old menu's controls by id.
 * Addresses outside the site are refused, so the run is the same every time; the spring photo therefore shows its "did not load" line.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { chromium } = require('playwright');
const act = require('../lib/act.js');

const argv = process.argv.slice(2), opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v == null ? true : v]; }));
const base = (argv.find((a) => /^https?:/.test(a)) || '').replace(/\/?$/, '/');
if (base === '/') { console.error('Usage: node tests/inventory/collect.js BASE_URL [--out=FILE]'); process.exit(2); }
const OUT = opt.out || path.join(__dirname, 'baseline.json');
const ONLY = opt.only ? opt.only.split(',') : null, part = (name) => !ONLY || ONLY.includes(name);
const KINDS = ['page', 'page-part', 'photo-year', 'view', 'overlay', 'switch', 'control', 'tool', 'tool-part', 'card', 'story', 'download', 'link', 'message', 'data'];
const MAP = 'main map', BOTH = ['index.html', 'maplibre.html'];
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---- The list ------------------------------------------------------------------------------------------------------------
const items = new Map(), notes = [];
const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const slug = (s) => clean(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
const first = (s, n = 8) => { const w = clean(s).split(' '); return w.slice(0, n).join(' ') + (w.length > n ? '…' : ''); };
const note = (text) => { if (!notes.includes(text)) notes.push(text); };
/** pass is 'static', 'flat', 'hills' or 'page'. The first name and place given stand, and the static ones win. */
function add(pass, kind, id, name, where) {
  if (!KINDS.includes(kind)) throw new Error('unknown kind ' + kind);
  const key = kind + ':' + id;
  let it = items.get(key);
  if (!it) items.set(key, it = { id: key, kind, name: '', where: '', passes: new Set(), places: new Set(), names: {} });
  it.passes.add(pass);
  name = clean(name);
  const side = pass === 'static' ? 'static' : 'runtime';
  if (name && !it.names[side]) it.names[side] = name;
  if (where) (Array.isArray(where) ? where : [where]).forEach((w) => it.places.add((side === 'static' ? 's:' : 'r:') + clean(w)));
  return it;
}
const S = (kind, id, name, where) => add('static', kind, id, name, where);
const began = Date.now();
/** With --trace, says on the error stream which part has begun and when: for finding a slow or stuck step. */
const trace = (what) => { if (opt.trace) console.error(((Date.now() - began) / 1000).toFixed(1).padStart(7) + ' s  ' + what); };

// ==== (a) THE SOURCES =========================================================================================================
const got = new Map();
async function text(file) {
  if (!got.has(file)) got.set(file, fetch(new URL(file, base)).then((r) => (r.ok ? r.text() : null)).catch(() => null));
  return got.get(file);
}
const json = async (file) => { const t = await text(file); return t ? JSON.parse(t) : null; };

const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
/** A small reader of markup: every element with its attributes, its words and what it sits in. Scripts and styles are passed over. */
function parse(html) {
  const nodes = [], stack = [], VOID = /^(input|img|br|hr|meta|link|path|circle|rect|source|stop|text)$/;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/gi;
  for (let m; (m = re.exec(html));) {
    if (m[2]) {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag === m[2].toLowerCase()) { stack.length = i; break; }
    } else if (m[3]) {
      const attrs = {};
      m[4].replace(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g, (_, k, a, b, c) => { attrs[k.toLowerCase()] = unescape(a != null ? a : b != null ? b : c != null ? c : ''); return ''; });
      const node = { tag: m[3].toLowerCase(), attrs, parent: stack[stack.length - 1] || null, text: '', kids: [] };
      if (node.parent) node.parent.kids.push(node);
      nodes.push(node);
      if (!VOID.test(node.tag) && !m[5]) stack.push(node);
    } else if (m[6]) for (const n of stack) n.text += unescape(m[6]);
  }
  return nodes;
}
const CONTROL = (n) => /^(button|select|summary)$/.test(n.tag) || (n.tag === 'a' && 'href' in n.attrs) || (n.tag === 'input' && n.attrs.type !== 'hidden') || /^(slider|application)$/.test(n.attrs.role || '') || n.attrs.tabindex === '0';
/** The same plain record of a control that the page gives when it is running (see records() below). */
function recordOf(n) {
  const a = n.attrs, up = [];
  for (let p = n.parent; p; p = p.parent) up.push(p);
  const label = up.find((p) => p.tag === 'label'), byFor = n.all && a.id ? n.all.find((x) => x.tag === 'label' && x.attrs.for === a.id) : null;
  const ctx = [], ctxIds = [];
  for (const p of up.slice().reverse()) {
    if (p.attrs.id) ctxIds.push(p.attrs.id);
    const sum = p.tag === 'details' && p.kids.find((k) => k.tag === 'summary');
    if (sum && sum !== n) ctx.push(clean(sum.text));
    else if (p.attrs['aria-label'] && /^(section|nav|main|div|article|header)$/.test(p.tag)) ctx.push(p.attrs['aria-label']);
  }
  return { tag: n.tag, id: a.id || '', type: n.tag === 'input' ? a.type || 'text' : '', role: a.role || '', text: clean(a['aria-label'] || n.text), plain: clean(n.text),
    label: clean(a['aria-label'] || (label ? label.text : byFor ? byFor.text : '')), href: a.href == null ? null : a.href, dataId: a['data-id'] || '', cls: a.class || '',
    min: a.min, max: a.max, step: a.step, ctx, ctxIds, visible: true, download: 'download' in a };
}
const recordsOf = (html) => { const all = parse(html); for (const n of all) n.all = all; return all.filter(CONTROL).map(recordOf); };

// A link, without its version and with any number in it written as N: "ribbon.html#mile=3.20" and "ribbon.html#mile=0.00" are one kind of link.
function target(href, from) {
  let h = href.replace(/\?v=[0-9a-z]+&?/, '?').replace(/\?(#|$)/, '$1').replace(/^\.\//, '');
  if (h === '' || h === '#') h = 'index.html';
  if (h.startsWith('#') || h.startsWith('?')) h = from + h;
  if (/^https?:/.test(h)) return h;
  return h.replace(/^(#.*|\?.*)$/, from + '$1').replace(/^index\.html(?=[#?]|$)|^(?=[#?])/, 'index.html').replace(/(=)[\d.]+/g, '$1N').replace(/^(traces\.html#)\d+$/, '$1N');
}
const isFile = (h) => /\.(pdf|gpx)$/.test(h);
const scopeName = (scope) => (scope === 'map' ? MAP : scope);

/** Turns a control's record into an item, the same way for the sources and for the running page. scope: 'map' or a page's file name. */
function classify(r, scope) {
  const where = [scopeName(scope), ...r.ctx].join(' › ');
  if (r.tag === 'a' && r.href != null) {
    const t = target(r.href, scope === 'map' ? 'index.html' : scope);
    const out = [{ kind: 'link', id: scope + ':' + t, name: r.text || t, where }];
    if (isFile(t)) out.push({ kind: 'download', id: t, name: t, where: where + ' › ' + r.text });
    return out;
  }
  if (scope === 'map') {
    if (r.dataId && r.ctxIds.includes('view-list')) return [];                                   // a view: listed by the part that tries each one
    if (r.tag === 'button' && !r.id && r.ctxIds.some((i) => /^(years-tools|trails-tools|more-views)$/.test(i))) return [];       // a component's button: listed as a tool
    if (r.ctxIds.includes('tour-picks') || r.ctxIds.includes('tour-offers') || r.ctxIds.includes('tour-more')) return r.tag === 'summary' ? [{ kind: 'control', id: 'tour-more', name: r.text, where }] : [];
    if (r.role === 'application') return [{ kind: 'control', id: 'map', name: 'The map itself: ' + clean(r.text.replace(/^[^.]*\.\s*/, '')), where }];
    if (r.id === 'legend-button') return [{ kind: 'control', id: r.id, name: 'Key: the name of the picture on the map, and what it shows', where }];
    if (r.ctxIds.some((i) => /^(leaflet|maplibregl)/.test(i)) || /leaflet-|maplibregl-/.test(r.cls)) return [];
    if (r.tag === 'input' && r.type === 'checkbox') return [{ kind: 'switch', id: r.id, name: r.label, where }];
    if (r.tag === 'summary') return [{ kind: 'control', id: 'group:' + slug(r.plain || r.text), name: r.plain || r.text, where }];
    const stops = r.tag === 'input' && r.type === 'range' && r.id === 'exaggerate' && r.max ? ' (' + r.min + '× to ' + r.max + '×, ' + (Math.round((r.max - r.min) / (r.step || 1)) + 1) + ' stops)' : '';
    return r.id ? [{ kind: 'control', id: r.id, name: (r.tag === 'button' || r.role ? r.text : r.label) + stops, where }] : [];
  }
  if (/leaflet-control-attribution|leaflet-marker/.test(r.cls) || (r.tag === 'a' && r.href == null)) return [];
  if (r.dataId || (!r.id && r.ctxIds.some((i) => /^(list|looks|drapes|cards|pick)$/.test(i)))) return [];        // made from data: listed by name elsewhere
  const key = r.id || slug((r.ctx.length ? r.ctx[r.ctx.length - 1] + ' ' : '') + (r.plain || r.text));
  return key ? [{ kind: 'page-part', id: scope + ':' + key, name: (r.tag === 'input' ? r.label : r.text) || key, where }] : [];
}
const take = (pass, recs, scope) => { for (const r of recs) if (r.visible) for (const it of classify(r, scope)) add(pass, it.kind, it.id, it.name, it.where); };

/** Runs content.js outside a browser, with the served data, and gives back what FarmContent.load() makes. */
async function content(meta) {
  const src = await text('content.js');
  const box = { console, URL, URLSearchParams, setTimeout, clearTimeout, fetch: (u, o) => fetch(new URL(u, base), o), matchMedia: () => ({ matches: false, addEventListener() {} }),
    document: { currentScript: { src: base + 'content.js' }, referrer: '', addEventListener() {}, querySelector: () => null, getElementById: () => null },
    location: { href: base + 'index.html', search: '', hash: '', pathname: '/index.html', origin: new URL(base).origin }, history: { length: 1, back() {}, replaceState() {} },
    navigator: {}, sessionStorage: { getItem: () => null, setItem() {} }, addEventListener() {} };
  box.window = box.self = box.globalThis = box;
  vm.createContext(box);
  vm.runInContext(src, box, { filename: 'content.js' });
  const FC = box.FarmContent;
  return { FC, farm: await FC.load(JSON.parse(JSON.stringify(meta))) };
}

// Where a data address belongs: one item for each file, or for each family of numbered files.
function family(p) {
  p = p.replace(/[?#].*$/, '');
  let m;
  if ((m = /^tiles\/([\w-]+)\/./.exec(p))) return 'tiles/' + m[1] + '/';
  if (/^data\/satellite\/.*\.webp$/.test(p)) return 'data/satellite/*.webp';
  if (/^ribbon\/strip_\d+\.webp$/.test(p)) return 'ribbon/strip_*.webp';
  if (/^traces\/.*\.jpg$/.test(p)) return 'traces/*.jpg';
  return p;
}
const isData = (p) => /^(data|tiles|3d|ribbon|poster|traces)\//.test(p) && !/\.(js|css|pdf|html)$/.test(p) || p === 'sersland-farm.gpx';

async function sources() {
  const meta = await json('tiles/layers.json'), ui = await text('ui.js');
  const { FC, farm } = await content(meta);
  const names = FC.names, pics = farm.pictures, say = farm.say;
  const src = {};                                 // every script and page read, by file name
  const pageOf = {};                              // script -> the pages that load it

  // ---- Pages, their scripts, and the scripts those load ------------------------------------------------------------------
  const pages = ['index.html'];
  for (let i = 0; i < pages.length; i++) {
    const file = pages[i], html = await text(file);
    if (!html) { note('static: ' + file + ' is linked but is not served'); pages.splice(i--, 1); continue; }
    src[file] = html;
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"?]+)/g)].map((m) => m[1]).filter((s) => !s.startsWith('vendor/'));
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
    src[file + ' (its own script)'] = inline;
    pageOf[file + ' (its own script)'] = new Set([file]);
    for (let k = 0; k < scripts.length; k++) {
      const s = scripts[k], code = src[s] || (src[s] = await text(s));
      if (code == null) { note('static: ' + file + ' asks for ' + s + ', which is not served'); continue; }
      (pageOf[s] = pageOf[s] || new Set()).add(file);
      for (const m of code.matchAll(/['"]((?:ribbon\/)?[\w-]+\.js)['"]/g)) if (!scripts.includes(m[1]) && await text(m[1]) != null) scripts.push(m[1]);
    }
    for (const m of (html + Object.values(src).join('\n')).matchAll(/['"`]((?:\.\/)?[\w-]*\.html)(?=[#?'"`])/g)) { const p = m[1].replace('./', '') || 'index.html'; if (!pages.includes(p)) pages.push(p); }
    if (/href="\.\/"/.test(html) && !pages.includes('index.html')) pages.push('index.html');
  }
  pages.sort();
  const title = (html) => clean((/<title>([^<]*)/.exec(html) || [])[1]).replace(/&middot;|·/g, '·');
  for (const file of pages) S('page', file, file === 'maplibre.html' ? title(src[file]) + ' (map with hills)' : file === 'index.html' ? title(src[file]) + ' (flat map)' : title(src[file]), file);
  const readers = (script) => [...(pageOf[script] || [])].sort();

  // ---- The main map: menu, the rest of the page, tools --------------------------------------------------------------------
  const tpl = (name) => { const m = new RegExp('const ' + name + ' = `([\\s\\S]*?)`;').exec(ui); return m ? m[1].replace(/\$\{names\.(\w+)\}/g, (_, k) => names[k]) : ''; };
  const menu = tpl('MENU'), rest = tpl('REST');
  if (!menu) note('static: ui.js has no MENU markup in the form this reads; the menu was listed from the running page only');
  S('switch', 'sinks', say.sinkholes, null);
  for (const file of BOTH) if (src[file]) {
    const body = src[file].replace(/[\s\S]*<body[^>]*>/, '');
    // The link that swaps maps is moved into the menu by ui.js; on the map with hills it leads back.
    take('static', recordsOf(body.replace(/<div id="controls">/, '<div id="controls">' + menu) + rest), 'map');
  }
  for (const m of ui.matchAll(/addTool\(\{\s*id: '(\w+)', group: '(\w+)', label: ([^,]+),/g)) {
    const label = /^names\.(\w+)$/.test(m[3]) ? names[m[3].slice(6)] : m[3].replace(/^'|'$/g, '');
    S('tool', m[1], label, MAP + ' › ' + { years: 'Through the years', trails: 'Explore the trails', soil: 'Explore the land › More views and map details, beside Soil colors' }[m[2]]);
  }
  if (/id="trip"/.test(menu)) S('tool', 'trip', names.trip, MAP + ' › Explore the trails');
  for (const [id, has, name, where] of [
    ['water-drop', /FarmWater\.trace/, 'Tap the map to let a drop of rain go', 'Follow the water'], ['soil-tap', /say\.soil\(/, 'Tap a spot for the soil’s name, colors and corn rating', 'Soil colors'],
    ['cover-tap', /coverLine\(/, 'Tap a spot for its land cover now and before', 'Soil colors, with “Show what grows there”'],
    ['sink-tap', /say\.sinkhole\(/, 'Tap a sinkhole for its size', 'with the sinkholes on'], ['tornado-tap', /say\.tornado\b/, 'Tap the tornado line for what is known', 'with the tornado line on']]) {
    if (has.test(ui)) S('tool', id, name, MAP + ' › ' + where);
  }

  const mapWords = ((/id="map"[^>]*aria-label="([^"]*)"/.exec(src['index.html'] || '') || [])[1] || '');
  for (const [id, has, name, where] of [
    ['keyboard:arrows', /Arrow keys move it/.test(mapWords), 'Keyboard: arrow keys move the map', 'with the map focused'], ['keyboard:zoom', /plus and minus zoom/.test(mapWords), 'Keyboard: plus and minus zoom the map', 'with the map focused'],
    ['keyboard:enter', /e\.key !== 'Enter'/.test(ui), 'Keyboard: Enter taps the middle of the map', 'with the map focused'], ['keyboard:escape', /e\.key !== 'Escape' \|\| host\.popup\(null\)/.test(ui), 'Keyboard: Escape closes the words on the map, then the open panel', ''],
    ['divider:keys', /\$\('divider'\)\.addEventListener\('keydown'/.test(ui), 'The handle between two pictures: arrow keys, Home and End', 'while comparing'], ['divider:drag', /\$\('divider'\)\.addEventListener\('pointerdown'/.test(ui), 'The handle between two pictures: drag it', 'while comparing'],
    ['divider:labels', /id="left-label"/.test(rest), 'The name of the picture on each side of the handle', 'while comparing'], ['play:runs', /Pause/.test(ui) && /setInterval/.test(ui), 'Play the years: steps through the photos, and the button becomes Pause', 'Through the years'],
    ['entire:fits', /\$\('entire'\)\.addEventListener\('click'[^\n]*home\(\)/.test(ui), 'Show entire farm: every property outline comes onto the screen', 'Explore the land'], ['key:opens', /\$\('legend-button'\)\.addEventListener\('click'/.test(ui), 'Key: the button opens and shuts it', 'What this picture shows'],
    ['north', /'North is up'/.test(ui), 'North is up', 'Move the map (flat map)'], ['compass', /id: 'compass'/.test(ui), 'Turn north to the top', 'Move the map (map with hills)'],
    ['compass:works', /host\.north\(\)/.test(ui), 'The compass turns north back to the top', 'map with hills'], ['hills:works', /host\.hills\.set\(/.test(ui), 'The 3D button lays the hills flat and stands them up again', 'map with hills'],
    ['exaggerate:works', /host\.hills\.height\(/.test(ui), 'Make the hills taller: the number beside it follows the slider', 'More views and map details (map with hills)']]) {
    if (has) S('control', id, name, MAP + (where ? ' › ' + where : ''));
  }

  // ---- Pictures by year, views, keys ----------------------------------------------------------------------------------------
  if (pics) {
    pics.photos.forEach((p, i) => S('photo-year', p.id, p.label + ' photo', MAP + ' › Through the years, stop ' + (i + 1) + ' of ' + pics.photos.length + '; and in the “Compare years” list'));
    for (const l of Object.values(pics.infrared)) S('photo-year', l.id, l.year + ' plant health', MAP + ' › More views and map details › Plant health, when the year is ' + l.year);
    if (pics.byId.esri_spring) S('photo-year', 'esri_spring', pics.byId.esri_spring.label, MAP + ' › More views and map details › Spring, no leaves (shown from another service)');
  }
  const GROUPS = Object.fromEntries([...ui.matchAll(/(\w+): '([^']+)'(?=[,\s}])/g)].filter((m) => /^(air|ground|land|maps)$/.test(m[1])).map((m) => [m[1], m[2]]));
  const offered = farm.views.filter((v) => (v.id === 'plants' ? Object.keys(pics.infrared).length : v.pick(pics, pics.photos.length - 1) || v.id === 'plants'));
  for (const v of offered) S('view', v.id, v.label, MAP + ' › Explore the land' + (v.first ? '' : ' › More views and map details › ' + (GROUPS[v.group] || v.group)));
  for (const v of farm.views) if (!offered.includes(v)) note('static: the view "' + v.label + '" is in content.js but its picture is not in tiles/layers.json');
  const dated = (id) => id === 'photo' || id === 'plants';
  S('control', 'compare:off', 'Compare years: Off', MAP + ' › Through the years › Compare years');
  for (const p of pics.photos) S('control', 'compare:' + p.id, 'Compare years: ' + p.label + ' photo', MAP + ' › Through the years › Compare years › Years');
  for (const v of offered) if (!dated(v.id) && v.id !== 'water') S('control', 'compare:' + v.pick(pics, 0).id, 'Compare years: ' + v.label, MAP + ' › Through the years › Compare years › Maps and other views');
  const SECTION = { track: 'with “Recorded route” on', parcels: 'with “Property lines” on', sinks: 'with the sinkholes on', tornado: 'with the tornado line on', report: 'with the 2016 story’s marker', satellite: 'in Satellite pictures', cover: 'in Soil colors with “Show what grows there”' };
  for (const [id, part_] of Object.entries(farm.legend)) {
    if (!(part_.keys || []).length) continue;
    S('control', 'key:' + id, 'Key: ' + (part_.title || 'Lines and marks') + ' (' + part_.keys.length + (part_.keys.length === 1 ? ' mark' : ' marks') + ')', MAP + ' › Key › ' + (SECTION[id] || 'in the view “' + (farm.views.find((v) => v.id === id) || {}).label + '”'));
  }
  if (Object.keys(farm.dated).length) S('control', 'key:when-taken', 'Key: When it was taken', MAP + ' › Key › for ' + Object.keys(farm.dated).length + ' pictures whose date is in doubt');
  if (Object.keys(farm.loose).length) S('control', 'key:lines-up', 'Key: How well it lines up', MAP + ' › Key › for ' + Object.keys(farm.loose).length + ' older pictures');

  // ---- What can be drawn over the picture ----------------------------------------------------------------------------------------
  const DRAWN = {
    track: ['Recorded route (yellow line)', 'switch “Recorded route”; the trip; tour and fact cards that speak of it'], parcels: ['Property lines (white dashed outlines)', 'switch “Property lines”'],
    sinks: [say.sinkholes, 'switch under More views and map details › Marks on the map'], tornado: ['Path of the 1987 tornado (dashed line)', 'switch under Marks on the map; the story’s “Dashed line”'],
    drops: ['Path of a drop of rain', 'Follow the water, after a tap'], ring: ['Circle around “Where I am”: how sure the position is', 'Where I am'],
    'image:streams': ['Blue threads where water would gather', 'Follow the water'], 'image:cover': ['Land cover, 2024, over the soil colors', 'Soil colors › Show what grows there'],
    'image:crops-fields': ['Fields colored by crop', 'Crop history'], 'image:change-cells': ['Woods gained and lost', 'Where woods changed'],
    'marker:report': [farm.offers.place + ' (purple marker)', 'Storms and floods › 2016 flood'], 'marker:trip': ['Place along the route (marker)', 'Hills along the route'], 'marker:here': ['Where I am (blue dot)', 'Where I am'],
    'marker:change': ['The spot that was tapped (marker)', 'Where woods changed › When did it change?'],
  };
  const drawnIn = { ...Object.fromEntries([...ui.matchAll(/host\.draw\('(\w+)'/g)].map((m) => [m[1], 1])), ...Object.fromEntries([...ui.matchAll(/host\.image\('(\w+)'/g)].map((m) => ['image:' + m[1], 1])),
    ...Object.fromEntries([...ui.matchAll(/host\.marker\('(\w+)'/g)].map((m) => ['marker:' + m[1], 1])) };
  for (const m of ui.matchAll(/id: '(\w+)'[\s\S]*?(?=addTool\(|$)/g)) { for (const k of m[0].matchAll(/stage\.image\('(\w+)'/g)) drawnIn['image:' + m[1] + '-' + k[1]] = 1; if (/stage\.marker\(/.test(m[0])) drawnIn['marker:' + m[1]] = 1; }
  for (const id of ['parcels', 'sinks', 'tornado']) if (new RegExp(id + ": \\['data/").test(ui)) drawnIn[id] = 1;
  for (const id of Object.keys(drawnIn).sort()) {
    if (DRAWN[id]) S('overlay', id.replace(':', '-'), DRAWN[id][0], MAP + ' › ' + DRAWN[id][1]); else note('static: ui.js draws "' + id + '", which this list has no name for');
  }

  // ---- Cards and stories -------------------------------------------------------------------------------------------------------------
  farm.tour.forEach((c, i) => S('card', 'tour:' + (i + 1), first(c.text), MAP + ' › Discover the past › ' + names.tour + ', card ' + (i + 1) + ' of ' + farm.tour.length));
  farm.facts.forEach((c, i) => S('card', 'facts:' + (i + 1), first(c.text), MAP + ' › Discover the past › ' + names.facts + ', card ' + (i + 1) + ' of ' + farm.facts.length));
  farm.stories.forEach((s, i) => {
    const n = i + 1, where = MAP + ' › Discover the past › ' + names.storms + ' › ' + s.name;
    S('story', String(n), s.name + ', ' + s.date + ': ' + s.title, where);
    for (const o of s.offers) S('story', n + ':offer:' + o, farm.offers[o], where + ' › Show on the map');
    S('story', n + ':details', 'Details and sources (' + s.details.length + ' notes, ' + s.links.length + ' links)', where);
    s.links.forEach(([words, href]) => S('link', 'story-' + n + ':' + href, words, where + ' › Details and sources'));
  });
  const stormy = farm.facts.findIndex((c) => c.offers);
  if (stormy >= 0) for (const o of farm.facts[stormy].offers) S('story', 'facts-card:offer:' + o, farm.offers[o], MAP + ' › Discover the past › ' + names.facts + ', card ' + (stormy + 1) + ' › Show on the map');

  // ---- Messages -------------------------------------------------------------------------------------------------------------------------
  const M = (id, words, where) => S('message', id, first(words, 14), where);
  const needs = [...ui.matchAll(/need\('([\w-]+)', '([^']+)'/g)].map((m) => [m[1], m[2]]).concat([...ui.matchAll(/(\w+): \['data\/[\w.]+', '([^']+)'\]/g)].map((m) => [m[1], m[2]]));
  for (const [key, what] of needs) M('did-not-load:' + key, say.didNotLoad(what), MAP + ' › a message with “Try again”');
  for (const it of [...items.values()].filter((x) => x.kind === 'tool' && /addTool/.test(ui) && ['satellite', 'crops', 'change'].includes(x.id.slice(5)))) M('did-not-load:tool-' + it.id.slice(5), say.didNotLoad(it.names.static), MAP + ' › a message with “Try again”');
  const routeDown = /didNotLoad\('([^']+)'\), \(\) => location\.reload\(\)/.exec(ui);
  if (routeDown) { M('did-not-load:route', say.didNotLoad(routeDown[1]), MAP + ' › a message with “Try again”, and the switch reads “' + say.noTrails + '”'); }
  const SAID = { tilesDown: 'when pieces of a picture are missing, with “Try again”', springDown: 'when the spring photo cannot be fetched', noStart: 'in the menu, when the map cannot start, with “Try again”',
    noHills: 'maplibre.html, when the device cannot draw the hills, with “Open the flat map”', hillsLost: 'maplibre.html, when the graphics stop, with “Try again”', noPhotos: '' };
  for (const [key, where] of Object.entries(SAID)) if (typeof say[key] === 'string') { if (new RegExp('say\\.' + key + '\\b').test(ui)) M(slug(key.replace(/[A-Z]/g, (c) => '-' + c)), say[key], MAP + ' › ' + where); else { M(slug(key.replace(/[A-Z]/g, (c) => '-' + c)), say[key], 'content.js only: no script uses it'); } }
  for (const kind of [true, false]) M('shifted-' + (kind ? 'photo' : 'map'), say.shifted(kind), MAP + ' › beside the picture’s name, for an old ' + (kind ? 'photo' : 'map'));
  const HERE = { finding: say.here.finding, dot: say.here.dot(30), rough: say.here.dot(300), away: say.here.away(42), old: say.here.old(3), denied: say.here.denied, lost: say.here.lost, none: say.here.none };
  for (const [key, words] of Object.entries(HERE)) M('here:' + key, words.replace(/\d[\d,.]*/g, 'N'), MAP + ' › Where I am');
  if (/words\('busy', 'Loading/.test(ui)) M('busy', 'Loading…', MAP + ' › while something slow is fetched');
  for (const file of pages) if (/The page did not finish loading/.test(src[file])) M('reload:' + file, 'The page did not finish loading. Reload the page', file + ' › when a script or style sheet is missing');
  // Other pages say what went wrong in their own words; find those sentences in their scripts.
  const SORRY = /(['"`])((?:(?!\1)[^\\\n]|\\.)*?(?:did not load|could not be found|cannot show|cannot tell|is turned off|stopped\. )(?:(?!\1)[^\\\n]|\\.)*)\1/g;
  for (const [file, code] of Object.entries(src)) {
    if (!code || /^(ui\.js|content\.js|index\.html|maplibre\.html)/.test(file) || !/\.js$|own script/.test(file)) continue;
    for (const m of code.matchAll(SORRY)) { if (/new Error\($/.test(code.slice(0, m.index))) continue; const words = m[2].replace(/\\u2019/g, '’').replace(/\\u2026/g, '…'); for (const page of readers(file).filter((p) => !BOTH.includes(p) || !/^(crops|change|satellite|profile|water)\.js$/.test(file))) M(page + ':' + slug(first(words, 6)), words, page); }
  }

  // ---- Links written in scripts, and the addresses the pages understand --------------------------------------------------------------------
  const L = (scope, t, name, where) => { S('link', scope + ':' + t, name, where); if (isFile(t)) S('download', t, t, where); };
  const scopes = (file) => [...new Set(readers(file).map((p) => (BOTH.includes(p) ? 'map' : p)))];
  for (const [file, re, t, name, panel, only] of [
    ['ui.js', /'ribbon\.html', '#mile='/, 'ribbon.html#mile=N', 'mile by mile', 'Hills along the route › See this place'], ['ui.js', /'3d\.html', '#fly='/, '3d.html#fly=N', 'in 3D', 'Hills along the route › See this place'],
    ['crops.js', /'fields\.html'[^;\n]*'field='/, 'fields.html?field=N', 'Print this field’s record', 'Crop history › a field', 'map'], ['change.js', /href = 'traces\.html'/, 'traces.html', names.traces, 'Where woods changed › How sure is this?', 'map'],
    ['view3d.js', /'ribbon\.html#mile='/, 'ribbon.html#mile=N', 'See this place mile by mile', 'Fly along the trails'], ['ribbon/ribbon.js', /'3d\.html#fly='/, '3d.html#fly=N', 'Fly along here in 3D', 'top bar'],
    ['view3d.js', /href: '\.\/', textContent: 'Open the flat map'/, 'index.html', 'Open the flat map', 'when the model cannot be shown'], ['ui.js', /href: '\.\/', textContent: 'Open the flat map'/, 'index.html', 'Open the flat map', 'when the hills cannot be shown'],
    ['fields.js', /'\?field=' \+ pick\.value/, 'fields.html?field=N', 'Show: Field N', 'top bar › Show'], ['traces.js', /address\('#' \+ d\.n/, 'traces.html#N', 'a discovery by its number', 'the address follows the discovery that is open']]) {
    if (src[file] && re.test(src[file])) for (const scope of scopes(file)) if (!only || scope === only) L(scope, t, name, scopeName(scope) + ' › ' + panel);
  }
  const A = (id, name, where) => S('link', 'address:' + id, name, where);
  if (/\^#mile=/.test(src['ribbon/ribbon.js'] || '')) A('ribbon.html#mile=N', 'ribbon.html#mile=N opens the trail at that mile', 'ribbon.html');
  if (/\^#fly\(\?:=/.test(src['view3d.js'] || '')) { A('3d.html#fly', '3d.html#fly starts the flight along the trails', '3d.html'); A('3d.html#fly=N', '3d.html#fly=N starts the flight at that mile', '3d.html'); }
  if (/'#' \+ d\.n === location\.hash/.test(src['traces.js'] || '')) A('traces.html#N', 'traces.html#N opens discovery N', 'traces.html');
  if (/get\('field'\)/.test(src['fields.js'] || '')) A('fields.html?field=N', 'fields.html?field=N shows one field’s record', 'fields.html');
  for (const [word, re, name] of [['view', /from\.get\('view'\)/, '#view=ID opens that view'], ['photo', /from\.get\('photo'\)/, '#photo=ID opens that year’s photo'], ['at', /from\.get\('at'\)/, '#at=LAT,LON,ZOOM opens that place'],
    ['parcels', /\['parcels', 'parcels'\]/, '#parcels switches the property lines on'], ['route', /\['track', 'route'\]/, '#route switches the recorded route on'], ['hills', /from\.has\('hills'\)/, '#hills starts with the hills standing up']]) {
    if (re.test(ui)) A('map#' + word, 'Hand-over between the two maps: ' + name, 'index.html and maplibre.html; written by the button that swaps maps');
  }

  // ---- The other pages ----------------------------------------------------------------------------------------------------------------------------
  for (const file of pages) if (!BOTH.includes(file)) take('static', recordsOf(src[file].replace(/[\s\S]*<body[^>]*>/, '')), file);
  const tr = await json('data/traces.json'), tjs = src['traces.js'];
  if (tr && tjs) {
    const LOOKS = Object.fromEntries([...tjs.matchAll(/^\s+(\w+): \['([^']+)', '[^']*'\],$/gm)].map((m) => [m[1], m[2]])), ORDER = Object.keys(LOOKS);
    const looks = (ids) => { const both = ids.includes('lidar_ground'); return ORDER.filter((id) => ids.includes(id) && pics.byId[id]).map((id) => (both && id === 'lidar_trails_50cm' ? 'Steep in red' : LOOKS[id])).join(', '); };
    const HOME = (/HOME = \[([^\]]+)\]/.exec(tjs) || [, ''])[1].replace(/'/g, '').split(/,\s*/);
    S('page-part', 'traces.html:looks-home', 'Pictures on the map: ' + looks(HOME), 'traces.html › Choose the picture on the map');
    S('page-part', 'traces.html:markers', tr.discoveries.length + ' numbered markers on the map', 'traces.html › map');
    if (/L\.control\.zoom/.test(tjs)) S('page-part', 'traces.html:zoom', 'Zoom in and Zoom out', 'traces.html › map');
    S('page-part', 'traces.html:levels', 'How sure are we? ' + tr.levels.map((l) => l.name).join(', '), 'traces.html');
    for (const d of tr.discoveries) {
      const where = 'traces.html › All the discoveries, the map marker and the tour; address traces.html#' + d.n;
      S('page-part', 'traces.html:discovery:' + d.n, d.n + '. ' + d.name + ' (' + d.kind + ', ' + d.confidence + ')', where);
      S('page-part', 'traces.html:discovery:' + d.n + ':looks', 'Pictures on the map: ' + looks(d.layers), 'traces.html › discovery ' + d.n);
      S('page-part', 'traces.html:discovery:' + d.n + ':see-it', d.images.length + ' pictures under “See it”, ' + d.evidence.length + ' points under “What shows it”, ' + d.dates.length + ' dates under “When”', 'traces.html › discovery ' + d.n);
    }
  }
  const crops = await json('data/crops/crops.json');
  if (crops && src['fields.js']) {
    S('page-part', 'fields.html:all', 'All fields (' + crops.fields.features.length + ' record cards)', 'fields.html › Show');
    for (const f of crops.fields.features) S('page-part', 'fields.html:field:' + f.properties.field, 'Field ' + f.properties.field + ' record card', 'fields.html › Show; address fields.html?field=' + f.properties.field);
  }
  const scene = await json('3d/scene.json'), v3 = src['view3d.js'];
  if (scene && v3) {
    for (const d of scene.drapes) S('page-part', '3d.html:drape:' + d.id, 'Show: ' + d.label, '3d.html › Picture on the land');
    if (/canvas\.addEventListener\('keydown'/.test(v3)) S('page-part', '3d.html:keyboard', 'Keyboard: arrows turn and tilt, plus and minus zoom, Home shows the entire farm', '3d.html › the model');
    if (/'Escape' && flight\.on/.test(v3)) S('page-part', '3d.html:escape', 'Keyboard: Escape stops the flight', '3d.html › Fly along the trails');
    S('page-part', '3d.html:credit', first(FC.credits.model, 12), '3d.html › menu');
  }
  const rib = await json('ribbon/ribbon.json'), rjs = src['ribbon/ribbon.js'];
  if (rib && rjs) {
    S('page-part', 'ribbon.html:strips', rib.strips + ' strips of photo with ground and tree heights below', 'ribbon.html');
    S('page-part', 'ribbon.html:notes', 'How to read it: ' + rib.notes.length + ' notes', 'ribbon.html › How to read it');
    S('page-part', 'ribbon.html:credit', first(FC.credits.ribbon, 12), 'ribbon.html');
    if (/keydown/.test(rjs)) S('page-part', 'ribbon.html:keyboard', 'Keyboard: arrow keys move along the trail', 'ribbon.html');
  }
  if (src['poster.html']) {
    const imgs = parse(src['poster.html']).filter((n) => n.tag === 'img');
    S('page-part', 'poster.html:pictures', imgs.length + ' pictures: the farm in 2023, ' + parse(src['poster.html']).filter((n) => n.tag === 'figcaption').map((n) => clean(n.text)).join(', '), 'poster.html');
    if (/farm\.jpg/.test(src['poster.html'])) S('page-part', 'poster.html:full-photo', 'The full photo, fetched only for printing', 'poster.html › Print this page');
  }
  S('page-part', 'map:about', names.about || 'About these pictures: ' + farm.about.length + ' paragraphs', MAP + ' › About these pictures');
  items.get('page-part:map:about').names.static = 'About these pictures: ' + farm.about.length + ' paragraphs';
  S('page-part', 'map:credit', first(farm.credit, 12), MAP + ' › credit line on the map');

  // ---- Tools: what their data promises ---------------------------------------------------------------------------------------------------------------
  const sat = await json('data/satellite/satellite.json');
  if (sat) {
    for (const s of sat.scenes) S('tool-part', 'satellite:scene:' + s.date, s.label + (s.hazy ? ' (hazy)' : ''), MAP + ' › Satellite pictures › ' + (s.winter ? 'Winter views' : 'slider') + ' and “Compare two dates”');
    for (const c of sat.comparisons) S('tool-part', 'satellite:comparison:' + c.id, c.title, MAP + ' › Satellite pictures');
  }
  const change = await json('data/change/change.json');
  if (change) {
    for (const d of change.dates) S('tool-part', 'change:date:' + d.id, d.label + (d.lessCertain ? ' (less certain)' : ''), MAP + ' › Where woods changed › Pick two dates');
    for (const k of Object.keys(change.pairs)) S('tool-part', 'change:pair:' + k, k.replace('|', ' to '), MAP + ' › Where woods changed › Pick two dates');
    S('tool-part', 'change:default', 'Opens on ' + change.default.join(' to '), MAP + ' › Where woods changed');
  }
  if (crops) {
    for (const y of crops.years) S('tool-part', 'crops:year:' + y.year, 'Crop map of ' + y.year, MAP + ' › Crop history › Year of the crop map');
    S('tool-part', 'crops:field:whole', 'Show: Whole farm', MAP + ' › Crop history › Show');
    for (const f of crops.fields.features) S('tool-part', 'crops:field:' + f.properties.field, 'Show: Field ' + f.properties.field, MAP + ' › Crop history › Show, or a tap on the field');
  }
  const prof = await json('data/profile.json');
  if (prof) {
    const st = prof.steepest || {};
    S('tool-part', 'trip:steepest', 'Steepest hills: ' + Object.values(st).reduce((n, l) => n + l.length, 0) + ' places to jump to', MAP + ' › Hills along the route › Key and facts');
  }

  for (const [id, file, has, name, where] of [
    ['satellite:flip', 'satellite.js', /fs-flip/, 'Compare two dates: two buttons flip the map between the pictures', 'Satellite pictures › Compare two dates'],
    ['change:earlier-photo', 'change.js', /fc-view/, 'The earlier photo', 'Where woods changed › Picture on the map'], ['change:later-photo', 'change.js', /fc-view/, 'The later photo', 'Where woods changed › Picture on the map'],
    ['change:tap', 'ui.js', /change\.tap\(/, 'Tap any spot on the map to read its history', 'Where woods changed › When did it change?'], ['crops:tap', 'ui.js', /crops\.tap\(/, 'Tap a field on the map to see its own history', 'Crop history'],
    ['crops:strip', 'crops.js', /fk-cell/, 'The chosen field year by year: ' + (crops ? crops.years.length : '?') + ' squares that set the year', 'Crop history › a field']]) {
    if (src[file] && has.test(src[file])) S('tool-part', id, name, MAP + ' › ' + where);
  }

  // ---- Data files and who reads them --------------------------------------------------------------------------------------------------------------------
  const D = (id, name, files) => { const it = S('data', id, name, null); for (const f of files) it.places.add('s:' + f); };
  const layerName = (l) => 'tiles/' + l.id + '/ (' + l.label + ')';
  for (const [file, code] of Object.entries(src)) {
    if (!code) continue;
    const who = /\.html( |$)/.test(file) ? [file.replace(/ \(.*/, '')] : readers(file);
    if (!who.length) continue;
    // Comments are not addresses; the GPS file counts only where a script fetches it (elsewhere it is a download).
    const bare = /\.html( |$)/.test(file) && !/own script/.test(file) ? code : code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
    for (const m of bare.matchAll(/['"`=(]((?:data|tiles|3d|ribbon|poster|traces)\/[^'"`\s)>]*)|(?:load|fetch)\(['"](sersland-farm\.gpx)/g)) {
      m[1] = m[1] || m[2];
      const raw = m[1].replace(/[?#].*$/, '');
      if (/\.(js|css|pdf|html)$/.test(raw)) continue;
      if (raw === 'tiles/' || /^tiles\/\$\{|^tiles\/'/.test(raw)) {
        const ids = file === 'traces.js' ? [...code.matchAll(/^\s+(\w+): \['[^']+', '[^']*'\],$/gm)].map((x) => x[1]).filter((id) => pics.byId[id]).concat(meta.backdrop ? ['backdrop'] : [])
          : file === 'fields.js' ? [(/PHOTO = \{ id: '(\w+)'/.exec(code) || [])[1]] : meta.layers.map((l) => l.id);
        for (const id of ids) D('tiles/' + id + '/', id === 'backdrop' ? 'tiles/backdrop/ (the country around the farm)' : layerName(pics.byId[id]), who);
      } else if (/^tiles\/(backdrop|terrain)\//.test(raw)) D(family(raw), raw.startsWith('tiles/terrain') ? 'tiles/terrain/ (the shape of the land, for the hills)' : 'tiles/backdrop/ (the country around the farm)', who);
      else if (raw === 'data/satellite/') D('data/satellite/*.webp', (sat ? sat.scenes.length : '?') + ' satellite pictures', who);
      else if (raw === 'data/change/') D('data/change/' + (change ? change.cells : 'cells.png'), 'data/change/' + (change ? change.cells : 'cells.png'), who);
      else if (raw === 'ribbon/strip_') D('ribbon/strip_*.webp', (rib ? rib.strips : '?') + ' strips of the trail', who);
      else if (raw === '3d/') {
        for (const n of code.matchAll(/loadHeights\('(\w+)'\)/g)) D('3d/' + n[1] + '.png', '3d/' + n[1] + '.png', who);
        for (const d of (scene || { drapes: [] }).drapes) D('3d/' + d.id + '.jpg', '3d/' + d.id + '.jpg (' + d.label + ')', who);
      } else if (/\.\w+$/.test(raw)) D(family(raw), family(raw), who);
      else note('static: ' + file + ' has a data address this does not understand: ' + raw);
    }
  }
  if (tr && tjs && /p\.src/.test(tjs)) D('traces/*.jpg', new Set(tr.discoveries.flatMap((d) => d.images.map((p) => p.src))).size + ' pictures of the discoveries', readers('traces.js'));
  return { farm, FC, meta, pages, sat, change, crops, tr, scene, rib, prof, src };
}

// ==== (b) THE RUNNING PAGES ==========================================================================================================
// Runs in the page: a plain record of every control under a root, in the form recordOf() gives for the sources.
function records(rootSel) {
  const root = rootSel ? document.querySelector(rootSel) : document.body;
  if (!root) return [];
  const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return [...root.querySelectorAll('button, a[href], input:not([type=hidden]), select, summary, [role=slider], [role=application], [tabindex="0"]')].map((e) => {
    const ctx = [], ctxIds = [];
    const up = [];
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) up.unshift(p);
    for (const p of up) {
      if (p.id) ctxIds.push(p.id);
      const sum = p.tagName === 'DETAILS' && [...p.children].find((k) => k.tagName === 'SUMMARY');
      if (sum && sum !== e) ctx.push(clean(sum.textContent));
      else if (p.getAttribute('aria-label') && /^(SECTION|NAV|MAIN|DIV|ARTICLE|HEADER)$/.test(p.tagName)) ctx.push(p.getAttribute('aria-label'));
    }
    const r = e.getBoundingClientRect(), label = e.closest('label') || (e.id && document.querySelector('label[for="' + e.id + '"]'));
    // A label's first words name its box; anything after them (a count, a note) is left out.
    let labelText = '';
    if (label) { const w = document.createTreeWalker(label, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (clean(n.textContent) && !(e.tagName === 'SELECT' && e.contains(n))) { labelText = clean(n.textContent); break; } }
    return { tag: e.tagName.toLowerCase(), id: e.id || '', type: e.tagName === 'INPUT' ? e.type : '', role: e.getAttribute('role') || '', text: clean(e.getAttribute('aria-label') || e.textContent), plain: clean(e.textContent),
      label: clean(e.getAttribute('aria-label') || labelText),
      href: e.getAttribute('href'), dataId: e.dataset.id || '', cls: typeof e.className === 'string' ? e.className : '', min: e.min, max: e.max, step: e.step, ctx, ctxIds,
      visible: r.width > 0 && r.height > 0 && (!e.checkVisibility || e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })), download: e.hasAttribute('download'),
      options: e.tagName === 'SELECT' ? [...e.options].map((o) => [o.value, clean(o.textContent), o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '']) : null, value: e.value };
  });
}

const seenData = {};                              // family -> { pages: Set, files: Set }
async function newPage(browser, file, more = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce', ...more.context });
  const page = await ctx.newPage(), origin = new URL(base).origin, name = file.replace(/[#?].*$/, '') || 'index.html';
  page.outside = new Set();
  page.problems = [];
  await ctx.route((u) => u.origin !== origin, (route) => { page.outside.add(new URL(route.request().url()).host); route.abort(); });
  for (const [glob, how] of more.routes || []) await ctx.route(glob, how);
  page.on('request', (rq) => {
    const u = new URL(rq.url());
    if (u.origin !== origin) return;
    const p = decodeURIComponent(u.pathname.slice(new URL(base).pathname.length));
    if (!isData(p)) return;
    const f = family(p), e = seenData[f] || (seenData[f] = { pages: new Set(), files: new Set() });
    e.pages.add(name);
    e.files.add(p);
  });
  page.on('pageerror', (e) => page.problems.push(String(e).slice(0, 160)));
  if (more.init) await ctx.addInitScript(more.init);
  if (more.stay) return page;
  await page.goto(new URL(file, base).href);
  return page;
}
const closePage = (page) => page.context().close();
const mapReady = async (page) => { await page.waitForFunction(() => window.farmMap, null, { timeout: 45000 }); await wait(800); };
const $text = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e && !e.hidden && e.getClientRects().length ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, sel);
const shown = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && (!e.checkVisibility || e.checkVisibility({ checkVisibilityCSS: true })); }, sel);
const until = async (fn, ms = 6000, step = 120) => { for (const end = Date.now() + ms; Date.now() < end; await wait(step)) { const v = await fn(); if (v) return v; } return fn(); };

/** Presses like a person (scrolling the menu if need be). When that cannot be done, says so in the notes and clicks from inside the page to carry on. */
async function press(page, sel, pass) {
  try { await act.press(page, sel, { scroll: true }); return true; } catch (e) {
    note(pass + ': ' + e.message.replace(/ at \{.*\}/, ''));
    await page.evaluate((s) => { const el = document.querySelector(s); if (el) el.click(); }, sel);
    return false;
  }
}

async function mainMap(browser, file, pass) {
  const R = (kind, id, name, where) => add(pass, kind, id, name, where);
  const page = await newPage(browser, file);
  await mapReady(page);
  const snap = async (root) => take(pass, await page.evaluate(records, root || null), 'map');
  const P = (sel) => press(page, sel, pass);
  const pic = async () => (await act.layers(page)).picture;
  const popup = () => $text(page, '.leaflet-popup-content, .maplibregl-popup-content');
  // What the Key holds for the picture and marks now on the map. It is filled in whether open or shut; that the button opens it is tried once, further down.
  const legend = async () => { await wait(120); return page.evaluate(() => { const out = []; let t = null; for (const e of document.getElementById('legend-body').children) { if (e.tagName === 'H3') t = e.textContent; if (e.tagName === 'UL') { out.push([t || document.getElementById('legend-name').textContent, e.children.length]); t = null; } if (e.tagName === 'P' && t && /^(When it was taken|How well it lines up)$/.test(t)) { out.push([t, 0]); t = null; } } return out; }); };
  const key = (id, list, title) => { const k = list.find((x) => x[1] && (title ? x[0] === title : true)); if (k) R('control', 'key:' + id, 'Key: ' + k[0] + ' (' + k[1] + (k[1] === 1 ? ' mark' : ' marks') + ')', MAP + ' › Key'); };
  // Brings a place to a part of the screen that the menu, the key, the buttons and the panels along the bottom all leave free, and says where it landed.
  const center = async (place, zoom) => {
    await page.evaluate(([p, z]) => window.farmMap.fly(p, z, { left: 380, top: 0, right: 780, bottom: 320 }, { animate: false }), [place, zoom]);
    await wait(pass === 'hills' ? 1500 : 500);
    // The map with hills leaves the open part of the screen out of account when it jumps without moving, so the last of the way is a nudge.
    await page.evaluate((p) => { const q = window.farmMap.point(p), x = q.x - (380 + innerWidth - 780) / 2, y = q.y - (innerHeight - 320) / 2; if (Math.abs(x) > 2 || Math.abs(y) > 2) window.farmMap.panBy(x, y); }, place);
    await wait(pass === 'hills' ? 700 : 250);
    const at = await page.evaluate((p) => { const q = window.farmMap.point(p), e = document.elementFromPoint(q.x, q.y); return [q.x, q.y, !!e && !!e.closest('#map') && !e.closest('.leaflet-control, .maplibregl-ctrl, .leaflet-popup, .maplibregl-popup')]; }, place);
    if (!at[2]) note(pass + ': the place brought to ' + Math.round(at[0]) + ', ' + Math.round(at[1]) + ' for a tap is under something else');
    return at;
  };
  const hills = pass === 'hills';
  // The part of the map that takes the keyboard: the map itself, or the picture inside it.
  const focusMap = () => page.evaluate(() => { const m = document.getElementById('map'); (m.tabIndex >= 0 ? m : m.querySelector('canvas[tabindex], [tabindex]') || m).focus(); });
  R('page', file, null, file);
  await snap();

  // ---- The menu, opened out ---------------------------------------------------------------------------------------------------
  trace('The menu, opened out');
  await P('#more');
  await snap();
  const groups = await page.evaluate(() => [...document.querySelectorAll('#groups > details > summary')].map((s) => s.textContent.trim()));
  for (let i = 0; i < groups.length; i++) { await P('#groups > details:nth-of-type(' + (i + 1) + ') > summary'); await wait(150); await snap(); }
  const about = await page.evaluate(() => document.querySelectorAll('#about p').length);
  if (about && await shown(page, '#about p')) R('page-part', 'map:about', 'About these pictures: ' + about + ' paragraphs', MAP + ' › About these pictures');
  await P('#groups > details:nth-of-type(' + groups.length + ') > summary');
  const credit = await $text(page, '.leaflet-control-attribution, .maplibregl-ctrl-attrib');
  if (credit) R('page-part', 'map:credit', first(credit, 12), MAP + ' › credit line on the map');

  // ---- Every year --------------------------------------------------------------------------------------------------------------
  trace('Every year');
  const stops = await page.evaluate(() => +document.getElementById('slider').max + 1);
  await page.focus('#slider');
  const plants = [], ids = [];
  // The map with hills keeps the old picture until the new one has come, so each stop waits for a picture other than the one before.
  for (let i = 0, last = await page.evaluate(() => +document.getElementById('slider').value) ? await pic() : null; i < stops; i++) {
    await page.keyboard.press(i ? 'ArrowRight' : 'Home');
    const id = await until(async () => { const p = await pic(); return p && p !== last ? p : null; }, 9000);
    const label = await $text(page, '#year');
    if (!id || id === last) { note(pass + ': year stop ' + (i + 1) + ' (' + label + ') did not put a new picture on the map'); continue; }
    last = ids[i] = id;
    R('photo-year', id, label + ' photo', MAP + ' › Through the years, stop ' + (i + 1) + ' of ' + stops);
    if (await shown(page, '#view-list button[data-id=plants]')) plants.push(i);
    for (const [t] of await legend()) if (t === 'When it was taken') R('control', 'key:when-taken', 'Key: When it was taken', MAP + ' › Key'); else if (t === 'How well it lines up') R('control', 'key:lines-up', 'Key: How well it lines up', MAP + ' › Key');
    const caution = await $text(page, '#caution');
    if (caution) R('message', 'shifted-photo', first(caution, 14), MAP + ' › beside the picture’s name');
  }
  for (const i of plants) {
    await page.focus('#slider');
    await page.keyboard.press('Home');
    for (let k = 0; k < i; k++) await page.keyboard.press('ArrowRight');
    await until(async () => (await pic()) === ids[i], 12000);
    await P('#view-list button[data-id=plants]');
    const id = await until(async () => { const p = await pic(); return /_cir$/.test(p || '') ? p : null; }, 9000);
    if (id) R('photo-year', id, await $text(page, '#legend-name'), MAP + ' › More views and map details › Plant health'); else note(pass + ': Plant health at stop ' + (i + 1) + ' did not put an infrared picture on the map');
    if (id) key('plants', await legend());
  }
  await page.focus('#slider');
  await page.keyboard.press('End');
  await snap();
  // The Key opens and shuts.
  const keyOpen = await shown(page, '#legend-body');
  await P('#legend-button');
  if (await shown(page, '#legend-body') !== keyOpen) R('control', 'key:opens', 'Key: the button opens and shuts it', MAP + ' › What this picture shows');
  await P('#legend-button');

  // ---- Every view ---------------------------------------------------------------------------------------------------------------
  trace('Every view');
  const views = await page.evaluate(() => [...document.querySelectorAll('#view-list button[data-id]')].map((b) => [b.dataset.id, b.textContent.trim(), b.classList.contains('extra'), (() => { let h = b.previousElementSibling; while (h && h.tagName !== 'H3') h = h.previousElementSibling; return h && b.classList.contains('extra') ? h.textContent : ''; })()]));
  for (const [id, label, extra, heading] of views) {
    if (!await shown(page, '#view-list button[data-id="' + id + '"]')) { note(pass + ': the view "' + label + '" has a button that is not shown (year ' + await $text(page, '#year') + ')'); continue; }
    await P('#view-list button[data-id="' + id + '"]');
    await wait(500);
    if (await page.evaluate((i) => document.querySelector('#view-list button[data-id="' + i + '"]').getAttribute('aria-pressed'), id) !== 'true') { note(pass + ': pressing the view "' + label + '" did not choose it'); continue; }
    R('view', id, label, MAP + ' › Explore the land' + (extra ? ' › More views and map details › ' + heading : ''));
    if (!await $text(page, '#note')) note(pass + ': the view "' + label + '" shows no note');
    const told = await legend();
    if (id !== 'photo' && id !== 'plants' && id !== 'spring') key(id, told);
    if (id === 'spring') {
      const p = await until(async () => { const p = await pic(); return p === 'esri_spring' ? p : null; }, 9000);
      if (p === 'esri_spring') R('photo-year', 'esri_spring', await $text(page, '#year') === 'Spring, no leaves' ? 'Spring 2022' : await $text(page, '#year'), MAP + ' › More views and map details › Spring, no leaves');
      const down = await until(() => $text(page, '#spring-down'), 5000);
      if (down) R('message', 'spring-down', first(down, 14), MAP);
    }
    if (id === 'water') {
      await until(async () => (await act.layers(page)).images.length > 0, 8000);
      if ((await act.layers(page)).images.length) R('overlay', 'image-streams', null, MAP + ' › Follow the water');
      const [x, y] = await center([43.2437, -91.6671], 16);
      await page.mouse.click(x, y);
      const said = await until(popup, 9000);
      if (said) R('tool', 'water-drop', null, MAP + ' › Follow the water');
      if ((await act.layers(page)).drawings.drops.on) R('overlay', 'drops', null, MAP + ' › Follow the water');
      // The keyboard: Enter taps the middle of the map, where a cross shows; Escape puts the words away.
      await page.keyboard.press('Escape');
      await focusMap();
      await page.keyboard.press('Enter');
      if (await until(popup, 9000)) R('control', 'keyboard:enter', 'Keyboard: Enter taps the middle of the map', MAP + ' › with the map focused');
      await page.keyboard.press('Escape');
      await wait(200);
      if (!await popup()) R('control', 'keyboard:escape', 'Keyboard: Escape closes the words on the map, then the open panel', MAP);
    }
    if (id === 'soil') {
      const [x, y] = await center([43.2437, -91.6671], 16);
      await until(() => page.evaluate(() => !document.getElementById('busy') || document.getElementById('busy').hidden), 4000);
      await wait(700);
      await page.mouse.click(x, y);
      if (/corn rating/.test(await until(popup, 4000) || '')) R('tool', 'soil-tap', null, MAP + ' › Soil colors');
      await page.keyboard.press('Escape');
      await snap();
      await P('#cover');
      await until(async () => (await act.layers(page)).images.length > 0, 8000);
      if ((await act.layers(page)).images.length) R('overlay', 'image-cover', null, MAP + ' › Soil colors');
      key('cover', await legend(), 'What grows there, 2024');
      await page.mouse.click(x, y);
      if (/Land cover in/.test(await until(async () => (/Land cover/.test(await popup()) ? popup() : ''), 4000) || '')) R('tool', 'cover-tap', null, MAP + ' › Soil colors');
      await page.keyboard.press('Escape');
      await P('#cover');
    }
  }
  await P('#view-list button[data-id=photo]');

  // ---- Compare years, and the handle between the two pictures ----------------------------------------------------------------------
  trace('Compare years, and the handle between the two pictures');
  const compare = (await page.evaluate(records, '#compare-row')).find((r) => r.tag === 'select');
  for (const [value, label, group] of compare.options) R('control', 'compare:' + (value || 'off'), 'Compare years: ' + label, MAP + ' › Through the years › Compare years' + (group ? ' › ' + group : ''));
  const tried = hills ? compare.options.filter((o, i) => [1, 2, 22, compare.options.length - 1].includes(i)) : compare.options.filter((o) => o[0]);
  for (const [value, label] of tried) {
    if (await page.evaluate((v) => [...document.getElementById('compare').options].find((o) => o.value === v).disabled, value)) continue;
    await page.selectOption('#compare', value);
    const ok = await until(async () => (await act.layers(page)).compare === (value === 'esri_spring' ? 'esri_spring' : value), hills ? 9000 : 3000);
    if (!ok) note(pass + ': choosing "' + label + '" under Compare years did not put it on the map (found ' + (await act.layers(page)).compare + ')');
  }
  await snap();
  if (await shown(page, '#divider')) {
    const now = () => page.evaluate(() => +document.getElementById('divider').getAttribute('aria-valuenow'));
    const a = await now();
    await page.focus('#divider');
    await page.keyboard.press('ArrowRight');
    if (await now() > a) R('control', 'divider:keys', 'The handle between two pictures: arrow keys, Home and End', MAP + ' › while comparing');
    const b = await now(), box = (await act.hit(page, '#divider')).box;
    await page.mouse.move(box.x + box.width / 2, 540);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 200, 540, { steps: 5 });
    await page.mouse.up();
    if (await now() > b) R('control', 'divider:drag', 'The handle between two pictures: drag it', MAP + ' › while comparing');
    const sides = [await $text(page, '#left-label'), await $text(page, '#right-label')];
    if (sides[0] && sides[1]) R('control', 'divider:labels', 'The name of the picture on each side of the handle', MAP + ' › while comparing');
  }
  await page.selectOption('#compare', '');

  // ---- Lines and marks -----------------------------------------------------------------------------------------------------------------
  trace('Lines and marks');
  const overlayWhere = { track: 'switch “Recorded route”', parcels: 'switch “Property lines”', sinks: 'switch under Marks on the map', tornado: 'switch under Marks on the map' };
  for (const id of ['parcels', 'track', 'sinks', 'tornado']) {
    await P('#' + id);
    const on = await until(async () => (await act.layers(page)).drawings[id].on, 6000);
    if (on) R('overlay', id, null, MAP + ' › ' + overlayWhere[id]); else note(pass + ': switching on "' + id + '" drew nothing');
    key(id, await legend(), 'Lines and marks');
    if (id === 'sinks' || id === 'tornado') {
      const place = await page.evaluate(async (which) => {
        const geo = await (await fetch(which === 'sinks' ? 'data/sinkholes.geojson' : 'data/tornado.geojson')).json();
        if (which === 'sinks') { const f = geo.features.find((x) => x.geometry.type === 'Polygon' && !x.properties.historic), ring = f.geometry.coordinates[0]; return [ring.reduce((s, p) => s + p[1], 0) / ring.length, ring.reduce((s, p) => s + p[0], 0) / ring.length]; }
        // The point of the line nearest the middle of the farm.
        const line = geo.features[0].geometry.coordinates, mid = [-91.6671, 43.2437];
        let best = null, d = Infinity;
        for (let i = 1; i < line.length; i++) for (let t = 0; t <= 1; t += 0.002) { const p = [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t], q = Math.hypot((p[0] - mid[0]) * 0.73, p[1] - mid[1]); if (q < d) { d = q; best = [p[1], p[0]]; } }
        return best;
      }, id);
      const [x, y] = await center(place, id === 'sinks' ? 18 : 15);
      await page.mouse.click(x, y);
      const said = await until(popup, 4000);
      if (id === 'sinks' && /sinkhole/i.test(said)) R('tool', 'sink-tap', null, MAP + ' › with the sinkholes on');
      else if (id === 'tornado' && /tornado/i.test(said)) R('tool', 'tornado-tap', null, MAP + ' › with the tornado line on');
      else note(pass + ': a tap on the ' + id + ' drawing said nothing (' + first(said, 6) + ')');
      await page.keyboard.press('Escape');
    }
    await P('#' + id);
  }

  // ---- Play, zoom, the whole farm, the keyboard --------------------------------------------------------------------------------------------
  trace('Play, zoom, the whole farm, the keyboard');
  const y0 = await $text(page, '#year');
  await P('#play');
  const pausing = /Pause/.test(await $text(page, '#play'));
  const moved = await until(async () => (await $text(page, '#year')) !== y0, 6000);
  if (pausing && moved) R('control', 'play:runs', 'Play the years: steps through the photos, and the button becomes Pause', MAP + ' › Through the years');
  if (/Pause/.test(await $text(page, '#play'))) await P('#play');
  await page.focus('#slider');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await wait(300);
  const z0 = (await act.mapState(page)).zoom;
  await P('#zoom-in');
  const z1 = await until(async () => { const z = (await act.mapState(page)).zoom; return z > z0 + 0.4 ? z : 0; }, 3000);
  await P('#zoom-out');
  const z2 = await until(async () => { const z = (await act.mapState(page)).zoom; return z < z1 - 0.4 ? z : 0; }, 3000);
  if (!(z1 && z2)) note(pass + ': Zoom in and Zoom out did not change the zoom');
  await P('#entire');
  await wait(1200);
  const whole = await act.clearance(page, ['#panel']);
  if (whole.viewport.min > 0) R('control', 'entire:fits', 'Show entire farm: every property outline comes onto the screen', MAP + ' › Explore the land');
  else note(pass + ': after "Show entire farm" the property outlines are not all on the screen: ' + JSON.stringify(whole.viewport));
  await focusMap();
  const k0 = await act.mapState(page);
  await page.keyboard.press('ArrowRight');
  await wait(600);
  const k1 = await act.mapState(page);
  if (k1.lon > k0.lon) R('control', 'keyboard:arrows', 'Keyboard: arrow keys move the map', MAP + ' › with the map focused');
  await page.keyboard.press('Equal');
  await wait(700);
  const k2 = await act.mapState(page);
  await page.keyboard.press('Minus');
  await wait(700);
  const k3 = await act.mapState(page);
  if (k2.zoom > k1.zoom && k3.zoom < k2.zoom) R('control', 'keyboard:zoom', 'Keyboard: plus and minus zoom the map', MAP + ' › with the map focused');
  if (hills) {
    // The hills stand up only for this part: drawn in software they slow every other step several times over, and nothing else here depends on them.
    const up = () => page.evaluate(() => window.farmMap.hills.on);
    if (!await up()) await P('#hills');
    await until(async () => (await act.mapState(page)).pitch > 40, 4000);
    await snap();
    if ((await act.mapState(page)).pitch > 40 && await shown(page, '#exaggerate')) {
      const before = await $text(page, '#exaggerate-out');
      await page.focus('#exaggerate');
      await page.keyboard.press('ArrowRight');
      if (await $text(page, '#exaggerate-out') !== before) R('control', 'exaggerate:works', 'Make the hills taller: the number beside it follows the slider', MAP + ' › More views and map details');
    }
    await page.evaluate(() => window.farmMap.map.setBearing(40));
    await wait(300);
    await P('#compass');
    if (await until(async () => Math.abs((await act.mapState(page)).bearing) < 1, 4000)) R('control', 'compass:works', 'The compass turns north back to the top', MAP);
    await P('#hills');
    if (await until(async () => (await act.mapState(page)).pitch < 5, 4000)) R('control', 'hills:works', 'The 3D button lays the hills flat and stands them up again', MAP);
    await snap();
  } else if (await shown(page, '#north')) R('control', 'north', await page.evaluate(() => document.getElementById('north').getAttribute('aria-label')), MAP + ' › Move the map');

  // ---- The tour, the facts, the stories ------------------------------------------------------------------------------------------------------
  trace('The tour, the facts, the stories');
  const openGroup = async (n) => { if (!await page.evaluate((i) => document.querySelector('#groups > details:nth-of-type(' + i + ')').open, n)) await P('#groups > details:nth-of-type(' + n + ') > summary'); await wait(150); };
  for (const [deck, button] of [['tour', '#tour-start'], ['facts', '#facts-start']]) {
    await openGroup(2);
    const title = await $text(page, button);
    await P(button);
    await wait(500);
    await snap('#tour');
    for (let i = 1; i < 40; i++) {
      const count = await $text(page, '#tour-count'), words = await $text(page, '#tour-text');
      if (!count) break;
      R('card', deck + ':' + i, first(words.replace(/^.*?, [A-Z][a-z]+ \d+, \d{4}\. (?=At )/, '')), MAP + ' › Discover the past › ' + title + ', card ' + count);
      const offers = await page.evaluate(() => (document.getElementById('tour-offers').hidden ? [] : [...document.getElementById('tour-offers').children].map((b) => [b.dataset.id, b.textContent])));
      for (const [id, label] of offers) R('story', 'facts-card:offer:' + id, label, MAP + ' › Discover the past › ' + title + ', card ' + i);
      const last = /Done/.test(await $text(page, '#tour-next'));
      await P('#tour-next');
      await wait(hills ? 900 : 450);
      if (last) break;
    }
    if (await shown(page, '#tour')) note(pass + ': the ' + deck + ' cards did not close after the last one');
  }
  await openGroup(2);
  await P('#storms-start');
  await wait(500);
  const picks = await page.evaluate(() => [...document.getElementById('tour-picks').children].map((b) => [b.firstChild.textContent, b.lastChild.textContent]));
  for (let n = 1; n <= picks.length; n++) {
    await P('#tour-picks > button:nth-of-type(' + n + ')');
    await wait(hills ? 900 : 450);
    const where = MAP + ' › Discover the past › Storms and floods › ' + picks[n - 1][0];
    const title = await page.evaluate(() => document.getElementById('tour-title').firstChild.textContent);
    R('story', String(n), picks[n - 1][0] + ', ' + picks[n - 1][1] + ': ' + title, where);
    await snap('#tour');
    const offers = await page.evaluate(() => [...document.getElementById('tour-offers').children].map((b) => [b.dataset.id, b.textContent, b.getAttribute('aria-pressed')]));
    for (const [id, label, pressed] of offers) {
      const sel = '#tour-offers button[data-id=' + id + ']', state = async () => { const l = await act.layers(page); return { line: l.drawings.tornado.on, place: l.markers.some((m) => /report-marker/.test(m)), satellite: /^satellite-/.test(l.picture || '') && /^satellite-/.test(l.compare || ''), photo: l.picture }[id]; };
      const a = pressed === 'true' ? await until(state, 3000) : await state();
      await P(sel);
      const b = await until(async () => { const s = await state(); return s !== a ? [s] : null; }, hills ? 9000 : 5000);
      if (b) { R('story', n + ':offer:' + id, label, where + ' › Show on the map'); if (id === 'place' || (id === 'line')) { /* its mark is listed with the overlays */ } } else note(pass + ': the story button "' + label + '" changed nothing on the map');
      if (id === 'place') { if (!a) await wait(200); const l = await act.layers(page), on = l.markers.some((m) => /report-marker/.test(m)); if (a || on) R('overlay', 'marker-report', null, where); if (!on) await P(sel); key('report', await legend(), 'Lines and marks'); }
      if (id === 'satellite' && b) { key('satellite', await legend()); if (!await $text(page, '#tour-shown')) note(pass + ': the satellite pair shows no caption'); await P(sel); await wait(400); }
      if (id === 'photo' && b) { if (!await $text(page, '#tour-shown')) note(pass + ': "Later that summer" shows no line about the photo'); await P(sel); await wait(400); }
    }
    await P('#tour-more > summary');
    const det = await page.evaluate(() => ({ notes: document.querySelectorAll('#tour-more > div > p').length - 1, links: [...document.querySelectorAll('#tour-more a')].map((a) => [a.textContent, a.getAttribute('href'), a.target]) }));
    R('story', n + ':details', 'Details and sources (' + det.notes + ' notes, ' + det.links.length + ' links)', where);
    for (const [words, href] of det.links) R('link', 'story-' + n + ':' + href, words, where + ' › Details and sources');
  }
  await P('#tour-close');

  // ---- Hills along the route -----------------------------------------------------------------------------------------------------------------
  trace('Hills along the route');
  await openGroup(1);
  await P('#trip');
  if (await until(() => shown(page, '.fp'), 8000)) {
    R('tool', 'trip', await $text(page, '#trip'), MAP + ' › Explore the trails');
    await wait(600);
    const l = await act.layers(page);
    if (l.drawings.track.on) R('overlay', 'track', null, MAP + ' › Hills along the route');
    if (l.markers.some((m) => /trip-marker/.test(m))) R('overlay', 'marker-trip', null, MAP + ' › Hills along the route');
    await toolParts(page, pass, 'trip', '.fp');
    const more = await page.$('.fp .fp-more');
    if (more) { await more.click(); await wait(300); await toolParts(page, pass, 'trip', '.fp'); }
    const jumps = await page.evaluate(() => [...document.querySelectorAll('.fp button')].filter((b) => /^[▲▼]/.test(b.textContent)).length);
    if (jumps) R('tool-part', 'trip:steepest', 'Steepest hills: ' + jumps + ' places to jump to', MAP + ' › Hills along the route › Key and facts');
    // Its two links are written when they are pressed; stop the page from leaving and read them.
    const hrefs = await page.evaluate(() => { const stay = (e) => e.preventDefault(); document.addEventListener('click', stay, true); const out = [...document.querySelectorAll('.fp .trip-links a')].map((a) => { a.click(); return [a.textContent, a.getAttribute('href')]; }); document.removeEventListener('click', stay, true); return out; });
    for (const [words, href] of hrefs) R('link', 'map:' + target(href, 'index.html'), words, MAP + ' › Hills along the route › See this place');
    await page.keyboard.press('Escape');
    await wait(300);
  } else note(pass + ': "Hills along the route" did not open');

  // ---- Satellite pictures, Where woods changed, Crop history ----------------------------------------------------------------------------------
  trace('Satellite pictures, Where woods changed, Crop history');
  const toolButtons = await page.evaluate(() => [...document.querySelectorAll('#years-tools > button:not([id]), #trails-tools > button:not([id]), #view-list button.extra:not([data-id])')].map((b, i) => { b.dataset.tool = i; return b.textContent; }));
  for (let i = 0; i < toolButtons.length; i++) {
    const label = toolButtons[i], before = await page.evaluate(() => [...document.body.children].length);
    await P('[data-tool="' + i + '"]');
    const cls = await until(() => page.evaluate(() => { const e = document.querySelector('body > .fs, body > .fc, body > .fk'); return e && e.getClientRects().length ? e.className.split(' ')[0] : null; }), 9000);
    const id = { fs: 'satellite', fc: 'change', fk: 'crops' }[cls];
    if (!id) { note(pass + ': the menu button "' + label + '" opened no panel this knows (' + before + ')'); continue; }
    R('tool', id, label, MAP + ' › ' + (await page.evaluate((k) => { const b = document.querySelector('[data-tool="' + k + '"]'); return b.closest('section') ? b.closest('section').getAttribute('aria-label') : b.closest('details').querySelector('summary').textContent; }, i)));
    await wait(700);
    await toolParts(page, pass, id, '.' + cls);
    if (id === 'satellite') await satellite(page, pass, R, legend, key, P);
    if (id === 'change') await woods(page, pass, R);
    if (id === 'crops') await cropsTool(page, pass, R, center);
    await page.keyboard.press('Escape');
    await wait(500);
    if (await shown(page, '.' + cls)) { note(pass + ': Escape did not close "' + label + '"'); await page.evaluate(() => window.farmMap && document.querySelector('.fs-back, .fc-back, .fk-solid').click()); }
  }

  // ---- Handing the view over to the other map ---------------------------------------------------------------------------------------------------
  trace('Handing the view over to the other map');
  await P('#view-list button[data-id=ground]');
  await page.focus('#slider');
  await page.keyboard.press('Home');
  await wait(300);
  await P('#view-list button[data-id=ground]');
  await P('#parcels');
  await P('#track');
  await wait(400);
  const href = await page.evaluate(() => { const a = document.getElementById('swap'); a.dispatchEvent(new Event('pointerdown')); return a.getAttribute('href'); });
  const q = new URLSearchParams(href.split('#')[1] || '');
  R('link', 'map:' + target(href.split('#')[0], 'index.html'), await $text(page, '#swap'), MAP + ' › menu');
  const other = await newPage(browser, href.replace(/^\.\//, 'index.html'));
  await mapReady(other);
  await wait(hills ? 600 : 2500);
  const got = await other.evaluate(() => ({ view: document.querySelector('#view-list button[aria-pressed=true]').dataset.id, parcels: document.getElementById('parcels').checked, track: document.getElementById('track').checked, hills: !!(window.farmMap.hills && window.farmMap.hills.on), c: window.farmMap.center() }));
  const here = await act.mapState(page), otherPic = await until(async () => (await act.layers(other)).picture, 6000);
  const W = 'index.html and maplibre.html; written by the button that swaps maps';
  if (q.get('view') === 'ground' && got.view === 'ground') R('link', 'address:map#view', 'Hand-over between the two maps: #view=ID opens that view', W);
  if (/^photo_|^naip_/.test(q.get('photo') || '') && otherPic === 'lidar_ground') {
    await other.evaluate(() => document.querySelector('#view-list button[data-id=photo]').click());
    if (await until(async () => (await act.layers(other)).picture === q.get('photo'), 6000)) R('link', 'address:map#photo', 'Hand-over between the two maps: #photo=ID opens that year’s photo', W);
  }
  if (q.get('at') && Math.abs(got.c.lat - here.lat) < 2e-4 && Math.abs(got.c.lon - here.lon) < 2e-4 && Math.abs(Math.log2(got.c.scale / here.scale)) < 0.1) R('link', 'address:map#at', 'Hand-over between the two maps: #at=LAT,LON,ZOOM opens that place', W);
  else note(pass + ': the hand-over place did not carry: ' + q.get('at') + ' gave ' + got.c.lat.toFixed(5) + ',' + got.c.lon.toFixed(5));
  if (q.has('parcels') && got.parcels) R('link', 'address:map#parcels', 'Hand-over between the two maps: #parcels switches the property lines on', W);
  if (q.has('route') && got.track) R('link', 'address:map#route', 'Hand-over between the two maps: #route switches the recorded route on', W);
  if (!hills && q.has('hills') && got.hills) R('link', 'address:map#hills', 'Hand-over between the two maps: #hills starts with the hills standing up', W);
  if (hills && q.has('hills')) note('hills: the link back to the flat map carries "hills"');
  await closePage(other);
  if (page.problems.length) note(pass + ': script errors on ' + file + ': ' + [...new Set(page.problems)].join(' | '));
  if (page.outside.size) note(pass + ': ' + file + ' asked for addresses outside the site, which were refused: ' + [...page.outside].sort().join(', '));
  await closePage(page);
}

/** Every control in a component's panel that can be seen now. Dates, years, fields and long lists are named by the parts that try them. */
async function toolParts(page, pass, tool, root) {
  const recs = await page.evaluate(records, root);
  for (const r of recs) {
    if (!r.visible) continue;
    const where = [MAP, { satellite: 'Satellite pictures', change: 'Where woods changed', crops: 'Crop history', trip: 'Hills along the route' }[tool], ...r.ctx.filter((c) => !/^(Hills along the route and trip replay)$/.test(c))].join(' › ');
    if (r.tag === 'a' && r.href != null) { if (!/trip-links/.test(r.cls) && tool !== 'trip') add(pass, 'link', 'map:' + target(r.href, 'index.html'), r.text, where); continue; }
    if (/fk-cell|fs-flip/.test(r.cls) || /^[▲▼]|^Mile \d/.test(r.plain)) continue;
    const name = r.tag === 'input' || r.tag === 'select' ? r.label : r.text.replace(/^[▶❚↺◀▲▼\s]+/, '');
    const id = slug(/^fc-view/.test(r.cls) && /photo$/.test(name) ? (recs.filter((x) => /^fc-view/.test(x.cls)).indexOf(r) ? 'later photo' : 'earlier photo') : name.replace(/^Key and facts.*$/, 'Key and facts'));
    if (id) add(pass, 'tool-part', tool + ':' + id, /^fc-view/.test(r.cls) && /photo$/.test(name) ? (id === 'later-photo' ? 'The later photo' : 'The earlier photo') : name.replace(/^Key and facts.*$/, 'Key and facts'), where);
  }
}

async function satellite(page, pass, R, legend, key, P) {
  const W = MAP + ' › Satellite pictures', lay = async () => (await act.layers(page)).picture;
  key('satellite', await legend());
  const walk = async (where) => {
    const n = await page.evaluate(() => +document.querySelector('.fs .fs-slider').max + 1);
    await page.focus('.fs .fs-slider');
    await page.keyboard.press('Home');
    for (let i = 0, last = null; i < n; i++) {
      if (i) await page.keyboard.press('ArrowRight');
      const id = await until(async () => { const p = await lay(); return p && p !== last && /^satellite-/.test(p) ? p : null; }, 6000);
      if (!id) { note(pass + ': satellite ' + where + ' stop ' + (i + 1) + ' put no new picture on the map'); continue; }
      last = id;
      R('tool-part', 'satellite:scene:' + id.slice(10), null, W + ' › ' + where);
    }
  };
  await walk('slider');
  const pills = await page.evaluate(() => [...document.querySelectorAll('.fs button.fs-pill:not(.fs-back):not(.fs-play)')].map((b, i) => { b.dataset.pill = i; return b.textContent; }));
  for (let i = 0; i < pills.length; i++) {
    await page.click('.fs [data-pill="' + i + '"]');
    await wait(900);
    await toolParts(page, pass, 'satellite', '.fs');
    const selects = await page.evaluate(() => [...document.querySelectorAll('.fs select')].filter((s) => s.getClientRects().length).map((s) => [...s.options].map((o) => [o.value, o.textContent])));
    // A pair is shown one picture at a time: two buttons flip between them.
    const flips = await page.evaluate(() => [...document.querySelectorAll('.fs .fs-flip')].filter((b) => b.getClientRects().length).map((b, k) => { b.dataset.flip = k; return b.textContent.trim(); }));
    const pair = [];
    for (let k = 0; k < flips.length; k++) { await page.click('.fs [data-flip="' + k + '"]'); pair.push(await until(async () => { const p = await lay(); return /^satellite-/.test(p || '') && !pair.includes(p) ? p : null; }, 5000)); }
    if (/winter/i.test(pills[i])) await walk('Winter views');
    else if (selects.length === 2) {
      for (const [value, label] of selects[0]) R('tool-part', 'satellite:scene:' + value, label, W + ' › Compare two dates');
      if (pair.length === 2 && pair.every(Boolean)) R('tool-part', 'satellite:flip', 'Compare two dates: two buttons flip the map between the pictures', W + ' › Compare two dates');
      else note(pass + ': "Compare two dates" did not put its two pictures on the map in turn');
    } else if (pair.length === 2 && pair.every(Boolean)) {
      const c = await page.evaluate(async () => (await (await fetch('data/satellite/satellite.json')).json()).comparisons);
      const hit = c.find((x) => 'satellite-' + x.dates[0] === pair[0] && 'satellite-' + x.dates[1] === pair[1]);
      if (hit) R('tool-part', 'satellite:comparison:' + hit.id, pills[i], W); else note(pass + ': the satellite button "' + pills[i] + '" showed ' + pair.join(' and ') + ', which is not a comparison in the data');
    } else note(pass + ': the satellite button "' + pills[i] + '" showed nothing this knows');
    await page.click('.fs [data-pill="' + i + '"]');
    await wait(500);
  }
}

async function woods(page, pass, R) {
  const W = MAP + ' › Where woods changed';
  const l = await act.layers(page);
  if (l.images.length) R('overlay', 'image-change-cells', null, W);
  for (const s of await page.$$('.fc details:not([open]) > summary')) { await s.click(); await wait(150); }
  await toolParts(page, pass, 'change', '.fc');
  const dates = await page.evaluate(() => { const s = [...document.querySelectorAll('.fc select')]; return { options: [...s[0].options].map((o) => [o.value, o.textContent]), now: s.map((x) => x.value) }; });
  for (const [value, label] of dates.options) R('tool-part', 'change:date:' + value, label, W + ' › Pick two dates');
  R('tool-part', 'change:default', 'Opens on ' + dates.now.map((v) => dates.options.find((o) => o[0] === v)[1].replace(/ \(.*/, '')).join(' to '), W);
  const said = () => page.evaluate(() => document.querySelector('.fc').innerText.replace(/\s+/g, ' ').slice(0, 400));
  for (let a = 0; a < dates.options.length; a++) for (let b = a + 1; b < dates.options.length; b++) {
    // Move the later date out of the way first: a choice that would cross the other is switched off.
    await page.evaluate(([x, y]) => { const s = [...document.querySelectorAll('.fc select')], set = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }; set(s[1], s[1].options[s[1].options.length - 1].value); set(s[0], x); set(s[1], y); }, [dates.options[a][0], dates.options[b][0]]);
    const ok = await until(async () => { const v = await page.evaluate(() => [...document.querySelectorAll('.fc select')].map((s) => s.value)); return v[0] === dates.options[a][0] && v[1] === dates.options[b][0] && /acres/.test(await said()); }, 3000);
    if (ok) R('tool-part', 'change:pair:' + dates.options[a][0] + '|' + dates.options[b][0], dates.options[a][0] + ' to ' + dates.options[b][0], W + ' › Pick two dates'); else note(pass + ': the pair ' + dates.options[a][0] + ' to ' + dates.options[b][0] + ' could not be chosen');
  }
  // A tap on the map tells that spot's history and marks it.
  const [x, y] = await page.evaluate(() => { const q = window.farmMap.point([43.2478, -91.6702]); return [q.x, q.y]; });
  await page.mouse.click(x, y);
  await wait(700);
  if ((await act.layers(page)).markers.some((m) => /trip-marker/.test(m))) { R('overlay', 'marker-change', null, W + ' › When did it change?'); R('tool-part', 'change:tap', 'Tap any spot on the map to read its history', W + ' › When did it change?'); }
}

async function cropsTool(page, pass, R, center) {
  const W = MAP + ' › Crop history';
  if ((await act.layers(page)).images.length) R('overlay', 'image-crops-fields', null, W);
  const n = await page.evaluate(() => +document.querySelector('.fk .fk-slider').max + 1);
  await page.focus('.fk .fk-slider');
  await page.keyboard.press('Home');
  for (let i = 0; i < n; i++) {
    if (i) await page.keyboard.press('ArrowRight');
    await wait(60);
    const year = await page.evaluate(() => { const s = document.querySelector('.fk .fk-slider'); return (s.getAttribute('aria-valuetext') || '').match(/\d{4}/) ? s.getAttribute('aria-valuetext').match(/\d{4}/)[0] : (document.querySelector('.fk output') || {}).textContent; });
    if (/^\d{4}$/.test(year || '')) R('tool-part', 'crops:year:' + year, 'Crop map of ' + year, W + ' › Year of the crop map'); else note(pass + ': crop year stop ' + (i + 1) + ' has no year to read');
  }
  const fields = await page.evaluate(() => [...document.querySelector('.fk select').options].map((o) => [o.value, o.textContent]));
  for (const [value, label] of fields) {
    await page.selectOption('.fk select', value);
    await wait(120);
    const ok = value ? await page.evaluate((v) => { const a = document.querySelector('.fk .fk-print'); return !!a && a.getClientRects().length > 0 && new RegExp('[?&]field=' + v + '$').test(a.getAttribute('href')); }, value) : true;
    if (ok) R('tool-part', 'crops:field:' + (value || 'whole'), 'Show: ' + label, W + ' › Show'); else note(pass + ': Field ' + value + ' in Crop history has no print link');
  }
  await page.selectOption('.fk select', fields[1][0]);
  await wait(400);
  await toolParts(page, pass, 'crops', '.fk');
  const print = await page.evaluate(() => { const a = document.querySelector('.fk .fk-print'); return a && a.getClientRects().length ? [a.textContent, a.getAttribute('href')] : null; });
  if (print) R('link', 'map:' + target(print[1], 'index.html'), print[0], W + ' › a field');
  const cells = await page.evaluate(() => [...document.querySelectorAll('.fk .fk-cell')].filter((b) => b.getClientRects().length).length);
  if (cells) R('tool-part', 'crops:strip', 'The chosen field year by year: ' + cells + ' squares that set the year', W + ' › a field');
  await page.selectOption('.fk select', '');
  await wait(300);
  // A tap on a field chooses it.
  const spot = await page.evaluate(async () => { const d = await (await fetch('data/crops/crops.json')).json(), f = d.fields.features[0], b = f.properties.bounds, ring = (f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates[0])[0]; return [ring.reduce((s, p) => s + p[1], 0) / ring.length, ring.reduce((s, p) => s + p[0], 0) / ring.length, f.properties.field, b]; });
  const [x, y] = await center([spot[0], spot[1]], 16);
  await page.mouse.click(x, y);
  if (await until(() => page.evaluate(() => document.querySelector('.fk select').value !== ''), 3000)) R('tool-part', 'crops:tap', 'Tap a field on the map to see its own history', W);
  else note(pass + ': a tap on a field in Crop history chose nothing');
  for (const s of await page.$$('.fk details:not([open]) > summary')) { await s.click(); await wait(100); }
  await toolParts(page, pass, 'crops', '.fk');
}

// ---- Messages: each one made to happen ---------------------------------------------------------------------------------------------------------
async function messages(browser) {
  const R = (id, words, where) => add('flat', 'message', id, first(words, 14), where);
  const abort = (glob) => [glob, (r) => r.abort()];
  const trouble = (page) => until(async () => { const t = await $text(page, '#trouble-text'); return t && await shown(page, '#again') ? t : ''; }, 9000);
  const W = MAP + ' › a message with “Try again”';
  const tries = [
    ['parcels', '**/data/parcels.geojson*', async (p) => p.evaluate(() => document.getElementById('parcels').click())],
    ['sinks', '**/data/sinkholes.geojson*', async (p) => p.evaluate(() => document.getElementById('sinks').click())],
    ['tornado', '**/data/tornado.geojson*', async (p) => p.evaluate(() => document.getElementById('tornado').click())],
    ['water', '**/data/flow.json*', async (p) => p.evaluate(() => document.querySelector('#view-list button[data-id=water]').click())],
    ['soils', '**/data/soils.geojson*', async (p) => p.evaluate(() => document.querySelector('#view-list button[data-id=soil]').click())],
    ['cover', '**/data/landcover.json*', async (p) => p.evaluate(() => document.querySelector('#view-list button[data-id=soil]').click())],
    ['trip', '**/data/profile.json*', async (p) => p.evaluate(() => document.getElementById('trip').click())],
    ['space', '**/data/satellite/satellite.json*', async (p) => { await p.evaluate(() => document.getElementById('storms-start').click()); await wait(400); await p.evaluate(() => document.querySelector('#tour-offers button[data-id=satellite]').click()); }],
    ['tool-satellite', '**/satellite.js*', async (p) => p.evaluate(() => [...document.querySelectorAll('#years-tools button')].find((b) => /Satellite/.test(b.textContent)).click())],
    ['tool-change', '**/data/change/change.json*', async (p) => p.evaluate(() => [...document.querySelectorAll('#years-tools button')].find((b) => /woods/.test(b.textContent)).click())],
    ['tool-crops', '**/data/crops/crops.json*', async (p) => p.evaluate(() => [...document.querySelectorAll('#view-list button')].find((b) => /Crop/.test(b.textContent)).click())],
    ['route', '**/data/route.json*', async () => {}],
  ];
  for (const [key, glob, go] of tries) {
    const page = await newPage(browser, 'index.html', { routes: [abort(glob)] });
    await mapReady(page);
    await go(page);
    const said = await trouble(page);
    if (said && key === 'parcels') take('flat', await page.evaluate(records, '#messages'), 'map');
    if (said) R('did-not-load:' + key, said, W); else note('messages: blocking ' + glob + ' and asking for it showed no message with "Try again"');
    await closePage(page);
  }
  let page = await newPage(browser, 'index.html', { routes: [abort('**/tiles/naip_2021_nc/**')] });
  await mapReady(page);
  await page.evaluate(() => { const s = document.getElementById('slider'), i = [...Array(+s.max + 1).keys()].find((k) => { s.value = k; s.dispatchEvent(new Event('input', { bubbles: true })); return document.getElementById('year').textContent === '2021'; }); return i; });
  let said = await trouble(page);
  if (said) R('tiles-down', said, MAP); else note('messages: missing tiles showed no message');
  await closePage(page);

  page = await newPage(browser, 'index.html', { routes: [['**/data/parcels.geojson*', async (r) => { await wait(1500); r.continue().catch(() => {}); }]] });
  await mapReady(page);
  await page.evaluate(() => document.getElementById('parcels').click());
  said = await until(() => $text(page, '#busy'), 3000);
  if (said) R('busy', said, MAP); else note('messages: a slow file showed no "Loading" line');
  await closePage(page);

  page = await newPage(browser, 'index.html', { routes: [abort('**/tiles/layers.json*')] });
  said = await until(async () => { const t = await $text(page, '#status'); return /did not load/.test(t) ? t : ''; }, 9000);
  if (said && /Try again/.test(said)) R('no-start', said.replace(/ ?Try again$/, ''), MAP); else note('messages: without tiles/layers.json the menu did not say the map had failed');
  await closePage(page);

  // Scripts that never arrive: the small script at the top of each page offers to reload.
  for (const [file, glob] of [['index.html', '**/ui.js*'], ['maplibre.html', '**/maplibre.js*'], ['traces.html', '**/traces.js*'], ['fields.html', '**/fields.js*'], ['3d.html', '**/view3d.js*'], ['ribbon.html', '**/ribbon/ribbon.js*']]) {
    page = await newPage(browser, file, { routes: [abort(glob)] });
    said = await until(() => $text(page, 'body > div[role=alert]'), 5000);
    if (/did not finish loading/.test(said)) add('page', 'message', 'reload:' + file, 'The page did not finish loading. Reload the page', file); else note('messages: ' + file + ' without ' + glob.replace(/\*/g, '') + ' did not offer to reload');
    await closePage(page);
  }

  // Where I am.
  const hereNote = (p) => until(() => $text(p, '#here-note'), 6000);
  const ask = async (more, want, id) => {
    const p = await newPage(browser, 'index.html', more);
    await mapReady(p);
    await p.evaluate(() => document.getElementById('here').click());
    const first_ = await $text(p, '#here-note'), t = await until(async () => { const x = await $text(p, '#here-note'); return want.test(x) ? x : ''; }, 8000);
    if (/Finding you/.test(first_)) add('flat', 'message', 'here:finding', first_, MAP + ' › Where I am');
    if (t) add('flat', 'message', 'here:' + id, first(t.replace(/\d[\d,.]*/g, 'N'), 14), MAP + ' › Where I am'); else note('messages: "Where I am" did not say what was expected for "' + id + '": ' + (await hereNote(p)));
    return p;
  };
  await closePage(await ask({}, /turned off/, 'denied'));
  await closePage(await ask({ init: () => { Object.defineProperty(Navigator.prototype, 'geolocation', { get: () => undefined }); } }, /cannot tell/, 'none'));
  const farmAt = { latitude: 43.2437, longitude: -91.6671 };
  page = await ask({ context: { permissions: ['geolocation'], geolocation: { ...farmAt, accuracy: 9 } } }, /blue dot is you/, 'dot');
  const l = await act.layers(page);
  if (l.markers.some((m) => /here-dot/.test(m))) add('flat', 'overlay', 'marker-here', null, MAP + ' › Where I am');
  if (l.drawings.ring.on) add('flat', 'overlay', 'ring', null, MAP + ' › Where I am');
  await closePage(page);
  await closePage(await ask({ context: { permissions: ['geolocation'], geolocation: { ...farmAt, accuracy: 90 } } }, /rough right now/, 'rough'));
  await closePage(await ask({ context: { permissions: ['geolocation'], geolocation: { latitude: 44.5, longitude: -93, accuracy: 20 } } }, /miles from the farm/, 'away'));

  // The map with hills on a device that cannot draw it, and one whose graphics stop.
  page = await newPage(browser, 'maplibre.html', { init: () => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : real.call(this, kind, ...more); }; } });
  said = await until(async () => { const t = await $text(page, '#status'); return /cannot show/.test(t) ? t : ''; }, 12000);
  if (said) { add('hills', 'message', 'no-hills', first(said.replace(/ ?Open the flat map$/, ''), 14), 'maplibre.html'); if (/Open the flat map/.test(said)) add('hills', 'link', 'map:index.html', 'Open the flat map', MAP + ' › when the hills cannot be shown'); }
  else note('messages: without WebGL the map with hills did not say so');
  await closePage(page);
  page = await newPage(browser, 'maplibre.html');
  await mapReady(page);
  await page.evaluate(() => { const c = window.farmMap.map.getCanvas(), gl = c.getContext('webgl2') || c.getContext('webgl'), x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); else c.dispatchEvent(new Event('webglcontextlost')); });
  said = await until(async () => { const t = await $text(page, '#trouble-text'); return /stopped/.test(t) ? t : ''; }, 5000);
  if (said) add('hills', 'message', 'hills-lost', first(said, 14), 'maplibre.html'); else note('messages: losing the graphics on the map with hills showed no message (it may come back too quickly to tell here)');
  await closePage(page);
  // An old map that sits off.
  page = await newPage(browser, 'index.html');
  await mapReady(page);
  await page.evaluate(() => document.querySelector('#view-list button[data-id=map1906]').click());
  said = await until(() => $text(page, '#caution'), 3000);
  if (/map may be shifted/.test(said)) R('shifted-map', said, MAP);
  await closePage(page);
}

// ---- The other pages --------------------------------------------------------------------------------------------------------------------------------
async function otherPages(browser, st) {
  const R = (kind, id, name, where) => add('page', kind, id, name, where);
  const snapOf = async (page, file, root) => take('page', await page.evaluate(records, root || null), file);
  const sorry = (file, words) => R('message', file + ':' + slug(first(words, 6)), first(words, 14), file);
  const abort = (glob) => [glob, (r) => r.abort()];
  const end = async (page, file) => { if (page.problems.length) note('page: script errors on ' + file + ': ' + [...new Set(page.problems)].join(' | ')); if (page.outside.size) note('page: ' + file + ' asked for addresses outside the site: ' + [...page.outside].join(', ')); await closePage(page); };

  // ---- traces.html ----
  trace('traces.html');
  let file = 'traces.html', page = await newPage(browser, file, { context: { permissions: ['geolocation'], geolocation: { latitude: 43.2437, longitude: -91.6671, accuracy: 9 } } });
  await page.waitForSelector('#list li button', { timeout: 20000 });
  await wait(800);
  R('page', file, null, file);
  await snapOf(page, file);
  const looksNow = () => page.evaluate(() => [...document.querySelectorAll('#looks button')].map((b) => b.textContent).join(', '));
  R('page-part', file + ':looks-home', 'Pictures on the map: ' + await looksNow(), file + ' › Choose the picture on the map');
  for (const b of await page.$$('#looks button')) { await b.click(); await wait(250); }
  const marks = await page.evaluate(() => document.querySelectorAll('#map .spot').length);
  R('page-part', file + ':markers', marks + ' numbered markers on the map', file + ' › map');
  if (await shown(page, '.leaflet-control-zoom-in')) R('page-part', file + ':zoom', 'Zoom in and Zoom out', file + ' › map');
  const levels = await page.evaluate(() => [...document.querySelectorAll('#home .levels dt')].map((d) => d.textContent.trim()));
  R('page-part', file + ':levels', 'How sure are we? ' + levels.join(', '), file);
  await page.click('#lines > summary');
  await snapOf(page, file);
  await page.click('#here');
  const hereSaid = await until(async () => { const t = await $text(page, '#here-note'); return /blue dot|rough/.test(t) ? t : ''; }, 6000);
  if (hereSaid) await snapOf(page, file);
  await page.click('#here');
  const list = await page.evaluate(() => [...document.querySelectorAll('#list li button')].map((b) => b.querySelector('.num').textContent));
  for (let i = 0; i < list.length; i++) {
    await page.click('#list li:nth-child(' + (i + 1) + ') button');
    await wait(350);
    const d = await page.evaluate(() => ({ name: document.getElementById('name').textContent, kind: document.getElementById('kind').textContent, level: document.getElementById('level').textContent.trim(), hash: location.hash,
      pictures: document.querySelectorAll('#pictures img').length, evidence: document.querySelectorAll('#evidence li').length, dates: document.querySelectorAll('#dates dt').length, count: document.getElementById('count').textContent }));
    const n = list[i];
    if (d.hash !== '#' + n) note('page: opening discovery ' + n + ' left the address at ' + d.hash);
    R('page-part', file + ':discovery:' + n, n + '. ' + d.name + ' (' + d.kind + ', ' + d.level + ')', file + ' › All the discoveries');
    R('page-part', file + ':discovery:' + n + ':looks', 'Pictures on the map: ' + await looksNow(), file + ' › discovery ' + n);
    R('page-part', file + ':discovery:' + n + ':see-it', d.pictures + ' pictures under “See it”, ' + d.evidence + ' points under “What shows it”, ' + d.dates + ' dates under “When”', file + ' › discovery ' + n);
    for (const b of await page.$$('#looks button')) { await b.click(); await wait(200); }
    await page.evaluate(() => { for (const img of document.querySelectorAll('#pictures img')) img.loading = 'eager'; });
    if (i === 0) await snapOf(page, file);
    await page.click('#all');
    await wait(200);
  }
  if (list.length) R('link', file + ':traces.html#N', 'a discovery by its number', file);
  // The tour: every stop, then the last page.
  await page.click('#tour');
  await wait(300);
  await snapOf(page, file);
  for (let i = 0; i < list.length + 1 && !await shown(page, '#done'); i++) { await page.click('#next'); await wait(250); }
  if (await shown(page, '#done')) await snapOf(page, file); else note('page: the tour of the discoveries did not reach its last page');
  await page.click('#again');
  await end(page, file);
  page = await newPage(browser, 'traces.html#5');
  await page.waitForSelector('#list li button', { timeout: 20000 });
  await wait(400);
  if (/^5 of/.test(await $text(page, '#count'))) R('link', 'address:traces.html#N', 'traces.html#N opens discovery N', file); else note('page: traces.html#5 did not open discovery 5');
  await end(page, file);
  page = await newPage(browser, file, { routes: [abort('**/data/traces.json*')] });
  let said = await until(() => $text(page, '#list'), 6000);
  if (/did not load/.test(said)) sorry(file, said); else note('page: traces.html without its data said nothing');
  await end(page, file);
  page = await newPage(browser, file);
  await page.waitForSelector('#list li button', { timeout: 20000 });
  await page.click('#here');
  said = await until(async () => { const t = await $text(page, '#here-note'); return /turned off/.test(t) ? t : ''; }, 6000);
  if (said) sorry(file, said);
  await end(page, file);

  // ---- fields.html ----
  trace('fields.html');
  file = 'fields.html';
  page = await newPage(browser, file);
  await page.waitForSelector('#cards .card', { timeout: 30000 });
  await until(() => page.evaluate(() => !document.getElementById('print').disabled), 40000);
  R('page', file, null, file);
  await snapOf(page, file);
  const cards = await page.evaluate(() => ({ n: document.querySelectorAll('#cards .card').length, options: [...document.getElementById('pick').options].map((o) => [o.value, o.textContent]) }));
  R('page-part', file + ':all', cards.options[0][1] + ' (' + cards.n + ' record cards)', file + ' › Show');
  await end(page, file);
  for (const [value] of cards.options.slice(1)) {
    page = await newPage(browser, file + '?field=' + value);
    await page.waitForSelector('#cards .card', { timeout: 30000 });
    const one = await page.evaluate(() => ({ n: document.querySelectorAll('#cards .card').length, title: (document.querySelector('#cards .card h2') || {}).textContent, picked: document.getElementById('pick').value }));
    if (one.n === 1 && one.picked === value) R('page-part', file + ':field:' + value, 'Field ' + value + ' record card', file + ' › Show'); else note('page: fields.html?field=' + value + ' showed ' + one.n + ' cards');
    if (value === cards.options[1][0]) {
      R('link', 'address:fields.html?field=N', 'fields.html?field=N shows one field’s record', file);
      await page.selectOption('#pick', cards.options[2][0]);
      await page.waitForURL(/field=/, { timeout: 5000 }).catch(() => {});
      if (new URL(page.url()).searchParams.get('field') === cards.options[2][0]) R('link', file + ':fields.html?field=N', 'Show: Field N', file + ' › top bar › Show');
    }
    await closePage(page);
  }
  page = await newPage(browser, file, { routes: [abort('**/data/crops/crops.json*')] });
  said = await until(async () => { const t = await $text(page, '#state'); return /did not load/.test(t) ? t : ''; }, 6000);
  if (said) sorry(file, said); else note('page: fields.html without its data said nothing');
  await end(page, file);
  page = await newPage(browser, file + '?field=' + cards.options[1][0], { routes: [abort('**/tiles/naip_2023_nc/**')] });
  said = await until(async () => { const t = await $text(page, '#state'); return /did not load/.test(t) ? t : ''; }, 20000);
  if (said) sorry(file, said); else note('page: fields.html without its photo tiles said nothing');
  await end(page, file);

  // ---- 3d.html ----
  trace('3d.html');
  file = '3d.html';
  page = await newPage(browser, file);
  await until(() => page.evaluate(() => document.getElementById('loading').hidden && document.querySelectorAll('#drapes button').length > 0), 60000);
  await until(() => shown(page, '#fly'), 20000);
  await wait(1500);
  R('page', file, null, file);
  await snapOf(page, file);
  const look = async () => (await page.screenshot({ clip: { x: 700, y: 200, width: 900, height: 600 } })).toString('base64');
  for (const [id, label] of await page.evaluate(() => [...document.querySelectorAll('#drapes button')].map((b) => [b.dataset.id, b.textContent]))) {
    await page.click('#drapes button[data-id="' + id + '"]');
    await until(() => page.evaluate(() => document.getElementById('busy').hidden), 20000);
    await wait(500);
    if (await page.evaluate((i) => document.querySelector('#drapes button[data-id="' + i + '"]').getAttribute('aria-pressed'), id) === 'true') R('page-part', file + ':drape:' + id, 'Show: ' + label, file + ' › Picture on the land');
  }
  const creditText = await $text(page, '#credit');
  if (creditText) R('page-part', file + ':credit', first(creditText, 12), file + ' › menu');
  await page.focus('#scene');
  let a = await look();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Equal');
  await wait(900);
  let b = await look();
  await page.keyboard.press('Home');
  if (a !== b) R('page-part', file + ':keyboard', 'Keyboard: arrows turn and tilt, plus and minus zoom, Home shows the entire farm', file + ' › the model');
  await page.click('#fly');
  if (await until(() => shown(page, '#flight'), 5000)) {
    await wait(500);
    await snapOf(page, file);
    const href = await page.evaluate(() => document.getElementById('flight-ribbon').getAttribute('href'));
    R('link', file + ':' + target(href, file), await $text(page, '#flight-ribbon'), file + ' › Fly along the trails');
    await page.keyboard.press('Escape');
    await wait(300);
    if (!await shown(page, '#flight')) R('page-part', file + ':escape', 'Keyboard: Escape stops the flight', file + ' › Fly along the trails');
  } else note('page: the flight on 3d.html did not start');
  await end(page, file);
  for (const [hash, id] of [['#fly', '3d.html#fly'], ['#fly=3.2', '3d.html#fly=N']]) {
    page = await newPage(browser, file + hash);
    const ok = await until(async () => (await shown(page, '#flight')) && /^Mile /.test(await $text(page, '#flight-text')), 60000);
    const t = await $text(page, '#flight-text');
    if (ok && (hash === '#fly' || /^Mile 3\.[1-4]/.test(t))) R('link', 'address:' + id, id + (hash === '#fly' ? ' starts the flight along the trails' : ' starts the flight at that mile'), file); else note('page: ' + file + hash + ' did not start the flight there (' + t + ')');
    await end(page, file);
  }
  page = await newPage(browser, file, { routes: [abort('**/3d/scene.json*')] });
  said = await until(async () => { const t = await $text(page, '#loading'); return /did not load/.test(t) ? t : ''; }, 9000);
  if (said) sorry(file, said.replace(/ ?Try again$/, '')); else note('page: 3d.html without its data said nothing');
  await end(page, file);
  page = await newPage(browser, file, { routes: [abort('**/3d/ground.png*')] });
  await until(() => page.evaluate(() => document.getElementById('loading').hidden), 60000);
  await page.evaluate(() => { const t = document.getElementById('trees'); if (t.checked) t.click(); });
  said = await until(async () => { const t = await $text(page, '#note'); return /did not load/.test(t) ? t : ''; }, 20000);
  if (said) sorry(file, said); else note('page: 3d.html without 3d/ground.png said nothing when the trees were switched off (' + await $text(page, '#note') + ')');
  await end(page, file);
  page = await newPage(browser, file, { init: () => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : real.call(this, kind, ...more); }; } });
  said = await until(async () => { const t = await $text(page, '#loading'); return /cannot show/.test(t) ? t : ''; }, 9000);
  if (said) { sorry(file, said.replace(/ ?Open the flat map$/, '')); if (/Open the flat map/.test(said)) R('link', file + ':index.html', 'Open the flat map', file + ' › when the model cannot be shown'); } else note('page: 3d.html without WebGL said nothing');
  await end(page, file);

  // ---- ribbon.html ----
  trace('ribbon.html');
  file = 'ribbon.html';
  page = await newPage(browser, file);
  await page.waitForSelector('#strip img', { timeout: 30000 });
  await wait(800);
  R('page', file, null, file);
  await snapOf(page, file);
  await page.click('body > details > summary');
  await snapOf(page, file);
  const rib = await page.evaluate(() => ({ strips: document.querySelectorAll('#strip img').length, notes: document.querySelectorAll('#notes p').length, credit: document.getElementById('credit').textContent }));
  R('page-part', file + ':strips', rib.strips + ' strips of photo with ground and tree heights below', file);
  R('page-part', file + ':notes', 'How to read it: ' + rib.notes + ' notes', file + ' › How to read it');
  R('page-part', file + ':credit', first(rib.credit, 12), file);
  await page.evaluate(() => { for (const img of document.querySelectorAll('#strip img')) img.loading = 'eager'; });
  const mile = () => $text(page, '#mile');
  const m0 = await mile();
  await page.focus('#scroll');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await wait(700);
  if (await mile() !== m0) R('page-part', file + ':keyboard', 'Keyboard: arrow keys move along the trail', file);
  await page.click('#on');
  await wait(700);
  const fly = await page.evaluate(() => document.getElementById('fly').getAttribute('href'));
  R('link', file + ':' + target(fly, file), await $text(page, '#fly'), file + ' › top bar');
  await page.evaluate(() => { const s = document.getElementById('scroll'); s.scrollLeft = s.scrollWidth; });
  await wait(1500);
  await end(page, file);
  page = await newPage(browser, file + '#mile=3.2');
  await page.waitForSelector('#strip img', { timeout: 30000 });
  if (await until(async () => /^Mile 3\.[12]/.test(await mile.call(null).catch(() => '')) || /^Mile 3\.[12]/.test(await $text(page, '#mile')), 6000)) R('link', 'address:ribbon.html#mile=N', 'ribbon.html#mile=N opens the trail at that mile', file); else note('page: ribbon.html#mile=3.2 opened at ' + await $text(page, '#mile'));
  await end(page, file);
  page = await newPage(browser, file, { routes: [abort('**/ribbon/ribbon.json*')] });
  said = await until(async () => { const t = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); const m = /[^.]*did not load\.[^.]*\./.exec(t); return m ? m[0].trim() : ''; }, 6000);
  if (said) sorry(file, said); else note('page: ribbon.html without its data said nothing');
  await end(page, file);

  // ---- poster.html ----
  trace('poster.html');
  file = 'poster.html';
  page = await newPage(browser, file, { init: () => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; } });
  await page.waitForSelector('.sheet img.main', { timeout: 20000 });
  await wait(600);
  R('page', file, null, file);
  await snapOf(page, file);
  const poster = await page.evaluate(() => ({ imgs: [...document.querySelectorAll('.sheet img')].filter((i) => i.complete && i.naturalWidth > 0).length, caps: [...document.querySelectorAll('.sheet figcaption')].map((f) => f.textContent.trim()) }));
  R('page-part', file + ':pictures', poster.imgs + ' pictures: the farm in 2023, ' + poster.caps.join(', '), file);
  await page.click('#print');
  if (await until(() => page.evaluate(() => window.__printed > 0 && /farm\.jpg/.test(document.querySelector('.sheet img.main').src)), 30000)) R('page-part', file + ':full-photo', 'The full photo, fetched only for printing', file + ' › Print this page');
  else note('page: "Print this page" on poster.html did not fetch the full photo and print');
  await end(page, file);
  page = await newPage(browser, file, { routes: [abort('**/poster/farm.jpg*')], init: () => { window.print = () => {}; } });
  await page.click('#print');
  said = await until(async () => { const t = await $text(page, '#wait'); return /did not load/.test(t) ? t : ''; }, 9000);
  if (said) sorry(file, said); else note('page: poster.html without the full photo said nothing');
  await end(page, file);

  // Every file offered for download is really served.
  for (const it of [...items.values()].filter((x) => x.kind === 'download')) {
    const r = await fetch(new URL(it.id.slice(9), base), { method: 'HEAD' }).catch(() => null);
    if (r && r.ok && +r.headers.get('content-length') > 1000) it.passes.add('served'); else note('page: the download ' + it.id.slice(9) + ' is not served');
  }
}

// ==== Putting the two together ===================================================================================================================
(async () => {
  const started = Date.now();
  let st = null;
  if (!opt.runtime) st = await sources();
  if (!opt.static) {
    const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
      // A part that stops is said in the notes and the rest goes on: what it had met by then is kept.
      const run = async (name, fn) => { if (!part(name)) return; trace('PART ' + name); try { await fn(); } catch (e) { note('STOPPED: the part "' + name + '" did not finish: ' + String(e.message || e).split('\n')[0]); process.exitCode = 3; } };
      await run('flat', () => mainMap(browser, 'index.html', 'flat'));
      await run('hills', () => mainMap(browser, 'maplibre.html', 'hills'));
      await run('messages', () => messages(browser));
      await run('pages', () => otherPages(browser, st));
    } finally { await browser.close(); }
    for (const [f, e] of Object.entries(seenData)) { const it = add('page', 'data', f, null, null); for (const p of e.pages) it.places.add('r:' + p); it.files = e.files.size; }
  }

  // A component builds its panel in script, so the sources have no markup to read. A control met in the panel counts as found in the sources
  // when every word of its name is written in the component's script or data.
  if (st) {
    const HAY = { satellite: ['satellite.js', st.sat], change: ['change.js', st.change], crops: ['crops.js', st.crops], trip: ['profile.js', st.prof] };
    for (const it of items.values()) {
      if (it.kind !== 'tool-part' || it.passes.has('static') || !it.names.runtime) continue;
      const [file, data] = HAY[it.id.split(':')[1]] || [], hay = ((st.src[file] || '') + ' ' + JSON.stringify(data || '') + ' ' + st.src['ui.js']).toLowerCase();
      const words = it.names.runtime.toLowerCase().match(/[a-z]{3,}/g) || [];
      if (file && words.length && words.every((w) => hay.includes(w))) it.passes.add('static');
    }
  }
  const HILLS_ONLY = /^(control:(hills|compass|exaggerate)|message:(no-hills|hills-lost)|link:address:map#hills$|data:tiles\/terrain)/, FLAT_ONLY = /^control:north$/;
  const out = [];
  for (const it of items.values()) {
    const stat = it.passes.has('static'), run = ['flat', 'hills', 'page'].some((p) => it.passes.has(p));
    const places = (side) => [...it.places].filter((p) => p.startsWith(side)).map((p) => p.slice(2)).sort();
    let where;
    if (it.kind === 'data') {
      const s = places('s:'), r = places('r:');
      where = 'read by ' + [...new Set([...s, ...r])].sort().join(', ');
      if (stat && run && !opt.only) { const miss = s.filter((p) => !r.includes(p)), extra = r.filter((p) => !s.includes(p)); if (miss.length) note('data: ' + it.id.slice(5) + ' is named in the scripts of ' + miss.join(', ') + ' but was not asked for there'); if (extra.length) note('data: ' + it.id.slice(5) + ' was asked for by ' + extra.join(', ') + ', which the scripts do not show'); }
      const want = /^(\d+) /.exec(it.names.static || '');
      if (want && run && it.files < +want[1]) note('data: ' + it.id.slice(5) + ': ' + it.files + ' of ' + want[1] + ' files were asked for');
    } else where = (places('s:').length ? places('s:') : places('r:')).join('; ');
    const sName = it.names.static, rName = it.names.runtime, bare = !sName || sName === it.id.split(':').pop();
    if (sName && rName && !bare && sName !== rName && it.kind !== 'data' && it.kind !== 'download') note('name: ' + it.id + ' is "' + sName + '" in the sources and "' + rName + '" on the page');
    if (run && !opt.runtime && !opt.static && it.kind !== 'data' && !/^(message|download|page)/.test(it.kind) && !HILLS_ONLY.test(it.id) && !FLAT_ONLY.test(it.id) && part('flat') && part('hills') && (it.passes.has('flat') !== it.passes.has('hills')) && !it.passes.has('page')) {
      note('one map only: ' + it.id + ' was met on the ' + (it.passes.has('flat') ? 'flat map' : 'map with hills') + ' but not on the other');
    }
    out.push({ id: it.id, kind: it.kind, name: (bare ? rName || sName : sName) || it.id.replace(/^[\w-]+:/, ''), where, seen: stat && run ? 'static+runtime' : stat ? 'static' : 'runtime' });
  }
  out.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  const full = !opt.static && !opt.runtime && !ONLY;
  if (full || opt.out) fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');

  console.log((full || opt.out ? 'Wrote ' + path.relative(process.cwd(), OUT) + ': ' : 'Not written (a partial run): ') + out.length + ' items in ' + Math.round((Date.now() - started) / 1000) + ' s');
  console.log('kind          items  both  static only  runtime only');
  for (const k of KINDS) { const of_ = out.filter((x) => x.kind === k), n = (s) => String(of_.filter((x) => x.seen === s).length); console.log(k.padEnd(13) + String(of_.length).padStart(6) + n('static+runtime').padStart(6) + n('static').padStart(13) + n('runtime').padStart(14)); }
  for (const [seen, title] of [['static', 'In the sources but not met on the running pages'], ['runtime', 'Met on the running pages but not found in the sources']]) {
    const list = out.filter((x) => x.seen === seen);
    if (list.length && !opt.static && !opt.runtime) { console.log('\n' + title + ' (' + list.length + '):'); for (const x of list) console.log('  ' + x.id + '   ' + x.name + (x.where ? '   [' + x.where + ']' : '')); }
  }
  if (notes.length) { console.log('\nNotes (' + notes.length + '):'); for (const n of notes.slice().sort()) console.log('  ' + n); }
})().catch((e) => { console.error(e); process.exit(1); });
