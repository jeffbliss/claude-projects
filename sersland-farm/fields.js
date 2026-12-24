/* fields.html: a one-page record card for each field, on Letter paper. "?field=5" shows one; without it, all of them.
   Everything on a card comes from data/crops/crops.json; the way crops are named and lettered is shared with the map panel (crops.js). */
(async function () {
  'use strict';
  const V = new URL(document.currentScript.src).search, NS = 'http://www.w3.org/2000/svg', HALF = 20037508.342789244;
  const PHOTO = { id: 'naip_2023_nc', min: 13, max: 18, name: 'Photo: USDA, August 30, 2023.' };
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
  const svg = (tag, attrs, ...kids) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
  const mx = (lon) => lon / 180 * HALF, my = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI * HALF;
  const waiting = [];
  // The way back to where the reader came from (content.js). Without one the link stays "Back to the map".
  FarmContent.backLink($('way-back'));

  // The 2023 photo around the field, from the map's own picture tiles, with the outline on top. Units are Web Mercator meters.
  function map(f) {
    const [[s, w], [n, e]] = f.properties.bounds, cx = (mx(w) + mx(e)) / 2, cy = (my(s) + my(n)) / 2, ratio = 3.1 / 3.55;
    const wide = Math.max(mx(e) - mx(w), (my(n) - my(s)) / ratio) * 1.14, high = wide * ratio, x0 = cx - wide / 2, y1 = cy + high / 2;
    let z = PHOTO.min;
    while (z < PHOTO.max && wide / (2 * HALF / 2 ** z) * 512 < 640) z++;               // at least 180 dots to the inch on paper
    const size = 2 * HALF / 2 ** z, out = svg('svg', { viewBox: `0 0 ${wide} ${high}`, role: 'img', 'aria-label': 'Aerial photo of field ' + f.properties.field + ' with its outline' });
    for (let x = Math.floor((x0 + HALF) / size); x * size - HALF < x0 + wide; x++) {
      for (let y = Math.floor((HALF - y1) / size); HALF - y * size > y1 - high; y++) {
        const img = svg('image', { x: x * size - HALF - x0, y: y1 - (HALF - y * size), width: size * 1.002, height: size * 1.002, preserveAspectRatio: 'none' });
        waiting.push(new Promise((ok) => { img.addEventListener('load', () => ok(true)); img.addEventListener('error', () => ok(false)); }));
        img.setAttribute('href', `tiles/${PHOTO.id}/${z}/${x}/${y}.webp`);
        out.append(img);
      }
    }
    const rings = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : f.geometry.coordinates;
    const d = rings.map((r) => 'M' + r.map(([a, b]) => (mx(a) - x0).toFixed(1) + ' ' + (y1 - my(b)).toFixed(1)).join('L') + 'Z').join('');
    out.append(svg('path', { d, fill: 'none', stroke: '#101010', 'stroke-width': wide / 95, 'stroke-linejoin': 'round' }), svg('path', { d, fill: 'none', stroke: '#ffd23f', 'stroke-width': wide / 190, 'stroke-linejoin': 'round' }));
    // A bar of a round number of feet. A ground foot is longer than a map foot by 1 / cos(latitude).
    const foot = .3048 / Math.cos((s + n) / 2 * Math.PI / 180), feet = [1000, 500, 200, 100].find((v) => v * foot < wide * .4), u = wide / 100;
    const label = svg('text', { x: 4 * u + feet * foot / 2, y: high - 5.2 * u, 'text-anchor': 'middle', 'font-size': 4.2 * u, 'font-weight': 700, 'font-family': 'system-ui, sans-serif', fill: '#17211d' });
    label.textContent = feet.toLocaleString('en-US') + ' feet';
    out.append(svg('rect', { x: 2 * u, y: high - 10 * u, width: feet * foot + 4 * u, height: 8.4 * u, fill: '#fff', opacity: .9 }), label, svg('rect', { x: 4 * u, y: high - 3.8 * u, width: feet * foot, height: u, fill: '#17211d' }));
    return out;
  }

  try {
    const got = await fetch('data/crops/crops.json' + V);
    if (!got.ok) throw new Error('crops.json');
    const data = await got.json(), tell = FarmCrops.reader(data), fields = data.fields.features, first = data.years[0].year, last = data.years[data.years.length - 1].year;

    // One year's box: a color for one crop, slanted bands for several, gray lines for none.
    function box(p, i) {
      const c = tell.colors(p, i), s = svg('svg', { viewBox: '0 0 54 26', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' });
      if (c.length) c.forEach((color, k) => { const a = 54 * k / c.length, b = 54 * (k + 1) / c.length; s.append(svg('path', { d: `M${k ? a + 6 : 0} 0H${k < c.length - 1 ? b + 6 : 54}L${k < c.length - 1 ? b - 6 : 54} 26H${k ? a - 6 : 0}Z`, fill: color })); });
      else {
        s.append(svg('rect', { width: 54, height: 26, fill: '#eef0ee' }));
        for (let x = 0; x < 84; x += 9) s.append(svg('path', { d: `M${x} 0L${x - 26} 26`, stroke: '#b9c1bb', 'stroke-width': 2 }));
      }
      const t = svg('text', { x: 27, y: 17.5 });
      t.textContent = tell.letters(p, i);
      s.append(svg('rect', { x: .5, y: .5, width: 53, height: 25, fill: 'none', stroke: '#555' }), t);
      const cell = el('div', c.length ? '' : 'none', s, el('span', '', String(data.years[i].year)));
      cell.setAttribute('role', 'img');
      cell.setAttribute('aria-label', data.years[i].year + ': ' + tell.words(p, i));
      return cell;
    }
    function key(p) {
      const used = new Set(p.reading.flat()), list = el('ul', 'key');
      const add = (color, text) => { const i = el('i'); i.style.background = color; list.append(el('li', '', i, text)); };
      for (const k of ['corn', 'soybeans', 'grain']) if (used.has(k)) add(tell.group[k].color, tell.group[k].letter + ' ' + tell.group[k].name.toLowerCase());
      if (used.has('green')) add(tell.group.hay.color, 'H hay, or hay and grass together');
      else if (used.has('hay')) add(tell.group.hay.color, 'H hay and alfalfa');
      if (used.has('grass')) add(tell.group.grass.color, 'G pasture and grass');
      if (p.reading.some((r) => !r.length)) add('repeating-linear-gradient(135deg, #eef0ee 0 4px, #b9c1bb 4px 6px)', '? crop unclear');
      return list;
    }
    function card(f) {
      const p = f.properties, soils = el('ul', 'soils', ...p.soils.slice(0, 5).map((s) => el('li', '', el('b', '', s.percent + '%'), s.name + (s.csr2 == null ? '' : ' (' + s.csr2 + ')'))));
      const table = el('table', '', el('thead', '', el('tr', '', ...['Year', 'Crop', 'Yield', 'Notes'].map((t) => el('th', '', t)))), el('tbody', '', ...Array.from({ length: 4 }, () => el('tr', '', el('td'), el('td'), el('td'), el('td')))));
      ['11%', '20%', '16%', '53%'].forEach((w, i) => { table.tHead.rows[0].cells[i].style.width = w; });
      const out = el('article', 'card',
        el('header', '', el('h1', '', 'Sersland Farm'), el('h2', '', 'Field ' + p.field), el('span', '', p.acres + ' acres as mapped')),
        el('div', 'upper',
          el('div', 'photo', map(f), el('p', '', PHOTO.name + ' North is up. The outline was drawn from the photo. It is not a survey.')),
          el('div', 'facts',
            el('div', '', el('h3', '', 'Soils, with corn rating'), soils),
            el('p', '', el('b', '', 'Corn rating (CSR2): '), 'about ' + p.csr2 + ' for the ground that has a rating. The scale runs from 5 to 100.'))),
        el('section', '', el('h3', '', `${data.label}, ${first} to ${last}`), el('div', 'strip', ...data.years.map((y, i) => box(p, i)))),
        key(p),
        el('p', '', p.summary + ' ' + p.photos.replace('every photo.', 'every air photo since 2004.')),
        el('p', 'small', data.caveat + ' ' + data.outlineNote + ' ' + data.method + ' ' + data.checkNote),
        el('section', '', el('h3', '', 'Your records'), table),
        el('section', 'notes', el('h3', '', 'Notes'), el('div', 'lines')));
      out.id = 'field-' + p.field;
      return out;
    }

    const pick = $('pick'), asked = new URLSearchParams(location.search).get('field'), one = fields.find((f) => String(f.properties.field) === asked);
    pick.append(...fields.map((f) => new Option('Field ' + f.properties.field, f.properties.field)));
    pick.value = one ? asked : '';
    pick.addEventListener('change', () => { location.href = FarmContent.carry(location.pathname + (pick.value ? '?field=' + pick.value : '')); });
    if (one) document.title = 'Field ' + asked + ' · Sersland Farm';
    $('cards').append(...(one ? [one] : fields).map(card));
    farmReady();
    // Printing before the photos are in would leave holes, so the button waits for them.
    const all = await Promise.all(waiting);
    $('print').disabled = false;
    $('print').addEventListener('click', () => print());
    $('state').textContent = all.every(Boolean) ? (one ? 'One page' : fields.length + ' pages, one for each field') : 'Some of the photo did not load. Check the connection and reload the page.';
    document.documentElement.dataset.ready = '1';
  } catch (e) {
    console.error(e);
    farmReady();
    $('state').textContent = 'The field records did not load. Check the connection and reload the page.';
  }
})();
