(async function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const narrow = () => window.innerWidth < 700;
  // A full date, or just the month when the two halves of the farm were photographed on different days.
  const longDate = (iso) => (iso.length === 7
    ? 'in ' + new Date(iso + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long' })
    : new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }));

  const map = L.map('map', { zoomControl: false, zoomSnap: 0.5, attributionControl: true });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ position: 'bottomleft', metric: false }).addTo(map);
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('Photos: USDA · Laser survey: USGS, State of Iowa');
  map.createPane('backdrop').style.zIndex = 150;
  map.createPane('base').style.zIndex = 200;
  map.createPane('compare').style.zIndex = 210;
  map.createPane('track').style.zIndex = 450;

  // ---- The trails (GPS track) -----------------------------------------
  const trackGroup = L.layerGroup().addTo(map);
  const trackLines = [];
  let trackBounds = null;
  try {
    const xml = new DOMParser().parseFromString(await (await fetch('sersland-farm.gpx')).text(), 'application/xml');
    let metres = 0;
    for (const seg of xml.getElementsByTagName('trkseg')) {
      const pts = Array.from(seg.getElementsByTagName('trkpt'), (p) => L.latLng(+p.getAttribute('lat'), +p.getAttribute('lon')));
      for (let i = 1; i < pts.length; i++) metres += pts[i - 1].distanceTo(pts[i]);
      const shadow = L.polyline(pts, { pane: 'track', color: '#101010', interactive: false }).addTo(trackGroup);
      const line = L.polyline(pts, { pane: 'track', color: '#ffd23f', interactive: false }).addTo(trackGroup);
      trackLines.push([shadow, line]);
      trackBounds = trackBounds ? trackBounds.extend(line.getBounds()) : line.getBounds();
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
  // Close in, a heavy line hides the very path it marks, so thin it and let the picture show through.
  function styleTrack() {
    const close = map.getZoom() >= 17.5;
    for (const [shadow, line] of trackLines) {
      shadow.setStyle({ weight: close ? 4 : 6, opacity: close ? 0.25 : 0.55 });
      line.setStyle({ weight: close ? 2 : 3, opacity: close ? 0.75 : 1 });
    }
  }
  map.on('zoomend', styleTrack);
  $('track').addEventListener('change', (e) => (e.target.checked ? trackGroup.addTo(map) : trackGroup.remove()));

  // ---- Pictures --------------------------------------------------------
  let meta = null;
  try {
    const r = await fetch('tiles/layers.json');
    if (r.ok) meta = await r.json();
  } catch (e) { /* handled below */ }

  if (!meta || !meta.layers.length) {
    $('status').textContent = 'The aerial photos have not been added yet. The trails are shown on their own.';
    if (trackBounds) map.fitBounds(trackBounds, { padding: [30, 30] });
    else map.setView([43.2437, -91.6671], 15);
    return;
  }

  // Pulled in a hair so a tile that only touches the edge is not asked for.
  const bounds = L.latLngBounds(meta.bounds).pad(-0.0005);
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

  let index = photos.findIndex((p) => p.year === 2023);
  if (index < 0) index = photos.length - 1;
  let view = 'photo';
  let baseLayer = null, baseDef = null, compareLayer = null, compareDef = null, split = 0.5, playing = null;
  let liveDown = false;        // the spring photo comes from another service, which may not answer

  const backdrop = meta.backdrop;
  const limit = backdrop ? L.latLngBounds(backdrop.bounds) : bounds;
  if (backdrop) {
    L.tileLayer('tiles/backdrop/{z}/{x}/{y}.webp', {
      pane: 'backdrop', bounds: limit, tileSize: meta.tileSize, zoomOffset: -1, opacity: 0.55,
      minNativeZoom: backdrop.minZoom + 1, maxNativeZoom: backdrop.maxZoom + 1, maxZoom: 22,
    }).addTo(map);
  }
  map.setMinZoom((backdrop ? backdrop.minZoom : meta.layers[0].minZoom) + 1.5);
  map.setMaxBounds(limit);
  map.options.maxBoundsViscosity = 0.9;

  function tileLayer(def, pane) {
    const layer = L.tileLayer(def.url || 'tiles/' + def.id + '/{z}/{x}/{y}.webp', {
      pane, bounds, tileSize: def.url ? 256 : meta.tileSize, zoomOffset: def.url ? 0 : -1, attribution: def.credit || '',
      minNativeZoom: def.minZoom + 1, maxNativeZoom: def.maxZoom + 1, maxZoom: 22, keepBuffer: 3,
    });
    if (def.url) {
      let got = false;
      liveDown = false;
      layer.on('tileload', () => { got = true; if (liveDown) { liveDown = false; warn(); } });
      layer.on('tileerror', () => { if (!got && !liveDown) { liveDown = true; warn(); } });
    }
    return layer;
  }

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
    const def = v.layer();
    $('note').textContent = v.note(def);
    const dated = view === 'photo' || view === 'plants';
    $('time').classList.toggle('idle', !dated);
    // Views that are not a photo of one year show their own name where the year would be.
    $('year').textContent = dated ? photos[index].label : v.label;
    $('year').classList.toggle('named', !dated);
    for (const o of $('compare').options) o.disabled = o.value === def.id;
    if (compareDef === def) { $('compare').value = ''; $('compare').dispatchEvent(new Event('change')); return; }
    modes();
    if (def !== baseDef) {
      const old = baseLayer;
      baseDef = def;
      baseLayer = tileLayer(def, 'base').addTo(map);
      // Keep the old picture underneath until the new one has loaded, so years change without a flash.
      if (old) {
        baseLayer.once('load', () => old.remove());
        setTimeout(() => old.remove(), 2500);
      }
    }
    // Stop zooming a little past the sharpest level each picture has.
    map.setMaxZoom(Math.max(def.maxZoom, compareDef ? compareDef.maxZoom : 0) + 2);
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
    playing = setInterval(() => (index === photos.length - 1 ? stop() : setYear(index + 1)), 1600);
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
    { label: 'Trails in the woods', go: () => { view = trails ? 'trails' : 'photo'; refresh(); map.flyTo([43.2478, -91.6702], 17.5, { duration: 1.6 }); } },
  ];
  for (const place of PLACES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = place.label;
    b.addEventListener('click', () => { stop(); place.go(); if (narrow()) setPanel(false); });
    $('place-list').append(b);
  }

  map.createPane('marks').style.zIndex = 440;

  // ---- Sinkholes (Iowa's inventory) -----------------------------------
  const sinkGroup = L.layerGroup();
  const sinkText = (q) => (q.historic
    ? 'A sinkhole was mapped here in the past. It may have been filled in.'
    : 'Sinkhole, about ' + q.acrossFt + ' feet across' + (q.depthFt >= 1 ? ' and ' + Math.round(q.depthFt) + ' feet deep.' : '.'));
  fetch('data/sinkholes.geojson').then((r) => (r.ok ? r.json() : null)).then((geo) => {
    if (!geo) return;
    let outlined = 0;
    L.geoJSON(geo, {
      pane: 'marks',
      style: { color: '#35e0ff', weight: 2, fillColor: '#35e0ff', fillOpacity: 0.12 },
      pointToLayer: (f, at) => L.circleMarker(at, { pane: 'marks', radius: 5, color: '#35e0ff', weight: 1.5, fillOpacity: 0, dashArray: '2 3' }),
      onEachFeature: (f, layer) => {
        if (!f.properties.historic) outlined++;
        layer.bindPopup(sinkText(f.properties));
      },
    }).addTo(sinkGroup);
    // An unseen wide rim around each one, so a small sinkhole is still easy to tap.
    L.geoJSON(geo, { pane: 'marks', filter: (f) => !f.properties.historic, style: { opacity: 0, weight: 26, fillOpacity: 0 },
      onEachFeature: (f, layer) => layer.bindPopup(sinkText(f.properties)) }).addTo(sinkGroup);
    $('sink-label').textContent = 'Sinkholes (' + outlined + ' mapped by the state)';
    $('sink-row').hidden = false;
  }).catch(() => {});
  $('sinks').addEventListener('change', (e) => {
    if (e.target.checked) sinkGroup.addTo(map); else sinkGroup.remove();
  });

  // ---- The 1987 tornado --------------------------------------------------
  const tornadoGroup = L.layerGroup();
  fetch('data/tornado.geojson').then((r) => (r.ok ? r.json() : null)).then((geo) => {
    if (!geo) return;
    const say = 'A tornado passed here early in the evening of July 29, 1987. It was rated F2, with a path 10 miles long and about 30 yards wide. Only its start and end were written down, each to about half a mile, so this straight line is approximate.';
    L.geoJSON(geo, { pane: 'marks', interactive: false, style: { color: '#101010', weight: 7, opacity: 0.45 } }).addTo(tornadoGroup);
    L.geoJSON(geo, { pane: 'marks', style: { color: '#ff5a3c', weight: 3.5, dashArray: '10 8' } }).bindPopup(say).addTo(tornadoGroup);
    L.geoJSON(geo, { pane: 'marks', style: { opacity: 0, weight: 30 } }).bindPopup(say).addTo(tornadoGroup);
    $('tornado-row').hidden = false;
  }).catch(() => {});
  $('tornado').addEventListener('change', (e) => {
    if (e.target.checked) tornadoGroup.addTo(map); else tornadoGroup.remove();
  });

  // ---- Follow the water --------------------------------------------------
  // data/flow.png holds, for every 3.5 m of ground, its height and which neighbour is downhill (tools/flow.py).
  let flow = null, flowAsked = false, streams = null;
  const drops = L.layerGroup();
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
      streams = L.imageOverlay(c.toDataURL(), info.bounds, { pane: 'marks', interactive: false, className: 'streams' });
      flow = { info, data: px.data };
      modes();
    } catch (e) { $('note').textContent = 'The water map could not be loaded.'; }
  }
  function drop(latlng) {
    const { west, east, north, south, width, height, cellMetres } = flow.info;
    const p = L.CRS.EPSG3857.project(latlng);
    let c = Math.floor((p.x - west) / (east - west) * width), r = Math.floor((north - p.y) / (north - south) * height);
    if (c < 1 || r < 1 || c >= width - 1 || r >= height - 1) return;
    const place = (cc, rr) => L.CRS.EPSG3857.unproject(L.point(west + (cc + 0.5) / width * (east - west), north - (rr + 0.5) / height * (north - south)));
    const high = (cc, rr) => { const i = (rr * width + cc) * 4; return (flow.data[i] * 256 + flow.data[i + 1]) * flow.info.unit; };
    const path = [latlng], top = high(c, r);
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
    while (drops.getLayers().length > 8) drops.removeLayer(drops.getLayers()[0]);
    const line = L.polyline([latlng], { pane: 'marks', color: '#bfe6ff', weight: 4, opacity: 0.95, interactive: false }).addTo(drops);
    const head = L.circleMarker(latlng, { pane: 'marks', radius: 7, color: '#fff', weight: 2, fillColor: '#2a8cff', fillOpacity: 1, interactive: false }).addTo(drops);
    const length = Math.min(7000, Math.max(1200, path.length * 9)), began = performance.now();
    const frame = (now) => {
      if (!drops.hasLayer(line)) return;
      const k = Math.min(path.length, Math.max(2, Math.ceil((now - began) / length * path.length)));
      line.setLatLngs(path.slice(0, k));
      head.setLatLng(path[k - 1]);
      if (k < path.length) return requestAnimationFrame(frame);
      head.setStyle({ fillColor: edge ? '#2a8cff' : '#101010' });
      $('note').textContent = say;
      head.options.interactive = true;
      L.popup({ autoPan: false }).setLatLng(path[k - 1]).setContent(say).openOn(map);
    };
    requestAnimationFrame(frame);
  }

  // ---- Soils ---------------------------------------------------------------
  let soils = null, soilsAsked = false;
  function loadSoils() {
    soilsAsked = true;
    fetch('data/soils.geojson').then((r) => r.json()).then((geo) => {
      const plain = (t) => (t || '').replace(/ ?\(.*\)/, '').replace(/^stratified /, '');
      soils = L.geoJSON(geo, { pane: 'marks', style: { stroke: false, fillOpacity: 0 },
        onEachFeature: (f, layer) => {
          const q = f.properties;
          const row = (c, words) => '<div class="soil-row"><span class="swatch" style="background:' + c + '"></span>' + words + '</div>';
          const html = '<b>' + q.name + '</b>'
            + (q.top ? row(q.top, 'At the surface: ' + plain(q.topName)) + row(q.deep, '20 inches down: ' + plain(q.deepName)) : '')
            + (q.csr != null ? '<div class="soil-row">Corn suitability rating: <b>' + q.csr + '</b> out of 100</div>' : '');
          layer.on('click', (e) => L.popup().setLatLng(e.latlng).setContent(html + coverLine(e.latlng)).openOn(map));
        } });
      modes();
    }).catch(() => {});
  }

  // ---- Land cover, in the soils view -----------------------------------------
  // data/landcover.png holds the national land-cover class of each spot in 2024 and in 1985 (tools/landcover.py).
  let cover = null, coverAsked = false, coverLayer = null;
  async function loadCover() {
    coverAsked = true;
    try {
      const info = await fetch('data/landcover.json').then((r) => r.json());
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data/landcover.png'; });
      const c = document.createElement('canvas');
      c.width = info.width; c.height = info.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height);
      const paint = g.createImageData(c.width, c.height);
      const rgb = {};
      for (const [code, k] of Object.entries(info.classes)) rgb[code] = [1, 3, 5].map((i) => parseInt(k.colour.slice(i, i + 2), 16));
      for (let i = 0; i < px.data.length; i += 4) if (rgb[px.data[i]]) paint.data.set([...rgb[px.data[i]], 175], i);
      g.putImageData(paint, 0, 0);
      coverLayer = L.imageOverlay(c.toDataURL(), info.bounds, { pane: 'marks', interactive: false, className: 'cover' });
      cover = { info, data: px.data };
      modes();
    } catch (e) { /* the soils view works without it */ }
  }
  function coverLine(latlng) {
    if (!cover) return '';
    const { west, east, north, south, width, height, classes, years } = cover.info;
    const p = L.CRS.EPSG3857.project(latlng);
    const c = Math.floor((p.x - west) / (east - west) * width), r = Math.floor((north - p.y) / (north - south) * height);
    if (c < 0 || r < 0 || c >= width || r >= height) return '';
    const i = (r * width + c) * 4, now = classes[cover.data[i]], then = classes[cover.data[i + 1]];
    if (!now) return '';
    return '<div class="soil-row">Land cover in ' + years[0] + ': ' + now.name.toLowerCase()
      + (then && then.name !== now.name ? ' (in ' + years[1] + ': ' + then.name.toLowerCase() + ')' : '') + '</div>';
  }
  $('cover').addEventListener('change', () => refresh());

  // ---- Trees that have stood since the 1930s ----------------------------------
  const treeGroup = L.layerGroup();
  fetch('data/old_trees.geojson').then((r) => (r.ok ? r.json() : null)).then((geo) => {
    if (!geo || !geo.features.length) return;
    L.geoJSON(geo, {
      pointToLayer: (f, at) => L.circleMarker(at, { pane: 'marks', radius: 13, color: '#7dff8a', weight: 3, fillColor: '#7dff8a', fillOpacity: 0.12 }),
      onEachFeature: (f, layer) => {
        const old = f.properties.seen.filter((d) => d !== '2020s');
        layer.bindPopup('A tree has stood in this spot since at least the 1930s: one shows here in the photos from the '
          + old.join(', ').replace(/, ([^,]*)$/, ' and $1') + '. The tree here now is about ' + f.properties.height_ft
          + ' feet tall. The old photos can sit several yards off, so in them the ring may be beside the tree.');
      },
    }).addTo(treeGroup);
    $('tree-row').hidden = false;
  }).catch(() => {});
  $('trees').addEventListener('change', (e) => {
    if (e.target.checked) treeGroup.addTo(map); else treeGroup.remove();
  });

  // What each view adds on top of its picture.
  function modes() {
    const water = view === 'water', soil = view === 'soil';
    if (soil && !coverAsked) loadCover();
    $('cover-row').hidden = !(soil && cover);
    const covered = soil && cover && $('cover').checked;
    if (coverLayer) { if (covered) coverLayer.addTo(map); else coverLayer.remove(); }
    if (covered) $('note').textContent = 'What the national land-cover map shows for ' + cover.info.years[0] + ', in squares about 100 feet across: brown is row crops, yellow is hay or pasture, green is woods, pink is roads, yards and buildings. Tap a spot to see what it was in ' + cover.info.years[1] + '. It is read from satellite pictures, so edges and small patches can be wrong.';
    if (water && !flowAsked) loadFlow();
    if (soil && !soilsAsked) loadSoils();
    if (streams) { if (water) streams.addTo(map); else streams.remove(); }
    if (water) drops.addTo(map); else { drops.clearLayers(); drops.remove(); map.closePopup(); }
    if (soils) { if (soil) soils.addTo(map); else soils.remove(); }
    map.getContainer().classList.toggle('pick', water || soil);
  }
  map.on('click', (e) => { if (view === 'water' && flow) drop(e.latlng); });

  // ---- Property lines ---------------------------------------------------
  const parcelGroup = L.layerGroup();
  let farmBounds = null;
  fetch('data/parcels.geojson').then((r) => (r.ok ? r.json() : null)).then((geo) => {
    if (!geo) return;
    if (!map.getPane('marks')) map.createPane('marks').style.zIndex = 440;
    const casing = L.geoJSON(geo, { pane: 'marks', interactive: false, style: { color: '#101010', weight: 4, opacity: 0.5, fill: false } }).addTo(parcelGroup);
    L.geoJSON(geo, { pane: 'marks', interactive: false, style: { color: '#ffffff', weight: 1.5, opacity: 0.95, fill: false, dashArray: '6 5' } }).addTo(parcelGroup);
    farmBounds = casing.getBounds();
    if (trackBounds) farmBounds.extend(trackBounds);
    $('parcel-row').hidden = false;
  }).catch(() => {});
  $('parcels').addEventListener('change', (e) => {
    if (e.target.checked) parcelGroup.addTo(map); else parcelGroup.remove();
  });

  // ---- Where am I? ---------------------------------------------------
  // For standing on the land with a phone: a blue dot that follows you.
  let here = null, ring = null, watching = false, followed = false;
  function located(e) {
    const at = e.latlng;
    if (!limit.contains(at)) {
      const miles = at.distanceTo(bounds.getCenter()) / 1609.344;
      $('here-note').textContent = 'You are about ' + (miles < 10 ? miles.toFixed(1) : Math.round(miles)) + ' miles from the farm. The dot appears when you are there.';
      return;
    }
    $('here-note').textContent = 'The blue dot is you, give or take ' + Math.round(e.accuracy * 3.28084) + ' feet.';
    if (!here) {
      ring = L.circle(at, { radius: e.accuracy, pane: 'track', color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
      here = L.circleMarker(at, { radius: 9, pane: 'track', color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false }).addTo(map);
    }
    here.setLatLng(at);
    ring.setLatLng(at).setRadius(e.accuracy);
    if (!followed) { followed = true; map.flyTo(at, Math.max(map.getZoom(), 17.5), { duration: 1.2 }); }
  }
  map.on('locationfound', located);
  map.on('locationerror', () => {
    $('here-note').textContent = 'Could not find your location. Check that location is turned on for this page.';
    setHere(false);
  });
  function setHere(on) {
    watching = on;
    $('here').setAttribute('aria-pressed', String(on));
    $('here').textContent = on ? 'Stop showing where I am' : 'Show where I am';
    if (on) { followed = false; $('here-note').textContent = 'Finding you…'; map.locate({ watch: true, enableHighAccuracy: true }); }
    else { map.stopLocate(); if (here) { here.remove(); ring.remove(); here = ring = null; } }
  }
  if ('geolocation' in navigator) {
    $('here-row').hidden = false;
    $('here').addEventListener('click', () => { setHere(!watching); if (!watching) $('here-note').textContent = ''; });
  }

  // ---- Then and now ----------------------------------------------------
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
    const on = !!compareLayer;
    leftLabel.hidden = rightLabel.hidden = !on;
    if (!on) return;
    leftLabel.textContent = nameOf(baseDef);
    rightLabel.textContent = nameOf(compareDef);
  }

  function clip() {
    const pane = map.getPane('compare');
    if (!compareLayer) { pane.style.clipPath = ''; return; }
    const size = map.getSize();
    const x = size.x * split;
    const a = map.containerPointToLayerPoint([x, 0]);
    const b = map.containerPointToLayerPoint([size.x, size.y]);
    pane.style.clipPath = `polygon(${a.x}px ${a.y}px, ${b.x}px ${a.y}px, ${b.x}px ${b.y}px, ${a.x}px ${b.y}px)`;
    $('divider').style.left = x + 'px';
    leftLabel.style.right = (size.x - x + 34) + 'px';
    leftLabel.style.left = 'auto';
    rightLabel.style.left = (x + 34) + 'px';
  }
  map.on('move zoom zoomend resize', clip);

  $('compare').append(new Option('Off', ''));
  for (const p of photos.slice().reverse()) $('compare').append(new Option(p.label + ' photo', p.id));
  for (const v of VIEWS) {
    if (v.id === 'photo' || v.id === 'plants' || !v.layer()) continue;
    $('compare').append(new Option(v.label, v.layer().id));
  }
  $('compare').addEventListener('change', (e) => {
    if (compareLayer) compareLayer.remove();
    compareDef = e.target.value ? byId[e.target.value] : null;
    compareLayer = compareDef ? tileLayer(compareDef, 'compare').addTo(map) : null;
    $('divider').hidden = !compareLayer;
    if (compareLayer && narrow()) setPanel(false);   // the handle would sit under the panel
    refresh();
    clip();
  });

  const divider = $('divider');
  divider.addEventListener('pointerdown', (e) => {
    divider.setPointerCapture(e.pointerId);
    const move = (ev) => { split = Math.min(0.97, Math.max(0.03, ev.clientX / map.getSize().x)); clip(); };
    const up = () => { divider.removeEventListener('pointermove', move); divider.removeEventListener('pointerup', up); };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', up);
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
    if (!o.at) return fitFarm(true);
    // The card covers the bottom of the screen, so aim a little low to keep the subject above it.
    const lift = document.body.classList.contains('touring') ? (narrow() ? 110 : 70) : 0;
    map.flyTo(map.unproject(map.project(o.at, o.zoom).add([0, lift]), o.zoom), o.zoom, { duration: 1.8 });
  }
  const oldest = photos[0];
  const TOUR = [
    { text: 'This is the farm on August 30, 2023. The yellow line is ' + $('track-label').textContent.replace(/^Trails recorded /, 'the trails, recorded on ').replace(' (', ': ').replace(')', '') + '.', year: 2023 },
    oldest.kind === 'bw' && { text: 'The same land in the ' + oldest.label + ', photographed from an airplane. Look at how the woods and the fields have changed.', year: oldest.label },
    oldest.kind === 'bw' && { text: 'Then and now. Drag the white handle from side to side to compare the ' + oldest.label + ' with 2023.', year: oldest.label, compare: 'naip_2023_nc' },
    { text: 'Back in the woods, the leaves hide everything from the air.', year: 2023, at: [43.2478, -91.6702], zoom: 17.5 },
    trails && { text: 'But a laser survey, flown before the leaves came out, reaches the ground between the branches. This is the same spot with the trees taken away. Old roads, ditches and paths show up as lines.', view: 'trails', at: [43.2478, -91.6702], zoom: 17.5 },
    byId.lidar_ground && { text: 'The blue outlines are sinkholes mapped by the state, most of them hidden under trees. Tap one to see how wide and deep it is.', view: 'ground', sinks: true, at: [43.2492, -91.6700], zoom: 17 },
    byId.topo_1906 && { text: 'A map of this land printed in 1906. The black squares are buildings that stood then. In places the yellow trail follows a road that was already there.', view: 'map1906', at: [43.2437, -91.6671], zoom: 15 },
    { text: 'That is the tour. Slide the year, try the other views, or see the farm in 3D. It is all yours to explore.', year: 2023 },
  ].filter(Boolean);

  // Things that are true of this land, each shown on the view that makes it plain.
  const FACTS = [
    byId.glo_survey && { text: 'In 1830, by a treaty signed at Prairie du Chien, this land became part of the \u201cNeutral Ground\u201d, a strip 40 miles wide across northeast Iowa, meant to keep the Dakota apart from the Sauk and Meskwaki. A second treaty, in 1832, set this part of it aside for the Ho-Chunk (Winnebago) people, who were moved to Minnesota in 1848.', view: 'survey' },
    byId.glo_survey && { text: 'Government surveyors first measured this land between 1836 and 1859. They recorded timber and scattered oaks on what is now the farm. The nearest open prairie was just beyond it, to the east and southeast.', view: 'survey' },
    byId.lidar_ground && { text: 'Under the soil is limestone, laid down in a shallow sea about 450 million years ago. Water slowly dissolves it, and that is why this land has sinkholes: the state has mapped 51 of them on the farm, the widest 168 feet across.', view: 'ground', sinks: true, at: [43.2492, -91.6700], zoom: 16.5 },
    byId.lidar_ground && { text: 'By the shape of the ground, rain that falls on about a quarter of the farm never reaches a creek on the surface. It runs into a sinkhole and goes underground. That counts only the sinkholes the state has mapped, so the true share may be larger. Tap the map to try it.', view: 'water' },
    byId.soil_colour && { text: 'About a dozen main soils are mapped on the farm. The most common are Downs and Fayette silt loams, which formed in silt blown here by the wind. Their corn ratings run from 5 on the steep, stony slopes to 90 on the best ridgetop ground.', view: 'soil' },
    byId.soil_colour && { text: 'The national land-cover map for 2024 puts 56 percent of the farm in row crops, 18 percent in hay or pasture and 21 percent in woods. In 1985 it was 52, 20 and 23 percent.', view: 'soil', cover: true },
    byId.topo_1981 && { text: 'Limestone was quarried here. The 1981 map marks two quarries with crossed picks, and the trail passes through one of the old pits.', view: 'map1981', at: [43.2328, -91.6665], zoom: 16.5 },
    { text: 'A tornado passed just north of the trails early in the evening of July 29, 1987. It was rated F2 and ran 10 miles. Only its start and end were written down, so the red line is approximate.', year: 2023, tornado: true },
    byId.lidar_canopy && { text: 'The laser survey of April 2020 found that the woods on this map are typically about 50 feet tall, with the tallest crowns over 85 feet.', view: 'canopy', at: [43.2478, -91.6702], zoom: 16.5 },
    oldest.kind === 'bw' && { text: 'Twelve trees that stand alone in the ' + oldest.label + ' photo still have a tall tree in the same spot today, 59 to 77 feet high. The green rings mark five of them here. It may not be the very same tree each time, but a tree has stood there all along.', year: oldest.label, trees: true, at: [43.2355, -91.6712], zoom: 17 },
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

  function fitFarm(fly) {
    const wide = !narrow() && !$('controls').hidden;
    const touring = document.body.classList.contains('touring');
    const options = { paddingTopLeft: [wide ? 380 : 10, wide ? 10 : 70], paddingBottomRight: [10, touring ? 170 : 30], duration: 1.2 };
    const target = (fly && $('parcels').checked && farmBounds) || trackBounds || bounds;
    if (fly) map.flyToBounds(target, options);
    else map.fitBounds(target, options);
  }


  $('status').hidden = true;
  $('time').hidden = $('views').hidden = $('places').hidden = false;
  $('compare-row').hidden = meta.layers.length < 2;
  if (narrow()) setPanel(false);
  fitFarm(false);
  refresh();
  styleTrack();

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
})();
