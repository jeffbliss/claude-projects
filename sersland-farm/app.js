(async function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const narrow = () => window.innerWidth < 700;
  const map = L.map('map', { zoomControl: false, zoomSnap: 0.5, attributionControl: true });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ position: 'bottomleft', metric: false }).addTo(map);
  map.attributionControl.setPrefix(false);
  map.createPane('backdrop').style.zIndex = 150;
  map.createPane('base').style.zIndex = 200;
  map.createPane('compare').style.zIndex = 210;
  map.createPane('track').style.zIndex = 450;

  let meta = null;
  try {
    const r = await fetch('tiles/layers.json');
    if (r.ok) meta = await r.json();
  } catch (e) { /* handled below */ }
  // The words, places and numbers both maps share (content.js).
  const farm = await FarmContent.load(meta), say = farm.say;
  map.attributionControl.addAttribution(farm.credit);
  $('about').innerHTML = farm.about.map((p) => '<p>' + p + '</p>').join('');

  // ---- The trails (GPS track) -----------------------------------------
  const trackGroup = L.layerGroup().addTo(map);
  const trackLines = [];
  let trackBounds = null;
  try {
    const xml = new DOMParser().parseFromString(await (await fetch('sersland-farm.gpx')).text(), 'application/xml');
    for (const seg of xml.getElementsByTagName('trkseg')) {
      const pts = Array.from(seg.getElementsByTagName('trkpt'), (p) => L.latLng(+p.getAttribute('lat'), +p.getAttribute('lon')));
      const shadow = L.polyline(pts, { pane: 'track', color: '#101010', interactive: false }).addTo(trackGroup);
      const line = L.polyline(pts, { pane: 'track', color: '#ffd23f', interactive: false }).addTo(trackGroup);
      trackLines.push([shadow, line]);
      trackBounds = trackBounds ? trackBounds.extend(line.getBounds()) : line.getBounds();
    }
    const when = xml.querySelector('metadata > time');
    $('track-label').textContent = say.trails(when && new Date(when.textContent));
  } catch (e) {
    $('track-label').textContent = say.noTrails;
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
  if (!meta || !meta.layers.length) {
    $('status').textContent = say.noPhotos;
    if (trackBounds) map.fitBounds(trackBounds, { padding: [30, 30] });
    else map.setView([43.2437, -91.6671], 15);
    return;
  }

  // Pulled in a hair so a tile that only touches the edge is not asked for.
  const bounds = L.latLngBounds(meta.bounds).pad(-0.0005);
  const pics = farm.pictures, { byId, photos, infrared } = pics;
  const VIEWS = farm.views.map((v) => ({ ...v, layer: () => v.pick(pics, index) }));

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
  const go = (place) => {
    if (place.whole) return fitFarm(true);
    view = VIEWS.find((v) => v.id === place.view).layer() ? place.view : 'photo';
    refresh();
    map.flyTo(place.at, place.zoom, { duration: 1.6 });
  };
  for (const place of farm.places) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = place.label;
    b.addEventListener('click', () => { stop(); go(place); if (narrow()) setPanel(false); });
    $('place-list').append(b);
  }

  map.createPane('marks').style.zIndex = 440;

  // ---- Sinkholes (Iowa's inventory) -----------------------------------
  const sinkGroup = L.layerGroup();
  fetch('data/sinkholes.geojson').then((r) => (r.ok ? r.json() : null)).then((geo) => {
    if (!geo) return;
    L.geoJSON(geo, {
      pane: 'marks',
      style: { color: '#35e0ff', weight: 2, fillColor: '#35e0ff', fillOpacity: 0.12 },
      pointToLayer: (f, at) => L.circleMarker(at, { pane: 'marks', radius: 5, color: '#35e0ff', weight: 1.5, fillOpacity: 0, dashArray: '2 3' }),
      onEachFeature: (f, layer) => {
        layer.bindPopup(say.sinkhole(f.properties));
      },
    }).addTo(sinkGroup);
    // An unseen wide rim around each one, so a small sinkhole is still easy to tap.
    L.geoJSON(geo, { pane: 'marks', filter: (f) => !f.properties.historic, style: { opacity: 0, weight: 26, fillOpacity: 0 },
      onEachFeature: (f, layer) => layer.bindPopup(say.sinkhole(f.properties)) }).addTo(sinkGroup);
    $('sink-label').textContent = say.sinkholes;
    $('sink-row').hidden = false;
  }).catch(() => {});
  $('sinks').addEventListener('change', (e) => {
    if (e.target.checked) sinkGroup.addTo(map); else sinkGroup.remove();
  });

  // ---- The 1987 tornado --------------------------------------------------
  const tornadoGroup = L.layerGroup();
  fetch('data/tornado.geojson').then((r) => (r.ok ? r.json() : null)).then((geo) => {
    if (!geo) return;
    L.geoJSON(geo, { pane: 'marks', interactive: false, style: { color: '#101010', weight: 7, opacity: 0.45 } }).addTo(tornadoGroup);
    L.geoJSON(geo, { pane: 'marks', style: { color: '#ff5a3c', weight: 3.5, dashArray: '10 8' } }).bindPopup(say.tornado).addTo(tornadoGroup);
    L.geoJSON(geo, { pane: 'marks', style: { opacity: 0, weight: 30 } }).bindPopup(say.tornado).addTo(tornadoGroup);
    $('tornado-row').hidden = false;
  }).catch(() => {});
  $('tornado').addEventListener('change', (e) => {
    if (e.target.checked) tornadoGroup.addTo(map); else tornadoGroup.remove();
  });

  // ---- Follow the water --------------------------------------------------
  // The model and the tracing are in water.js.
  let flow = null, flowAsked = false, streams = null;
  const drops = L.layerGroup();
  async function loadFlow() {
    flowAsked = true;
    try {
      const got = await FarmWater.load();
      streams = L.imageOverlay(FarmWater.streams(got), got.info.bounds, { pane: 'marks', interactive: false, className: 'streams' });
      flow = got;
      modes();
    } catch (e) { $('note').textContent = say.waterDown; }
  }
  function drop(latlng) {
    const fate = FarmWater.trace(flow, latlng.lat, latlng.lng), { path } = fate;
    const words = FarmWater.sentence(fate);
    if (fate.end === 'outside') return L.popup({ autoPan: false }).setLatLng(latlng).setContent(words).openOn(map);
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
      head.setStyle({ fillColor: fate.end === 'sinkhole' ? '#101010' : '#2a8cff' });
      $('note').textContent = words;
      head.options.interactive = true;
      // Make room for the words when the drop ends in view, but never follow it off the screen.
      L.popup({ autoPan: map.getBounds().contains(path[k - 1]) }).setLatLng(path[k - 1]).setContent(words).openOn(map);
    };
    requestAnimationFrame(frame);
  }

  // ---- Soils ---------------------------------------------------------------
  let soils = null, soilsAsked = false;
  function loadSoils() {
    soilsAsked = true;
    fetch('data/soils.geojson').then((r) => r.json()).then((geo) => {
      soils = L.geoJSON(geo, { pane: 'marks', style: { stroke: false, fillOpacity: 0 },
        onEachFeature: (f, layer) => {
          layer.on('click', (e) => L.popup().setLatLng(e.latlng).setContent(say.soil(f.properties) + coverLine(e.latlng)).openOn(map));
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
    return say.cover(now, then, years);
  }
  $('cover').addEventListener('change', () => refresh());

  // What each view adds on top of its picture.
  function modes() {
    const water = view === 'water', soil = view === 'soil';
    if (soil && !coverAsked) loadCover();
    $('cover-row').hidden = !(soil && cover);
    const covered = soil && cover && $('cover').checked;
    if (coverLayer) { if (covered) coverLayer.addTo(map); else coverLayer.remove(); }
    if (covered) $('note').textContent = say.coverNote(cover.info.years);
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
    const words = shown.map((d) => farm.loose[d.id]).filter(Boolean);
    if (liveDown && shown.some((d) => d.url)) words.unshift(say.springDown);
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
    for (const id of ['sinks', 'tornado', 'cover']) {
      if ($(id).checked !== !!o[id]) { $(id).checked = !!o[id]; $(id).dispatchEvent(new Event('change')); }
    }
    refresh();
    if (!o.at) return fitFarm(true);
    // The card covers the bottom of the screen, so aim a little low to keep the subject above it.
    const lift = document.body.classList.contains('touring') ? (narrow() ? 110 : 70) : 0;
    map.flyTo(map.unproject(map.project(o.at, o.zoom).add([0, lift]), o.zoom), o.zoom, { duration: 1.8 });
  }
  const TOUR = farm.tour, FACTS = farm.facts;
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
