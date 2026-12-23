import { articleUrl, lookUp } from './wikipedia.js';

const GAP = 18, MARGIN = 12;
const sheet = matchMedia('(max-width: 40rem)');

const ICON = {
  close: 'M5 5l10 10M15 5L5 15',
  out: 'M8 4H4v12h12v-4M11 4h5v5M16 4l-7 7',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICON[name]);
  svg.append(path);
  return svg;
}

/** Builds an element. Text always goes in as text, never as markup, because it comes from Wikipedia. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(child => child !== null));
  return node;
}

/** The popup for one city. It follows its dot around the map, or sits along the bottom edge on phones. */
export class Card {
  city = null;
  #side = 'right';
  #lookup = null;

  constructor(root, map) {
    this.root = root; this.map = map;
    addEventListener('keydown', event => { if (event.key === 'Escape' && this.city && !event.defaultPrevented) this.close(); });
    // Its height changes as facts arrive.
    new ResizeObserver(() => this.follow()).observe(root);
  }

  open(city, size) {
    this.city = city;
    this.map.select(city, sheet.matches);
    this.root.hidden = false;
    this.#render(city);
    this.#makeRoom(size);
    this.root.focus({ preventScroll: true });
    this.#load(city);
  }

  close() {
    this.city = null;
    this.map.select(null);
    this.root.hidden = true;
    this.map.focus();
  }

  /** Fills the popup in as each part of the article arrives. */
  #load(city) {
    const lookup = lookUp(city.article), parts = { summary: null, facts: null };
    for (const name of Object.keys(parts)) {
      lookup[name].then(value => ({ value }), () => ({ failed: true })).then(part => {
        parts[name] = part;
        if (city === this.city && lookup === this.#lookup) this.#render(city, parts);
      });
    }
    this.#lookup = lookup;
  }

  #render(city, { summary = null, facts = null } = {}) {
    const article = summary?.value, photo = article?.photo, failed = summary?.failed || facts?.failed;
    const link = el('a', { className: 'article', href: article?.url ?? articleUrl(city.article), target: '_blank', rel: 'noopener' }, 'Read more on Wikipedia', icon('out'));
    const close = el('button', { type: 'button', className: 'close', onclick: () => this.close() }, icon('close'));
    close.setAttribute('aria-label', 'Close');
    const hadFocus = this.root.contains(document.activeElement);
    this.root.classList.toggle('no-photo', !photo);
    this.root.replaceChildren(
      el('div', { className: 'scroll' },
        photo ? this.#photo(photo, city) : null,
        el('div', { className: 'text' },
          el('h2', { id: 'card-name' }, city.name),
          el('p', { className: 'place' }, [city.region, city.country === city.name ? '' : city.country].filter(Boolean).join(', ')),
          facts ? this.#facts(facts.value ?? []) : this.#skeleton(),
          article?.extract ? el('p', { className: 'extract' }, article.extract) : null,
          failed && summary && facts ? this.#problem(city, summary.failed && facts.failed) : null)),
      el('div', { className: 'more' }, link,
        el('small', {}, 'Text from Wikipedia, ', el('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener' }, 'CC BY-SA 4.0'), photo ? '. ' : '.',
          photo ? el('a', { href: photo.page, target: '_blank', rel: 'noopener' }, 'Photo credit') : null, photo ? '.' : null)),
      close);
    this.root.setAttribute('aria-busy', String(!summary || !facts));
    if (hadFocus) this.root.focus({ preventScroll: true });
    this.follow();
  }

  #photo({ src, page, emblem }, city) {
    const image = el('img', { src, alt: `${city.name}, from its Wikipedia article` });
    const link = el('a', { className: emblem ? 'photo emblem' : 'photo', href: page, target: '_blank', rel: 'noopener' }, image);
    image.onerror = () => { link.remove(); this.root.classList.add('no-photo'); };
    return link;
  }
  #facts(facts) {
    return facts.length ? el('dl', {}, ...facts.map(({ label, value }) => el('div', {}, el('dt', {}, label), el('dd', {}, value)))) : null;
  }
  #skeleton() {
    return el('div', { className: 'skeleton' }, el('span', { className: 'unseen' }, 'Loading facts from Wikipedia'), el('i'), el('i'), el('i'));
  }
  #problem(city, everything) {
    return el('div', { className: 'problem' },
      everything ? 'Wikipedia couldn’t be reached. Check your connection, then try again.' : 'Some of the facts couldn’t be loaded from Wikipedia.',
      el('button', { type: 'button', onclick: () => { this.#render(city); this.#load(city); } }, 'Try again'));
  }

  // ---- Position

  /**
   * Picks the side with space, and moves the map if the city or its popup would be cut off.
   * Given a size, the map also flies in to that size, with the city as near the centre as its popup allows.
   */
  #makeRoom(size) {
    const { map, city } = this, { width, height } = map;
    const [x, y] = size ? [width / 2, height / 2] : map.locate(city);
    let toX = x, toY = y;
    if (sheet.matches) {
      const top = 88, bottom = height * 0.38 - 28;
      if (y < top || y > bottom) toY = (top + bottom) / 2;
      toX = Math.max(40, Math.min(width - 120, x));
    } else {
      const need = this.root.offsetWidth + GAP + MARGIN;
      this.#side = x + need <= width || x < width / 2 || size ? 'right' : 'left';
      toX = this.#side === 'right' ? Math.min(x, width - need) : Math.max(x, need);
      toY = Math.max(40, Math.min(height - 60, y));
    }
    if (!size && Math.hypot(toX - x, toY - y) < 1) return;
    size ??= map.size;
    map.flyTo({ cx: city.x - (toX - width / 2) / size, cy: city.y - (toY - height / 2) / size, size });
  }

  follow() {
    if (!this.city || sheet.matches) return;
    const { map, root } = this, [x, y] = map.locate(this.city), { offsetWidth: w, offsetHeight: h } = root;
    // Stay on screen for as long as the arrow can still reach the dot.
    let top = Math.max(MARGIN, Math.min(map.height - h - MARGIN, y - h / 2));
    top = Math.max(y - h + 24, Math.min(y - 24, top));
    root.dataset.side = this.#side;
    root.style.setProperty('--arrow', `${y - top}px`);
    root.style.transform = `translate(${Math.round(this.#side === 'right' ? x + GAP : x - GAP - w)}px, ${Math.round(top)}px)`;
  }
}
