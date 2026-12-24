// The flat map: draws what ui.js asks for, with Leaflet. The list of what a map must be able to do is at the top of ui.js.
FarmUI.start((on, setup) => {
  'use strict';
  const { meta, bounds, limit, calm } = setup;
  const map = L.map('map', { zoomControl: false, zoomSnap: 0.5, maxZoom: 20, zoomAnimation: !calm, fadeAnimation: !calm, inertia: !calm, maxBoundsViscosity: 0.9 });
  L.control.scale({ position: 'bottomright', metric: false }).addTo(map);
  map.attributionControl.setPrefix(false).addAttribution(setup.credit);
  // What lies over what.
  for (const [name, z] of Object.entries({ backdrop: 150, base: 200, compare: 210, film: 430, marks: 440, field: 445, track: 450 })) map.createPane(name).style.zIndex = z;
  const corners = (p) => ({ paddingTopLeft: [p.left, p.top], paddingBottomRight: [p.right, p.bottom] });
  map.setView(setup.opening.at, setup.opening.zoom, { animate: false });

  // ---- Pictures ------------------------------------------------------------
  // Pulled in a hair so a tile that only touches the edge is not asked for.
  const area = L.latLngBounds(bounds).pad(-0.0005);
  function layer(def, pane) {
    if (def.image) return L.imageOverlay(def.image, def.bounds, { pane, className: 'coarse', interactive: false });
    const l = L.tileLayer(def.url || 'tiles/' + def.id + '/{z}/{x}/{y}.webp' + (def.query || ''), {
      pane, bounds: area, tileSize: def.url ? 256 : meta.tileSize, zoomOffset: def.url ? 0 : -1, attribution: def.credit || '',
      minNativeZoom: def.minZoom + 1, maxNativeZoom: def.maxZoom + 1, maxZoom: 22, keepBuffer: 3,
    });
    return l.on('tileload', () => on.tile(def, true)).on('tileerror', () => on.tile(def, false));
  }
  if (meta.backdrop) {
    L.tileLayer('tiles/backdrop/{z}/{x}/{y}.webp', {
      pane: 'backdrop', bounds: limit, tileSize: meta.tileSize, zoomOffset: -1, opacity: 0.55,
      minNativeZoom: meta.backdrop.minZoom + 1, maxNativeZoom: meta.backdrop.maxZoom + 1, maxZoom: 22,
    }).addTo(map);
  }
  map.setMinZoom((meta.backdrop ? meta.backdrop.minZoom : meta.layers[0].minZoom) + 0.5);
  map.setMaxBounds(setup.roam);

  let base = null, baseDef = null, over = null, waiting = false, share = 0.5;
  function picture(def) {
    if (def === baseDef) return;
    const old = base, now = base = layer(def, 'base');
    baseDef = def;
    waiting = true;
    // Keep the old picture underneath until the new one has loaded, so years change without a flash.
    const ready = () => { if (old) old.remove(); if (now === base) waiting = false; };
    now.once('load', ready);
    setTimeout(ready, 2500);
    now.addTo(map);
  }
  function compare(def) {
    if (over) over.remove();
    over = def ? layer(def, 'compare').addTo(map) : null;
    clip();
  }
  // The second picture is cut off left of the handle.
  function clip() {
    const pane = map.getPane('compare');
    if (!over) { pane.style.clipPath = ''; return; }
    const size = map.getSize(), a = map.containerPointToLayerPoint([size.x * share, 0]), b = map.containerPointToLayerPoint(size);
    pane.style.clipPath = `polygon(${a.x}px ${a.y}px, ${b.x}px ${a.y}px, ${b.x}px ${b.y}px, ${a.x}px ${b.y}px)`;
  }
  map.on('move zoom zoomend resize', clip);

  // A see-through picture over both pictures and under every line. The address may be a file or a "data:" picture made on the page.
  const images = {}, same = (a, b) => a.url === b.url && a.opacity === b.opacity && !a.pixelated === !b.pixelated && String(a.bounds) === String(b.bounds);
  function image(id, spec) {
    if (images[id] && spec && same(images[id].spec, spec)) return;
    if (images[id]) images[id].layer.remove();
    delete images[id];
    if (spec) images[id] = { spec, layer: L.imageOverlay(spec.url, spec.bounds, { pane: 'film', opacity: spec.opacity, interactive: false, className: spec.pixelated ? 'coarse' : '' }).addTo(map) };
  }

  // ---- Lines, marks and words ------------------------------------------------
  // Close in, a heavy line hides the very path it marks, so thin it and let the picture show through.
  const near = () => map.getZoom() >= 17.5;
  const STYLES = {
    track: () => [{ color: '#101010', weight: near() ? 4 : 6, opacity: near() ? 0.25 : 0.55 }, { color: '#ffd23f', weight: near() ? 2 : 3, opacity: near() ? 0.75 : 1 }],
    // Property lines have to show on a bright summer photo and on a gray one alike, so the dark edge carries them: white dashes 8 long, 6 apart.
    parcels: () => [{ color: '#101010', weight: 5, opacity: 0.8, fill: false, lineCap: 'butt' }, { color: '#ffffff', weight: 2, opacity: 1, fill: false, dashArray: '8 6', lineCap: 'butt' }],
    // One crop field: an unbroken white line, heavier than the dashes of the property lines.
    field: () => [{ color: '#101010', weight: 7, opacity: 0.8, fill: false }, { color: '#ffffff', weight: 3, opacity: 1, fill: false }],
    sinks: () => [{ color: '#101010', weight: 4, opacity: 0.4, fill: false }, { color: '#35e0ff', weight: 2, fillColor: '#35e0ff', fillOpacity: 0.12 }],
    tornado: () => [{ color: '#101010', weight: 7, opacity: 0.8 }, { color: '#ff5a3c', weight: 3.5, dashArray: '10 8' }],
    drops: () => [{ color: '#101010', weight: 7, opacity: 0.45 }, { color: '#bfe6ff', weight: 4, opacity: 0.95 }],
    ring: () => [{ color: '#fff', weight: 4, opacity: 0.6, fill: false }, { color: '#1a73e8', weight: 2, fillColor: '#1a73e8', fillOpacity: 0.12 }],
  };
  const SPOTS = {
    sinks: () => ({ radius: 5, color: '#35e0ff', weight: 1.5, fillOpacity: 0, dashArray: '2 3' }),
    drops: (f) => ({ radius: 7, color: '#fff', weight: 2, fillColor: f.properties.sunk ? '#101010' : '#2a8cff', fillOpacity: 1 }),
  };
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
  const drawn = {};
  function draw(name, geo) {
    if (drawn[name]) drawn[name].forEach((l) => l.remove());
    delete drawn[name];
    if (!geo) return;
    const pane = name === 'track' || name === 'field' ? name : 'marks';
    if (name === 'parcels') geo = sides(geo);
    drawn[name] = STYLES[name]().map((style, i) => L.geoJSON(geo, {
      pane, style, interactive: false, filter: (f) => f.geometry.type !== 'Point' || i === 1,
      pointToLayer: (f, at) => L.circleMarker(at, { pane, interactive: false, ...SPOTS[name](f) }),
    }).addTo(map));
  }
  map.on('zoomend', () => { if (drawn.track) STYLES.track().forEach((style, i) => drawn.track[i].setStyle(style)); });

  const markers = {};
  function marker(name, at, className, label) {
    if (!at) { if (markers[name]) markers[name].remove(); delete markers[name]; return; }
    if (!markers[name]) markers[name] = L.marker(at, { icon: L.divIcon({ className, iconSize: null, html: label ? '<span>' + label + '</span>' : '' }), interactive: false, keyboard: false }).addTo(map);
    markers[name].setLatLng(at);
    const e = markers[name].getElement();
    for (const c of ['old']) e.classList.toggle(c, className.split(' ').includes(c));
  }
  let bubble = null;
  function popup(at, html, pad) {
    const was = !!bubble && bubble.isOpen();
    if (bubble) bubble.remove();
    bubble = null;
    if (!at) return was;
    bubble = L.popup({ maxWidth: 300, autoPanPaddingTopLeft: [pad.left, pad.top], autoPanPaddingBottomRight: [pad.right, pad.bottom] }).setLatLng(at).setContent(html).openOn(map);
    return true;
  }

  let extra = null;            // a component's own credit line

  // ---- Taps and moves ----------------------------------------------------------
  const scaleAt = (lat) => 40075016.7 * Math.cos(lat * Math.PI / 180) / 2 ** (map.getZoom() + 8);
  map.on('click', (e) => on.tap(e.latlng.lat, e.latlng.lng, scaleAt(e.latlng.lat)));
  map.on('mousemove', (e) => on.hover(e.latlng.lat, e.latlng.lng, scaleAt(e.latlng.lat)));

  return {
    picture, compare, image, draw, marker, popup,
    split(x) { share = x; clip(); },
    busy: () => waiting,
    retry() { for (const l of [base, over]) if (l && l.redraw) l.redraw(); },
    maxZoom: (z) => map.setMaxZoom(z),
    fit(box, pad, { animate }) { if (animate) map.flyToBounds(box, { ...corners(pad), duration: 1.2 }); else map.fitBounds(box, { ...corners(pad), animate: false }); },
    fly(at, zoom, pad, { animate, exact }) {
      // Aim so the place lands in the middle of the open part of the map.
      const to = map.unproject(map.project(at, zoom).add([(pad.right - pad.left) / 2, (pad.bottom - pad.top) / 2]), zoom);
      // "exact" keeps a zoom between Leaflet's half steps, flying or not: the fit of the farm, or a view handed over by the other map.
      const step = map.options.zoomSnap;
      if (exact) map.options.zoomSnap = 0;
      if (animate && !calm) map.flyTo(to, zoom, { duration: 1.8 }); else map.setView(to, zoom, { animate: false });
      map.options.zoomSnap = step;
    },
    keep() {
      const c = map.getCenter(), zoom = map.getZoom();
      return () => {
        const step = map.options.zoomSnap;
        map.options.zoomSnap = 0;
        map.setView(c, zoom, { animate: false });
        map.options.zoomSnap = step;
      };
    },
    panBy: (x, y) => map.panBy([x, y], { animate: false }),
    zoom: (by) => map.setZoom(map.getZoom() + by),
    point: (at) => map.latLngToContainerPoint(at),
    center() { const c = map.getCenter(); return { lat: c.lat, lon: c.lng, scale: scaleAt(c.lat) }; },
    credit(text) {
      if (extra) map.attributionControl.removeAttribution(extra);
      extra = text;
      if (text) map.attributionControl.addAttribution(text);
    },
    map,
  };
});
