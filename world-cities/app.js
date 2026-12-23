import { Card } from './card.js';
import { FIRST_LEVEL, LEVEL_STEP, WorldMap } from './map.js';
import { Search } from './search.js';

const $ = id => document.getElementById(id);
const loadJson = async url => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
};

const map = new WorldMap($('map'));
const card = new Card($('card'), map);

map.onPick = city => {
  if (city) card.open(city); else if (card.city) card.close();
};
map.onMove = () => {
  card.follow();
  $('zoom-in').disabled = map.atClosest;
  $('zoom-out').disabled = map.atWidest;
};
const extras = { detail: 'data/countries-10m.json', lakes: 'data/lakes.json', states: 'data/us-states-10m.json' }, asked = new Set();
map.land.onNeed = name => {
  if (asked.has(name)) return;
  asked.add(name);
  // The map works without these. If one fails to load, the next move asks again.
  loadJson(extras[name]).then(topology => map.setExtra(name, topology)).catch(() => asked.delete(name));
};

const search = new Search($('search'), $('results'), city => {
  const zoom = Math.max(map.zoom, 6, Math.min(10, city.labelZoom));
  card.open(city, 256 * 2 ** zoom);
});

$('zoom-in').onclick = () => map.zoomBy(2);
$('zoom-out').onclick = () => map.zoomBy(0.5);
$('zoom-world').onclick = () => { if (card.city) card.close(); map.showWorld(); };

/**
 * The file holds one row per city, largest first: name, article, region, country, latitude, longitude, population, capital,
 * dot level, label level, flip level. The article is 0 if it is titled with the name alone, 1 if with "name, region", or else its
 * title. Region 0 is none. Levels say from which zoom there is room: 1 is the widest, a negative label goes on the left,
 * and a label with a flip level goes to the other side from there on.
 */
function readCities({ countries, regions, abbreviations, cities }) {
  const zoom = level => level ? FIRST_LEVEL + (Math.abs(level) - 1) * LEVEL_STEP : Infinity;
  return cities.map(([name, title, regionNumber, country, lat, lon, population, capital, dot, label, flip]) => {
    const region = regions[regionNumber - 1] ?? '', article = title === 0 ? name : title === 1 ? `${name}, ${region}` : title;
    return {
      name, article, region, country: countries[country], shortRegion: abbreviations[region.replace(/^.*, /, '')] ?? '',
      lat, lon, population, capital: !!capital, dotZoom: zoom(dot), labelZoom: zoom(label), labelSide: Math.sign(label) || 1, flipZoom: zoom(flip),
    };
  });
}

try {
  const outlines = loadJson('data/countries-50m.json').then(topology => map.setCountries(topology));
  const cities = readCities(await loadJson('data/cities.json'));
  await outlines;
  map.setCities(cities);
  search.setCities(cities);
  $('status').textContent = `Pick a city for quick facts. Zoom in to see more of all ${cities.length.toLocaleString('en')}.`;
} catch (error) {
  console.error(error);
  $('status').textContent = 'The map couldn’t be loaded. Check your connection, then reload the page.';
}
