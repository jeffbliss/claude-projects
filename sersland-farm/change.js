/* "Where woods changed": where woods have come and gone on the farm since the 1930s. No dependencies, knows nothing about any map.

   HOW TO USE IT
     <link rel="stylesheet" href="change.css">   after style.css (it borrows that page's colors)
     <script src="change.js"></script>            before the page's own script; defines window.FarmChange

     const data = await (await fetch('data/change/change.json')).json();
     const change = FarmChange.create(document.body, data, {
       onShow(p) { ...put up the photo named p.showing === 'before' ? p.before : p.after, and p.url over it if there is one... },
       onClose() { ...take both away... }
     });
     someButton.onclick = () => change.open();
     map.on('click', (e) => change.tap(e.latlng.lat, e.latlng.lng));

   FarmChange.create(container, data, options) adds one hidden panel to the container and returns a controller. Nothing shows and nothing is
   downloaded until open(). The host supplies the button that opens it, the photos, one see-through picture over them, a marker, and taps.
   OPTIONS (all optional)
     docked        true: a sheet fixed to the bottom of the window. false: an ordinary block in the container
     base          'data/change/': where cells.png is, relative to the page
     version       '': added to the address of cells.png, for example '?v=20261224a'
     onShow(p)     show this now; see below
     onMark(place) [lat, lon] of the spot being read, or null to take the marker away
     onClose()     the panel closed: take the picture and marker away and bring the reader's own photo back
     onToggle(open, height)  the panel opened, closed or changed height, in CSS pixels, for making room on the map
   WHAT onShow RECEIVES
     { showing: 'before', 'after' or 'change',   'change' is the after photo with the change drawn on it
       before, after,                            layer ids from tiles/layers.json
       photo,                                    the one of the two to show now
       image, url, bounds, opacity }             the drawing as a canvas and as an address, its [[south, west], [north, east]], and how solid to
                                                 draw it. image and url are null while a plain photo is showing. The address stops working at the
                                                 next onShow with a drawing, so do not keep it.
     Draw it with hard-edged squares: CSS `image-rendering: pixelated` in Leaflet, 'raster-resampling': 'nearest' in MapLibre. Its corners are exact
     in Web Mercator, so stretching it between them is right.
   CONTROLLER
     open()            open at the first comparison (1950s to today), or where it was left
     close()           hide the panel, call onClose. Does nothing when already closed
     compare(a, b)     open (if needed) comparing two dates by id, such as '1950s' and '2025', in either order. Returns false if either is unknown
     show(which)       'before', 'after' or 'change'
     tap(lat, lon)     reads that spot's history into the panel and returns it as { text, dates, notes }; null while closed or not yet loaded
     position()        what onShow last received, or null
     isOpen()  destroy()

   DATA: data/change/change.json and cells.png, built by tools/change.py, which explains the format and the method. This file works out any pair
   of dates from cells.png by the same rules; tests/change/ checks that the two agree. */
