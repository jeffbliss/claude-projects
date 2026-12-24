(async function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const LIDAR = {
    ground: 'Bare ground from the 2019\u20132020 lidar survey, 1 m per pixel, with trees and buildings removed. Shows terraces, gullies, old field lines and sinkholes.',
    surface: 'Top surface from the 2019\u20132020 lidar survey, 1 m per pixel, including treetops and roofs.',
    canopy: 'Height of trees and buildings above the ground from the 2019\u20132020 lidar survey. Pale green is about 2 m, dark green is 30 m or more.',
  };
  const KIND = { nc: 'Natural color', cir: 'Color infrared: healthy vegetation shows red, bare soil and water show blue-green or dark.' };

  const map = L.map('map', { zoomControl: false, zoomSnap: 0.5, attributionControl: true });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ position: 'bottomleft' }).addTo(map);
  map.createPane('base').style.zIndex = 200;
  map.createPane('compare').style.zIndex = 210;
  map.createPane('track').style.zIndex = 450;

  // ---- GPS track -------------------------------------------------------
  const trackGroup = L.layerGroup().addTo(map);
  let trackBounds = null;
  try {
    const xml = new DOMParser().parseFromString(await (await fetch('sersland-farm.gpx')).text(), 'application/xml');
    let metres = 0;
    for (const seg of xml.getElementsByTagName('trkseg')) {
      const pts = Array.from(seg.getElementsByTagName('trkpt'), (p) => L.latLng(+p.getAttribute('lat'), +p.getAttribute('lon')));
      for (let i = 1; i < pts.length; i++) metres += pts[i - 1].distanceTo(pts[i]);
      L.polyline(pts, { pane: 'track', color: '#101010', weight: 6, opacity: 0.55, interactive: false }).addTo(trackGroup);
      const line = L.polyline(pts, { pane: 'track', color: '#ffd23f', weight: 3, opacity: 1 }).addTo(trackGroup);
      trackBounds = trackBounds ? trackBounds.extend(line.getBounds()) : line.getBounds();
    }
    const name = xml.querySelector('trk > name');
    trackGroup.eachLayer((l) => l.options.interactive !== false && l.bindTooltip(name ? name.textContent : 'Track', { sticky: true }));
    const when = xml.querySelector('metadata > time');
    const date = when ? new Date(when.textContent) : null;
    const walked = date && !isNaN(date)
      ? date.toLocaleDateString('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'long', day: 'numeric' }) + ', '
      : '';
    $('track-info').textContent = '(' + walked + (metres / 1000).toFixed(1) + ' km, ' + (metres / 1609.344).toFixed(1) + ' mi)';
  } catch (e) {
    $('track-info').textContent = '(could not load)';
  }
  $('track').addEventListener('change', (e) => (e.target.checked ? trackGroup.addTo(map) : trackGroup.remove()));

  // ---- Imagery ---------------------------------------------------------
  let meta = null;
  try {
    const r = await fetch('tiles/layers.json');
    if (r.ok) meta = await r.json();
  } catch (e) { /* handled below */ }

  if (!meta || !meta.layers.length) {
    $('status').textContent = 'The aerial photos have not been added yet. The GPS track is shown on its own.';
    if (trackBounds) map.fitBounds(trackBounds, { padding: [30, 30] });
    else map.setView([43.2437, -91.6671], 15);
    return;
  }

  const bounds = L.latLngBounds(meta.bounds);
  const deepest = Math.max(...meta.layers.map((l) => l.maxZoom)) + 1;
  map.setMinZoom(meta.layers[0].minZoom + 1);
  map.setMaxZoom(deepest + 2);
  map.setMaxBounds(bounds.pad(0.5));
  map.attributionControl.setPrefix(false);
  const credit = (def) => def.via === 'geotree'
    ? 'Lidar: USGS 3DEP and State of Iowa via <a href="https://www.geotree.uni.edu/">UNI GeoTREE Center</a>'
    : 'Imagery: USDA NAIP via ' + (def.via === 'geoplatform'
    ? '<a href="https://imagery.geoplatform.gov/iipp/rest/services/NAIP">GeoPlatform</a>'
    : def.via === 'usda' ? '<a href="https://naip-usdaonline.hub.arcgis.com/">USDA Farm Production and Conservation</a>'
    : '<a href="https://ortho.gis.iastate.edu/">Iowa State University GIS Facility</a>');

  function tileLayer(def, pane) {
    return L.tileLayer('tiles/' + def.id + '/{z}/{x}/{y}.webp', {
      pane, bounds, tileSize: meta.tileSize, zoomOffset: -1,
      minNativeZoom: def.minZoom + 1, maxNativeZoom: def.maxZoom + 1, maxZoom: deepest + 2,
      attribution: credit(def), keepBuffer: 3,
    });
  }

  const defs = Object.fromEntries(meta.layers.map((l) => [l.id, l]));
  let baseId = null, baseLayer = null, compareLayer = null, split = 0.5;

  function describe(def) {
    if (LIDAR[def.kind]) return LIDAR[def.kind];
    const res = { 18: '30 cm', 17: '60 cm', 16: '1 m' }[def.maxZoom] || '';
    const flown = def.flown
      ? 'Flown ' + new Date(def.flown + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' })
      : def.year + ' NAIP';
    return flown + ', ' + res + ' per pixel. ' + KIND[def.kind];
  }

  function setBase(id) {
    if (baseLayer) baseLayer.remove();
    baseId = id;
    baseLayer = tileLayer(defs[id], 'base').addTo(map);
    for (const b of $('year-list').children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    $('note').textContent = describe(defs[id]);
    labels();
  }

  for (const def of meta.layers) {
    if (LIDAR[def.kind] && !$('year-list').querySelector('hr')) $('year-list').append(document.createElement('hr'));
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = def.id;
    b.textContent = def.label;
    b.addEventListener('click', () => setBase(def.id));
    $('year-list').append(b);
  }
  $('compare').append(new Option('Nothing', ''));
  for (const def of meta.layers) $('compare').append(new Option(def.label, def.id));

  // ---- Side-by-side compare -------------------------------------------
  const leftLabel = Object.assign(document.createElement('div'), { className: 'side-label', hidden: true });
  const rightLabel = Object.assign(document.createElement('div'), { className: 'side-label', hidden: true });
  document.body.append(leftLabel, rightLabel);

  function labels() {
    const on = !!compareLayer;
    leftLabel.hidden = rightLabel.hidden = !on;
    if (!on) return;
    leftLabel.textContent = defs[baseId].label;
    rightLabel.textContent = defs[$('compare').value].label;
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
    leftLabel.style.right = (size.x - x + 30) + 'px';
    leftLabel.style.left = 'auto';
    rightLabel.style.left = (x + 30) + 'px';
  }
  map.on('move zoom zoomend resize', clip);

  $('compare').addEventListener('change', (e) => {
    if (compareLayer) compareLayer.remove();
    compareLayer = e.target.value ? tileLayer(defs[e.target.value], 'compare').addTo(map) : null;
    $('divider').hidden = !compareLayer;
    labels();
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

  // ---- Panel -----------------------------------------------------------
  $('collapse').addEventListener('click', (e) => {
    const open = $('controls').hidden;
    $('controls').hidden = !open;
    e.target.textContent = open ? 'Hide' : 'Show';
    e.target.setAttribute('aria-expanded', String(open));
  });

  $('status').hidden = true;
  $('years').hidden = false;
  $('compare-row').hidden = meta.layers.length < 2;
  setBase(meta.layers[0].id);
  const wide = window.innerWidth >= 700;
  if (!wide) $('collapse').click();
  map.fitBounds(trackBounds || bounds, { paddingTopLeft: [wide ? 350 : 20, wide ? 20 : 70], paddingBottomRight: [20, 40] });
})();
