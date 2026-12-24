// Every word and place the pages share: names, view notes, legends, the tour, the fact cards, what a tap says, cautions and credits.
// Loaded by index.html and maplibre.html (through ui.js) and by 3d.html, poster.html and ribbon.html.
//
//   const farm = await FarmContent.load(meta);     meta is tiles/layers.json, a promise of it, or null
//   farm.stats      the numbers in data/stats.json (made by tools/stats.py), or {} when it did not load
//   farm.pictures   { byId, photos, infrared, trails } sorted out of meta, with the live spring photo added; null without meta
//   farm.views      [{ id, label, group, first, pick(pictures, index), note(layer) }]; "first" ones show without "More"
//   farm.tour, farm.facts   cards: { text, view, year, compare, sinks, tornado, cover, at, zoom, turn }; a stop of the tour has more (see tourCards)
//   farm.stories    "Storms and floods": cards that also have { name, date, title, offers, details, links, place } (see stories() below)
//   farm.legend     what the colors and lines mean, by view id and by the id of what is drawn on top (format above "Legends")
//   farm.say        what a tap, a label or a message says
//   farm.loose      how well a picture lines up, by layer id, from accuracyNote or accuracyFeet in tiles/layers.json
//   farm.whole      the box around every parcel outline, from data/stats.json (farm.box), or null. The maps open on the outlines themselves (fit.js);
//                   the recorded ride plays no part in either
//   farm.topics     the five topics of the menu (see topics() below)
//   farm.credit, farm.about   the credit line on the map, and the paragraphs under "About these pictures"
//   FarmContent.names, FarmContent.credits   what things are called on every page, and each page's credit line
//
// Places are [lat, lon] and zooms are Leaflet's; MapLibre turns the pair round and takes one off the zoom.
// Calculated numbers are never typed here: they come from farm.stats. A card that needs a missing number is left out.
(function (root) {
  'use strict';
  const V = new URL(document.currentScript.src).search;       // the page's version, for the data (see CLAUDE.md)
  const whole = (n) => Math.round(n).toLocaleString('en-US');
  // Fails, and so drops the card that asked, when a number is missing.
  const need = (n) => { if (typeof n !== 'number' || !isFinite(n)) throw new Error('number missing'); return n; };
  const WOODS = [43.2478, -91.6702], SINKS = [43.2492, -91.6700], MIDDLE = [43.2437, -91.6671];
  const FARMSTEAD = [43.252732, -91.660432], CURVE = [43.239358, -91.678806];      // two of the discoveries in data/traces.json (terrace-farmstead, curved-road)

  const TORNADO_TIME = 'about 7:10 in the evening';          // 1810 CST in NOAA's Storm Data, July 1987, page 41

  // A full date, or just the month when the two halves of the farm were photographed on different days.
  const longDate = (iso) => (iso.length === 7
    ? 'in ' + new Date(iso + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long' })
    : 'on ' + new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }));

  // What things are called, the same on every page.
  const names = {
    entire: 'Show entire farm', here: 'Show where I am', back: 'Back to the map',
    hills: 'See the hills in 3D', flat: 'Back to the flat map', model: '3D model with trees',
    trip: 'Hills along the ride', ribbon: 'The ride, mile by mile', fly: 'Fly along the ride in 3D',
    traces: 'Traces of the Past', facts: 'Facts about this land', tour: 'Take the farm tour', storms: 'Storms and floods',
    satellite: 'Satellite pictures', change: 'Where woods changed', crops: 'Crop history',
    poster: 'Wall poster of the 2021 ride', ribbonPdf: 'Trail guide: the 2021 ride, mile by mile (PDF, 25 pages)', guidePdf: 'Guide to Traces of the Past (PDF)', gpx: 'Download GPS track (GPX)',
    ride: 'Show 2021 ride', rideOff: 'Hide 2021 ride', replay: 'Replay the ride', reset: 'Start over', tools: 'Map tools and prints', topics: 'All topics',
  };
  // The five topics of the menu, in order. The rest of each one is in topics() below.
  const TOPICS = [['photos', 'Photos over time'], ['fields', 'Fields and soil'], ['woods', 'Woods and trails'], ['water', 'Hills and water'], ['history', 'Maps and history']];

  // ---- The way back from another page -------------------------------------------
  // A page opened from the tour or from a topic is asked for with "?from=tour-4" or "?from=topic-fields" (and "&map=hills" from the map with hills).
  // That is a short name from the list below, never an address: anything else is ignored and the page keeps its own "Back to the map".
  //   FarmContent.origin()        { from, map, href, label } or null
  //   FarmContent.backLink(a)     points the link at the way back and words it; gives the same, or null when there is none
  //   FarmContent.carry(href)     the address of another page with the same "from" passed on
  function origin(search) {
    const q = new URLSearchParams(search == null ? location.search : search), from = q.get('from') || '', hills = q.get('map') === 'hills';
    const page = hills ? 'maplibre.html' : './', made = (hash, label) => ({ from, map: hills ? 'hills' : '', href: page + '#' + hash, label });
    const stop = /^tour-([1-9])(?:-([0-9]))?$/.exec(from), topic = /^topic-([a-z]+)$/.exec(from);
    if (stop) return made('tour=' + stop[1] + (stop[2] ? '&pic=' + stop[2] : ''), 'Back to the tour');
    const named = topic && TOPICS.find(([id]) => id === topic[1]);
    if (named) return made('topic=' + named[0], 'Back to ' + named[1]);
    return from === 'tools' ? made('topic=tools', 'Back to ' + names.tools) : null;
  }
  const carry = (href, search) => {
    const o = origin(search);
    if (!o) return href;
    const [path, hash] = href.split('#');
    return path + (path.includes('?') ? '&' : '?') + 'from=' + o.from + (o.map ? '&map=' + o.map : '') + (hash == null ? '' : '#' + hash);
  };
  // How many steps this page has added to the browser's history since it opened (its own #... addresses), so that
  // the way back can be the browser's own Back, which puts the map exactly as it was left.
  let depth = 0;
  const cameFromMap = () => {
    try {
      const was = new URL(document.referrer), folder = (p) => p.slice(0, p.lastIndexOf('/') + 1);
      return history.length > 1 && was.origin === location.origin && folder(was.pathname) === folder(location.pathname) && /\/(index\.html|maplibre\.html)?$/.test(was.pathname);
    } catch (e) { return false; }
  };
  function backLink(a, search) {
    const o = origin(search);
    if (!o || !a) return null;
    a.href = o.href;
    a.textContent = '\u2190 ' + o.label;
    const state = () => (history.state && typeof history.state === 'object' ? history.state : {});
    const note = () => {
      if (state().farmDepth == null) { try { history.replaceState({ ...state(), farmDepth: depth + 1 }, ''); } catch (e) { /* the link still works */ } }
      depth = state().farmDepth == null ? depth : state().farmDepth;
    };
    try { history.replaceState({ ...state(), farmDepth: state().farmDepth || 0 }, ''); depth = state().farmDepth; } catch (e) { /* the link still works */ }
    addEventListener('hashchange', note);
    addEventListener('popstate', note);
    const direct = cameFromMap();
    a.addEventListener('click', (e) => {
      if (!direct || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      history.go(-(depth + 1));
    });
    return o;
  }
  const LASER = 'Laser survey: USGS, State of Iowa';
  const credits = {
    map: 'Photos: USDA, Iowa DNR \u00b7 Maps: USGS \u00b7 ' + LASER,
    model: 'Photos: USDA \u00b7 ' + LASER + ', April 2020 \u00b7 2021 ride: GPS in a side-by-side, June 13, 2021',
    ribbon: 'Photo: USDA, August 30, 2023 \u00b7 ' + LASER + ', April 2020 \u00b7 2021 ride: GPS in a side-by-side, June 13, 2021',
  };

  // THE SPRING PHOTO. To take it off the site, set OFFER_SPRING to false. If Esri gives a key, put it in SPRING_KEY.
  const OFFER_SPRING = true, SPRING_KEY = '';
  // A sharp early-spring photo, loaded from Esri's map service as it is viewed: its license does not allow keeping a copy here.
  // Pinned to Esri's World Imagery release of December 17, 2026 (Wayback 12718), so the picture cannot change under us.
  const SPRING = { id: 'esri_spring', label: 'Spring 2022', kind: 'live', year: 2022, minZoom: 11, maxZoom: 19,
    url: 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/12718/{z}/{y}/{x}' + (SPRING_KEY && '?token=' + SPRING_KEY),
    credit: 'Spring photo: Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' };

  function pictures(meta) {
    if (!meta || !meta.layers.length) return null;
    const layers = OFFER_SPRING ? [...meta.layers, SPRING] : meta.layers;
    // Tiles that were remade under the same names are asked for by version, so no browser mixes old ones in. The measured layers were all remade.
    for (const l of meta.layers) l.query = l.rev ? '?v=' + l.rev : l.accuracyNote ? V : '';
    const byId = Object.fromEntries(layers.map((l) => [l.id, l]));
    return { byId, trails: byId.lidar_trails_50cm || byId.lidar_trails,
      photos: layers.filter((l) => l.kind === 'nc' || l.kind === 'bw').sort((a, b) => a.year - b.year),
      infrared: Object.fromEntries(layers.filter((l) => l.kind === 'cir').map((l) => [l.year, l])) };
  }

  // How well the older pictures line up, as measured for each layer (tiles/layers.json).
  function cautions(meta) {
    const loose = {};
    for (const l of (meta && meta.layers) || []) {
      if (l.accuracyNote) loose[l.id] = l.accuracyNote;
      else if (l.accuracyFeet) loose[l.id] = 'Places in the ' + l.label + ' picture can sit up to about ' + whole(l.accuracyFeet) + ' feet off.';
    }
    return loose;
  }

  // ---- What to show ------------------------------------------------------
  // County-wide ranges from the Iowa DNR's own description of each mosaic, not dates for this farm.
  const FLOWN = {
    photo_1930s: 'The county\u2019s photos for this set were flown between 1936 and 1941.',
    photo_1960s: 'The county\u2019s photos for this set were flown between June 27 and August 7, 1964.',
    photo_1970s: 'The county\u2019s photos for this set were flown between July 24 and 31, 1971.',
  };
  // In place of the data's own note, which is in the words of the archive.
  const DATED = { naip_2005_nc: 'USDA\u2019s own records disagree about the day. One says July 13; another says July 10. The western edge is from July 10.' };
  const REMARKS = {
    naip_2004_nc: 'A softer picture than later years.',
    naip_2007_nc: 'The small white patch is a cloud, and the color changes where separate photos were joined.',
    naip_2019_nc: 'The dark patches are cloud shadows.',
  };
  function photoNote(d) {
    if (d.id === 'topo_1975') return 'A photo map printed by the U.S. Geological Survey from photos taken on September 26, 1975. It is coarser than the other photos because it was printed in dots, but its date is exact.';
    if (d.kind === 'bw') return 'Black-and-white photo from the ' + d.label + '.' + (FLOWN[d.id] ? ' ' + FLOWN[d.id] : '');
    // Two photos were not taken on one certain day; the legend tells the rest (flownNote in tiles/layers.json).
    const when = d.flown && longDate(d.flown);
    return (d.id === 'naip_2005_nc' ? 'July 2005.' : d.id === 'naip_2007_nc' ? 'Mostly ' + when.slice(3) + '. West edge September 4.' : when ? 'Photo taken ' + when + '.' : 'Photo from the summer of ' + d.year + '.')
      + (d.maxZoom >= 18 ? ' This is the sharpest of the summer photos.' : '') + (REMARKS[d.id] ? ' ' + REMARKS[d.id] : '');
  }
  const one = (id) => (p) => p.byId[id];
  const views = [
    { id: 'photo', label: 'Aerial photo', group: 'air', first: true, pick: (p, i) => p.photos[i], note: photoNote },
    { id: 'plants', label: 'Plant health', group: 'air', pick: (p, i) => p.infrared[p.photos[i].year],
      note: (d) => 'The same ' + d.year + ' photo in infrared. Healthy, growing plants show bright red. Roads and bare fields show pale gray or tan, and water shows dark.' },
    { id: 'trails', label: 'Hidden trails', group: 'ground', first: true, pick: (p) => p.trails,
      note: () => 'The ground under the trees, measured by laser. Red is steep. On a steep hillside a trail or old road shows as a pale thread. On gentler ground a worn lane shows as a thin dark line, and so does a ditch or washout.' },
    { id: 'spring', label: 'Spring, no leaves', group: 'air', pick: one('esri_spring'),
      note: () => 'A color photo taken in early spring, before the leaves came out, and the sharpest picture here. Lanes and paths show through the bare woods. Esri lists it as taken March 20, 2022. It comes from Esri\u2019s map service, so it needs an internet connection.' },
    { id: 'ground', label: 'Bare ground', group: 'ground', first: true, pick: one('lidar_ground'),
      note: () => 'The shape of the land with every tree and building removed. Look for terraces, gullies, sinkholes and old field edges.' },
    { id: 'canopy', label: 'Tree height', group: 'ground', pick: one('lidar_canopy'),
      note: () => 'How tall the trees and buildings stood in April 2020. Pale green is about 6 feet; the darker the green, the taller the trees.' },
    { id: 'surface', label: 'Treetops and roofs', group: 'ground', pick: one('lidar_surface'),
      note: () => 'The top of everything: every treetop, roof and fencerow, as if the farm were carved in stone.' },
    { id: 'water', label: 'Follow the water', group: 'land', first: true, pick: one('lidar_ground'),
      note: () => 'Tap anywhere to let a drop of rain go and see which way the shape of the land would send it. The blue threads are where water would gather. This is worked out from the ground\u2019s shape, not from watching real water, which also soaks in and runs through culverts, tile lines and openings underground.' },
    { id: 'soil', label: 'Soil colors', group: 'land', pick: one('soil_colour'),
      note: () => 'Each kind of soil is painted in its own typical color, as it looks about 20 inches down. Tap any spot for the soil\u2019s name and its corn rating. The colors are from the USDA\u2019s description of each soil, not from samples dug here.' },
    { id: 'survey', label: 'The surveyors\u2019 map', group: 'maps', pick: one('glo_survey'),
      note: () => 'The first United States survey of this land, on plats dated 1848. People had lived in this country for thousands of years by then. The ink lines are the surveyors\u2019 own: section lines, creeks and the acres in each piece. The tree and grass marks were added here to show the cover they wrote down: woods and thinly wooded ground on the farm, open prairie just beyond it to the east and southeast. They are not single trees.' },
    { id: 'map1981', label: '1981 map', group: 'maps', pick: one('topo_1981'),
      note: () => 'The U.S. Geological Survey map of 1981, drawn from air photos taken in 1975 and checked on the ground in 1977. Green is woodland, brown lines are heights in feet, and small squares are buildings.' },
    { id: 'map1906', label: '1906 map', group: 'maps', pick: one('topo_1906'),
      note: () => 'Printed in 1906 from a survey made in 1901 to 1903. Black squares are buildings that stood then, and dashed double lines are rougher roads. It is a small-scale map, so places can be off by 100 feet or more. In places the 2021 ride follows a road that was already there.' },
  ];

  // ---- Legends --------------------------------------------------------------
  // By view id, then by the id of what is drawn on top. Each: { title, how, keys, open }. "how" is one or two sentences;
  // open: true starts it open on a wide screen, for pictures that mean nothing without it.
  // A key is { text, and one of
  //   fill: color, pattern: 'lines' | 'dots' | 'cross'     an area; the pattern is drawn on the map too
  //   ramp: [colors]                                       a scale, low to high
  //   line: color, width, dash: '5 4', on: color           a line, with an edge color under it
  //   ring: color, dash                                    a circle
  //   dot: color }                                         a filled spot
  // To add a view, add its id here; a component can also hand sections in this form straight to the legend (see ui.js).
  const COVER = {        // which national classes share a key, and the pattern that tells them apart without color
    82: 'lines', 81: 'dots', 71: 'dots', 41: '', 42: '', 43: '', 21: 'cross', 22: 'cross', 23: 'cross', 24: 'cross',
  };
  const legendFor = (stats) => ({
    plants: { title: 'Plant health', keys: [
      { fill: '#d8383f', text: 'Bright red: healthy, growing plants' }, { fill: '#cfc8bd', text: 'Pale gray or tan: roads, bare or dry ground' }, { fill: '#1d2b33', text: 'Nearly black: water or deep shade' }] },
    trails: { title: 'How to read this picture', keys: [
      { fill: '#b5482f', text: 'Red: steep ground' }, { fill: '#dcdad4', text: 'Gray: gentle ground' },
      { line: '#f4f1ea', width: 3, on: '#b5482f', text: 'Pale thread on a steep hillside: a trail or old road' }, { line: '#3b3936', width: 3, on: '#dcdad4', text: 'Thin dark line on gentle ground: a worn lane, ditch or washout' }] },
    ground: { title: 'How to read this picture', keys: [
      { ramp: ['#f2f2f0', '#9a9a98', '#3a3a3a'], text: 'Light and shade only: one side of each hill is lit, the other is in shadow' }, { dot: '#4a4a4a', text: 'Round dents: sinkholes, pits or ponds' }] },
    canopy: { title: 'Height of trees and buildings', open: true, keys: [
      { fill: '#deecaa', text: 'About 6 feet' }, { fill: '#a0d06e', text: 'About 20 feet' }, { fill: '#56a84e', text: 'About 40 feet' }, { fill: '#227a3e', text: 'About 65 feet' },
      { fill: '#0e543c', text: 'About 90 feet' }, { fill: '#9b9b98', text: 'Gray: nothing taller than about 3 feet. In between, gray fades into pale green' }] },
    surface: { title: 'How to read this picture', keys: [{ ramp: ['#f2f2f0', '#9a9a98', '#3a3a3a'], text: 'Light and shade only, as if lit from one side. Bumpy means trees; smooth means fields' }] },
    water: { title: 'Follow the water', how: 'Worked out from the shape of the land. Nobody watched this water.', keys: [
      { line: '#3caaff', width: 1.5, on: '#4a514d', text: 'Thin thread: more than about 2\u00bd acres drain through here' }, { line: '#3caaff', width: 3, on: '#4a514d', text: 'Brighter: more than about 15 acres' },
      { line: '#3caaff', width: 5, on: '#4a514d', text: 'Brightest: more than about 100 acres' }, { line: '#bfe6ff', width: 4, on: '#4a514d', text: 'The path of a drop you let go' },
      { dot: '#101010', text: 'Black spot: the drop ended in a sinkhole on the state\u2019s list' },
      { dot: '#2a8cff', text: 'Blue spot: it left the edge of the map, or stopped in a low spot. The words beside it say which' }] },
    soil: { title: 'Soil colors', how: 'Typical colors about 20 inches down, from the USDA\u2019s description of each soil, not from samples dug here. The survey splits one soil into several areas by slope and wear, so neighbors can share a color. Tap a spot for its name.',
      keys: stats.soils ? [['Fayette silt loam. Also Lacrescent cobbly silty clay loam, on steep slopes', '#735c41'], ['Downs silt loam', '#785b36'], ['Dubuque silt loam', '#92754e'], ['Lawson silt loam', '#373029']].map(([text, fill]) => ({ fill, text })) : [] },
    survey: { title: 'The surveyors\u2019 map', keys: [
      { line: '#3a3128', width: 1.5, on: '#e9dfc8', text: 'Ink: section lines, creeks and acres, as the surveyors drew them' }, { dot: '#56704a', text: 'Tree and grass marks, added here to show the cover they wrote down' }] },
    map1981: { title: '1981 map', keys: [
      { fill: '#c9e3b4', text: 'Green: woodland' }, { line: '#a8704a', width: 1.5, on: '#f5f3ea', text: 'Brown lines: height above sea level, in feet' }, { line: '#4b87b9', width: 2, on: '#f5f3ea', text: 'Blue: creeks and water' }, { dot: '#101010', text: 'Small black squares: buildings' }] },
    map1906: { title: '1906 map', keys: [
      { dot: '#101010', text: 'Black squares: buildings that stood then' }, { line: '#101010', width: 2, dash: '6 4', on: '#efe6d2', text: 'Dashed double lines: rougher roads' }, { line: '#a8704a', width: 1.5, on: '#efe6d2', text: 'Brown lines: height above sea level, in feet' }] },
    track: { title: 'Lines and marks', keys: [{ line: '#ffd23f', width: 3, on: '#101010', text: 'Yellow line with a dark edge: the 2021 ride, where the side-by-side went on June 13, 2021' }] },
    field: { title: 'Lines and marks', keys: [{ line: '#ffffff', width: 3, on: '#4a514d', text: 'Solid white outline: the mapped field the card speaks of. Drawn for this site from the photos, not a property line' }] },
    parcels: { title: 'Lines and marks', keys: [{ line: '#ffffff', width: 2, dash: '8 6', on: '#4a514d', text: 'Dashed white lines: property lines, from county records. Not a survey' }] },
    sinks: { title: 'Lines and marks', keys: [
      { ring: '#35e0ff', text: 'A sinkhole mapped by the state. Tap one for its size' }, { ring: '#35e0ff', dash: '2 3', text: 'Small dashed circle: mapped in the past, may be filled in' }] },
    tornado: { title: 'Lines and marks', keys: [{ line: '#ff5a3c', width: 3.5, dash: '7 5', on: '#101010', text: 'July 29, 1987 tornado: a straight line between its recorded start and end. Its true path between them is not known' }] },
    report: { keys: [{ dot: '#8e3fc4', sign: '?', text: 'Approximate report location, August 24, 2016: water over a bridge. Rounded to about a quarter mile or more, and not a surveyed crossing' }] },
    satellite: { title: 'Satellite pictures', how: 'Taken from space. Each square is about 100 feet across, so it shows fields and woods, not buildings or trails.', keys: [
      { fill: '#2f4a2c', text: 'Dark green: woods in leaf' }, { fill: '#7f9a4f', text: 'Lighter green: crops, hay and pasture' }, { fill: '#b49a78', text: 'Tan or brown: bare soil, ripe or cut fields' },
      { fill: '#f4f6f7', text: 'White: cloud, or snow in the winter views' }] },
    cover: { title: 'What grows there, 2024', open: true, how: 'Read from satellite pictures in squares about 100 feet across. Edges and small patches can be wrong.', keys: [
      { fill: '#ab6c28', pattern: 'lines', text: 'Row crops (striped)' }, { fill: '#dcd939', pattern: 'dots', text: 'Hay, pasture or grass (dotted)' }, { fill: '#68ab5f', text: 'Woods (plain)' }, { fill: '#dec5c5', pattern: 'cross', text: 'Roads, yards and buildings (checked)' }] },
  });

  // ---- What a tap or a label says ------------------------------------------
  function speech(stats) {
    const plain = (t) => (t || '').replace(/ ?\(.*\)/, '').replace(/^stratified /, '');
    const storm = stats.tornado || {}, sinks = stats.sinkholes || {};
    return {
      trails: (date) => 'Trails' + (date ? ' recorded ' + longDate(date).slice(3) : '')
        + (stats.trail ? ' (' + stats.trail.miles.toFixed(1) + ' miles)' : ''),
      sinkholes: 'Sinkholes mapped by the state' + (sinks.farm ? ' (' + sinks.farm + ' on the farm)' : ''),
      sinkhole: (q) => (q.historic ? 'A sinkhole was mapped here in the past. It may have been filled in.'
        : 'Sinkhole, about ' + q.acrossFt + ' feet across' + (q.depthFt >= 1 ? ' and ' + Math.round(q.depthFt) + (Math.round(q.depthFt) === 1 ? ' foot' : ' feet') + ' deep.' : '.')),
      tornado: 'A tornado passed near here at ' + TORNADO_TIME + ' of July 29, 1987. It was rated F2, and the record gives a path 10 miles long and 30 yards wide. Only its start and end were written down, as rounded positions'
        + (storm.drawnMiles ? ', and the straight line between them is about ' + whole(storm.drawnMiles) + ' miles long' : '')
        + '. The Weather Service also says it ran from 10 miles west of Waukon to 2 miles south of Waukon, which does measure about 10 miles, so the west end of this line may be drawn too far west. Treat the whole line as approximate.',
      soil: (q) => {
        const row = (c, words) => '<div class="soil-row"><span class="swatch" style="background:' + c + '"></span>' + words + '</div>';
        return '<b>' + q.name + '</b>'
          + (q.top ? row(q.top, 'Typical color at the surface: ' + plain(q.topName)) + row(q.deep, 'Typical color 20 inches down: ' + plain(q.deepName)) : '')
          + (q.csr != null ? '<div class="soil-row"><span>Iowa corn rating (CSR2): <b>' + q.csr + '</b> out of 100</span></div>' : '');
      },
      cover: (now, then, years) => '<div class="soil-row">Land cover in ' + years[0] + ': ' + now.name.toLowerCase()
        + (then && then.name !== now.name ? ' (in ' + years[1] + ': ' + then.name.toLowerCase() + ')' : '') + '</div>',
      coverNote: (years) => 'What the national land-cover map shows for ' + years[0] + ', in squares about 100 feet across: brown is row crops, yellow is hay or pasture, green is woods, pink is roads, yards and buildings. Tap a spot to see what it was in ' + years[1] + '. It is read from satellite pictures, so edges and small patches can be wrong.',
      didNotLoad: (what) => what + ' did not load. Check your connection, then try again.',
      tilesDown: 'Some of this picture did not load.',
      shifted: (photo) => 'Old ' + (photo ? 'photo' : 'map') + ' may be shifted. See Key.',
      springDown: 'The spring photo did not load. It needs an internet connection. Try again later.',
      noStart: 'The map did not load. Check your connection, then try again.',
      noHills: 'This device cannot show the hills in 3D. Everything else is on the flat map.',
      hillsLost: 'The 3D picture stopped. This can happen when a device runs short of memory.',
      here: {
        finding: 'Finding you\u2026',
        dot: (feet) => (feet > 150 ? 'Your location is rough right now: give or take ' + whole(feet) + ' feet. Open sky helps.' : 'The blue dot is you, give or take ' + whole(feet) + ' feet.'),
        away: (miles) => 'You are about ' + (miles < 10 ? miles.toFixed(1) : whole(miles)) + ' miles from the farm. The blue dot appears when you are there.',
        old: (minutes) => 'No new location for ' + (minutes < 2 ? 'about a minute' : 'about ' + whole(minutes) + ' minutes') + '. The gray dot is where you were then.',
        denied: 'Location is turned off for this page. Allow it in your browser\u2019s settings, then try again.',
        lost: 'Your location could not be found just now. Try again under open sky.',
        none: 'This device cannot tell this page where it is.',
      },
      lines: 'Dashed lines: property lines from county records. Not a survey.',
      linesOff: 'Property lines are switched off.',
      noLines: 'The property lines did not load.',
      ride: (lines) => rideWords(stats) + (lines ? ' The dashed lines mark the property.' : '') + rideMiles(stats),
      rideLoading: 'Loading the 2021 ride\u2026',
      noRide: 'The 2021 ride did not load.',
      // What a field's own record shows, for the tour: counted from the yearly readings in data/crops/crops.json.
      field: (q, years) => {
        const mixed = q.reading.filter((r) => r.length > 1).length, all = years.length;
        return 'It is outlined now: Field ' + q.field + ', ' + q.acres + ' acres as mapped. Satellite estimates for ' + years[0] + ' to ' + years[all - 1] + ' show '
          + (mixed ? 'more than one crop here in ' + mixed + ' of those ' + all + ' years.' : 'one main crop here in each of those ' + all + ' years.') + ' They are a satellite\u2019s best guess, not the farm\u2019s records.';
      },
      noField: 'This spot is not inside one of the mapped fields, so all of them are shown.',
      fieldsDown: 'The field records did not load.',
      played: (label, i, n) => label + ' \u00b7 photo ' + (i + 1) + ' of ' + n,
      undated: (name) => name + ' has no year. Go back to the photos to step through the years.',
    };
  }

  // ---- Storms and floods -----------------------------------------------------
  // The one definition of the three stories. "Facts about this land" shows the tornado from here too.
  // offers: what the card can put on the map while it is open. "line" and "place" start on. links: [words, address, what it covers].
  const OFFERS = { line: 'Dashed line', satellite: 'Satellite pictures, before and after', photo: 'Later that summer', place: 'Approximate report location' };
  const stories = (stats) => {
    // Leaves out a sentence when a number it needs did not load.
    const told = (...lines) => lines.flatMap((line) => { try { return [line()]; } catch (e) { return []; } });
    return [
      { name: '1987 tornado', date: 'July 29', title: 'The tornado near Waukon', when: 'July 29, 1987', year: 2023, tornado: true, offers: ['line', 'satellite'],
        text: 'At ' + TORNADO_TIME + ' of July 29, 1987, an F2 tornado crossed rural land along the Winneshiek\u2013Allamakee county line. At a lumberyard two miles south of Waukon, it destroyed two buildings and drove boards through the walls of others. The dashed line connects two reported locations. Its exact course near here is uncertain.',
        details: told(
          () => 'The record gives a path ' + need(stats.tornado.recordedMiles) + ' miles long and 30 yards wide, but the straight line between its recorded start and end is about ' + whole(need(stats.tornado.drawnMiles)) + ' miles. Both places were rounded when they were written down, so the line is only a guide.',
          () => 'The report gives the time as 1810 Central Standard Time. Clocks here were on daylight time, an hour ahead.',
          () => 'Damage at the lumberyard alone was put at about $250,000 in 1987 dollars.',
          () => 'The satellite pictures from before and after can\u2019t show whether the tornado caused damage here.'),
        links: [
          ['Read the original report', 'https://www.ncei.noaa.gov/pub/data/swdi/stormevents/pub-pdf/storm_1987_07.pdf#page=41', 'NOAA Storm Data, July 1987. See the right column, July 29.'],
          ['National Weather Service tornado history', 'https://www.weather.gov/arx/winneshiek', 'An official summary, and the source for the county line. Search it for Waukon.'],
        ] },
      { name: '2008 flood', date: 'June 8\u20139', title: 'The Upper Iowa River rises', when: 'June 8\u20139, 2008', year: 2023, later: 'naip_2008_nc', offers: ['photo'],
        text: 'About seven inches of rain fell at Decorah in two days. On June 9, the Upper Iowa River reached a record height at the time at the Decorah gauge. A levee near Luther College failed, and floodwater reached streets in East Decorah and low ground at the college.',
        details: [
          'The gauge read 17.90 feet. That is a reading on the gauge, not the depth of water on the land. It is outside this map.',
          'The U.S. Geological Survey study reports 34,100 cubic feet of water per second at the gauge (station 05387500). That is how much water moved past, not how deep it was.',
          'The photo from later that summer does not show the flood.',
        ],
        links: [
          ['See the Decorah flood photos', 'https://www.mprnews.org/story/2008/06/11/sandbagged-levee-holds-in-iowa-protects-city', 'MPR News, June 11. The photo captions are about Decorah. The headline and the main levee story are about Cedar Falls.'],
          ['USGS flood study', 'https://www.usgs.gov/publications/flood-june-8-9-2008-upper-iowa-river-northeast-iowa', ''],
          ['National Weather Service event record', 'https://www.weather.gov/arx/jun0808', ''],
        ] },
      { name: '2016 flood', date: 'Aug. 23\u201324', title: 'Water over a nearby bridge', when: 'August 23\u201324, 2016', year: 2023, place: [43.26, -91.69], offers: ['place'],
        text: 'Thunderstorms kept passing over the same area overnight. At 8:24 the next morning, a trained spotter east-southeast of Decorah reported water over a bridge. A separate rain report six miles east-southeast of Decorah recorded 7.58 inches.',
        details: [
          'The marker shows where the report was placed, rounded to about a quarter mile or more. It is not a surveyed crossing, it is outside the farm, and the true spot may be off this map.',
          'The rain total is a separate observation from another place.',
          'The farm photos from 2015 and 2017 do not show whether there was damage.',
        ],
        links: [
          ['Read about the cleanup', 'https://www.kcrg.com/content/news/Trail-repairs-underway-in-Decorah-after-flash-flooding-391932291.html', 'KCRG, August 31. This is about public trails in Decorah, not the trails on this farm or this bridge.'],
          ['National Weather Service rainfall, radar and flood photos', 'https://www.weather.gov/arx/aug2416', 'See \u201cDecorah 6 ESE\u201d.'],
          ['USGS flood study', 'https://www.usgs.gov/publications/flood-august-24-25-2016-upper-iowa-river-and-turkey-river-northeastern-iowa', ''],
          ['Iowa Environmental Mesonet archive of NWS reports (times are UTC)', 'https://mesonet.agron.iastate.edu/cgi-bin/request/gis/lsr.py?sts=2016-08-24T00:00Z&ets=2016-08-25T00:00Z&wfo=ARX&fmt=csv', ''],
        ] },
    ];
  };

  // ---- The guided tour and the fact cards ------------------------------------
  // "if" names a layer the card needs; "text" is a function so a missing number drops the card.
  // A stop of the tour can also have (ui.js, "The farm tour"):
  //   lines: true, route: true      property lines or the 2021 ride on for this stop only; "linesText" is added to the text only while the lines are on the map
  //   ring: place                   a ring around the same spot in every picture of the stop
  //   pics: [{ label, year or view, drop }]      pictures to switch between in place, the first one showing; drop: let a drop of rain go there
  //   more: [{ label, do }]         things to look at that pause the tour; "do" is one of the actions listed above topics()
  //   fieldAt: place                outline the mapped field around this place, and say what its record shows
  //   sink: true                    say the size of the mapped sinkhole nearest the middle
  const tourCards = (stats, old, pics) => [
    { year: 2023, lines: true, pics: old && [{ label: '2023', year: 2023 }, { label: old, year: old }],
      text: () => 'This is the farm on August 30, 2023.',
      linesText: () => ' The dashed lines are its property lines, from county records: about ' + whole(need(stats.farm.mappedAcres)) + ' acres as mapped.' },
    { year: 2023, at: FARMSTEAD, zoom: 17, ring: FARMSTEAD, more: [{ label: 'Look closer', do: { at: FARMSTEAD, zoom: 18.5 } }],
      text: () => 'Look at the long curved terraces in this crop field. What stood here before them?' },
    { if: 'photo_1950s', year: '1950s', at: FARMSTEAD, zoom: 17, ring: FARMSTEAD, pics: [{ label: '1950s', year: '1950s' }, { label: '2023', year: 2023 }],
      more: [{ label: 'See this field\u2019s crop history', do: { crops: FARMSTEAD } }, { label: 'Read the full story', do: { discovery: 'terrace-farmstead' } }],
      text: () => 'The same spot in the 1950s. A whole set of farm buildings stood here, with a yard, shade trees and a curving drive. By 2004 it was a crop field.' },
    { year: 2023, fieldAt: FARMSTEAD, more: [{ label: 'See the full field record', do: { record: FARMSTEAD } }],
      text: () => 'That old farmyard lies inside one of the fields mapped here.' },
    { year: 2023, route: true, lines: true, more: [{ label: names.replay, do: { trip: 'play' } }, { label: names.trip, do: { trip: true } }],
      text: () => rideWords(stats), linesText: () => ' The dashed lines mark the property.' },
    { year: 2023, at: WOODS, zoom: 17.5, turn: -25, pics: pics.byId.esri_spring && [{ label: 'Summer 2023', year: 2023 }, { label: 'Spring 2022, no leaves', view: 'spring' }],
      text: () => 'Back in the woods, the leaves hide everything from the air.' },
    { if: 'lidar_trails_50cm', view: 'trails', at: WOODS, zoom: 17.5, turn: -25, pics: pics.byId.lidar_canopy && [{ label: 'Under the trees', view: 'trails' }, { label: 'Tree height', view: 'canopy' }],
      more: [{ label: 'See ' + names.change.toLowerCase(), do: { tool: 'change' } }],
      text: () => 'But a laser survey, flown before the leaves came out, reaches the ground between the branches. This is the same spot with the trees taken away. Old roads, ditches and paths show up as lines.' },
    { if: 'lidar_ground', view: 'ground', sinks: true, sink: true, at: SINKS, zoom: 17, turn: 25,
      pics: [{ label: 'Bare ground', view: 'ground', sinks: true }, { label: 'Follow a drop of rain', view: 'water', sinks: true, drop: SINKS }],
      more: [{ label: names.hills, do: { hills: true } }],
      text: () => 'The blue outlines are sinkholes mapped by the state, many of them hidden under trees. The size of one is shown.' },
    { if: 'photo_1950s', year: '1950s', at: CURVE, zoom: 16.5, ring: CURVE, pics: [{ label: '1950s', year: '1950s' }, { label: '2023', year: 2023 }],
      more: [{ label: 'See all the discoveries', do: { href: 'traces.html' } }],
      text: () => 'One last find. In the 1950s the main road swung in a long curve across the creek here. By September 1975 the straight highway had replaced it, and today the old roadbed is a gravel lane. That is the tour.' },
  ];
  // What is said beside the 2021 ride, wherever it is shown.
  const rideWords = (stats) => 'The yellow line shows where the side-by-side went on June 13, 2021.';
  const rideMiles = (stats) => (stats.trail && isFinite(stats.trail.miles) ? ' It covers ' + stats.trail.miles.toFixed(1) + ' miles.' : '');

  // ---- The five topics ------------------------------------------------------------
  // Each opens in the menu with one prepared picture (start), one short observation (text) and one main action (main).
  // "more" is everything else in the topic: { label, hint, do, if (a layer it needs) }. An action, "do", is one of
  //   { view, year, compare, sinks, tornado, cover, at, zoom, home }    a picture on the map; year is a photo's label, home: fit the whole farm
  //   { tool, wish }           a component of FarmUI.addTool by id, and what it should open on
  //   { deck: 'facts', pick }  fact cards, all or those of the views named;   { stories: true }   Storms and floods
  //   { trip: true or 'play' } hills along the ride, or its replay;   { play: true }   play the years;   { key: true }   open the Key
  //   { check: id }            a switch of Map tools (sinks, tornado, parcels);   { hills: true }   the map with hills
  //   { href }                 another page;   { discovery: id }   its page in Traces of the Past;   { pane: 'tools' }   Map tools and prints
  //   { crops: place }, { record: place }       the crop history, or the printable record, of the mapped field around a place
  //   { drop: place or 'next' }                 let a drop of rain go
  const DROPS = [SINKS, WOODS, MIDDLE];
  const topics = (stats, pics) => {
    const old = pics.photos[0].kind === 'bw' && pics.photos[0].label, last = pics.photos[pics.photos.length - 1].label, has = (id) => !!pics.byId[id];
    const cover = Object.keys(stats.cover || {}).sort().reverse(), infrared = Object.keys(pics.infrared);
    const list = [
      { id: 'photos', question: 'What did the farm look like in the ' + (old || 'past') + '?', start: { year: old || 2023, home: true },
        pics: old && [{ label: old, year: old }, { label: '2023', year: 2023 }],
        text: old ? 'This is the farm in the ' + old + ', photographed from an airplane. Switch between then and now, or play every photo in order.' : 'These are the aerial photos of the farm, year by year.',
        main: { label: 'Play the years', do: { play: true } },
        more: [
          { label: 'Choose any year', hint: pics.photos.length + ' photos, ' + pics.photos[0].label + ' to ' + last, do: { pane: 'tools' } },
          { label: 'Compare two years', hint: 'Side by side, with a handle to slide', do: { year: 2023, compare: pics.photos[0].id, home: true } },
          { label: 'The farm in the 1980s', hint: 'A satellite picture from the summer of 1984', do: { tool: 'satellite', wish: { date: '1984-07-07' } } },
          { label: names.satellite, hint: 'From space, the 1980s to the early 2000s', do: { tool: 'satellite' } },
          { label: 'Spring, no leaves', hint: 'The sharpest photo here', if: 'esri_spring', do: { view: 'spring' } },
          infrared.length && { label: 'Plant health', hint: 'In infrared, ' + infrared.join(' and '), do: { view: 'plants', year: infrared[infrared.length - 1] } },
          { label: 'When each photo was taken', hint: 'And how well it lines up', do: { key: true } },
        ] },
      { id: 'fields', question: 'What grew in this field?', start: { year: 2023, home: true, tool: 'crops' },
        text: 'Each mapped field has the color and the letter of the crop that satellites found there: C for corn, S for soybeans, H for hay, G for grass. Stripes mean more than one crop. It is a satellite\u2019s best guess, not the farm\u2019s records. Choose a field on the map to see its own history.',
        failed: 'The crop colors did not load. The rest of this topic still works.',
        main: { label: 'See one field, year by year', do: { crops: FARMSTEAD } },
        more: [
          { label: 'Whole-farm acres', hint: 'How many acres of each crop, year by year', do: { tool: 'crops', wish: { whole: true } } },
          { label: 'Field records to print', hint: 'One page for each field', do: { href: 'fields.html' } },
          { label: 'Soil colors and names', hint: 'Choose a spot for its soil and corn rating', if: 'soil_colour', do: { view: 'soil' } },
          cover.length > 1 && { label: 'What grows there', hint: 'Land cover in ' + cover.join(' and '), if: 'soil_colour', do: { view: 'soil', cover: true } },
          { label: 'Facts about the soil', hint: 'Short cards', if: 'soil_colour', do: { deck: 'facts', pick: ['soil'] } },
        ] },
      { id: 'woods', question: 'Hidden trails and the 2021 ride', ride: true, start: { view: has('lidar_trails_50cm') || has('lidar_trails') ? 'trails' : 'photo', year: 2023, at: WOODS, zoom: 17, sinks: false },
        pics: [{ label: 'Under the trees', view: 'trails' }, { label: 'In leaf, 2023', year: 2023 }],
        text: 'This is the ground under the trees, measured by laser from an airplane. Old roads, ditches and paths show up as lines.',
        main: { label: 'See the whole farm this way', do: { view: 'trails', home: true } },
        more: [
          { label: names.change, hint: 'Woods gained and lost between photos', do: { tool: 'change' } },
          { label: 'Tree height', hint: 'How tall the woods stood in 2020', if: 'lidar_canopy', do: { view: 'canopy' } },
          { label: 'Treetops and roofs', hint: 'The top of everything', if: 'lidar_surface', do: { view: 'surface' } },
          { label: 'Spring, no leaves', hint: 'Lanes show through the bare woods', if: 'esri_spring', do: { view: 'spring' } },
          { label: 'A fact about the woods', hint: 'One short card', if: 'lidar_canopy', do: { deck: 'facts', pick: ['canopy'] } },
        ] },
      { id: 'water', question: 'Where might rain go from here?', start: { view: 'water', at: SINKS, zoom: 16 },
        text: 'Tap anywhere on the map to let a drop of rain go. Its path is worked out from the shape of the ground, not from watching real water, which also soaks in and runs through culverts, tile lines and openings underground.',
        main: { label: 'Let a drop of rain go', do: { drop: 'next' } },
        more: [
          { label: 'Bare ground', hint: 'The land with every tree removed', if: 'lidar_ground', do: { view: 'ground' } },
          { label: 'Sinkholes and their sizes', hint: 'Mapped by the state', if: 'lidar_ground', do: { view: 'ground', sinks: true, at: SINKS, zoom: 16.5 } },
          { label: names.hills, hint: 'Tilt and turn the land', do: { hills: true } },
          { label: names.model, hint: 'A model to turn and fly through', do: { href: '3d.html' } },
          { label: 'Facts about the rock and the hills', hint: 'Short cards', if: 'lidar_ground', do: { deck: 'facts', pick: ['ground', 'water'] } },
        ] },
      { id: 'history', question: 'Where did the old highway go?', start: { year: has('photo_1950s') ? '1950s' : 2023, at: CURVE, zoom: 16.5, ring: CURVE },
        pics: has('photo_1950s') && [{ label: '1950s', year: '1950s' }, { label: '2023', year: 2023 }],
        text: 'In the 1950s the main road swung in a long curve across the creek here. By September 1975 the straight highway had replaced it. It is one of the discoveries in ' + names.traces + '.',
        main: { label: 'See all the discoveries', do: { href: 'traces.html' } },
        more: [
          { label: 'The surveyors\u2019 map', hint: 'The first U.S. survey, on plats dated 1848', if: 'glo_survey', do: { view: 'survey', home: true } },
          { label: 'The people of this land', hint: 'Ho-Chunk, Dakota, Sauk and Meskwaki history', if: 'glo_survey', do: { deck: 'facts', pick: ['survey'] } },
          { label: '1906 map', hint: 'Buildings and roads that stood then', if: 'topo_1906', do: { view: 'map1906', home: true } },
          { label: '1981 map', hint: 'Woods, heights and buildings', if: 'topo_1981', do: { view: 'map1981', home: true } },
          { label: '1975 photo map', hint: 'Printed by the U.S. Geological Survey', if: 'topo_1975', do: { year: '1975', home: true } },
          { label: names.storms, hint: 'A tornado and two floods', do: { stories: true } },
          { label: names.facts, hint: 'All the cards, in order', do: { deck: 'facts' } },
          { label: names.guidePdf, hint: 'To print and take along', do: { file: 'traces/sersland-farm-traces-guide.pdf' } },
        ] },
    ];
    return list.map((t) => ({ ...t, name: TOPICS.find(([id]) => id === t.id)[1], pics: t.pics || null, more: t.more.filter((m) => m && (!m.if || has(m.if))) }));
  };

  const factCards = (stats) => [
    { if: 'glo_survey', view: 'survey',
      text: () => 'People have lived in what is now Iowa for about 13,000 years. In 1830, by a treaty signed at Prairie du Chien, the Dakota gave up a strip of land 20 miles wide, and the Sauk and Meskwaki gave up another beside it. Together they were called the \u201cNeutral Ground,\u201d meant to keep the two sides apart. This land lies inside it.' },
    { if: 'glo_survey', view: 'survey',
      text: () => 'In an 1832 treaty the United States took Ho-Chunk (Winnebago) land east of the Mississippi and gave them the eastern part of the Neutral Ground, including this land, in exchange. Many were brought here under army escort in 1840. That year soldiers began Fort Atkinson, about 15 miles southwest of here. The army built it to keep the Ho-Chunk on the Neutral Ground, and to keep other nations and settlers away from them.' },
    { if: 'glo_survey', view: 'survey',
      text: () => 'The Ho-Chunk gave up this land in an 1846 treaty and in 1848 were made to leave for Minnesota, the first of several forced moves. Some refused and went home to Wisconsin. Winneshiek County is named for a Ho-Chunk leader. Today the Ho-Chunk Nation is in Wisconsin and the Winnebago Tribe is in Nebraska.' },
    { if: 'glo_survey', view: 'survey',
      text: () => 'The government surveyors\u2019 plats of this land are dated 1848, the same year the Ho-Chunk were made to leave. They show woods and thinly wooded ground on what is now the farm. The nearest open prairie was just beyond it, to the east and southeast.' },
    { if: 'lidar_ground', view: 'ground', sinks: true, at: SINKS, zoom: 16.5,
      text: () => 'Most of the rock under the soil is limestone, laid down in a shallow sea about 450 million years ago. Water slowly dissolves it, and that is why this land has sinkholes. The state has mapped ' + need(stats.sinkholes.farm) + ' of them on the farm, the widest ' + need(stats.sinkholes.widestFt) + ' feet across.' },
    { if: 'glo_survey', view: 'survey', sinks: true,
      text: () => 'The surveyors of the 1840s noticed the sinkholes too. In several places within about a mile and a half of the farm, their map stops a small stream short and writes one word beside it: \u201csinks.\u201d The blue outlines are the sinkholes the state has mapped since.' },
    { if: 'lidar_ground', view: 'water',
      text: () => 'Based on the shape of the land, about ' + whole(need(stats.water.sinkholePercent)) + '% of the farm\u2019s surface appears to drain toward mapped sinkholes. Actual drainage can vary with rainfall, soil conditions, culverts, drainage tiles and underground water movement. Tap the map to try it.' },
    { if: 'soil_colour', view: 'soil',
      text: () => 'Two soils cover ' + whole(need(stats.soils.topTwoPercent)) + '% of the farm: Downs silt loam, about ' + whole(need(stats.soils.series.Downs.acres)) + ' acres as mapped, and Fayette silt loam, about ' + whole(need(stats.soils.series.Fayette.acres)) + '. Both formed in silt blown here by the wind. Downs is a soil of tall prairie grass with scattered oaks and hickories. Fayette is a soil of oak and hickory woods.' },
    { if: 'soil_colour', view: 'soil',
      text: () => 'The soil survey splits the farm into ' + need(stats.soils.mapUnits) + ' kinds of area, but many of those are one soil on a gentler or steeper slope, or more or less worn away. Counted by main soil, there are ' + Object.keys(stats.soils.series).length + '. Iowa\u2019s corn rating, called CSR2, runs from ' + need(stats.soils.csr2Lowest) + ' on the steep, stony slopes to ' + need(stats.soils.csr2Highest) + ' on the best gentle ground.' },
    { if: 'soil_colour', view: 'soil', cover: true,
      text: () => { const a = stats.cover[2024], b = stats.cover[1985]; return 'The national land-cover map for 2024 puts ' + need(a.crops) + '% of the farm in row crops, ' + need(a.hay) + '% in hay or pasture and ' + need(a.woods) + '% in woods. For 1985 it says ' + need(b.crops) + '%, ' + need(b.hay) + '% and ' + need(b.woods) + '%. It is read from satellite pictures, so a change of a few percent may not be real.'; } },
    { if: 'topo_1981', view: 'map1981', at: [43.2328, -91.6665], zoom: 16.5,
      text: () => 'Limestone was quarried here. The 1981 map marks two quarries with crossed picks, one on the farm and one just past its edge, and the 2021 ride passes through the pit shown here.' },
    ...stories(stats).filter((s) => s.tornado).map((s) => ({ ...s, text: () => s.text })),
    { if: 'lidar_canopy', view: 'canopy', at: WOODS, zoom: 16.5,
      text: () => { const t = stats.trees.wooded.farm; return 'The laser survey of April 2020 measured how tall the woods stand. Half of the farm\u2019s wooded ground is under trees taller than about ' + whole(need(t.median)) + ' feet, and about one spot in a hundred is over ' + whole(need(t.p99)) + ' feet. The leaves were not out yet, so real heights may be a little more.'; } },
    { if: 'lidar_ground', view: 'ground',
      text: () => 'The lowest ground on the farm is about ' + whole(need(stats.elevation.lowestFt)) + ' feet above sea level and the highest about ' + whole(need(stats.elevation.highestFt)) + ' feet: a rise of ' + whole(need(stats.elevation.riseFt)) + ' feet.' },
  ];

  function cards(list, pics) {
    return list.filter(Boolean).flatMap((card) => {
      if (card.if && !pics.byId[card.if]) return [];
      let linesText = '';
      try { linesText = card.linesText ? card.linesText() : ''; } catch (e) { /* the stop does without that sentence */ }
      try { return [{ ...card, text: card.text(), linesText, pics: card.pics || null, more: card.more || [] }]; } catch (e) { return []; }
    });
  }

  // ---- Credits ---------------------------------------------------------------
  const about = (pics) => [
    'The color photos were taken from aircraft for the U.S. Department of Agriculture, between July and September. The 2023 photo is the sharpest of them. The black-and-white photos from the 1930s to the 1970s are county mosaics from the Iowa Department of Natural Resources. Across the whole county, the 1930s set was flown from 1936 to 1941, the 1960s set from June 27 to August 7, 1964, and the 1970s set from July 24 to 31, 1971. The day this farm was photographed is not recorded.',
    'The ground, treetop and trail pictures come from a laser survey flown for the U.S. Geological Survey and the State of Iowa in April 2020, before the leaves came out. A laser can reach the ground between the branches, so it shows the land under the woods.',
    OFFER_SPRING && 'The spring photo with no leaves is shown from Esri\u2019s World Imagery service (source: Esri, Vantor, Earthstar Geographics, and the GIS User Community). It is not stored here, so it needs an internet connection.',
    'The 1906 and 1981 maps are U.S. Geological Survey topographic maps, and the 1975 photo is a U.S. Geological Survey photo map.',
    '\u201cThe surveyors\u2019 map\u201d combines the General Land Office plats of this land, dated 1848, with the plant cover the surveyors recorded, both from the State of Iowa\u2019s collection.',
    'Soil names, areas and corn ratings are from the USDA Natural Resources Conservation Service soil survey. The colors are the typical ones in the USDA\u2019s description of each soil, not samples from this farm. Land cover is the U.S. Geological Survey\u2019s Annual National Land Cover Database.',
    '\u201cFollow the water\u201d is a model worked out here from the shape of the ground in the laser survey. It does not show observed drainage or proven underground connections.',
    'The tornado line joins the start and end points in the Storm Prediction Center\u2019s records, which are part of the National Weather Service. The other storm and flood stories name their sources under \u201cDetails and sources\u201d.',
    'The 2021 ride was recorded by GPS in a side-by-side on June 13, 2021. It is off until you ask for it, under Woods and trails.',
    'Sinkholes are from the Iowa Department of Natural Resources inventory, which does not list every one. Their depths were measured here from the laser survey and are approximate.',
    'Property lines are from county parcel records of December 2026. They are drawn for reference and are not a survey. Acres given here are measured on the map, not taken from deeds.',
    'Sources: USDA National Agriculture Imagery Program (photos since ' + ((pics && pics.photos.find((p) => p.kind === 'nc')) || { year: 2008 }).year + (pics && pics.photos.some((p) => p.via === 'import')
      ? '; those of ' + pics.photos.filter((p) => p.via === 'import').map((p) => p.year).join(', ').replace(/, (\d+)$/, ' and $1') + ' from the USDA Farm Service Agency\u2019s Aerial Photography Field Office' : '') + '); USDA Natural Resources Conservation Service (SSURGO soil survey, with soil descriptions from the ncss-tech Soil Knowledge Base); U.S. Geological Survey (3D Elevation Program laser survey, 1906 and 1981 maps, 1975 photo map, National Land Cover Database); University of Northern Iowa GeoTREE Center (ground model); Iowa Department of Natural Resources (1930s\u20131970s photos, sinkholes, bedrock); Iowa State University and Iowa Department of Natural Resources (General Land Office plats and plant cover); the treaties of 1830, 1832 and 1846, and Royce\u2019s map of Native land cessions; NOAA Storm Prediction Center (tornado); ' + (OFFER_SPRING ? 'Esri World Imagery (spring photo); ' : '') + 'Winneshiek County (parcel outlines).',
  ].filter(Boolean);

  async function load(meta) {
    let stats = {};
    const asked = fetch('data/stats.json' + V);       // both at once
    asked.catch(() => {});
    meta = await meta;
    try {
      const r = await asked;
      if (r.ok) stats = await r.json();
    } catch (e) { /* cards that need a number are left out */ }
    const pics = pictures(meta), first = pics && pics.photos[0];
    return { stats, pictures: pics, views, loose: cautions(meta), dated: Object.fromEntries(((meta && meta.layers) || []).filter((l) => l.flownNote).map((l) => [l.id, DATED[l.id] || l.flownNote])), about: about(pics), legend: legendFor(stats), coverPatterns: COVER, say: speech(stats),
      credit: credits.map, whole: (stats.farm && stats.farm.box) || null,
      tour: pics ? cards(tourCards(stats, first.kind === 'bw' && first.label, pics), pics) : [],
      topics: pics ? topics(stats, pics) : [], drops: DROPS,
      stories: stories(stats), offers: OFFERS,
      facts: pics ? cards(factCards(stats), pics) : [] };
  }
  root.FarmContent = { load, names, credits, origin, backLink, carry, topicNames: TOPICS };
})(window);
