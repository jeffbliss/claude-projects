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
    const walked = date && !isNaN(date)
      ? ' recorded ' + date.toLocaleDateString('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'long', day: 'numeric' })
      : '';
    $('track-label').textContent = 'Trails' + walked + ' (' + (metres / 1609.344).toFixed(1) + ' miles)';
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
      note: (d) => (d.kind === 'bw' ? 'Black-and-white photo from the ' + d.label + '.' : d.flown ? 'Photo taken ' + longDate(d.flown) + '.' : 'Photo from the summer of ' + d.year + '.'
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

  let index = photos.findIndex((p) => p.year === 2023);
  if (index < 0) index = photos.length - 1;
  let view = 'photo';
  let baseLayer = null, baseDef = null, compareLayer = null, compareDef = null, split = 0.5, playing = null;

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
    return L.tileLayer(def.url || 'tiles/' + def.id + '/{z}/{x}/{y}.webp', {
      pane, bounds, tileSize: def.url ? 256 : meta.tileSize, zoomOffset: def.url ? 0 : -1, attribution: def.credit || '',
      minNativeZoom: def.minZoom + 1, maxNativeZoom: def.maxZoom + 1, maxZoom: 22, keepBuffer: 3,
    });
  }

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
    const def = v.layer();
    $('note').textContent = v.note(def);
    $('time').classList.toggle('idle', view !== 'photo' && view !== 'plants');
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

  // ---- Sinkholes (Iowa's inventory) -----------------------------------
  const sinkGroup = L.layerGroup();
  fetch('data/sinkholes.geojson').then((r) => (r.ok ? r.json() : null)).then((geo) => {
    if (!geo) return;
    map.createPane('marks').style.zIndex = 440;
    let outlined = 0;
    L.geoJSON(geo, {
      pane: 'marks',
      style: { color: '#35e0ff', weight: 2, fillColor: '#35e0ff', fillOpacity: 0.12 },
      pointToLayer: (f, at) => L.circleMarker(at, { pane: 'marks', radius: 5, color: '#35e0ff', weight: 1.5, fillOpacity: 0, dashArray: '2 3' }),
      onEachFeature: (f, layer) => {
        const q = f.properties;
        if (!q.historic) outlined++;
        layer.bindPopup(q.historic
          ? 'A sinkhole was mapped here in the past. It may have been filled in.'
          : 'Sinkhole, about ' + q.acrossFt + ' feet across' + (q.depthFt >= 1 ? ' and ' + Math.round(q.depthFt) + ' feet deep.' : '.'));
      },
    }).addTo(sinkGroup);
    $('sink-label').textContent = 'Sinkholes (' + outlined + ' mapped by the state)';
    $('sink-row').hidden = false;
  }).catch(() => {});
  $('sinks').addEventListener('change', (e) => {
    if (e.target.checked) sinkGroup.addTo(map); else sinkGroup.remove();
  });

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
  document.body.append(leftLabel, rightLabel);
  const nameOf = (def) => (def.kind === 'nc' || def.kind === 'bw' ? def.label
    : def.kind === 'cir' ? def.year + ' plant health'
    : (VIEWS.find((v) => v.layer() === def) || { label: def.label }).label);

  function labels() {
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
    if ($('sinks').checked !== !!o.sinks) { $('sinks').checked = !!o.sinks; $('sinks').dispatchEvent(new Event('change')); }
    refresh();
    if (o.at) map.flyTo(o.at, o.zoom, { duration: 1.8 }); else fitFarm(true);
  }
  const oldest = photos[0];
  const TOUR = [
    { text: 'This is the farm on August 30, 2023. The yellow line is ' + $('track-label').textContent.replace(/^Trails recorded /, 'the trails, recorded on ').replace(' (', ': ').replace(')', '') + '.', year: 2023 },
    oldest.kind === 'bw' && { text: 'The same land in the ' + oldest.label + ', photographed from an airplane. Look at how the woods and the fields have changed.', year: oldest.label },
    oldest.kind === 'bw' && { text: 'Then and now. Drag the white handle from side to side to compare the ' + oldest.label + ' with 2023.', year: oldest.label, compare: 'naip_2023_nc' },
    { text: 'Back in the woods, the leaves hide everything from the air.', year: 2023, at: [43.2478, -91.6702], zoom: 17.5 },
    trails && { text: 'But a laser survey, flown before the leaves came out, reaches the ground between the branches. This is the same spot with the trees taken away. Old roads, ditches and paths show up as lines.', view: 'trails', at: [43.2478, -91.6702], zoom: 17.5 },
    byId.lidar_ground && { text: 'The blue outlines are sinkholes mapped by the state, most of them hidden under trees. Tap one to see how wide and deep it is.', view: 'ground', sinks: true, at: [43.2492, -91.6700], zoom: 17 },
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
    $('welcome-tour').addEventListener('click', () => { close(); tour(0); });
    $('welcome').addEventListener('click', (e) => { if (e.target === $('welcome')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
})();
