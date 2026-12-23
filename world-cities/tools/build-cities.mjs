// Builds data/cities.json: every city of 15,000 people or more, and every capital, with its English Wikipedia article.
//
//   node tools/build-cities.mjs [download folder]
//
// Places and populations come from GeoNames (CC BY 4.0). Wikidata (CC0) says which article describes each place.
// Downloads are kept in the given folder, so a second run with the same folder needs no network.
// Behind a proxy, set NODE_USE_ENV_PROXY=1.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIN_POPULATION = 15000;
const GEONAMES = 'https://cdn.jsdelivr.net/npm/all-the-cities@3.1.0/cities.pbf';
const WIKIDATA = 'https://query.wikidata.org/sparql';
const OUTPUT = new URL('../data/cities.json', import.meta.url);
const folder = process.argv[2] ?? join(tmpdir(), 'city-atlas');
await mkdir(folder, { recursive: true });

// Places that can't be matched automatically: the name is too far from the English one, or GeoNames puts them somewhere else.
const ENGLISH = {
  'DE Köln': 'Cologne', 'DE Nürnberg': 'Nuremberg', 'BE Gent': 'Ghent', 'IT Padova': 'Padua', 'ES Gasteiz / Vitoria': 'Vitoria-Gasteiz', 'ES Donostia / San Sebastián': 'San Sebastián',
  'SA Al Hufūf': 'Hofuf', 'SA Al Jubayl': 'Jubail', 'LY Az Zāwīyah': 'Zawiya, Libya', 'CC West Island': 'West Island, Cocos (Keeling) Islands',
  'CN Puyang': 'Puyang', 'CN Zhongshan': 'Zhongshan', 'CN Changzhi': 'Changzhi', 'KR Masan': 'Masan', 'VN Cần Thơ': 'Cần Thơ', 'NG Lekki': 'Lekki', 'GH Takoradi': 'Sekondi-Takoradi',
  'MT Valletta': 'Valletta', 'VA Vatican City': 'Vatican City', 'NR Yaren': 'Yaren District',
};
const COUNTRIES = { CD: 'DR Congo', CG: 'Republic of the Congo', HK: 'Hong Kong', MO: 'Macau', MM: 'Myanmar', TR: 'Turkey', PS: 'Palestine', XK: 'Kosovo', CI: 'Ivory Coast', CZ: 'Czech Republic', VC: 'Saint Vincent and the Grenadines', GS: 'South Georgia and the South Sandwich Islands' };

// ---- Downloads

async function download(name, url, options) {
  const file = join(folder, name);
  try { return await readFile(file); } catch { /* Not downloaded yet. */ }
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(90000), ...options }).catch(error => ({ status: error.message }));
    const body = response.ok && Buffer.from(await response.arrayBuffer());
    // Wikidata stops a slow query after a minute and puts the error after the rows sent so far.
    if (body && !body.subarray(-4000).includes('Exception')) { await writeFile(file, body); return body; }
    if (attempt === 4) throw new Error(`${name}: ${body ? 'cut short' : response.status}`);
    await new Promise(resolve => setTimeout(resolve, 1000 * (Number(response.headers?.get('retry-after')) || 5 * attempt)));
  }
}

async function wikidata(name, query) {
  const headers = { Accept: 'text/csv', 'User-Agent': 'city-atlas-build/1.0' };
  const csv = await download(`${name}.csv`, WIKIDATA, { method: 'POST', headers, body: new URLSearchParams({ query }) });
  return csv.toString().trim().split(/\r?\n/).slice(1).map(line => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => m[1]?.replaceAll('""', '"') ?? m[2]));
}

/** Runs jobs a few at a time, to go easy on Wikidata. */
async function inTurn(jobs, atOnce = 3) {
  const results = [], queue = [...jobs.entries()];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let next; (next = queue.shift());) { results[next[0]] = await next[1](); process.stdout.write('.'); }
  }));
  console.log();
  return results.flat();
}

// ---- GeoNames, in the compact format of the all-the-cities package

