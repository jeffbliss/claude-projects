// Everything on the two maps that is not the map itself: the menu, views, compare, legend, tour and fact cards, the trip, location and messages.
// app.js (Leaflet) and maplibre.js (MapLibre) only draw. This file never touches a mapping library; the words come from content.js where they can.
//
//   FarmUI.start(createMap)     called once by app.js or maplibre.js. createMap(on, setup) returns the drawing side, "host", or throws if it cannot run
//     setup: { meta, bounds, limit, credit, pad, opening, hills, calm }      boxes are [[south, west], [north, east]];
//            opening is { at: [lat, lon], zoom }, where the map starts; hills: start with them up
//     on:    tap(lat, lon, metersPerPixel)  hover(same)  turned(degrees)  tile(def, loaded)  lost(back)
//
// WHAT THE HOST DOES. Places are [lat, lon], zooms are Leaflet's, pad is { left, top, right, bottom } in pixels.
//   picture(def)  compare(def or null)  split(0..1)  busy()  retry()  maxZoom(z)
//        def is a layer from tiles/layers.json, or { id, label, image: address, bounds, maxZoom } for one picture laid on the ground
//   image(id, { url, bounds, opacity, pixelated } or null)      a see-through picture over the base picture
//   draw(name, geojson or null)      name: track, parcels, sinks, tornado, drops, ring
//   marker(name, place or null, className, label)      popup(place, html, pad)  popup(null), which says whether one was open
//   fit(box, pad, { animate, level })  fly(place, zoom, pad, { animate, turn, exact })  panBy(x, y)  zoom(steps)  point(place) -> { x, y }  center() -> { lat, lon, scale }
//   keep()                      gives back a function that puts the map exactly where it was
//   credit(text or null)        one more credit beside the map's own
//   north()  hills: { on, set(on), height(times) }              only where the map can turn and tilt
//
// WHAT A COMPONENT GETS (Satellite pictures, What changed). FarmUI.addTool({ id, group: 'years', 'trails' or 'soil' (beside Soil colors), label, scripts, styles, open(stage) }) puts a button in
// the menu; its files load on the first press. open() may return a promise, and must give { element, close() }: the panel it put on the page, and how to take it away.
// Only one of these, the trip, the tour and the facts is open at a time. stage is:
//   root                       where to append the panel (dock it at the bottom; its height is watched and everything else moves up)
//   image(id, spec or null)    as the host's image()
//   swipe(left, right)         show two pictures (defs as above) either side of the white handle; swipe(one) shows one; swipe(null) puts the reader's own back
//   marker(place or null)      one marker
//   fit(box)  fly(place, zoom)  home()      they keep clear of the panels
//   onTap(fn)                  fn(lat, lon, metersPerPixel) gets every tap first; return true to keep it. Gives back a function that stops it
//   popup(place, html)  say(text)           say() is for screen readers
//   legend(sections or null)   sections as in content.js; stage.shared holds the ones defined there, by id
//   credit(text or null)       shown with the map's own credits
//   trouble(text, again)       a message with a "Try again" button; trouble(null) clears it
//   done()                     closes the component, as pressing Escape does
//   calm                       true when the reader asked for less motion
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const names = FarmContent.names;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The layouts are in style.css. A phone held upright gets the menu across the top; everything wider gets it down the side.
  const phone = matchMedia('(max-width: 767px) and (orientation: portrait)');
  const narrow = () => phone.matches;
  const FEET = 3.28084, MILE = 1609.344;
  const tools = [];
  let addToolButton = null;            // set once the menu is up

  function el(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  }
  const V = new URL(document.currentScript.src).search;       // the "?v=..." this script was asked for with, passed on to everything it loads (see CLAUDE.md)
  const json = async (url) => { const r = await fetch(url + V); if (!r.ok) throw new Error(url); return r.json(); };
  const picture = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src + V; });
  const load = (tag, props, src) => new Promise((ok, no) => {
    const e = el(tag, { ...props, onload: ok, onerror: () => { e.remove(); no(new Error(src)); } });
    document.head.append(e);
  });
  const script = (src) => load('script', { src: src + V }, src), style = (href) => load('link', { rel: 'stylesheet', href: href + V }, href);

  // ---- Shapes on the ground --------------------------------------------------
  // How far a place is from a shape, in meters; 0 inside an area.
  function distance(geometry, lat, lon) {
    const ky = 111132, kx = 111320 * Math.cos(lat * Math.PI / 180);
    const xy = ([x, y]) => [(x - lon) * kx, (y - lat) * ky];
    if (geometry.type === 'Point') return Math.hypot(...xy(geometry.coordinates));
    const rings = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() : geometry.coordinates;
    let best = Infinity, inside = false;
    for (const ring of rings) {
      let a = xy(ring[0]);
      for (let i = 1; i < ring.length; i++) {
        const b = xy(ring[i]), dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy;
        const t = long ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / long)) : 0;
        best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy));
        if ((a[1] > 0) !== (b[1] > 0) && a[0] - a[1] * dx / dy > 0) inside = !inside;
        a = b;
      }
    }
    return inside && geometry.type.endsWith('Polygon') ? 0 : best;
  }
  function nearest(geo, lat, lon, within) {
    let found = null, best = within;
    for (const f of geo.features) {
      const d = distance(f.geometry, lat, lon);
      if (d <= best) { best = d; found = f; if (!d) break; }
    }
    return found;
  }
  const boxOf = (places) => places.reduce(([[s, w], [n, e]], [lat, lon]) => [[Math.min(s, lat), Math.min(w, lon)], [Math.max(n, lat), Math.max(e, lon)]], [[90, 180], [-90, -180]]);
  const flip = ([a, b]) => [b, a];
  const inBox = ([[s, w], [n, e]], [lat, lon]) => lat >= s && lat <= n && lon >= w && lon <= e;

  // ---- What is on the page ---------------------------------------------------
  const MENU = `
    <section id="time" aria-label="Through the years">
      <h2>Through the years</h2>
      <div class="year-row">
        <button id="prev" type="button" class="round" aria-label="Earlier photo">◀</button>
        <output id="year" for="slider"></output>
        <button id="next" type="button" class="round" aria-label="Later photo">▶</button>
      </div>
      <div class="ends"><span id="first-year"></span><input id="slider" type="range" min="0" max="1" step="1" value="0" aria-label="Photo year"><span id="last-year"></span></div>
      <label id="compare-row"><span id="compare-word"></span><select id="compare"></select></label>
      <div id="years-tools" class="chips"><button id="play" type="button">▶ Play the years</button></div>
    </section>
    <section id="views" aria-label="Explore the land">
      <h2>Explore the land</h2>
      <div id="view-list">
        <div id="first-views" class="chips"></div>
        <div id="switches">
          <label class="check"><input type="checkbox" id="parcels"> <span>Property lines</span></label>
          <label class="check"><input type="checkbox" id="track"> <span id="track-label">Recorded route</span></label>
        </div>
        <button id="entire" type="button" class="link">${names.entire}</button>
        <button id="more" type="button" class="link" aria-expanded="false" aria-controls="more-views details"></button>
        <div id="more-views" class="chips"></div>
        <div id="details" hidden>
          <h3>Marks on the map</h3>
          <label class="check"><input type="checkbox" id="sinks"> <span id="sink-label"></span></label>
          <label class="check"><input type="checkbox" id="tornado"> <span>Path of the 1987 tornado</span></label>
          <div id="taller" hidden>
            <label for="exaggerate">Make the hills taller</label>
            <div class="row"><input type="range" id="exaggerate" min="1" max="3" step="0.25" value="1.75"><output id="exaggerate-out" for="exaggerate">1.75×</output></div>
          </div>
        </div>
      </div>
      <p id="note"></p>
      <label class="check" id="cover-row" hidden><input type="checkbox" id="cover"> <span>Show what grows there (land cover, 2024)</span></label>
    </section>
    <div id="groups">
      <details><summary>Explore the trails</summary><div class="stack" id="trails-tools">
        <button id="trip" type="button" class="plain">${names.trip}</button>
        <a class="plain" href="ribbon.html">${names.ribbon}</a>
        <a class="plain" href="3d.html#fly">${names.fly}</a>
        <a class="plain" id="model" href="3d.html">${names.model}</a>
      </div></details>
      <details><summary>Discover the past</summary><div class="stack">
        <button id="tour-start" type="button" class="plain">${names.tour}</button>
        <a class="plain" href="traces.html">${names.traces}</a>
        <button id="facts-start" type="button" class="plain">${names.facts}</button>
        <button id="storms-start" type="button" class="link">${names.storms}</button>
      </div></details>
      <details><summary>Print and download</summary><div class="stack">
        <a class="plain" href="poster.html">${names.poster}</a>
        <a class="plain" href="ribbon/sersland-farm-trail-ribbon.pdf">${names.ribbonPdf}</a>
        <a class="plain" href="traces/sersland-farm-traces-guide.pdf">${names.guidePdf}</a>
        <a class="plain" href="sersland-farm.gpx" download>${names.gpx}</a>
      </div></details>
      <details><summary>About these pictures</summary><div id="about"></div></details>
    </div>
    <div id="elsewhere"></div>`;
  const REST = `
    <div id="dock" role="group" aria-label="Move the map">
    <div id="tools">
      <span id="north"></span>
      <button id="hills" type="button" aria-pressed="false" aria-label="3D hills" hidden>3D</button>
      <button id="zoom-in" type="button" class="sign" aria-label="Zoom in">+</button>
      <button id="zoom-out" type="button" class="sign" aria-label="Zoom out">−</button>
      <button id="here" type="button" aria-label="${names.here}" aria-pressed="false">Where I am</button>
    </div></div>
    <section id="legend" aria-label="What this picture shows">
      <button id="legend-button" type="button" aria-expanded="false" aria-controls="legend-body"><span><b id="legend-name"></b> <span id="caution" hidden></span></span> <span id="legend-word">Key</span></button>
      <div id="legend-body" tabindex="-1" hidden></div>
    </section>
    <div id="messages">
      <p id="busy" role="status" hidden></p>
      <p id="here-note" role="status" hidden></p>
      <p id="spring-down" role="status" hidden></p>
      <div id="trouble" role="alert" hidden><span id="trouble-text"></span><button id="again" type="button">Try again</button><button id="trouble-close" type="button" aria-label="Close this message">✕</button></div>
    </div>
    <div id="left-label" class="side-label" hidden></div><div id="right-label" class="side-label" hidden></div>
    <div id="divider" role="slider" tabindex="0" aria-label="Slide between the two pictures" aria-valuemin="0" aria-valuemax="100" hidden><span></span></div>
    <section id="tour" hidden>
      <h2 id="tour-title" hidden></h2>
      <div id="tour-picks" class="chips" role="group" aria-label="Choose a story" hidden></div>
      <div id="tour-body">
        <p id="tour-text" aria-live="polite"></p>
        <div id="tour-offers" class="chips" role="group" aria-label="Show on the map" hidden></div>
        <p id="tour-shown" role="status" hidden></p>
        <details id="tour-more" hidden><summary>Details and sources</summary><div></div></details>
      </div>
      <div class="tour-row"><button id="tour-back" type="button" class="second">Back</button><span id="tour-count"></span><button id="tour-next" type="button">Next</button></div>
      <button id="tour-close" type="button" aria-label="Close these cards">✕</button>
    </section>
    <div id="cross" aria-hidden="true"></div>
    <p id="said" class="unseen" aria-live="polite"></p>`;
  // Headings for the views behind "More".
  const GROUPS = { air: 'Other photos', ground: 'The ground', land: 'What is on the land', maps: 'Old maps' };

  // A small drawing of each key in the legend (formats in content.js).
  let swatches = 0;
  function swatch(k) {
    const id = 'sw' + (++swatches), edge = 'stroke="#101010" stroke-opacity=".45"';
    const box = (fill) => `<rect x=".5" y=".5" width="39" height="21" rx="4" fill="${fill}" ${edge}/>`;
    let inside;
    if (k.fill) {
      const mark = { lines: '<path d="M0 1.5H8M0 5.5H8" stroke="#000" stroke-opacity=".5"/>', dots: '<circle cx="2" cy="2" r="1.1" fill-opacity=".6"/><circle cx="6" cy="6" r="1.1" fill-opacity=".6"/>',
        cross: '<path d="M0 0L8 8M8 0L0 8" stroke="#000" stroke-opacity=".45"/>' }[k.pattern];
      inside = box(k.fill) + (mark ? `<pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse">${mark}</pattern>` + box(`url(#${id})`) : '');
    } else if (k.ramp) {
      inside = `<linearGradient id="${id}">${k.ramp.map((c, i) => `<stop offset="${i / (k.ramp.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>` + box(`url(#${id})`);
    } else if (k.line) {
      inside = (k.on === '#101010' ? `<path d="M3 11H37" stroke="#101010" stroke-width="${k.width + 4}" stroke-linecap="round"/>` : box(k.on))
        + `<path d="M3 11H37" stroke="${k.line}" stroke-width="${k.width}"${k.dash ? ` stroke-dasharray="${k.dash}"` : ' stroke-linecap="round"'}/>`;
    } else if (k.ring) {
      inside = box('#4a514d') + `<circle cx="20" cy="11" r="${k.dash ? 5 : 7.5}" fill="none" stroke="${k.ring}" stroke-width="2"${k.dash ? ` stroke-dasharray="${k.dash}"` : ''}/>`;
    } else inside = `<circle cx="20" cy="11" r="7" fill="${k.dot}" stroke="#fff" stroke-width="2"/><circle cx="20" cy="11" r="8.5" fill="none" ${edge}/>` + (k.sign ? `<text x="20" y="15" text-anchor="middle" fill="#fff" font-size="11" font-weight="700">${k.sign}</text>` : '');
    return `<svg width="40" height="22" viewBox="0 0 40 22" aria-hidden="true">${inside}</svg>`;
  }

  async function start(createMap) {
    // Everything is asked for at once; only the map waits for all of it.
    const asked = json('tiles/layers.json').catch(() => null), trail = json('data/route.json').catch(() => null);
    const farm = await FarmContent.load(asked), meta = await asked, route = await trail, say = farm.say;
    const failed = (text, way) => {
      if (window.farmReady) farmReady();
      $('status').hidden = false;
      $('status').replaceChildren(text + ' ', way || el('button', { type: 'button', className: 'plain', textContent: 'Try again', onclick: () => location.reload() }));
    };
    if (!meta || !meta.layers.length) return failed(say.noStart);

    // The recorded route, unpacked from the differences in data/route.json.
    const lines = ((route && route.segments) || []).map((flat) => {
      const out = [];
      let lat = 0, lon = 0;
      for (let i = 0; i < flat.length; i += 2) { lat += flat[i]; lon += flat[i + 1]; out.push([lon / 1e6, lat / 1e6]); }
      return out;
    });
    const trailGeo = { type: 'FeatureCollection', features: lines.map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })) };
    const bounds = meta.bounds, limit = meta.backdrop ? meta.backdrop.bounds : bounds;

    // How far the map may be moved: past the edge of the picture, so the farm can still sit in the open part beside a large panel.
    const [[s0, w0], [n0, e0]] = limit, up = (n0 - s0) / 2, out = (e0 - w0) / 2, roam = [[s0 - up, w0 - out], [n0 + up, e0 + out]];

    $('status').hidden = true;
    $('status').textContent = '';
    $('controls').insertAdjacentHTML('beforeend', MENU);
    $('elsewhere').append($('swap'));
    document.body.insertAdjacentHTML('beforeend', REST);
    $('about').innerHTML = farm.about.map((p) => '<p>' + p + '</p>').join('');
    if (!route) $('track-label').textContent = say.noTrails;
    $('track').disabled = !route;
    $('sink-label').textContent = say.sinkholes;

    // ---- Room on the screen ----------------------------------------------------
    // Works out what is covered, for the style sheet (--side, --foot, --left-foot, --credit, --top) and for anything that moves the map.
    let opened = null, host = null;    // opened: what is along the bottom, { element, close(), card, tool }
    const corner = () => document.querySelector('.leaflet-bottom.leaflet-right, #map > .maplibregl-control-container .maplibregl-ctrl-bottom-right');
    let room = { side: 0, across: 0, foot: 0, 'left-foot': 0, credit: 24, top: 0, right: 0, card: 0 };
    function measure() {
      const low = !narrow() && innerHeight <= 560;           // a phone on its side, or a page zoomed far in
      const panel = $('panel').getBoundingClientRect(), foot = opened && opened.element, c = corner();
      const f = foot && foot.getBoundingClientRect(), side = !narrow() && !$('controls').hidden ? Math.round(panel.right) : 0;
      // A panel in the right-hand corner of a wide screen leaves the whole height free beside it.
      const beside = f && f.width && innerWidth - f.right < 40 && f.left - side > (low ? 240 : 420);
      const tall = beside && (low || f.top < 330);
      room = {
        side, across: tall ? Math.round(innerWidth - f.left) : 0, right: beside ? Math.round(innerWidth - f.left) : 0,
        foot: f && !tall ? Math.max(0, Math.round(innerHeight - f.top)) : 0,
        'left-foot': f && !beside ? Math.max(0, Math.round(innerHeight - f.top)) : 0,
        credit: c ? Math.round(c.getBoundingClientRect().height) : 24,
        top: narrow() || (!side && !low && innerWidth < 1280) ? Math.round(panel.bottom) : 0,
        card: side ? 0 : Math.round(panel.bottom),
      };
      document.body.classList.toggle('low', low);
      document.body.classList.toggle('tall', !!tall);
      document.body.classList.toggle('busy-foot', !!foot);
      document.body.classList.toggle('beside', !!beside);
      for (const [k, v] of Object.entries(room)) document.documentElement.style.setProperty('--' + k, v + 'px');
      // Where the column of buttons would not fit, it lies down (style.css).
      const buttons = $('tools').querySelectorAll('button:not([hidden]), [role=img]').length;
      const said = $('messages').offsetHeight + (document.body.classList.contains('comparing') ? 44 : 0);
      document.body.classList.toggle('short', low || innerHeight - room.foot - room.credit < buttons * 49 + 48 + room.top + said);
      divide();
    }
    function pad() {
      const p = { left: room.side ? room.side + 12 : 10, top: room.top + 12, right: room.right ? room.right + 12 : room.foot && narrow() ? 84 : 12, bottom: room['left-foot'] + room.credit + 12 };
      // Always leave a workable piece of map, even on a phone held sideways.
      if (innerWidth - p.left - p.right < 160) p.left = p.right = 10;
      if (innerHeight - p.top - p.bottom < 130) { p.top = 6; p.bottom = Math.max(6, Math.min(p.bottom, innerHeight - 136)); }
      return p;
    }
    function sees(place) {
      const q = host.point(place), p = pad();
      return q.x >= p.left && q.x <= innerWidth - p.right && q.y >= p.top && q.y <= innerHeight - p.bottom;
    }
    function setPanel(open) {
      $('controls').hidden = !open;
      $('collapse').textContent = open ? 'Hide menu' : 'Menu';
      $('collapse').setAttribute('aria-expanded', String(open));
      $('panel').classList.toggle('closed', !open);
      document.body.classList.toggle('paneled', open);
      measure();
    }
    $('collapse').addEventListener('click', () => {
      const open = $('controls').hidden;
      if (open && opened && innerWidth < 1024) shut();       // no room for both
      setPanel(open);
    });

    // ---- Messages ----------------------------------------------------------------
    const words = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; $(id).hidden = !text; };
    // While a card is open it speaks for itself, so the photo's own line keeps quiet.
    const announce = (text) => { if ($('tour').hidden) $('said').textContent = text; };
    let tryAgain = null;
    function trouble(text, again) {
      words('trouble-text', text || '');
      $('trouble').hidden = !text;
      $('again').hidden = !again;
      tryAgain = again;
    }
    $('again').addEventListener('click', () => { const again = tryAgain; trouble(null); if (again) again(); });
    $('trouble-close').addEventListener('click', () => trouble(null));

    // Data that only some views need: fetched the first time, kept after that. Gives null, and says so, when it does not arrive.
    const kept = {}, slow = new Set();
    function need(key, what, loader, again) {
      if (kept[key]) return kept[key];
      const wait = setTimeout(() => { slow.add(key); words('busy', 'Loading\u2026'); }, 400);
      return kept[key] = loader().catch((e) => {
        delete kept[key];
        console.warn(what + ' did not load.', e);
        trouble(say.didNotLoad(what), again);
        return null;
      }).finally(() => { clearTimeout(wait); slow.delete(key); if (!slow.size) words('busy', ''); });
    }

    // ---- The map -------------------------------------------------------------------
    let claim = null;                  // a component that wants every tap
    const on = {
      tap: (lat, lon, scale) => tapped(lat, lon, scale),
      hover: (lat, lon, scale) => $('map').classList.toggle('over', !!under(lat, lon, scale)),
      turned: (degrees) => $('north').style.setProperty('--turn', -degrees + 'deg'),
      tile: (def, loaded) => tile(def, loaded),
      lost: (back) => (back ? trouble(null) : trouble(say.hillsLost, () => location.reload())),
    };
    // The other map hands over the view and year in the address, and asks for the hills.
    const from = new URLSearchParams(location.hash.slice(1));
    setPanel(!narrow() && innerHeight > 520);
    try {
      host = createMap(on, { meta, bounds, limit, roam, credit: farm.credit, pad: pad(), opening: farm.opening, hills: from.has('hills'), calm });
    } catch (e) {
      console.warn(e);
      for (const id of ['time', 'views', 'groups', 'elsewhere', 'tools', 'legend']) $(id).hidden = true;
      setPanel(true);
      return 'hills' in document.body.dataset && !(e instanceof ReferenceError) ? failed(say.noHills, el('a', { className: 'button', href: './', textContent: 'Open the flat map' })) : failed(say.noStart);
    }

    // ---- Pictures --------------------------------------------------------------------
    const pics = farm.pictures, { byId, photos, infrared } = pics;
    const VIEWS = farm.views.map((v) => ({ ...v, layer: () => v.pick(pics, index) }));
    const viewById = (id) => VIEWS.find((v) => v.id === id);
    const dated = (id) => id === 'photo' || id === 'plants';
    let index = photos.findIndex((p) => p.id === 'naip_2023_nc');
    if (index < 0) index = photos.length - 1;
    let view = 'photo', baseDef = null, compareDef = null, split = 0.5, playing = null;
    let special = null;                // the one or two pictures a component is showing instead of the reader's own
    let reported = false;              // the place in the 2016 story is marked
    let ownLegend = null, legendWish = null, liveDown = false;

    const fromPhoto = photos.findIndex((p) => p.id === from.get('photo'));
    if (fromPhoto >= 0) index = fromPhoto;
    if (viewById(from.get('view')) && viewById(from.get('view')).layer()) view = from.get('view');

    const viewOf = (def) => VIEWS.find((v) => !dated(v.id) && v.layer() === def);
    const nameOf = (def) => (def.kind === 'nc' || def.kind === 'bw' ? def.label : def.kind === 'cir' ? def.year + ' plant health'
      : def === baseDef && !special ? viewById(view).label : (viewOf(def) || def).label);

    function refresh() {
      const photo = photos[index];
      if (view === 'plants' && !infrared[photo.year]) view = 'photo';
      const v = viewById(view), def = v.layer();
      if (compareDef === def) { compareDef = null; if (!special) host.compare(null); }          // a picture cannot be compared with itself
      $('slider').value = index;
      $('slider').setAttribute('aria-valuetext', photo.label);
      $('prev').disabled = index === 0;
      $('next').disabled = index === photos.length - 1;
      for (const b of $('view-list').querySelectorAll('[data-id]')) {
        b.setAttribute('aria-pressed', String(b.dataset.id === view));
        if (b.dataset.id === 'plants') b.hidden = !infrared[photo.year];
      }
      words('note', v.note(def));
      // Views that are not a photo of one year show their own name where the year would be.
      $('year').textContent = dated(view) ? photo.label : v.label;
      $('year').classList.toggle('named', !dated(view));
      $('compare').value = compareDef ? compareDef.id : '';
      $('compare-word').textContent = view === 'photo' && (!compareDef || photos.includes(compareDef)) ? 'Compare years' : 'Compare with';
      for (const o of $('compare').options) o.disabled = o.value === def.id;
      baseDef = def;
      const live = [def, compareDef].find((d) => d && d.url) || null;
      if (live !== liveOf) { liveOf = live; gotLive = false; missed = 0; }       // each time the spring photo is chosen, it starts afresh
      if (!special) {
        liveDown = false;
        host.picture(def);
        host.maxZoom(Math.max(16, def.maxZoom, compareDef ? compareDef.maxZoom : 0) + 2);       // a little past the sharpest level each picture has; the coarser years stretch
      }
      extras();
      show();
      announce($('year').textContent + '. ' + (playing ? '' : $('note').textContent));
    }
    // The other map opens on the same view, year, place and lines. Once "Where I am" has found the reader, the place is left out
    // while the middle of the map is near where they stand: that never goes into an address.
    // True when the middle of the map says nothing about where the reader stands: never located, or looking somewhere at least a third of a mile away.
    function awayFromMe(c) {
      if (!located) return true;
      if (!lastFix) return false;
      const dy = (c.lat - lastFix[0]) * 111320, dx = (c.lon - lastFix[1]) * 111320 * Math.cos(c.lat * Math.PI / 180);
      return Math.hypot(dx, dy) > 500;
    }
    function handOver() {
      const c = host.center(), photo = photos[index], zoom = Math.log2(40075016.7 * Math.cos(c.lat * Math.PI / 180) / c.scale) - 8;
      const pass = [!host.hills && 'hills', (view !== 'photo' || photo.id !== 'naip_2023_nc') && 'view=' + view + '&photo=' + photo.id,
        awayFromMe(c) && 'at=' + [c.lat.toFixed(5), c.lon.toFixed(5), zoom.toFixed(2)], $('parcels').checked && 'parcels', (ownRoute === null ? $('track').checked : ownRoute) && 'route'].filter(Boolean).join('&');
      $('swap').href = $('swap').getAttribute('href').split('#')[0] + (pass && '#' + pass);
    }
    for (const type of ['pointerdown', 'focus', 'click']) $('swap').addEventListener(type, handOver);
    // Names either side of the handle, cautions and the legend.
    function show() {
      const pair = special || [baseDef, compareDef].filter(Boolean), two = pair.length > 1;
      document.body.classList.toggle('comparing', two);
      $('divider').hidden = $('left-label').hidden = $('right-label').hidden = !two;
      if (two) { $('left-label').textContent = nameOf(pair[0]); $('right-label').textContent = nameOf(pair[1]); }
      drawLegend(pair);
      const loose = pair.filter((d) => farm.loose[d.id]);
      // An open legend gives the figures instead.
      words('caution', loose.length && $('legend-body').hidden ? say.shifted(loose.some((d) => photos.includes(d))) : '');
      words('spring-down', liveDown ? say.springDown : '');
      divide();
    }
    // A piece of a picture arrived or did not. The spring photo comes from another service, so it has its own words.
    // One lost piece is nothing; none so far, or several in a row, means the picture is not coming.
    let liveOf = null, gotLive = false, missed = 0;
    function tile(def, loaded) {
      if (def.url) {
        if (def !== baseDef && def !== compareDef) return;
        gotLive = gotLive || loaded;
        missed = loaded ? 0 : missed + 1;
        const down = missed > (gotLive ? 3 : 0);
        if (down !== liveDown) { liveDown = down; show(); }
      } else if (!loaded && $('trouble').hidden) trouble(say.tilesDown, () => host.retry());
    }

    // Four views always show; the rest open out under headings.
    const setMore = (all) => {
      $('more-views').classList.toggle('all', all);
      $('details').hidden = !all;
      $('more').setAttribute('aria-expanded', String(all));
      $('more').textContent = all ? 'Fewer views and map details' : 'More views and map details';
    };
    setMore(false);
    $('more').addEventListener('click', () => setMore($('details').hidden));
    // Choosing something else in the menu puts away the cards, or the pictures a component is showing.
    function leave() {
      if (!special && !(opened && opened.card)) return;
      const from = document.activeElement;
      shut();
      from.focus({ preventScroll: true });
    }
    const viewButton = (v) => {
      const b = el('button', { type: 'button', textContent: v.label, className: v.first ? '' : 'extra' });
      b.dataset.id = v.id;
      b.addEventListener('click', () => {
        stop();
        leave();
        view = v.id;
        refresh();
        if (narrow()) { setPanel(false); $('collapse').focus(); }
      });
      return b;
    };
    const offered = VIEWS.filter((v) => (v.id === 'plants' ? Object.keys(infrared).length : v.layer()));
    $('first-views').append(...offered.filter((v) => v.first).map(viewButton));
    for (const [group, title] of Object.entries(GROUPS)) {
      const list = offered.filter((v) => !v.first && v.group === group);
      if (list.length) $('more-views').append(el('h3', { className: 'extra', textContent: title }), ...list.map(viewButton));
    }

    // ---- The years -----------------------------------------------------------------------
    function setYear(i) {
      leave();
      index = Math.min(photos.length - 1, Math.max(0, i));
      if (!dated(view)) view = 'photo';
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
    $('slider').addEventListener('input', (e) => { stop(); setYear(+e.target.value); });
    $('prev').addEventListener('click', () => { stop(); setYear(index - 1); });
    $('next').addEventListener('click', () => { stop(); setYear(index + 1); });
    $('play').addEventListener('click', () => {
      if (playing) return stop();
      $('play').textContent = '❚❚ Pause';
      playing = setInterval(() => {
        if (host.busy()) return;                     // let a slow picture arrive before moving on
        if (index === photos.length - 1) stop(); else setYear(index + 1);
      }, 1600);
      setYear(index === photos.length - 1 ? 0 : index);
    });

    // ---- Then and now ----------------------------------------------------------------------
    $('compare').append(new Option('Off', ''));
    const choices = (label, list) => $('compare').append(el('optgroup', { label }, ...list));
    choices('Years', photos.slice().reverse().map((p) => new Option(p.label + ' photo', p.id)));
    choices('Maps and other views', offered.filter((v) => !dated(v.id) && v.id !== 'water').map((v) => new Option(v.label, v.layer().id)));
    function setCompare(id) {
      leave();
      if (!compareDef) split = 0.5;
      compareDef = byId[id] || null;
      host.compare(compareDef);
      if (compareDef && narrow()) setPanel(false);             // the handle would sit under the menu
      refresh();
    }
    $('compare').addEventListener('change', (e) => setCompare(e.target.value));
    // The split is a share of the open part of the map, so the handle never hides under the menu.
    function divide() {
      if (!host || $('divider').hidden) return;
      const x = Math.round(room.side + (innerWidth - room.side - room.across) * split), left = $('left-label'), right = $('right-label');
      host.split(x / innerWidth);
      $('divider').style.left = x + 'px';
      $('divider').setAttribute('aria-valuenow', Math.round(split * 100));
      left.style.right = innerWidth - x + 12 + 'px';
      right.style.left = x + 12 + 'px';
      left.style.visibility = x - 12 - left.offsetWidth < room.side + 4 ? 'hidden' : '';
      right.style.visibility = x + 12 + right.offsetWidth > innerWidth - 4 ? 'hidden' : '';
    }
    const setSplit = (s) => { split = Math.min(0.96, Math.max(0.04, s)); divide(); };
    const drag = (e) => setSplit((e.clientX - room.side) / (innerWidth - room.side - room.across));
    $('divider').addEventListener('pointerdown', (e) => { $('divider').setPointerCapture(e.pointerId); $('divider').addEventListener('pointermove', drag); });
    $('divider').addEventListener('lostpointercapture', () => $('divider').removeEventListener('pointermove', drag));
    $('divider').addEventListener('keydown', (e) => {
      const to = { ArrowLeft: split - 0.04, ArrowDown: split - 0.04, ArrowRight: split + 0.04, ArrowUp: split + 0.04, Home: 0, End: 1 }[e.key];
      if (to != null) { setSplit(to); e.preventDefault(); }
    });

    // ---- The legend --------------------------------------------------------------------------
    function drawLegend(pair) {
      const L = farm.legend, parts = ownLegend ? [...ownLegend] : [];
      if (!ownLegend && !special) {
        if ($('cover').checked && view === 'soil') parts.push(L.cover);
        if (L[view]) parts.push(L[view]);
        const other = compareDef && viewOf(compareDef);
        if (other && L[other.id] && other.id !== view) parts.push(L[other.id]);
      }
      const telling = parts.some((part) => part.open);
      const keys = ['track', 'parcels', 'sinks', 'tornado'].filter((id) => $(id).checked && !$(id).disabled).flatMap((id) => L[id].keys).concat(reported ? L.report.keys : []);
      if (keys.length && !(telling && keys.length === L.track.keys.length && $('track').checked)) parts.push({ title: L.track.title, keys });
      $('legend-name').textContent = pair.map((d) => nameOf(d) + (pair.length < 2 && (d.kind === 'nc' || d.kind === 'bw') ? ' photo' : '')).join(' and ');
      const body = [];
      if (!special) body.push(el('p', { className: 'legend-note', textContent: $('note').textContent }));       // shown while the menu, which has it too, is closed
      for (const part of parts) {
        if (part.title !== $('legend-name').textContent) body.push(el('h3', { textContent: part.title }));
        if (part.how) body.push(el('p', { textContent: part.how }));
        body.push(el('ul', {}, ...(part.keys || []).map((k) => {
          const li = el('li', { innerHTML: swatch(k) });
          li.append(el('span', { textContent: k.text }));
          return li;
        })));
      }
      for (const [title, about] of [['When it was taken', (d) => farm.dated[d.id]], ['How well it lines up', (d) => farm.loose[d.id]]]) {
        const told = pair.filter(about);
        if (told.length) body.push(el('h3', { textContent: title }), ...told.map((d) => el('p', { textContent: nameOf(d) + ': ' + about(d) })));
      }
      $('legend-body').replaceChildren(...body);
      $('legend').classList.toggle('dated', pair.some((d) => d.year || photos.includes(d)));
      const open = legendWish !== null ? legendWish : telling && innerWidth >= 1024 && innerHeight > 600 && !(opened && opened.card);
      $('legend-body').hidden = !open;
      $('legend-button').setAttribute('aria-expanded', String(open));
      $('legend-word').textContent = open ? 'Hide' : 'Key';
    }
    $('legend-button').addEventListener('click', () => { legendWish = $('legend-body').hidden; show(); });

    // ---- What each view adds on top of its picture ---------------------------------------------
    let flow = null, soils = null, cover = null, drops = [];
    async function extras() {
      const water = view === 'water' && !special, soil = view === 'soil' && !special, covered = soil && $('cover').checked;
      $('cover-row').hidden = view !== 'soil';
      $('map').classList.toggle('pick', water || soil);
      if (!water && drops.length) { drops = []; host.draw('drops', null); }
      host.popup(null);
      host.image('streams', water && flow ? { url: flow.url, bounds: flow.info.bounds, opacity: 1 } : null);
      host.image('cover', covered && cover ? { url: cover.url, bounds: cover.info.bounds, opacity: 0.8, pixelated: true } : null);
      if (covered && cover) words('note', say.coverNote(cover.info.years));
      if (water && !flow) {
        flow = await need('water', 'The water map', async () => {
          if (!window.FarmWater) await script('water.js');
          const got = await FarmWater.load();
          return { ...got, url: FarmWater.streams(got) };
        }, refresh);
        if (flow && view === 'water') extras();
      }
      if (!soil) return;
      if (!soils) need('soils', 'The soil names', () => json('data/soils.geojson'), refresh).then((got) => { soils = got; });
      if (!cover) {
        cover = await need('cover', 'The land cover map', loadCover, refresh);
        if (cover && view === 'soil' && $('cover').checked) { extras(); show(); }
      }
    }
    // data/landcover.png holds the national land-cover class of each spot in 2024 and in 1985 (tools/landcover.py).
    async function loadCover() {
      const [info, img] = await Promise.all([json('data/landcover.json'), picture('data/landcover.png')]);
      const { width, height } = info, g = el('canvas', { width, height }).getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, width, height).data, paint = g.createImageData(width, height);
      const rgb = Object.fromEntries(Object.entries(info.classes).map(([code, k]) => [code, [1, 3, 5].map((i) => parseInt(k.colour.slice(i, i + 2), 16))]));
      // A darker pattern over some kinds, so they can be told apart without color.
      const mark = { lines: (x, y) => y % 6 < 2, dots: (x, y) => x % 6 < 2 && y % 6 < 2, cross: (x, y) => (x + y) % 6 === 0 || (x - y + 6000) % 6 === 0 };
      for (let i = 0; i < px.length; i += 4) {
        const c = rgb[px[i]], pattern = mark[farm.coverPatterns[px[i]]], n = i / 4;
        const k = pattern && pattern(n % width, Math.floor(n / width)) ? 0.55 : 1;
        if (c) paint.data.set([c[0] * k, c[1] * k, c[2] * k, 255], i);
      }
      g.putImageData(paint, 0, 0);
      return { info, data: px, url: g.canvas.toDataURL() };
    }
    function coverLine(lat, lon) {
      if (!cover) return '';
      const { west, east, north, south, width, height, classes, years } = cover.info, R = 6378137;
      const x = lon * Math.PI / 180 * R, y = Math.asinh(Math.tan(lat * Math.PI / 180)) * R;
      const c = Math.floor((x - west) / (east - west) * width), r = Math.floor((north - y) / (north - south) * height);
      if (c < 0 || r < 0 || c >= width || r >= height) return '';
      const i = (r * width + c) * 4, now = classes[cover.data[i]];
      return now ? say.cover(now, classes[cover.data[i + 1]], years) : '';
    }
    $('cover').addEventListener('change', refresh);

    // ---- Lines and marks ---------------------------------------------------------------------------
    const marks = {};
    const FILES = { parcels: ['data/parcels.geojson', 'The property lines'], sinks: ['data/sinkholes.geojson', 'The sinkholes'], tornado: ['data/tornado.geojson', 'The tornado line'] };
    async function mark(id) {
      const box = $(id);
      show();
      if (id === 'track') return host.draw('track', box.checked ? trailGeo : null);
      if (box.checked && !marks[id]) marks[id] = await need(id, FILES[id][1], () => json(FILES[id][0]), () => mark(id));
      host.draw(id, box.checked ? marks[id] : null);
      if (id === 'tornado') syncOffers();
    }
    for (const id of ['track', 'parcels', 'sinks', 'tornado']) $(id).addEventListener('change', () => { if (id === 'track') ownRoute = null; host.popup(null); mark(id); });
    // The trip and some cards need the route on the map. The reader's own choice waits in ownRoute and comes back afterward.
    let ownRoute = null;
    function lendRoute(want) {
      if (!route || want === (ownRoute !== null)) return;
      if (want) ownRoute = $('track').checked;
      $('track').checked = want || ownRoute;
      if (!want) ownRoute = null;
      mark('track');
    }

    // ---- Tapping the map -------------------------------------------------------------------------------
    // A fingertip is wider than a small sinkhole or a thin line, so look a little way around the tap.
    function under(lat, lon, scale) {
      if (trip && nearest(trailGeo, lat, lon, 16 * scale)) return ['route'];
      const sink = $('sinks').checked && marks.sinks && nearest(marks.sinks, lat, lon, 14 * scale);
      if (sink) return ['sink', sink];
      return $('tornado').checked && marks.tornado && nearest(marks.tornado, lat, lon, 15 * scale) ? ['tornado'] : null;
    }
    function tell(place, html) {
      host.popup(place, html, { ...pad(), right: Math.max(84, room.right) });
      announce(el('div', { innerHTML: html.replace(/<\/(div|b)>/g, '. ') }).textContent);
    }
    function tapped(lat, lon, scale) {
      if (claim && claim(lat, lon, scale)) return;
      host.popup(null);
      const hit = under(lat, lon, scale);
      if (hit && hit[0] === 'route') return trip.seekToNearest(lat, lon);
      if (hit) return tell([lat, lon], hit[0] === 'sink' ? say.sinkhole(hit[1].properties) : say.tornado);
      if (special) return;
      if (view === 'water' && flow) return drop(lat, lon);
      const soil = view === 'soil' && soils && nearest(soils, lat, lon, 0);
      if (soil) tell([lat, lon], say.soil(soil.properties) + coverLine(lat, lon));
    }
    // With a keyboard: arrows move the map, Enter taps the middle of it, where a cross shows.
    const onMap = (e) => !e.target.closest('a, button');
    let byKey = false;
    document.addEventListener('keydown', () => { byKey = true; }, true);
    document.addEventListener('pointerdown', () => { byKey = false; document.body.classList.remove('keyed'); }, true);
    $('map').addEventListener('focusin', (e) => document.body.classList.toggle('keyed', onMap(e) && byKey));
    $('map').addEventListener('focusout', () => document.body.classList.remove('keyed'));
    $('map').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !onMap(e)) return;
      const c = host.center();
      tapped(c.lat, c.lon, c.scale);
    });

    // Lets a drop of rain go. The model and the tracing are in water.js.
    function drop(lat, lon) {
      const fate = FarmWater.trace(flow, lat, lon), text = FarmWater.sentence(fate);
      if (fate.end === 'outside') return tell([lat, lon], text);
      const path = fate.path.map(flip), one = { line: [path[0], path[0]], sunk: false }, last = fate.path[path.length - 1];
      while (drops.length > 4) drops.shift();
      drops.push(one);
      const length = calm ? 1 : Math.min(7000, Math.max(1200, path.length * 9)), began = performance.now();
      const feature = (type, coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
      const frame = (now) => {
        if (!drops.includes(one)) return;
        const k = Math.min(path.length, Math.max(2, Math.ceil((now - began) / length * path.length)));
        if (path.length > 1) one.line = path.slice(0, k);
        one.sunk = k >= path.length && fate.end === 'sinkhole';
        host.draw('drops', { type: 'FeatureCollection', features: drops.flatMap((d) => [feature('LineString', d.line), feature('Point', d.line[d.line.length - 1], { sunk: d.sunk })]) });
        if (k < path.length) return requestAnimationFrame(frame);
        tell(sees(last) ? last : [lat, lon], text);          // when the drop has run out of sight, the words go where it was let go
      };
      requestAnimationFrame(frame);
    }

    // ---- One thing at a time along the bottom --------------------------------------------------------------
    // The tour, the facts, the trip and the components each take the same place on the screen.
    // The menu makes room, and comes back afterward, except on a desktop screen, or beside the trip on a laptop.
    let returnTo = null, reopen = false;
    function take(thing) {
      const from = document.activeElement;
      shut();
      opened = thing;
      returnTo = from;
      reopen = !narrow() && !$('controls').hidden && innerWidth < (thing.beside ? 1024 : 1440);
      sizes.observe(thing.element);
      if (narrow() || reopen) setPanel(false); else measure();
    }
    function shut() {
      if (!opened) return;
      const was = opened;
      opened = null;
      sizes.unobserve(was.element);
      ownLegend = null;
      host.credit(null);
      if (reopen || (was.menu && narrow())) setPanel(true);
      was.close();
      if (special) swipe(null);
      measure();
      show();
      const back = returnTo && returnTo !== document.body && returnTo.getClientRects().length ? returnTo : $('collapse');
      back.focus({ preventScroll: !was.menu });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || host.popup(null)) return;
      if (opened) shut(); else if (narrow() && !$('controls').hidden) { setPanel(false); $('collapse').focus(); }
    });

    // ---- The tour and the facts --------------------------------------------------------------------------------
    function put(s) {
      if (s.index != null) index = s.index;
      view = s.view;
      const want = byId[s.compare] || null;
      if (want !== compareDef) { compareDef = want; split = s.split || 0.5; host.compare(want); }
      $('cover').checked = !!s.cover;
      for (const id of ['sinks', 'tornado']) if ($(id).checked !== !!s[id]) { $(id).checked = !!s[id]; mark(id); }
      refresh();
    }
    // What a story can put on the map while its card is open: { line, satellite, photo, place }, each a button that stays pressed.
    let offer = null, turn = 0;          // the card with offers, and a count that tells a late picture its card has gone
    const showing = { satellite: false, photo: false };
    function syncOffers() {
      const on = { ...showing, line: $('tornado').checked, place: reported };
      for (const b of $('tour-offers').children) b.setAttribute('aria-pressed', String(on[b.dataset.id]));
    }
    function setPlace(place) {
      reported = !!place;
      host.marker('report', place, 'report-marker', farm.offers.place);
    }
    // Takes away everything a card put up beyond the reader's own kinds of picture and mark.
    function clearOffers() {
      turn++;
      offer = null;
      showing.satellite = showing.photo = false;
      setPlace(null);
      words('tour-shown', '');
      if (special) spaceView(null);
    }
    function spaceView(pair, meta) {
      ownLegend = pair && [farm.legend.satellite];
      host.credit(pair && meta.credit);
      if (pair) { split = 0.5; swipe(...pair); } else swipe(null);
    }
    async function toggle(id) {
      const c = offer, mine = turn;
      if (id === 'line') { $('tornado').checked = !$('tornado').checked; return mark('tornado'); }
      if (id === 'place') { setPlace(reported ? null : c.place); show(); }
      if (id === 'photo') {
        const on = showing.photo = !showing.photo, i = photos.findIndex((p) => (on ? p.id === c.later : p.label === String(c.year)));
        put({ ...c, view: 'photo', index: i, sinks: $('sinks').checked, tornado: $('tornado').checked });
        words('tour-shown', on ? viewById('photo').note(photos[i]) : '');
      }
      if (id === 'satellite') {
        const want = !showing.satellite, meta = await need('space', 'The satellite pictures', () => json('data/satellite/satellite.json'), () => { if (mine === turn) toggle(id); });
        if (!meta || mine !== turn || want === showing.satellite) return;
        const pair = meta.comparisons.find((p) => p.id === 'tornado-1987');
        showing.satellite = want;
        spaceView(want ? pair.dates.map((date) => {
          const s = meta.scenes.find((p) => p.date === date);
          return { id: 'satellite-' + date, label: s.label, image: 'data/satellite/' + s.file + (s.file.includes('?') ? '' : V), bounds: meta.bounds, maxZoom: 15 };
        }) : null, meta);
        words('tour-shown', want ? pair.caption : '');
      }
      syncOffers();
    }
    // The parts of a card that only a story has.
    function dress(c) {
      const story = !!c.title;
      $('tour').classList.toggle('story', story);
      $('tour-title').hidden = $('tour-more').hidden = $('tour-offers').hidden = !story;
      $('tour-close').textContent = story ? 'Close' : '✕';
      $('tour-back').textContent = story ? 'Previous' : 'Back';
      $('tour-more').open = false;
      $('tour-body').scrollTop = 0;
      if (!story) return;
      offer = c;
      $('tour-title').replaceChildren(c.title, ' ', el('span', { textContent: c.when }));
      $('tour-offers').replaceChildren(...c.offers.map((id) => {
        const b = el('button', { type: 'button', textContent: farm.offers[id], onclick: () => toggle(id) });
        b.dataset.id = id;
        return b;
      }));
      $('tour-more').lastElementChild.replaceChildren(...c.details.map((t) => el('p', { textContent: t })),
        el('p', { textContent: 'These links open in a new tab and need an internet connection.' }),
        el('ul', {}, ...c.links.map(([text, href, about]) => el('li', {}, el('a', { href, target: '_blank', rel: 'noopener', textContent: text }), about && el('span', { textContent: about })))));
      if (c.place) setPlace(c.place);
    }
    function cards(deck, title, menu) {
      stop();
      shut();
      // What the reader had on the map comes back afterward.
      const before = { index, view, compare: compareDef && compareDef.id, sinks: $('sinks').checked, tornado: $('tornado').checked, cover: $('cover').checked, split };
      const place = host.keep(), was = whole, size = innerWidth + 'x' + innerHeight;
      let step = 0;
      const go = (i) => {
        if (i >= deck.length) return shut();
        step = i;
        const c = deck[i], at = photos.findIndex((q) => q.label === String(c.year));
        clearOffers();
        dress(c);
        for (const b of $('tour-picks').children) b.setAttribute('aria-pressed', String(b.textContent === c.name + c.date));
        // A story's name and date are read out with its paragraph; they are on screen in the heading already.
        $('tour-text').replaceChildren(...(c.title ? [el('span', { className: 'heard', textContent: c.title + ', ' + c.when + '. ' })] : []), c.text);
        $('tour-count').textContent = (i + 1) + ' of ' + deck.length;
        $('tour-back').disabled = i === 0;
        $('tour-next').textContent = i === deck.length - 1 ? 'Done' : 'Next';
        measure();
        // On a very short screen, the marked place and the near half of the farm: the whole would push the marker under the card.
        const [sw, ne] = farm.whole, middle = [(sw[0] + ne[0]) / 2, (sw[1] + ne[1]) / 2];
        frame = !c.place ? farm.whole : boxOf(document.body.classList.contains('low') ? [c.place, middle] : [...farm.whole, c.place]);
        lendRoute(!!c.route);
        put({ ...c, index: at < 0 ? null : at, view: c.view && viewById(c.view).layer() ? c.view : 'photo' });
        if (c.at) host.fly(c.at, c.zoom, pad(), { animate: !calm, turn: c.turn || 0 }); else home();
        syncOffers();
      };
      // Stories are chosen by name; the tour and the facts run in order.
      $('tour-picks').hidden = !menu;
      $('tour-picks').replaceChildren(...(menu ? deck.map((c, i) => el('button', { type: 'button', onclick: () => go(i) }, el('b', { textContent: c.name }), el('span', { textContent: c.date }))) : []));
      $('tour').hidden = false;
      $('tour').setAttribute('aria-label', title);
      take({ card: true, menu, element: $('tour'), close() {
        $('tour').hidden = true;
        clearOffers();
        lendRoute(false);
        put(before);
        frame = farm.whole;
        clearTimeout(arriving);
        // An overview is fitted again if it was still on its way or the window has changed; anything else goes back exactly.
        if (was && (was === 'coming' || size !== innerWidth + 'x' + innerHeight)) return home();
        place();
        whole = was;
      } });
      $('tour-next').onclick = () => go(step + 1);
      $('tour-back').onclick = () => { go(step - 1); if (!step) $('tour-next').focus(); };
      go(0);
      $('tour-next').focus({ preventScroll: true });
    }
    $('tour-close').addEventListener('click', shut);
    $('tour-start').addEventListener('click', () => cards(farm.tour, names.tour));
    $('facts-start').addEventListener('click', () => cards(farm.facts, names.facts));
    $('storms-start').addEventListener('click', () => cards(farm.stories, names.storms, true));

    // ---- Hills along the route, and its replay (profile.js) ------------------------------------------------------------
    let trip = null, mile = 0;
    async function openTrip() {
      const data = await need('trip', 'The trip', async () => {
        const [got] = await Promise.all([json('data/profile.json'), window.FarmProfile || script('profile.js'), style('profile.css')]);
        return got;
      }, openTrip);
      if (!data || trip) return;
      stop();
      const panel = FarmProfile.create(document.body, data, {
        miles: mile,
        onMove(p) {
          if (!p.preview) mile = p.miles;
          host.marker('trip', [p.lat, p.lon], 'trip-marker');
          if (p.playing && p.follow) keepInView([p.lat, p.lon]);
        },
        onToggle(open) { if (!open && trip) setTimeout(shut); },     // "Hide" puts the whole thing away; the menu brings it back at the same mile
      });
      const link = (text, page, hash) => {
        const a = el('a', { href: page, textContent: text });
        a.addEventListener('click', () => { a.href = page + hash + mile.toFixed(2); });
        return a;
      };
      panel.element.querySelector('.fp-body').append(el('p', { className: 'trip-links' }, 'See this place: ', link('mile by mile', 'ribbon.html', '#mile='), ' ', link('in 3D', '3d.html', '#fly=')));
      take({ beside: true, element: panel.element, close() { trip = null; lendRoute(false); host.marker('trip', null); panel.destroy(); } });
      trip = panel;
      lendRoute(true);
      home();
      panel.element.querySelector('.fp-main').focus({ preventScroll: true });
    }
    $('trip').addEventListener('click', openTrip);
    // While playing, the map moves only as far as it must to keep the marker in the middle part of the open map.
    function keepInView(place) {
      const q = host.point(place), p = pad(), w = (innerWidth - p.left - p.right) / 4, h = (innerHeight - p.top - p.bottom) / 4;
      const past = (v, low, high) => (v < low ? v - low : v > high ? v - high : 0);
      const x = past(q.x, p.left + w, innerWidth - p.right - w), y = past(q.y, p.top + h, innerHeight - p.bottom - h);
      if (x || y) host.panBy(x, y);
    }

    // ---- Moving the map -----------------------------------------------------------------------------------------------
    function home() {
      const p = pad();
      if (frame !== farm.whole) {                         // a marker on the edge needs room around it, and none of the legend over it
        p.left += 30;
        const key = $('legend').getBoundingClientRect();
        if (document.body.classList.contains('low')) p.top = Math.max(p.top, Math.round(key.bottom) + 26);
      }
      host.fit(frame, p, { animate: !calm, level: true });
      whole = 'coming';
      clearTimeout(arriving);
      arriving = setTimeout(() => { whole = host.center(); }, 1500);
    }
    // A turned or resized screen shows the whole farm again if it did before; a place the reader moved to stays as it is.
    let frame = farm.whole, whole = null, arriving = null, refit = null;
    const moved = () => { if (whole === 'coming') { clearTimeout(arriving); whole = null; } };
    for (const id of ['map', 'zoom-in', 'zoom-out']) for (const type of ['pointerdown', 'wheel']) $(id).addEventListener(type, moved, { passive: true });
    addEventListener('resize', () => {
      const c = host.center(), near = whole && (whole === 'coming' || (Math.abs(Math.log(c.scale / whole.scale)) < 0.05 && distance({ type: 'Point', coordinates: [c.lon, c.lat] }, whole.lat, whole.lon) < 20 * c.scale));
      if (!near && !refit) return;
      clearTimeout(refit);
      refit = setTimeout(() => { refit = null; home(); }, 300);
    });
    $('entire').addEventListener('click', () => { host.popup(null); if (narrow()) setPanel(false); home(); });
    $('zoom-in').addEventListener('click', () => host.zoom(1));
    $('zoom-out').addEventListener('click', () => host.zoom(-1));
    const needle = '<svg width="30" height="42" viewBox="0 0 30 42" aria-hidden="true"><text x="15" y="13" text-anchor="middle">N</text><path d="M15 16l8 24-8-6-8 6z"/></svg>';
    if (host.north) {
      const b = el('button', { type: 'button', id: 'compass', innerHTML: needle, onclick: () => host.north() });
      b.setAttribute('aria-label', 'Turn north to the top');
      $('north').append(b);
    } else {
      $('north').innerHTML = needle;
      $('north').setAttribute('role', 'img');
      $('north').setAttribute('aria-label', 'North is up');
    }
    if (host.hills) {
      const mirror = () => { $('hills').setAttribute('aria-pressed', String(host.hills.on)); $('taller').hidden = !host.hills.on; };
      $('hills').hidden = false;
      mirror();
      $('hills').addEventListener('click', () => { host.hills.set(!host.hills.on); mirror(); });
      $('exaggerate').addEventListener('input', (e) => { $('exaggerate-out').textContent = e.target.value + '×'; host.hills.height(+e.target.value); });
    }

    // ---- Where am I? The position stays in this page: nothing is stored or sent. -------------------------------------------
    let watch = null, fix = null, found = false, clock = null, located = false, lastFix = null;
    const circle = ([lat, lon], meters) => {
      const up = meters / 111132, across = meters / (111320 * Math.cos(lat * Math.PI / 180));
      return Array.from({ length: 65 }, (_, i) => [lon + across * Math.cos(i * Math.PI / 32), lat + up * Math.sin(i * Math.PI / 32)]);
    };
    function tellHere() {
      if (!fix) return;
      const minutes = (Date.now() - fix.when) / 60000, old = minutes > 0.75;
      if (!inBox(limit, fix.at)) {
        const [[s, w], [n, e]] = bounds, middle = { type: 'Point', coordinates: [(w + e) / 2, (s + n) / 2] };
        host.marker('here', null);
        host.draw('ring', null);
        return words('here-note', say.here.away(distance(middle, ...fix.at) / MILE));
      }
      host.marker('here', fix.at, 'here-dot' + (old ? ' old' : ''));
      host.draw('ring', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(fix.at, fix.accuracy)] } }] });
      words('here-note', old ? say.here.old(minutes) : say.here.dot(+(fix.accuracy * FEET).toPrecision(fix.accuracy < 30 ? 1 : 2)));
    }
    function setHere(want, text) {
      if (watch !== null) navigator.geolocation.clearWatch(watch);
      clearInterval(clock);
      watch = fix = null;
      host.marker('here', null);
      host.draw('ring', null);
      $('here').setAttribute('aria-pressed', String(want));
      words('here-note', text);
      if (!want) return;
      found = false;
      clock = setInterval(tellHere, 5000);
      watch = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
        located = true;
        lastFix = [coords.latitude, coords.longitude];
        fix = { at: [coords.latitude, coords.longitude], accuracy: coords.accuracy, when: Math.min(Date.now(), timestamp || Date.now()) };
        tellHere();
        if (found || !inBox(limit, fix.at)) return;
        found = true;
        host.fit(boxOf(circle(fix.at, Math.max(fix.accuracy, 90)).map(flip)), pad(), { animate: !calm });
      }, (e) => {
        if (e.code !== 1 && fix) return tellHere();        // lost for a moment: the last place stands, with its age
        setHere(false, e.code === 1 ? say.here.denied : say.here.lost);
      }, { enableHighAccuracy: true, timeout: 30000 });
    }
    $('here').addEventListener('click', () => {
      if (!navigator.geolocation) return words('here-note', say.here.none);
      if (watch === null) setHere(true, say.here.finding); else setHere(false, '');
    });

    // ---- Components (see the top of this file) ---------------------------------------------------------------------------------
    function swipe(left, right) {
      special = left ? [left, right].filter(Boolean) : null;
      if (!special) { host.compare(compareDef); return refresh(); }
      host.picture(left);
      host.compare(right || null);
      host.maxZoom(Math.max(16, ...special.map((d) => d.maxZoom)) + 2);
      extras();
      show();
    }
    addToolButton = (tool) => {
      const b = el('button', { type: 'button', className: { trails: 'plain', years: 'link', soil: 'extra' }[tool.group], textContent: tool.label });
      const soil = tool.group === 'soil' && $('view-list').querySelector('[data-id=soil]');
      if (soil) soil.after(b); else $(tool.group === 'soil' ? 'more-views' : tool.group + '-tools').append(b);
      const open = async () => {
        const ready = await need('tool-' + tool.id, tool.label, async () => { await Promise.all([...(tool.styles || []).map(style), ...(tool.scripts || []).map(script)]); return true; }, open);
        if (!ready || (opened && opened.tool === tool.id)) return;
        stop();
        shut();
        const stage = {
          root: document.body, calm, swipe, home, trouble, say: announce, popup: (place, html) => (place ? tell(place, html) : host.popup(null)),
          image: (id, spec) => host.image(tool.id + '-' + id, spec), marker: (place) => host.marker(tool.id, place, 'trip-marker'),
          fit: (area) => host.fit(area, pad(), { animate: !calm }), fly: (place, zoom) => host.fly(place, zoom, pad(), { animate: !calm }),
          onTap(fn) { claim = fn; return () => { if (claim === fn) claim = null; }; },
          shared: farm.legend, legend(sections) { ownLegend = sections; show(); }, credit: host.credit, done: shut,
        };
        try {
          const made = await tool.open(stage);
          take({ tool: tool.id, element: made.element, close() { claim = null; host.marker(tool.id, null); made.close(); } });
          show();
          home();
        } catch (e) {
          console.warn(e);
          claim = ownLegend = null;
          if (special) swipe(null);
          trouble(say.didNotLoad(tool.label), open);
        }
      };
      b.addEventListener('click', open);
    };
    tools.forEach(addToolButton);

    // ---- Go ------------------------------------------------------------------------------------------------------------------------
    const sizes = new ResizeObserver(measure);
    sizes.observe($('panel'));
    sizes.observe($('messages'));
    if (corner()) sizes.observe(corner());
    addEventListener('resize', measure);
    refresh();
    measure();
    // Where the other map was, or the opening place again, now that the room beside the menu is known.
    const at = (from.get('at') || '').split(',').map(Number);
    if (at.length === 3 && at.every(Number.isFinite) && inBox(limit, at)) host.fly(at.slice(0, 2), at[2], { left: 0, top: 0, right: 0, bottom: 0 }, { animate: false, exact: true });
    else host.fly(farm.opening.at, farm.opening.zoom, pad(), { animate: false });
    for (const [id, word] of [['parcels', 'parcels'], ['track', 'route']]) if (from.has(word) && !$(id).disabled) { $(id).checked = true; mark(id); }
    // One group of the menu open at a time.
    const groups = [...$('groups').children];
    for (const d of groups) d.addEventListener('toggle', () => { if (d.open) for (const o of groups) if (o !== d) o.open = false; });

    if (!route) trouble(say.didNotLoad('The recorded route'), () => location.reload());
    if (window.farmReady) farmReady();
    window.farmMap = host;             // for trying things from the browser's console, and for tests
  }

  function addTool(tool) { tools.push(tool); if (addToolButton) addToolButton(tool); }
  window.FarmUI = { start, addTool };

  // Satellite pictures (satellite.js): one picture at a time in place of the aerial photo, under the lines and marks.
  let years = null;
  addTool({
    id: 'satellite', group: 'years', label: names.satellite, scripts: ['satellite.js'], styles: ['satellite.css'],
    async open(stage) {
      const meta = await json('data/satellite/satellite.json'), pictures = {};
      for (const s of meta.scenes) if (!s.file.includes('?')) s.file += V;
      stage.legend([stage.shared.satellite]);
      stage.credit(meta.credit);
      years = FarmSatellite.create(stage.root, meta, {
        onShow(p) { stage.swipe(pictures[p.url] = pictures[p.url] || { id: 'satellite-' + p.date, label: p.label, image: p.url, bounds: p.bounds, maxZoom: 15 }); },
        onClose: stage.done,
      });
      years.open();
      return { element: stage.root.querySelector('.fs'), close() { years.close(); years.destroy(); } };
    },
  });
  // Crop history (crops.js): the fields colored by the crop the USDA's yearly maps show, drawn over the photo.
  addTool({
    id: 'crops', group: 'soil', label: 'Crop history', scripts: ['crops.js'], styles: ['crops.css'],
    async open(stage) {
      const data = await json('data/crops/crops.json');
      const crops = FarmCrops.create(stage.root, data, {
        version: V, calm: stage.calm,
        onShow(s) { stage.image('fields', s.picture); stage.legend(s.legend); },
        onSelect(field, bounds) { if (bounds) stage.fit(bounds); else stage.home(); },
        onClose: stage.done,
      });
      stage.credit(data.credit);
      stage.onTap((lat, lon) => { crops.tap(lat, lon); return true; });
      crops.open();
      return { element: crops.element, close() { stage.image('fields', null); crops.close(); crops.destroy(); } };
    },
  });
  // Where woods changed (change.js): woods gained and lost between two dates, drawn over the later photo.
  addTool({
    id: 'change', group: 'years', label: names.change, scripts: ['change.js'], styles: ['change.css'],
    async open(stage) {
      const [data, tiles] = await Promise.all([json('data/change/change.json'), json('tiles/layers.json')]);
      const layer = (id) => tiles.layers.find((l) => l.id === id);
      let closing = false;
      const change = FarmChange.create(stage.root, data, {
        version: V,
        onShow(p) {
          const def = layer(p.photo);
          if (def) stage.swipe(def);
          stage.image('cells', p.url ? { url: p.url, bounds: p.bounds, opacity: p.opacity, pixelated: true } : null);
        },
        onMark(place) { stage.marker(place); },
        onClose() { if (!closing) stage.done(); },
      });
      if (data.credit) stage.credit(data.credit);
      stage.onTap((lat, lon) => { change.tap(lat, lon); return true; });
      change.open();
      return { element: stage.root.querySelector('.fc'), close() { closing = true; stage.image('cells', null); stage.marker(null); change.close(); change.destroy(); } };
    },
  });
})();
