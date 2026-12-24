// Every word and place the two maps share: view names and notes, the tour, the fact cards, what a tap says, cautions and credits.
// Loaded by index.html and maplibre.html before their own scripts.
//
//   const farm = await FarmContent.load(meta);     meta is tiles/layers.json, or null
//   farm.stats      the numbers in data/stats.json (made by tools/stats.py), or {} when it did not load
//   farm.pictures   { byId, photos, infrared, trails } sorted out of meta, with the live spring photo added; null without meta
//   farm.views      [{ id, label, pick(pictures, index), note(layer) }]
//   farm.places     [{ label, whole } or { label, view, at, zoom }]
//   farm.tour, farm.facts   cards: { text, view, year, compare, sinks, tornado, cover, at, zoom, turn }
//   farm.say        what a tap or a label says
//   farm.loose      cautions for pictures that sit out of place, by layer id
//   farm.credit, farm.about   the credit line on the map, and the paragraphs under "About these pictures"
//
// Places are [lat, lon] and zooms are Leaflet's; MapLibre turns the pair round and takes one off the zoom.
// Calculated numbers are never typed here: they come from farm.stats. A card that needs a missing number is left out.
(function (root) {
  'use strict';
  const whole = (n) => Math.round(n).toLocaleString('en-US');
  // Fails, and so drops the card that asked, when a number is missing.
  const need = (n) => { if (typeof n !== 'number' || !isFinite(n)) throw new Error('number missing'); return n; };
  const WOODS = [43.2478, -91.6702], SINKS = [43.2492, -91.6700], MIDDLE = [43.2437, -91.6671];

  // A full date, or just the month when the two halves of the farm were photographed on different days.
  const longDate = (iso) => (iso.length === 7
    ? 'in ' + new Date(iso + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long' })
    : 'on ' + new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }));

  // A sharp early-spring photo, loaded from Esri's map service as it is viewed: its licence does not allow keeping a copy here.
  // Pinned to Esri's World Imagery release of December 17, 2026 (Wayback 12718), so the picture cannot change under us.
  const SPRING = { id: 'esri_spring', label: 'Spring 2022', kind: 'live', year: 2022, minZoom: 11, maxZoom: 19,
    url: 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/12718/{z}/{y}/{x}',
    credit: 'Spring photo: Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' };

  function pictures(meta) {
    if (!meta || !meta.layers.length) return null;
    const layers = [...meta.layers, SPRING];
    const byId = Object.fromEntries(layers.map((l) => [l.id, l]));
    return { byId, trails: byId.lidar_trails_50cm || byId.lidar_trails,
      photos: layers.filter((l) => l.kind === 'nc' || l.kind === 'bw').sort((a, b) => a.year - b.year),
      infrared: Object.fromEntries(layers.filter((l) => l.kind === 'cir').map((l) => [l.year, l])) };
  }

  // Pictures that do not line up with the others.
  const loose = {
    photo_1930s: 'The 1930s photo can sit up to about 80 feet out of place.',
    photo_1970s: 'The 1970s photo can sit up to about 90 feet out of place.',
    topo_1906: 'Places on the 1906 map can be off by 100 feet or more.',
  };

  // ---- What to show ------------------------------------------------------
  function photoNote(d) {
    if (d.id === 'topo_1975') return 'A photo map printed by the U.S. Geological Survey from photos taken on September 26, 1975. It is coarser than the other photos because it was printed in dots, but its date is exact.';
    if (d.kind === 'bw') return 'Black-and-white photo from the ' + d.label + '.' + (loose[d.id] ? ' ' + loose[d.id] : '');
    return (d.flown ? 'Photo taken ' + longDate(d.flown) + '.' : 'Photo from the summer of ' + d.year + '.')
      + (d.maxZoom >= 18 ? ' This is the sharpest of the summer photos.' : '') + (d.year === 2019 ? ' The dark patches are cloud shadows.' : '');
  }
  const one = (id) => (p) => p.byId[id];
  const views = [
    { id: 'photo', label: 'Photo', pick: (p, i) => p.photos[i], note: photoNote },
    { id: 'plants', label: 'Plant health', pick: (p, i) => p.infrared[p.photos[i].year],
      note: (d) => 'The same ' + d.year + ' photo in infrared. Healthy, growing plants show bright red. Roads and bare fields show pale gray or tan, and water shows dark.' },
    { id: 'trails', label: 'Hidden trails', pick: (p) => p.trails,
      note: () => 'The ground under the trees, measured by laser. Red is steep. On a steep hillside a trail or old road shows as a pale thread. On gentler ground a worn lane shows as a thin dark line, and so does a ditch or washout.' },
    { id: 'spring', label: 'Spring, no leaves', pick: one('esri_spring'),
      note: () => 'A color photo taken in early spring, before the leaves came out, and the sharpest picture here. Lanes and paths show through the bare woods. Esri lists it as taken March 20, 2022. It comes from Esri\u2019s map service, so it needs an internet connection.' },
    { id: 'ground', label: 'Bare ground', pick: one('lidar_ground'),
      note: () => 'The shape of the land with every tree and building removed. Look for terraces, gullies, sinkholes and old field edges.' },
    { id: 'canopy', label: 'Tree height', pick: one('lidar_canopy'),
      note: () => 'How tall the trees and buildings stood in April 2020. Pale green is about 6 feet; the darker the green, the taller the trees.' },
    { id: 'surface', label: 'Treetops and roofs', pick: one('lidar_surface'),
      note: () => 'The top of everything: every treetop, roof and fencerow, as if the farm were carved in stone.' },
    { id: 'water', label: 'Follow the water', pick: one('lidar_ground'),
      note: () => 'Tap anywhere to let a drop of rain go and see which way the shape of the land would send it. The blue threads are where water would gather. This is worked out from the ground\u2019s shape, not from watching real water, which also soaks in and runs through culverts, tile lines and openings underground.' },
    { id: 'soil', label: 'Soil colors', pick: one('soil_colour'),
      note: () => 'Each kind of soil is painted in its own typical color, as it looks about 20 inches down. Tap any spot for the soil\u2019s name and its corn rating. The colors are from the USDA\u2019s description of each soil, not from samples dug here.' },
    { id: 'survey', label: 'The surveyors\u2019 map', pick: one('glo_survey'),
      note: () => 'The first United States survey of this land, on plats dated 1848. People had lived in this country for thousands of years by then. The ink lines are the surveyors\u2019 own: section lines, creeks and the acres in each piece. The tree and grass marks were added here to show the cover they wrote down: woods and thinly wooded ground on the farm, open prairie just beyond it to the east and southeast. They are not single trees.' },
    { id: 'map1981', label: '1981 map', pick: one('topo_1981'),
      note: () => 'The U.S. Geological Survey map of 1981, drawn from air photos taken in 1975 and checked on the ground in 1977. Green is woodland, brown lines are heights in feet, and small squares are buildings.' },
    { id: 'map1906', label: '1906 map', pick: one('topo_1906'),
      note: () => 'Printed in 1906 from a survey made in 1901 to 1903. Black squares are buildings that stood then, and dashed double lines are rougher roads. It is a small-scale map, so places can be off by 100 feet or more. In places the yellow trail follows a road that was already there.' },
  ];

  const places = [
    { label: 'Whole farm', whole: true },
    { label: 'Trails in the woods', view: 'trails', at: WOODS, zoom: 17.5 },
  ];

  // ---- What a tap or a label says ------------------------------------------
  function speech(stats) {
    const plain = (t) => (t || '').replace(/ ?\(.*\)/, '').replace(/^stratified /, '');
    const storm = stats.tornado || {}, sinks = stats.sinkholes || {};
    return {
      trails: (date) => 'Trails' + (date && !isNaN(date) ? ' recorded ' + date.toLocaleDateString('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'long', day: 'numeric' }) : '')
        + (stats.trail ? ' (' + stats.trail.miles.toFixed(1) + ' miles)' : ''),
      sinkholes: 'Sinkholes mapped by the state' + (sinks.farm ? ' (' + sinks.farm + ' on the farm)' : ''),
      sinkhole: (q) => (q.historic ? 'A sinkhole was mapped here in the past. It may have been filled in.'
        : 'Sinkhole, about ' + q.acrossFt + ' feet across' + (q.depthFt >= 1 ? ' and ' + Math.round(q.depthFt) + (Math.round(q.depthFt) === 1 ? ' foot' : ' feet') + ' deep.' : '.')),
      tornado: 'A tornado passed near here early in the evening of July 29, 1987. It was rated F2, and the record gives a path 10 miles long and 30 yards wide. Only its start and end were written down, as rounded positions'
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
      waterDown: 'The water map could not be loaded.',
      springDown: 'The spring photo did not load. It needs an internet connection. Try again later.',
      noPhotos: 'The aerial photos have not been added yet. The trails are shown on their own.',
      noTrails: 'Trails (could not load)',
    };
  }

  // ---- The guided tour and the fact cards ------------------------------------
  // "if" names a layer the card needs; "text" is a function so a missing number drops the card.
  const tourCards = (stats, old) => [
    { year: 2023, text: () => 'This is the farm on August 30, 2023. The yellow line is the trails, recorded on June 13, 2021: ' + need(stats.trail.miles).toFixed(1) + ' miles.' },
    old && { year: old, text: () => 'The same land in the ' + old + ', photographed from an airplane. Look at how the woods and the fields have changed.' },
    old && { year: old, compare: 'naip_2023_nc', text: () => 'Then and now. Drag the white handle from side to side to compare the ' + old + ' with 2023.' },
    { year: 2023, at: WOODS, zoom: 17.5, turn: -25, text: () => 'Back in the woods, the leaves hide everything from the air.' },
    { if: 'lidar_trails_50cm', view: 'trails', at: WOODS, zoom: 17.5, turn: -25,
      text: () => 'But a laser survey, flown before the leaves came out, reaches the ground between the branches. This is the same spot with the trees taken away. Old roads, ditches and paths show up as lines.' },
    { if: 'lidar_ground', view: 'ground', sinks: true, at: SINKS, zoom: 17, turn: 25,
      text: () => 'The blue outlines are sinkholes mapped by the state, many of them hidden under trees. Tap one to see how wide and deep it is.' },
    { if: 'topo_1906', view: 'map1906', at: MIDDLE, zoom: 15,
      text: () => 'A map of this land printed in 1906. The black squares are buildings that stood then. In places the yellow trail follows a road that was already there.' },
    { year: 2023, text: () => 'That is the tour. Slide the year, try the other views, or see the farm in 3D. It is all yours to explore.' },
  ];

  const factCards = (stats) => [
    { if: 'glo_survey', view: 'survey',
      text: () => 'People have lived in what is now Iowa for about 13,000 years. In 1830, by a treaty signed at Prairie du Chien, the Dakota gave up a strip of land 20 miles wide, and the Sauk and Meskwaki gave up another beside it. Together they were called the \u201cNeutral Ground\u201d, meant to keep the two sides apart. This land lies inside it.' },
    { if: 'glo_survey', view: 'survey',
      text: () => 'In an 1832 treaty the United States took Ho-Chunk (Winnebago) land east of the Mississippi and gave them the eastern part of the Neutral Ground, including this land, in exchange. Many were brought here under army escort in 1840. That year soldiers began Fort Atkinson, about 15 miles southwest of here, partly to keep them from leaving.' },
    { if: 'glo_survey', view: 'survey',
      text: () => 'The Ho-Chunk gave up this land in an 1846 treaty and in 1848 were made to leave for Minnesota, the first of several forced moves. Some refused and went home to Wisconsin. Winneshiek County is named for a Ho-Chunk leader. Today the Ho-Chunk Nation is in Wisconsin and the Winnebago Tribe is in Nebraska.' },
    { if: 'glo_survey', view: 'survey',
      text: () => 'The government surveyors\u2019 plats of this land are dated 1848, the same year the Ho-Chunk were made to leave. They show woods and thinly wooded ground on what is now the farm. The nearest open prairie was just beyond it, to the east and southeast.' },
    { if: 'lidar_ground', view: 'ground', sinks: true, at: SINKS, zoom: 16.5,
      text: () => 'Most of the rock under the soil is limestone, laid down in a shallow sea about 450 million years ago. Water slowly dissolves it, and that is why this land has sinkholes. The state has mapped ' + need(stats.sinkholes.farm) + ' of them on the farm, the widest ' + need(stats.sinkholes.widestFt) + ' feet across.' },
    { if: 'glo_survey', view: 'survey', sinks: true,
      text: () => 'The surveyors of the 1840s noticed the sinkholes too. In several places within about a mile and a half of the farm, their map stops a small stream short and writes one word beside it: \u201csinks\u201d. The blue outlines are the sinkholes the state has mapped since.' },
    { if: 'lidar_ground', view: 'water',
      text: () => 'Based on the shape of the land, about ' + whole(need(stats.water.sinkholePercent)) + '% of the farm\u2019s surface appears to drain toward mapped sinkholes. Actual drainage can vary with rainfall, soil conditions, culverts, drainage tiles and underground water movement. Tap the map to try it.' },
    { if: 'soil_colour', view: 'soil',
      text: () => 'Two soils cover ' + whole(need(stats.soils.topTwoPercent)) + '% of the farm: Downs silt loam, about ' + whole(need(stats.soils.series.Downs.acres)) + ' acres as mapped, and Fayette silt loam, about ' + whole(need(stats.soils.series.Fayette.acres)) + '. Both formed in silt blown here by the wind. Downs is a soil of tall prairie grass with scattered oaks and hickories. Fayette is a soil of oak and hickory woods.' },
    { if: 'soil_colour', view: 'soil',
      text: () => 'The soil survey splits the farm into ' + need(stats.soils.mapUnits) + ' kinds of area, but many of those are one soil on a gentler or steeper slope, or more or less worn away. Counted by main soil, there are ' + Object.keys(stats.soils.series).length + '. Iowa\u2019s corn rating, called CSR2, runs from ' + need(stats.soils.csr2Lowest) + ' on the steep, stony slopes to ' + need(stats.soils.csr2Highest) + ' on the best gentle ground.' },
    { if: 'soil_colour', view: 'soil', cover: true,
      text: () => { const a = stats.cover[2024], b = stats.cover[1985]; return 'The national land-cover map for 2024 puts ' + need(a.crops) + '% of the farm in row crops, ' + need(a.hay) + '% in hay or pasture and ' + need(a.woods) + '% in woods. For 1985 it says ' + need(b.crops) + '%, ' + need(b.hay) + '% and ' + need(b.woods) + '%. It is read from satellite pictures, so a change of a few percent may not be real.'; } },
    { if: 'topo_1981', view: 'map1981', at: [43.2328, -91.6665], zoom: 16.5,
      text: () => 'Limestone was quarried here. The 1981 map marks two quarries with crossed picks, one on the farm and one just past its edge, and the trail passes through the pit shown here.' },
    { year: 2023, tornado: true,
      text: () => 'A tornado passed near the farm early in the evening of July 29, 1987. It was rated F2. The record gives a path ' + need(stats.tornado.recordedMiles) + ' miles long, but the straight line between its recorded start and end is about ' + whole(need(stats.tornado.drawnMiles)) + ' miles, so the red line is approximate. Tap it to read more.' },
    { if: 'lidar_canopy', view: 'canopy', at: WOODS, zoom: 16.5,
      text: () => { const t = stats.trees.wooded.farm; return 'The laser survey of April 2020 measured how tall the woods stand. Half of the farm\u2019s wooded ground is under trees taller than about ' + whole(need(t.median)) + ' feet, and about one spot in a hundred is over ' + whole(need(t.p99)) + ' feet. The leaves were not out yet, so real heights may be a little more.'; } },
    { if: 'lidar_ground', view: 'ground',
      text: () => 'The lowest ground on the farm is about ' + whole(need(stats.elevation.lowestFt)) + ' feet above sea level and the highest about ' + whole(need(stats.elevation.highestFt)) + ' feet: a rise of ' + whole(need(stats.elevation.riseFt)) + ' feet.' },
  ];

  function cards(list, pics) {
    return list.filter(Boolean).flatMap((card) => {
      if (card.if && !pics.byId[card.if]) return [];
      try { return [{ ...card, text: card.text() }]; } catch (e) { return []; }
    });
  }

  // ---- Credits ---------------------------------------------------------------
  const about = [
    'The color photos were taken from aircraft for the U.S. Department of Agriculture, between July and September. The 2023 photo is the sharpest of them. The black-and-white photos are county mosaics kept by the Iowa Department of Natural Resources; the exact year of each is not recorded here.',
    'The ground, treetop and trail pictures come from a laser survey flown for the U.S. Geological Survey and the State of Iowa in April 2020, before the leaves came out. A laser can reach the ground between the branches, so it shows the land under the woods.',
    'The spring photo with no leaves is shown from Esri\u2019s World Imagery service (source: Esri, Vantor, Earthstar Geographics, and the GIS User Community). It is not stored here, so it needs an internet connection.',
    'The 1906 and 1981 maps are U.S. Geological Survey topographic maps, and the 1975 photo is a U.S. Geological Survey photo map.',
    '\u201cThe surveyors\u2019 map\u201d combines the General Land Office plats of this land, dated 1848, with the plant cover the surveyors recorded, both from the State of Iowa\u2019s collection.',
    'Soil names, areas and corn ratings are from the USDA Natural Resources Conservation Service soil survey. The colors are the typical ones in the USDA\u2019s description of each soil, not samples from this farm. Land cover is the U.S. Geological Survey\u2019s Annual National Land Cover Database.',
    '\u201cFollow the water\u201d is a model worked out here from the shape of the ground in the laser survey. It does not show observed drainage or proven underground connections.',
    'The tornado line joins the start and end points in the Storm Prediction Center\u2019s records, which are part of the National Weather Service.',
    'Sinkholes are from the Iowa Department of Natural Resources inventory, which does not list every one. Their depths were measured here from the laser survey and are approximate.',
    'Property lines are from county parcel records of December 2026. They are drawn for reference and are not a survey. Acres given here are measured on the map, not taken from deeds.',
    'Sources: USDA National Agriculture Imagery Program (photos since 2008); USDA Natural Resources Conservation Service (SSURGO soil survey, with soil descriptions from the ncss-tech Soil Knowledge Base); U.S. Geological Survey (3D Elevation Program laser survey, 1906 and 1981 maps, 1975 photo map, National Land Cover Database); University of Northern Iowa GeoTREE Center (ground model); Iowa Department of Natural Resources (1930s\u20131970s photos, sinkholes, bedrock); Iowa State University and Iowa Department of Natural Resources (General Land Office plats and plant cover); the treaties of 1830, 1832 and 1846, and Royce\u2019s map of Native land cessions; NOAA Storm Prediction Center (tornado); Esri World Imagery (spring photo); Winneshiek County (parcel outlines).',
    '<a href="sersland-farm.gpx" download>Download the trail as a GPX file</a>',
  ];

  async function load(meta) {
    let stats = {};
    try {
      const r = await fetch('data/stats.json');
      if (r.ok) stats = await r.json();
    } catch (e) { /* cards that need a number are left out */ }
    const pics = pictures(meta), first = pics && pics.photos[0];
    return { stats, pictures: pics, views, places, loose, about, say: speech(stats),
      credit: 'Photos: USDA · Laser survey: USGS, State of Iowa',
      tour: pics ? cards(tourCards(stats, first.kind === 'bw' && first.label), pics) : [],
      facts: pics ? cards(factCards(stats), pics) : [] };
  }
  root.FarmContent = { load };
})(window);
