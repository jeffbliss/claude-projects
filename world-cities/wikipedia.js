// Everything shown about a city is read live from English Wikipedia: the page summary (opening paragraph and
// photo) and the infobox, the fact table at the top right of an article.
const SITE = 'https://en.wikipedia.org';
const slug = title => encodeURIComponent(title.replaceAll(' ', '_'));
const cache = new Map();
const SUPERSCRIPT = { 2: '²', 3: '³' };

export const articleUrl = title => `${SITE}/wiki/${slug(title)}`;

/**
 * Returns two promises, because the summary usually arrives well before the facts:
 * summary, { url, extract, photo }, and facts, [{ label, value }]. Failures are forgotten, so they can be retried.
 */
export function lookUp(title) {
  if (!cache.has(title)) {
    const lookup = { summary: loadSummary(title), facts: loadFacts(title) };
    for (const part of Object.values(lookup)) part.catch(() => cache.delete(title));
    cache.set(title, lookup);
  }
  return cache.get(title);
}

async function loadSummary(title) {
  const summary = await getJson(`${SITE}/api/rest_v1/page/summary/${slug(title)}`);
  return {
    url: summary.content_urls?.desktop?.page ?? articleUrl(title),
    extract: shorten((summary.extract ?? '').replace(/\b([kc]?m|mi)([23])\b/g, (_, unit, power) => unit + SUPERSCRIPT[power])),
    photo: readPhoto(summary),
  };
}

async function loadFacts(title) {
  const query = new URLSearchParams({ action: 'parse', page: title, section: 0, prop: 'text', redirects: 1, format: 'json', formatversion: 2, disableeditsection: 1, maxage: 3600, smaxage: 3600, origin: '*' });
  return readFacts((await getJson(`${SITE}/w/api.php?${query}`)).parse?.text ?? '');
}

/**
 * Wikipedia turns requests away for a moment when one network sends many. Browsers report that as a plain network
 * error, because the refusal lacks the header that lets a page read it. So unless the device is offline, wait and retry.
 */
async function getJson(url, pauses = [1500, 4000]) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(error => ({ error }));
  if (response.ok) return response.json();
  const temporary = response.error ? response.error.name !== 'TimeoutError' && navigator.onLine : response.status === 429;
  if (!temporary || !pauses.length) throw response.error ?? new Error(`Wikipedia answered ${response.status}`);
  await new Promise(resolve => setTimeout(resolve, pauses[0]));
  return getJson(url, pauses.slice(1));
}

function readPhoto({ thumbnail, originalimage }) {
  if (!thumbnail) return null;
  const path = new URL(originalimage?.source ?? thumbnail.source).pathname.split('/');
  const file = path.includes('thumb') ? path.at(-2) : path.at(-1);
  return {
    src: thumbnail.source,
    // The file page credits the photographer and states the photo's licence.
    page: `${SITE}/wiki/File:${file}`,
    // Flags, seals and locator maps must not be cropped the way a photo can be.
    emblem: /\.(svg|png|gif)$/i.test(file),
  };
}

/** Cuts long openings at the end of a sentence, without mistaking "St. Louis" for one. */
export function shorten(text, limit = 330) {
  if (text.length <= limit) return text;
  const head = text.slice(0, limit);
  const end = [...head.matchAll(/[a-z0-9)”"]{2}\.(?= [A-Z])/g)].at(-1);
  return end && end.index > 80 ? head.slice(0, end.index + 3) : `${head.slice(0, head.lastIndexOf(' '))}…`;
}

// ---- Infobox

/** Turns the infobox into the handful of facts worth showing in a popup: [{ label, value }]. */
export function readFacts(html) {
  const box = new DOMParser().parseFromString(html, 'text/html').querySelector('table.infobox');
  if (!box) return [];
  const rows = readRows(box);
  const row = (group, label) => rows.find(r => group.test(r.group) && label.test(r.label));
  const firstOf = (group, labels) => labels.reduce((found, label) => found ?? row(group, label), undefined);
  // Infoboxes list several extents. Prefer the city itself, then whatever single figure is given.
  const SELF = [/^$/, /^(capital |federal |independent |special )?city\b(?! rank)/i, /^city proper/i, /^total/i, /^(town|municipality|commune|megacity|capital|metropolis)\b/i, /^(?!.*(rank|density|metro|land|water|demonym|percent|%)).+/i];
  const year = r => r && `${r.group} ${r.label}`.match(/\b(1[89]|20)\d\d\b/)?.[0];
  const dated = (name, r) => year(r) ? `${name} (${year(r)})` : name;

  const population = firstOf(/^population/i, SELF);
  const metro = row(/^population/i, /^metro/i);
  const picks = [
    [dated('Population', population), population],
    [dated('Metro population', metro), metro !== population && metro],
    ['Area', firstOf(/^area(?! code)/i, SELF)],
    ['Elevation', row(/^elevation/i, /^(?!.*rank)/i)],
    ['Founded', row(/^(founded|established|settled|first settled|foundation|incorporated|first mention)/i, /^$/)],
    ['Mayor', row(/./, /^((lord|executive|governing|metropolitan|city) )?mayor\b/i) ?? row(/^((lord|executive|governing|metropolitan|city) )?mayor\b/i, /^$/)],
    ['Time zone', row(/^time ?zone/i, /^$/)],
    ['Demonym', row(/^demonym/i, /^$/)],
  ];
  return picks.filter(([, r]) => r && r.value).map(([label, { value }]) => ({
    label,
    // Drop national rankings such as "(US: 3rd)". Demonyms come with every gender and language, so keep the first.
    value: clip(label === 'Demonym' ? value.match(/^[^,;(]*/)[0].trim() || value : value.replace(/ \((\w+: )?\d+(st|nd|rd|th)\)/g, '')),
  }));
}

/** Flattens the table: "Population (2020)" followed by "• City 8,804,190" becomes { group, label, value }. */
function readRows(box) {
  box.querySelectorAll('style, script, sup.reference, .noprint, .mw-ref, [style*="display:none"], [style*="display: none"]').forEach(node => node.remove());
  box.querySelectorAll('sup').forEach(node => { node.textContent = SUPERSCRIPT[node.textContent.trim()] ?? node.textContent; });
  box.querySelectorAll('br').forEach(node => node.replaceWith(', '));
  box.querySelectorAll('li').forEach(node => node.append(', '));
  const rows = [];
  let group = '';
  for (const tr of box.rows) {
    const [head, data] = ['th', 'td'].map(tag => tr.querySelector(`:scope > ${tag}`));
    if (!head) continue;
    const label = clean(head.textContent);
    const nested = /^[•·-]/.test(label);
    if (!nested) group = label;
    if (data) rows.push({ group, label: nested ? label.replace(/^[•·-]\s*/, '') : '', value: clean(data.textContent) });
  }
  return rows;
}

const clean = text => text
  .replace(/\[[^\]]{1,20}\]/g, '')
  .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
  .replace(/\s+/g, ' ')
  .replace(/(\s*,)+/g, ',')
  .replace(/:,/g, ':')
  .replace(/^[\s,]+|[\s,]+$/g, '');

const clip = (text, limit = 70) => text.length <= limit ? text : `${text.slice(0, text.lastIndexOf(' ', limit)).replace(/[\s,(]+$/, '')}…`;
