/* "Crop history": what grew in each field, 2000 to 2025, from the USDA's yearly crop maps. No dependencies, knows nothing about any map.

   HOW TO USE IT
     <link rel="stylesheet" href="crops.css">   after style.css (it borrows that page's colors)
     <script src="crops.js"></script>            defines window.FarmCrops

     const data = await (await fetch('data/crops/crops.json')).json();
     const crops = FarmCrops.create(document.body, data, {
       onShow(s) { map.image('crops', s.picture); map.legend(s.legend); },
       onSelect(field, bounds) { if (bounds) map.fit(bounds); },
       onClose() { map.image('crops', null); }
     });
     crops.open();                                map taps: crops.tap(lat, lon)

   With FarmUI.addTool (ui.js) the stage already has all of this:
     open(stage) {
       const crops = FarmCrops.create(stage.root, data, {
         version: V, calm: stage.calm,
         onShow(s) { stage.image('fields', s.picture); stage.legend(s.legend); },
         onSelect(field, bounds) { if (bounds) stage.fit(bounds); else stage.home(); },
         onClose: stage.done,
       });
       stage.credit(data.credit);  stage.onTap((lat, lon) => { crops.tap(lat, lon); return true; });  crops.open();
       return { element: crops.element, close() { crops.close(); crops.destroy(); } };
     }

   OPTIONS (all optional)
     docked        true: a sheet fixed to the bottom of the window. false: an ordinary block in the container
     version       '?v=...' to pass on to the print page, so a new script never meets an old one
     onShow(s)     draw this now: a year was chosen or a field picked. See below
     onSelect(field, bounds)   a field was picked (its number and [[south, west], [north, east]]), or null, null for the whole farm
     onClose()     the panel closed: take the picture away
     onToggle(open, height)    the panel opened, closed or changed height, in CSS pixels
   WHAT onShow RECEIVES
     { year, field: number or null,
       picture: { url, bounds: [[south, west], [north, east]], opacity: 1 }    everything ready drawn: outlines, colors, stripes and letters, on
                a see-through picture that is exact in Web Mercator. This alone is enough for a host. The address is good until destroy()
       fields:  GeoJSON of the outlines, properties { field, label: [lat, lon], letters }          \  only for a host that would
       style(field) -> { fill, fillOpacity, color, weight, dashArray }                              /  rather draw the shapes itself
       legend:  sections in the form content.js describes }
   CONTROLLER
     open()  close()  destroy()  isOpen()
     tap(lat, lon)     picks the field there. Returns false, and says so in the panel, if there is none
     showYear(year)    returns false if there is no such year
     select(field)     a field number, or null for the whole farm
     position()        { year, field }
     element           the panel

   DATA: data/crops/crops.json, built by tools/crops.py, where the format is described. */
