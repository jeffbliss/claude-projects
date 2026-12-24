/* "Satellite pictures": Landsat pictures of the farm, 1982 to 2003. No dependencies, knows nothing about any map.

   HOW TO USE IT
     <link rel="stylesheet" href="satellite.css">   after style.css (it borrows that page's colors)
     <script src="satellite.js"></script>            before the page's own script; defines window.FarmSatellite

     const meta = await (await fetch('data/satellite/satellite.json')).json();
     const years = FarmSatellite.create(document.body, meta, {
       onShow(p) { overlay.setUrl(p.url).addTo(map); },
       onClose() { overlay.remove(); }
     });
     someButton.onclick = () => years.open();

   FarmSatellite.create(container, meta, options) adds one hidden panel to the container and returns a controller. Nothing
   shows and nothing is downloaded until open() or show(). The host supplies the button that opens it, one picture laid
   over the map, the credit line (meta.credit), and its own property line and route checkboxes, drawn above the picture.
   The panel always names the day the picture on the map was taken, and under it which satellite and instrument took it, with
   the credit. It says nothing else about that day: it is only a dated picture.
   OPTIONS (all optional)
     docked        true: a sheet fixed to the bottom of the window. false: an ordinary block in the container
     base          'data/satellite/': where the pictures are, relative to the page
     onShow(p)     show this picture now. It has already been downloaded and decoded, so swapping it in does not flash.
     onClose()     the panel closed: take the picture away and bring the aerial photos back
     onToggle(open, height)  the panel opened, closed or changed height, in CSS pixels, for making room on the map (off phones the
                   sheet also floats 30 px above the bottom edge)
     onPlay(on)    playback started or stopped
   WHAT onShow RECEIVES
     { url, bounds: [[south, west], [north, east]], date: '1987-07-16', label: 'July 16, 1987',
       compare: null, or { url, date, label } for the other picture of a comparison }
     The picture to show is always `url`. While comparing, the panel has one large button for each date, and tapping one calls
     onShow again with the two pictures swapped, so the land stays still and the picture changes in place. That works the same
     on a flat or a tilted map. A host needs `compare` only if it wants to name or preload the other picture.
     Draw the picture with hard-edged squares: CSS `image-rendering: pixelated` in Leaflet, 'raster-resampling': 'nearest'
     and 'raster-fade-duration': 0 in MapLibre. Its corners are exact in Web Mercator, so stretching it between them is right.
   CONTROLLER
     open({ date })    open at the last picture seen, or the first year. With a date ('YYYY-MM-DD') it opens straight on that picture,
                       and no other is drawn first; a date that does not exist is ignored
     close()           stop playback, hide the panel, call onClose. Does nothing when already closed
     show(date)        open (if needed) at 'YYYY-MM-DD'. Returns false if there is no such picture. The other dates stay one press away
     compare(a, b)     open (if needed) comparing two dates. Returns false if either does not exist
     play() pause()    playback. It never starts by itself, stops at the last year and skips hazy pictures
     position()        what onShow last received, or null
     isOpen()
     destroy()         removes the panel, listeners and timers

   DATA: data/satellite/satellite.json, built by tools/landsat.py. `scenes` is in date order; each has date, label, file, satellite,
   sensor, product (USGS scene id), caption, winter (snow; kept under "Winter views"), hazy, playback (whether Play stops on it),
   and the share of cloud or snow. `comparisons` are ready-made pairs with their own caption. */
