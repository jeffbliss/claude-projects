// Web Mercator, and outlines decoded from TopoJSON. World coordinates run from 0 to 1 on both axes.
const RAD = Math.PI / 180;

export const project = (lon, lat) => {
  const s = Math.sin(lat * RAD);
  return [lon / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};

const SOUTH_EDGE = -85.05;

/** One entry per landmass: { country, path, x0, y0, x1, y1 }. */
export const decodeCountries = topology => decodeAreas(topology, topology.objects.countries);
export const decodeLakes = topology => decodeAreas(topology, topology.objects.lakes);

function decodeAreas(topology, { geometries }) {
  const arcs = decodeArcs(topology);
  return geometries.flatMap(geometry => {
    const polygons = geometry.type === 'Polygon' ? [geometry.arcs] : geometry.arcs ?? [];
    return polygons.map(polygon => outline(geometry.properties?.name, polygon.map(ring => joinArcs(ring, arcs))));
  });
}

/** The lines between neighbouring countries, or between neighbouring US states. They leave out coasts. */
export const decodeBorders = topology => decodeShared(topology, topology.objects.countries);
export const decodeStateLines = topology => decodeShared(topology, topology.objects.states);

function decodeShared(topology, { geometries }) {
  const arcs = decodeArcs(topology), seen = new Set(), lines = [];
  for (const index of geometries.flatMap(geometry => geometry.arcs?.flat(Infinity) ?? [])) {
    const arc = index < 0 ? ~index : index;
    // An arc that comes up a second time has a neighbour on both sides.
    if (seen.has(arc)) lines.push(trace([arcs[arc]])); else seen.add(arc);
  }
  return lines;
}

function decodeArcs({ arcs, transform: { scale: [kx, ky], translate: [tx, ty] } }) {
  return arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * kx + tx, (y += dy) * ky + ty]);
  });
}

function joinArcs(ring, arcs) {
  return ring.flatMap((index, i) => {
    const arc = index < 0 ? arcs[~index].toReversed() : arcs[index];
    return i ? arc.slice(1) : arc;
  });
}

function outline(country, rings) {
  const closed = rings.map(ring => {
    // Rings that cross the 180th meridian jump by 360 degrees there. Undo the jump so that they stay in one piece.
    let previous = ring[0][0], turn = 0;
    const points = ring.map(([lon, lat]) => {
      if (lon - previous > 180) turn -= 360; else if (previous - lon > 180) turn += 360;
      previous = lon;
      return [lon + turn, lat];
    });
    // Antarctica runs right round the globe, so its outline closes along the bottom of the map.
    if (Math.abs(points.at(-1)[0] - points[0][0]) > 180) points.push([points.at(-1)[0], SOUTH_EDGE], [points[0][0], SOUTH_EDGE]);
    return points;
  });
  return { country, ...trace(closed, true) };
}

/** Draws lines of [lon, lat] points into one path, and measures the box around it. */
function trace(lines, close = false) {
  const path = new Path2D(), box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const points of lines) {
    points.forEach(([lon, lat], i) => {
      const [x, y] = project(lon, Math.max(SOUTH_EDGE, Math.min(85, lat)));
      if (i) path.lineTo(x, y); else path.moveTo(x, y);
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
    });
    if (close) path.closePath();
  }
  return { path, ...box };
}

/** Gives every country a tint number that no neighbour shares, as on a printed political map. */
export function tintCountries(topology, tints) {
  const users = new Map(), neighbours = new Map();
  for (const { arcs, properties: { name } } of topology.objects.countries.geometries) {
    neighbours.set(name, new Set());
    for (const index of (arcs ?? []).flat(Infinity)) {
      const arc = index < 0 ? ~index : index;
      if (!users.has(arc)) users.set(arc, new Set());
      users.get(arc).add(name);
    }
  }
  for (const names of users.values()) for (const a of names) for (const b of names) if (a !== b) neighbours.get(a).add(b);
  const tint = new Map(), used = Array(tints).fill(0);
  // Countries with most neighbours choose first. Ties go to the tint used least, which spreads the colours out.
  for (const [name, near] of [...neighbours].sort((a, b) => b[1].size - a[1].size)) {
    const taken = new Set([...near].map(n => tint.get(n)));
    const free = used.map((count, t) => ({ count, t })).filter(({ t }) => !taken.has(t));
    const { t } = (free.length ? free : [{ count: 0, t: 0 }]).reduce((a, b) => b.count < a.count ? b : a);
    tint.set(name, t); used[t]++;
  }
  return tint;
}
