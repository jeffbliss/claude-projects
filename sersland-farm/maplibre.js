// The map with hills: draws what ui.js asks for, with MapLibre. The list of what a map must be able to do is at the top of ui.js.
// It turns and tilts, and starts with the hills standing up.
FarmUI.start((on, setup) => {
  'use strict';
  const { meta, bounds, limit, calm } = setup;
  if (!window.maplibregl) throw new Error('MapLibre did not load');
  // MapLibre loads some tiles in a worker, which needs full addresses.
  const here = new URL('./', location.href).href;
  // Places come as [lat, lon] with Leaflet's zooms; MapLibre wants [lon, lat] and one less.
  const turned = ([lat, lon]) => [lon, lat], nearer = (zoom) => zoom - 1;
  const boxed = ([a, b]) => [turned(a), turned(b)];
  const around = ([[s, w], [n, e]]) => [[w, n], [e, n], [e, s], [w, s]];
  // The picture files stop exactly at these edges; stay a hair inside so no tile past them is asked for.
  const edges = ([[s, w], [n, e]]) => [w + 1e-6, s + 1e-6, e - 1e-6, n - 1e-6];
  const FADE = 450;            // milliseconds to fade from one picture to the next
  const PITCH = 55;
  const NOTHING = { type: 'FeatureCollection', features: [] };
  // The shape of the land (tiles/terrain.json, made by tools/terrain_tiles.py).
  const TERRAIN = { type: 'raster-dem', tiles: [here + 'tiles/terrain/{z}/{x}/{y}.png'], tileSize: 512, encoding: 'terrarium', minzoom: 9, maxzoom: 15, bounds: edges(limit) };

  function source(def) {
    if (def.image) return { type: 'image', url: new URL(def.image, here).href, coordinates: around(def.bounds) };
    // The tiles are 512 px. Calling them 256 px draws them at double density, sharp on phone and tablet screens,
    // and lets the whole-farm level still show when zoomed right out.
    return def.url ? { type: 'raster', tiles: [def.url], tileSize: 256, attribution: def.credit, minzoom: def.minZoom + 1, maxzoom: def.maxZoom + 1, bounds: edges(bounds) }
      : { type: 'raster', tiles: [here + 'tiles/' + def.id + '/{z}/{x}/{y}.webp' + (def.query || '')], tileSize: 256, minzoom: def.minZoom, maxzoom: def.maxZoom, bounds: edges(bounds) };
  }

  // ---- Lines and marks -------------------------------------------------------
  // Kept here as well as on the map, because "then and now" uses a second map that has to match the first.
  const shapes = { track: NOTHING, parcels: NOTHING, sinks: NOTHING, tornado: NOTHING, drops: NOTHING, field: NOTHING, ring: NOTHING };
  // Two outlines that share a side would each lay their own dashes along it, out of step, and the side would look unbroken.
  // So every side is drawn once. (The same in app.js and maplibre.js.)
  function sides(geo) {
    const seen = new Set(), lines = [];
    for (const f of geo.features || [geo]) {
      const g = f.geometry || f, rings = g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : [];
      for (const ring of rings) {
        let line = null;
        for (let i = 0; i + 1 < ring.length; i++) {
          const a = ring[i], b = ring[i + 1], key = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? a + ' ' + b : b + ' ' + a;
          if (seen.has(key)) { line = null; continue; }
          seen.add(key);
          if (line) line.push(b); else lines.push(line = [a, b]);
        }
      }
    }
    return { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } };
  }
  const images = {};
  function style() {
    const closeUp = (far, close) => ['interpolate', ['linear'], ['zoom'], 16, far, 16.75, close];
    const spot = ['==', ['geometry-type'], 'Point'], notSpot = ['!', spot];
    const line = (id, from, color, width, more) => ({ id, type: 'line', source: from, filter: notSpot, layout: { 'line-join': 'round', ...(more && more['line-dasharray'] ? {} : { 'line-cap': 'round' }) },
      paint: { 'line-color': color, 'line-width': width, ...more } });
    const sources = Object.fromEntries(Object.entries(shapes).map(([name, data]) => [name, { type: 'geojson', data, tolerance: 0.1 }]));
    const layers = [
      { id: 'ground', type: 'background', paint: { 'background-color': '#28332a' } },
      { id: 'sink-fill', type: 'fill', source: 'sinks', filter: notSpot, paint: { 'fill-color': '#35e0ff', 'fill-opacity': 0.12 } },
      line('sink-shadow', 'sinks', '#101010', 4, { 'line-opacity': 0.4 }), line('sink-line', 'sinks', '#35e0ff', 2),
      // Property lines have to show on a bright summer photo and on a gray one alike, so the dark edge carries them: white dashes 8 long, 6 apart.
      line('parcel-shadow', 'parcels', '#101010', 5, { 'line-opacity': 0.8 }), line('parcel-line', 'parcels', '#ffffff', 2, { 'line-dasharray': [4, 3] }),
      line('tornado-shadow', 'tornado', '#101010', 7, { 'line-opacity': 0.8 }), line('tornado-line', 'tornado', '#ff5a3c', 3.5, { 'line-dasharray': [2.9, 2.3] }),
      line('drop-shadow', 'drops', '#101010', 7, { 'line-opacity': 0.45 }), line('drop-line', 'drops', '#bfe6ff', 4, { 'line-opacity': 0.95 }),
      // One crop field: an unbroken white line, heavier than the dashes of the property lines.
      line('field-shadow', 'field', '#101010', 7, { 'line-opacity': 0.8 }), line('field-line', 'field', '#ffffff', 3),
      // Close in, a heavy line hides the very path it marks, so thin it and let the picture show through.
      line('track-shadow', 'track', '#101010', closeUp(6, 4), { 'line-opacity': closeUp(0.55, 0.25) }), line('track-line', 'track', '#ffd23f', closeUp(3, 2), { 'line-opacity': closeUp(1, 0.75) }),
      { id: 'ring-fill', type: 'fill', source: 'ring', paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.12 } },
      line('ring-shadow', 'ring', '#ffffff', 4, { 'line-opacity': 0.6 }), line('ring-line', 'ring', '#1a73e8', 2),
      // Circles stand above the hills instead of being painted on them; keeping them last lets the rest be painted in one go.
      { id: 'sink-old', type: 'circle', source: 'sinks', filter: spot, paint: { 'circle-radius': 5, 'circle-opacity': 0, 'circle-stroke-color': '#35e0ff', 'circle-stroke-width': 1.5 } },
      { id: 'drop-head', type: 'circle', source: 'drops', filter: spot,
        paint: { 'circle-radius': 7, 'circle-color': ['case', ['boolean', ['get', 'sunk'], false], '#101010', '#2a8cff'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } },
    ];
    if (meta.backdrop) {
      sources.backdrop = { type: 'raster', tiles: [here + 'tiles/backdrop/{z}/{x}/{y}.webp'], tileSize: meta.tileSize, minzoom: meta.backdrop.minZoom, maxzoom: meta.backdrop.maxZoom, bounds: edges(limit) };
      layers.splice(1, 0, { id: 'backdrop', type: 'raster', source: 'backdrop', paint: { 'raster-opacity': 0.55 } });
    }
    return { version: 8, sources: { ...sources, terrain: TERRAIN }, layers,
      sky: { 'sky-color': '#7fa8c9', 'horizon-color': '#c9d6dc', 'fog-color': '#aebbbd', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.5 } };
  }

  // Throws where the device cannot draw it; ui.js then points to the flat map.
  const offset = (pad) => [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2];      // the middle of the open part of the map
  const map = new maplibregl.Map({
    container: 'map', style: style(), attributionControl: false, maxPitch: 75, maxZoom: 19, minZoom: (meta.backdrop ? meta.backdrop.minZoom : 10) + 0.5,
    maxBounds: boxed(setup.roam), center: turned(setup.opening.at), zoom: setup.opening.zoom - 1, pitch: setup.hills ? PITCH : 0,
  });
  let credits = null;
  function credit(text) {
    if (credits) map.removeControl(credits);
    credits = new maplibregl.AttributionControl({ compact: false, customAttribution: [setup.credit, text].filter(Boolean) });
    map.addControl(credits, 'bottom-right');
  }
  credit(null);
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');

  // Everything done to the picture is done to both maps while "then and now" is on. Each waits until its map has started.
  let over = null;             // the second map's stack, only while comparing
  const stacks = () => (over ? [base, over] : [base]);

  // ---- Pictures ------------------------------------------------------------------
  // Shows one picture at a time on a map. A new one loads unseen on top of the old one, then fades in.
  function pictureStack(m) {
    let serial = 0, current = null, waiting = null, started = false;
    const queue = [], films = {};
    const when = (fn) => (started ? fn() : queue.push(fn));
    m.once('style.load', () => { started = true; queue.splice(0).forEach((fn) => fn()); });
    const mine = (e) => [waiting, current].find((p) => p && p.key === e.sourceId);
    m.on('error', (e) => {
      const p = mine(e);
      if (p) on.tile(p.def, false);
      else if (e.sourceId !== 'backdrop' && e.sourceId !== 'terrain') console.warn(e.error);
    });
    m.on('sourcedata', (e) => {
      const p = e.tile && e.tile.state === 'loaded' && mine(e);
      if (p) on.tile(p.def, true);
    });
    const drop = (p) => {
      clearTimeout(p.timer);
      m.off('sourcedata', p.check);
      if (!m.style) return;                    // the comparison was switched off meanwhile
      clear(p.key);
    };
    // MapLibre stumbles when a picture is taken away in the same instant it was asked for, so its source goes a moment later.
    function clear(key) {
      if (m.getLayer(key)) m.removeLayer(key);
      setTimeout(() => { if (m.style && m.getSource(key)) m.removeSource(key); }, 200);
    }
    function show(def) {
      if (waiting) {
        if (waiting.def === def) return;
        drop(waiting);
        waiting = null;
      }
      if (current && current.def === def) return;
      const p = { def, key: 'picture-' + ++serial };
      const above = m.getStyle().layers.find((l) => l.id === 'sink-fill' || l.id.startsWith('film-')).id;
      m.addSource(p.key, source(def));
      m.addLayer({ id: p.key, type: 'raster', source: p.key,
        paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0, 'raster-resampling': def.image ? 'nearest' : 'linear' } }, above);
      const reveal = () => {
        clearTimeout(p.timer);
        m.off('sourcedata', p.check);
        waiting = null;
        const old = current;
        current = p;
        // Step the fade by hand: over the 3D hills MapLibre keeps a drawn copy of each tile, and its own
        // transitions leave those copies stuck part-way. Setting the value refreshes them.
        const start = performance.now(), length = old && !calm ? FADE : 1;
        const step = (now) => {
          if (!m.style || !m.getLayer(p.key)) return;
          const t = Math.min(1, Math.max(0, (now - start) / length));
          m.setPaintProperty(p.key, 'raster-opacity', t);
          if (t < 1) requestAnimationFrame(step);
          else if (old) drop(old);
        };
        requestAnimationFrame(step);
      };
      p.check = () => { if (m.isSourceLoaded(p.key)) reveal(); };
      p.timer = setTimeout(reveal, 2500);      // on a slow connection, show what has arrived
      waiting = p;
      m.on('sourcedata', p.check);
    }
    function film(id) {
      const spec = images[id];
      if (films[id]) clear(films[id]);
      delete films[id];
      if (!spec) return;
      const key = films[id] = 'film-' + id + '-' + ++serial;
      m.addSource(key, { type: 'image', url: new URL(spec.url, here).href, coordinates: around(spec.bounds) });
      m.addLayer({ id: key, type: 'raster', source: key, paint: { 'raster-fade-duration': 0, 'raster-opacity': spec.opacity == null ? 1 : spec.opacity, 'raster-resampling': spec.pixelated ? 'nearest' : 'linear' } }, 'sink-fill');
    }
    return { map: m, show: (def) => when(() => show(def)), film: (id) => when(() => film(id)), drape: () => when(() => m.setTerrain(up ? { source: 'terrain', exaggeration: taller } : null)),
      shape: (name) => when(() => m.getSource(name).setData(shapes[name])), busy: () => !!waiting,
      again() { if (current) { const { def } = current; drop(current); current = null; show(def); } } };
  }

  // ---- The hills -------------------------------------------------------------------
  let up = setup.hills, taller = 1.75;
  const base = pictureStack(map);
  base.drape();
  // MapLibre flies with the camera aimed at the height it started from. Once the heights at the end of the
  // flight have loaded, move the aim smoothly onto the ground there, so the place sits mid-screen.
  let settled = false;
  map.on('movestart', (e) => { if (!e.settling) settled = false; });
  map.on('idle', () => {
    if (!up || settled || map.isMoving()) return;
    settled = true;
    const from = map.getCenterElevation(), ground = map.queryTerrainElevation(map.getCenter());
    if (ground === null || Math.abs(ground - from) < 1) return;
    const start = performance.now(), length = calm ? 1 : 500;
    const step = (now) => {
      if (!settled || !up) return;             // the map has been moved, or the hills laid flat, meanwhile
      const t = Math.min(1, Math.max(0, (now - start) / length));
      map.jumpTo({ elevation: from + (ground - from) * t * (2 - t) }, { settling: true });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const hills = {
    get on() { return up; },
    set(want) {
      if (want === up) return;
      up = want;
      stacks().forEach((s) => s.drape());
      map.easeTo(want ? { pitch: PITCH, duration: 1200 } : { pitch: 0, bearing: 0, duration: 800 });
    },
    height(times) { taller = times; settled = false; stacks().forEach((s) => s.drape()); },
  };

  // ---- Then and now ------------------------------------------------------------------
  // A second map lies over the first, follows it exactly, and is cut off left of the handle.
  // It ignores touches, so every gesture reaches the main map.
  let share = 0.5;
  function follow() {
    if (!over) return;
    over.map.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), elevation: map.getCenterElevation() });
    over.map.redraw();         // in the same frame as the main map, so the two halves never drift apart
  }
  map.on('move', follow);
  const clip = () => { if (over) over.map.getContainer().style.clipPath = `inset(0 0 0 ${share * 100}%)`; };
  map.on('resize', () => { if (over) { over.map.resize(); follow(); } });
  function compare(def) {
    if (!def) {
      if (over) { const box = over.map.getContainer(); over.map.remove(); box.remove(); }
      over = null;
      return;
    }
    if (!over) {
      const box = Object.assign(document.createElement('div'), { id: 'over' });
      map.getContainer().insertBefore(box, map.getContainer().querySelector('.maplibregl-control-container'));
      over = pictureStack(new maplibregl.Map({
        container: box, style: style(), interactive: false, attributionControl: false, trackResize: false, maxPitch: map.getMaxPitch(), centerClampedToGround: false,
        center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
      }));
      over.drape();
      Object.keys(images).forEach(over.film);
      over.map.once('style.load', follow);
      clip();
    }
    over.show(def);
  }

  // ---- Words and markers ----------------------------------------------------------------
  const bubble = new maplibregl.Popup({ maxWidth: '300px', closeOnClick: false, focusAfterOpen: false });
  function popup(at, html, pad) {
    const was = bubble.isOpen();
    bubble.remove();
    if (!at) return was;
    bubble.setLngLat(turned(at)).setHTML(html).addTo(map);
    // Make room for the words.
    const card = bubble.getElement().getBoundingClientRect(), past = (low, high, from, to) => (low < from ? low - from : high > to ? high - to : 0);
    const by = [past(card.left, card.right, pad.left, innerWidth - pad.right), past(card.top, card.bottom, pad.top, innerHeight - pad.bottom)];
    if (by[0] || by[1]) map.panBy(by, { duration: 300 });
    return true;
  }
  const markers = {};
  function marker(name, at, className, label) {
    if (!at) { if (markers[name]) markers[name].remove(); delete markers[name]; return; }
    if (!markers[name]) {
      const element = Object.assign(document.createElement('div'), { className });
      if (label) element.append(Object.assign(document.createElement('span'), { textContent: label }));
      markers[name] = new maplibregl.Marker({ element, opacityWhenCovered: '0.6' }).setLngLat(turned(at)).addTo(map);
      element.removeAttribute('aria-label');
      element.setAttribute('aria-hidden', 'true');
    }
    markers[name].setLngLat(turned(at));
    markers[name].getElement().classList.toggle('old', className.split(' ').includes('old'));
  }

  // ---- Taps and moves ---------------------------------------------------------------------
  const scaleAt = (lat) => 40075016.7 * Math.cos(lat * Math.PI / 180) / 2 ** (map.getZoom() + 9);
  map.on('click', (e) => on.tap(e.lngLat.lat, e.lngLat.lng, scaleAt(e.lngLat.lat)));
  map.on('mousemove', (e) => on.hover(e.lngLat.lat, e.lngLat.lng, scaleAt(e.lngLat.lat)));
  map.on('rotate', () => on.turned(map.getBearing()));
  let gone = null;             // the graphics can stop when memory runs short, and often come back by themselves
  map.on('webglcontextlost', () => { gone = setTimeout(() => on.lost(false), 1500); });
  map.on('webglcontextrestored', () => { clearTimeout(gone); on.lost(true); });

  return {
    compare, marker, popup, hills, credit,
    picture: (def) => base.show(def),
    // A see-through picture over both pictures and under every line. The address may be a file or a "data:" picture made on the page.
    image(id, spec) {
      const was = images[id];
      if (!was && !spec) return;
      if (was && spec && was.url === spec.url && was.opacity === spec.opacity && !was.pixelated === !spec.pixelated && String(was.bounds) === String(spec.bounds)) return;
      if (spec) images[id] = spec; else delete images[id];
      stacks().forEach((s) => s.film(id));
    },
    draw(name, geo) { shapes[name] = !geo ? NOTHING : name === 'parcels' ? sides(geo) : geo; stacks().forEach((s) => s.shape(name)); },
    split(x) { share = x; clip(); },
    busy: () => base.busy(),
    retry() { stacks().forEach((s) => s.again()); },
    maxZoom: (z) => map.setMaxZoom(nearer(z)),
    // "level" also puts north back at the top and the tilt back where it began.
    fit(box, pad, { animate, level }) {
      const [[s, w], [n, e]] = box, a = maplibregl.MercatorCoordinate.fromLngLat([w, n]), b = maplibregl.MercatorCoordinate.fromLngLat([e, s]);
      const pitch = level ? (up ? PITCH : 0) : map.getPitch(), tilted = pitch > 20;
      // Tilted ground looks shorter from front to back, and its near side wider, so more of the screen's height can be used.
      const wide = (innerWidth - pad.left - pad.right) * (tilted ? 0.78 : 1), high = (innerHeight - pad.top - pad.bottom) * (tilted ? 1.35 : 1);
      // A tilted view is only roughly a rectangle, so step back a little to keep every corner in sight.
      const zoom = Math.min(map.getMaxZoom(), Math.log2(Math.min(wide / (b.x - a.x), high / (b.y - a.y)) / 512) - (tilted ? 0.45 : 0));
      const to = { center: new maplibregl.MercatorCoordinate((a.x + b.x) / 2, (a.y + b.y) / 2).toLngLat(), zoom, pitch, bearing: level ? 0 : map.getBearing(), offset: offset(pad) };
      if (animate) map.flyTo({ ...to, duration: 1200 }); else map.easeTo({ ...to, duration: 0 });
    },
    // With the hills up, each stop of a tour is seen from its own direction; flat, north stays at the top.
    // Flying or not, the map ends on exactly the place and zoom asked for ("exact" is for the flat map, which would round the zoom).
    fly(at, zoom, pad, { animate, turn }) {
      const to = { center: turned(at), zoom: nearer(zoom), offset: offset(pad), ...(turn == null ? {} : { bearing: up ? turn : 0 }) };
      if (animate && !calm) map.flyTo({ ...to, duration: 1800 }); else map.easeTo({ ...to, duration: 0 });
    },
    keep() {
      const tilt = up, c = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), elevation: map.getCenterElevation() };
      return () => { map.jumpTo(tilt === up ? c : { center: c.center, zoom: c.zoom }); settled = true; };
    },
    panBy: (x, y) => map.panBy([x, y], { animate: false }),
    zoom: (by) => map.zoomTo(map.getZoom() + by, { duration: calm ? 0 : 300 }),
    point: (at) => map.project(turned(at)),
    center() { const c = map.getCenter(); return { lat: c.lat, lon: c.lng, scale: scaleAt(c.lat) }; },
    north: () => map.easeTo(up ? { bearing: 0 } : { bearing: 0, pitch: 0 }),
    map, second: () => over && over.map,
  };
});
