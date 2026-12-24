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
         version: V, from: 'topic-fields', hills: false,
         onShow(s) { stage.image('fields', s.picture); stage.legend(s.legend); },       s.picture is null when it could not be drawn
         onSelect(field, bounds) { if (bounds) stage.fit(bounds); else stage.home(); },
         onClose: stage.done,
       });
       stage.credit(data.credit);  stage.onTap((lat, lon) => { crops.tap(lat, lon); return true; });  crops.open({ field: 5 });
       return { element: crops.element, close() { stage.image('fields', null); crops.close(); crops.destroy(); } };
     }

   WHAT THE READER SEES
     No field chosen: a small bar, at most 22rem wide off phones. Its title says whose estimates are on the map ("2025 crop estimates"); under it
       are the two buttons that step the year, "Choose a field on the map", the list of fields, and "Whole-farm acres", which opens the acres
       of each crop that year with the letters, the stripes, the caveats and "How this was made".
     A field chosen: a sheet that leads with the field ("Field 5 · 55.7 acres as mapped"), the year, and one finding, that year's reading. The
       year-by-year grid, the summary, the photo notes, the caveats and "How this was made" follow below, by scrolling. "Show all fields" goes back
       to the bar. "Print this field's record" opens fields.html in the same tab.
     One "Close" button, which calls onClose. The panel listens for no keys of its own: the host's Escape should do what Close does.
     Nothing is told by color alone: the letters and the stripes are explained in words in the panel and in the legend handed to onShow.
     If the colored picture cannot be made (it is tried again at half the size first), the panel says so, onShow gets picture: null, and the
       legend stops describing colors that are not there. The list of fields and each field's record still work.

   OPTIONS (all optional)
     docked        true: fixed to the bottom right of the window (a sheet along the bottom edge on a phone). false: an ordinary block in the container
     version       '?v=...' to pass on to the print page, so a new script never meets an old one
     from          where the print page should lead back to: 'tour-3', 'tour-3-1', 'topic-fields' or 'tools'. Anything else is dropped
     hills         true: the reader is on the map with hills. Passed on with "from" as "&map=hills"
     onShow(s)     draw this now: a year was chosen or a field picked. See below
     onSelect(field, bounds)   a field was picked (its number and [[south, west], [north, east]]), or null, null for all fields. Also called from
                   open({ field }), and again when the window is turned on its side or upright with a field chosen, so that the map can fit it again
     onClose()     the panel closed: take the picture away
     onAskClose()  optional. "Close" was pressed: the page decides what closes (one field back to all the fields, or the whole panel) and calls close() itself
     onToggle(open, height)    the panel opened, closed or changed height, in CSS pixels
   WHAT onShow RECEIVES
     { year, field: number or null,
       title:   '2025 crop estimates', the name of what is drawn, apart from the photo under it ("2025 crop estimates over the 2023 aerial photo")
       picture: { url, bounds: [[south, west], [north, east]], opacity: 1 }    everything ready drawn: outlines, colors, stripes and letters, on
                a see-through picture that is exact in Web Mercator. This alone is enough for a host. The address is good until destroy().
                null when the picture could not be made; "drawn" is then false
       drawn:   whether there is a picture
       fields:  GeoJSON of the outlines, properties { field, label: [lat, lon], letters }          \  only for a host that would
       style(field) -> { fill, fillOpacity, color, weight, dashArray }                              /  rather draw the shapes itself
       legend:  sections in the form content.js describes. The first is titled like "title" and says in words what each letter and the stripes mean }
   CONTROLLER
     open({ field, year })   opens the panel. Both are optional: with them it opens straight onto that field and year, with no other picture first.
                       Called while open, it moves to them
     close()  destroy()  isOpen()
     tap(lat, lon)     picks the field there. Returns false, and says so in the panel, if there is none
     fieldAt(lat, lon) the number of the field around a place, or null. Changes nothing
     showYear(year)    returns false if there is no such year
     select(field)     a field number, or null for all fields. Returns false if there is no such field
     position()        { year, field }
     element           the panel
   WITHOUT A PANEL
     FarmCrops.fieldAt(data, lat, lon)     the same answer as the controller's, straight from the data (also runs in node)
     FarmCrops.record(field, { version, from, hills })    the address of a field's printable record, as the panel's own link has it
     FarmCrops.reader(data)                how crops are named and lettered, for the print page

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
  const list = (words) => (words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1]);

  // ---- Reading the data. The print page (fields.js) uses these too. ---------------------------------------------------------------
  // "green" is hay and grass added together, which the satellite maps often mix up.
  const WORDS = { corn: 'corn', soybeans: 'soybeans', hay: 'hay', grain: 'small grains', grass: 'pasture or grass', green: 'hay or grass', woods: 'woods', other: 'other' };
  function reader(data) {
    const ids = data.groups.map((g) => g.id), group = Object.fromEntries(data.groups.map((g) => [g.id, g]));
    group.green = { ...group.hay, id: 'green', name: 'Hay or grass' };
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

  // The field around a place, or null. A place is inside when a line from it crosses the outlines an odd number of times, which
  // also holds for a field in several pieces and for a hole in one.
  function featureAt(data, la, lo) {
    return data.fields.features.find((f) => {
      let inside = false;
      for (const r of ringsOf(f.geometry)) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [a, b] = r[i], [c, d] = r[j];
          if ((b > la) !== (d > la) && lo < (c - a) * (la - b) / (d - b) + a) inside = !inside;
        }
      }
      return inside;
    }) || null;
  }
  const fieldAt = (data, la, lo) => { const f = featureAt(data, +la, +lo); return f ? f.properties.field : null; };

  // The address of a field's printable record. "from" is a short name from a fixed list, never an address.
  const FROM = /^(tour-[1-9](-[0-9])?|topic-[a-z]+|tools)$/;
  function record(field, o) {
    const v = (o && o.version) || '', from = o && typeof o.from === 'string' && FROM.test(o.from) ? o.from : '';
    return 'fields.html' + v + (v ? '&' : '?') + 'field=' + field + (from ? '&from=' + from + (o.hills ? '&map=hills' : '') : '');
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
    const o = Object.assign({ docked: true, version: '', from: '', hills: false, onShow() {}, onSelect() {}, onClose() {}, onToggle() {}, onAskClose: null }, options);
    const id = 'fk' + (++made), years = data.years.map((y) => y.year), fields = data.fields.features, tell = reader(data);
    const by = Object.fromEntries(fields.map((f) => [f.properties.field, f.properties]));
    const HINT = 'Choose a field on the map';
    let isOpen = false, at = years.length - 1, chosen = null, returnTo = null, wanted = 0, failed = false;

    // ---- The panel ------------------------------------------------------
    const root = el('section', 'fk' + (o.docked ? ' fk-docked' : ''));
    root.hidden = true;
    root.setAttribute('aria-labelledby', id + '-title');
    const title = el('h2', 'fk-title');
    title.id = id + '-title';
    title.tabIndex = -1;
    const head = el('div', 'fk-head');
    head.append(title, button('fk-pill fk-solid', 'Close', () => (o.onAskClose ? o.onAskClose() : close())));
    const trouble = el('p', 'fk-trouble', 'The colored fields could not be drawn on the map. The list of fields and each field’s record still work.');
    trouble.setAttribute('role', 'status');
    trouble.hidden = true;
    const said = el('p', 'fk-said');                    // for screen readers: the year, when it is stepped
    said.setAttribute('role', 'status');

    const row = el('div', 'fk-row'), year = el('output', 'fk-year'), slider = el('input', 'fk-slider');
    const prev = button('fk-round', '◀', () => go(at - 1, true)), next = button('fk-round', '▶', () => go(at + 1, true));
    prev.setAttribute('aria-label', 'Earlier year');
    next.setAttribute('aria-label', 'Later year');
    Object.assign(slider, { type: 'range', min: 0, max: years.length - 1, step: 1 });
    slider.setAttribute('aria-label', 'Year of the crop estimates');
    slider.addEventListener('input', () => go(+slider.value));
    row.append(prev, year, next, slider);

    const hint = el('p', 'fk-hint', HINT), pick = el('select', 'fk-which');
    pick.setAttribute('aria-label', 'Field shown. Choose one from this list');
    pick.append(new Option('All fields', ''), ...fields.map((f) => new Option('Field ' + f.properties.field, f.properties.field)));
    pick.addEventListener('change', () => select(pick.value ? +pick.value : null));
    const whole = el('div', 'fk-whole'), more = button('fk-more', 'Whole-farm acres', () => {
      whole.hidden = !whole.hidden;
      more.setAttribute('aria-expanded', String(!whole.hidden));
      measure();
    });
    whole.id = id + '-whole';
    whole.hidden = true;
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-controls', whole.id);
    const top = el('div', 'fk-top');
    top.append(row, hint, pick, more);

    // Shown under the acres when no field is chosen, and at the foot of a field's sheet.
    const foot = el('div', 'fk-foot'), method = el('details', 'fk-method');
    method.append(el('summary', null, 'How this was made'), el('p', null, data.label + '. ' + data.method));
    foot.append(el('p', 'fk-seen', data.outlineNote), method);
    root.append(head, trouble, top, whole, said);
    container.append(root);

    // ---- All fields together: acres of each crop that year ------------
    const ORDER = ['corn', 'soybeans', 'grain', 'hay', 'grass', 'woods', 'other', 'none'];
    const NONE = { id: 'none', name: 'Crop unclear', letter: '?', color: 'none' };
    const kind = (k) => (k === 'none' ? NONE : tell.group[k]);
    const plain = (k) => kind(k).name.replace(', such as', ' such as');
    const swatch = (k) => {
      const s = el('i', 'fk-swatch' + (k === 'none' ? ' fk-none' : ''), kind(k).letter);
      if (k !== 'none') s.style.background = kind(k).color;
      s.setAttribute('aria-hidden', 'true');
      return s;
    };
    // What the letters in a set of readings stand for, in words: "C is corn; S is soybeans; ? is a year with no clear crop.".
    const STRIPES = 'Stripes with two or three letters, such as C+S, mean more than one crop was found in the field that year, the largest share first.';
    function spelled(readings) {
      const used = new Set(readings.flat()), parts = [];
      for (const g of data.groups) {
        const both = g.id === 'hay' && used.has('green');
        if (used.has(g.id) || both) parts.push(g.letter + ' is ' + plain(g.id).toLowerCase() + (both ? ', or hay and grass that could not be told apart' : ''));
      }
      if (readings.some((r) => !r.length)) parts.push('? is a year with no clear crop');
      return parts.length ? parts.join('; ') + '.' : '';
    }
    const acresOf = el('p', 'fk-label'), acres = el('ul', 'fk-acres');
    const note = el('p', 'fk-seen', 'The outlined fields add up to ' + Math.round(data.farm.acres) + ' acres. Hay and pasture are hard to tell apart from space, so trust the two together more than either one.');
    whole.append(acresOf, acres, el('p', null, 'On the map each field has the color and the letter of its crop. ' + STRIPES + ' Gray slashes and a question mark mean the crop was unclear.'),
      note, el('p', 'fk-caveat', data.caveat));

    // ---- One field ------------------------------------------------------
    const card = el('div', 'fk-card'), strip = el('div', 'fk-strip'), now = el('p', 'fk-now'), key = el('p', 'fk-key'), sum = el('p', 'fk-sum'), seen = el('p', 'fk-seen');
    strip.setAttribute('role', 'group');
    const cells = years.map((y, i) => {
      const b = button('fk-cell', null, () => go(i)), letter = el('b');
      b.append(letter, el('span', null, '’' + String(y).slice(2)));
      strip.append(b);
      return { b, letter };
    });
    const print = el('a', 'fk-pill fk-print', 'Print this field’s record'), all = button('fk-pill', 'Show all fields', () => select(null));
    const acts = el('div', 'fk-acts');
    acts.append(print, all);
    card.append(now, el('p', 'fk-caveat', data.caveat), acts, el('h3', null, 'Year by year'), key, strip, sum, seen);
    root.insertBefore(card, said);

    // ---- The picture for the map ----------------------------------------
    // Drawn on a canvas in Web Mercator, about 5 feet to the pixel.
    const box = fields.reduce(([[s, w], [n, e]], f) => { const [[a, b], [c, d]] = f.properties.bounds; return [[Math.min(s, a), Math.min(w, b)], [Math.max(n, c), Math.max(e, d)]]; }, [[90, 180], [-90, -180]]);
    const edge = 40, x0 = mx(box[0][1]) - edge, x1 = mx(box[1][1]) + edge, y0 = my(box[0][0]) - edge, y1 = my(box[1][0]) + edge, per = 2.1;
    const size = [Math.round((x1 - x0) / per), Math.round((y1 - y0) / per)];
    const lat = (y) => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI, lon = (x) => x / R * 180 / Math.PI;
    const bounds = [[lat(y0), lon(x0)], [lat(y1), lon(x1)]];
    let paths = null;
    const outlines = () => paths || (paths = fields.map((f) => {
      const p = new Path2D();
      for (const ring of ringsOf(f.geometry)) {
        ring.forEach(([a, b], i) => p[i ? 'lineTo' : 'moveTo']((mx(a) - x0) / (x1 - x0) * size[0], (y1 - my(b)) / (y1 - y0) * size[1]));
        p.closePath();
      }
      return p;
    }));
    // "scale" is 1 for the full picture, or less for a smaller one of the same ground where the full one is more than the device can hold.
    const paintPicture = (i, field, scale) => new Promise((ok, no) => {
      const c = document.createElement('canvas'), x = c.getContext('2d'), shapes = outlines();
      [c.width, c.height] = size.map((v) => Math.round(v * scale));
      x.scale(c.width / size[0], c.height / size[1]);
      x.lineJoin = 'round';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      fields.forEach((f, k) => {
        const p = f.properties, mine = p.field === field;
        x.globalAlpha = field && !mine ? .4 : .78;
        x.fillStyle = paint(x, tell.colors(p, i), 13);
        x.fill(shapes[k], 'evenodd');
        x.globalAlpha = 1;
        x.lineWidth = mine ? 13 : 7;
        x.strokeStyle = '#101010';
        x.stroke(shapes[k]);
        x.lineWidth = mine ? 8 : 3;
        x.strokeStyle = mine ? '#ffd23f' : '#ffffff';
        x.stroke(shapes[k]);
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
      c.toBlob((b) => (b ? ok(URL.createObjectURL(b)) : no(new Error('picture'))), 'image/png');
    });
    const pictures = new Map();
    function picture(i, field) {
      const key = i + '/' + (field || '');
      if (!pictures.has(key)) {
        const got = paintPicture(i, field, 1).catch(() => paintPicture(i, field, .5));
        got.catch(() => pictures.delete(key));           // a failure is forgotten, so the next step tries again
        pictures.set(key, got);
      }
      return pictures.get(key);
    }

    // The legend names only what is on the map that year, and says nothing of colors when there is no picture.
    function legend(i, drawn) {
      const name = years[i] + ' crop estimates';
      if (!drawn) return [{ title: name, open: true, how: trouble.textContent + ' ' + data.caveat, keys: [] }];
      const readings = fields.map((f) => f.properties.reading[i]), used = new Set(readings.flat()), keys = [];
      for (const g of data.groups) {
        const both = g.id === 'hay' && used.has('green');
        if (used.has(g.id) || both) keys.push({ fill: g.color, text: g.letter + ': ' + g.name + (both ? ', or hay and grass that could not be told apart' : '') });
      }
      if (readings.some((r) => r.length > 1)) keys.push({ fill: '#ffffff', pattern: 'lines', text: STRIPES });
      if (readings.some((r) => !r.length)) keys.push({ fill: '#c9cfca', pattern: 'lines', text: '?: Crop unclear that year (gray slashes)' });
      return [{ title: name, open: true, keys, how: data.label + '. Each field has the color and the letter of the crop found there in ' + years[i] + ': ' + spelled(readings) + ' ' + data.caveat }];
    }

    async function draw() {
      const turn = ++wanted, i = at, field = chosen;
      let url = null;
      try { url = await picture(i, field); } catch (e) { url = null; }
      if (turn !== wanted || !isOpen) return;                     // only the newest request counts, however fast the slider moves
      failed = !url;
      trouble.hidden = !failed;
      measure();
      o.onShow({
        year: years[i], field, title: years[i] + ' crop estimates', drawn: !failed, picture: url && { url, bounds, opacity: 1 }, legend: legend(i, !failed),
        fields: { type: 'FeatureCollection', features: fields.map((f) => ({ type: 'Feature', id: f.id, geometry: f.geometry, properties: { field: f.properties.field, label: f.properties.label, letters: tell.letters(f.properties, i) } })) },
        style(n) {
          const colors = tell.colors(by[n], i);
          return { fill: colors[0] || '#c9cfca', fillOpacity: colors.length ? .65 : .4, color: n === field ? '#ffd23f' : '#ffffff', weight: n === field ? 4 : 2, dashArray: colors.length === 1 ? null : '7 5' };
        },
      });
    }

    function words() {
      const p = chosen ? by[chosen] : null;
      root.classList.toggle('fk-one', Boolean(p));
      root.classList.toggle('fk-all', !p);
      title.textContent = p ? 'Field ' + p.field + ' · ' + p.acres + ' acres as mapped' : years[at] + ' crop estimates';
      year.textContent = years[at];
      slider.value = at;
      slider.setAttribute('aria-valuetext', years[at]);
      prev.disabled = at === 0;
      next.disabled = at === years.length - 1;
      pick.value = chosen || '';
      card.hidden = !p;
      more.hidden = hint.hidden = Boolean(p);
      whole.hidden = Boolean(p) || more.getAttribute('aria-expanded') !== 'true';
      (p ? card : whole).append(foot);
      if (!p) {
        acresOf.textContent = 'All ' + fields.length + ' fields together in ' + years[at] + ':';
        acres.replaceChildren(...ORDER.filter((k) => data.farm.byYear[at][k] >= 1).map((k) => {
          const li = el('li');
          li.append(swatch(k), el('span', null, plain(k) + ' '), el('b', null, Math.round(data.farm.byYear[at][k]) + ' acres'));
          return li;
        }));
        return;
      }
      const left = p.left[years[at]];
      now.replaceChildren(el('b', null, years[at] + ' estimate: ' + tell.words(p, at) + '. '), left ? data.why[left] : 'The satellite map shows ' + tell.shares(p, at) + '.');
      key.textContent = 'The letters: ' + spelled(p.reading) + ' ' + STRIPES;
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
      print.href = record(p.field, o);
    }
    function render() { words(); draw(); }

    // ---- Moving around ---------------------------------------------------
    function go(i, aloud) {
      if (i < 0 || i >= years.length || i === at) return;
      const held = document.activeElement;
      at = i;
      hint.textContent = HINT;
      render();
      if (aloud) said.textContent = chosen ? years[at] + ': ' + tell.words(by[chosen], at) : years[at] + ' crop estimates';
      if (held && held.disabled) title.focus({ preventScroll: true });            // the first or last year: its button has just gone gray
    }
    function select(field) {
      if (field != null && !by[field]) return false;
      const within = root.contains(document.activeElement);
      chosen = field;
      hint.textContent = HINT;
      if (!isOpen) return true;
      render();
      root.scrollTop = 0;
      if (within && !document.activeElement.getClientRects().length) title.focus({ preventScroll: true });        // "Show all fields" has gone with the sheet
      measure();
      o.onSelect(field, field ? by[field].bounds : null);
      return true;
    }
    function tap(la, lo) {
      if (!isOpen) return false;
      const n = fieldAt(data, la, lo);
      if (n) return select(n);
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
    // Turned on its side or upright, the window has another shape and the chosen field may be out of sight: let the map fit it again.
    const upright = matchMedia('(orientation: portrait)');
    let turning = 0;
    const turned = () => {
      clearTimeout(turning);
      turning = setTimeout(() => { if (isOpen && chosen) o.onSelect(chosen, by[chosen].bounds); }, 300);
    };
    upright.addEventListener('change', turned);

    function open(start) {
      const i = start && start.year != null ? years.indexOf(+start.year) : -1, field = start && start.field != null && by[start.field] ? +start.field : null;
      if (isOpen) {
        if (i >= 0) go(i);
        if (field && field !== chosen) select(field);
        return;
      }
      if (i >= 0) at = i;
      if (field) chosen = field;
      isOpen = true;
      returnTo = document.activeElement;
      root.hidden = false;
      render();
      title.focus({ preventScroll: true });
      measure();
      if (field) o.onSelect(field, by[field].bounds);
    }
    function close() {
      if (!isOpen) return;
      isOpen = false;
      wanted++;
      clearTimeout(turning);
      const inside = root.contains(document.activeElement);
      root.hidden = true;
      measure();
      o.onClose();
      if (inside && returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    }

    return {
      element: root, open, close, tap, select,
      fieldAt: (la, lo) => fieldAt(data, la, lo),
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
        upright.removeEventListener('change', turned);
        root.remove();
        for (const p of pictures.values()) p.then(URL.revokeObjectURL, () => {});
        pictures.clear();
      },
    };
  }

  window.FarmCrops = { create, reader, fieldAt, record };
})();
