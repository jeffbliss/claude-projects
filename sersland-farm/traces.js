// Traces of the Past: a map of the discoveries in data/traces.json (described in tools/traces.py) and a reader for them.
(async function () {
  'use strict';
  const V = new URL(document.currentScript.src).search;       // the page's version, for the data (see CLAUDE.md)
  const $ = (id) => document.getElementById(id);
  const FEET = 3.28084;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The way back to where the reader came from (content.js). Without one the link stays "Back to the map".
  FarmContent.backLink($('way-back'));
  // The pictures the map can show: the name on the button and what the reader is looking at.
  const LOOKS = {
    photo_1930s: ['1930s', 'Photo from the 1930s.'],
    photo_1950s: ['1950s', 'Photo from the 1950s.'],
    photo_1960s: ['1960s', 'Photo from the 1960s.'],
    photo_1970s: ['1970s', 'Photo from the 1970s.'],
    topo_1975: ['1975', 'Photo of September 26, 1975, from a coarse printed map.'],
    topo_1906: ['1906 map', 'Government map of 1906. Places on it can be 100 feet or more off.'],
    lidar_ground: ['Bare ground', 'The ground without its trees, shaded as if lit from one side.'],
    lidar_trails_50cm: ['Bare ground', 'The ground without its trees. Red is steep, dark is a dip, light is a rise.'],
    naip_2023_nc: ['2023 photo', 'Photo from the summer of 2023.'],
  };
  const ORDER = Object.keys(LOOKS), HOME = ['photo_1930s', 'lidar_ground', 'naip_2023_nc'];

  const map = L.map('map', { zoomControl: false, zoomSnap: 0.25, maxZoom: 20 });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ position: 'bottomleft', metric: false }).addTo(map);
  map.attributionControl.setPrefix(false).addAttribution('Photos: USDA, Iowa DNR · Maps: USGS · Laser survey: USGS, State of Iowa');
  for (const [name, z] of [['backdrop', 150], ['base', 200], ['parcels', 430], ['route', 440], ['marks', 450]]) map.createPane(name).style.zIndex = z;

  const load = async (url) => { const r = await fetch(url + V); if (!r.ok) throw new Error(url); return r; };
  let data, meta;
  try {
    [data, meta] = await Promise.all([load('data/traces.json').then((r) => r.json()), load('tiles/layers.json').then((r) => r.json())]);
  } catch (e) {
    if (window.farmReady) farmReady();
    map.setView([43.2437, -91.6671], 15);
    $('list').textContent = 'The discoveries did not load. Check your connection and open the page again.';
    return;
  }
  if (window.farmReady) farmReady();
  const finds = data.discoveries;
  const defs = Object.fromEntries(meta.layers.map((l) => [l.id, l]));

  // ---- Pictures under the map ---------------------------------------------
  const bounds = L.latLngBounds(meta.bounds).pad(-0.0005);
  const tiles = (id, def, pane, box, opacity) => L.tileLayer('tiles/' + id + '/{z}/{x}/{y}.webp' + (def.rev ? '?v=' + def.rev : def.accuracyNote ? V : ''), {
    pane, bounds: box, opacity, tileSize: meta.tileSize, zoomOffset: -1, keepBuffer: 3,
    minNativeZoom: def.minZoom + 1, maxNativeZoom: def.maxZoom + 1, maxZoom: 22,
  });
  const limit = meta.backdrop ? L.latLngBounds(meta.backdrop.bounds) : bounds;
  if (meta.backdrop) tiles('backdrop', meta.backdrop, 'backdrop', limit, 0.55).addTo(map);
  map.setView(bounds.getCenter(), 14, { animate: false }).setMaxBounds(limit).setMinZoom(12);
  map.on('zoomend', () => map.getContainer().classList.toggle('far', map.getZoom() < 14.5));
  let base = null, look = null;
  function setLook(id) {
    for (const b of $('looks').children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    const old = /^(photo|topo)_/.test(id);
    $('key').textContent = LOOKS[id][1] + (old && now !== null ? ' Old pictures can sit a little out of place.' : '');
    if (id === look) return;
    look = id;
    const last = base;
    base = tiles(id, defs[id], 'base', bounds, 1).addTo(map);
    // The last picture stays underneath until the new one is in, so the two swap without a flash.
    if (last) { base.once('load', () => last.remove()); setTimeout(() => last.remove(), 2500); }
  }
  function offerLooks(ids, first) {
    const both = ids.includes('lidar_ground');       // two bare-ground pictures need two names
    $('looks').replaceChildren(...ORDER.filter((id) => ids.includes(id) && defs[id]).map((id) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: both && id === 'lidar_trails_50cm' ? 'Steep in red' : LOOKS[id][0] });
      b.dataset.id = id;
      b.addEventListener('click', () => setLook(id));
      return b;
    }));
    setLook(first);
  }

  // ---- Lines ----------------------------------------------------------------
  // Each group is on the map only while its box is ticked. The 2021 ride starts off: its box is the one way to show it,
  // and the line is drawn into its group, so a file that comes late never puts it on the map by itself.
  const groups = { marks: L.layerGroup(), route: L.layerGroup(), parcels: L.layerGroup() };
  for (const [name, g] of Object.entries(groups)) {
    const box = $('on-' + name), set = () => (box.checked ? g.addTo(map) : g.remove());
    box.addEventListener('change', set);
    set();
  }
  load('sersland-farm.gpx').then((r) => r.text()).then((text) => {
    const xml = new DOMParser().parseFromString(text, 'application/xml'), segs = xml.getElementsByTagName('trkseg');
    if (!segs.length) throw new Error('no track');
    for (const seg of segs) {
      const pts = Array.from(seg.getElementsByTagName('trkpt'), (p) => [+p.getAttribute('lat'), +p.getAttribute('lon')]);
      L.polyline(pts, { pane: 'route', color: '#101010', weight: 5, opacity: 0.55, interactive: false }).addTo(groups.route);
      L.polyline(pts, { pane: 'route', color: '#ffd23f', weight: 2.5, opacity: 1, interactive: false }).addTo(groups.route);
    }
  }).catch(() => {                                   // no line to show, so no box that would do nothing
    groups.route.remove();
    $('on-route').checked = false;
    $('on-route').closest('label').hidden = true;
  });
  load('data/parcels.geojson').then((r) => r.json()).then((geo) => {
    L.geoJSON(geo, { pane: 'parcels', interactive: false, style: { color: '#101010', weight: 3, opacity: 0.35, fill: false } }).addTo(groups.parcels);
    L.geoJSON(geo, { pane: 'parcels', interactive: false, style: { color: '#fff', weight: 1.2, opacity: 0.8, fill: false, dashArray: '5 5' } }).addTo(groups.parcels);
  }).catch(() => {});

  // ---- Words -----------------------------------------------------------------
  const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text || '', className: cls || '' });
  function level(name) {
    const at = data.levels.findIndex((l) => l.name === name), dots = el('span', '', 'dots');
    dots.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) dots.append(el('i', '', i < 3 - at ? 'on' : ''));
    return [dots, name];
  }
  $('caution').textContent = data.caution;
  $('photo-note').textContent = data.photoNote;
  for (const dl of document.querySelectorAll('.levels')) {
    for (const l of data.levels) {
      const dt = el('dt', '', 'level');
      dt.append(...level(l.name));
      dl.append(dt, el('dd', l.means));
    }
  }

  const markers = finds.map((d, i) => {
    const b = el('button');
    b.type = 'button';
    const words = el('span', d.name);
    words.append(el('small', d.kind + ' · ' + d.confidence));
    b.append(el('span', d.n, 'num'), words);
    b.addEventListener('click', () => open(i));
    const li = el('li');
    li.append(b);
    $('list').append(li);
    return L.marker([d.lat, d.lon], {
      icon: L.divIcon({ className: 'spot', html: '<span class="num">' + d.n + '</span>', iconSize: [44, 44] }),
      title: d.name, alt: d.n + '. ' + d.name, riseOnHover: true,
    }).on('click', () => open(i)).addTo(map);
  });

  // ---- One discovery at a time -------------------------------------------------
  let now = null, touring = false;
  const show = (id) => { for (const s of ['home', 'detail', 'done']) $(s).hidden = s !== id; $('steps').hidden = id === 'home'; $('panel').scrollTop = 0; };
  const extent = (d) => {
    const box = L.latLngBounds([[d.lat, d.lon]]);
    for (const part of [...(d.line || []), ...(d.outline || [])]) box.extend(part);
    return box;
  };
  // Room for what lies over the map: on a small screen the lower buttons sit under it instead.
  const small = matchMedia('(max-width: 899px)');
  const room = () => ({ paddingTopLeft: [30, small.matches ? 64 : 80], paddingBottomRight: [small.matches ? 50 : 60, small.matches ? 52 : 110] });
  function frame(d) {
    const pad = { ...room(), maxZoom: d.zoom };
    if (calm) map.fitBounds(extent(d), { ...pad, animate: false });
    else map.flyToBounds(extent(d), { ...pad, duration: 1.2 });
  }
  function overview() {
    const box = L.latLngBounds(finds.map((d) => [d.lat, d.lon]));
    map.fitBounds(box, { ...room(), animate: false });
  }
  function select(i) {
    groups.marks.clearLayers();
    markers.forEach((m, k) => {
      m.getElement().classList.toggle('on', k === i);
      m.getElement().classList.toggle('faded', i !== null && k !== i);
      m.setZIndexOffset(k === i ? 1000 : 0);
    });
    if (i === null) return;
    const d = finds[i];
    for (const [weight, color, opacity, dash] of [[6, '#101010', 0.6], [3, '#fff', 1, '12 7']]) {
      const style = { pane: 'marks', interactive: false, fill: false, weight, color, opacity, dashArray: dash };
      for (const part of d.line || []) L.polyline(part, style).addTo(groups.marks);
      for (const part of d.outline || []) L.polygon(part, style).addTo(groups.marks);
    }
  }
  // Keep the address in step, so a discovery can be linked to as traces.html#5 and the Back button works.
  // A new step changes the "#..." without the browser saying so; saying it here lets the way back count the step.
  function address(hash, replace) {
    if (location.hash === hash) return;
    const to = hash || location.pathname + location.search;
    if (replace) return history.replaceState(history.state, '', to);
    history.pushState(null, '', to);
    dispatchEvent(new Event('hashchange'));
  }

  function open(i, fromAddress) {
    const d = finds[i], was = now;
    now = i;
    if (!fromAddress) address('#' + d.n, was !== null);
    $('count').textContent = (touring ? 'Stop ' : '') + d.n + ' of ' + finds.length;
    $('name').textContent = d.name;
    $('kind').textContent = d.kind;
    $('level').replaceChildren(...level(d.confidence));
    $('text').textContent = d.text;
    $('extra').textContent = d.note || '';
    $('evidence').replaceChildren(...d.evidence.map((s) => el('li', s)));
    $('dates').replaceChildren(...d.dates.flatMap((x) => [el('dt', x.when), el('dd', x.what)]));
    $('where').textContent = (d.routeFeet < 50 ? 'On or right beside the 2021 ride.' : 'About ' + d.routeFeet.toLocaleString('en-US') + ' feet from the 2021 ride.')
      + ' Coordinates: ' + d.lat.toFixed(5) + ', ' + d.lon.toFixed(5) + '.';
    // The map decides which field is meant: this page only says where the discovery is.
    $('near').href = FarmContent.carry('./#topic=fields&near=' + encodeURIComponent(d.id));
    $('pictures').replaceChildren(...d.images.map((p) => {
      const fig = el('figure'), img = el('img');
      Object.assign(img, { loading: 'lazy', width: 760, height: 760, alt: p.caption, src: p.src + V });
      fig.append(img, el('figcaption', p.caption + '. The bar is ' + p.barFeet.toLocaleString('en-US') + ' feet long.'));
      return fig;
    }));
    $('prev').disabled = i === 0;
    $('next').hidden = false;
    $('next').disabled = !touring && i === finds.length - 1;
    $('next').textContent = touring && i === finds.length - 1 ? 'Finish' : 'Next';
    show('detail');
    offerLooks(d.layers, d.layers[0]);
    select(i);
    frame(d);
    $('name').focus({ preventScroll: true });
    tellHere();
  }
  function home(fromAddress) {
    const from = now;
    now = null; touring = false;
    if (!fromAddress) address('');
    show('home');
    offerLooks(HOME, 'naip_2023_nc');
    select(null);
    overview();
    tellHere();
    if (from !== null) { const b = $('list').children[from].firstChild; b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'center' }); }
  }
  $('tour').addEventListener('click', () => { touring = true; open(0); });
  $('all').addEventListener('click', () => home());
  $('again').addEventListener('click', () => home());
  $('show').addEventListener('click', () => frame(finds[now]));
  $('prev').addEventListener('click', () => {
    if ($('done').hidden) open(now - 1); else open(finds.length - 1);
  });
  $('next').addEventListener('click', () => {
    if (now < finds.length - 1) return open(now + 1);
    show('done');
    $('next').hidden = true;
    $('prev').disabled = false;
    offerLooks(HOME, 'naip_2023_nc');
    select(null);
    overview();
    $('done-title').focus({ preventScroll: true });
  });
  function route() {
    const i = finds.findIndex((d) => '#' + d.n === location.hash);
    if (i >= 0) open(i, true); else home(true);
  }
  addEventListener('popstate', route);

  // ---- Where am I? The position stays in this page: nothing is stored or sent. -----
  let at = null, dot = null, ring = null, watching = false, found = false;
  const note = (s) => { $('here-note').textContent = s; $('here-note').hidden = !s; };
  function tellHere() {
    if (!watching || !at) return;
    const off = Math.round(at.accuracy * FEET);
    if (!limit.contains(at.latlng)) {
      const miles = at.latlng.distanceTo(bounds.getCenter()) / 1609.344;
      return note('You are about ' + (miles < 10 ? miles.toFixed(1) : Math.round(miles).toLocaleString('en-US')) + ' miles from the farm. The blue dot appears when you are there.');
    }
    let s = off > 150 ? 'Your location is rough right now: give or take ' + off.toLocaleString('en-US') + ' feet. Open sky helps.' : 'The blue dot is you, give or take ' + off + ' feet.';
    if (now !== null) {
      const feet = at.latlng.distanceTo([finds[now].lat, finds[now].lon]) * FEET;
      s += feet < Math.max(off, 40) ? ' You are at about the right spot.'
        : ' Number ' + finds[now].n + ' is about ' + (feet < 2640 ? (Math.round(feet / 10) * 10).toLocaleString('en-US') + ' feet' : (feet / 5280).toFixed(1) + ' miles') + ' away in a straight line.';
    }
    note(s);
  }
  function setHere(on) {
    watching = on;
    $('here').setAttribute('aria-pressed', String(on));
    $('here').textContent = on ? 'Stop showing me' : 'Show where I am';
    if (on) { found = false; note('Finding you…'); map.locate({ watch: true, enableHighAccuracy: true, timeout: 30000 }); return; }
    map.stopLocate();
    if (dot) { dot.remove(); ring.remove(); }
    at = dot = ring = null;
  }
  map.on('locationfound', (e) => {
    if (!watching) return;
    at = e;
    if (limit.contains(e.latlng)) {
      if (!dot) {
        ring = L.circle(e.latlng, { radius: e.accuracy, pane: 'marks', color: '#1a73e8', weight: 2, fillOpacity: 0.12, interactive: false }).addTo(map);
        dot = L.circleMarker(e.latlng, { radius: 9, pane: 'marks', color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false }).addTo(map);
      }
      dot.setLatLng(e.latlng);
      ring.setLatLng(e.latlng).setRadius(e.accuracy);
      if (!found) {
        found = true;
        const box = e.latlng.toBounds(Math.max(e.accuracy * 2, 120));
        map.fitBounds(now === null ? box : box.extend([finds[now].lat, finds[now].lon]), { padding: [60, 90], maxZoom: 18, animate: !calm });
      }
    }
    tellHere();
  });
  map.on('locationerror', (e) => {
    if (e.code !== 1 && at) return;      // slow to update or lost for a moment: the last place still stands
    setHere(false);
    note(e.code === 1 ? 'Location is turned off for this page. Allow it in your browser’s settings, then try again.'
      : 'Your location could not be found just now. Try again under open sky.');
  });
  if ('geolocation' in navigator) {
    $('here').hidden = false;
    $('here').addEventListener('click', () => { setHere(!watching); if (!watching) note(''); });
  }

  route();
})();