function readGeoNames(bytes) {
  const places = [];
  let at = 0, lat = 0, lon = 0;
  const varint = () => { let value = 0, unit = 1, byte; do { byte = bytes[at++]; value += (byte & 127) * unit; unit *= 128; } while (byte & 128); return value; };
  const signed = () => { const n = varint(); return n % 2 ? -(n + 1) / 2 : n / 2; };
  while (at < bytes.length) {
    const end = varint() + at, place = { population: 0 };
    while (at < end) {
      const tag = varint(), field = tag >> 3;
      if ((tag & 7) === 2) {
        const length = varint(), text = bytes.toString('utf8', at, at += length);
        if (field === 2) place.name = text; else if (field === 3) place.code = text; else if (field === 7) place.kind = text;
      } else if (field === 1) place.id = signed();
      else if (field === 10) place.lon = (lon += signed()) / 1e5;
      else if (field === 11) place.lat = (lat += signed()) / 1e5;
      else if (field === 9) place.population = varint(); else varint();
    }
    places.push(place);
  }
  return places;
}

// ---- Matching

const LETTERS = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i' };
const plain = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[łøđðßæœı]/g, c => LETTERS[c]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** "Springfield, Missouri" and "Mila (city)" without the part that tells them from their namesakes. */
const bare = title => title.replace(/ \([^)]*\)$/, '').replace(/, .*$/, '');
const key = name => plain(bare(name)).replace(/^(city|municipality|ciudad) (of|de) /, '').replace(/ (city|si|shi|municipality|town)$/, '').replaceAll(' ', '');
const AREA = / (sub)?(district|county|prefecture|municipality|mandal|upazila|canton|governorate|regency|township|tehsil|taluk)$/i;
const isArea = title => AREA.test(title.replace(/, .*$/, '')) || /\((sub)?(district|municipality|prefecture|canton|community development block)\)$/i.test(title);
const NOT_A_PLACE = /\b(station|airport|river|university|constituency|electoral|historic district|group of|fortress|language|people|diocese|archdiocese|eparchy|railway|arrondissement of|department|province|region|list of|metropolitan area)\b/i;

const distance = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos(a.lat * Math.PI / 180));
const readPoint = text => { const m = /Point\((\S+) (\S+)\)/i.exec(text ?? ''); return m && { lon: +m[1], lat: +m[2] }; };

function similar(a, b) {
  if (a.length < 5 || b.length < 5) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;
  const allowed = Math.max(a.length, b.length) > 8 ? 2 : 1;
  if (Math.abs(a.length - b.length) > allowed) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= allowed;
}

/** The article that best describes a place, or undefined. */
function findArticle(place, linked, nearby) {
  const name = key(place.name);
  let best, bestScore = -Infinity;
  const consider = (article, isLinked) => {
    const away = article.lat === undefined ? 0 : distance(place, article), title = key(article.title.replace(AREA, ''));
    if (NOT_A_PLACE.test(article.title.replace(/, .*$/, '')) || away > (isLinked ? 60 : 30)) return;
    const same = title === name;
    if (!isLinked && !same && !(away < 12 && similar(title, name))) return;
    const sizeGap = article.population && place.population ? Math.min(2, Math.abs(Math.log(article.population / place.population)) / 2) : 0.7;
    const score = (isLinked ? 3 : 0) + (same ? 3 : 0) - (isArea(article.title) ? 4 : 0) - away / 15 - sizeGap;
    if (score > bestScore) { best = article; bestScore = score; }
  };
  for (const article of linked) consider(article, true);
  for (const article of nearby) consider(article, false);
  return best;
}

// ---- Build

const all = readGeoNames(await download('geonames.pbf', GEONAMES));
// PPLA to PPLA5 are seats of government, PPLC capitals. This leaves out neighbourhoods, ruins and abandoned places.
const places = all.filter(p => /^PPL(A\d?|C|G)?$/.test(p.kind) && (p.population >= MIN_POPULATION || p.kind === 'PPLC') && !/ \d\d$/.test(p.name)).sort((a, b) => b.population - a.population);
console.log(`${places.length} places in GeoNames`);

