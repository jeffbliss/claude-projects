// Web Mercator, and country outlines decoded from TopoJSON. World coordinates run from 0 to 1 on both axes.
const RAD = Math.PI / 180;

export const project = (lon, lat) => {
  const s = Math.sin(lat * RAD);
  return [lon / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};

const SOUTH_EDGE = -85.05;

/** One entry per landmass: { country, path, x0, y0, x1, y1 }. */
export function decodeCountries(topology) {
  const { scale: [kx, ky], translate: [tx, ty] } = topology.transform;
  const arcs = topology.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * kx + tx, (y += dy) * ky + ty]);
  });
  const shapes = [];
  for (const geometry of topology.objects.countries.geometries) {
    const polygons = geometry.type === 'Polygon' ? [geometry.arcs] : geometry.arcs ?? [];
    for (const polygon of polygons) shapes.push(outline(geometry.properties.name, polygon.map(ring => joinArcs(ring, arcs))));
  }
  return shapes;
}

function joinArcs(ring, arcs) {
  return ring.flatMap((index, i) => {
    const arc = index < 0 ? arcs[~index].toReversed() : arcs[index];
    return i ? arc.slice(1) : arc;
  });
}

function outline(country, rings) {
  const path = new Path2D();
  const shape = { country, path, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const ring of rings) {
    // Rings that cross the 180th meridian jump by 360 degrees there. Undo the jump so that they stay in one piece.
    let previous = ring[0][0], turn = 0;
    const points = ring.map(([lon, lat]) => {
      if (lon - previous > 180) turn -= 360; else if (previous - lon > 180) turn += 360;
      previous = lon;
      return [lon + turn, lat];
    });
    // Antarctica runs right round the globe, so its outline closes along the bottom of the map.
    if (Math.abs(points.at(-1)[0] - points[0][0]) > 180) points.push([points.at(-1)[0], SOUTH_EDGE], [points[0][0], SOUTH_EDGE]);
    points.forEach(([lon, lat], i) => {
      const [x, y] = project(lon, Math.max(SOUTH_EDGE, Math.min(85, lat)));
      if (i) path.lineTo(x, y); else path.moveTo(x, y);
      shape.x0 = Math.min(shape.x0, x); shape.x1 = Math.max(shape.x1, x);
      shape.y0 = Math.min(shape.y0, y); shape.y1 = Math.max(shape.y1, y);
    });
    path.closePath();
  }
  return shape;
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
