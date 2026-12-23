import { decodeCountries, project, tintCountries } from './geometry.js';
import { declutter, LABEL_OFFSET, LEVEL_STEP } from './declutter.js';

const FIRST_LEVEL = 1.5, MAX_ZOOM = 10, DETAIL_ZOOM = 5;
const TINTS = 5;
const [, NORTH] = project(0, 84), [, SOUTH] = project(0, -80);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const zoomOf = size => Math.log2(size / 256);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * A pannable, zoomable world map on a canvas.
 * The view is (cx, cy), the world coordinate at the centre of the screen, and size, the width of the world in pixels.
 */
export class WorldMap {
  shapes = []; detail = null; tint = new Map(); cities = []; shown = [];
  selected = null; hovered = null;
  onPick = () => {}; onMove = () => {}; onDetailNeeded = () => {};
  #canvas; #ctx; #colors; #frame = 0; #flight = null; #glide = null; #wheel = null;

  constructor(canvas) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d', { alpha: false });
    this.#readColors();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { this.#readColors(); this.draw(); });
    this.#resize();
    this.showWorld(false);
    addEventListener('resize', () => { this.#resize(); this.draw(); });
    this.#listen();
  }

  setCountries(topology) {
    this.tint = tintCountries(topology, TINTS);
    this.shapes = decodeCountries(topology);
    this.draw();
  }
  setDetail(topology) { this.detail = decodeCountries(topology); this.draw(); }

  async setCities(cities) {
    for (const city of cities) [city.x, city.y] = project(city.lon, city.lat);
    const widths = cities.map(city => { this.#ctx.font = this.#font(city); return this.#ctx.measureText(city.name).width; });
    this.cities = cities;
    for (const _ of declutter(cities, widths, FIRST_LEVEL, MAX_ZOOM)) {
      this.draw();
      await new Promise(resolve => setTimeout(resolve));
    }
    this.draw();
  }

  /** Marks a city. Its name can be left off when something beside it already says it. */
  select(city, named = true) { this.selected = city; this.nameSelected = named; this.draw(); }

  focus() { this.#canvas.focus({ preventScroll: true }); }

  // ---- View

  get zoom() { return zoomOf(this.size); }
  get atClosest() { return this.zoom >= MAX_ZOOM - 1e-6; }
  get atWidest() { return this.size <= this.#minSize + 1e-6; }
  get #minSize() { return this.width; }

  /** Where a city is on screen, using whichever copy of the world puts it nearest the centre. */
  locate({ x, y }) {
    const dx = x - this.cx;
    return [(dx - Math.round(dx)) * this.size + this.width / 2, (y - this.cy) * this.size + this.height / 2];
  }

  showWorld(animate = true) {
    // Tall screens can't fit the world's width without shrinking it to a strip, so they open on part of it.
    const size = clamp(this.height / 0.52, this.width, this.width * 2.2);
    const view = { cx: this.width < this.height ? 0.54 : 0.5, cy: 0.435, size };
    if (animate) this.flyTo(view); else { this.#setView(view); this.draw(); }
  }

  zoomBy(factor, x = this.width / 2, y = this.height / 2) {
    if (calm.matches) { this.#halt(); this.#zoomAt(this.size * factor, x, y); return this.draw(); }
    const from = this.#wheel?.size ?? this.size;
    this.#halt();
    this.#wheel = { size: clamp(from * factor, this.#minSize, 256 * 2 ** MAX_ZOOM), x, y };
    this.draw();
  }

  panBy(dx, dy) { this.flyTo({ cx: this.cx + dx / this.size, cy: this.cy + dy / this.size, size: this.size }, 300); }

  /** Smooth zooming and panning after van Wijk and Nuij: far trips rise, travel, then descend. */
  flyTo({ cx, cy, size }, duration) {
    this.#halt();
    size = clamp(size, this.#minSize, 256 * 2 ** MAX_ZOOM);
    const dx = (d => d - Math.round(d))(cx - this.cx), dy = this.#clampY(cy, size) - this.cy;
    const from = { cx: this.cx, cy: this.cy, w: 1 / this.size }, w1 = 1 / size, dist = Math.hypot(dx, dy) / this.width;
    const rho = 1.2, r = (sign, wa, wb, d) => { const b = (wb * wb - wa * wa + sign * rho ** 4 * d * d) / (2 * (sign > 0 ? wa : wb) * rho * rho * d); return Math.log(Math.sqrt(b * b + 1) - b); };
    let length, at;
    if (dist * this.size < 1e-3) {
      length = Math.abs(Math.log(w1 / from.w)) / rho;
      at = s => ({ u: s / (length || 1), w: from.w * Math.exp(Math.sign(w1 - from.w) * rho * s) });
    } else {
      const r0 = r(1, from.w, w1, dist), r1 = r(-1, from.w, w1, dist);
      length = (r1 - r0) / rho;
      at = s => ({ u: from.w / (rho * rho * dist) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)), w: from.w * Math.cosh(r0) / Math.cosh(rho * s + r0) });
    }
    const step = t => {
      const { u, w } = t < 1 ? at(length * (1 - (1 - t) ** 3)) : { u: 1, w: w1 };
      this.#setView({ cx: from.cx + dx * u, cy: from.cy + dy * u, size: 1 / w });
    };
    if (calm.matches) step(1); else this.#flight = { step, start: null, duration: duration ?? clamp(length * 450, 350, 1800) };
    this.draw();
  }

  #clampY(cy, size) {
    const half = this.height / 2 / size;
    return SOUTH - NORTH <= 2 * half ? (NORTH + SOUTH) / 2 : clamp(cy, NORTH + half, SOUTH - half);
  }
  #setView({ cx, cy, size }) {
    this.size = clamp(size, this.#minSize, 256 * 2 ** MAX_ZOOM);
    this.cx = cx - Math.floor(cx);
    this.cy = this.#clampY(cy, this.size);
  }
  #zoomAt(size, x, y) {
    size = clamp(size, this.#minSize, 256 * 2 ** MAX_ZOOM);
    const k = 1 / this.size - 1 / size;
    this.#setView({ cx: this.cx + (x - this.width / 2) * k, cy: this.cy + (y - this.height / 2) * k, size });
  }
  #halt() { this.#flight = this.#glide = this.#wheel = null; }

  #resize() {
    this.width = innerWidth; this.height = innerHeight;
    this.ratio = Math.min(devicePixelRatio || 1, 2.5);
    this.#canvas.width = Math.round(this.width * this.ratio);
    this.#canvas.height = Math.round(this.height * this.ratio);
    if (this.size) this.#setView(this);
  }

  // ---- Drawing

  #readColors() {
    const style = getComputedStyle(document.documentElement), read = name => style.getPropertyValue(`--${name}`).trim();
    this.#colors = Object.fromEntries(['sea', 'grid', 'coast', 'border', 'ice', 'ink', 'halo', 'dot', 'accent', 'font'].map(name => [name, read(name)]));
    this.#colors.land = Array.from({ length: TINTS }, (_, i) => read(`land-${i}`));
  }
  #font({ population, capital }, scale = 1) {
    const big = population >= 1e6 || capital;
    return `${big ? 600 : 400} ${(population >= 5e6 ? 15 : big ? 14 : 13) * scale}px ${this.#colors.font}`;
  }

  /** Redraws on the next frame, and keeps going for as long as something is moving. */
  draw() { this.#frame ||= requestAnimationFrame(now => { this.#frame = 0; this.#animate(now); this.#paint(); this.onMove(); }); }

  #animate(now) {
    if (this.#flight) {
      const flight = this.#flight;
      flight.start ??= now;
      const t = Math.min(1, (now - flight.start) / flight.duration);
      flight.step(t);
      if (t >= 1) this.#flight = null;
    } else if (this.#wheel) {
      const { size, x, y } = this.#wheel, gap = Math.log(size / this.size), done = Math.abs(gap) < 0.002;
      this.#zoomAt(done ? size : this.size * Math.exp(gap * 0.28), x, y);
      if (done) this.#wheel = null;
    } else if (this.#glide) {
      const glide = this.#glide, dt = Math.min(40, now - glide.time), fade = Math.exp(-dt / 220);
      this.#setView({ cx: this.cx - glide.vx * dt / this.size, cy: this.cy - glide.vy * dt / this.size, size: this.size });
      glide.vx *= fade; glide.vy *= fade; glide.time = now;
      if (Math.hypot(glide.vx, glide.vy) < 0.02) this.#glide = null;
    }
    if (this.#flight || this.#wheel || this.#glide) this.draw();
  }

  #paint() {
    const ctx = this.#ctx, { ratio, width, height, size } = this, colors = this.#colors;
    const left = this.cx - width / 2 / size, right = this.cx + width / 2 / size, top = this.cy - height / 2 / size, bottom = this.cy + height / 2 / size;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = colors.sea;
    ctx.fillRect(0, 0, width, height);
    this.#paintGrid(left, right, top, bottom);

    if (this.zoom >= DETAIL_ZOOM && !this.detail) this.onDetailNeeded();
    const shapes = this.zoom >= DETAIL_ZOOM && this.detail || this.shapes;
    ctx.lineJoin = 'round';
    for (let copy = Math.floor(left) - 1; copy <= Math.floor(right); copy++) {
      ctx.setTransform(ratio * size, 0, 0, ratio * size, ratio * (copy - left) * size, ratio * -top * size);
      const visible = shapes.filter(s => s.x1 + copy > left && s.x0 + copy < right && s.y1 > top && s.y0 < bottom);
      // The outer half of this stroke shows as a coastline. Borders between countries are drawn over the rest.
      ctx.strokeStyle = colors.coast; ctx.lineWidth = 2.2 / size;
      for (const s of visible) ctx.stroke(s.path);
      for (const s of visible) { ctx.fillStyle = s.country === 'Antarctica' ? colors.ice : colors.land[this.tint.get(s.country) ?? 0]; ctx.fill(s.path); }
      ctx.strokeStyle = colors.border; ctx.lineWidth = 0.7 / size;
      for (const s of visible) ctx.stroke(s.path);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.#paintCities();
  }

  #paintGrid(left, right, top, bottom) {
    const ctx = this.#ctx, step = [30, 15, 10, 5, 2, 1].find(s => s / 360 * this.size < 220) ?? 1;
    ctx.beginPath();
    for (let lon = Math.ceil((left - 0.5) * 360 / step) * step; lon <= (right - 0.5) * 360; lon += step) {
      const x = (lon / 360 + 0.5 - left) * this.size;
      ctx.moveTo(x, 0); ctx.lineTo(x, this.height);
    }
    for (let lat = -80; lat <= 80; lat += step) {
      const [, y] = project(0, lat);
      if (y > top && y < bottom) { ctx.moveTo(0, (y - top) * this.size); ctx.lineTo(this.width, (y - top) * this.size); }
    }
    ctx.strokeStyle = this.#colors.grid; ctx.lineWidth = 1;
    ctx.stroke();
  }

  #paintCities() {
    const ctx = this.#ctx, colors = this.#colors, level = Math.max(FIRST_LEVEL, Math.floor(this.zoom / LEVEL_STEP) * LEVEL_STEP);
    this.shown = [];
    for (const city of this.cities) {
      const special = city === this.selected || city === this.hovered;
      if (city.dotZoom > level && !special) continue;
      const [x, y] = this.locate(city);
      if (x < -200 || x > this.width + 200 || y < -20 || y > this.height + 20) continue;
      const named = city === this.selected ? this.nameSelected : special || city.labelZoom <= level;
      this.shown.push({ city, x, y, special, named, x0: x, x1: x });
    }
    // Largest cities last, and the city being pointed at on top of them all.
    this.shown.reverse().sort((a, b) => a.special - b.special);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const mark of this.shown) this.#paintDot(mark);
    for (const mark of this.shown) {
      if (!mark.named) continue;
      const { city, y, special } = mark, start = mark.x + LABEL_OFFSET * city.labelSide;
      ctx.font = this.#font(city, special ? 1.15 : 1);
      ctx.textAlign = city.labelSide > 0 ? 'left' : 'right';
      ctx.strokeStyle = colors.halo; ctx.lineWidth = special ? 5 : 3;
      ctx.globalAlpha = special ? 1 : 0.8;
      ctx.strokeText(city.name, start, y);
      ctx.globalAlpha = 1;
      ctx.fillStyle = special ? colors.accent : colors.ink;
      ctx.fillText(city.name, start, y);
      const end = start + ctx.measureText(city.name).width * city.labelSide;
      mark.x0 = Math.min(mark.x, end); mark.x1 = Math.max(mark.x, end);
      if (special) this.#paintDot(mark);
    }
  }

