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
  const [meta, terrain, sinkholes, parcels, tornado] = await Promise.all(
    ['tiles/layers.json', 'tiles/terrain.json', 'data/sinkholes.geojson', 'data/parcels.geojson', 'data/tornado.geojson'].map(getJson));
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
    const recorded = date && !isNaN(date)
      ? ' recorded ' + date.toLocaleDateString('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'long', day: 'numeric' })
      : '';
    $('track-label').textContent = 'Trails' + recorded + ' (' + (metres / 1609.344).toFixed(1) + ' miles)';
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

  let dropsData = { type: 'FeatureCollection', features: [] };     // drops of rain let go in "Follow the water"
  let hereData = { type: 'FeatureCollection', features: [] };      // the "where am I" dot and its ring

  function baseStyle() {
    const closeUp = (far, close) => ['interpolate', ['linear'], ['zoom'], 16, far, 16.75, close];
    const line = { type: 'line', source: 'track', layout: { 'line-join': 'round', 'line-cap': 'round',
      visibility: $('track').checked ? 'visible' : 'none' } };
    const area = ['==', ['geometry-type'], 'Polygon'], mapped = area;
    const sink = { source: 'sinkholes', layout: { visibility: $('sinks').checked ? 'visible' : 'none' } };
    const storm = { type: 'line', source: 'tornado', layout: { visibility: $('tornado').checked ? 'visible' : 'none' } };
    const style = {
      version: 8,
      sources: {
        track: { type: 'geojson', data: track, tolerance: 0.1 },
        sinkholes: { type: 'geojson', data: sinkholes || { type: 'FeatureCollection', features: [] } },
        here: { type: 'geojson', data: hereData },
        parcels: { type: 'geojson', data: parcels || { type: 'FeatureCollection', features: [] } },
        tornado: { type: 'geojson', data: tornado || { type: 'FeatureCollection', features: [] } },
        drops: { type: 'geojson', data: dropsData },
      },
      layers: [
        { id: 'ground', type: 'background', paint: { 'background-color': '#28332a' } },
        { ...sink, id: 'sink-fill', type: 'fill', filter: mapped, paint: { 'fill-color': '#35e0ff', 'fill-opacity': 0.12 } },
        { ...sink, id: 'sink-line', type: 'line', filter: mapped, paint: { 'line-color': '#35e0ff', 'line-width': 2 } },
        { id: 'parcel-shadow', type: 'line', source: 'parcels', layout: { visibility: $('parcels').checked ? 'visible' : 'none' },
          paint: { 'line-color': '#101010', 'line-width': 4, 'line-opacity': 0.5 } },
        { id: 'parcel-line', type: 'line', source: 'parcels', layout: { visibility: $('parcels').checked ? 'visible' : 'none' },
          paint: { 'line-color': '#ffffff', 'line-width': 1.5, 'line-dasharray': [4, 3] } },
        { ...storm, id: 'tornado-shadow', paint: { 'line-color': '#101010', 'line-width': 7, 'line-opacity': 0.45 } },
        { ...storm, id: 'tornado-line', paint: { 'line-color': '#ff5a3c', 'line-width': 3.5, 'line-dasharray': [2.9, 2.3] } },
        { id: 'drop-line', type: 'line', source: 'drops', filter: ['==', ['geometry-type'], 'LineString'],
          layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#bfe6ff', 'line-width': 4, 'line-opacity': 0.95 } },
        // Close in, a heavy line hides the very path it marks, so thin it and let the picture show through.
        { ...line, id: 'track-shadow', paint: { 'line-color': '#101010', 'line-width': closeUp(6, 4), 'line-opacity': closeUp(0.55, 0.25) } },
        { ...line, id: 'track-line', paint: { 'line-color': '#ffd23f', 'line-width': closeUp(3, 2), 'line-opacity': closeUp(1, 0.75) } },
        { id: 'here-ring', type: 'fill', source: 'here', filter: area, paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.12 } },
        { id: 'here-edge', type: 'line', source: 'here', filter: area, paint: { 'line-color': '#1a73e8', 'line-width': 1 } },
        // Circles stand above the hills instead of being painted on them; keeping them last lets the rest be painted in one go.
        { ...sink, id: 'sink-old', type: 'circle', filter: ['!', mapped],
          paint: { 'circle-radius': 5, 'circle-opacity': 0, 'circle-stroke-color': '#35e0ff', 'circle-stroke-width': 1.5 } },
        { id: 'drop-head', type: 'circle', source: 'drops', filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-radius': 7, 'circle-color': ['case', ['get', 'sunk'], '#101010', '#2a8cff'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } },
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
  switchLayers('tornado', ['tornado-shadow', 'tornado-line']);
  switchLayers('parcels', ['parcel-shadow', 'parcel-line']);
  if (parcels) $('parcel-row').hidden = false;
  if (tornado) $('tornado-row').hidden = false;

  await new Promise((resolve) => map.once('style.load', resolve));

  if (!meta || !meta.layers.length) {
    $('status').textContent = 'The aerial photos have not been added yet. The trails are shown on their own.';
    if (trackBounds) map.fitBounds(trackBounds, { padding: 30, animate: false });
    return;
  }

  // ---- Pictures --------------------------------------------------------
  const farm = new maplibregl.LngLatBounds(meta.bounds[0].slice().reverse(), meta.bounds[1].slice().reverse());
  // A sharp early-spring photo, loaded from Esri's map service as it is viewed: its licence does not allow keeping a copy here.
  // Pinned to Esri's World Imagery release of December 17, 2026 (Wayback 12718), so the picture cannot change under us.
  meta.layers.push({ id: 'esri_spring', label: 'Spring 2022', kind: 'live', year: 2022, minZoom: 11, maxZoom: 19,
    url: 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/12718/{z}/{y}/{x}',
    credit: 'Spring photo: Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' });
  const byId = Object.fromEntries(meta.layers.map((l) => [l.id, l]));
  const photos = meta.layers.filter((l) => l.kind === 'nc' || l.kind === 'bw').sort((a, b) => a.year - b.year);
  const infrared = Object.fromEntries(meta.layers.filter((l) => l.kind === 'cir').map((l) => [l.year, l]));
  const trails = byId.lidar_trails_50cm || byId.lidar_trails;

  // Pictures that do not line up with the others, as measured in tools/fetch_tiles.py, old_trees.py and topo_tiles.py.
  const LOOSE = {
    photo_1930s: 'The 1930s photo can sit up to about 80 feet out of place.',
    photo_1970s: 'The 1970s photo can sit up to about 90 feet out of place.',
    topo_1906: 'Places on the 1906 map can be off by 100 feet or more.',
  };

  // Each choice under "What to show": a label, the layer it resolves to, and a plain description.
  const VIEWS = [
    { id: 'photo', label: 'Photo', layer: () => photos[index],
      note: (d) => (d.id === 'topo_1975' ? 'A photo map printed by the U.S. Geological Survey from photos taken September 26, 1975. It is coarser than the other photos because it was printed in dots, but its date is exact.' : d.kind === 'bw' ? 'Black-and-white photo from the ' + d.label + '.' + (LOOSE[d.id] ? ' ' + LOOSE[d.id] : '') : d.flown ? 'Photo taken ' + longDate(d.flown) + '.' : 'Photo from the summer of ' + d.year + '.'
        ) + (d.maxZoom >= 18 ? ' This is the sharpest photo of the farm.' : '') + (d.year === 2019 ? ' The dark patches are cloud shadows.' : '') },
    { id: 'plants', label: 'Plant health', layer: () => infrared[photos[index].year],
      note: (d) => 'The same ' + d.year + ' photo in infrared. Healthy, growing plants show bright red. Roads and bare fields show pale gray or tan, and water shows dark.' },
    { id: 'trails', label: 'Hidden trails', layer: () => trails,
      note: () => 'The ground under the trees, measured by laser. Red is steep. On a steep hillside a trail or old road shows as a pale thread. On gentler ground a worn lane shows as a thin dark line, and so does a ditch or washout.' },
    { id: 'spring', label: 'Spring, no leaves', layer: () => byId.esri_spring,
      note: () => 'A color photo taken in early spring, before the leaves came out, and the sharpest picture here. Lanes and paths show through the bare woods. Esri lists it as taken March 20, 2022. It comes from Esri\u2019s map service, so it needs an internet connection.' },
    { id: 'ground', label: 'Bare ground', layer: () => byId.lidar_ground,
      note: () => 'The shape of the land with every tree and building removed. Look for terraces, gullies, sinkholes and old field edges.' },
    { id: 'canopy', label: 'Tree height', layer: () => byId.lidar_canopy,
      note: () => 'How tall the trees and buildings stand. Pale green is about 6 feet; the darker the green, the taller the trees.' },
    { id: 'surface', label: 'Treetops and roofs', layer: () => byId.lidar_surface,
      note: () => 'The top of everything: every treetop, roof and fencerow, as if the farm were carved in stone.' },
    { id: 'water', label: 'Follow the water', layer: () => byId.lidar_ground,
      note: () => 'Tap anywhere to let a drop of rain go and watch where it runs; the blue threads are where water gathers. This follows the shape of the ground only: real water also soaks in and runs through culverts and tile lines that the laser cannot see.' },
    { id: 'soil', label: 'Soil colors', layer: () => byId.soil_colour,
      note: () => 'The farm painted in the colors of its own soils, as they look about 20 inches down. Tap any spot for the soil\u2019s name and its corn rating. These are the typical colors of each kind of soil from the USDA soil survey, not samples dug here.' },
    { id: 'survey', label: 'Before the farm', layer: () => byId.glo_survey,
      note: () => 'The ink lines are the first government survey of this land, drawn between 1836 and 1859: section lines, creeks and the acres in each piece. The tree and grass marks show what the surveyors wrote down as they walked: timber and scattered oaks on the farm, and open prairie beyond it to the east and southeast. The marks show the kind of cover, not single trees.' },
    { id: 'map1981', label: '1981 map', layer: () => byId.topo_1981,
      note: () => 'The government survey map printed in 1981. Green is woodland, brown lines are heights in feet, small black squares are buildings.' },
    { id: 'map1906', label: '1906 map', layer: () => byId.topo_1906,
      note: () => 'Printed in 1906 from a survey made a few years earlier, when every road here was dirt. Black squares are buildings that stood then. It is a small-scale map, so places can be off by 100 feet or more. In places the yellow trail follows a road that was already there.' },
  ];

  // Shows one picture at a time on a map. A new one loads unseen on top of the old one, then fades in.
  function pictureStack(m) {
    let serial = 0, current = null, waiting = null;
    const live = (e) => [waiting, current].find((p) => p && p.def.url && p.key === e.sourceId);
    m.on('error', (e) => {
      const p = live(e);
      if (!p) console.error(e.error);          // MapLibre's own habit when nobody listens
      else if (!p.got && !liveDown) { liveDown = true; warn(); }
    });
    m.on('sourcedata', (e) => {
      const p = e.tile && e.tile.state === 'loaded' && live(e);
      if (!p) return;
      p.got = true;
      if (liveDown) { liveDown = false; warn(); }
    });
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
        paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 } }, m.getLayer('streams') ? 'streams' : 'sink-fill');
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
      if (def.url) liveDown = false;
      m.on('sourcedata', p.check);
    }
    return { show, busy: () => !!waiting };
  }

  let index = photos.findIndex((p) => p.year === 2023);
  if (index < 0) index = photos.length - 1;
  let view = 'photo';
  let baseDef = null, compareDef = null, split = 0.5, playing = null;
  let liveDown = false;        // the spring photo comes from another service, which may not answer
  const base = pictureStack(map);
  let overStack = null;

  function refresh() {
    const year = photos[index].year;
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
    const dated = view === 'photo' || view === 'plants';
    $('time').classList.toggle('idle', !dated);
    // Views that are not a photo of one year show their own name where the year would be.
    $('year').textContent = dated ? photos[index].label : v.label;
    $('year').classList.toggle('named', !dated);
    // A picture cannot be compared with itself.
    for (const o of $('compare').options) o.disabled = o.value === baseDef.id;
    if (compareDef === baseDef) { $('compare').value = ''; $('compare').dispatchEvent(new Event('change')); return; }
    modes();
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

  // ---- Tapping the map --------------------------------------------------
  // One popup serves everything. It is closed by hand on each tap, before a new one opens.
  const popup = new maplibregl.Popup({ maxWidth: '300px', closeOnClick: false });
  // A fingertip is wider than a small sinkhole or a thin line, so look a little way around the tap.
  const near = ({ x, y }, by, layers) => map.queryRenderedFeatures([[x - by, y - by], [x + by, y + by]], { layers })[0];
  const SINKS = ['sink-fill', 'sink-old'];
  const picking = () => view === 'water' || view === 'soil';
  map.on('click', (e) => {
    popup.remove();
    const say = (html) => popup.setLngLat(e.lngLat).setHTML(html).addTo(map);
    const sink = near(e.point, 2, SINKS) || near(e.point, 14, SINKS);
    if (sink) return say(sinkText(sink.properties));
    if (near(e.point, 15, ['tornado-line'])) return say(TORNADO);
    const tree = map.getLayer('old-trees') && near(e.point, 8, ['old-trees']);
    if (tree) return say(treeText(tree.properties));
    if (view === 'water' && flow) return drop(e.lngLat);
    const soil = view === 'soil' && map.getLayer('soil') && map.queryRenderedFeatures(e.point, { layers: ['soil'] })[0];
    if (soil) say(soilText(soil.properties) + coverLine(e.lngLat));
  });
  map.on('mousemove', (e) => {
    map.getCanvas().style.cursor = !picking() && (near(e.point, 2, SINKS) || near(e.point, 6, ['tornado-line'])) ? 'pointer' : '';
  });

  // ---- Sinkholes (Iowa's inventory) and the 1987 tornado ----------------
  const sinkText = (q) => (q.historic
    ? 'A sinkhole was mapped here in the past. It may have been filled in.'
    : 'Sinkhole, about ' + q.acrossFt + ' feet across' + (q.depthFt >= 1 ? ' and ' + Math.round(q.depthFt) + ' feet deep.' : '.'));
  if (sinkholes) {
    $('sink-label').textContent = 'Sinkholes (' + sinkholes.features.filter((f) => !f.properties.historic).length + ' mapped by the state)';
    $('sink-row').hidden = false;
  }
  const TORNADO = 'A tornado passed here early in the evening of July 29, 1987. It was rated F2, with a path 10 miles long and about 30 yards wide. Only its start and end were written down, each to about half a mile, so this straight line is approximate.';
  for (const box of ['sinks', 'tornado']) $(box).addEventListener('change', () => popup.remove());

  // ---- Follow the water --------------------------------------------------
  // data/flow.png holds, for every 3.5 m of ground, its height and which neighbour is downhill (tools/flow.py).
  let flow = null, flowAsked = false, streams = null;
  let drops = [];              // each one: the path so far, where its head is, and whether it went underground
  const WORLD = Math.PI * 6378137;      // half the width of the web map, in its own metres
  const STEP = [[0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];     // column, row
  async function loadFlow() {
    flowAsked = true;
    try {
      const info = await fetch('data/flow.json').then((r) => r.json());
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data/flow.png'; });
      const c = document.createElement('canvas');
      c.width = info.width; c.height = info.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height);
      const paint = g.createImageData(c.width, c.height);
      for (let i = 0; i < px.data.length; i += 4) {
        const size = (px.data[i + 2] >> 4) & 3;                    // 0 none, 1 thread, 2 run, 3 creek
        if (size) paint.data.set([60, 170, 255, [0, 110, 190, 255][size]], i);
      }
      g.putImageData(paint, 0, 0);
      const [[s, w], [n, e]] = info.bounds;
      streams = { type: 'image', url: c.toDataURL(), coordinates: [[w, n], [e, n], [e, s], [w, s]] };
      flow = { info, data: px.data };
      modes();
    } catch (e) { $('note').textContent = 'The water map could not be loaded.'; }
  }
  function drawDrops() {
    const feature = (type, coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
    dropsData = { type: 'FeatureCollection', features: drops.flatMap((d) => [
      feature('LineString', d.line), feature('Point', d.line[d.line.length - 1], { sunk: d.sunk })]) };
    for (const m of maps()) if (m.getSource('drops')) m.getSource('drops').setData(dropsData);
  }
  function drop(at) {
    const { west, east, north, south, width, height, cellMetres } = flow.info;
    const m = maplibregl.MercatorCoordinate.fromLngLat(at), p = { x: (2 * m.x - 1) * WORLD, y: (1 - 2 * m.y) * WORLD };
    let c = Math.floor((p.x - west) / (east - west) * width), r = Math.floor((north - p.y) / (north - south) * height);
    if (c < 1 || r < 1 || c >= width - 1 || r >= height - 1) return;
    const place = (cc, rr) => new maplibregl.MercatorCoordinate(
      ((west + (cc + 0.5) / width * (east - west)) / WORLD + 1) / 2,
      (1 - (north - (rr + 0.5) / height * (north - south)) / WORLD) / 2).toLngLat().toArray();
    const high = (cc, rr) => { const i = (rr * width + cc) * 4; return (flow.data[i] * 256 + flow.data[i + 1]) * flow.info.unit; };
    const path = [at.toArray()], top = high(c, r);
    let run = 0, edge = false;
    for (let n = 0; n < 30000; n++) {
      const d = flow.data[(r * width + c) * 4 + 2] & 15;
      if (!d) { edge = c < 1 || r < 1 || c >= width - 1 || r >= height - 1; break; }
      c += STEP[d][0]; r += STEP[d][1];
      run += cellMetres * (STEP[d][0] && STEP[d][1] ? Math.SQRT2 : 1);
      path.push(place(c, r));
    }
    const feet = (m) => Math.round(m * 3.28084).toLocaleString('en-US');
    const fall = Math.max(0, top - high(c, r));
    const far = run > 1609 ? (run / 1609.344).toFixed(1) + ' miles' : feet(run) + ' feet';
    const say = path.length < 3 ? 'This spot is the bottom of a sinkhole: water here goes straight underground.'
      : 'This drop ran ' + far + ' and fell ' + feet(fall) + ' feet. ' + (edge ? 'It left the edge of this map, still running downhill.' : 'It ended in a sinkhole, where the water goes underground.');
    while (drops.length > 4) drops.shift();
    const one = { line: [path[0], path[0]], sunk: false };
    drops.push(one);
    const length = Math.min(7000, Math.max(1200, path.length * 9)), began = performance.now();
    const frame = (now) => {
      if (!drops.includes(one)) return;
      const k = Math.min(path.length, Math.max(2, Math.ceil((now - began) / length * path.length)));
      if (path.length > 1) one.line = path.slice(0, k);
      one.sunk = k >= path.length && !edge;
      drawDrops();
      if (k < path.length) return requestAnimationFrame(frame);
      $('note').textContent = say;
      popup.setLngLat(path[path.length - 1]).setText(say).addTo(map);
    };
    requestAnimationFrame(frame);
  }

  // ---- Soils ---------------------------------------------------------------
  let soils = null, soilsAsked = false;
  async function loadSoils() {
    soilsAsked = true;
    soils = await getJson('data/soils.geojson');
    modes();
  }
  const plain = (t) => (t || '').replace(/ ?\(.*\)/, '').replace(/^stratified /, '');
  function soilText(q) {
    const row = (c, words) => '<div class="soil-row"><span class="swatch" style="background:' + c + '"></span>' + words + '</div>';
    return '<b>' + q.name + '</b>'
      + (q.top ? row(q.top, 'At the surface: ' + plain(q.topName)) + row(q.deep, '20 inches down: ' + plain(q.deepName)) : '')
      + (q.csr != null ? '<div class="soil-row">Corn suitability rating: <b>' + q.csr + '</b> out of 100</div>' : '');
  }

  // ---- Land cover, in the soils view -----------------------------------------
  // data/landcover.png holds the national land-cover class of each spot in 2024 and in 1985 (tools/landcover.py).
  let cover = null, coverAsked = false;
  async function loadCover() {
    coverAsked = true;
    try {
      const info = await getJson('data/landcover.json');
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data/landcover.png'; });
      const c = document.createElement('canvas');
      c.width = info.width; c.height = info.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height);
      const paint = g.createImageData(c.width, c.height);
      const rgb = {};
      for (const [code, k] of Object.entries(info.classes)) rgb[code] = [1, 3, 5].map((i) => parseInt(k.colour.slice(i, i + 2), 16));
      for (let i = 0; i < px.data.length; i += 4) if (rgb[px.data[i]]) paint.data.set([...rgb[px.data[i]], 255], i);
      g.putImageData(paint, 0, 0);
      const [[s, w], [n, e]] = info.bounds;
      cover = { info, data: px.data, source: { type: 'image', url: c.toDataURL(), coordinates: [[w, n], [e, n], [e, s], [w, s]] } };
      modes();
    } catch (e) { /* the soils view works without it */ }
  }
  function coverLine(lngLat) {
    if (!cover) return '';
    const { west, east, north, south, width, height, classes, years } = cover.info;
    const p = maplibregl.MercatorCoordinate.fromLngLat(lngLat), world = 2 * Math.PI * 6378137;
    const x = (p.x - 0.5) * world, y = (0.5 - p.y) * world;
    const c = Math.floor((x - west) / (east - west) * width), r = Math.floor((north - y) / (north - south) * height);
    if (c < 0 || r < 0 || c >= width || r >= height) return '';
    const i = (r * width + c) * 4, now = classes[cover.data[i]], then = classes[cover.data[i + 1]];
    if (!now) return '';
    return '<div class="soil-row">Land cover in ' + years[0] + ': ' + now.name.toLowerCase()
      + (then && then.name !== now.name ? ' (in ' + years[1] + ': ' + then.name.toLowerCase() + ')' : '') + '</div>';
  }
  $('cover').addEventListener('change', () => refresh());

  // ---- Trees that have stood since the 1930s ----------------------------------
  const treeText = (q) => {
    const old = (typeof q.seen === 'string' ? JSON.parse(q.seen) : q.seen).filter((d) => d !== '2020s');
    return 'A tree has stood in this spot since at least the 1930s: one shows here in the photos from the '
      + old.join(', ').replace(/, ([^,]*)$/, ' and $1') + '. The tree here now is about ' + q.height_ft
      + ' feet tall. The old photos can sit several yards off, so in them the ring may be beside the tree.';
  };
  let oldTrees = null;
  getJson('data/old_trees.geojson').then((geo) => {
    if (!geo || !geo.features.length) return;
    oldTrees = geo;
    $('tree-row').hidden = false;
    modes();
  });
  $('trees').addEventListener('change', () => { popup.remove(); modes(); });

  // What each view adds on top of its picture.
  function modes() {
    const water = view === 'water', soil = view === 'soil';
    if (soil && !coverAsked) loadCover();
    $('cover-row').hidden = !(soil && cover);
    const covered = !!(soil && cover && $('cover').checked);
    if (covered) $('note').textContent = 'What the national land-cover map shows for ' + cover.info.years[0] + ', in squares about 100 feet across: brown is row crops, yellow is hay or pasture, green is woods, pink is roads, yards and buildings. Tap a spot to see what it was in ' + cover.info.years[1] + '. It is read from satellite pictures, so edges and small patches can be wrong.';
    if (water && !flowAsked) loadFlow();
    if (soil && !soilsAsked) loadSoils();
    const only = (m, id, on) => { if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
    for (const m of maps()) {
      if (!m.getLayer('sink-fill')) continue;  // the second map is still starting; it calls this again when ready
      if (streams && !m.getSource('streams')) {
        m.addSource('streams', streams);
        m.addLayer({ id: 'streams', type: 'raster', source: 'streams', paint: { 'raster-fade-duration': 0 } }, 'sink-fill');
      }
      only(m, 'streams', water);
      if (cover && !m.getSource('cover')) {
        m.addSource('cover', cover.source);
        m.addLayer({ id: 'cover', type: 'raster', source: 'cover', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'nearest', 'raster-opacity': 0.7 } }, 'sink-fill');
      }
      only(m, 'cover', covered);
      if (oldTrees && !m.getSource('old-trees')) {
        m.addSource('old-trees', { type: 'geojson', data: oldTrees });
        m.addLayer({ id: 'old-trees', type: 'circle', source: 'old-trees',
          paint: { 'circle-radius': 13, 'circle-color': '#7dff8a', 'circle-opacity': 0.12, 'circle-stroke-color': '#7dff8a', 'circle-stroke-width': 3 } });
      }
      only(m, 'old-trees', $('trees').checked);
    }
    // Unseen: the picture already shows the colours, and this only answers taps.
    if (soils && !map.getSource('soils')) {
      map.addSource('soils', { type: 'geojson', data: soils });
      map.addLayer({ id: 'soil', type: 'fill', source: 'soils', paint: { 'fill-opacity': 0 } }, 'sink-fill');
    }
    only(map, 'soil', soil);
    if (!water) {
      if (drops.length) { drops = []; drawDrops(); }
      popup.remove();
    }
    map.getContainer().classList.toggle('pick', picking());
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
  const caution = Object.assign(document.createElement('div'), { id: 'caution', hidden: true });
  caution.setAttribute('role', 'status');
  document.body.append(leftLabel, rightLabel, caution);
  // A short line on the map itself, because on a phone the panel and its notes are closed.
  function warn() {
    const shown = [baseDef, compareDef].filter(Boolean);
    const words = shown.map((d) => LOOSE[d.id]).filter(Boolean);
    if (liveDown && shown.some((d) => d.url)) words.unshift('The spring photo did not load. It needs an internet connection. Try again later.');
    caution.textContent = words.join(' ');
    caution.hidden = !words.length;
  }
  const nameOf = (def) => (def.kind === 'nc' || def.kind === 'bw' ? def.label
    : def.kind === 'cir' ? def.year + ' plant health'
    : (VIEWS.find((v) => v.layer() === def) || { label: def.label }).label);

  function labels() {
    warn();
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
        modes();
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
    for (const id of ['sinks', 'tornado', 'trees', 'cover']) {
      if ($(id).checked !== !!o[id]) { $(id).checked = !!o[id]; $(id).dispatchEvent(new Event('change')); }
    }
    refresh();
    // With the hills on, each stop is seen from its own direction; flat, north stays at the top.
    const bearing = hills ? o.turn || 0 : 0;
    if (!o.at) return fitFarm(true, bearing);
    // The card covers the bottom of the screen, so land a little high to keep the subject above it.
    const lift = document.body.classList.contains('touring') ? (narrow() ? 110 : 70) : 0;
    map.flyTo({ center: o.at, zoom: o.zoom, bearing, offset: [0, -lift], duration: 1800 });
  }
  const oldest = photos[0];
  const TOUR = [
    { text: 'This is the farm on August 30, 2023. The yellow line is ' + $('track-label').textContent.replace(/^Trails recorded /, 'the trails, recorded on ').replace(' (', ': ').replace(')', '') + '.', year: 2023 },
    oldest.kind === 'bw' && { text: 'The same land in the ' + oldest.label + ', photographed from an airplane. Look at how the woods and the fields have changed.', year: oldest.label },
    oldest.kind === 'bw' && { text: 'Then and now. Drag the white handle from side to side to compare the ' + oldest.label + ' with 2023.', year: oldest.label, compare: 'naip_2023_nc' },
    { text: 'Back in the woods, the leaves hide everything from the air.', year: 2023, at: [-91.6702, 43.2478], zoom: 16.5, turn: -25 },
    trails && { text: 'But a laser survey, flown before the leaves came out, reaches the ground between the branches. This is the same spot with the trees taken away. Old roads, ditches and paths show up as lines.', view: 'trails', at: [-91.6702, 43.2478], zoom: 16.5, turn: -25 },
    byId.lidar_ground && { text: 'The blue outlines are sinkholes mapped by the state, most of them hidden under trees. Tap one to see how wide and deep it is.', view: 'ground', sinks: true, at: [-91.6700, 43.2492], zoom: 16, turn: 25 },
    byId.topo_1906 && { text: 'A map of this land printed in 1906. The black squares are buildings that stood then. In places the yellow trail follows a road that was already there.', view: 'map1906', at: [-91.6671, 43.2437], zoom: 14 },
    { text: 'That is the tour. Slide the year, try the other views, or see the farm in 3D. It is all yours to explore.', year: 2023 },
  ].filter(Boolean);

  // Things that are true of this land, each shown on the view that makes it plain.
  const FACTS = [
    byId.glo_survey && { text: 'In 1830, by a treaty signed at Prairie du Chien, this land became part of the \u201cNeutral Ground\u201d, a strip 40 miles wide across northeast Iowa, meant to keep the Dakota apart from the Sauk and Meskwaki. A second treaty, in 1832, set this part of it aside for the Ho-Chunk (Winnebago) people, who were moved to Minnesota in 1848.', view: 'survey' },
    byId.glo_survey && { text: 'Government surveyors first measured this land between 1836 and 1859. They recorded timber and scattered oaks on what is now the farm. The nearest open prairie was just beyond it, to the east and southeast.', view: 'survey' },
    byId.lidar_ground && { text: 'Under the soil is limestone, laid down in a shallow sea about 450 million years ago. Water slowly dissolves it, and that is why this land has sinkholes: the state has mapped 51 of them on the farm, the widest 168 feet across.', view: 'ground', sinks: true, at: [-91.6700, 43.2492], zoom: 15.5 },
    byId.lidar_ground && { text: 'By the shape of the ground, rain that falls on about a quarter of the farm never reaches a creek on the surface. It runs into a sinkhole and goes underground. That counts only the sinkholes the state has mapped, so the true share may be larger. Tap the map to try it.', view: 'water' },
    byId.soil_colour && { text: 'About a dozen main soils are mapped on the farm. The most common are Downs and Fayette silt loams, which formed in silt blown here by the wind. Their corn ratings run from 5 on the steep, stony slopes to 90 on the best ridgetop ground.', view: 'soil' },
    byId.soil_colour && { text: 'The national land-cover map for 2024 puts 56 percent of the farm in row crops, 18 percent in hay or pasture and 21 percent in woods. In 1985 it was 52, 20 and 23 percent.', view: 'soil', cover: true },
    byId.topo_1981 && { text: 'Limestone was quarried here. The 1981 map marks two quarries with crossed picks, and the trail passes through one of the old pits.', view: 'map1981', at: [-91.6665, 43.2328], zoom: 15.5 },
    { text: 'A tornado passed just north of the trails early in the evening of July 29, 1987. It was rated F2 and ran 10 miles. Only its start and end were written down, so the red line is approximate.', year: 2023, tornado: true },
    byId.lidar_canopy && { text: 'The laser survey of April 2020 found that the woods on this map are typically about 50 feet tall, with the tallest crowns over 85 feet.', view: 'canopy', at: [-91.6702, 43.2478], zoom: 15.5 },
    oldest.kind === 'bw' && { text: 'Twelve trees that stand alone in the ' + oldest.label + ' photo still have a tall tree in the same spot today, 59 to 77 feet high. The green rings mark five of them here. It may not be the very same tree each time, but a tree has stood there all along.', year: oldest.label, trees: true, at: [-91.6712, 43.2355], zoom: 16 },
    byId.lidar_ground && { text: 'The lowest ground on the farm is about 890 feet above sea level and the highest about 1,178 feet: a rise of 288 feet.', view: 'ground' },
  ].filter(Boolean);
  let deck = TOUR;
  let step = -1;
  function tour(i) {
    step = i;
    const on = i >= 0 && i < deck.length;
    $('tour').hidden = !on;
    document.body.classList.toggle('touring', on);
    if (!on) { show({ year: 2023 }); if (!narrow()) setPanel(true); return; }
    setPanel(false);
    $('tour-text').textContent = deck[i].text;
    $('tour-count').textContent = (i + 1) + ' of ' + deck.length;
    $('tour-back').disabled = i === 0;
    $('tour-next').textContent = i === deck.length - 1 ? 'Done' : 'Next';
    show(deck[i]);
  }
  $('tour-next').addEventListener('click', () => tour(step + 1));
  $('tour-back').addEventListener('click', () => tour(step - 1));
  $('tour-close').addEventListener('click', () => tour(-1));
  $('tour-start').addEventListener('click', () => { deck = TOUR; tour(0); });
  $('facts-start').addEventListener('click', () => { deck = FACTS; tour(0); });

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
    $('welcome-tour').addEventListener('click', () => { close(); deck = TOUR; tour(0); });
    $('welcome').addEventListener('click', (e) => { if (e.target === $('welcome')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
  // For trying things from the browser's console.
  window.farmMap = { main: map, over: () => over };
})();
