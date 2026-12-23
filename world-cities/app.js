import { Card } from './card.js';
import { WorldMap } from './map.js';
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
map.onDetailNeeded = (() => {
  let asked = false;
  return () => {
    if (asked) return;
    asked = true;
    // The coarser outlines stay on screen if this fails, and the next move tries again.
    loadJson('data/countries-10m.json').then(topology => map.setDetail(topology)).catch(() => { asked = false; });
  };
})();

const search = new Search($('search'), $('results'), city => {
  const zoom = Math.max(map.zoom, Math.min(9, Math.max(6, city.dotZoom + 0.5)));
  card.open(city, 256 * 2 ** zoom);
});

$('zoom-in').onclick = () => map.zoomBy(2);
$('zoom-out').onclick = () => map.zoomBy(0.5);
$('zoom-world').onclick = () => { if (card.city) card.close(); map.showWorld(); };

/** The file holds one row per city, largest first: name, article (0 if the same as the name), country, lat, lon, population, capital. */
function readCities({ countries, cities }) {
  return cities.map(([name, article, country, lat, lon, population, capital]) => {
    article ||= name;
    // Titles such as "Springfield, Missouri" say which region a city is in.
    const region = article.startsWith(`${name}, `) ? article.slice(name.length + 2) : '';
    return { name, article, country: countries[country], region: region === countries[country] ? '' : region, lat, lon, population, capital: !!capital };
  });
}

try {
  const outlines = loadJson('data/countries-50m.json').then(topology => map.setCountries(topology));
  const cities = readCities(await loadJson('data/cities.json'));
  await Promise.all([outlines, document.fonts.ready]);
  map.setCities(cities);
  search.setCities(cities);
  $('status').textContent = `Pick a city for quick facts. Zoom in to see more of all ${cities.length.toLocaleString('en')}.`;
} catch (error) {
  console.error(error);
  $('status').textContent = 'The map couldn’t be loaded. Check your connection, then reload the page.';
}