(function () {
  'use strict';

  // ---- The rules. Cells are numbered row by row from the northwest corner. ------------------------------------------------------------
  // dates.woods, dates.unused, dates.set hold one bit per date, oldest first.
  function unpack(rgba, width, height) {
    const n = width * height, r = { width, height, woods: new Uint8Array(n), unused: new Uint8Array(n), set: new Uint8Array(n), farm: new Uint8Array(n), early: new Uint8Array(n) };
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const g = rgba[p + 1];
      r.woods[i] = rgba[p];
      r.unused[i] = g & 15;
      r.farm[i] = g >> 4 & 1;
      r.early[i] = g >> 5 & 1;               // woods in the USGS land cover of 1985
      r.set[i] = rgba[p + 2];
    }
    return r;
  }
  const disc = (reach) => {
    const out = [], k = Math.floor(reach);
    for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) if (x * x + y * y <= reach * reach) out.push([x, y]);
    return out;
  };
  // Cells within reach of a marked one.
  function near(m, w, h, reach) {
    const out = Uint8Array.from(m), spots = disc(reach);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      if (!m[i] || !((x && !m[i - 1]) || (x < w - 1 && !m[i + 1]) || (y && !m[i - w]) || (y < h - 1 && !m[i + w]))) continue;
      for (const [dx, dy] of spots) { const a = x + dx, b = y + dy; if (a >= 0 && b >= 0 && a < w && b < h) out[b * w + a] = 1; }
    }
    return out;
  }
  // Calls each(cells) for every patch, a list of cells joined edge to edge.
  function patches(m, w, h, each) {
    const seen = new Uint8Array(m.length);
    for (let s = 0; s < m.length; s++) {
      if (!m[s] || seen[s]) continue;
      const cells = [s];
      seen[s] = 1;
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k], x = i % w;
        const go = (j) => { if (m[j] && !seen[j]) { seen[j] = 1; cells.push(j); } };
        if (x) go(i - 1);
        if (x < w - 1) go(i + 1);
        if (i >= w) go(i - w);
        if (i < m.length - w) go(i + w);
      }
      each(cells);
    }
  }
  // Keeps patches of at least `smallest` cells that are somewhere as wide as twice the reach.
  function solid(m, w, h, smallest, reach) {
    const out = new Uint8Array(m.length), spots = disc(reach);
    const deep = (i) => { const x = i % w, y = (i - x) / w; return spots.every(([dx, dy]) => { const a = x + dx, b = y + dy; return a < 0 || b < 0 || a >= w || b >= h || m[b * w + a]; }); };
    patches(m, w, h, (cells) => { if (cells.length >= smallest && cells.some(deep)) for (const i of cells) out[i] = 1; });
    return out;
  }
  // 0 left out, 1 open both times, 2 woods both times, 3 gained, 4 lost, 5 edge or small patch; level is 1 to 3 on the gained and lost cells.
  function compare(cells, data, from, to) {
    const { width: w, height: h, woods, unused } = cells, n = w * h, A = 1 << from, B = 1 << to, skip = A | B;
    const reach = Math.max(data.dates[from].trustworthyFeet, data.dates[to].trustworthyFeet) / data.grid.feetPerCell;
    const smallest = Math.ceil(data.smallestAcres / data.grid.acresPerCell), acre = Math.ceil(1 / data.grid.acresPerCell);
    const pick = (test) => { const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = test(i) ? 1 : 0; return m; };
    const nearA = near(pick((i) => woods[i] & A), w, h, reach), nearB = near(pick((i) => woods[i] & B), w, h, reach);
    const gained = solid(pick((i) => woods[i] & B && !nearA[i] && !(unused[i] & skip)), w, h, smallest, reach / 2);
    const lost = solid(pick((i) => woods[i] & A && !nearB[i] && !(unused[i] & skip)), w, h, smallest, reach / 2);
    const kind = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const a = woods[i] & A, b = woods[i] & B;
      kind[i] = unused[i] & skip ? 0 : gained[i] ? 3 : lost[i] ? 4 : a && b ? 2 : a || b ? 5 : 1;
    }
    const i0 = Math.min(from, to), j0 = Math.max(from, to), last = data.dates.length;
    const known = (i, k) => !(unused[i] >> k & 1), wood = (i, k) => woods[i] >> k & 1;
    function alone(i) {
      let flips = 0, now = wood(i, i0);
      for (let k = i0 + 1; k <= j0; k++) if (known(i, k) && wood(i, k) !== now) { flips++; now = wood(i, k); }
      const run = (k) => {
        const v = wood(i, k);
        let count = 1;
        for (const step of [1, -1]) for (let q = k + step; q >= 0 && q < last && (!known(i, q) || wood(i, q) === v); q += step) if (known(i, q)) count++;
        return count;
      };
      const early = run(i0) > 1, late = run(j0) > 1;
      return flips > 1 ? 1 : early && late ? 3 : early || late ? 2 : 1;
    }
    const first = new Uint8Array(n), level = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (kind[i] === 3 || kind[i] === 4) first[i] = alone(i);
    for (const m of [gained, lost]) patches(m, w, h, (list) => {
      const most = list.length < acre ? 2 : 3;
      for (const i of list) {                // stray cells take the level most common around them
        const x = i % w, y = (i - x) / w, votes = [0, 0, 0, 0];
        for (let b = Math.max(0, y - 4); b <= Math.min(h - 1, y + 4); b++) for (let a = Math.max(0, x - 4); a <= Math.min(w - 1, x + 4); a++) { const j = b * w + a; if (m[j]) votes[first[j]]++; }
        const best = votes[3] > votes[2] && votes[3] > votes[1] ? 3 : votes[2] > votes[1] ? 2 : 1;
        level[i] = Math.min(best, most);
      }
    });
    return { kind, level };
  }

  // ---- Words ---------------------------------------------------------------------------------------------------------------------------
  const and = (list) => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + (list.length > 2 ? ',' : '') + ' and ' + list[list.length - 1]);
  const inDate = (d) => (d.id.endsWith('s') ? 'the ' + d.label : d.label);
  const capital = (s) => s[0].toUpperCase() + s.slice(1);
  function range([low, high]) {
    const step = high > 25 ? 5 : 1, a = Math.floor(low / step) * step, b = Math.ceil(high / step) * step;
    if (high < 1) return 'less than an acre';
    return a === b ? 'about ' + b + (b === 1 ? ' acre' : ' acres') : a < 1 ? 'up to ' + b + (b === 1 ? ' acre' : ' acres') : 'about ' + a + ' to ' + b + ' acres';
  }
  function history(cells, data, i) {
    const dates = data.dates.map((d, k) => ({ id: d.id, label: d.label, state: cells.unused[i] >> k & 1 ? 'unused' : cells.woods[i] >> k & 1 ? 'woods' : 'open', set: Boolean(cells.set[i] >> k & 1), date: d, k }));
    const used = dates.filter((d) => d.state !== 'unused'), runs = [];
    for (const d of used) { const r = runs[runs.length - 1]; if (r && r[0].state === d.state) r.push(d); else runs.push([d]); }
    const names = (r) => and(r.map((d) => inDate(d.date))), start = inDate(used[0].date);
    const { width: w, height: h } = cells, x = i % w, y = (i - x) / w;
    const close = used.filter((d) => disc(d.date.trustworthyFeet / data.grid.feetPerCell).some(([dx, dy]) => {
      const a = x + dx, b = y + dy;
      return a >= 0 && b >= 0 && a < w && b < h && (cells.woods[b * w + a] >> d.k & 1) !== (d.state === 'woods' ? 1 : 0);
    }));
    const open = 'open ground';
    // The last date before a change and the first after it that are neither near an edge nor set to match their neighbors.
    const clear = (d) => !d.set && !close.includes(d);
    const turn = (a, b) => {
      const from = a.filter(clear).pop(), to = b.find(clear), was = (d) => (d.state === 'woods' ? 'wooded' : 'open');
      return (from ? 'last clearly ' + was(from) + ' in ' + inDate(from.date) : was(a[0]) + ' in ' + inDate(a[a.length - 1].date) + ', but not clearly') + (to ? ', and first reliably ' + was(to) + ' in ' + inDate(to.date) : ', and ' + was(b[0]) + ' by ' + inDate(b[0].date) + ', but not clearly');
    };
    let text;
    if (runs.length === 1) text = used[0].state === 'woods' ? 'There have been woods here in every photo used here since ' + start + '.' : 'This has been open ground in every photo used here since ' + start + '.';
    else if (runs.length === 2) {
      text = 'This spot was ' + turn(runs[0], runs[1]) + '.';
    } else text = runs.map((r, k) => (r[0].state === 'woods' ? (k ? 'woods' : 'Woods stood here') : (k ? open : 'This was open ground')) + ' in ' + (k === runs.length - 1 && r.length > 1 ? inDate(r[0].date) + ' and since' : names(r))).join(', then ') + '.';
    const notes = [];
    for (let r = 1; r < runs.length; r++) {
      const a = runs[r - 1][runs[r - 1].length - 1], b = runs[r][0];
      let note = runs.length > 2 ? 'It was ' + turn(runs[r - 1], runs[r]) + '.' : '';
      if (a.date.id.endsWith('s') && !b.date.id.endsWith('s')) {
        const then = cells.early[i] ? 'woods' : 'open';
        note += (note && ' ') + (then === b.state ? 'A coarse government land cover map already shows ' + (then === 'woods' ? 'woods' : open) + ' here in 1985.' : 'A coarse government land cover map still shows ' + (then === 'woods' ? 'woods' : open) + ' here in 1985.');
      }
      if (note) notes.push(note);
    }
    if (runs.length > 1) notes.push('“Open” can still mean a few scattered trees.');
    const missing = dates.filter((d) => d.state === 'unused');
    if (missing.length) notes.push('Not used here: ' + names(missing) + ', because the photo may be out of place in this area.');
    const odd = used.filter((d) => d.set);
    if (odd.length) notes.push(capital(names(odd)) + ' looked different here, but the photos before and after agree with each other, so ' + (odd.length > 1 ? 'those were' : 'it was') + ' set to match them.');
    if (close.length) notes.push('This spot is close to the edge of the woods in ' + (close.length === used.length ? 'every photo' : names(close)) + ', so the answer could be off there. Try a spot farther in.');
    if (!cells.farm[i]) notes.push('This spot is outside the mapped property lines.');
    return { text, notes, dates: dates.map(({ label, state, set }) => ({ label, state, set })) };
  }

  // ---- The drawing ----------------------------------------------------------------------------------------------------------------------
  const SCALE = 2;                             // drawing pixels per cell
  const color = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const INK = [16, 24, 20];
  // What one drawing pixel looks like, by kind: [color, opacity 0-255]. Changes fade with the evidence: level 3 strong, 2 likely, 1 possible.
  const LOOK = {
    gained: (x, y, c, level) => ((x + y) % 10 < 2 ? [INK, [0, 90, 110, 200][level]] : [c, [0, 45, 125, 205][level]]),
    lost: (x, y, c, level) => ((x % 8 - 3.5) ** 2 + (y % 8 - 3.5) ** 2 < 5.5 ? [INK, [0, 90, 120, 220][level]] : [c, [0, 45, 130, 215][level]]),
    kept: (x, y, c) => [c, 60],
    edge: (x, y, c) => (x % 4 === 0 && y % 4 === 0 ? [c, 235] : [INK, 70]),
    out: (x, y, c) => ((x + y) % 16 < 2 || (x - y + 1600000) % 16 < 2 ? [INK, 130] : [c, 95]),
  };
  function paint(canvas, cells, data, result, on) {
    const { width: w, height: h } = cells, { kind, level } = result;
    canvas.width = w * SCALE;
    canvas.height = h * SCALE;
    const ctx = canvas.getContext('2d'), img = ctx.createImageData(canvas.width, canvas.height), px = new Uint32Array(img.data.buffer);
    const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
    const pack = ([[r, g, b], a]) => (little ? (a << 24 | b << 16 | g << 8 | r) : (r << 24 | g << 16 | b << 8 | a)) >>> 0;
    const by = [];
    for (const c of data.classes) by[c.value] = { ...c, rgb: color(c.color), on: on[c.id] };
    const shown = (i) => { const c = by[kind[i]]; return c && c.on && (level[i] !== 1 || on.possible) ? kind[i] : 0; };
    const N = 80, tile = {};                   // each look repeats every 80 pixels
    const of = (id, sure) => tile[id + sure] || (tile[id + sure] = Uint32Array.from({ length: N * N }, (_, k) => { return pack(LOOK[id](k % N, k / N | 0, by.find((c) => c && c.id === id).rgb, sure)); }));
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const c = by[kind[i]];
      if (!c || !c.on || (level[i] === 1 && !on.possible)) continue;
      const t = of(c.id, level[i]);
      for (let b = 0; b < SCALE; b++) for (let a = 0; a < SCALE; a++) px[(y * SCALE + b) * w * SCALE + x * SCALE + a] = t[(y * SCALE + b) % N * N + (x * SCALE + a) % N];
      if (c.id === 'edge' || c.id === 'out') continue;
      // A dark line and a line of the color along the rim, so a patch keeps its shape and its color from far off.
      const rim = (!x || shown(i - 1) !== kind[i]) || (x === w - 1 || shown(i + 1) !== kind[i]) || (!y || shown(i - w) !== kind[i]) || (y === h - 1 || shown(i + w) !== kind[i]);
      if (rim) for (let b = 0; b < SCALE; b++) for (let a = 0; a < SCALE; a++) px[(y * SCALE + b) * w * SCALE + x * SCALE + a] = pack([c.rgb, 255]);
    }
    ctx.putImageData(img, 0, 0);
  }
  function swatch(c, level = 3) {
    const s = document.createElement('canvas');
    s.width = 40; s.height = 26;
    const ctx = s.getContext('2d'), img = ctx.createImageData(40, 26), rgb = color(c.color);
    for (let y = 0; y < 26; y++) for (let x = 0; x < 40; x++) {
      const rim = x < 2 || y < 2 || x > 37 || y > 23, v = rim && c.id !== 'edge' && c.id !== 'out' ? [rgb, 255] : LOOK[c.id](x, y, rgb, level), p = (y * 40 + x) * 4;
      const base = [112, 124, 112], a = v[1] / 255;       // over the gray-green of a photo
      for (let k = 0; k < 3; k++) img.data[p + k] = v[0][k] * a + base[k] * (1 - a);
      img.data[p + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    s.className = 'fc-swatch';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  // ---- The panel ------------------------------------------------------------------------------------------------------------------------
  let made = 0;
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
  const button = (cls, text, act) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', act); return b; };

  function create(container, data, options) {
    const o = Object.assign({ docked: true, base: 'data/change/', version: '', onShow() {}, onMark() {}, onClose() {}, onToggle() {} }, options);
    const id = 'fc' + (++made), index = (d) => data.dates.findIndex((x) => x.id === d);
    let from = index(data.default[0]), to = index(data.default[1]), showing = 'change', isOpen = false, cells = null, shown = null, returnTo = null, turn = 0, url = null, spot = null, gone = false;
    const on = { gained: true, lost: true, kept: true, edge: true, out: true, possible: false };
    const results = new Map(), canvas = document.createElement('canvas');

    const root = el('section', 'fc' + (o.docked ? ' fc-docked' : ''));
    root.hidden = true;
    root.setAttribute('aria-labelledby', id + '-title');
    const title = el('h2', 'fc-title', data.title);
    title.id = id + '-title';
    title.tabIndex = -1;
    const head = el('div', 'fc-head', title, button('fc-pill fc-back', 'Back to the photos', () => close()));
    const answer = el('p', 'fc-answer');
    answer.setAttribute('aria-live', 'polite');

    const doubt = el('p', 'fc-small');
    const views = el('div', 'fc-views');
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Picture on the map');
    const view = {};
    for (const v of ['before', 'change', 'after']) views.append(view[v] = button('fc-view', '', () => show(v)));

    // The legend. Always in sight; every row can be switched off.
    const legend = el('div', 'fc-legend'), period = el('h3', 'fc-period'), rows = el('div', 'fc-rows'), amounts = {};
    const tick = (key, sample, name) => {
      const box = el('input'), amount = el('span', 'fc-amount');
      box.type = 'checkbox';
      box.checked = on[key];
      box.addEventListener('change', () => { on[key] = box.checked; if (showing !== 'change') showing = 'change'; render(); });
      amounts[key] = amount;
      return el('label', 'fc-row', box, sample, el('span', 'fc-words', el('span', 'fc-name', name), amount));
    };
    for (const c of data.classes) rows.append(tick(c.id, swatch(c), c.label));
    const some = data.classes.find((c) => c.id === 'gained');
    rows.append(tick('possible', swatch(some, 1), 'Less certain'));
    legend.append(period, rows, el('p', 'fc-small', 'Strong color: strong evidence, two or more photos agree on each side. Pale: likely, with fewer photos or under an acre.'));

    // Pick two dates.
    const picks = el('div', 'fc-picks'), pick = [0, 1].map((k) => {
      const select = el('select');
      for (const d of data.dates) { const op = el('option', '', d.label + (d.lessCertain ? ' (less certain)' : '')); op.value = d.id; select.append(op); }
      select.addEventListener('change', () => compareDates(pick[0].value, pick[1].value));
      picks.append(el('label', 'fc-pick', el('span', '', k ? 'Later date' : 'Earlier date'), select));
      return select;
    });

    // One spot.
    const reading = el('div', 'fc-reading');
    reading.setAttribute('aria-live', 'polite');

    // How sure is this?
    const about = el('div', 'fc-about');

    const section = (name, body) => { const d = el('details', 'fc-part', el('summary', '', name), body); d.addEventListener('toggle', () => measure()); return d; };
    const parts = { picks: section('Pick two dates', picks), spot: section('When did it change?', reading), about: section('How sure is this?', about) };
    root.append(head, answer, doubt, views, legend, parts.spot, parts.picks, parts.about, el('p', 'fc-small fc-caveat', data.caveat));
    container.append(root);

    function fill() {
      const a = data.dates[from], b = data.dates[to], p = data.pairs[a.id + '|' + b.id].farm, [least, most] = p.netRange;
      const span = capital(a.label) + ' to ' + b.label;
      period.textContent = span + ', acres on the farm';
      doubt.textContent = a.lessCertain || '';
      doubt.hidden = !a.lessCertain;
      view.before.textContent = a.label + ' photo';
      view.change.textContent = 'What changed';
      view.after.textContent = b.label + ' photo';
      for (const v in view) view[v].setAttribute('aria-pressed', String(showing === v));
      const today = to === data.dates.length - 1, when = today ? 'Since ' + inDate(a) + ', ' : 'From ' + inDate(a) + ' to ' + inDate(b) + ', ';
      const has = (r) => r[1] >= 1;
      const verb = today ? ['woods have spread onto ', ' and been cleared from '] : ['woods spread onto ', ' and were cleared from '];
      answer.textContent = when + (has(p.gained) || has(p.lost) ? verb[0] + range(p.gained) + ' of the farm' + verb[1] + range(p.lost) + '.' : 'the woods on the farm ' + (today ? 'have ' : '') + 'hardly changed.');
      amounts.gained.textContent = capital(range(p.gained));
      amounts.lost.textContent = capital(range(p.lost));
      amounts.kept.textContent = 'Outlined';
      amounts.edge.textContent = 'Edges, small patches';
      amounts.out.textContent = p.leftOut >= 1 ? Math.round(p.leftOut) + ' acres not assessed' : 'None on the farm';
      amounts.possible.textContent = 'Photos disagree';
      pick.forEach((s, k) => { s.value = data.dates[k ? to : from].id; for (const op of s.options) op.disabled = k ? index(op.value) <= from : index(op.value) >= to; });

      const part = p.leftOut >= 1 ? ' That covers ' + Math.round(100 * p.compared / data.farmAcres) + ' of every 100 acres inside the property lines; the other ' + Math.round(p.leftOut) + ' acres were not assessed.' : '';
      const sizes = [Math.abs(least), Math.abs(most)].sort((x, y) => x - y);
      // p.net counts every doubtful cell. Where it points the other way, the direction is not settled.
      const totals = el('p', '', 'On balance, the woods on the farm ' + (sizes[1] < 3 ? 'stayed nearly the same size.' : least * most <= 0 || least * p.net <= 0 ? 'came out too close to say whether they grew or shrank.' : (least > 0 ? 'grew by ' : 'shrank by ') + range(sizes) + '.') + part + ' ' + data.rangeNote + ' ' + data.acresNote);
      const picksNote = picks.querySelector('p');
      if (picksNote) picksNote.replaceWith(totals); else picks.append(totals);
    }
    function fillAbout() {
      const list = el('dl', 'fc-levels');
      for (const c of data.confidence) list.append(el('dt', '', c.name), el('dd', '', c.means));
      const flown = el('ul', '');
      for (const d of data.dates) flown.append(el('li', '', d.label + ': taken ' + d.flown + ((d.photos || []).length > 1 ? ', checked with the ' + d.photos.slice(1).map((p) => (p.match(/\d{4}/) || [p])[0]).join(' and ') + ' photo' + (d.photos.length > 2 ? 's' : '') : '') + (d.outOfPlaceFeet ? '. Most things sit within about ' + d.outOfPlaceFeet + ' feet of their true place. Differences under ' + d.trustworthyFeet + ' feet are not counted.' : '.')));
      const link = el('a', '', 'Traces of the Past');
      link.href = 'traces.html';
      const kinds = el('dl', 'fc-levels');
      for (const c of data.classes) kinds.append(el('dt', '', c.label), el('dd', '', c.means + '.'));
      const counts = el('ul', '');
      for (const d of data.dates) { const c = data.checks.byEye[d.layer]; if (c) counts.append(el('li', '', d.label + ': the map agreed with the photo at ' + c.all.agree + ' of ' + c.all.checked + ' spots')); }
      about.append(list, el('h3', '', 'How it was checked'), el('p', '', data.checksNote), counts, el('p', '', data.laserNote), el('h3', '', 'How the acres are counted'), el('p', '', data.rangeNote), el('h3', '', 'What the colors mean'), kinds, el('p', '', data.woodsMeans), ...data.method.map((m) => el('p', '', m)), el('h3', '', 'The photos'), flown,
        el('h3', '', 'What is not shown'), ...data.leftOut.map((m) => el('p', '', m.what + '. ' + m.why)), el('p', '', 'For old roads, building sites and the quarry, see ', link, '.'));
    }
    function fillSpot() {
      if (!spot) { reading.replaceChildren(el('p', '', 'Tap any spot on the map to read its history.')); return; }
      const list = el('ol', 'fc-dates');
      for (const d of spot.dates) list.append(el('li', 'fc-' + d.state, el('b', '', d.label), el('span', '', d.state === 'unused' ? 'not used' : d.state === 'woods' ? '▲ woods' : '— open')));
      reading.replaceChildren(el('p', 'fc-history', spot.text), list, ...spot.notes.map((n) => el('p', '', n)), el('p', 'fc-small', 'Tap another spot to read it.'));
    }

    // ---- Getting and drawing -----------------------------------------------
    let loading = null;
    function load() {
      return loading || (loading = (async () => {
        const img = new Image();
        img.src = o.base + data.cells + o.version;
        await img.decode();
        const { width: w, height: h } = data.grid, c = document.createElement('canvas');
        if (img.naturalWidth !== w || img.naturalHeight !== h) throw new Error('cells.png and change.json do not match');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return unpack(ctx.getImageData(0, 0, w, h).data, w, h);
      })().catch((e) => { loading = null; throw e; }));
    }
    async function render() {
      const mine = ++turn;
      fill();
      measure();
      const a = data.dates[from].layer, b = data.dates[to].layer;
      const p = { showing, before: a, after: b, photo: showing === 'before' ? a : b, image: null, url: null, bounds: data.grid.bounds, opacity: 1 };
      if (showing !== 'change') { shown = p; o.onShow(p); return; }
      root.setAttribute('aria-busy', 'true');
      try {
        cells = await load();
        await new Promise((r) => setTimeout(r));                    // let the panel draw before the work starts
        if (mine !== turn || !isOpen) return;
        const key = from + '|' + to;
        if (!results.has(key)) results.set(key, compare(cells, data, from, to));
        paint(canvas, cells, data, results.get(key), on);
        const blob = await new Promise((r) => canvas.toBlob(r));
        if (mine !== turn || !isOpen) return;
        const old = url;
        url = URL.createObjectURL(blob);
        shown = Object.assign(p, { image: canvas, url });
        o.onShow(shown);
        if (old) setTimeout(() => URL.revokeObjectURL(old), 5000);
      } catch (e) {
        if (mine !== turn || !isOpen) return;
        const again = button('fc-pill', 'Try again', () => render());
        answer.replaceChildren('The change map did not load. Check the connection. ', again);
        console.error(e);
      } finally {
        if (mine === turn) root.removeAttribute('aria-busy');
      }
    }

    // ---- What the reader or the host does ----------------------------------
    function show(which) {
      if (!view[which]) return false;
      showing = which;
      if (isOpen) render();
      return true;
    }
    function compareDates(a, b) {
      let i = index(a), j = index(b);
      if (i < 0 || j < 0 || i === j) return false;
      if (i > j) [i, j] = [j, i];
      from = i; to = j;
      showing = 'change';
      if (isOpen) render(); else open();
      return true;
    }
    function tap(lat, lon) {
      if (!isOpen || !cells) return null;
      const [[s, w], [n, e]] = data.grid.bounds, y = (v) => Math.log(Math.tan(Math.PI / 4 + v * Math.PI / 360));
      const col = Math.floor((lon - w) / (e - w) * cells.width), row = Math.floor((y(n) - y(lat)) / (y(n) - y(s)) * cells.height);
      const inside = col >= 0 && row >= 0 && col < cells.width && row < cells.height;
      spot = inside ? history(cells, data, row * cells.width + col) : { text: 'That spot is off this map.', notes: [], dates: [] };
      o.onMark(inside ? [lat, lon] : null);
      fillSpot();
      parts.spot.open = true;
      if (root.scrollHeight > root.clientHeight) parts.spot.scrollIntoView({ block: 'nearest' });
      measure();
      return spot;
    }
    let height = -1;
    function measure() {
      const h = isOpen ? root.offsetHeight : 0;
      if (h === height) return;
      height = h;
      o.onToggle(isOpen, h);
    }
    const watcher = new ResizeObserver(measure);
    watcher.observe(root);
    function open() {
      if (isOpen || gone) return;
      isOpen = true;
      returnTo = document.activeElement;
      root.hidden = false;
      title.focus({ preventScroll: true });
      render();
    }
    function close() {
      if (!isOpen) return;
      isOpen = false;
      turn++;
      shown = null;
      spot = null;
      fillSpot();
      parts.spot.open = false;
      const inside = root.contains(document.activeElement);
      root.hidden = true;
      measure();
      o.onMark(null);
      o.onClose();
      if (inside && returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    }
    fillAbout();
    fillSpot();
    return {
      open, close, tap, show, compare: compareDates,
      position: () => shown,
      isOpen: () => isOpen,
      destroy() { close(); gone = true; watcher.disconnect(); if (url) URL.revokeObjectURL(url); root.remove(); },
    };
  }

  const all = { create, rules: { unpack, compare, history, range } };
  if (typeof module === 'object' && module.exports) module.exports = all; else window.FarmChange = all;
})();