(function () {
  'use strict';
  const HOLD = 1800;                      // milliseconds each picture stays up during playback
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
  const press = (b, on) => b.setAttribute('aria-pressed', String(on));

  function create(container, meta, options) {
    const o = Object.assign({ docked: true, base: 'data/satellite/', onShow() {}, onClose() {}, onToggle() {}, onPlay() {} }, options);
    const id = 'fs' + (++made);
    const find = (date) => meta.scenes.find((s) => s.date === date);
    const summer = meta.scenes.filter((s) => !s.winter), winter = meta.scenes.filter((s) => s.winter);

    let isOpen = false, mode = 'years', shown = null, wanted = 0, timer = 0, playing = false, returnTo = null;
    let pair = null, side = 0, ready = null;                 // two scenes, which one is up, the ready-made comparison if it is one
    const at = { years: summer[0], winter: winter[0] };      // the place kept in each list
    const list = () => (mode === 'winter' ? winter : summer);
    const current = () => (mode === 'compare' ? pair[side] : at[mode]);

    // ---- The panel ------------------------------------------------------
    const root = el('section', 'fs' + (o.docked ? ' fs-docked' : ''));
    root.hidden = true;
    root.setAttribute('aria-labelledby', id + '-title');
    const head = el('div', 'fs-head'), title = el('h2', 'fs-title', 'Satellite pictures');
    title.id = id + '-title';
    title.tabIndex = -1;
    head.append(title, button('fs-pill fs-back', 'Back to the aerial photos', () => close()));

    const browse = el('div', 'fs-browse');
    const row = el('div', 'fs-row'), date = el('output', 'fs-date');
    const prev = button('fs-round', '◀', () => step(-1)), next = button('fs-round', '▶', () => step(1));
    prev.setAttribute('aria-label', 'Previous picture');
    next.setAttribute('aria-label', 'Next picture');
    row.append(prev, date, next);
    const track = el('div', 'fs-track'), slider = el('input', 'fs-slider'), play = button('fs-pill fs-play', '', () => (playing ? pause() : start()));
    slider.type = 'range';
    slider.min = 0;
    slider.step = 1;
    slider.setAttribute('aria-label', 'Date of the satellite picture');
    slider.addEventListener('input', () => { pause(); go(list()[+slider.value]); });
    track.append(slider, play);
    browse.append(row, track);

    const versus = el('div', 'fs-versus'), versusName = el('h3', 'fs-sub');
    const flips = el('div', 'fs-flips'), picks = el('div', 'fs-picks');
    flips.setAttribute('role', 'group');
    flips.setAttribute('aria-label', 'Picture on the map');
    const flip = [0, 1].map((i) => {
      const b = button('fs-flip', '', () => { side = i; render(); });
      flips.append(b);
      return b;
    });
    const pick = [0, 1].map((i) => {
      const label = el('label', 'fs-pick'), select = el('select');
      label.append(el('span', null, i ? 'Second date' : 'First date'), select);
      for (const [name, scenes] of [['Summer and fall', summer], ['Winter views', winter]]) {
        const group = el('optgroup');
        group.label = name;
        for (const s of scenes) {
          const option = el('option', null, s.label + (s.hazy ? ' (hazy)' : ''));
          option.value = s.date;
          group.append(option);
        }
        select.append(group);
      }
      select.addEventListener('change', () => {
        pair[i] = find(select.value);
        side = i;
        ready = null;
        render();
      });
      picks.append(label);
      return select;
    });
    versus.append(versusName, flips, picks);

    const note = el('p', 'fs-note'), source = el('p', 'fs-source'), scale = el('p', 'fs-scale', meta.scaleNote);
    const modes = el('div', 'fs-modes');
    const winterButton = button('fs-pill', 'Winter views', () => setMode(mode === 'winter' ? 'years' : 'winter'));
    const compareButton = button('fs-pill', 'Compare two dates', () => {
      if (mode === 'compare' && !ready) setMode('years');
      else begin(current(), other(current()), null);
    });
    const readyButtons = (meta.comparisons || []).filter((c) => c.dates.every(find)).map((c) => {
      const b = button('fs-pill', c.title, () => (ready === c ? setMode('years') : begin(find(c.dates[0]), find(c.dates[1]), c)));
      return { c, b };
    });
    modes.append(winterButton, compareButton, ...readyButtons.map((r) => r.b));
    winterButton.hidden = !winter.length;
    root.append(head, browse, versus, note, source, scale, modes);
    container.append(root);

    // ---- Pictures --------------------------------------------------------
    const pictures = new Map();
    const urlOf = (s) => o.base + s.file;
    // Resolves once the picture can be drawn without a wait. A failed download is forgotten, so it can be tried again.
    function load(s) {
      if (!pictures.has(s.file)) {
        const img = new Image();
        img.src = urlOf(s);
        const got = img.decode().then(() => img);
        got.catch(() => pictures.delete(s.file));
        pictures.set(s.file, got);
      }
      return pictures.get(s.file);
    }
    const nearby = () => {
      if (mode === 'compare') return pair;
      const l = list(), i = l.indexOf(at[mode]);
      return [l[i + 1], l[i - 1], l[i + 2]].filter(Boolean);
    };

    // Puts the current picture on the map. Only the newest request counts, however fast the slider moves.
    async function render() {
      const scene = current(), turn = ++wanted;
      words(scene);
      try {
        await load(scene);
      } catch (e) {
        if (turn !== wanted || !isOpen) return;
        pause();
        note.textContent = 'The picture for ' + scene.label + ' did not load. Check the connection and try again.';
        return;
      }
      if (turn !== wanted || !isOpen) return;
      const rest = mode === 'compare' ? pair[1 - side] : null;
      shown = { url: urlOf(scene), bounds: meta.bounds, date: scene.date, label: scene.label,
        compare: rest && { url: urlOf(rest), date: rest.date, label: rest.label } };
      o.onShow(shown);
      for (const s of nearby()) load(s).catch(() => {});
      if (playing) timer = setTimeout(advance, HOLD);
    }

    function words(scene) {
      const comparing = mode === 'compare', l = list(), i = l.indexOf(scene);
      title.textContent = mode === 'winter' ? 'Winter views' : 'Satellite pictures';
      // Where the picture on the map came from: "Landsat 5, Thematic Mapper. Landsat imagery courtesy of the U.S. Geological Survey."
      // Beside a comparison there is less room, and the credit stays on the map's own credit line.
      source.textContent = [scene.satellite, scene.sensor].filter(Boolean).join(', ') + '.' + (meta.credit && !comparing ? ' ' + meta.credit + '.' : '');
      browse.hidden = comparing;
      versus.hidden = !comparing;
      press(winterButton, mode === 'winter');
      press(compareButton, comparing && !ready);
      for (const r of readyButtons) press(r.b, comparing && ready === r.c);
      if (comparing) {
        versusName.hidden = !ready;
        picks.hidden = Boolean(ready);
        versusName.textContent = ready ? ready.title : '';
        flip.forEach((b, k) => { b.textContent = pair[k].label; press(b, side === k); });
        pick.forEach((select, k) => {
          select.value = pair[k].date;
          for (const option of select.querySelectorAll('option')) option.disabled = option.value === pair[1 - k].date;
        });
        note.textContent = ready ? ready.caption : 'Tap a date to switch. ' + meta.compareNote;
        return;
      }
      date.textContent = scene.label;
      // During playback a screen reader would be flooded with dates.
      date.setAttribute('aria-live', playing ? 'off' : 'polite');
      slider.max = l.length - 1;
      slider.value = i;
      slider.setAttribute('aria-valuetext', scene.label);
      prev.disabled = i === 0;
      next.disabled = i === l.length - 1;
      play.hidden = mode === 'winter';
      play.textContent = playing ? '❚❚ Pause' : '▶ Play';
      note.textContent = scene.caption;
    }

    // ---- Moving around ---------------------------------------------------
    function go(scene) {
      mode = scene.winter ? 'winter' : 'years';
      at[mode] = scene;
      render();
    }
    function step(by) {
      pause();
      const l = list(), to = l[l.indexOf(at[mode]) + by];
      if (to) go(to);
    }
    function setMode(to) {
      pause();
      mode = to;
      ready = null;
      render();
    }
    function begin(a, b, readyMade) {
      pause();
      pair = [a, b];
      side = 0;
      ready = readyMade;
      mode = 'compare';
      render();
    }
    // Something sensible to set beside a picture: the last clear year, or the one before it when that is showing.
    function other(scene) {
      const clear = summer.filter((s) => s.playback && s !== scene);
      return clear[clear.length - 1];
    }

    function advance() {
      const to = summer.slice(summer.indexOf(at.years) + 1).find((s) => s.playback);
      if (to) go(to); else pause();
    }
    function start() {
      if (playing || !isOpen) return;
      mode = 'years';
      playing = true;
      o.onPlay(true);
      // At the end, play starts over.
      if (!summer.slice(summer.indexOf(at.years) + 1).some((s) => s.playback)) at.years = summer.find((s) => s.playback);
      render();
    }
    function pause() {
      clearTimeout(timer);
      if (!playing) return;
      playing = false;
      play.textContent = '▶ Play';
      date.setAttribute('aria-live', 'polite');
      o.onPlay(false);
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
    const hush = () => { if (document.hidden) pause(); };
    document.addEventListener('visibilitychange', hush);

    function reveal() {
      if (isOpen) return;
      isOpen = true;
      returnTo = document.activeElement;
      root.hidden = false;
      title.focus({ preventScroll: true });
    }
    function open(start) {
      const scene = start && start.date ? find(start.date) : null;
      if (scene) return void show(scene.date);
      if (isOpen) return;
      reveal();
      render();
      measure();
    }
    function show(when) {
      const scene = find(when);
      if (!scene) return false;
      pause();
      reveal();
      ready = null;
      go(scene);
      measure();
      return true;
    }
    function close() {
      if (!isOpen) return;
      pause();
      isOpen = false;
      wanted++;
      shown = null;
      const inside = root.contains(document.activeElement);
      root.hidden = true;
      measure();
      o.onClose();
      if (inside && returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    }

    return {
      open, close, pause, show,
      play: start,
      compare(a, b) {
        const one = find(a), two = find(b);
        if (!one || !two || one === two) return false;
        reveal();
        begin(one, two, (meta.comparisons || []).find((c) => c.dates[0] === a && c.dates[1] === b) || null);
        measure();
        return true;
      },
      position: () => shown,
      isOpen: () => isOpen,
      destroy() {
        close();
        watcher.disconnect();
        document.removeEventListener('visibilitychange', hush);
        root.remove();
      },
    };
  }

  window.FarmSatellite = { create };
})();
