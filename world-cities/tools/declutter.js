// Decides how far in the map must be zoomed before each city's dot, and then its name, has room to appear.
// Doing this once for the whole world, rather than for each view, means that nothing flickers while panning, and
// doing it in the build spares phones a few seconds of work.

const LEVEL_STEP = 0.5;
const DOT_GAP = 15;      // Pixels kept clear between dots, so that each one can be clicked.
const LABEL_HEIGHT = 15;
const CELL = 48;
const LABEL_OFFSET = 8;  // As in map.js.

/** Each city waits for a zoom that suits its size. Otherwise small towns would take the space that big cities need later. */
const importance = ({ population, capital }) => capital ? Math.max(population * 5, 1e5) : population;
const leastImportance = zoom => zoom >= 6.5 ? 0 : 10 ** (6 - (zoom - 2) * 0.45);

/** A label's width in pixels, on the generous side, because the page's font differs between devices. */
function labelWidth({ name, population, capital }) {
  const size = population >= 5e6 ? 15 : population >= 1e6 || capital ? 14 : 13;
  const ems = [...name].reduce((sum, c) => sum + (/[ijlItfr.,'’ \-()]/.test(c) ? 0.33 : /[mwMW]/.test(c) ? 0.86 : /\p{Lu}/u.test(c) ? 0.66 : 0.53), 0);
  return ems * size * (size > 13 ? 1.06 : 1);
}

/**
 * cities: [{ name, x, y, population, capital }], with x and y in world coordinates.
 * Sets dotZoom, labelZoom and labelSide (1 for a name right of its dot, -1 for left) on every city, and flipZoom on
 * those whose name moves to the other side from some zoom on. Room only grows with zoom, so whatever fits once keeps fitting.
 */
export function declutter(cities, minZoom, maxZoom) {
  const queue = cities.map(city => ({ city, width: labelWidth(city), importance: importance(city) })).sort((a, b) => b.importance - a.importance);
  for (const city of cities) { city.dotZoom = city.labelZoom = city.flipZoom = Infinity; city.labelSide = 1; }
  for (let zoom = minZoom; zoom <= maxZoom; zoom += LEVEL_STEP) {
    const size = 256 * 2 ** zoom, least = leastImportance(zoom);
    const dots = new Grid(), labels = new Grid(), rivals = new Grid(), sizeable = new Grid();
    let kept = new Grid();
    const box = ({ x, y }, left, right, half) => [x * size - left, y * size - half, x * size + right, y * size + half];
    const point = item => [...box(item.city, 0, 0, 0), item];
    const addDot = item => { item.city.dotZoom = Math.min(item.city.dotZoom, zoom); dots.add(point(item)); };
    const addLabel = item => labels.add([...labelBox(item, item.side), item, item.side]);
    const labelled = (box, except) => labels.touches(box, ([, , , , other, side]) => other !== except && other.side === side);
    const labelBox = ({ city, width }, side) => side > 0 ? box(city, 6, LABEL_OFFSET + width + 4, LABEL_HEIGHT / 2) : box(city, LABEL_OFFSET + width + 4, 6, LABEL_HEIGHT / 2);
    // The side with room for the name, as long as it covers no rival of at least the given share of the city's own importance.
    const free = (item, side, share) => {
      const label = labelBox(item, side), [x, y] = point(item);
      // Neighbours too close to get a dot of their own yet, as Brooklyn is to New York, are not rivals.
      const rival = ([rx, ry, , , other]) => other.importance > item.importance * share && Math.max(Math.abs(rx - x), Math.abs(ry - y)) > DOT_GAP;
      return !labelled(label, item) && !dots.touches(label, dot => dot[4] !== item) && !rivals.touches(label, rival);
    };
    // Whether the name would hide a sizeable neighbour once that has room for a dot.
    const covers = (item, side, share) => {
      const [x, y] = point(item);
      return sizeable.touches(labelBox(item, side), ([rx, ry, , , other]) => {
        const dx = (rx - x) * side, dy = Math.abs(ry - y);
        return dx > 0 && other.importance > item.importance * share && dy * Math.max(1, DOT_GAP / dx) <= LABEL_HEIGHT / 2;
      });
    };
    const roomySide = (item, share) => {
      const sides = [1, -1].filter(side => free(item, side, share));
      return sides.find(side => !covers(item, side, 0.15)) ?? sides.find(side => zoom < 2.5 || !covers(item, side, 0.3));
    };
    const dotFits = item => {
      const around = box(item.city, DOT_GAP, DOT_GAP, DOT_GAP);
      if (!kept.touches(around) && !dots.touches(around) && !labelled(point(item))) return true;
      // Keep this place for the city, or a smaller neighbour would slip in and block it at the next zooms too.
      kept.add(point(item));
      return false;
    };

    const waiting = [], named = [];
    for (const item of queue) {
      if (item.importance < least * 0.15) break;
      sizeable.add(point(item));
      if (item.importance < least) continue;
      rivals.add(point(item));
      if (item.city.dotZoom < zoom) addDot(item);
      if (item.city.labelZoom < zoom) { addLabel(item); named.push(item); } else waiting.push(item);
    }
    for (const item of named) {
      if (item.city.flipZoom < zoom || !covers(item, item.side, 0.15) || !free(item, -item.side, 0.25) || covers(item, -item.side, 0.15)) continue;
      item.side *= -1; item.city.flipZoom = zoom;
      addLabel(item);
    }
    // Cities that have room for a name go first, then dots fill in whatever space is left.
    for (const item of waiting) {
      const { city } = item, dotted = city.dotZoom < zoom;
      if (!dotted && !dotFits(item)) continue;
      // Best to cover no sizeable neighbour. Past the widest views, only a near equal is reason enough to leave a name off.
      const side = roomySide(item, 0.25) ?? (zoom >= 2.5 ? roomySide(item, 0.7) : undefined);
      // Without room for its name, a city still gets its dot below, so nothing smaller may settle there first.
      if (!side) { if (!dotted) kept.add(point(item)); continue; }
      city.labelZoom = zoom; city.labelSide = item.side = side;
      addLabel(item);
      if (!dotted) addDot(item);
    }
    kept = new Grid();
    for (const item of waiting) if (item.city.dotZoom > zoom && dotFits(item)) addDot(item);
  }
  // The most tightly packed suburbs all appear at the closest zoom.
  for (const city of cities) city.dotZoom = Math.min(city.dotZoom, maxZoom);
}

/** Boxes [x0, y0, x1, y1, owner] sorted into square cells, so that a query looks only at what is nearby. */
class Grid {
  #cells = new Map();
  #visit([x0, y0, x1, y1], visit) {
    for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) {
      for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) if (visit(y * 1e6 + x)) return true;
    }
    return false;
  }
  add(box) {
    this.#visit(box, key => { const boxes = this.#cells.get(key); if (boxes) boxes.push(box); else this.#cells.set(key, [box]); });
  }
  /** Whether any box that passes the test touches the given one. */
  touches(box, test = () => true) {
    return this.#visit(box, key => this.#cells.get(key)?.some(b => b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1] && test(b)));
  }
}
