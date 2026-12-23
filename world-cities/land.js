import { decodeBorders, decodeCountries, decodeLakes, decodeStateLines, project, tintCountries } from './geometry.js';

const DETAIL_ZOOM = 5, FINE_ZOOM = 2.75; // From FINE_ZOOM on, the map shows US states and lakes.
const TINTS = 5, SMALLEST_LAKE = 14;     // Pixels across. Smaller lakes are only specks.
const MARGIN = 0.25, MAX_PIXELS = 16e6;  // iPads refuse canvases with more pixels than this.
const SHARPEN = 160;                     // Milliseconds for which a scaled picture will do while zooming.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Everything under the cities: sea, countries, lakes and borders.
 * Drawing it takes too long to repeat for every frame, so it is kept as a picture a little larger than the screen.
 * Moving the map moves the picture, and it is only drawn again when its edge comes up or the zoom has changed.
 */
export class Land {
  onNeed = () => {};
  #shapes = []; #borders = []; #extras = {}; #tint = new Map(); #colors;
  #picture = null; #ctx = document.createElement('canvas').getContext('2d', { alpha: false });

  readColors(read) {
    this.#colors = Object.fromEntries(['sea', 'grid', 'coast', 'border', 'state', 'ice'].map(name => [name, read(name)]));
    this.#colors.land = Array.from({ length: TINTS }, (_, i) => read(`land-${i}`));
    this.#picture = null;
  }

  setCountries(topology) {
    this.#tint = tintCountries(topology, TINTS);
    this.#shapes = decodeCountries(topology);
    this.#borders = decodeBorders(topology);
    this.#picture = null;
  }

  /** Outlines that only matter from some zoom on. They are asked for, through onNeed, when they first come up. */
  setExtra(name, topology) {
    const decode = { detail: t => ({ shapes: decodeCountries(t), borders: decodeBorders(t) }), lakes: decodeLakes, states: decodeStateLines };
    this.#extras[name] = decode[name](topology);
    this.#picture = null;
  }
  #extra(name, zoom, from) {
    if (zoom < from) return undefined;
    if (!this.#extras[name]) this.onNeed(name);
    return this.#extras[name];
  }

  /** Paints the view onto a canvas. Returns false if it used a scaled picture that should soon be drawn again. */
  paint(target, view) {
    const { cx, cy, size, width, height, ratio } = view;
    let picture = this.#picture;
    const fits = () => {
      if (!picture || picture.ratio !== ratio) return false;
      const scale = size / picture.size, dx = cx - picture.cx;
      picture.dx = (dx - Math.round(dx)) * size; picture.dy = (cy - picture.cy) * size;
      return Math.abs(picture.dx) + width / 2 <= picture.width / 2 * scale + 0.01 && Math.abs(picture.dy) + height / 2 <= picture.height / 2 * scale + 0.01;
    };
    const sharp = () => picture.size === size;
    if (!fits() || !sharp() && performance.now() - picture.time > SHARPEN) { picture = this.#picture = this.#draw(view); fits(); }

    const scale = size / picture.size, w = picture.width * scale, h = picture.height * scale;
    // Whole device pixels keep an unscaled picture crisp.
    const snap = v => sharp() ? Math.round(v * ratio) : v * ratio;
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.drawImage(this.#ctx.canvas, snap(width / 2 - picture.dx - w / 2), snap(height / 2 - picture.dy - h / 2), w * ratio, h * ratio);
    return sharp();
  }

  #draw({ cx, cy, size, width: viewWidth, height: viewHeight, ratio }) {
    let margin = Math.min(viewWidth, viewHeight) * MARGIN;
    while (margin > 1 && (viewWidth + 2 * margin) * (viewHeight + 2 * margin) * ratio * ratio > MAX_PIXELS) margin *= 0.8;
    margin = margin > 1 ? Math.round(margin) : 0;
    const width = viewWidth + 2 * margin, height = viewHeight + 2 * margin, ctx = this.#ctx, { canvas } = ctx, colors = this.#colors;
    const pixels = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== pixels[0] || canvas.height !== pixels[1]) [canvas.width, canvas.height] = pixels;

    const left = cx - width / 2 / size, right = cx + width / 2 / size, top = cy - height / 2 / size, bottom = cy + height / 2 / size;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = colors.sea;
    ctx.fillRect(0, 0, width, height);
    this.#drawGrid({ left, right, top, bottom, size, width, height });

    const zoom = Math.log2(size / 256), { shapes, borders } = this.#extra('detail', zoom, DETAIL_ZOOM) ?? { shapes: this.#shapes, borders: this.#borders };
    const lakes = this.#extra('lakes', zoom, FINE_ZOOM) ?? [], states = this.#extra('states', zoom, FINE_ZOOM) ?? [];
    ctx.lineJoin = 'round';
    for (let copy = Math.floor(left) - 1; copy <= Math.floor(right); copy++) {
      ctx.setTransform(ratio * size, 0, 0, ratio * size, ratio * (copy - left) * size, ratio * -top * size);
      const inView = s => s.x1 + copy > left && s.x0 + copy < right && s.y1 > top && s.y0 < bottom, visible = shapes.filter(inView);
      // The outer half of this stroke shows as a coastline. Borders between countries are drawn over the rest.
      ctx.strokeStyle = colors.coast; ctx.lineWidth = 2.2 / size;
      for (const s of visible) ctx.stroke(s.path);
      for (const s of visible) { ctx.fillStyle = s.country === 'Antarctica' ? colors.ice : colors.land[this.#tint.get(s.country) ?? 0]; ctx.fill(s.path); }
      // Lakes and state lines fade in. State lines stay lighter than the national borders, which are drawn over them.
      ctx.globalAlpha = clamp((zoom - FINE_ZOOM) / 0.75, 0, 1);
      const water = lakes.filter(s => Math.max(s.x1 - s.x0, s.y1 - s.y0) * size > SMALLEST_LAKE && inView(s));
      for (const s of water) ctx.stroke(s.path);
      ctx.fillStyle = colors.sea;
      for (const s of water) ctx.fill(s.path);
      ctx.strokeStyle = colors.state; ctx.lineWidth = clamp(zoom / 4, 1, 1.75) / size;
      for (const s of states.filter(inView)) ctx.stroke(s.path);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.border; ctx.lineWidth = 1 / size;
      for (const s of borders.filter(inView)) ctx.stroke(s.path);
    }
    return { cx, cy, size, ratio, width, height, time: performance.now() };
  }

  #drawGrid({ left, right, top, bottom, size, width, height }) {
    const ctx = this.#ctx, step = [30, 15, 10, 5, 2, 1].find(s => s / 360 * size < 220) ?? 1;
    ctx.beginPath();
    for (let lon = Math.ceil((left - 0.5) * 360 / step) * step; lon <= (right - 0.5) * 360; lon += step) {
      const x = (lon / 360 + 0.5 - left) * size;
      ctx.moveTo(x, 0); ctx.lineTo(x, height);
    }
    for (let lat = -80; lat <= 80; lat += step) {
      const [, y] = project(0, lat);
      if (y > top && y < bottom) { ctx.moveTo(0, (y - top) * size); ctx.lineTo(width, (y - top) * size); }
    }
    ctx.strokeStyle = this.#colors.grid; ctx.lineWidth = 1;
    ctx.stroke();
  }
}