const ARTICLE = '?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.';
const BATCH = 500;
const links = await inTurn(Array.from({ length: Math.ceil(places.length / BATCH) }, (_, i) => () => wikidata(`links-${i}`,
  `SELECT ?id ?title ?point WHERE { VALUES ?id { ${places.slice(i * BATCH, (i + 1) * BATCH).map(p => `"${p.id}"`).join(' ')} } ?item p:P1566/ps:P1566 ?id. ${ARTICLE} OPTIONAL { ?item wdt:P625 ?point } }`)));
// Narrow enough for each query to finish inside Wikidata's one-minute limit.
const BOUNDS = [10000, 12000, 14000, 17000, 20000, 25000, 30000, 34500, 40000, 50000, 65000, 80000, 100000, 125000, 155000, 200000, 300000, 550000, 1000000, 100000000];
const settled = await inTurn(BOUNDS.slice(1).map((below, i) => () => wikidata(`population-${BOUNDS[i]}`,
  `SELECT ?title ?point ?population WHERE { hint:Query hint:optimizer "None". ?item wdt:P1082 ?population. hint:Prior hint:rangeSafe true. FILTER(?population >= ${BOUNDS[i]}.0 && ?population < ${below}.0) ?item wdt:P625 ?point. ${ARTICLE} }`)));

const articles = new Map(), grid = new Map();
const square = (lat, lon) => `${Math.round(lat)} ${Math.round(lon)}`;
for (const [title, point, population] of settled) {
  const known = articles.get(title), where = readPoint(point);
  if (known) known.population = Math.max(known.population, +population);
  else if (where) {
    const article = { title, ...where, population: +population };
    articles.set(title, article);
    const at = square(article.lat, article.lon);
    grid.set(at, [...grid.get(at) ?? [], article]);
  }
}
const linksById = Map.groupBy(links.map(([id, title, point]) => ({ id: +id, title, ...readPoint(point), population: articles.get(title)?.population })), link => link.id);
const around = ({ lat, lon }) => [-1, 0, 1].flatMap(a => [-1, 0, 1].flatMap(b => grid.get(square(lat + a, lon + b)) ?? []));

const countries = [], cities = [], seen = new Set(), unmatched = [];
const countryNames = new Intl.DisplayNames('en', { type: 'region' });
for (const place of places) {
  const english = ENGLISH[`${place.code} ${place.name}`];
  const article = english ? articles.get(english) ?? { title: english } : findArticle(place, linksById.get(place.id) ?? [], around(place));
  if (!article) { unmatched.push(place); continue; }
  if (seen.has(article.title)) continue;
  seen.add(article.title);
  const country = COUNTRIES[place.code] ?? countryNames.of(place.code).replace('St. ', 'Saint ').replace(' & ', ' and ');
  if (!countries.includes(country)) countries.push(country);
  let name = bare(article.title);
  if (key(name.replace(AREA, '')) === key(place.name)) name = name.replace(AREA, '');
  // GeoNames sometimes gives a town the population of its region. Wikidata's figure is the largest it has, so it is a fair ceiling.
  const { population: ceiling } = article;
  const population = place.population && !(ceiling && place.population / ceiling > 4) ? place.population : ceiling ?? 0;
  const { lat, lon } = english && article.lat !== undefined && distance(place, article) > 30 ? article : place;
  cities.push([name, article.title === name ? 0 : article.title, countries.indexOf(country), +lat.toFixed(3), +lon.toFixed(3), population, +(place.kind === 'PPLC')]);
}
cities.sort((a, b) => b[5] - a[5]);

await writeFile(OUTPUT, `{"countries":${JSON.stringify(countries)},\n"cities":[\n${cities.map(city => JSON.stringify(city)).join(',\n')}\n]}\n`);
console.log(`${cities.length} cities written. ${unmatched.length} places have no article, the largest being ${unmatched.slice(0, 40).map(p => `${p.name} (${p.code})`).join(', ')}.`);
console.log(`Capitals without an article: ${unmatched.filter(p => p.kind === 'PPLC').map(p => p.name).join(', ') || 'none'}.`);
