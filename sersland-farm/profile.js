/* Hill profile and trip playback for the recorded route. No dependencies, knows nothing about any map.

   HOW TO USE IT
     <link rel="stylesheet" href="profile.css">   after style.css (it borrows that page's colors)
     <script src="profile.js"></script>            before the page's own script; defines window.FarmProfile

     const data = await (await fetch('data/profile.json')).json();
     const trip = FarmProfile.create(document.body, data, {
       onMove(p) { marker.setLatLng([p.lat, p.lon]); if (p.playing && p.follow) map.panTo([p.lat, p.lon], { animate: false }); }
     });
     routeLine.on('click', (e) => trip.seekToNearest(e.latlng.lat, e.latlng.lng));

   FarmProfile.create(container, data, options) adds one panel to the container and returns a controller.
   OPTIONS (all optional)
     docked        true: a sheet fixed to the bottom of the window. false: an ordinary block in the container
     open          true: start open. false: start as a small "Hills along the ride" button
     follow        true: how "Follow on the map" starts
     speed         60: starting playback speed, one of 15, 30, 60, 120 times real time
     miles         0: starting place
     onMove(p)     the place changed: once at the start, then on every drag, hover, key press and playback frame
     onFollow(on)  the reader changed "Follow on the map" (p.follow always carries the current state)
     onPlay(on)    playback started or stopped
     onToggle(open, height)  fires at the start and whenever the panel opened, closed or changed height; height in CSS pixels, for making room on the map
   onMove and onToggle first fire while create() is still running, before it has returned the controller.
   WHAT onMove RECEIVES
     { index, lat, lon, miles, seconds, groundFt, gradePct, treeFt, woods, mph, stopped (0, or seconds the stop lasted),
       heading (degrees from north), earlierMile (null, or where this ground was first driven),
       returnTrip (that ground, the other way),
       playing, follow, preview }
     preview is true while a mouse only hovers over the chart; when it leaves, onMove fires again with the real place.
   CONTROLLER
     seek(miles)                      go to a distance
     seekToNearest(lat, lon, hint)    go to the closest point of the route. Where the route was driven more than once,
                                      picks the pass nearest to `hint` (a sample index; the current place if left out).
                                      Returns { index, miles, feet (how far off the route), others: [miles of the other passes] }
     play() pause() restart()         playback; play() at the end starts over
     open() close()                   close() also pauses
     position()                       what onMove last received
     path()                           [[lat, lon], ...] for all samples; path()[p.index] is the sample just passed
     destroy()                        removes the panel, listeners and timers
   Playback keeps the recorded order and timing. A stop of 30 seconds or longer is not waited out: it is held on
   screen for at most 1.5 seconds with a "Stopped here ..." note while the clock runs through it. Nothing plays by itself.

   DATA: data/profile.json, built by tools/build_profile.py. Samples are 4 m (13.1 ft) apart; `columns` in the file explains
   each list. lat, lon and sec are stored as a first value followed by differences. `summary` holds the totals, each with
   its value, unit, basis (measured, calculated or estimated) and how it was worked out. FarmProfile.decode(data) unpacks it. */