  #paintDot({ city, x, y, special }) {
    const ctx = this.#ctx, colors = this.#colors, { population } = city;
    const radius = (population >= 5e6 ? 4.5 : population >= 1e6 ? 3.75 : population >= 2e5 ? 3 : 2.5) + (special ? 2 : 0);
    ctx.beginPath();
    // National capitals are red squares, everything else is a ringed dot.
    if (city.capital) ctx.rect(x - radius, y - radius, radius * 2, radius * 2); else ctx.arc(x, y, radius, 0, 7);
    ctx.fillStyle = city.capital || special ? colors.accent : colors.dot;
    ctx.strokeStyle = city.capital || special ? colors.halo : colors.ink;
    ctx.lineWidth = 1.5;
    ctx.fill(); ctx.stroke();
  }

  // ---- Input

  /** The city under a point: the nearest dot within reach, or else a name. */
  #cityAt(x, y, reach) {
    let best = null, nearest = reach;
    for (const mark of this.shown) { const d = Math.hypot(mark.x - x, mark.y - y); if (d <= nearest) { nearest = d; best = mark.city; } }
    return best ?? this.shown.findLast(m => m.named && x >= m.x0 && x <= m.x1 && Math.abs(y - m.y) <= 9)?.city ?? null;
  }

  #hover(city) {
    if (city === this.hovered) return;
    this.hovered = city;
    this.#canvas.classList.toggle('over-city', !!city);
    this.draw();
  }

  #listen() {
    const canvas = this.#canvas, fingers = new Map();
    let moved = 0, trail = [];

    canvas.addEventListener('pointerdown', event => {
      if (event.button) return;
      canvas.setPointerCapture(event.pointerId);
      this.#halt();
      if (!fingers.size) { moved = 0; trail = []; } else moved = Infinity;
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
    });
    canvas.addEventListener('pointermove', event => {
      const { clientX: x, clientY: y } = event, last = fingers.get(event.pointerId);
      if (!last) { if (event.pointerType === 'mouse') this.#hover(this.#cityAt(x, y, 14)); return; }
      const [dx, dy] = [x - last[0], y - last[1]];
      moved += Math.hypot(dx, dy);
      if (moved < 6) return;
      this.#hover(null);
      canvas.classList.add('dragging');
      const others = [...fingers].filter(([id]) => id !== event.pointerId).map(([, at]) => at), share = 1 / fingers.size;
      this.#setView({ cx: this.cx - dx * share / this.size, cy: this.cy - dy * share / this.size, size: this.size });
      if (others.length) {
        const [ox, oy] = others[0], spread = Math.hypot(last[0] - ox, last[1] - oy);
        if (spread > 10) this.#zoomAt(this.size * Math.hypot(x - ox, y - oy) / spread, (x + ox) / 2, (y + oy) / 2);
        trail = [];
      } else {
        trail.push([event.timeStamp, x, y]);
        trail = trail.filter(([time]) => event.timeStamp - time < 90);
      }
      fingers.set(event.pointerId, [x, y]);
      this.draw();
    });
    const lift = event => {
      if (!fingers.delete(event.pointerId) || fingers.size) return;
      canvas.classList.remove('dragging');
      if (event.type === 'pointercancel') return;
      if (moved < 6) return this.onPick(this.#cityAt(event.clientX, event.clientY, event.pointerType === 'mouse' ? 14 : 24));
      const [first, last] = [trail[0], trail.at(-1)], dt = last?.[0] - first?.[0];
      if (dt > 0 && event.timeStamp - last[0] < 60 && !calm.matches) {
        this.#glide = { vx: (last[1] - first[1]) / dt, vy: (last[2] - first[2]) / dt, time: performance.now() };
        this.draw();
      }
    };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('pointerleave', () => { if (!fingers.size) this.#hover(null); });
    canvas.addEventListener('dblclick', event => { if (!this.#cityAt(event.clientX, event.clientY, 14)) this.zoomBy(2.5, event.clientX, event.clientY); });
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? 400 : 1);
      // Browsers report a trackpad pinch as a wheel event with ctrlKey set and small deltas.
      this.zoomBy(Math.exp(-clamp(pixels, -300, 300) * (event.ctrlKey ? 0.012 : 0.0028)), event.clientX, event.clientY);
    }, { passive: false });
    canvas.addEventListener('keydown', event => {
      const pan = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (pan) this.panBy(pan[0] * this.width / 4, pan[1] * this.height / 4);
      else if (event.key === '+' || event.key === '=') this.zoomBy(2);
      else if (event.key === '-') this.zoomBy(0.5);
      else return;
      event.preventDefault();
    });
  }
}
