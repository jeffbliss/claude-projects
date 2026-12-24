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
  // The menu is four panes, one showing at a time: home, a topic, "Map tools and prints", and the single way back while something is open along the bottom.
  const MENU = `
    <div id="home-pane" class="pane">
      <p id="home-now"><b id="home-year"></b> <span id="home-name"></span></p>
      <p id="lines-note"></p>
      <button id="tour-start" type="button" class="main">${names.tour}</button>
      <p class="aside">Go at your own pace.</p>
      <h2 id="topics-title">Explore by topic</h2>
      <div id="topic-list" role="group" aria-labelledby="topics-title"></div>
      <button id="tools-open" type="button" class="quiet">${names.tools}</button>
    </div>
    <div id="topic-pane" class="pane" hidden>
      <button id="all-topics" type="button" class="up">\u2039 ${names.topics}</button>
      <h2 id="topic-name" tabindex="-1"></h2>
      <p id="topic-question"></p>
      <p id="topic-text"></p>
      <div id="topic-pics" class="chips pair" role="group" aria-label="Which picture" hidden></div>
      <button id="topic-main" type="button" class="main"></button>
      <button id="play-again" type="button" class="plain" hidden>Replay from the oldest photo</button>
      <button id="ride-toggle" type="button" class="main ride" aria-pressed="false" hidden>${names.ride}</button>
      <div id="ride-box" hidden>
        <p id="ride-text" role="status"></p>
        <div class="stack ride-acts">
          <button id="ride-replay" type="button" class="plain">${names.replay}</button>
          <button id="ride-hills" type="button" class="plain">${names.trip}</button>
        </div>
        <details id="ride-more"><summary>More about this ride</summary><div class="stack">
          <a class="plain" href="ribbon.html">${names.ribbon}</a>
          <a class="plain" href="3d.html#fly">${names.fly}</a>
          <a class="plain" href="poster.html">${names.poster}</a>
          <a class="plain" href="ribbon/sersland-farm-trail-ribbon.pdf">${names.ribbonPdf}</a>
          <a class="plain" href="sersland-farm.gpx" download>${names.gpx}</a>
        </div></details>
      </div>
      <p id="topic-shown" role="status" hidden></p>
      <button id="done-comparing" type="button" class="plain" hidden>Done comparing</button>
      <h3 id="topic-more-title"></h3>
      <div id="topic-more" class="stack"></div>
      <button id="topic-next" type="button" class="plain next"></button>
    </div>
    <div id="detail-pane" class="pane" hidden><button id="detail-back" type="button" class="up"></button></div>
    <div id="tools-pane" class="pane" hidden>
    <button id="tools-back" type="button" class="up">\u2039 ${names.topics}</button>
    <h2 id="tools-name" tabindex="-1">${names.tools}</h2>
    <section id="time" aria-label="Through the years">
      <h3>Through the years</h3>
      <div class="year-row">
        <button id="prev" type="button" class="round" aria-label="Earlier photo">◀</button>
        <output id="year" for="slider"></output>
        <button id="next" type="button" class="round" aria-label="Later photo">▶</button>
      </div>
      <div class="ends" id="year-ends"><span id="first-year"></span><input id="slider" type="range" min="0" max="1" step="1" value="0" aria-label="Photo year"><span id="last-year"></span></div>
      <button id="to-photos" type="button" class="plain" hidden>Back to the photos</button>
      <label id="compare-row"><span id="compare-word"></span><select id="compare"></select></label>
      <button id="compare-done" type="button" class="plain" hidden>Done comparing</button>
      <div id="years-tools" class="chips"><button id="play" type="button">▶ Play the years</button></div>
    </section>
    <section id="views" aria-label="Explore the land">
      <h3>Explore the land</h3>
      <div id="view-list">
        <div id="first-views" class="chips"></div>
        <div id="switches">
          <label class="check"><input type="checkbox" id="parcels"> <span>Property lines</span></label>
          <label class="check"><input type="checkbox" id="track"> <span id="track-label">${names.ride}</span></label>
        </div>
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
      <button id="here" type="button" class="plain" aria-pressed="false">${names.here}</button>
    </section>
    <div id="groups">
      <details><summary>The 2021 ride</summary><div class="stack" id="trails-tools">
        <button id="trip" type="button" class="plain">${names.trip}</button>
        <a class="plain" href="ribbon.html">${names.ribbon}</a>
        <a class="plain" href="3d.html#fly">${names.fly}</a>
        <a class="plain" id="model" href="3d.html">${names.model}</a>
      </div></details>
      <details><summary>Discover the past</summary><div class="stack">
        <a class="plain" href="traces.html">${names.traces}</a>
        <button id="facts-start" type="button" class="plain">${names.facts}</button>
        <button id="storms-start" type="button" class="plain">${names.storms}</button>
      </div></details>
      <details><summary>Print and download</summary><div class="stack">
        <a class="plain" href="poster.html">${names.poster}</a>
        <a class="plain" href="fields.html">Field records to print</a>
        <a class="plain" href="ribbon/sersland-farm-trail-ribbon.pdf">${names.ribbonPdf}</a>
        <a class="plain" href="traces/sersland-farm-traces-guide.pdf">${names.guidePdf}</a>
        <a class="plain" href="sersland-farm.gpx" download>${names.gpx}</a>
      </div></details>
      <details><summary>About these pictures</summary><div id="about"></div></details>
    </div>
    <div id="elsewhere"></div>
    </div>`;
  const REST = `
    <button id="reset" type="button">${names.reset}</button>
    <div id="dock" role="group" aria-label="Move the map">
    <button id="entire" type="button">${names.entire}</button>
    <div id="tools">
      <span id="north"></span>
      <button id="hills" type="button" aria-pressed="false" aria-label="3D hills" hidden>3D</button>
      <button id="zoom-in" type="button" class="sign" aria-label="Zoom in">+</button>
      <button id="zoom-out" type="button" class="sign" aria-label="Zoom out">−</button>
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
      <div id="tour-top"><span id="tour-kind"></span><button id="tour-close" type="button" class="second">Close</button></div>
      <h2 id="tour-title" hidden></h2>
      <div id="tour-picks" class="chips" role="group" aria-label="Choose a story" hidden></div>
      <div id="tour-body">
        <p id="tour-text" aria-live="polite"></p>
        <div id="tour-pics" class="chips pair" role="group" aria-label="Which picture" hidden></div>
        <div id="tour-offers" class="chips" role="group" aria-label="Show on the map" hidden></div>
        <p id="tour-shown" role="status" hidden></p>
        <div id="tour-acts" class="chips" role="group" aria-label="More to see. These pause the tour" hidden></div>
        <details id="tour-more" hidden><summary>Details and sources</summary><div></div></details>
      </div>
      <div class="tour-row"><button id="tour-back" type="button" class="second">Back</button><span id="tour-count"></span><button id="tour-next" type="button">Next</button></div>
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
    // The pictures and the property lines are asked for at once. The 2021 ride is not: it is fetched the first time it is wanted,
    // so a slow or missing ride file leaves the opening as it is.
    const asked = json('tiles/layers.json').catch(() => null);
    let outlines = null;               // data/parcels.geojson: what the farm is, and what "Show entire farm" fits
    const fetchLines = () => json('data/parcels.geojson').then((got) => { outlines = got; return got; });
    const firstLines = fetchLines().catch(() => null);
    const farm = await FarmContent.load(asked), meta = await asked, say = farm.say;
    const hilly = 'hills' in document.body.dataset;       // this is the map with hills
    const failed = (text, way) => {
      if (window.farmReady) farmReady();
      $('status').hidden = false;
      $('status').replaceChildren(text + ' ', way || el('button', { type: 'button', className: 'plain', textContent: 'Try again', onclick: () => location.reload() }));
    };
    if (!meta || !meta.layers.length) return failed(say.noStart);
    // The outlines come first, but a slow connection does not hold the map up for long: it opens, and fits them when they arrive.
    await Promise.race([firstLines, new Promise((ok) => setTimeout(ok, 2500))]);

    // The 2021 ride, unpacked from the differences in data/route.json the first time it is wanted.
    let trailGeo = null, routeDrawn = false;
    const NO_RIDE = { type: 'FeatureCollection', features: [] };
    const unpack = (route) => ({ type: 'FeatureCollection', features: ((route && route.segments) || []).map((flat) => {
      const coordinates = [];
      let lat = 0, lon = 0;
      for (let i = 0; i < flat.length; i += 2) { lat += flat[i]; lon += flat[i + 1]; coordinates.push([lon / 1e6, lat / 1e6]); }
      return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } };
    }) });
    const bounds = meta.bounds, limit = meta.backdrop ? meta.backdrop.bounds : bounds;
    // The box around every parcel, for a first frame and for a map that cannot have the outlines: never anything about the ride.
    const whole = () => (outlines ? boxOf(outlines.features.flatMap((f) => (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat(2) : f.geometry.coordinates.flat()).map(flip))) : farm.whole || bounds);

    // How far the map may be moved: past the edge of the picture, so the farm can still sit in the open part beside a large panel.
    const [[s0, w0], [n0, e0]] = limit, up = (n0 - s0) / 2, out = (e0 - w0) / 2, roam = [[s0 - up, w0 - out], [n0 + up, e0 + out]];

    document.documentElement.classList.add('farm-map');
    $('status').hidden = true;
    $('status').textContent = '';
    $('controls').insertAdjacentHTML('beforeend', MENU);
    $('elsewhere').append($('swap'));
    document.body.insertAdjacentHTML('beforeend', REST);
    document.querySelector('#panel h1').tabIndex = -1;
    $('about').innerHTML = farm.about.map((p) => '<p>' + p + '</p>').join('');
    $('sink-label').textContent = say.sinkholes;

    // ---- Room on the screen ----------------------------------------------------
    // Works out what is covered, for the style sheet (--side, --foot, --left-foot, --credit, --top, --aside, --vh) and for anything that moves the map.
    let opened = null, host = null;    // opened: what is along the bottom, { element, close(), card, tool, stop }
    const corner = () => document.querySelector('.leaflet-bottom.leaflet-right, #map > .maplibregl-control-container .maplibregl-ctrl-bottom-right');
    let room = { side: 0, across: 0, foot: 0, 'left-foot': 0, credit: 24, top: 0, right: 0, card: 0, aside: 0, under: 0, over: 0 };
    // The whole farm on the screen (see "Moving the map"): frame is FARM or a box a story needs; overview is where the map stood when it last showed it.
    const FARM = null;
    let frame = FARM, overview = null, arriving = null, refit = null, fitted = false, started = false, again = () => {};
    let aim = null;                    // a box a component or a stop of the tour asked to see: fitted again when the room around the map changes
    // The height that can really be seen: on a tablet the browser's own bars come and go, and the menu must end above them.
    const seen = () => { document.documentElement.style.setProperty('--vh', Math.round((window.visualViewport ? visualViewport.height : innerHeight)) + 'px'); };
    seen();
    if (window.visualViewport) visualViewport.addEventListener('resize', seen);
    addEventListener('resize', seen);
    // Everything lying over the map, as rectangles in CSS pixels: what the whole farm, or a field, must stay clear of.
    function lying() {
      const rect = (e) => { const r = e && !e.hidden && e.getBoundingClientRect(); return r && r.width && r.height ? { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null; };
      return [$('panel'), $('dock'), $('legend'), $('reset'), corner(), opened && opened.element, ...document.querySelectorAll('.leaflet-bottom.leaflet-left .leaflet-control, .maplibregl-ctrl-bottom-left .maplibregl-ctrl')].map(rect).filter(Boolean);
    }
    let laid = '';
    function measure() {
      const low = !narrow() && innerHeight <= 560;           // a phone on its side, or a page zoomed far in
      const panel = $('panel').getBoundingClientRect(), foot = opened && opened.element, c = corner();
      // With only the way back in it, the menu is a small box in the corner and takes no column of the map.
      const f = foot && foot.getBoundingClientRect(), side = !narrow() && !$('controls').hidden && !$('panel').classList.contains('brief') ? Math.round(panel.right) : 0;
      // A panel in the right-hand corner of a wide screen leaves the whole height free beside it.
      const beside = f && f.width && innerWidth - f.right < 40 && f.left - side > (low ? 240 : 400);
      // A card in the left-hand corner leaves the whole height free to its right.
      const aside = f && f.width && !beside && !narrow() && !low && f.left - side < 40 && innerWidth - f.right > 420;
      const tall = beside;
      const before = JSON.stringify(room);
      room = {
        side, across: tall ? Math.round(innerWidth - f.left) : 0, right: beside ? Math.round(innerWidth - f.left) : 0,
        foot: f && !tall && !aside ? Math.max(0, Math.round(innerHeight - f.top)) : 0,
        'left-foot': f && !beside ? Math.max(0, Math.round(innerHeight - f.top)) : 0,
        credit: c ? Math.round(c.getBoundingClientRect().height) : 24,
        top: narrow() || (!side && !low && innerWidth < 1280) ? Math.round(panel.bottom) : 0,
        card: side ? 0 : Math.round(panel.bottom), aside: aside ? Math.round(f.right) : 0, under: Math.round(panel.bottom), over: narrow() ? Math.round(panel.bottom) : 0,
      };
      document.body.classList.toggle('low', low);
      document.body.classList.toggle('tall', !!tall);
      document.body.classList.toggle('busy-foot', !!foot);
      document.body.classList.toggle('beside', !!beside);
      document.body.classList.toggle('footed', room.foot > 0 && !!side);
      for (const [k, v] of Object.entries(room)) document.documentElement.style.setProperty('--' + k, v + 'px');
      // Where the column of buttons would not fit, it lies down (style.css).
      const buttons = $('tools').querySelectorAll('button:not([hidden]), [role=img]').length + 1;
      const said = $('messages').offsetHeight + (document.body.classList.contains('comparing') ? 44 : 0);
      document.body.classList.toggle('short', low || innerHeight - room.foot - room.credit < buttons * 49 + 64 + room.top + said);
      divide();
      const now = JSON.stringify(lying());
      if (before !== JSON.stringify(room) || now !== laid) { laid = now; again(); }        // the whole farm, if it was in view, is fitted to the new room
    }
    function pad() {
      const p = { left: Math.max(room.side, room.aside) ? Math.max(room.side, room.aside) + 12 : 10, top: room.top + 12, right: room.right ? room.right + 12 : room.foot && narrow() ? 84 : 12, bottom: (room.aside ? 0 : room['left-foot']) + room.credit + 12 };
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
    // The menu stays as the reader left it. The tour folds it away; while something is open along the bottom it holds only the way back.
    let menuWish = !narrow() && innerHeight > 520;
    $('collapse').addEventListener('click', () => { menuWish = $('controls').hidden; setPanel(menuWish); });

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
    let epoch = 0;                     // counts each "Start over"; anything that was waiting for an answer before one gives up after it
    function need(key, what, loader, again) {
      if (kept[key]) return kept[key];
      const wait = setTimeout(() => { slow.add(key); words('busy', 'Loading\u2026'); }, 400), mine = epoch;
      return kept[key] = loader().catch((e) => {
        delete kept[key];
        console.warn(what + ' did not load.', e);
        if (mine === epoch) trouble(say.didNotLoad(what), again);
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
    setPanel(menuWish);
    // The first frame: the tightest view of the outlines beside the menu, or the middle of their box until they arrive.
    const ZERO = { left: 0, top: 0, right: 0, bottom: 0 }, boxNow = whole();
    const first = farmView() || { center: [(boxNow[0][0] + boxNow[1][0]) / 2, (boxNow[0][1] + boxNow[1][1]) / 2], zoom: 14 };
    try {
      host = createMap(on, { meta, bounds, limit, roam, credit: farm.credit, pad: pad(), opening: { at: first.center, zoom: first.zoom }, hills: from.has('hills'), calm });
    } catch (e) {
      console.warn(e);
      for (const id of ['home-pane', 'topic-pane', 'tools-pane', 'detail-pane', 'dock', 'legend', 'reset']) $(id).hidden = true;
      setPanel(true);
      // Someone on the tour or in a topic gets a way back to the same stop on the flat map.
      const stop = /^[1-9]$/.test(from.get('tour') || '') ? '#tour=' + from.get('tour') : /^[a-z]+$/.test(from.get('topic') || '') ? '#topic=' + from.get('topic') : '';
      return hilly && !(e instanceof ReferenceError) ? failed(say.noHills, el('a', { className: 'button', href: './' + stop, textContent: stop ? 'Carry on with the flat map' : 'Open the flat map' })) : failed(say.noStart);
    }

    // ---- Pictures --------------------------------------------------------------------
    const pics = farm.pictures, { byId, photos, infrared } = pics;
    const VIEWS = farm.views.map((v) => ({ ...v, layer: () => v.pick(pics, index) }));
    const viewById = (id) => VIEWS.find((v) => v.id === id);
    const dated = (id) => id === 'photo' || id === 'plants';
    let index = photos.findIndex((p) => p.id === 'naip_2023_nc');
    if (index < 0) index = photos.length - 1;
    let view = 'photo', baseDef = null, compareDef = null, split = 0.5;
    let special = null;                // the one or two pictures a component is showing instead of the reader's own
    let reported = false;              // the place in the 2016 story is marked
    let ownLegend = null, ownTitle = null, legendWish = null, liveDown = false;
    const i2023 = index;               // the photo the maps open on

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
      // A view with no year has no use for the year arrows: one button goes back to the photos instead.
      $('prev').hidden = $('next').hidden = $('year-ends').hidden = !dated(view);
      $('to-photos').hidden = dated(view);
      $('compare-done').hidden = $('done-comparing').hidden = !compareDef;
      $('home-year').textContent = $('year').textContent;
      $('home-name').textContent = view === 'photo' ? 'Aerial photo' : view === 'plants' ? 'Plant health' : '';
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
    const zoomOf = (c) => Math.log2(40075016.7 * Math.cos(c.lat * Math.PI / 180) / c.scale) - 8;
    function handOver() {
      // On the tour or in a topic, what is handed over is the reader's own picture from before it, and the stop or topic to open again.
      const own = (tour && tour.before) || null, c = host.center();
      const v = own ? own.view : view, photo = photos[own ? own.index : index];
      const lines = own ? own.parcels : $('parcels').checked, ride = own ? own.track : ownRoute === null ? $('track').checked : ownRoute;
      const pass = [!host.hills && 'hills', (v !== 'photo' || photo.id !== 'naip_2023_nc') && 'view=' + v + '&photo=' + photo.id,
        !own && awayFromMe(c) && 'at=' + [c.lat.toFixed(5), c.lon.toFixed(5), zoomOf(c).toFixed(2)], lines ? 'parcels' : 'parcels=0', ride && 'route', address(nav).slice(1)].filter(Boolean).join('&');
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
        if (narrow()) { menuWish = false; setPanel(false); $('collapse').focus(); }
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
    // Playing the years: from the oldest photo to the newest, each one held about five seconds once it has arrived.
    // playing is null, or { state: 'on' | 'paused' | 'ended', timer }. Anything else the reader does stops it.
    const HOLD = 5000;
    let playing = null;
    function playWords() {
      const at = playing ? playing.state : 'off', main = { off: '▶ Play the years', on: '❚❚ Pause', paused: '▶ Resume', ended: '↻ Replay the years' }[at];
      $('play').textContent = main;
      const here = !!(topic && topic.def && topic.def.main.do.play);
      if (here) $('topic-main').textContent = main.replace(/^\S+ /, '');
      if (here && at !== 'off') for (const b of $('topic-pics').children) b.setAttribute('aria-pressed', 'false');
      $('play-again').hidden = !(here && at === 'paused');
      if (here) words('topic-shown', at === 'off' ? '' : say.played(photos[index].label, index, photos.length));
    }
    function stop() {
      if (!playing) return;
      clearTimeout(playing.timer);
      playing = null;
      playWords();
    }
    function tick() {
      if (!playing || playing.state !== 'on') return;
      // Let a slow picture arrive before its five seconds begin.
      if (host.busy()) { playing.timer = setTimeout(tick, 250); return; }
      playing.timer = setTimeout(() => {
        if (!playing || playing.state !== 'on') return;
        if (index === photos.length - 1) { playing.state = 'ended'; return playWords(); }
        const mine = playing;
        setYear(index + 1);
        playing = mine;                 // setYear is also what the reader's own choices call, and those stop the playing
        playWords();
        tick();
      }, HOLD);
    }
    function play(again) {
      if (playing && playing.state === 'on') { clearTimeout(playing.timer); playing.state = 'paused'; return playWords(); }
      const resume = playing && playing.state === 'paused' && !again;
      stop();
      if (!resume) { leave(); if (compareDef) setCompare(''); view = 'photo'; index = 0; refresh(); }
      playing = { state: 'on', timer: null };
      playWords();
      announce(say.played(photos[index].label, index, photos.length));
      tick();
    }
    $('slider').max = photos.length - 1;
    $('first-year').textContent = photos[0].label;
    $('last-year').textContent = photos[photos.length - 1].label;
    $('slider').addEventListener('input', (e) => { stop(); setYear(+e.target.value); });
    $('prev').addEventListener('click', () => { stop(); setYear(index - 1); });
    $('next').addEventListener('click', () => { stop(); setYear(index + 1); });
    $('to-photos').addEventListener('click', () => { stop(); setYear(index); $('prev').focus(); });
    $('play').addEventListener('click', () => play());
    $('play-again').addEventListener('click', () => play(true));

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
      if (compareDef && narrow()) { menuWish = false; setPanel(false); }             // the handle would sit under the menu
      refresh();
    }
    $('compare').addEventListener('change', (e) => { stop(); setCompare(e.target.value); });
    for (const id of ['compare-done', 'done-comparing']) $(id).addEventListener('click', () => { stop(); setCompare(''); (id === 'compare-done' ? $('compare') : $('topic-main')).focus(); });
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
      const keys = ['track', 'parcels', 'sinks', 'tornado'].filter((id) => $(id).checked && (id !== 'track' || routeDrawn) && (id !== 'parcels' || marks.parcels)).flatMap((id) => L[id].keys).concat(fieldShown ? L.field.keys : [], reported ? L.report.keys : []);
      if (keys.length && !(telling && keys.length === L.track.keys.length && $('track').checked)) parts.push({ title: L.track.title, keys });
      const named = pair.map((d) => nameOf(d) + (pair.length < 2 && (d.kind === 'nc' || d.kind === 'bw') ? ' photo' : '')).join(' and ');
      $('legend-name').textContent = ownTitle ? ownTitle + ' over the ' + named : named;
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
      // A component explains its own colors in its panel, so the Key stays folded beside it until it is asked for.
      const open = legendWish !== null ? legendWish : telling && innerWidth >= 1024 && innerHeight > 600 && !(opened && (opened.card || opened.tool));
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
    const FILES = { sinks: ['data/sinkholes.geojson', 'The sinkholes'], tornado: ['data/tornado.geojson', 'The tornado line'] };
    const loadLines = () => need('parcels', 'The property lines', () => (outlines ? Promise.resolve(outlines) : fetchLines()), () => mark('parcels'));
    const loadRide = () => need('route', 'The 2021 ride', () => json('data/route.json').then(unpack), () => mark('track'));
    async function mark(id) {
      const box = $(id);
      show();
      if (id === 'track') {
        // The ride is only fetched when it is first asked for, and an answer that comes after "Hide" or "Start over" draws nothing.
        if (box.checked && !trailGeo) { const coming = loadRide(); told(); trailGeo = await coming; }      // the menu says "Loading" meanwhile
        routeDrawn = box.checked && !!trailGeo;
        host.draw('track', routeDrawn ? trailGeo : null);
      } else {
        if (box.checked && !marks[id]) marks[id] = await (id === 'parcels' ? loadLines() : need(id, FILES[id][1], () => json(FILES[id][0]), () => mark(id)));
        host.draw(id, box.checked ? marks[id] : null);
        if (id === 'parcels' && marks.parcels && !fitted) again(true);    // the outlines have come: the opening fits them now
        if (id === 'tornado') syncOffers();
      }
      show();
      told();
    }
    for (const id of ['track', 'parcels', 'sinks', 'tornado']) $(id).addEventListener('change', () => { if (id === 'track') ownRoute = null; host.popup(null); mark(id); });
    // The trip and some cards need the ride on the map. The reader's own choice waits in ownRoute and comes back afterward.
    let ownRoute = null;
    function lendRoute(want) {
      if (want === (ownRoute !== null)) return;
      if (want) ownRoute = $('track').checked;
      $('track').checked = want || ownRoute;
      if (!want) ownRoute = null;
      mark('track');
    }
    // What the menu says about the lines, which is only ever what is on the map.
    function told() {
      const lines = $('parcels').checked;
      $('lines-note').replaceChildren(lines && marks.parcels ? say.lines : lines && !kept.parcels ? say.noLines + ' ' : lines ? '' : say.linesOff);
      if (lines && !marks.parcels && !kept.parcels) $('lines-note').append(el('button', { type: 'button', className: 'link', textContent: 'Try again', onclick: () => { trouble(null); mark('parcels'); } }));
      dressRide();
      stopWords();
    }

    // ---- Tapping the map -------------------------------------------------------------------------------
    // A fingertip is wider than a small sinkhole or a thin line, so look a little way around the tap.
    function under(lat, lon, scale) {
      if (trip && trailGeo && nearest(trailGeo, lat, lon, 16 * scale)) return ['route'];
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
    // The tour, the facts, the trip and the components each take the same place on the screen. A thing is
    //   { element, close(), id, card, stop (it is the tour's own card), tool, own (it belongs to the open topic), deep, up(), wish(), detail() }
    // While one is open the menu holds only the way back. Opening one from the tour pauses the tour, and closing it goes on at the same stop.
    let returnTo = null;
    function take(thing, o = {}) {
      const from = document.activeElement;
      if (tour && opened && opened.stop && !thing.stop) {           // the tour waits
        tour.held = true;
        tour.heldPlace = tour.moved ? host.keep() : null;       // where the reader had moved the map to at this stop
        sizes.unobserve(opened.element);
        $('tour').hidden = true;
        host.popup(null);
        opened = null;
      } else shut({ all: true, stay: true });
      opened = thing;
      returnTo = from;
      if (!thing.stop && !thing.own) host.marker('spot', null);       // the ring a topic or a stop drew belongs to its own picture, not to what opens over it
      sizes.observe(thing.element);
      if (!thing.stop && !thing.own && !o.quiet && !applying) { thing.pushed = true; note(true, { detail: thing.detail ? thing.detail() : null }); }
      if (o.pushed) thing.pushed = true;
      setPane();
    }
    // o.all: all the way, where a component could first go up one level. o.stay: something else is taking its place, so the menu and the address are left alone.
    function shut(o = {}) {
      if (!opened) return;
      if (!o.all && opened.own && opened.deep && opened.up && opened.up()) return;
      const was = opened;
      opened = null;
      sizes.unobserve(was.element);
      ownLegend = ownTitle = null;
      host.credit(null);
      was.close();
      if (special) swipe(null);
      if (tour && tour.held && !o.stay) {                       // back to the stop that was waiting
        tour.held = false;
        opened = tourThing();
        sizes.observe(opened.element);
        $('tour').hidden = false;
        const place = tour.heldPlace;
        showStop(tour.step, tour.pic, true);
        if (place) { away(); place(); tour.moved = true; }
        setPane();
        if (was.pushed) retreat();
        const same = [...$('tour-acts').children].find((b) => returnTo && b.textContent === returnTo.textContent);
        (same || $('tour-next')).focus({ preventScroll: true });
        return;
      }
      measure();
      show();
      if (o.stay) return;
      if (was.stop) { nav = null; setPane(); return retreat(); }
      if (was.own) { goHome(); retreat(); return rowOf(was.topic).focus({ preventScroll: true }); }   // the topic's own picture was closed: back to all topics
      setPane();
      if (topic && topic.def && topic.def.start.ring) host.marker('spot', topic.def.start.ring, 'spot-ring');
      if (was.pushed) retreat();
      const back = returnTo && returnTo !== document.body && returnTo.getClientRects().length ? returnTo : $('controls').hidden ? $('collapse') : $('controls').querySelector('.pane:not([hidden]) :is(h2, button)');
      if (back) back.focus({ preventScroll: true });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || host.popup(null)) return;
      if (legendWish === true && !$('legend-body').hidden) { legendWish = false; show(); return $('legend-button').focus({ preventScroll: true }); }
      if (opened && opened.stop) endTour(); else if (opened) shut(); else if (narrow() && !$('controls').hidden) { menuWish = false; setPanel(false); $('collapse').focus(); }
    });

    // ---- Where the reader is: the start, a topic, the tools or the tour -----------------------------------------------
    // nav is null at the start, { topic: id } in a topic or in "Map tools and prints" (id "tools"), and { tour: n, pic: k } at a stop of the tour.
    // The address says the same and nothing more ("#topic=woods", "#tour=4&pic=1"), so the browser's Back, and the way back from another page,
    // lead to the same stop or topic. What else there is to put back (the picture, the place, what was open, how far the menu was scrolled) is
    // kept with the browser's own history entry, never in the address. A position found by "Where I am" goes into neither.
    let nav = null, tour = null, topic = null, depth = 0, applying = false;
    const address = (n) => (!n ? '' : n.tour ? '#tour=' + n.tour + (n.pic ? '&pic=' + n.pic : '') : '#topic=' + n.topic);
    const sameNav = (a, b) => address(a) === address(b);
    function wanted() {
      const q = new URLSearchParams(location.hash.slice(1)), n = +q.get('tour'), k = +q.get('pic'), t = q.get('topic');
      if (q.has('tour') && Number.isInteger(n) && n >= 1 && n <= farm.tour.length) return { tour: n, pic: Number.isInteger(k) && k > 0 && k < (farm.tour[n - 1].pics || []).length ? k : 0 };
      return t === 'tools' || farm.topics.some((x) => x.id === t) ? { topic: t } : null;
    }
    const stamp = (extra) => ({ farm: 1, depth, nav, ...extra });
    function note(push, extra) {
      if (applying) return;
      if (push) depth++;
      try { history[push ? 'pushState' : 'replaceState'](stamp(extra), '', location.pathname + location.search + address(nav)); } catch (e) { /* the page works without a history */ }
    }
    // Going in from the start adds an entry for the browser's Back; going from one topic or stop to another takes its place.
    const enter = (go) => { const fresh = !nav; go(); note(fresh); };
    // One step back within the page. Where this page made the present entry, the browser's own Back does it, so the button and Back always agree.
    function retreat() {
      if (applying) return;
      if (depth > 0 && history.state && history.state.farm && history.state.depth === depth) { depth--; history.back(); } else note(false);
    }
    addEventListener('popstate', (e) => {
      const st = e.state && e.state.farm ? e.state : null;
      depth = st ? st.depth | 0 : 0;
      applying = true;
      try { arrive(st ? st.nav : wanted(), st && st.detail); } finally { applying = false; }
    });
    // Makes the page agree with a history entry. Does nothing where it already does.
    function arrive(to, detail) {
      const open = opened && !opened.stop ? opened : null;
      if (open && !(detail && detail.id === open.id && sameNav(to, nav))) shut({ all: !(open.own && sameNav(to, nav)) });
      if (!sameNav(to, nav)) {
        host.popup(null);
        if (!to) goHome();
        else if (to.tour && tour && !tour.held) showStop(to.tour - 1, to.pic || 0);
        else if (to.tour) startTour(to.tour - 1, to.pic || 0);
        else openTopic(to.topic);
      }
      if (detail && !(opened && !opened.stop)) reopen(detail);
      // The browser's Back took away what had the focus: it goes to the top of what is showing now.
      if (!document.activeElement || document.activeElement === document.body) (tour ? $('tour-next') : topic ? $(topic.def ? 'topic-name' : 'tools-name') : $('tour-start')).focus({ preventScroll: true });
    }
    const rowOf = (id) => $('topic-list').querySelector('[data-topic="' + id + '"]') || $('tools-open');
    // Which pane the menu shows, and whether it is folded away.
    function setPane() {
      const detail = !!opened && !opened.stop && (!opened.own || opened.deep);
      const which = detail ? 'detail' : topic ? (topic.def ? 'topic' : 'tools') : 'home';
      for (const id of ['home', 'topic', 'tools', 'detail']) $(id + '-pane').hidden = id !== which;
      if (detail) $('detail-back').textContent = '\u2039 Back to ' + (tour ? 'the tour' : topic ? topic.name : 'the start');
      $('panel').classList.toggle('brief', detail);
      setPanel(tour && !detail ? false : narrow() && opened ? false : menuWish);
    }
    function clearProps() {
      host.marker('spot', null);
      if (fieldShown) { fieldShown = false; host.draw('field', null); }
    }
    let fieldShown = false;
    function goHome() {
      epoch++;
      stop();
      if (opened) shut({ all: true, stay: true });
      if (tour) dropTour();
      clearProps();
      nav = topic = null;
      setPane();
      $('controls').scrollTop = 0;
      show();
    }
    // The reader's own picture and lines, to put back or to hand on.
    const lookNow = () => ({ index, photo: photos[index].id, view, compare: compareDef && compareDef.id, sinks: $('sinks').checked, tornado: $('tornado').checked, cover: $('cover').checked, split,
      parcels: ownLines === null ? $('parcels').checked : ownLines, track: ownRoute === null ? $('track').checked : ownRoute });
    function applyLook(l) {
      if (!l) return;
      const i = photos.findIndex((p) => p.id === l.photo);
      put({ index: i < 0 ? index : i, view: viewById(l.view) && viewById(l.view).layer() ? l.view : 'photo', compare: l.compare, split: +l.split || 0.5, sinks: !!l.sinks, tornado: !!l.tornado, cover: !!l.cover });
      for (const [id, want] of [['parcels', l.parcels !== false], ['track', !!l.track]]) if ($(id).checked !== want) { $(id).checked = want; mark(id); }
    }
    // A picture from the menu or a card: { view, year, compare, sinks, tornado, cover, at, zoom, turn, home }.
    function pictureOf(d) {
      const i = d.year == null ? -1 : photos.findIndex((p) => p.label === String(d.year)), v = d.view && viewById(d.view);
      const there = v && (d.view === 'plants' ? !!infrared[photos[i < 0 ? index : i].year] : !!v.layer());
      return { index: i < 0 ? null : i, view: there ? d.view : 'photo', compare: d.compare, sinks: !!d.sinks, tornado: !!d.tornado, cover: !!d.cover };
    }
    function look(d, quick) {
      stop();
      host.popup(null);
      const p = pictureOf(d);
      put({ ...p, view: d.view || d.year != null ? p.view : view, compare: d.compare || null, sinks: d.sinks == null ? $('sinks').checked : p.sinks, tornado: d.tornado == null ? $('tornado').checked : p.tornado });
      if (d.at) { away(); host.fly(d.at, d.zoom, pad(), { animate: !calm && !quick, turn: d.turn || 0 }); }
      else if (d.home) { frame = FARM; home(quick); }
    }
    const chips = (box, list, pressed, choose) => {
      box.hidden = !list || list.length < 2;
      box.replaceChildren(...(list || []).map((p, k) => {
        const b = el('button', { type: 'button', textContent: p.label, onclick: () => { for (const o of box.children) o.setAttribute('aria-pressed', String(o === b)); choose(k); } });
        b.setAttribute('aria-pressed', String(k === pressed));
        return b;
      }));
    };

    // ---- Leaving for another page, and coming back ------------------------------------------------------------------
    // The other pages are told where the reader came from by a short name from a fixed list ("tour-4", "topic-fields", "tools"), never by an address.
    const who = () => (tour ? 'tour-' + (tour.step + 1) + (tour.pic ? '-' + tour.pic : '') : topic ? (topic.def ? 'topic-' + topic.id : 'tools') : '');
    const withFrom = (href) => {
      const [path, hash] = href.split('#'), w = /\.html(\?|$)/.test(path) && who(), q = [w && 'from=' + w, w && hilly && 'map=hills'].filter(Boolean).join('&');
      return path + (q ? (path.includes('?') ? '&' : '?') + q : '') + (hash ? '#' + hash : '');
    };
    function snapshot() {
      const c = host.center(), f = document.activeElement;
      return stamp({ detail: opened && !opened.stop && opened.detail ? opened.detail() : null, look: lookNow(), own: tour ? tour.before : null,
        at: awayFromMe(c) ? [+c.lat.toFixed(6), +c.lon.toFixed(6), +zoomOf(c).toFixed(3)] : null, overview: !!overview, menu: menuWish, scroll: $('controls').scrollTop, focus: f && f.id ? f.id : f && f.closest && f.closest('[id]') && /^(A|BUTTON|SUMMARY)$/.test(f.tagName) ? [f.closest('[id]').id, f.textContent.trim().slice(0, 80)] : null });
    }
    const save = () => { try { history.replaceState(snapshot(), ''); } catch (e) { /* nothing to come back to, then */ } };
    addEventListener('pagehide', save);
    function leaveFor(href) {
      save();
      location.href = withFrom(href);
    }
    // Every link in the menu to another page of the site says where it was followed from.
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('#controls a[href], .trip-links a[href]');
      if (!a || a.id === 'swap' || a.target || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const href = a.getAttribute('href');
      if (!/^[a-z0-9]+\.html/.test(href)) return;
      e.preventDefault();
      leaveFor(href);
    });

    // ---- What a button of the menu or of a card does (the actions are listed above topics() in content.js) -----------------------
    let fieldsData = null;
    const loadFields = (again) => need('fields', 'The field records', async () => {
      const [data] = await Promise.all([json('data/crops/crops.json'), window.FarmCrops || script('crops.js')]);
      return fieldsData = data;
    }, again);
    // The mapped field around a place, or null.
    async function fieldNear(place, again) {
      const data = await loadFields(again);
      if (!data) return null;
      const n = FarmCrops.fieldAt(data, place[0], place[1]);
      return n == null ? null : data.fields.features.find((f) => f.properties.field === n) || null;
    }
    let dropAt = 0;
    async function letDrop(where) {
      const mine = epoch;
      if (view !== 'water') { view = 'water'; refresh(); }
      if (!flow) { await kept.water; await null; }
      if (mine !== epoch || !flow || view !== 'water') return;
      const place = where === 'next' ? farm.drops[dropAt++ % farm.drops.length] : where;
      if (!sees(place)) { away(); host.fly(place, 16, pad(), { animate: false }); }
      drop(place[0], place[1]);
    }
    async function act(d) {
      const mine = epoch;
      host.popup(null);
      if (d.href) return leaveFor(d.href);
      if (d.file) { save(); location.href = d.file; return; }
      if (d.discovery) return leaveFor('traces.html#' + d.discovery);
      if (d.hills) {
        if (!hilly) { handOver(); save(); location.href = $('swap').href; return; }
        if (!host.hills.on) $('hills').click();
        return;
      }
      if (d.record || d.crops) {
        const f = await fieldNear(d.record || d.crops, () => act(d));
        if (mine !== epoch) return;
        if (d.record) return leaveFor('fields.html' + (f ? '?field=' + f.properties.field : ''));
        return openTool('crops', f ? { field: f.properties.field } : null);
      }
      if (d.pane) {                                         // the tools, from a topic: one more step, so the way back leads to that topic again
        const from = topic && topic.def ? topic : null;
        openTopic(d.pane, { from });
        return note(!!from);
      }
      if (d.tool) return openTool(d.tool, d.wish);
      if (d.deck) return cards(d.pick ? farm.facts.filter((c) => d.pick.includes(c.view)) : farm.facts, names.facts, false, { deck: 'facts', pick: d.pick || null });
      if (d.stories) return cards(farm.stories, names.storms, true, { deck: 'stories' });
      if (d.trip) return openTrip(d.trip === 'play');
      if (d.play) return play();
      if (d.key) { legendWish = true; show(); return $('legend-body').focus(); }
      if (d.drop) return letDrop(d.drop);
      // Anything else is a picture. A component of the topic's own makes way for it.
      if (opened && !opened.stop) shut({ all: true, stay: true });
      if (topic && topic.def) { words('topic-shown', ''); for (const b of $('topic-pics').children) b.setAttribute('aria-pressed', 'false'); }
      setPane();
      look(d);
      if (narrow() && !tour) { menuWish = false; setPanel(false); $('collapse').focus(); }
    }
    function reopen(d) {
      const o = { quiet: true, pushed: depth > 0 && !!(history.state && history.state.farm && history.state.detail) };
      if (!d || typeof d.id !== 'string') return;
      if (d.id === 'trip') { if (Number.isFinite(d.mile)) mile = d.mile; return openTrip(false, o); }
      if (d.id === 'deck') return d.deck === 'stories' ? cards(farm.stories, names.storms, true, { deck: 'stories' }, o, d.step | 0)
        : cards(Array.isArray(d.pick) ? farm.facts.filter((c) => d.pick.includes(c.view)) : farm.facts, names.facts, false, { deck: 'facts', pick: Array.isArray(d.pick) ? d.pick : null }, o, d.step | 0);
      if (tools.some((t) => t.id === d.id)) return openTool(d.id, d.wish && typeof d.wish === 'object' ? d.wish : null, { ...o, own: !!(topic && topic.def && topic.def.start.tool === d.id) });
    }

    // ---- The five topics, and "Map tools and prints" ---------------------------------------------------------------------
    let toolsFrom = null;
    function openTopic(id, o = {}) {
      toolsFrom = id === 'tools' && o.from ? o.from.id : null;
      $('tools-back').textContent = '\u2039 ' + (toolsFrom ? 'Back to ' + o.from.name : names.topics);
      epoch++;
      stop();
      host.popup(null);
      if (opened) shut({ all: true, stay: true });
      if (tour) dropTour();
      clearProps();
      nav = { topic: id };
      const def = farm.topics.find((t) => t.id === id) || null;
      topic = { id, name: def ? def.name : names.tools, def, pic: 0 };
      if (def) fillTopic();
      setPane();
      $('controls').scrollTop = 0;
      if (def && !o.keep) startTopic(def, o.quick);
      if (!o.still) $(def ? 'topic-name' : 'tools-name').focus({ preventScroll: true });
    }
    function fillTopic() {
      const d = topic.def, all = farm.topics, next = all[(all.indexOf(d) + 1) % all.length];
      $('topic-name').textContent = d.name;
      $('topic-question').textContent = d.question;
      $('topic-text').textContent = d.text;
      chips($('topic-pics'), d.pics, 0, (k) => { topic.pic = k; words('topic-shown', ''); if (opened && !opened.stop) shut({ all: true, stay: true }); setPane(); look({ sinks: false, ...d.pics[k] }); });
      $('topic-main').textContent = d.main.label;
      $('ride-toggle').hidden = !d.ride;
      $('topic-more-title').textContent = 'More in ' + d.name;
      $('topic-more').replaceChildren(...d.more.map((m) => {
        const inside = [el('b', { textContent: m.label }), m.hint && el('span', { textContent: m.hint })];
        return m.do.href || m.do.file ? el('a', { className: 'plain two', href: m.do.href || m.do.file }, ...inside) : el('button', { type: 'button', className: 'plain two', onclick: () => act(m.do) }, ...inside);
      }));
      $('topic-next').textContent = 'Next topic: ' + next.name + ' \u203a';
      $('topic-next').onclick = () => { openTopic(next.id); note(false); };
      words('topic-shown', '');
      $('ride-more').open = false;
      playWords();
      dressRide();
    }
    function startTopic(d, quick) {
      look({ sinks: false, tornado: false, ...d.start }, quick);
      if (d.start.ring) host.marker('spot', d.start.ring, 'spot-ring');
      if (d.start.tool) openTool(d.start.tool, null, { own: true, quiet: true });
      // The button names the field it opens, once the fields are known.
      if (d.main.do.crops) { const mine = epoch; fieldNear(d.main.do.crops).then((f) => { if (f && mine === epoch) $('topic-main').textContent = 'See Field ' + f.properties.field + ', year by year'; }); }
    }
    $('topic-list').replaceChildren(...farm.topics.map((t) => {
      const b = el('button', { type: 'button', className: 'topic-row', onclick: () => enter(() => openTopic(t.id)) }, el('b', { textContent: t.name }), el('span', { textContent: t.question }));
      b.dataset.topic = t.id;
      return b;
    }));
    $('tools-open').addEventListener('click', () => enter(() => openTopic('tools')));
    for (const id of ['all-topics', 'tools-back']) $(id).addEventListener('click', () => {
      const was = topic.id, to = id === 'tools-back' && toolsFrom;
      if (to && depth > 0 && history.state && history.state.farm && history.state.depth === depth) return retreat();      // back to the topic the tools were opened from
      if (to) { openTopic(to); return note(false); }
      goHome(); retreat(); rowOf(was).focus({ preventScroll: true });
    });
    $('topic-main').addEventListener('click', () => act(topic.def.main.do));
    $('detail-back').addEventListener('click', () => shut());

    // ---- The 2021 ride: off until it is asked for, under "Woods and trails" ------------------------------------------------------
    let rideFrom = null;
    function dressRide() {
      const on = ownRoute === null ? $('track').checked : ownRoute;
      $('ride-toggle').textContent = on ? names.rideOff : names.ride;
      $('ride-toggle').setAttribute('aria-pressed', String(on));
      $('ride-box').hidden = !on;
      if (on) $('ride-text').textContent = routeDrawn ? say.ride($('parcels').checked && !!marks.parcels) : kept.route ? say.rideLoading : say.noRide;
      for (const e of $('ride-box').querySelectorAll('.ride-acts, #ride-more')) e.hidden = !routeDrawn;       // nothing to replay until the line is there
    }
    async function setRide(on) {
      host.popup(null);
      stop();
      if (!on && trip) shut({ all: true });                     // its replay goes with the line
      ownRoute = null;
      if (on) rideFrom = { place: host.keep(), was: overview, size: innerWidth + 'x' + innerHeight };
      $('track').checked = on;
      dressRide();
      if (on) { frame = FARM; home(); }
      else if (rideFrom) {                                      // back to how "Woods and trails" was
        const r = rideFrom;
        rideFrom = null;
        if (r.was && (r.was === 'coming' || r.size !== innerWidth + 'x' + innerHeight)) home(); else { away(); r.place(); overview = r.was; }
      }
      await mark('track');
    }
    $('ride-toggle').addEventListener('click', () => setRide($('ride-box').hidden));
    $('ride-replay').addEventListener('click', () => openTrip(true));
    $('ride-hills').addEventListener('click', () => openTrip(false));

    // ---- The farm tour ---------------------------------------------------------------------------------------------------
    // tour is null, or { step, pic, before (the reader's own picture and lines), place, was, size, held (a detail is open over it), fieldWords }.
    function put(s) {
      if (s.index != null) index = s.index;
      view = s.view;
      const want = byId[s.compare] || null;
      if (want !== compareDef) { compareDef = want; split = s.split || 0.5; host.compare(want); }
      $('cover').checked = !!s.cover;
      for (const id of ['sinks', 'tornado']) if ($(id).checked !== !!s[id]) { $(id).checked = !!s[id]; mark(id); }
      refresh();
    }
    // Some stops speak of the property lines, so they show them, then put the reader's own choice back.
    let ownLines = null;
    function lendLines(want) {
      if (want === (ownLines !== null)) return;
      if (want) ownLines = $('parcels').checked;
      const to = want || ownLines;
      if (!want) ownLines = null;
      if ($('parcels').checked !== to) { $('parcels').checked = to; mark('parcels'); }
    }
    const tourThing = () => ({ card: true, stop: true, id: 'tour', element: $('tour'), close: dropTour });
    // Puts the tour away and the reader's own picture, lines and place back.
    function dropTour() {
      const t = tour;
      if (!t) return;
      tour = null;
      if (opened && opened.stop) { sizes.unobserve(opened.element); opened = null; }
      $('tour').hidden = true;
      $('tour').classList.remove('stops');
      host.popup(null);
      clearOffers();
      clearProps();
      lendRoute(false);
      lendLines(false);
      applyLook(t.before);
      frame = FARM;
      clearTimeout(arriving);
      // An overview is fitted again if it was still on its way or the window has changed; anything else goes back exactly.
      if (t.was && (t.was === 'coming' || t.size !== innerWidth + 'x' + innerHeight)) home(); else { away(); t.place(); overview = t.was; }
    }
    function endTour() {
      if (!tour) return;
      epoch++;
      if (opened && !opened.stop) shut({ all: true, stay: true });
      dropTour();
      goHome();
      retreat();
      $('tour-start').focus({ preventScroll: true });
    }
    function startTour(step = 0, pic = 0, o = {}) {
      epoch++;
      stop();
      host.popup(null);
      if (opened) shut({ all: true, stay: true });
      if (tour) dropTour();
      clearProps();
      topic = null;
      tour = { step, pic, before: o.before || lookNow(), place: host.keep(), was: overview, size: innerWidth + 'x' + innerHeight, held: false, fieldWords: '' };
      $('tour').hidden = false;
      take(tourThing());
      showStop(step, pic, o.quick, true);
      if (!o.still) $('tour-next').focus({ preventScroll: true });
    }
    function showStop(i, k = 0, quick, silent) {
      const c = farm.tour[i], t = tour, last = i === farm.tour.length - 1;
      t.moved = false;
      t.heldPlace = null;
      $('tour-next').onclick = () => (tour.step + 1 >= farm.tour.length ? endTour() : showStop(tour.step + 1));
      $('tour-back').onclick = () => { showStop(tour.step - 1); if (!tour.step) $('tour-next').focus(); };
      $('tour-picks').hidden = true;
      $('tour').setAttribute('aria-label', names.tour);
      t.step = i;
      t.pic = c.pics && c.pics[k] ? k : 0;
      t.fieldWords = '';
      nav = { tour: i + 1, pic: t.pic };
      epoch++;
      host.popup(null);
      clearOffers();
      clearProps();
      dress(c);
      $('tour').classList.add('stops');
      $('tour-kind').textContent = 'Farm tour';
      $('tour-count').textContent = 'Stop ' + (i + 1) + ' of ' + farm.tour.length;
      $('tour-back').disabled = i === 0;
      $('tour-next').textContent = last ? 'Done' : 'Next';
      const p = c.pics ? c.pics[t.pic] : {};
      chips($('tour-pics'), c.pics, t.pic, (n) => {
        t.pic = n;
        nav = { tour: i + 1, pic: n };
        host.popup(null);
        put(pictureOf({ ...c, ...c.pics[n] }));
        if (c.pics[n].drop) letDrop(c.pics[n].drop);
        note(false);
      });
      const acts = c.more.filter((m) => !(m.do.hills && hilly && host.hills.on));
      $('tour-acts').hidden = !acts.length;
      $('tour-acts').replaceChildren(...acts.map((m) => el('button', { type: 'button', textContent: m.label, onclick: () => act(m.do) })));
      lendLines(!!c.lines);
      lendRoute(!!c.route);
      put(pictureOf({ ...c, ...p }));
      if (c.ring) host.marker('spot', c.ring, 'spot-ring');
      measure();
      if (c.fieldAt) outline(c.fieldAt, quick);
      else if (c.at) { away(); host.fly(c.at, c.zoom, pad(), { animate: !calm && !quick, turn: c.turn || 0 }); }
      else { frame = FARM; home(quick); }
      if (c.sink) sinkSize(c.at, quick);
      if (p.drop) letDrop(p.drop);
      stopWords();
      if (!silent) note(false);
    }
    // The words of a stop say only what is on the map: no yellow line or dashed lines that did not arrive.
    function stopWords() {
      if (!tour || tour.held) return;
      const c = farm.tour[tour.step], lines = $('parcels').checked && !!marks.parcels;
      const text = c.route ? (routeDrawn ? say.ride(lines) : kept.route ? say.rideLoading : say.noRide) : c.text + (lines ? c.linesText : '') + (tour.fieldWords && ' ' + tour.fieldWords);
      if ($('tour-text').textContent !== text) $('tour-text').textContent = text;
    }
    // Outlines the mapped field around a place and says what its own record shows.
    async function outline(place, quick) {
      const mine = epoch;
      frame = FARM;
      const f = await fieldNear(place, () => tour && !tour.held && showStop(tour.step, tour.pic));
      if (mine !== epoch || !tour || tour.held) return;
      if (!f) { tour.fieldWords = fieldsData ? say.noField : say.fieldsDown; home(quick); return stopWords(); }
      host.draw('field', { type: 'FeatureCollection', features: [f] });
      fieldShown = true;
      tour.fieldWords = say.field(f.properties, fieldsData.years.map((y) => y.year));
      away();
      aim = f.properties.bounds;
      showBox(aim, quick);
      stopWords();
      show();
    }
    // Says the size of the mapped sinkhole nearest a place, once the map has arrived there.
    function sinkSize(place, quick) {
      const mine = epoch;
      setTimeout(async () => {
        const geo = marks.sinks || await need('sinks', FILES.sinks[1], () => json(FILES.sinks[0]));
        if (mine !== epoch || !tour || tour.held || !geo || !$('sinks').checked) return;
        const s = nearest(geo, place[0], place[1], 250);
        if (!s) return;
        const ring = s.geometry.type === 'Polygon' ? s.geometry.coordinates[0] : s.geometry.coordinates[0][0], [[south, west], [north, east]] = boxOf(ring.map(flip));
        tell([(south + north) / 2, (west + east) / 2], say.sinkhole(s.properties));
      }, quick || calm ? 300 : 1600);
    }
    $('tour-start').addEventListener('click', () => enter(() => startTour(0)));
    $('tour-close').addEventListener('click', () => (opened && opened.stop ? endTour() : shut()));

    // ---- The facts and the stories ------------------------------------------------------------------------------------------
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
    // The parts of a card that only a story has, and the parts only a stop of the tour has.
    function dress(c) {
      const story = !!c.title;
      $('tour').classList.toggle('story', story);
      $('tour').classList.remove('stops');
      $('tour-title').hidden = $('tour-more').hidden = $('tour-offers').hidden = !story;
      $('tour-pics').hidden = $('tour-acts').hidden = true;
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
    function cards(deck, title, menu, kind, o = {}, first = 0) {
      if (!deck.length) return;
      stop();
      // What the reader had on the map comes back afterward.
      const before = lookNow(), place = host.keep(), was = overview, size = innerWidth + 'x' + innerHeight;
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
        const [sw, ne] = whole(), middle = [(sw[0] + ne[0]) / 2, (sw[1] + ne[1]) / 2];
        frame = !c.place ? FARM : boxOf(document.body.classList.contains('low') ? [c.place, middle] : [sw, ne, c.place]);
        lendRoute(!!c.route);
        put({ ...c, index: at < 0 ? null : at, view: c.view && viewById(c.view).layer() ? c.view : 'photo' });
        if (c.at) { away(); host.fly(c.at, c.zoom, pad(), { animate: !calm, turn: c.turn || 0 }); } else home();
        syncOffers();
      };
      take({ card: true, id: 'deck', menu, element: $('tour'), detail: () => ({ id: 'deck', ...kind, step }), close() {
        $('tour').hidden = true;
        clearOffers();
        lendRoute(false);
        put(before);
        frame = FARM;
        clearTimeout(arriving);
        if (was && (was === 'coming' || size !== innerWidth + 'x' + innerHeight)) return home();
        away();
        place();
        overview = was;
      } }, o);
      // Stories are chosen by name; the facts run in order.
      $('tour-picks').hidden = !menu;
      $('tour-picks').replaceChildren(...(menu ? deck.map((c, i) => el('button', { type: 'button', onclick: () => go(i) }, el('b', { textContent: c.name }), el('span', { textContent: c.date }))) : []));
      $('tour-kind').textContent = title;
      $('tour').hidden = false;
      $('tour').setAttribute('aria-label', title);
      $('tour-next').onclick = () => go(step + 1);
      $('tour-back').onclick = () => { go(step - 1); if (!step) $('tour-next').focus(); };
      go(Math.min(Math.max(0, first), deck.length - 1));
      $('tour-next').focus({ preventScroll: true });
    }
    $('facts-start').addEventListener('click', () => act({ deck: 'facts' }));
    $('storms-start').addEventListener('click', () => act({ stories: true }));

    // ---- Hills along the ride, and its replay (profile.js) ------------------------------------------------------------
    let trip = null, mile = 0;
    async function openTrip(playNow, o = {}) {
      const mine = epoch;
      const data = await need('trip', 'The trip', async () => {
        const [got] = await Promise.all([json('data/profile.json'), window.FarmProfile || script('profile.js'), style('profile.css')]);
        return got;
      }, () => openTrip(playNow, o));
      if (!data || mine !== epoch) return;
      if (trip) { if (playNow) trip.play(); return; }
      stop();
      const panel = FarmProfile.create(document.body, data, {
        miles: mile,
        onMove(p) {
          if (!p.preview) mile = p.miles;
          host.marker('trip', [p.lat, p.lon], 'trip-marker');
          if (p.playing && p.follow) keepInView([p.lat, p.lon]);
        },
        onToggle(open) { if (!open && trip) setTimeout(() => { if (trip === panel) shut({ all: true }); }); },     // "Hide" puts the whole thing away; the menu brings it back at the same mile
      });
      const link = (text, page, hash) => {
        const a = el('a', { href: page, textContent: text });
        a.addEventListener('click', () => { a.href = page + hash + mile.toFixed(2); });
        return a;
      };
      panel.element.querySelector('.fp-body').append(el('p', { className: 'trip-links' }, 'See this place: ', link('mile by mile', 'ribbon.html', '#mile='), ' ', link('in 3D', '3d.html', '#fly=')));
      take({ id: 'trip', beside: true, element: panel.element, detail: () => ({ id: 'trip', mile: +mile.toFixed(2) }), close() { trip = null; lendRoute(false); host.marker('trip', null); panel.destroy(); } }, o);
      trip = panel;
      lendRoute(true);
      frame = FARM;
      home();
      panel.element.querySelector('.fp-main').focus({ preventScroll: true });
      if (playNow) panel.play();
    }
    $('trip').addEventListener('click', () => openTrip(false));
    // While playing, the map moves only as far as it must to keep the marker in the middle part of the open map.
    function keepInView(place) {
      const q = host.point(place), p = pad(), w = (innerWidth - p.left - p.right) / 4, h = (innerHeight - p.top - p.bottom) / 4;
      const past = (v, low, high) => (v < low ? v - low : v > high ? v - high : 0);
      const x = past(q.x, p.left + w, innerWidth - p.right - w), y = past(q.y, p.top + h, innerHeight - p.bottom - h);
      if (x || y) host.panBy(x, y);
    }

    // ---- Moving the map -----------------------------------------------------------------------------------------------
    // "Show entire farm", the opening and "Start over" all use one view: the closest that shows every parcel outline clear, by 12 px, of the
    // menu, the buttons, the Key, the credits and anything open along the bottom (fit.js). Nothing but the outlines decides it.
    function farmView() {
      return outlines && window.FarmFit ? FarmFit.frame(outlines, { width: innerWidth, height: innerHeight, gap: 13, keepOut: lying() }) : null;
    }
    // A box a component or a card wants seen (a field, say): as close as it can be shown clear of everything, with a little air around it.
    function showBox(box, quick) {
      const [[south, west], [north, east]] = box, tilted = host.hills && host.hills.on;
      const shape = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] } }] };
      const v = !tilted && window.FarmFit ? FarmFit.frame(shape, { width: innerWidth, height: innerHeight, gap: 28, keepOut: lying(), maxZoom: 18 }) : null;
      if (v && v.clear > 0) host.fly(v.center, v.zoom, ZERO, { animate: !calm && !quick, exact: true });
      else host.fit(box, pad(), { animate: !calm && !quick });
    }
    // Going to a place the reader, a card or a topic chose: from then on a resize leaves the map where it is.
    function away() {
      clearTimeout(refit);
      clearTimeout(arriving);
      refit = overview = aim = null;
    }
    function home(quick) {
      clearTimeout(refit);
      refit = aim = null;
      const tilted = host.hills && host.hills.on, v = frame === FARM && !tilted ? farmView() : null;
      if (v) host.fly(v.center, v.zoom, ZERO, { animate: !calm && !quick, exact: true });
      else {
        const p = pad();
        if (frame !== FARM) {                             // a marker on the edge needs room around it, and none of the legend over it
          p.left += 30;
          const key = $('legend').getBoundingClientRect();
          if (document.body.classList.contains('low')) p.top = Math.max(p.top, Math.round(key.bottom) + 26);
        }
        host.fit(frame === FARM ? whole() : frame, p, { animate: !calm && !quick, level: true });
      }
      if (frame === FARM && outlines) fitted = true;
      overview = 'coming';
      clearTimeout(arriving);
      arriving = setTimeout(() => { overview = host.center(); }, quick || calm ? 60 : 2300);      // once the map has arrived (a flight takes 1.8 s)
    }
    // A turned or resized screen, or a menu that changed size, shows the whole farm again if it did before; a place the reader moved to stays as it is.
    function atOverview() {
      if (!overview || overview === 'coming') return !!overview;
      const c = host.center();
      return Math.abs(Math.log(c.scale / overview.scale)) < 0.05 && distance({ type: 'Point', coordinates: [c.lon, c.lat] }, overview.lat, overview.lon) < 20 * c.scale;
    }
    let touched = false;
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(type, () => { touched = true; }, { capture: true, passive: true, once: true });
    // A slider answers a touch at once, so a finger that only lands on one while scrolling the menu would change it. Its answer is held
    // back until the finger shows which way it is going: along the slider moves it, across it (or a scroll the browser takes over) does not.
    let held = null;
    const relay = (input) => { for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true })); };
    addEventListener('touchstart', (e) => {
      const r = e.touches.length === 1 && e.target.closest && e.target.closest('input[type=range]');
      held = r ? { input: r, value: r.value, x: e.touches[0].clientX, y: e.touches[0].clientY, way: null, waits: false } : null;
    }, { capture: true, passive: true });
    addEventListener('touchmove', (e) => {
      if (!held || held.way) return;
      const dx = Math.abs(e.touches[0].clientX - held.x), dy = Math.abs(e.touches[0].clientY - held.y);
      if (dx < 6 && dy < 6) return;
      held.way = dx >= dy ? 'along' : 'across';
      if (held.way === 'across') held.input.value = held.value;
      else if (held.waits) { const h = held; h.waits = false; relay(h.input); }
    }, { capture: true, passive: true });
    for (const type of ['touchend', 'touchcancel']) addEventListener(type, () => {
      const h = held;
      held = null;
      if (!h) return;
      if (h.way === 'across' || (type === 'touchcancel' && !h.way)) h.input.value = h.value;
      else if (h.waits) relay(h.input);                          // a tap on the slider, or a drag along it
    }, { capture: true, passive: true });
    for (const type of ['input', 'change']) addEventListener(type, (e) => {
      if (!held || e.target !== held.input || !e.isTrusted || held.way === 'along') return;
      e.stopImmediatePropagation();
      if (held.way === 'across') held.input.value = held.value; else held.waits = true;
    }, true);
    again = (now) => {
      if (!started) return;
      if (aim) { clearTimeout(refit); refit = setTimeout(() => { refit = null; if (aim) showBox(aim); }, 300); return; }
      if (!refit && !atOverview()) return;
      clearTimeout(refit);
      if (now || !touched) return home(true);              // nothing moves by itself while the page is still settling
      refit = setTimeout(() => { refit = null; home(); }, 300);
    };
    const moved = () => { aim = null; if (tour) tour.moved = true; if (overview === 'coming') { clearTimeout(arriving); overview = null; } };
    for (const id of ['map', 'zoom-in', 'zoom-out']) for (const type of ['pointerdown', 'wheel']) $(id).addEventListener(type, moved, { passive: true });
    addEventListener('resize', () => again());
    // "Show entire farm" only moves the map: the picture, a comparison and every switch stay as they are.
    $('entire').addEventListener('click', () => { host.popup(null); frame = FARM; home(); });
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

    // ---- Start over ---------------------------------------------------------------------------------------------------------
    // Everything as the map first opens: the 2023 photo, the whole farm, property lines on, the ride off, the menu at the start.
    // Whatever was playing, following, comparing or still loading is stopped, and an answer that arrives late opens nothing (epoch).
    function reset() {
      if (hilly) { location.href = './'; return; }              // the start is the flat map
      epoch++;
      stop();
      host.popup(null);
      trouble(null);
      applying = true;
      try {
        if (opened) shut({ all: true, stay: true });
        if (tour) dropTour();
        setHere(false, '');
        rideFrom = null;
        ownRoute = ownLines = null;
        clearOffers();
        clearProps();
        drops = [];
        host.draw('drops', null);
        nav = topic = null;
        split = 0.5;
        put({ index: i2023, view: 'photo', compare: null, sinks: false, tornado: false, cover: false });
        for (const [id, want] of [['parcels', true], ['track', false]]) { $(id).checked = want; mark(id); }
        for (const d of $('controls').querySelectorAll('details')) d.open = false;
        setMore(false);
        legendWish = null;
        menuWish = !narrow() && innerHeight > 520;
        setPane();
        $('controls').scrollTop = 0;
        frame = FARM;
        measure();
        home(true);
        show();
      } finally { applying = false; }
      try { history.replaceState(stamp(), '', location.pathname + location.search); } catch (e) { /* no history to tidy */ }
      document.querySelector('#panel h1').focus({ preventScroll: true });
      announce('Back at the start. The whole farm, in the 2023 photo.');
    }
    $('reset').addEventListener('click', reset);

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
      const mine = epoch;
      watch = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
        located = true;
        lastFix = [coords.latitude, coords.longitude];
        fix = { at: [coords.latitude, coords.longitude], accuracy: coords.accuracy, when: Math.min(Date.now(), timestamp || Date.now()) };
        tellHere();
        if (found || !inBox(limit, fix.at) || mine !== epoch) return;
        found = true;
        away();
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
      edge();
      if (!special) { host.compare(compareDef); return refresh(); }
      host.picture(left);
      host.compare(right || null);
      host.maxZoom(Math.max(16, ...special.map((d) => d.maxZoom)) + 2);
      extras();
      show();
    }
    // The photo ends in a straight edge that could be taken for one more property line, so its last stretch fades into the map around it.
    let edgeUrl = null;
    function edge() {
      if (edgeUrl === null) {
        try {
          const [[s, w], [n, e]] = bounds, size = 512, band = Math.max(8, Math.round(size * 170 / (111320 * (n - s)))), c = el('canvas', { width: size, height: size }), g = c.getContext('2d');
          for (let i = 0; i < band; i++) {
            g.clearRect(i, i, size - 2 * i, size - 2 * i);
            g.fillStyle = 'rgba(27, 31, 29, ' + (0.45 * (1 - i / band) ** 1.5).toFixed(3) + ')';
            g.fillRect(i, i, size - 2 * i, size - 2 * i);
          }
          g.clearRect(band, band, size - 2 * band, size - 2 * band);
          edgeUrl = c.toDataURL('image/png');
        } catch (e) { edgeUrl = ''; }
      }
      host.image('edge', edgeUrl && !special ? { url: edgeUrl, bounds, opacity: 1 } : null);
    }
    async function openTool(id, wish, o = {}) {
      const tool = tools.find((t) => t.id === id), mine = epoch;
      const ready = await need('tool-' + id, tool.label, async () => { await Promise.all([...(tool.styles || []).map(style), ...(tool.scripts || []).map(script)]); return true; }, () => openTool(id, wish, o));
      if (!ready || mine !== epoch) return;
      if (opened && opened.tool === id) { if (wish && opened.wish) opened.wish(wish); return; }
      stop();
      const lost = () => mine !== epoch;
      const stage = {
        root: document.body, calm, swipe, trouble, say: announce, popup: (place, html) => (place ? tell(place, html) : host.popup(null)),
        home: () => { frame = FARM; home(); }, from: who(), hills: hilly,
        image: (name, spec) => host.image(id + '-' + name, spec), marker: (place) => host.marker(id, place, 'trip-marker'),
        fit: (area) => { away(); aim = area; showBox(area); }, fly: (place, zoom) => { away(); host.fly(place, zoom, pad(), { animate: !calm }); },
        onTap(fn) { claim = fn; return () => { if (claim === fn) claim = null; }; },
        shared: farm.legend, legend(sections) { ownLegend = sections; show(); }, title(text) { ownTitle = text || null; show(); }, credit: host.credit,
        done: () => { if (opened && opened.tool === id) shut(); },
        // A component with two levels (all the fields, one field) says which it is at, so the menu and the browser's Back follow.
        level(deep) {
          const t = opened && opened.tool === id ? opened : null;
          if (!t || t.deep === !!deep) return;
          t.deep = !!deep;
          if (!t.own) return;
          setPane();
          if (deep) note(true, { detail: t.detail() }); else retreat();
        },
      };
      try {
        const made = await tool.open(stage, wish || null);
        if (lost()) { claim = ownLegend = ownTitle = null; made.close(); host.marker(id, null); if (special) swipe(null); return show(); }
        take({ id, tool: id, own: !!o.own, topic: topic && topic.id, deep: !!(wish && wish.field), element: made.element, wish: made.wish, up: made.up,
          detail: () => ({ id, wish: made.position ? made.position() : null }),
          close() { claim = null; host.marker(id, null); made.close(); } }, o);
        show();
        if (!(wish && wish.field)) { frame = FARM; home(); }
      } catch (e) {
        console.warn(e);
        claim = ownLegend = ownTitle = null;
        if (special) swipe(null);
        if (!lost()) trouble(say.didNotLoad(tool.label), () => openTool(id, wish, o));
        if (o.own && topic && topic.def && topic.def.failed) words('topic-shown', topic.def.failed);
      }
    }
    addToolButton = (tool) => {
      const b = el('button', { type: 'button', className: { trails: 'plain', years: 'link', soil: 'extra' }[tool.group], textContent: tool.label });
      const soil = tool.group === 'soil' && $('view-list').querySelector('[data-id=soil]');
      if (soil) soil.after(b); else $(tool.group === 'soil' ? 'more-views' : tool.group + '-tools').append(b);
      b.addEventListener('click', () => openTool(tool.id));
    };
    tools.forEach(addToolButton);

    // ---- Go ------------------------------------------------------------------------------------------------------------------------
    const sizes = new ResizeObserver(measure);
    sizes.observe($('panel'));
    sizes.observe($('messages'));
    for (const id of ['legend', 'dock']) sizes.observe($(id));
    if (corner()) sizes.observe(corner());
    addEventListener('resize', measure);
    // What the other map handed over in the address: the view and year (above), the lines, the ride and the place.
    $('parcels').checked = from.get('parcels') !== '0';
    $('track').checked = from.has('route');
    refresh();
    edge();
    setPane();
    measure();
    mark('parcels');
    if ($('track').checked) mark('track');
    const at = (from.get('at') || '').split(',').map(Number), given = at.length === 3 && at.every(Number.isFinite) && inBox(limit, at);
    started = true;
    if (given) { away(); host.fly(at.slice(0, 2), at[2], ZERO, { animate: false, exact: true }); } else home(true);
    // The stop or topic the address names, and what the browser kept from the last time this entry was on screen.
    const to = wanted(), st = history.state && history.state.farm === 1 && sameNav(history.state.nav, to) ? history.state : null;
    depth = st ? st.depth | 0 : 0;
    applying = true;
    try {
      if (st && typeof st.menu === 'boolean') menuWish = st.menu;
      if (st && !to) applyLook(st.look);
      if (to && to.tour) startTour(to.tour - 1, to.pic, { quick: true, still: !!st, before: st && st.own ? { ...lookNow(), ...st.own } : null });
      else if (to) {
        const keep = !!st || from.has('view') || given;
        openTopic(to.topic, { keep, quick: true, still: !!st });
        if (keep && topic.def && topic.def.start.tool && !(st && st.detail)) openTool(topic.def.start.tool, null, { own: true, quiet: true });
      }
      else setPane();
      if (st) {
        if (to && !to.tour) applyLook(st.look);
        if (st.detail) reopen(st.detail);
        if (st.overview) home(true);
        else if (Array.isArray(st.at) && st.at.length === 3 && st.at.every(Number.isFinite) && inBox(limit, st.at)) { away(); host.fly(st.at.slice(0, 2), st.at[2], ZERO, { animate: false, exact: true }); }
        $('controls').scrollTop = +st.scroll || 0;
        const box = Array.isArray(st.focus) && document.getElementById(String(st.focus[0]));
        let f = typeof st.focus === 'string' ? document.getElementById(st.focus) : box ? [...box.querySelectorAll('a, button, summary')].find((e) => e.textContent.trim().slice(0, 80) === st.focus[1]) : null;
        if (f && !f.getClientRects().length && f.closest('details:not([open])')) f.closest('details').open = true;
        // A button that shows only once the ride is drawn gets the focus when it is there, unless the reader has gone elsewhere meanwhile.
        const late = f && !f.getClientRects().length && !tour ? f : null, mine = epoch;
        if (late) for (let i = 1; i <= 16; i++) setTimeout(() => { if (mine === epoch && (document.activeElement === document.body || !document.activeElement) && late.getClientRects().length) late.focus({ preventScroll: true }); }, i * 250);
        if (!(f && f.getClientRects().length)) f = tour && !tour.held ? $('tour-next') : null;
        if (f && f.getClientRects().length) f.focus({ preventScroll: true });
      } else if (to && to.topic === 'fields' && /^[a-z0-9-]{1,60}$/.test(from.get('near') || '')) nearby(from.get('near'));
    } finally { applying = false; }
    try { history.replaceState(st || stamp(), ''); } catch (e) { /* no history */ }
    // "Fields and soil" opened from a discovery: the field that discovery lies in, when it lies in exactly one.
    async function nearby(id) {
      const mine = epoch, found = await need('traces', 'The discoveries', () => json('data/traces.json'));
      const d = found && (found.discoveries || []).find((x) => x.id === id);
      if (!d || mine !== epoch) return;
      const f = await fieldNear([d.lat, d.lon]);
      if (f && mine === epoch) openTool('crops', { field: f.properties.field }, { own: true, quiet: true });
    }
    // One group of the menu open at a time.
    const groups = [...$('groups').children];
    for (const d of groups) d.addEventListener('toggle', () => { if (d.open) for (const o of groups) if (o !== d) o.open = false; });

    if (window.farmReady) farmReady();
    window.farmMap = host;             // for trying things from the browser's console, and for tests
  }

  function addTool(tool) { tools.push(tool); if (addToolButton) addToolButton(tool); }
  window.FarmUI = { start, addTool };

  // Satellite pictures (satellite.js): one picture at a time in place of the aerial photo, under the lines and marks.
  addTool({
    id: 'satellite', group: 'years', label: names.satellite, scripts: ['satellite.js'], styles: ['satellite.css'],
    async open(stage, wish) {
      const meta = await json('data/satellite/satellite.json'), pictures = {};
      for (const s of meta.scenes) if (!s.file.includes('?')) s.file += V;
      stage.legend([stage.shared.satellite]);
      stage.credit(meta.credit);
      const years = FarmSatellite.create(stage.root, meta, {
        onShow(p) { stage.swipe(pictures[p.url] = pictures[p.url] || { id: 'satellite-' + p.date, label: p.label, image: p.url, bounds: p.bounds, maxZoom: 15 }); },
        onClose: stage.done,
      });
      const go = (w) => (w && typeof w.date === 'string' && years.show(w.date)) || years.open();
      go(wish);
      return { element: stage.root.querySelector('.fs'), wish: go, position: () => { const p = years.position(); return p ? { date: p.date } : null; }, close() { years.close(); years.destroy(); } };
    },
  });
  // Crop history (crops.js): the fields colored by the crop the USDA's yearly maps show, drawn over the photo.
  addTool({
    id: 'crops', group: 'soil', label: names.crops, scripts: ['crops.js'], styles: ['crops.css'],
    async open(stage, wish) {
      const data = await json('data/crops/crops.json');
      const sure = (w) => (w && typeof w === 'object' ? { field: Number.isInteger(w.field) ? w.field : undefined, year: Number.isInteger(w.year) ? w.year : undefined } : {});
      let fitted = null;
      const crops = FarmCrops.create(stage.root, data, {
        version: V, calm: stage.calm, from: stage.from, hills: stage.hills,
        onShow(s) { stage.image('fields', s.picture || null); stage.legend(s.legend); stage.title(s.picture ? s.title : null); },
        // Told again for the same field when a tablet is turned: the map already fits it again if the reader left it there, and stays put if they moved.
        onSelect(field, area) { const same = area && field === fitted; fitted = field || null; if (same) return; if (area) stage.fit(area); else stage.home(); stage.level(!!field); },
        onClose: stage.done, onAskClose: stage.done,
      });
      stage.credit(data.credit);
      stage.onTap((lat, lon) => { crops.tap(lat, lon); return true; });
      crops.open(sure(wish));
      return { element: crops.element, wish: (w) => {
        const q = sure(w), more = crops.element.querySelector('.fk-more');
        if (q.field) { crops.select(q.field); const t = crops.element.querySelector('.fk-title'); if (t) t.focus({ preventScroll: true }); }
        else if (w && w.whole && more) { if (more.getAttribute('aria-expanded') !== 'true') more.click(); more.focus({ preventScroll: true }); }       // the acres of each crop over the whole farm
      }, position: () => crops.position(),
        up() { if (!crops.position().field) return false; crops.select(null); return true; },
        close() { stage.image('fields', null); crops.close(); crops.destroy(); } };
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