(function () {
  'use strict';
  const R = 6378137;
  let made = 0;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (cls, text, act) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', act);
    return b;
  };
  const mx = (lon) => R * lon * Math.PI / 180, my = (lat) => R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const ringsOf = (g) => (g.type === 'MultiPolygon' ? g.coordinates.flat() : g.coordinates);

  // ---- Reading the data. The print page (fields.js) uses these too. ---------------------------------------------------------------
  // "green" is hay and grass added together, which the satellite maps often mix up.
  const WORDS = { corn: 'corn', soybeans: 'soybeans', hay: 'hay', grain: 'small grains', grass: 'pasture or grass', green: 'hay or grass', woods: 'woods', other: 'other' };
  function reader(data) {
    const ids = data.groups.map((g) => g.id), group = Object.fromEntries(data.groups.map((g) => [g.id, g]));
    group.green = { ...group.hay, id: 'green', name: 'Hay or grass' };
    const list = (words) => words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
    const share = (p, i, id) => (id === 'green' ? share(p, i, 'hay') + share(p, i, 'grass') : p.shares[i][ids.indexOf(id)]);
    return {
      group, ids, share,
      letters: (p, i) => p.reading[i].map((id) => group[id].letter).join('+') || '?',
      colors: (p, i) => p.reading[i].map((id) => group[id].color),
      // "mostly corn", "corn and hay", "crop unclear"
      words(p, i) {
        const r = p.reading[i];
        if (!r.length) return 'crop unclear';
        if (r.length > 1) return 'more than one crop: ' + list(r.map((id) => WORDS[id]));
        return (share(p, i, r[0]) < 80 ? 'mostly ' : '') + WORDS[r[0]];
      },
      shares: (p, i) => ids.map((id, k) => [p.shares[i][k], WORDS[id]]).filter(([v]) => v >= 5).sort((a, b) => b[0] - a[0]).map(([v, w]) => v + '% ' + w).join(', '),
    };
  }

  // Stripes of each crop's color, or a plain fill for one crop, or gray slashes for no reading. "unit" is the width of a stripe.
  function paint(ctx, colors, unit) {
    if (colors.length === 1) return colors[0];
    const c = document.createElement('canvas'), n = colors.length || 2, x = c.getContext('2d');
    c.width = c.height = n * unit;
    (colors.length ? colors : ['#e9ece9', '#9aa39d']).forEach((color, i) => { x.fillStyle = color; x.fillRect(0, i * unit, c.width, unit); });
    const p = ctx.createPattern(c, 'repeat');
    p.setTransform(new DOMMatrix().rotate(-45));
    return p;
  }

  function create(container, data, options) {
    const o = Object.assign({ docked: true, version: '', onShow() {}, onSelect() {}, onClose() {}, onToggle() {} }, options);
    const id = 'fk' + (++made), years = data.years.map((y) => y.year), fields = data.fields.features, tell = reader(data);
    const by = Object.fromEntries(fields.map((f) => [f.properties.field, f.properties]));
    let isOpen = false, at = years.length - 1, chosen = null, returnTo = null, wanted = 0;

    // ---- The panel ------------------------------------------------------
    const root = el('section', 'fk' + (o.docked ? ' fk-docked' : ''));
    root.hidden = true;
    root.setAttribute('aria-labelledby', id + '-title');
    const title = el('h2', 'fk-title', 'Crop history');
    title.id = id + '-title';
    title.tabIndex = -1;
    const head = el('div', 'fk-head');
    head.append(title, button('fk-pill fk-solid', 'Close', () => close()));

    const row = el('div', 'fk-row'), year = el('output', 'fk-year'), slider = el('input', 'fk-slider');
    const prev = button('fk-round', '◀', () => go(at - 1)), next = button('fk-round', '▶', () => go(at + 1));
    prev.setAttribute('aria-label', 'Earlier year');
    next.setAttribute('aria-label', 'Later year');
    year.setAttribute('aria-live', 'polite');
    Object.assign(slider, { type: 'range', min: 0, max: years.length - 1, step: 1 });
    slider.setAttribute('aria-label', 'Year of the crop map');
    slider.addEventListener('input', () => go(+slider.value));
    row.append(prev, year, next, slider);

    const which = el('label', 'fk-which'), pick = el('select');
    which.append(el('span', null, 'Show'), pick);
    pick.append(new Option('Whole farm', ''), ...fields.map((f) => new Option('Field ' + f.properties.field, f.properties.field)));
    pick.addEventListener('change', () => select(pick.value ? +pick.value : null));

    const body = el('div', 'fk-body'), caveat = el('p', 'fk-caveat', data.caveat);
    const top = el('div', 'fk-top');
    top.append(row, which);
    const method = el('details', 'fk-method');
    method.append(el('summary', null, 'How this was made'), el('p', null, data.method));
    root.append(head, el('p', 'fk-label', data.label), top, body, caveat, el('p', 'fk-seen', data.outlineNote), method);
    container.append(root);

    // ---- The whole farm: acres of each crop that year -----------------
    const ORDER = ['corn', 'soybeans', 'grain', 'hay', 'grass', 'woods', 'other', 'none'];
    const NONE = { id: 'none', name: 'Crop unclear', letter: '?', color: 'none' };
    const kind = (k) => (k === 'none' ? NONE : tell.group[k]);
    const swatch = (k) => {
      const s = el('i', 'fk-swatch' + (k === 'none' ? ' fk-none' : ''), kind(k).letter);
      if (k !== 'none') s.style.background = kind(k).color;
      s.setAttribute('aria-hidden', 'true');
      return s;
    };
    const farm = el('div', 'fk-farm'), acres = el('ul', 'fk-acres'), hint = el('p', 'fk-hint', 'Tap a field on the map to see its own history.');
    const note = el('p', 'fk-seen', 'The outlined fields add up to ' + Math.round(data.farm.acres) + ' acres. Hay and pasture are hard to tell apart from space, so trust the two together more than either one.');
    farm.append(hint, acres, note);

    // ---- One field ------------------------------------------------------
    const card = el('div', 'fk-card'), name = el('h3', 'fk-name'), strip = el('div', 'fk-strip'), now = el('p', 'fk-now'), sum = el('p', 'fk-sum'), seen = el('p', 'fk-seen');
    strip.setAttribute('role', 'group');
    const cells = years.map((y, i) => {
      const b = button('fk-cell', null, () => go(i)), letter = el('b');
      b.append(letter, el('span', null, '’' + String(y).slice(2)));
      strip.append(b);
      return { b, letter };
    });
    const print = el('a', 'fk-pill fk-print', 'Print this field’s record'), whole = button('fk-pill', 'Back to the whole farm', () => select(null));
    print.target = '_blank';
    print.rel = 'noopener';
    const acts = el('div', 'fk-acts');
    acts.append(print, whole);
    card.append(name, now, strip, sum, seen, acts);
    body.append(farm, card);

    // ---- The picture for the map ----------------------------------------
    // Drawn on a canvas in Web Mercator, about 5 feet to the pixel.
    const box = fields.reduce(([[s, w], [n, e]], f) => { const [[a, b], [c, d]] = f.properties.bounds; return [[Math.min(s, a), Math.min(w, b)], [Math.max(n, c), Math.max(e, d)]]; }, [[90, 180], [-90, -180]]);
    const edge = 40, x0 = mx(box[0][1]) - edge, x1 = mx(box[1][1]) + edge, y0 = my(box[0][0]) - edge, y1 = my(box[1][0]) + edge, per = 2.1;
    const size = [Math.round((x1 - x0) / per), Math.round((y1 - y0) / per)];
    const lat = (y) => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI, lon = (x) => x / R * 180 / Math.PI;
    const bounds = [[lat(y0), lon(x0)], [lat(y1), lon(x1)]];
    const paths = fields.map((f) => {
      const p = new Path2D();
      for (const ring of ringsOf(f.geometry)) {
        ring.forEach(([a, b], i) => p[i ? 'lineTo' : 'moveTo']((mx(a) - x0) / (x1 - x0) * size[0], (y1 - my(b)) / (y1 - y0) * size[1]));
        p.closePath();
      }
      return p;
    });
    const pictures = new Map();
    function picture(i, field) {
      const key = i + '/' + (field || '');
      if (!pictures.has(key)) {
        const c = document.createElement('canvas'), x = c.getContext('2d');
        [c.width, c.height] = size;
        x.lineJoin = 'round';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        fields.forEach((f, k) => {
          const p = f.properties, mine = p.field === field;
          x.globalAlpha = field && !mine ? .4 : .78;
          x.fillStyle = paint(x, tell.colors(p, i), 13);
          x.fill(paths[k], 'evenodd');
          x.globalAlpha = 1;
          x.lineWidth = mine ? 13 : 7;
          x.strokeStyle = '#101010';
          x.stroke(paths[k]);
          x.lineWidth = mine ? 8 : 3;
          x.strokeStyle = mine ? '#ffd23f' : '#ffffff';
          x.stroke(paths[k]);
        });
        for (const f of fields) {
          const p = f.properties, text = tell.letters(p, i), room = p.room * 1.37 / per * 1.7;            // 1.37: a ground meter in Web Mercator here
          let px = 64;
          x.font = '700 64px system-ui, sans-serif';
          px = Math.max(26, Math.min(64, 64 * room / x.measureText(text).width));
          x.font = '700 ' + px + 'px system-ui, sans-serif';
          const X = (mx(p.label[1]) - x0) / (x1 - x0) * size[0], Y = (y1 - my(p.label[0])) / (y1 - y0) * size[1];
          x.lineWidth = px / 4.5;
          x.strokeStyle = 'rgba(16, 16, 16, .9)';
          x.strokeText(text, X, Y);
          x.fillStyle = '#ffffff';
          x.fillText(text, X, Y);
        }
        const got = new Promise((ok, no) => c.toBlob((b) => (b ? ok(URL.createObjectURL(b)) : no(new Error('picture'))), 'image/png'));
        got.catch(() => pictures.delete(key));
        pictures.set(key, got);
      }
      return pictures.get(key);
    }

    // The legend names only what is on the map that year.
    function legend(i) {
      const used = new Set(fields.flatMap((f) => f.properties.reading[i])), keys = [];
      for (const k of ['corn', 'soybeans', 'grain', 'hay', 'green', 'grass']) {
        if (!used.has(k)) continue;
        keys.push({ fill: tell.group[k].color, text: tell.group[k].letter + ': ' + tell.group[k].name });
      }
      // Hay and "hay or grass" share a color and a letter, so they share a line.
      const h = keys.filter((k) => k.text[0] === 'H');
      if (h.length > 1) { keys.splice(keys.indexOf(h[1]), 1); h[0].text = 'H: Hay and alfalfa, or hay and grass that could not be told apart'; }
      if (fields.some((f) => f.properties.reading[i].length > 1)) keys.push({ fill: '#ffffff', pattern: 'lines', text: 'Striped, with two or three letters: more than one crop, the largest first' });
      if (fields.some((f) => !f.properties.reading[i].length)) keys.push({ fill: '#c9cfca', pattern: 'lines', text: '?: Crop unclear that year (gray slashes)' });
      return [{ title: 'Crops in ' + years[i], open: true, how: data.label + '. ' + data.caveat, keys }];
    }

    async function draw() {
      const turn = ++wanted, i = at, field = chosen;
      let url;
      try { url = await picture(i, field); } catch (e) { return; }
      if (turn !== wanted || !isOpen) return;                     // only the newest request counts, however fast the slider moves
      o.onShow({
        year: years[i], field, picture: { url, bounds, opacity: 1 }, legend: legend(i),
        fields: { type: 'FeatureCollection', features: fields.map((f) => ({ type: 'Feature', id: f.id, geometry: f.geometry, properties: { field: f.properties.field, label: f.properties.label, letters: tell.letters(f.properties, i) } })) },
        style(n) {
          const colors = tell.colors(by[n], i);
          return { fill: colors[0] || '#c9cfca', fillOpacity: colors.length ? .65 : .4, color: n === field ? '#ffd23f' : '#ffffff', weight: n === field ? 4 : 2, dashArray: colors.length === 1 ? null : '7 5' };
        },
      });
    }

    function words() {
      year.textContent = years[at];
      slider.value = at;
      slider.setAttribute('aria-valuetext', years[at]);
      prev.disabled = at === 0;
      next.disabled = at === years.length - 1;
      pick.value = chosen || '';
      farm.hidden = Boolean(chosen);
      card.hidden = !chosen;
      if (!chosen) {
        acres.replaceChildren(...ORDER.filter((k) => data.farm.byYear[at][k] >= 1).map((k) => {
          const li = el('li');
          li.append(swatch(k), el('span', null, kind(k).name.replace(', such as oats', '') + ' '), el('b', null, Math.round(data.farm.byYear[at][k]) + ' acres'));
          return li;
        }));
        return;
      }
      const p = by[chosen], left = p.left[years[at]];
      name.textContent = 'Field ' + p.field + ' · ' + p.acres + ' acres as mapped';
      now.replaceChildren(el('b', null, years[at] + ': ' + tell.words(p, at) + '. '), left ? data.why[left] : 'The satellite map shows ' + tell.shares(p, at) + '.');
      strip.setAttribute('aria-label', 'Field ' + p.field + ', year by year');
      cells.forEach(({ b, letter }, i) => {
        const colors = tell.colors(p, i), n = colors.length;
        letter.textContent = tell.letters(p, i);
        letter.className = n ? 'fk-n' + n : 'fk-none';
        letter.style.background = n > 1 ? 'linear-gradient(135deg, ' + colors.map((c, k) => c + ' ' + 100 * k / n + '% ' + 100 * (k + 1) / n + '%').join(', ') + ')' : n ? colors[0] : '';
        b.setAttribute('aria-pressed', String(i === at));
        b.setAttribute('aria-label', years[i] + ': ' + tell.words(p, i));
        b.title = years[i] + ': ' + tell.words(p, i);
      });
      sum.textContent = p.summary;
      seen.textContent = 'In the air photos, 2004 to 2025: ' + p.photos.charAt(0).toLowerCase() + p.photos.slice(1) + ' ' + data.checkNote + (p.use === 'strips' ? ' ' + data.stripNote : '');
      print.href = 'fields.html' + o.version + (o.version ? '&' : '?') + 'field=' + p.field;
    }
    function render() { words(); draw(); }

    // ---- Moving around ---------------------------------------------------
    function go(i) {
      if (i < 0 || i >= years.length || i === at) return;
      at = i;
      hint.textContent = 'Tap a field on the map to see its own history.';
      render();
    }
    function select(field) {
      if (field != null && !by[field]) return false;
      chosen = field;
      hint.textContent = 'Tap a field on the map to see its own history.';
      if (!isOpen) return true;
      render();
      root.scrollTop = 0;
      measure();
      o.onSelect(field, field ? by[field].bounds : null);
      return true;
    }
    function find(la, lo) {
      return fields.find((f) => {
        let inside = false;
        for (const r of ringsOf(f.geometry)) {
          for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const [a, b] = r[i], [c, d] = r[j];
            if ((b > la) !== (d > la) && lo < (c - a) * (la - b) / (d - b) + a) inside = !inside;
          }
        }
        return inside;
      });
    }
    function tap(la, lo) {
      if (!isOpen) return false;
      const f = find(la, lo);
      if (f) return select(f.properties.field);
      if (chosen) select(null);
      hint.textContent = 'That spot is not in one of the fields. Tap inside an outline.';
      return false;
    }

    // ---- Opening and closing ---------------------------------------------
    let height = -1;
    const measure = () => {
      const h = isOpen ? root.offsetHeight : 0;
      if (h === height) return;
      height = h;
      o.onToggle(isOpen, h);
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(root);

    function open() {
      if (isOpen) return;
      isOpen = true;
      returnTo = document.activeElement;
      root.hidden = false;
      render();
      title.focus({ preventScroll: true });
      measure();
    }
    function close() {
      if (!isOpen) return;
      isOpen = false;
      wanted++;
      const inside = root.contains(document.activeElement);
      root.hidden = true;
      measure();
      o.onClose();
      if (inside && returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    }

    return {
      element: root, open, close, tap, select,
      showYear(y) {
        const i = years.indexOf(+y);
        if (i < 0) return false;
        go(i);
        return true;
      },
      position: () => ({ year: years[at], field: chosen }),
      isOpen: () => isOpen,
      destroy() {
        close();
        watcher.disconnect();
        root.remove();
        for (const p of pictures.values()) p.then(URL.revokeObjectURL, () => {});
        pictures.clear();
      },
    };
  }

  window.FarmCrops = { create, reader };
})();
