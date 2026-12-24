(async function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const narrow = () => window.innerWidth < 700;
  // A full date, or just the month when the two halves of the farm were photographed on different days.
  const longDate = (iso) => (iso.length === 7
    ? 'in ' + new Date(iso + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long' })
    : new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }));
  // MapLibre loads some tiles in a worker, which needs full addresses.
  const here = new URL('./', location.href).href;
  const getJson = async (url) => {
    try {
      const r = await fetch(url);
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  };

  // ---- The trails (GPS track) -----------------------------------------
  const track = { type: 'FeatureCollection', features: [] };
  let trackBounds = null;
  const [meta, terrain, sinkholes, parcels] = await Promise.all(
    ['tiles/layers.json', 'tiles/terrain.json', 'data/sinkholes.geojson', 'data/parcels.geojson'].map(getJson));
  try {
    const xml = new DOMParser().parseFromString(await (await fetch('sersland-farm.gpx')).text(), 'application/xml');
    let metres = 0;
    for (const seg of xml.getElementsByTagName('trkseg')) {
      const pts = Array.from(seg.getElementsByTagName('trkpt'), (p) => [+p.getAttribute('lon'), +p.getAttribute('lat')]);
      if (!pts.length) continue;
      if (!trackBounds) trackBounds = new maplibregl.LngLatBounds(pts[0], pts[0]);
      pts.forEach((p, i) => {
        trackBounds.extend(p);
        if (i) metres += new maplibregl.LngLat(...pts[i - 1]).distanceTo(new maplibregl.LngLat(...p));
      });
      track.features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
    }
    const when = xml.querySelector('metadata > time');
    const date = when ? new Date(when.textContent) : null;
    const walked = date && !isNaN(date)
      ? ' recorded ' + date.toLocaleDateString('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'long', day: 'numeric' })
      : '';
    $('track-label').textContent = 'Trails' + walked + ' (' + (metres / 1609.344).toFixed(1) + ' miles)';
  } catch (e) {
    $('track-label').textContent = 'Trails (could not load)';
  }

  // ---- The map ---------------------------------------------------------
  // The picture files stop exactly at these edges; stay a hair inside so no tile past them is asked for.
  const edges = ([[s, w], [n, e]]) => [w + 1e-6, s + 1e-6, e - 1e-6, n - 1e-6];
  const backdrop = meta && meta.backdrop;
  const flatZoom = 17.5;       // closest zoom when there are no pictures to set it
  const FADE = 450;            // milliseconds to fade from one picture to the next
  const PITCH = 60;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  function picture(def) {
    // The tiles are 512 px. Calling them 256 px draws them at double density, sharp on phone and tablet screens,
    // and lets the whole-farm level still show when zoomed right out.
    if (def.url) return { type: 'raster', tiles: [def.url], tileSize: 256, attribution: def.credit,
      minzoom: def.minZoom + 1, maxzoom: def.maxZoom + 1, bounds: edges(meta.bounds) };
    return { type: 'raster', tiles: [here + 'tiles/' + def.id + '/{z}/{x}/{y}.webp'], tileSize: 256,
      minzoom: def.minZoom, maxzoom: def.maxZoom, bounds: edges(meta.bounds) };
  }

  let hereData = { type: 'FeatureCollection', features: [] };      // the "where am I" dot and its ring

  function baseStyle() {
    const closeUp = (far, close) => ['interpolate', ['linear'], ['zoom'], 16, far, 16.75, close];
    const line = { type: 'line', source: 'track', layout: { 'line-join': 'round', 'line-cap': 'round',
      visibility: $('track').checked ? 'visible' : 'none' } };
    const area = ['==', ['geometry-type'], 'Polygon'], mapped = area;
    const sink = { source: 'sinkholes', layout: { visibility: $('sinks').checked ? 'visible' : 'none' } };
    const style = {
      version: 8,
      sources: {
        track: { type: 'geojson', data: track, tolerance: 0.1 },
        sinkholes: { type: 'geojson', data: sinkholes || { type: 'FeatureCollection', features: [] } },
        here: { type: 'geojson', data: hereData },
        parcels: { type: 'geojson', data: parcels || { type: 'FeatureCollection', features: [] } },
      },
      layers: [
        { id: 'ground', type: 'background', paint: { 'background-color': '#28332a' } },
        { ...sink, id: 'sink-fill', type: 'fill', filter: mapped, paint: { 'fill-color': '#35e0ff', 'fill-opacity': 0.12 } },
        { ...sink, id: 'sink-line', type: 'line', filter: mapped, paint: { 'line-color': '#35e0ff', 'line-width': 2 } },
        { id: 'parcel-shadow', type: 'line', source: 'parcels', layout: { visibility: $('parcels').checked ? 'visible' : 'none' },
          paint: { 'line-color': '#101010', 'line-width': 4, 'line-opacity': 0.5 } },
        { id: 'parcel-line', type: 'line', source: 'parcels', layout: { visibility: $('parcels').checked ? 'visible' : 'none' },
          paint: { 'line-color': '#ffffff', 'line-width': 1.5, 'line-dasharray': [4, 3] } },
        // Close in, a heavy line hides the very path it marks, so thin it and let the picture show through.
        { ...line, id: 'track-shadow', paint: { 'line-color': '#101010', 'line-width': closeUp(6, 4), 'line-opacity': closeUp(0.55, 0.25) } },
        { ...line, id: 'track-line', paint: { 'line-color': '#ffd23f', 'line-width': closeUp(3, 2), 'line-opacity': closeUp(1, 0.75) } },
        { id: 'here-ring', type: 'fill', source: 'here', filter: area, paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.12 } },
        { id: 'here-edge', type: 'line', source: 'here', filter: area, paint: { 'line-color': '#1a73e8', 'line-width': 1 } },
        // Circles stand above the hills instead of being painted on them; keeping them last lets the rest be painted in one go.
        { ...sink, id: 'sink-old', type: 'circle', filter: ['!', mapped],
          paint: { 'circle-radius': 5, 'circle-opacity': 0, 'circle-stroke-color': '#35e0ff', 'circle-stroke-width': 1.5 } },
        { id: 'here-dot', type: 'circle', source: 'here', filter: ['!', area],
          paint: { 'circle-radius': 8, 'circle-color': '#1a73e8', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
      ],
      sky: { 'sky-color': '#7fa8c9', 'horizon-color': '#c9d6dc', 'fog-color': '#aebbbd',
        'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.5 },
    };
    if (backdrop) {
      style.sources.backdrop = { type: 'raster', tiles: [here + 'tiles/backdrop/{z}/{x}/{y}.webp'], tileSize: meta.tileSize,
        minzoom: backdrop.minZoom, maxzoom: backdrop.maxZoom, bounds: edges(backdrop.bounds) };
      style.layers.splice(1, 0, { id: 'backdrop', type: 'raster', source: 'backdrop', paint: { 'raster-opacity': 0.55 } });
    }
    if (terrain) {
      style.sources.terrain = { type: 'raster-dem', tiles: [here + 'tiles/terrain/{z}/{x}/{y}.png'], tileSize: terrain.tileSize,
        encoding: terrain.encoding, minzoom: terrain.minZoom, maxzoom: terrain.maxZoom, bounds: edges(terrain.bounds) };
    }
    return style;
  }

  let map;
  try {
    map = new maplibregl.Map({
      container: 'map', style: baseStyle(), attributionControl: false, maxPitch: 75,
      center: [-91.6671, 43.2437], zoom: 14, maxZoom: flatZoom,
      minZoom: backdrop ? backdrop.minZoom + 0.5 : 10,
      maxBounds: backdrop ? [backdrop.bounds[0].slice().reverse(), backdrop.bounds[1].slice().reverse()] : undefined,
    });
  } catch (e) {
    $('status').innerHTML = 'This device cannot show this version of the map. <a href="./">Open the classic map</a> instead.';
    return;
  }
  map.addControl(new maplibregl.AttributionControl({ compact: false,
    customAttribution: 'Photos: USDA · Laser survey: USGS, State of Iowa' }), 'bottom-right');
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), narrow() ? 'bottom-left' : 'bottom-right');

  // The 3D and compass buttons sit above the zoom buttons.
  const button = (className, label) => Object.assign(document.createElement('button'), { type: 'button', className, title: label, ariaLabel: label });
  const hillsButton = button('words', 'Show the hills in 3D');
  hillsButton.textContent = '3D';
  const compass = button('compass', 'Turn north to the top');
  compass.innerHTML = '<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 3l5 14H12z" fill="#c8321e"/><path d="M17 31l5-14H12z" fill="#8b9691"/></svg>';
  const group = Object.assign(document.createElement('div'), { className: 'maplibregl-ctrl maplibregl-ctrl-group' });
  if (terrain) group.append(hillsButton);
  group.append(compass);
  map.addControl({ onAdd: () => group, onRemove: () => group.remove() }, 'bottom-right');

  // Everything done to the picture is done to both maps while "then and now" is on.
  let over = null;             // the second map, only while comparing
  const maps = () => (over ? [map, over] : [map]);

  // ---- 3D --------------------------------------------------------------
  let hills = false;
  const height = () => +$('exaggerate').value;
  const drape = (m) => m.setTerrain(hills ? { source: 'terrain', exaggeration: height() } : null);
  const turnNeedle = () => { compass.firstChild.style.transform = 'rotate(' + -map.getBearing() + 'deg)'; };
  map.on('rotate', turnNeedle);
  compass.addEventListener('click', () => map.easeTo(hills ? { bearing: 0 } : { bearing: 0, pitch: 0 }));

  function setHills(on) {
    if (on === hills) return;
    hills = on;
    $('hills-on').checked = on;
    $('taller').hidden = !on;
    hillsButton.setAttribute('aria-pressed', String(on));
    maps().forEach(drape);
    map.easeTo(on ? { pitch: PITCH, duration: 1200 } : { pitch: 0, bearing: 0, duration: 800 });
  }
  // MapLibre flies with the camera aimed at the height it started from. Once the heights at the end of the
  // flight have loaded, move the aim smoothly onto the ground there, so the place sits mid-screen.
  let settled = false;
  map.on('movestart', (e) => { if (!e.settling) settled = false; });
  map.on('idle', () => {
    if (!hills || settled || map.isMoving()) return;
    settled = true;
    const from = map.getCenterElevation(), ground = map.queryTerrainElevation(map.getCenter());
    if (ground === null || Math.abs(ground - from) < 1) return;
    const start = performance.now(), length = calm.matches ? 1 : 500;
    const step = (now) => {
      if (!settled || !hills) return;          // the map has been moved, or 3D switched off, meanwhile
      const t = Math.min(1, Math.max(0, (now - start) / length));
      map.jumpTo({ elevation: from + (ground - from) * t * (2 - t) }, { settling: true });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  hillsButton.setAttribute('aria-pressed', 'false');
  hillsButton.addEventListener('click', () => setHills(!hills));
  $('hills-on').addEventListener('change', (e) => setHills(e.target.checked));
  $('exaggerate').addEventListener('input', () => {
    $('exaggerate-out').textContent = height() + '×';
    settled = false;
    maps().forEach(drape);
  });

  const switchLayers = (box, ids) => $(box).addEventListener('change', (e) => {
    for (const m of maps()) {
      for (const id of ids) m.setLayoutProperty(id, 'visibility', e.target.checked ? 'visible' : 'none');
    }
  });
  switchLayers('track', ['track-shadow', 'track-line']);
  switchLayers('sinks', ['sink-fill', 'sink-line', 'sink-old']);
  switchLayers('parcels', ['parcel-shadow', 'parcel-line']);
  if (parcels) $('parcel-row').hidden = false;

  await new Promise((resolve) => map.once('style.load', resolve));

  if (!meta || !meta.layers.length) {
    $('status').textContent = 'The aerial photos have not been added yet. The trails are shown on their own.';
    if (trackBounds) map.fitBounds(trackBounds, { padding: 30, animate: false });
    return;
  }

  // ---- Pictures --------------------------------------------------------
  const farm = new maplibregl.LngLatBounds(meta.bounds[0].slice().reverse(), meta.bounds[1].slice().reverse());
  // A sharp early-spring photo, loaded from Esri's map service as it is viewed: its licence does not allow keeping a copy here.
  meta.layers.push({ id: 'esri_spring', label: 'Spring 2022', kind: 'live', year: 2022, minZoom: 11, maxZoom: 19,
    url: 'https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    credit: 'Spring photo: Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' });
  const byId = Object.fromEntries(meta.layers.map((l) => [l.id, l]));
  const photos = meta.layers.filter((l) => l.kind === 'nc' || l.kind === 'bw').sort((a, b) => a.year - b.year);
  const infrared = Object.fromEntries(meta.layers.filter((l) => l.kind === 'cir').map((l) => [l.year, l]));
  const trails = byId.lidar_trails_50cm || byId.lidar_trails;

  // Each choice under "What to show": a label, the layer it resolves to, and a plain description.
  const VIEWS = [
    { id: 'photo', label: 'Photo', layer: () => photos[index],
      note: (d) => (d.id === 'topo_1975' ? 'A photo map printed by the U.S. Geological Survey from photos taken September 26, 1975. It is coarser than the other photos because it was printed in dots, but its date is exact.' : d.kind === 'bw' ? 'Black-and-white photo from the ' + d.label + '.' : d.flown ? 'Photo taken ' + longDate(d.flown) + '.' : 'Photo from the summer of ' + d.year + '.'
        ) + (d.maxZoom >= 18 ? ' This is the sharpest photo of the farm.' : '') + (d.year === 2019 ? ' The dark patches are cloud shadows.' : '') },
    { id: 'plants', label: 'Plant health', layer: () => infrared[photos[index].year],
      note: (d) => 'The same ' + d.year + ' photo in infrared. Healthy, growing plants show bright red. Roads and bare fields show pale grey or tan, and water shows dark.' },
    { id: 'trails', label: 'Hidden trails', layer: () => trails,
      note: () => 'The ground under the trees, measured by laser. Red is steep. On a steep hillside a trail or old road shows as a pale thread. On gentler ground a worn lane shows as a thin dark line, and so does a ditch or washout.' },
    { id: 'spring', label: 'Spring, no leaves', layer: () => byId.esri_spring,
      note: () => 'A colour photo taken in early spring, before the leaves came out, and the sharpest picture here. Lanes and paths show through the bare woods. Esri lists it as taken March 20, 2022. It comes from Esri\u2019s map service, so it needs an internet connection and may change when Esri updates it.' },
    { id: 'ground', label: 'Bare ground', layer: () => byId.lidar_ground,
      note: () => 'The shape of the land with every tree and building removed. Look for terraces, gullies, sinkholes and old field edges.' },
    { id: 'canopy', label: 'Tree height', layer: () => byId.lidar_canopy,
      note: () => 'How tall the trees and buildings stand. Pale green is about 6 feet; the darker the green, the taller the trees.' },
    { id: 'surface', label: 'Treetops and roofs', layer: () => byId.lidar_surface,
      note: () => 'The top of everything: every treetop, roof and fencerow, as if the farm were carved in stone.' },
    { id: 'map1981', label: '1981 map', layer: () => byId.topo_1981,
      note: () => 'The government survey map printed in 1981. Green is woodland, brown lines are heights in feet, small black squares are buildings.' },
    { id: 'map1906', label: '1906 map', layer: () => byId.topo_1906,
      note: () => 'Printed in 1906 from a survey made a few years earlier, when every road here was dirt. Black squares are buildings that stood then. It is a small-scale map, so places can be off by 100 feet or more. In places the yellow trail follows a road that was already there.' },
  ];

  // Shows one picture at a time on a map. A new one loads unseen on top of the old one, then fades in.
  function pictureStack(m) {
    let serial = 0, current = null, waiting = null;
    const drop = (p) => {
      clearTimeout(p.timer);
      m.off('sourcedata', p.check);
      if (!m.style) return;                    // the comparison was switched off meanwhile
      if (m.getLayer(p.key)) m.removeLayer(p.key);
      if (m.getSource(p.key)) m.removeSource(p.key);
    };
    function show(def) {
      if (waiting) { drop(waiting); waiting = null; }
      if (current && current.def === def) return;
      const p = { def, key: 'picture-' + ++serial };
      m.addSource(p.key, picture(def));
      m.addLayer({ id: p.key, type: 'raster', source: p.key,
        paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 } }, 'sink-fill');
      const reveal = () => {
        clearTimeout(p.timer);
        m.off('sourcedata', p.check);
        waiting = null;
        const old = current;
        current = p;
        // Step the fade by hand: over the 3D hills MapLibre keeps a drawn copy of each tile, and its own
        // transitions leave those copies stuck part-way. Setting the value refreshes them.
        const start = performance.now(), length = old && !calm.matches ? FADE : 1;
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
    return { show, busy: () => !!waiting };
  }

  let index = photos.findIndex((p) => p.year === 2023);
  if (index < 0) index = photos.length - 1;
  let view = 'photo';
  let baseDef = null, compareDef = null, split = 0.5, playing = null;
  const base = pictureStack(map);
  let overStack = null;

  function refresh() {
    const year = photos[index].year;
    $('year').textContent = photos[index].label;
    $('slider').value = index;
    $('prev').disabled = index === 0;
    $('next').disabled = index === photos.length - 1;
    if (view === 'plants' && !infrared[year]) view = 'photo';
    for (const b of $('view-list').children) {
      b.setAttribute('aria-pressed', String(b.dataset.id === view));
      if (b.dataset.id === 'plants') b.hidden = !infrared[year];
    }
    const v = VIEWS.find((x) => x.id === view);
    baseDef = v.layer();
    $('note').textContent = v.note(baseDef);
    $('time').classList.toggle('idle', view !== 'photo' && view !== 'plants');
    base.show(baseDef);
    // Stop zooming a little past the sharpest level each picture has.
    map.setMaxZoom(Math.max(baseDef.maxZoom, compareDef ? compareDef.maxZoom : 0) + 1);
    labels();
  }

  function setYear(i) {
    index = Math.min(photos.length - 1, Math.max(0, i));
    if (view !== 'photo' && view !== 'plants') view = 'photo';
    refresh();
  }
  function stop() {
    if (!playing) return;
    clearInterval(playing);
    playing = null;
    $('play').textContent = '▶ Play the years';
  }

  $('slider').max = photos.length - 1;
  $('first-year').textContent = photos[0].label;
  $('last-year').textContent = photos[photos.length - 1].label;
  $('welcome-years').textContent = (photos[0].kind === 'bw' ? 'the ' : '') + photos[0].label + ' to ' + photos[photos.length - 1].label;
  $('slider').addEventListener('input', (e) => { stop(); setYear(+e.target.value); });
  $('prev').addEventListener('click', () => { stop(); setYear(index - 1); });
  $('next').addEventListener('click', () => { stop(); setYear(index + 1); });
  $('play').addEventListener('click', () => {
    if (playing) return stop();
    $('play').textContent = '❚❚ Pause';
    if (index === photos.length - 1) setYear(0);
    playing = setInterval(() => {
      if (base.busy()) return;                 // let a slow picture arrive before moving on
      if (index === photos.length - 1) stop(); else setYear(index + 1);
    }, 1600);
  });

  for (const v of VIEWS) {
    if (v.id !== 'photo' && v.id !== 'plants' && !v.layer()) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = v.id;
    b.textContent = v.label;
    b.addEventListener('click', () => { stop(); view = v.id; refresh(); });
    $('view-list').append(b);
  }

  // ---- Places ----------------------------------------------------------
  const PLACES = [
    { label: 'Whole farm', go: () => fitFarm(true) },
    { label: 'Trails in the woods', go: () => { view = trails ? 'trails' : 'photo'; refresh(); map.flyTo({ center: [-91.6702, 43.2478], zoom: 16.5, duration: 1600 }); } },
  ];
  for (const place of PLACES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = place.label;
    b.addEventListener('click', () => { stop(); place.go(); if (narrow()) setPanel(false); });
    $('place-list').append(b);
  }

  // ---- Sinkholes (Iowa's inventory) -----------------------------------
  if (sinkholes) {
    $('sink-label').textContent = 'Sinkholes (' + sinkholes.features.filter((f) => !f.properties.historic).length + ' mapped by the state)';
    $('sink-row').hidden = false;
    const popup = new maplibregl.Popup({ maxWidth: '300px' });
    const near = ({ x, y }, by) => map.queryRenderedFeatures([[x - by, y - by], [x + by, y + by]], { layers: ['sink-fill', 'sink-old'] })[0];
    map.on('click', (e) => {
      const f = near(e.point, 2) || near(e.point, 14);      // a fingertip is wider than the small ones
      if (!f) return;
      const q = f.properties;
      popup.setLngLat(e.lngLat).setText(q.historic
        ? 'A sinkhole was mapped here in the past. It may have been filled in.'
        : 'Sinkhole, about ' + q.acrossFt + ' feet across' + (q.depthFt >= 1 ? ' and ' + Math.round(q.depthFt) + ' feet deep.' : '.')).addTo(map);
    });
    map.on('mousemove', (e) => { map.getCanvas().style.cursor = near(e.point, 2) ? 'pointer' : ''; });
    $('sinks').addEventListener('change', () => popup.remove());
  }

  // ---- Where am I? ---------------------------------------------------
  // For standing on the land with a phone: a blue dot that follows you.
  const limit = backdrop ? new maplibregl.LngLatBounds(backdrop.bounds[0].slice().reverse(), backdrop.bounds[1].slice().reverse()) : farm;
  let watch = null, followed = false;
  function drawHere(at, accuracy) {
    const point = (coordinates, type) => ({ type: 'Feature', properties: {}, geometry: { type, coordinates } });
    const features = [];
    if (at) {
      const up = accuracy / 111320, across = up / Math.cos(at.lat * Math.PI / 180);
      const ring = Array.from({ length: 65 }, (_, i) => [at.lng + across * Math.cos(i * Math.PI / 32), at.lat + up * Math.sin(i * Math.PI / 32)]);
      features.push(point([ring], 'Polygon'), point([at.lng, at.lat], 'Point'));
    }
    hereData = { type: 'FeatureCollection', features };
    for (const m of maps()) if (m.getSource('here')) m.getSource('here').setData(hereData);
  }
  function located({ coords }) {
    const at = new maplibregl.LngLat(coords.longitude, coords.latitude);
    if (!limit.contains(at)) {
      const miles = at.distanceTo(farm.getCenter()) / 1609.344;
      $('here-note').textContent = 'You are about ' + (miles < 10 ? miles.toFixed(1) : Math.round(miles)) + ' miles from the farm. The dot appears when you are there.';
      return;
    }
    $('here-note').textContent = 'The blue dot is you, give or take ' + Math.round(coords.accuracy * 3.28084) + ' feet.';
    drawHere(at, coords.accuracy);
    if (!followed) { followed = true; map.flyTo({ center: at, zoom: Math.max(map.getZoom(), 16.5), duration: 1200 }); }
  }
  function lost() {
    $('here-note').textContent = 'Could not find your location. Check that location is turned on for this page.';
    setHere(false);
  }
  function setHere(on) {
    $('here').setAttribute('aria-pressed', String(on));
    $('here').textContent = on ? 'Stop showing where I am' : 'Show where I am';
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    if (on) {
      followed = false;
      $('here-note').textContent = 'Finding you…';
      watch = navigator.geolocation.watchPosition(located, lost, { enableHighAccuracy: true, timeout: 10000 });
    } else drawHere(null);
  }
  if ('geolocation' in navigator) {
    $('here-row').hidden = false;
    $('here').addEventListener('click', () => {
      const on = watch === null;
      if (!on) $('here-note').textContent = '';
      setHere(on);
    });
  }

  // ---- Then and now ----------------------------------------------------
  // A second map lies over the first, follows it exactly, and is cut off left of the divider.
  // It ignores touches, so every gesture reaches the main map.
  const leftLabel = Object.assign(document.createElement('div'), { className: 'side-label', hidden: true });
  const rightLabel = Object.assign(document.createElement('div'), { className: 'side-label', hidden: true });
  document.body.append(leftLabel, rightLabel);
  const nameOf = (def) => (def.kind === 'nc' || def.kind === 'bw' ? def.label
    : def.kind === 'cir' ? def.year + ' plant health'
    : (VIEWS.find((v) => v.layer() === def) || { label: def.label }).label);

  function labels() {
    leftLabel.hidden = rightLabel.hidden = !compareDef;
    if (!compareDef) return;
    leftLabel.textContent = nameOf(baseDef);
    rightLabel.textContent = nameOf(compareDef);
  }

  function follow() {
    if (!over) return;
    over.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
      elevation: map.getCenterElevation() });
    over.redraw();             // in the same frame as the main map, so the two halves never drift apart
  }
  map.on('move', follow);

  function clip() {
    if (!over) return;
    const width = map.getContainer().clientWidth;
    const x = width * split;
    over.getContainer().style.clipPath = `inset(0 0 0 ${x}px)`;
    $('divider').style.left = x + 'px';
    $('divider').setAttribute('aria-valuenow', Math.round(split * 100));
    leftLabel.style.right = (width - x + 34) + 'px';
    leftLabel.style.left = 'auto';
    rightLabel.style.left = (x + 34) + 'px';
  }
  map.on('resize', () => { if (over) { over.resize(); follow(); clip(); } });

  function setCompare(def) {
    compareDef = def;
    if (!def) {
      if (over) { over.remove(); over.getContainer().remove(); }
      over = overStack = null;
    } else if (!over) {
      const box = Object.assign(document.createElement('div'), { id: 'over' });
      map.getContainer().insertBefore(box, map.getContainer().querySelector('.maplibregl-control-container'));
      const m = over = new maplibregl.Map({
        container: box, style: baseStyle(), interactive: false, attributionControl: false, trackResize: false,
        maxPitch: map.getMaxPitch(), centerClampedToGround: false,
        center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
      });
      m.once('style.load', () => {
        if (over !== m) return;
        drape(m);
        follow();
        overStack = pictureStack(m);
        overStack.show(compareDef);
      });
    } else if (overStack) overStack.show(def);
    $('divider').hidden = !def;
    if (def && narrow()) setPanel(false);      // the handle would sit under the panel
    refresh();
    clip();
  }

  $('compare').append(new Option('Off', ''));
  for (const p of photos.slice().reverse()) $('compare').append(new Option(p.label + ' photo', p.id));
  for (const v of VIEWS) {
    if (v.id === 'photo' || v.id === 'plants' || !v.layer()) continue;
    $('compare').append(new Option(v.label, v.layer().id));
  }
  $('compare').addEventListener('change', (e) => setCompare(byId[e.target.value] || null));

  const divider = $('divider');
  const setSplit = (s) => { split = Math.min(0.97, Math.max(0.03, s)); clip(); };
  const drag = (e) => setSplit(e.clientX / map.getContainer().clientWidth);
  divider.addEventListener('pointerdown', (e) => {
    divider.setPointerCapture(e.pointerId);
    divider.addEventListener('pointermove', drag);
  });
  divider.addEventListener('lostpointercapture', () => divider.removeEventListener('pointermove', drag));
  divider.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -0.03, ArrowRight: 0.03 }[e.key];
    if (by) { setSplit(split + by); e.preventDefault(); }
  });

  // ---- A short guided tour ---------------------------------------------
  function show(o) {
    stop();
    if (o.year != null) { const i = photos.findIndex((q) => q.label === String(o.year)); if (i >= 0) index = i; }
    view = o.view && VIEWS.find((v) => v.id === o.view && v.layer()) ? o.view : 'photo';
    const want = o.compare && byId[o.compare] ? o.compare : '';
    if ($('compare').value !== want) { $('compare').value = want; $('compare').dispatchEvent(new Event('change')); }
    if ($('sinks').checked !== !!o.sinks) { $('sinks').checked = !!o.sinks; $('sinks').dispatchEvent(new Event('change')); }
    refresh();
    // With the hills on, each stop is seen from its own direction; flat, north stays at the top.
    const bearing = hills ? o.turn || 0 : 0;
    if (o.at) map.flyTo({ center: o.at, zoom: o.zoom, bearing, duration: 1800 }); else fitFarm(true, bearing);
  }
  const oldest = photos[0];
  const TOUR = [
    { text: 'This is the farm on August 30, 2023. The yellow line is ' + $('track-label').textContent.replace(/^Trails recorded /, 'the trails, recorded on ').replace(' (', ': ').replace(')', '') + '.', year: 2023 },
    oldest.kind === 'bw' && { text: 'The same land in the ' + oldest.label + ', photographed from an airplane. Look at how the woods and the fields have changed.', year: oldest.label },
    oldest.kind === 'bw' && { text: 'Then and now. Drag the white handle from side to side to compare the ' + oldest.label + ' with 2023.', year: oldest.label, compare: 'naip_2023_nc' },
    { text: 'Back in the woods, the leaves hide everything from the air.', year: 2023, at: [-91.6702, 43.2478], zoom: 16.5, turn: -25 },
    trails && { text: 'But a laser survey, flown before the leaves came out, reaches the ground between the branches. This is the same spot with the trees taken away. Old roads, ditches and paths show up as lines.', view: 'trails', at: [-91.6702, 43.2478], zoom: 16.5, turn: -25 },
    byId.lidar_ground && { text: 'The blue outlines are sinkholes mapped by the state, most of them hidden under trees. Tap one to see how wide and deep it is.', view: 'ground', sinks: true, at: [-91.6700, 43.2492], zoom: 16, turn: 25 },
    byId.topo_1906 && { text: 'A map of this land printed in 1906. The black squares are buildings that stood then. In places the yellow trail follows a road that was already there.', view: 'map1906' },
    { text: 'That is the tour. Slide the year, try the other views, or see the farm in 3D. It is all yours to explore.', year: 2023 },
  ].filter(Boolean);
  let step = -1;
  function tour(i) {
    step = i;
    const on = i >= 0 && i < TOUR.length;
    $('tour').hidden = !on;
    document.body.classList.toggle('touring', on);
    if (!on) { show({ year: 2023 }); if (!narrow()) setPanel(true); return; }
    setPanel(false);
    $('tour-text').textContent = TOUR[i].text;
    $('tour-count').textContent = (i + 1) + ' of ' + TOUR.length;
    $('tour-back').disabled = i === 0;
    $('tour-next').textContent = i === TOUR.length - 1 ? 'Done' : 'Next';
    show(TOUR[i]);
  }
  $('tour-next').addEventListener('click', () => tour(step + 1));
  $('tour-back').addEventListener('click', () => tour(step - 1));
  $('tour-close').addEventListener('click', () => tour(-1));
  $('tour-start').addEventListener('click', () => tour(0));

  // ---- Panel and welcome ----------------------------------------------
  function setPanel(open) {
    $('controls').hidden = !open;
    $('collapse').textContent = open ? 'Hide' : 'Years and views';
    $('collapse').setAttribute('aria-expanded', String(open));
    $('panel').classList.toggle('closed', !open);
  }
  $('collapse').addEventListener('click', () => setPanel($('controls').hidden));

  function fitFarm(fly, bearing = map.getBearing()) {
    const wide = !narrow() && !$('controls').hidden;
    const touring = document.body.classList.contains('touring');
    map.fitBounds(trackBounds || farm, {
      padding: { left: wide ? 380 : 10, top: wide ? 10 : 70, right: 10, bottom: touring ? 170 : 30 },
      bearing, animate: fly, duration: 1200,
    });
  }

  $('status').hidden = true;
  $('time').hidden = $('views').hidden = $('places').hidden = false;
  $('hills').hidden = !terrain;
  $('compare-row').hidden = meta.layers.length < 2;
  if (narrow()) setPanel(false);
  refresh();
  fitFarm(false);

  let seen = false;
  try { seen = sessionStorage.getItem('sersland-welcome') === '1'; } catch (e) { /* private mode */ }
  if (!seen) {
    $('welcome').hidden = false;
    $('welcome-go').focus();
    const close = () => {
      $('welcome').hidden = true;
      try { sessionStorage.setItem('sersland-welcome', '1'); } catch (e) { /* private mode */ }
    };
    $('welcome-go').addEventListener('click', close);
    $('welcome-tour').addEventListener('click', () => { close(); tour(0); });
    $('welcome').addEventListener('click', (e) => { if (e.target === $('welcome')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
  // For trying things from the browser's console.
  window.farmMap = { main: map, over: () => over };
})();
