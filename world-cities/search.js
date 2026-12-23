const LIMIT = 8;
const LETTERS = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', þ: 'th', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', ə: 'a', '’': '', "'": '', 'ʻ': '', '‘': '' };
/** Lets "sao paulo" find São Paulo and "lodz" find Łódź. */
const plain = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[łøđðþßæœıə’'ʻ‘]/g, c => LETTERS[c]).replace(/[-.,\s]+/g, ' ').trim();

/** A search box with a list of suggestions below it. Cities must come most important first. */
export class Search {
  #cities = []; #matches = []; #active = -1;

  constructor(input, list, onChoose) {
    this.input = input; this.list = list; this.onChoose = onChoose;
    input.addEventListener('input', () => this.#update());
    input.addEventListener('focus', () => this.#update());
    input.addEventListener('blur', () => this.#hide());
    input.addEventListener('keydown', event => this.#key(event));
    // Keep focus in the box while a suggestion is being clicked.
    list.addEventListener('pointerdown', event => event.preventDefault());
    list.addEventListener('click', event => {
      const item = event.target.closest('[role=option]');
      if (item) this.#choose(this.#matches[[...list.children].indexOf(item)]);
    });
  }

  setCities(cities) {
    this.#cities = cities.map(city => ({ city, name: plain(city.name), full: plain(`${city.name} ${city.region} ${city.country}`), short: city.shortRegion && plain(`${city.name} ${city.shortRegion}`) }));
    if (document.activeElement === this.input) this.#update();
  }

  #find(text) {
    const query = plain(text);
    if (!query) return [];
    const ranked = [[], [], []];
    for (const entry of this.#cities) {
      const rank = entry.name === query || entry.short === query ? 0 : entry.full.startsWith(query) || entry.short.startsWith(query) ? 1 : entry.full.includes(` ${query}`) && entry.name.includes(query.split(' ')[0]) ? 2 : -1;
      if (rank >= 0 && ranked[rank].length < LIMIT) ranked[rank].push(entry.city);
    }
    return ranked.flat().slice(0, LIMIT);
  }

  #update() {
    this.#matches = this.#find(this.input.value);
    if (!this.input.value.trim() || !this.#cities.length) return this.#hide();
    this.list.replaceChildren(...this.#matches.map((city, i) => {
      const item = document.createElement('li'), name = document.createElement('b'), place = document.createElement('span');
      item.id = `result-${i}`;
      item.setAttribute('role', 'option');
      name.textContent = city.name;
      place.textContent = [city.region, city.country].filter(Boolean).join(', ');
      item.append(name, place);
      return item;
    }));
    if (!this.#matches.length) {
      const none = document.createElement('li');
      none.className = 'none';
      none.textContent = 'No city by that name on this map.';
      this.list.append(none);
    }
    this.list.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
    this.#activate(this.#matches.length ? 0 : -1);
  }

  #activate(index) {
    this.#active = index;
    [...this.list.querySelectorAll('[role=option]')].forEach((item, i) => {
      item.setAttribute('aria-selected', String(i === index));
      if (i === index) item.scrollIntoView({ block: 'nearest' });
    });
    if (index < 0) this.input.removeAttribute('aria-activedescendant'); else this.input.setAttribute('aria-activedescendant', `result-${index}`);
  }

  #key(event) {
    const count = this.#matches.length;
    if (this.list.hidden) return;
    if (event.key === 'ArrowDown' && count) this.#activate((this.#active + 1) % count);
    else if (event.key === 'ArrowUp' && count) this.#activate((this.#active - 1 + count) % count);
    else if (event.key === 'Enter' && count) this.#choose(this.#matches[this.#active]);
    else if (event.key === 'Escape') this.#hide();
    else return;
    event.preventDefault();
  }

  #choose(city) {
    this.input.value = city.name;
    this.#hide();
    this.input.blur();
    this.onChoose(city);
  }

  #hide() {
    this.list.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
  }
}