(function () {
  'use strict';
  const SPEEDS = [15, 30, 60, 120];
  const LONG_STOP = 30, HOLD = 1.5;      // seconds of the trip; most seconds on screen
  const M_PER_DEG = 111132, FT = 3.28084;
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
  const num = (v) => Math.round(v).toLocaleString('en-US');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const clock = (s) => {
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (n) => String(n).padStart(2, '0');
    return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
  };
  const spoken = (s) => {
    s = s >= 3600 ? Math.round(s / 60) * 60 : Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, parts = [];
    if (h) parts.push(h + ' h');
    if (m) parts.push(m + ' min');
    if (!h && s % 60) parts.push(s % 60 + ' s');
    return parts.join(' ') || '0 s';
  };
  const slope = (g) => (Math.abs(g) < 2 ? 'Nearly level' : g > 0 ? 'Uphill ' + Math.round(g) + '%' : 'Downhill ' + Math.round(-g) + '%');

  function decode(data) {
    const run = (list, scale) => {
      const out = new Float64Array(list.length);
      let v = 0;
      for (let i = 0; i < list.length; i++) { v += list[i]; out[i] = v / scale; }
      return out;
    };
    const n = data.count, miles = new Float64Array(n), woods = new Uint8Array(n);
    for (let i = 0; i < n; i++) miles[i] = Math.min(i * data.stepMiles, data.lengthMiles);
    miles[n - 1] = data.lengthMiles;
    data.woods.forEach((r, i) => woods.fill(r[1], r[0], i + 1 < data.woods.length ? data.woods[i + 1][0] : n));
    return { n, miles, woods, lat: run(data.lat, 1e6), lon: run(data.lon, 1e6), sec: run(data.sec, 10), ground: data.ground, grade: data.grade, tree: data.tree, mph: data.mph };
  }

  /* Fractional position of v in an ascending list. */
  function find(list, v) {
    let a = 0, b = list.length - 1;
    if (v <= list[0]) return 0;
    if (v >= list[b]) return b;
    while (b - a > 1) { const m = (a + b) >> 1; if (list[m] <= v) a = m; else b = m; }
    return a + (v - list[a]) / (list[b] - list[a]);
  }

  function create(container, data, options) {
    const opt = Object.assign({ docked: true, open: true, follow: true, speed: 60, miles: 0 }, options);
    const d = decode(data), last = d.n - 1, sum = data.summary, id = 'fp' + (++made);
    const longStops = data.stops.filter((s) => s.seconds >= LONG_STOP);
    let sec = 0, shownSec = 0, preview = false, playing = false, frame = 0, tick = 0, isOpen = true, dead = false;
    let follow = opt.follow, rate = SPEEDS.includes(+opt.speed) ? +opt.speed : 60, now = null, box = null, dragging = null, lastNote = '', noteUntil = 0;

    /* ---- Panel ---- */
    const root = el('section', 'fp' + (opt.docked ? ' fp-docked' : ''));
    root.setAttribute('aria-label', 'Hills along the ride, and its replay');
    const head = el('div', 'fp-head');
    const title = el('h2', 'fp-title', 'Hills along the ride');
    const totals = el('p', 'fp-totals', sum.distance.value.toFixed(1) + ' miles in ' + spoken(sum.elapsed.value) + ', climbing about ' + num(Math.round(sum.ascentFt.value / 100) * 100) + ' feet');
    const toggle = button('fp-pill fp-toggle', 'Hide', () => (isOpen ? api.close() : api.open()));
    toggle.setAttribute('aria-controls', id + '-body');

    const body = el('div', 'fp-body');
    body.id = id + '-body';
    const read = el('div', 'fp-read'), cells = {};
    [['miles', 'Distance'], ['ground', 'Height'], ['mph', 'Speed'], ['time', 'Time'], ['grade', 'Slope'], ['cover', 'Beside the trail']].forEach(([k, label]) => {
      const c = el('div', 'fp-cell fp-' + k);
      c.append(el('span', 'fp-label', label), cells[k] = el('b', 'fp-value'));
      read.append(c);
    });

    const chart = el('div', 'fp-chart');
    const canvas = el('canvas'), cursor = el('div', 'fp-cursor'), dot = el('i', 'fp-dot'), note = el('div', 'fp-note');
    canvas.setAttribute('aria-hidden', 'true');
    cursor.append(dot);
    note.setAttribute('role', 'status');
    chart.tabIndex = 0;
    chart.setAttribute('role', 'slider');
    chart.setAttribute('aria-label', 'Place along the 2021 ride, in miles. Arrow keys move along it.');
    chart.setAttribute('aria-valuemin', '0');
    chart.setAttribute('aria-valuemax', data.lengthMiles.toFixed(2));
    chart.setAttribute('aria-describedby', id + '-text');
    chart.append(canvas, cursor);
    const plot = el('div', 'fp-plot');
    plot.append(chart);
    const story = el('p', 'fp-hidden', summaryText());
    story.id = id + '-text';

    const bar = el('div', 'fp-bar');
    const play = button('fp-pill fp-main', '', () => (playing ? api.pause() : api.play()));
    const again = button('fp-pill fp-restart', '', () => api.restart());
    again.append(el('i', '', '↺'), el('span', '', 'Restart'));
    again.setAttribute('aria-label', 'Restart');
    const pace = el('label', 'fp-speed');
    const pick = el('select');
    pick.setAttribute('aria-label', 'Playback speed');
    SPEEDS.forEach((s) => pick.add(new Option(s + '×', s, false, s === rate)));
    pick.addEventListener('change', () => { rate = +pick.value; });
    pace.append(el('span', '', 'Playback'), pick);
    const followLabel = el('label', 'fp-check'), followBox = el('input');
    followBox.type = 'checkbox';
    followBox.checked = follow;
    followBox.addEventListener('change', () => { follow = followBox.checked; if (opt.onFollow) opt.onFollow(follow); move(); });
    const followText = el('span', '', 'Follow');
    followText.append(el('span', 'fp-wide', ' on the map'));
    followLabel.append(followBox, followText);
    head.append(title, totals, followLabel, toggle);
    const more = button('fp-pill fp-more', '', () => {
      facts.hidden = !facts.hidden;
      more.setAttribute('aria-expanded', String(!facts.hidden));
      root.classList.toggle('fp-tall', !facts.hidden);
      body.scrollTop = 0;
    });
    more.append(el('span', 'fp-short', 'Key and facts'), el('span', 'fp-long', 'Trip facts'));
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-controls', id + '-facts');
    bar.append(play, again, pace, more);

    const key = el('ul', 'fp-key');
    key.setAttribute('aria-label', 'What the chart shows');
    [['trees', 'Trees'], ['ground', 'Ground'], ['woods', 'In the woods'], ['again', 'Previously traveled'], ['sink', 'Sinkhole'], ['steep', 'Steepest hills']].forEach(([k, t]) => {
      const li = el('li');
      if (k !== 'steep') li.append(el('i', 'fp-swatch fp-s-' + k));
      else li.append(el('i', 'fp-steeps', '▲▼'));
      li.append(el('span', '', t));
      key.append(li);
    });
    const facts = tripFacts();
    facts.id = id + '-facts';
    facts.hidden = true;
    body.append(read, plot, story, bar, key, facts);
    root.append(head, note, body);
    container.append(root);

    /* ---- Words ---- */
    function summaryText() {
      const up = data.steepest.up[0], down = data.steepest.down[0];
      return 'A side-by-side trip of ' + sum.distance.value + ' miles, taking ' + spoken(sum.elapsed.value) + ' with about ' + Math.round(sum.stopped.value / 60) + ' minutes of stops. The ground runs between ' +
        num(sum.lowFt.value) + ' and ' + num(sum.highFt.value) + ' feet above sea level, and the trip climbs about ' + num(Math.round(sum.ascentFt.value / 100) * 100) + ' feet in all. The steepest climb is ' + up.gradePct + ' percent at mile ' +
        up.mile.toFixed(1) + '; the steepest descent is ' + -down.gradePct + ' percent at mile ' + down.mile.toFixed(1) + '. About ' + sum.woodsPct.value + ' percent of the route is in woods, and it passes ' + sum.sinkholes.value + ' mapped sinkholes.';
    }

    function tripFacts() {
      const f = el('div', 'fp-facts'), row = (name, text, x) => {
        const tr = el('tr'), th = el('th', '', name), td = el('td');
        th.scope = 'row';
        td.append(el('b', '', text), document.createTextNode(' ' + x.basis), el('small', '', x.how));
        tr.append(th, td);
        table.append(tr);
      };
      const table = el('table');
      row('Distance', sum.distance.value + ' miles', sum.distance);
      row('Whole time', spoken(sum.elapsed.value), sum.elapsed);
      row('Moving', 'about ' + Math.round(sum.moving.value / 60) + ' min', sum.moving);
      row('Stopped', 'about ' + Math.round(sum.stopped.value / 60) + ' min', sum.stopped);
      row('Average speed', sum.averageMph.value + ' mph', sum.averageMph);
      row('Average while moving', 'about ' + sum.movingMph.value + ' mph', sum.movingMph);
      row('Top speed', 'about ' + sum.topMph.value + ' mph', sum.topMph);
      row('Lowest ground', num(sum.lowFt.value) + ' ft', sum.lowFt);
      row('Highest ground', num(sum.highFt.value) + ' ft', sum.highFt);
      row('Total climb', 'about ' + num(Math.round(sum.ascentFt.value / 100) * 100) + ' ft', sum.ascentFt);
      row('Total descent', 'about ' + num(Math.round(sum.descentFt.value / 100) * 100) + ' ft', sum.descentFt);
      row('In the woods', sum.woodsPct.value + '%', sum.woodsPct);
      row('Sinkholes passed', String(sum.sinkholes.value), sum.sinkholes);
      row('Previously traveled', sum.retracedMiles.value + ' miles', sum.retracedMiles);

      const places = (heading, list) => {
        const wrap = el('div', 'fp-chips');
        list.forEach(([text, mile]) => wrap.append(button('fp-pill', text, () => { api.pause(); api.seek(mile); })));
        f.append(el('h3', '', heading), wrap);
      };
      places('Steepest hills', data.steepest.up.concat(data.steepest.down).map((s) =>
        [(s.gradePct > 0 ? '▲ Up ' : '▼ Down ') + Math.abs(s.gradePct) + '% at mile ' + s.mile.toFixed(1), (s.mile + s.endMile) / 2]));
      f.append(el('p', '', 'Each is measured across ' + data.steepest.up[0].feet + ' feet of trail.'));
      places('Longer stops', longStops.map((s) => ['Mile ' + s.mile.toFixed(1) + ', ' + spoken(s.seconds), s.mile]));
      f.append(el('h3', '', 'The numbers'), table,
        el('p', '', 'Speed and time are from the GPS recording. Heights and trees are from the laser survey of April 2020, read at the GPS position, which can be 30 feet or so off under trees. On a hillside that can make a slope look a little steeper or gentler than the trail is.'),
        el('p', '', 'The tallest tree within 13 feet is shown; near buildings it can be a roof. The chart is much taller than it should be for its length, so hills look steeper than they are.'),
        el('p', '', 'During playback, stops of ' + LONG_STOP + ' seconds or more go by in about a second and a half.'));
      return f;
    }

    /* ---- Chart ---- */
    const loFt = Math.floor((sum.lowFt.value - 10) / 10) * 10;
    let hiFt = 0;
    for (let i = 0; i <= last; i++) hiFt = Math.max(hiFt, d.ground[i] + d.tree[i]);
    hiFt = Math.ceil((hiFt + 6) / 10) * 10;

    function draw() {
      const w = Math.round(chart.clientWidth), h = Math.round(chart.clientHeight);
      if (dead || !w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3), css = getComputedStyle(root), c = (n) => css.getPropertyValue('--fp-' + n).trim();
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const g = canvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const small = w < 560, L = 46, R = 10, T = 14, axis = 20, band = 7, bot = h - axis - band - 9;
      box = { L, w: w - L - R, T, bot, h, X: (m) => L + m / data.lengthMiles * (w - L - R), Y: (f) => bot - (f - loFt) / (hiFt - loFt) * (bot - T) };
      const { X, Y } = box, font = '13px system-ui, sans-serif';
      g.font = font;
      const line = (val) => { g.beginPath(); for (let i = 0; i <= last; i++) g.lineTo(X(d.miles[i]), Y(val(i))); };
      const fill = (color) => { g.lineTo(X(d.miles[last]), bot); g.lineTo(X(0), bot); g.closePath(); g.fillStyle = color; g.fill(); };

      line((i) => d.ground[i] + d.tree[i]);
      fill(c('tree'));
      line((i) => d.ground[i]);
      fill(c('ground'));

      const every = bot - T < 90 ? 100 : 50;
      g.lineWidth = 1;
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      for (let f = Math.ceil(loFt / every) * every; f < hiFt; f += every) {
        const y = Math.round(Y(f)) + .5;
        g.strokeStyle = c('grid');
        g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke();
        if (y > T - 4) { g.fillStyle = c('muted'); g.fillText(num(f), L - 6, y); }
      }
      g.fillStyle = c('muted');
      g.textAlign = 'left';
      g.fillText('feet', 2, 7);

      line((i) => d.ground[i]);
      g.strokeStyle = c('ink');
      g.lineWidth = small ? 1.5 : 2;
      g.lineJoin = 'round';
      g.stroke();

      /* Steepest hills: a heavier stroke, with a triangle clear of the trees. */
      data.steepest.up.concat(data.steepest.down).forEach((s) => {
        const a = Math.round(s.mile / data.stepMiles), b = Math.round(s.endMile / data.stepMiles), up = s.gradePct > 0;
        g.beginPath();
        for (let i = a; i <= b; i++) g.lineTo(X(d.miles[i]), Y(d.ground[i]));
        g.strokeStyle = c('steep');
        g.lineWidth = 5;
        g.stroke();
        let top = 0;
        for (let i = Math.max(0, a - 30); i <= Math.min(last, b + 30); i++) top = Math.max(top, d.ground[i] + d.tree[i]);
        const x = X((s.mile + s.endMile) / 2), y = Math.max(8, Y(top) - 9), k = up ? 1 : -1;
        g.beginPath(); g.moveTo(x, y - 6 * k); g.lineTo(x + 6.5, y + 5 * k); g.lineTo(x - 6.5, y + 5 * k); g.closePath();
        g.strokeStyle = c('surface'); g.lineWidth = 3; g.stroke();
        g.fillStyle = c('steep'); g.fill();
      });

      /* Sinkholes: ticks standing on the floor of the chart. */
      data.sinkholes.forEach((s) => {
        const x = X(s.mile);
        g.strokeStyle = c('surface'); g.lineWidth = 4;
        g.beginPath(); g.moveTo(x, bot); g.lineTo(x, bot - 10); g.stroke();
        g.strokeStyle = c('sink'); g.lineWidth = 2;
        g.beginPath(); g.moveTo(x, bot); g.lineTo(x, bot - 10); g.stroke();
      });

      /* Under the chart: woods, then stretches driven before. */
      const y0 = bot + 2;
      g.fillStyle = c('open');
      g.fillRect(L, y0, w - L - R, band);
      g.fillStyle = c('woods');
      data.woods.forEach((r, i) => {
        if (!r[1]) return;
        const a = X(d.miles[r[0]]), b = X(d.miles[i + 1 < data.woods.length ? data.woods[i + 1][0] : last]);
        g.fillRect(a, y0, b - a, band);
      });
      g.fillStyle = c('again');
      data.retraced.forEach((r) => g.fillRect(X(r.mile), y0 + band + 2, X(r.endMile) - X(r.mile), 3));

      g.fillStyle = c('muted');
      g.textBaseline = 'alphabetic';
      const step = w < 460 ? 2 : 1;
      for (let m = 0; m <= data.lengthMiles; m += step) {
        g.fillRect(Math.round(X(m)), y0 + band, 1, 4);
        const lastOne = m + step > data.lengthMiles;
        g.textAlign = m === 0 ? 'left' : lastOne ? 'right' : 'center';
        g.fillText(m === 0 ? 'Mile 0' : String(m), X(m) + (m === 0 ? -8 : lastOne ? 7 : 0), h - 3);
      }
      place();
    }

    function place() {
      if (!box || !now) return;
      cursor.style.transform = 'translateX(' + box.X(now.miles).toFixed(1) + 'px)';
      cursor.style.top = '0px';
      cursor.style.height = box.bot + 'px';
      dot.style.top = box.Y(now.groundFt).toFixed(1) + 'px';
    }

    /* ---- Position ---- */
    function at(seconds) {
      const f = find(d.sec, seconds), i = Math.min(Math.floor(f), last), j = Math.min(i + 1, last), u = f - i;
      const mix = (a) => a[i] + (a[j] - a[i]) * u, miles = mix(d.miles);
      const a = Math.max(0, i - 2), b = Math.min(last, i + 3), k = Math.cos(d.lat[i] * Math.PI / 180);
      const before = data.retraced.find((r) => miles >= r.mile && miles <= r.endMile);
      const stop = data.stops.find((s) => seconds >= s.start && seconds <= s.start + s.seconds);
      return {
        index: i, lat: mix(d.lat), lon: mix(d.lon), miles, seconds, groundFt: mix(d.ground), gradePct: mix(d.grade), treeFt: mix(d.tree), woods: !!d.woods[i],
        mph: stop ? 0 : mix(d.mph), stopped: stop ? stop.seconds : 0,
        heading: (Math.atan2((d.lon[b] - d.lon[a]) * k, d.lat[b] - d.lat[a]) * 180 / Math.PI + 360) % 360,
        earlierMile: before ? before.firstMile + (before.firstEndMile - before.firstMile) * (miles - before.mile) / (before.endMile - before.mile) : null,
        returnTrip: !!(before && before.returnTrip), playing, follow, preview
      };
    }

    function set(node, text) { if (node.textContent !== text) node.textContent = text; }

    function move(seconds, isPreview) {
      preview = !!isPreview;
      if (seconds != null) { shownSec = clamp(seconds, 0, d.sec[last]); if (!preview) sec = shownSec; }
      now = at(shownSec);
      const p = now;
      set(cells.miles, 'Mile ' + p.miles.toFixed(2));
      set(cells.ground, num(p.groundFt) + ' ft');
      set(cells.mph, p.stopped ? 'Stopped' : Math.round(p.mph) + ' mph');
      set(cells.time, clock(p.seconds));
      set(cells.grade, slope(p.gradePct));
      set(cells.cover, (p.woods ? 'Woods' : 'Open') + (p.treeFt >= 10 ? ', trees ' + Math.round(p.treeFt) + ' ft' : ''));
      place();
      const t = performance.now();
      let say = '';
      if (p.stopped >= LONG_STOP) { say = 'Stopped here ' + spoken(p.stopped); noteUntil = t + 1200; }
      else if (playing && t < noteUntil && lastNote.startsWith('Stopped')) say = lastNote;
      else if (p.earlierMile != null) say = (p.returnTrip ? 'Return trip' : 'Previously traveled') + ': same ground as mile ' + p.earlierMile.toFixed(1);
      if (say !== lastNote) {
        /* The mile counts along while the words stay put; only new words are read out. */
        note.setAttribute('aria-live', say.split(':')[0] === lastNote.split(':')[0] ? 'off' : 'polite');
        note.textContent = lastNote = say;
      }
      if (!playing || t - tick > 1000) {
        tick = t;
        chart.setAttribute('aria-valuenow', p.miles.toFixed(2));
        chart.setAttribute('aria-valuetext', 'Mile ' + p.miles.toFixed(2) + ', ' + num(p.groundFt) + ' feet, ' + slope(p.gradePct).toLowerCase() + ', ' + (p.woods ? 'woods' : 'open ground') + ', ' + (p.stopped ? 'stopped' : Math.round(p.mph) + ' miles an hour') + ', ' + spoken(p.seconds) + ' into the trip');
      }
      if (opt.onMove) opt.onMove(p);
    }
    const seekMiles = (m) => move(timeAt(m));
    const timeAt = (m) => { const f = find(d.miles, m), i = Math.floor(f), j = Math.min(i + 1, last); return d.sec[i] + (d.sec[j] - d.sec[i]) * (f - i); };

    /* ---- Playback ---- */
    let then = 0;
    function step(t) {
      if (!playing) return;
      let real = Math.min(.25, Math.max(0, t - then) / 1000), s = sec;
      then = t;
      while (real > 1e-6 && s < d.sec[last]) {           // run up to the next edge of a long stop at each stop's own speed
        const stop = longStops.find((q) => s < q.start + q.seconds - 1e-6), inside = stop && s >= stop.start - 1e-6;
        const edge = !stop ? d.sec[last] : inside ? stop.start + stop.seconds : stop.start;
        const speed = inside ? Math.max(rate, stop.seconds / HOLD) : rate, need = (edge - s) / speed;
        if (need > real) { s += real * speed; real = 0; } else { s = edge; real -= need; }
      }
      if (s >= d.sec[last]) { setPlaying(false); move(d.sec[last]); return; }
      move(s);
      frame = requestAnimationFrame(step);
    }
    function setPlaying(on) {
      const changed = on !== playing;
      playing = on;
      cancelAnimationFrame(frame);
      play.textContent = on ? '❚❚ Pause' : '▶ Play';
      if (changed && opt.onPlay) opt.onPlay(on);
    }

    /* ---- Pointer and keys ---- */
    const milesAt = (e) => clamp((e.clientX - chart.getBoundingClientRect().left - box.L) / box.w, 0, 1) * data.lengthMiles;
    chart.addEventListener('pointerdown', (e) => {
      if (!box || (e.pointerType === 'mouse' && e.button)) return;
      dragging = { id: e.pointerId, resume: playing, from: now.preview ? at(sec).miles : now.miles };
      try { chart.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
      if (playing) setPlaying(false);
      seekMiles(milesAt(e));
    });
    chart.addEventListener('pointermove', (e) => {
      if (!box) return;
      if (dragging) { if (e.pointerId === dragging.id) seekMiles(milesAt(e)); } else if (e.pointerType === 'mouse' && !playing) move(timeAt(milesAt(e)), true);
    });
    const release = (e) => {
      if (!dragging || e.pointerId !== dragging.id) return;
      const resume = dragging.resume, from = dragging.from;
      dragging = null;
      if (e.type === 'pointercancel' && from != null) seekMiles(from);          // the browser took the finger for scrolling: back to where it was
      if (resume) api.play(); else move();
    };
    chart.addEventListener('pointerup', release);
    chart.addEventListener('pointercancel', release);
    chart.addEventListener('pointerleave', () => { if (preview && !dragging) move(sec); });
    chart.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const small = e.shiftKey ? .01 : .05, m = now.preview ? at(sec).miles : now.miles;
      const to = { ArrowRight: m + small, ArrowUp: m + small, ArrowLeft: m - small, ArrowDown: m - small, PageUp: m + .5, PageDown: m - .5, Home: 0, End: data.lengthMiles }[e.key];
      if (to != null) seekMiles(clamp(to, 0, data.lengthMiles));
      else if (e.key === ' ') { if (playing) api.pause(); else api.play(); } else return;
      e.preventDefault();
      e.stopPropagation();
    });

    /* ---- Controller ---- */
    function toggled(on) {
      isOpen = on;
      root.classList.toggle('fp-closed', !on);
      body.hidden = !on;
      toggle.textContent = on ? 'Hide' : 'Show';
      toggle.setAttribute('aria-label', on ? 'Hide the panel of the 2021 ride' : 'Show the panel of the 2021 ride');
      toggle.setAttribute('aria-expanded', String(on));
      if (on) draw();
      tell();
    }
    let told = '';
    function tell() {
      const h = Math.round(root.getBoundingClientRect().height), state = isOpen + ' ' + h;
      if (state !== told) { told = state; if (opt.onToggle) opt.onToggle(isOpen, h); }
    }
    const api = {
      seek(miles) { if (Number.isFinite(+miles)) seekMiles(clamp(+miles, 0, data.lengthMiles)); },
      seekToNearest(lat, lon, hint) {
        const k = Math.cos(lat * Math.PI / 180), far = (i) => Math.hypot(d.lat[i] - lat, (d.lon[i] - lon) * k) * M_PER_DEG;
        const want = hint == null ? at(sec).index : hint;
        let best = Infinity;
        for (let i = 0; i <= last; i++) best = Math.min(best, far(i));
        /* Each separate pass within GPS wander (12 m) of the closest one is a candidate, at its own closest point. */
        const passes = [];
        let run = null;
        for (let i = 0; i <= last; i++) {
          const m = far(i);
          if (m > best + 12) continue;
          if (run && i - run.end <= 12) { run.end = i; if (m < run.m) { run.m = m; run.i = i; } } else passes.push(run = { i, m, end: i });
        }
        const pick = passes.reduce((a, b) => (Math.abs(b.i - want) < Math.abs(a.i - want) ? b : a));
        seekMiles(d.miles[pick.i]);
        return { index: pick.i, miles: d.miles[pick.i], feet: pick.m * FT, others: passes.filter((p) => p !== pick).map((p) => d.miles[p.i]) };
      },
      play() {
        if (dead) return;
        if (sec >= d.sec[last] - .05) move(0);
        setPlaying(true);
        move(sec);
        then = performance.now();
        frame = requestAnimationFrame(step);
      },
      pause() { if (dead) return; const was = playing; setPlaying(false); if (was) move(sec); },
      restart() { const was = playing; move(0); if (was) api.play(); },
      open() { if (!dead && !isOpen) toggled(true); },
      close() { if (!dead && isOpen) { api.pause(); toggled(false); } },
      position: () => now,
      path: () => Array.from(d.lat, (v, i) => [v, d.lon[i]]),
      element: root,
      destroy() {
        if (dead) return;
        setPlaying(false);
        dead = true;
        sizes.disconnect();
        dark.removeEventListener('change', draw);
        root.remove();
      }
    };

    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', draw);
    const sizes = new ResizeObserver(() => {
      if (isOpen && (!box || chart.clientWidth !== sizes.w || chart.clientHeight !== sizes.h)) { sizes.w = chart.clientWidth; sizes.h = chart.clientHeight; draw(); }
      tell();
    });
    setPlaying(false);
    toggled(opt.open !== false);
    seekMiles(clamp(+opt.miles || 0, 0, data.lengthMiles));
    sizes.observe(root);
    sizes.observe(chart);
    return api;
  }

  window.FarmProfile = { create, decode };
})();
