// "Frame the outlines": the closest view of a set of outlines that keeps them clear of everything lying over the map.
// Used by ui.js for both maps, and by tests/fit/test.js under node. It knows no map and no page, and it is given outlines and nothing else.
//
//   FarmFit.frame(shapes, view)  { center: [lat, lon], zoom, clear }, or null when there is nothing to frame
//     shapes   a GeoJSON FeatureCollection of Polygons and MultiPolygons
//     view     { width, height, gap = 12, keepOut: [{ left, top, right, bottom }, ...], maxZoom = 18 }, in CSS pixels from the
//              top left corner of the map. keepOut lists what lies over the map: the menu, cards, buttons, credits
//     center   where the middle of the map must be
//     zoom     a Leaflet zoom (the world is 256 px wide at zoom 0, Web Mercator), with its fraction
//     clear    the smallest distance left between an outline and an edge of the map or a keepOut rectangle, in pixels
//
// The answer is the largest zoom at which the outlines can be placed with every edge of them (the whole edge, not only its
// ends) at least "gap" from all four sides of the map and from every keepOut rectangle. A rectangle may sit in a notch of
// the outlines, but never inside one. Among the placements that zoom allows, the one in the middle is taken: the center of
// the box around all allowed placements, or the allowed placement nearest to it where that center is not itself allowed.
// The same outlines and view always give the same answer.
// Where no zoom within four levels of the plain fit works (keepOut covers the map), the outlines are fitted to the sides
// of the map alone and "clear" is 0.
//
// How: at one zoom, the placements still to be judged are boxes of positions for the middle of the outlines. The distance from
// one edge of the outlines to one rectangle is a convex function of the position, so inside a box it is never more than its
// values at the four corners allow. Each such pair that is too close somewhere cuts a slice off the box; a box with nothing
// left is thrown out, and otherwise a placement in what is left is tried, and the box is halved if that fails.
// Zooms are tried from the plain fit downward, each time skipping only the zooms that the shortfall just measured rules out.
// Close to the answer those skips become tiny, so the last 0.2% is closed in on by halving instead: the zoom is then right to
// about one part in ten million, unless placements come and go within that last 0.2%, which no shape tried so far does.
(function (root) {
  'use strict';
  const WORLD = 256;             // pixels across the world at zoom 0
  const FINE = 1e-6;             // boxes of placements smaller than this, in pixels, are not halved again
  const NEAR = 1e-3;             // how exactly the middle placement is found, in pixels
  const WORK = 4000;             // placements tried at one zoom before giving up on it
  const ROUNDS = 3;              // placements tried in one box before it is halved
  const lonX = (lon) => (lon + 180) / 360, latY = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2;
  const xLon = (x) => x * 360 - 180, yLat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;

  // Every edge of the outlines on the flat world map (1 across, y down), measured from the middle of the box around them.
  function edges(shapes) {
    const rings = [];
    for (const f of (shapes && shapes.features) || []) {
      const g = f && f.geometry;
      const areas = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const area of areas) area.forEach((ring, k) => { if (ring.length) rings.push({ outer: k === 0, at: ring.map(([lon, lat]) => [lonX(lon), latY(lat)]) }); });
    }
    const all = rings.flatMap((r) => r.at);
    if (!all.length || !all.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) return null;
    let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
    for (const [x, y] of all) { west = Math.min(west, x); east = Math.max(east, x); north = Math.min(north, y); south = Math.max(south, y); }
    const cx = (west + east) / 2, cy = (north + south) / 2;
    const count = rings.reduce((n, r) => n + r.at.length, 0);
    const g = { n: 0, cx, cy, hw: (east - west) / 2, hh: (south - north) / 2, far: 0, rings: [], hit: -1 };
    for (const k of ['ax', 'ay', 'bx', 'by', 'xl', 'xh', 'yl', 'yh']) g[k] = new Float64Array(count);
    for (const ring of rings) {
      const from = g.n, at = ring.at.map(([x, y]) => [x - cx, y - cy]), last = at[at.length - 1];
      if (at.length === 1 || last[0] !== at[0][0] || last[1] !== at[0][1]) at.push(at[0]);      // close it
      for (let i = 0; i + 1 < at.length; i++) {
        const [ax, ay] = at[i], [bx, by] = at[i + 1], n = g.n++;
        g.ax[n] = ax; g.ay[n] = ay; g.bx[n] = bx; g.by[n] = by;
        g.xl[n] = Math.min(ax, bx); g.xh[n] = Math.max(ax, bx); g.yl[n] = Math.min(ay, by); g.yh[n] = Math.max(ay, by);
        g.far = Math.max(g.far, Math.hypot(ax, ay));
      }
      const of = (list, pick) => pick(...list.subarray(from, g.n));
      g.rings.push({ from, to: g.n, outer: ring.outer, xl: of(g.xl, Math.min), xh: of(g.xh, Math.max), yl: of(g.yl, Math.min), yh: of(g.yh, Math.max) });
    }
    return g;
  }

  // How far edge i is from the rectangle. Where it passes through, the answer is below 0: how far it would have to move to get out.
  // Measured this way the distance is a convex function of where the edge is, in or out.
  function apart(g, i, l, t, r, b) {
    const ax = g.ax[i], ay = g.ay[i], bx = g.bx[i], by = g.by[i], dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy;
    // Cut the edge down to the part inside the rectangle; anything left means they meet.
    let from = 0, to = 1, meets = true;
    for (let k = 0; k < 4 && meets; k++) {
      const p = k === 0 ? -dx : k === 1 ? dx : k === 2 ? -dy : dy, q = k === 0 ? ax - l : k === 1 ? r - ax : k === 2 ? ay - t : b - ay;
      if (p === 0) meets = q >= 0;
      else if (p < 0) { from = Math.max(from, q / p); meets = from <= to; }
      else { to = Math.min(to, q / p); meets = from <= to; }
    }
    if (meets) {
      // The shortest way out is straight across one side of the rectangle, or sideways off the edge's own line.
      let out = Math.min(g.xh[i] - l, r - g.xl[i], g.yh[i] - t, b - g.yl[i]);
      if (long) {
        const n = Math.sqrt(long), c0 = ((l - ax) * dy - (t - ay) * dx) / n, c1 = c0 + (r - l) * dy / n, c2 = c0 - (b - t) * dx / n, c3 = c1 + c2 - c0;
        out = Math.min(out, Math.max(c0, c1, c2, c3), -Math.min(c0, c1, c2, c3));
      }
      return -Math.max(0, out);
    }
    // Otherwise the nearest pair is an end of the edge and the rectangle, or a corner of the rectangle and the edge.
    let ex = ax < l ? l - ax : ax > r ? ax - r : 0, ey = ay < t ? t - ay : ay > b ? ay - b : 0, best = ex * ex + ey * ey;
    ex = bx < l ? l - bx : bx > r ? bx - r : 0; ey = by < t ? t - by : by > b ? by - b : 0;
    best = Math.min(best, ex * ex + ey * ey);
    for (let k = 0; k < 4; k++) {
      const px = k & 1 ? r : l, py = k & 2 ? b : t;
      const u = long ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / long)) : 0;
      ex = ax + u * dx - px; ey = ay + u * dy - py;
      best = Math.min(best, ex * ex + ey * ey);
    }
    return Math.sqrt(best);
  }

  // How far the outlines are from the rectangle, never more than "cap": the least of what apart() gives for every edge, and g.hit is
  // that edge. 0 and no edge where the rectangle lies inside an outline without touching it.
  function nearest(g, l, t, r, b, cap) {
    g.hit = -1;
    let best = cap;
    if (l - g.hw >= best || -g.hw - r >= best || t - g.hh >= best || -g.hh - b >= best) return best;
    const { xl, xh, yl, yh } = g;
    for (const ring of g.rings) {
      if (ring.xl - r >= best || l - ring.xh >= best || ring.yl - b >= best || t - ring.yh >= best) continue;      // the whole ring is farther off
      for (let i = ring.from; i < ring.to; i++) {
        if (xl[i] - r >= best || l - xh[i] >= best || yl[i] - b >= best || t - yh[i] >= best) continue;
        const d = apart(g, i, l, t, r, b);
        if (d < best) { best = d; g.hit = i; }
      }
    }
    const x = (l + r) / 2, y = (t + b) / 2;
    if (best <= 0 || Math.abs(x) > g.hw || Math.abs(y) > g.hh) return best;
    for (const { from, to, outer, xl: west, xh: east, yl: north, yh: south } of g.rings) {
      if (!outer || x < west || x > east || y < north || y > south) continue;
      let inside = false;
      for (let i = from; i < to; i++) {
        const ay = g.ay[i], by = g.by[i];
        if ((ay > y) !== (by > y) && g.ax[i] + (y - ay) / (by - ay) * (g.bx[i] - g.ax[i]) > x) inside = !inside;
      }
      if (inside) { g.hit = -1; return 0; }
    }
    return best;
  }

  // What is left of a box of placements, as a ring of corners [x, y, x, y, ...], after every slice [a, b, k] has been cut away:
  // a slice keeps the placements where k + a (x - x0) + b (y - y0) is at least "bar".
  function cut(x0, y0, x1, y1, slices, bar) {
    let ring = [x0, y0, x1, y0, x1, y1, x0, y1];
    for (const [a, b, k] of slices) {
      const kept = [], n = ring.length;
      let px = ring[n - 2], py = ring[n - 1], pv = k + a * (px - x0) + b * (py - y0) - bar;
      for (let j = 0; j < n; j += 2) {
        const qx = ring[j], qy = ring[j + 1], qv = k + a * (qx - x0) + b * (qy - y0) - bar;
        if ((pv >= 0) !== (qv >= 0)) { const u = pv / (pv - qv); kept.push(px + u * (qx - px), py + u * (qy - py)); }
        if (qv >= 0) kept.push(qx, qy);
        px = qx; py = qy; pv = qv;
      }
      ring = kept;
      if (!ring.length) break;
    }
    return ring;
  }
  // Points of such a ring: its middle, its end in one direction, and its point nearest to a place.
  function middle(ring) {
    let x = 0, y = 0;
    for (let j = 0; j < ring.length; j += 2) { x += ring[j]; y += ring[j + 1]; }
    return [x * 2 / ring.length, y * 2 / ring.length];
  }
  const toward = (dx, dy) => (ring) => {
    let most = -Infinity;
    for (let j = 0; j < ring.length; j += 2) most = Math.max(most, ring[j] * dx + ring[j + 1] * dy);
    const ends = [];
    for (let j = 0; j < ring.length; j += 2) if (ring[j] * dx + ring[j + 1] * dy >= most - 1e-9) ends.push(ring[j], ring[j + 1]);
    return middle(ends);
  };
  const beside = (mx, my) => (ring) => {
    const n = ring.length;
    let turn = 0, inside = true, best = Infinity, at = [ring[0], ring[1]];
    for (let j = 0; j < n; j += 2) {
      const ax = ring[j], ay = ring[j + 1], bx = ring[(j + 2) % n], by = ring[(j + 3) % n], dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy;
      const side = dx * (my - ay) - dy * (mx - ax);
      if (side && long) { if (turn && (side > 0) !== (turn > 0)) inside = false; turn = side; }
      const u = long ? Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / long)) : 0, x = ax + u * dx, y = ay + u * dy, d = Math.hypot(x - mx, y - my);
      if (d < best) { best = d; at = [x, y]; }
    }
    return inside && turn ? [mx, my] : at;
  };

  // A heap of boxes, highest "key" first; boxes with the same key come out in the order they went in.
  function heap() {
    const list = [];
    let serial = 0;
    const above = (a, b) => a.key > b.key || (a.key === b.key && a.serial < b.serial);
    return {
      get size() { return list.length; },
      push(item) {
        item.serial = serial++;
        let i = list.push(item) - 1;
        while (i > 0) {
          const up = (i - 1) >> 1;
          if (!above(list[i], list[up])) break;
          [list[i], list[up]] = [list[up], list[i]];
          i = up;
        }
      },
      pop() {
        const first = list[0], last = list.pop();
        if (list.length) {
          list[0] = last;
          for (let i = 0; ;) {
            const a = 2 * i + 1, b = a + 1;
            let top = i;
            if (a < list.length && above(list[a], list[top])) top = a;
            if (b < list.length && above(list[b], list[top])) top = b;
            if (top === i) break;
            [list[i], list[top]] = [list[top], list[i]];
            i = top;
          }
        }
        return first;
      },
    };
  }

  function frame(shapes, view) {
    const g = edges(shapes), W = +(view && view.width), H = +(view && view.height);
    if (!g || !(W > 0) || !(H > 0)) return null;
    const gap = view.gap == null ? 12 : Math.max(0, +view.gap) || 0;
    const limit = WORLD * 2 ** (view.maxZoom == null ? 18 : +view.maxZoom);
    // Only what reaches onto the map can be closer than the gap to anything kept inside it.
    const rects = (view.keepOut || []).map((k) => [+k.left, +k.top, +k.right, +k.bottom])
      .filter(([l, t, r, b]) => r >= l && b >= t && r > 0 && l < W && b > 0 && t < H);
    const everything = rects.map((_, i) => i);
    const plain = (edge) => Math.min((W - 2 * edge) / (2 * g.hw), (H - 2 * edge) / (2 * g.hh), limit);      // the fit with no keepOut
    const answer = (s, x, y, clear) => ({ center: [yLat(g.cy + (H / 2 - y) / s), xLon(g.cx + (W / 2 - x) / s)], zoom: Math.log2(s / WORLD), clear });

    let s = 0;                   // pixels across the world at the zoom being tried; a placement is where the middle of the outlines goes, in pixels
    const space = (i, x, y, cap) => s * nearest(g, (rects[i][0] - x) / s, (rects[i][1] - y) / s, (rects[i][2] - x) / s, (rects[i][3] - y) / s, cap / s);
    const room = () => { const x = gap + s * g.hw, y = gap + s * g.hh; return { x0: Math.min(x, W / 2), y0: Math.min(y, H / 2), x1: Math.max(W - x, W / 2), y1: Math.max(H - y, H / 2) }; };
    const over = (i, e, x, y) => s * apart(g, e, (rects[i][0] - x) / s, (rects[i][1] - y) / s, (rects[i][2] - x) / s, (rects[i][3] - y) / s) - gap;
    let tried = 0;

    // Judge a box of placements: { x0, y0, x1, y1, act, ties }. act lists the rectangles that can matter inside it, and ties the pairs
    // [rectangle, edge] known to be too close somewhere in it. Sets c.out (nothing in the box clears the gap, or comes within "bar" of
    // it where bar is below 0), or c.spare (an allowed placement), and c.at (the placement that "pick" chose from what the ties leave)
    // and c.short (the best that was seen: how much a tried placement cleared the gap by, so below 0).
    function judge(c, bar, pick) {
      const { x0, y0, x1, y1 } = c, w = x1 - x0, h = y1 - y0, ax = w > 0 ? 1 / w : 0, ay = h > 0 ? 1 / h : 0;
      const ties = [], vals = [], slices = [];
      const tie = (i, e) => {
        if (ties.some((t) => t[0] === i && t[1] === e)) return false;
        const v = [over(i, e, x0, y0), over(i, e, x1, y0), over(i, e, x0, y1), over(i, e, x1, y1)];
        if (Math.min(v[0], v[1], v[2], v[3]) >= 0) return false;          // clear at every corner: it rules nothing out here
        ties.push([i, e]);
        vals.push(v);
        // Over the box the distance is at most the roof on its four corner values: one flat piece, or two meeting along a diagonal.
        const twist = v[0] + v[3] - v[1] - v[2];
        if (twist >= 0) slices.push([(v[1] - v[0]) * ax, (v[3] - v[1]) * ay, v[0]]);
        if (twist > 0) slices.push([(v[3] - v[2]) * ax, (v[2] - v[0]) * ay, v[0]]);
        if (twist < 0) slices.push([(v[1] - v[0]) * ax, (v[2] - v[0]) * ay, v[0]], [(v[3] - v[2]) * ax, (v[3] - v[1]) * ay, v[1] + v[2] - v[3]]);
        return true;
      };
      for (const [i, e] of c.ties) tie(i, e);
      Object.assign(c, { ties, vals, out: false, spare: null, at: null, short: -Infinity });
      for (let round = 0; ; round++) {
        let left = cut(x0, y0, x1, y1, slices, 0);
        if (!left.length && bar < 0) left = cut(x0, y0, x1, y1, slices, bar);
        if (!left.length) { c.out = true; return; }
        const [x, y] = c.at = pick(left);
        if (round === ROUNDS) return;
        tried++;
        const reach = Math.hypot(Math.max(x - x0, x1 - x), Math.max(y - y0, y1 - y)), act = [];
        let d = Infinity, fresh = false;
        for (const i of c.act) {
          const v = space(i, x, y, gap + reach + 1) - gap;
          if (v < reach) act.push(i);
          if (v < d) d = v;
          if (v < 0 && g.hit >= 0 && ties.length < 12 && tie(i, g.hit)) fresh = true;
        }
        c.act = act;
        c.short = Math.max(c.short, d);
        if (d >= 0) { c.spare = [x, y]; return; }
        if (d + reach < bar) { c.out = true; return; }
        if (!fresh) return;
      }
    }
    // Halve a box the way that leaves the halves the least room, going by its ties one at a time. Halfway between two corners the
    // distance is at most their average.
    function halves(c) {
      const w = c.x1 - c.x0, h = c.y1 - c.y0, mx = (c.x0 + c.x1) / 2, my = (c.y0 + c.y1) / 2;
      const slack = (wide) => {
        let a = Infinity, b = Infinity;
        for (const v of c.vals) {
          const m = wide ? Math.max((v[0] + v[1]) / 2, (v[2] + v[3]) / 2) : Math.max((v[0] + v[2]) / 2, (v[1] + v[3]) / 2);
          a = Math.min(a, Math.max(m, v[0], wide ? v[2] : v[1]));
          b = Math.min(b, Math.max(m, v[3], wide ? v[1] : v[2]));
        }
        return a + b;
      };
      let wide = w >= h;
      if (c.vals.length && Math.min(w, h) > Math.max(w, h) / 1024) { const across = slack(true), down = slack(false); if (Math.abs(across - down) > 1e-9) wide = across < down; }
      const part = (x0, y0, x1, y1) => ({ x0, y0, x1, y1, act: c.act, ties: c.ties });
      return wide ? [part(c.x0, c.y0, mx, c.y1), part(mx, c.y0, c.x1, c.y1)] : [part(c.x0, c.y0, c.x1, my), part(c.x0, my, c.x1, c.y1)];
    }
    const small = (c) => c.x1 - c.x0 <= FINE && c.y1 - c.y0 <= FINE;
    const whole = () => ({ ...room(), act: everything, ties: [] });

    // One allowed placement at this zoom: { at }. Or none: { short }, and no placement comes within "short" of clearing the gap.
    // "by" is a placement that was allowed at a zoom a little farther out: the first look is close around it.
    function find(by, within) {
      const open = heap();
      tried = 0;
      if (by) {
        const all = room(), c = { x0: Math.max(all.x0, by[0] - within), y0: Math.max(all.y0, by[1] - within), x1: Math.min(all.x1, by[0] + within), y1: Math.min(all.y1, by[1] + within), act: everything, ties: [] };
        if (c.x0 <= c.x1 && c.y0 <= c.y1) { judge(c, 0, middle); if (c.spare) return { at: c.spare }; }
      }
      // Boxes are ruled out against half the best shortfall seen so far, so the answer is within a factor of two of the truth.
      let low = -Infinity, ruled = -Infinity, at = null;
      const add = (c) => {
        const bar = low / 2;
        judge(c, bar, middle);
        low = Math.max(low, c.short);
        if (c.spare) at = c.spare;
        else if (c.out) ruled = Math.max(ruled, bar);
        else { c.key = c.short; open.push(c); }
      };
      add(whole());
      while (!at && open.size && tried < WORK) {
        const c = open.pop();
        if (small(c)) { ruled = Math.max(ruled, c.short); continue; }
        for (const half of halves(c)) if (!at) add(half);
      }
      return at ? { at } : { short: open.size ? 0 : Math.max(0, -ruled) };
    }

    // The allowed placement with the highest score at this zoom, starting from one that is known. pick(ring) must be the point
    // of a ring with the highest score.
    function most(score, pick, first) {
      const open = heap();
      tried = 0;
      let best = score(first), at = first;
      const add = (c) => {
        judge(c, 0, pick);
        if (c.out) return;
        const key = score(c.at);
        if (c.spare) { if (key > best) { best = key; at = c.spare; } } else if (key > best + NEAR) { c.key = key; open.push(c); }
      };
      add(whole());
      while (open.size && tried < WORK) {
        const c = open.pop();
        if (c.key <= best + NEAR) break;
        if (!small(c)) halves(c).forEach(add);
      }
      return at;
    }

    const loose = () => {      // keepOut cannot be honored: the sides of the map only
      const fit = plain(gap) > 0 ? plain(gap) : plain(0);
      return answer(fit, W / 2, H / 2, 0);
    };
    const first = plain(gap);
    if (!(first > 0)) return loose();

    // The largest zoom with an allowed placement. Changing the zoom by ds moves no point of the outlines, and no side of the room,
    // by more than ds * (g.far + half the diagonal), so a shortfall rules out every zoom closer than short / that.
    const slide = g.far + Math.hypot(g.hw, g.hh), HOP = 2e-3;
    let place = null, above = Infinity, sure = true;
    for (s = first; s >= first / 16;) {
      const found = find();
      if (found.at) { place = found.at; break; }
      const skip = slide ? found.short / slide : Infinity;
      sure = skip >= s * HOP;
      above = s - Math.min(skip, s * HOP);         // nothing fits from here up
      s -= Math.max(skip, s * HOP);
    }
    if (!place) return loose();
    // The last step was a small hop that the shortfall did not cover: close in on the zoom where placements run out.
    for (let none = above; !sure && none - s > s * 1e-7;) {
      const kept = s;
      s = (kept + none) / 2;
      const found = find(place, 4 * (s - kept) * slide);
      if (found.at) place = found.at; else { none = s - found.short / slide; s = kept; }
    }

    // The middle of everything this zoom allows.
    const box = room(), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const ends = [
      box.x1 - box.x0 > NEAR ? most(([x]) => -x, toward(-1, 0), place)[0] : place[0],
      box.x1 - box.x0 > NEAR ? most(([x]) => x, toward(1, 0), place)[0] : place[0],
      box.y1 - box.y0 > NEAR ? most(([, y]) => -y, toward(0, -1), place)[1] : place[1],
      box.y1 - box.y0 > NEAR ? most(([, y]) => y, toward(0, 1), place)[1] : place[1],
    ];
    const mid = [clamp((ends[0] + ends[1]) / 2, box.x0, box.x1), clamp((ends[2] + ends[3]) / 2, box.y0, box.y1)];
    const allowed = ([x, y]) => everything.every((i) => space(i, x, y, gap + 1) >= gap);
    if (allowed(mid)) place = mid;
    else place = most(([x, y]) => -Math.hypot(x - mid[0], y - mid[1]), beside(mid[0], mid[1]), place);

    const [x, y] = place;
    let clear = Math.min(x - s * g.hw, W - x - s * g.hw, y - s * g.hh, H - y - s * g.hh);
    for (const i of everything) clear = Math.min(clear, space(i, x, y, Infinity));
    return answer(s, x, y, Math.round(clear * 1e6) / 1e6);
  }

  const FarmFit = { frame };
  if (typeof module !== 'undefined' && module.exports) module.exports = FarmFit; else root.FarmFit = FarmFit;
})(typeof window !== 'undefined' ? window : globalThis);
