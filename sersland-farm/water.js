// "Follow the water": reads the water model in data/flow.png and traces a drop of rain across it.
// Used by app.js and maplibre.js, and by tests/water/test.js under node. The model is made by tools/flow.py.
//
//   FarmWater.load()                 fetch the model (browser only): { info, data }, data being RGBA bytes
//   FarmWater.trace(flow, lat, lon)  { path: [[lat, lon], ...], end, run, fall }, run in metres, fall in feet
//   FarmWater.sentence(result)       what happened, in plain words
//   FarmWater.streams(flow)          the blue threads as a picture address (browser only)
//
// "end" is why the drop stopped, always one of FarmWater.ENDS:
//   sinkhole   the low point of a sinkhole in the state's inventory
//   edge       the outer edge of the modeled area; where the water goes next is not known
//   hollow     the low point of a closed hollow that is not in the inventory
//   nodata     ground with no height data
//   limit      the step limit, which a sound model never reaches
//   unknown    none of these can be told
//   outside    the starting point is not on the modeled area at all
// The reason comes from the model's own record of the cell the drop stopped in, never from the length of its path.
(function (root) {
  const V = typeof document === 'undefined' ? '' : new URL(document.currentScript.src).search;       // the page's version, for the data (see CLAUDE.md)
  'use strict';
  const R = 6378137, FEET = 3.28084;
  const STEP = [[0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];   // column, row
  const ENDS = ['unknown', 'sinkhole', 'edge', 'hollow', 'nodata', 'limit', 'outside'];

  // One cell of the model: which way is down, how much ground drains through, where a drop from here ends, height in feet.
  function cell({ info, data }, column, row) {
    const i = (row * info.width + column) * 4;
    return { down: data[i + 1] & 15, stream: (data[i + 1] >> 4) & 3, end: info.ends[data[i + 2]] || 'unknown',
      feet: info.baseFeet + data[i] + ((data[i + 1] >> 6) << 8) };
  }
  function locate({ info }, lat, lon) {
    const x = lon * Math.PI / 180 * R, y = Math.asinh(Math.tan(lat * Math.PI / 180)) * R;
    return [Math.floor((x - info.west) / (info.east - info.west) * info.width), Math.floor((info.north - y) / (info.north - info.south) * info.height)];
  }
  function place({ info }, column, row) {
    const x = info.west + (column + 0.5) / info.width * (info.east - info.west), y = info.north - (row + 0.5) / info.height * (info.north - info.south);
    return [Math.atan(Math.sinh(y / R)) * 180 / Math.PI, x / R * 180 / Math.PI];
  }

  function trace(flow, lat, lon, limit = 30000) {
    const { width, height, cellMetres } = flow.info;
    const inside = (c, r) => c >= 0 && r >= 0 && c < width && r < height;
    let [c, r] = locate(flow, lat, lon);
    const path = [[lat, lon]];
    if (!inside(c, r)) return { path, end: 'outside', run: 0, fall: 0 };
    const top = cell(flow, c, r).feet;
    let run = 0, end = 'limit';
    for (let n = 0; n <= limit; n++) {
      const here = cell(flow, c, r);
      if (!here.down) { end = here.end; break; }
      const step = STEP[here.down];
      if (n === limit) break;
      if (!step || !inside(c + step[0], r + step[1])) { end = 'unknown'; break; }
      c += step[0]; r += step[1];
      run += cellMetres * (step[0] && step[1] ? Math.SQRT2 : 1);
      path.push(place(flow, c, r));
    }
    return { path, end, run, fall: Math.max(0, top - cell(flow, c, r).feet) };
  }

  const count = (n, one) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : one === 'foot' ? 'feet' : one + 's');
  function sentence({ end, path, run, fall }) {
    const far = run > 1609.344 ? (run / 1609.344).toFixed(1) + ' miles' : count(Math.round(run * FEET), 'foot');
    const start = 'By the shape of the land, this drop would run ' + far + ', fall ' + count(fall, 'foot') + ' and ';
    const moved = path.length > 1;
    switch (end) {
      case 'sinkhole': return moved ? start + 'end in a sinkhole on the state\u2019s list. Water there most likely goes underground; where it comes out is not known.'
        : 'This is the low point of a sinkhole on the state\u2019s list. Water here most likely goes underground; where it comes out is not known.';
      case 'edge': return moved ? start + 'leave the edge of this map, still on the surface.'
        : 'This is the very edge of the map, so there is no telling where the water goes from here.';
      case 'hollow': return (moved ? start + 'stop in a low spot that is not on the state\u2019s sinkhole list.' : 'This is a low spot that is not on the state\u2019s sinkhole list.')
        + ' Water may stand there, soak in, or leave through a pipe or opening the laser cannot see.';
      case 'nodata': return moved ? start + 'reach a spot the laser survey did not measure, so its path is lost there.' : 'The laser survey did not measure the ground here.';
      case 'outside': return 'This spot is outside the area the water map covers.';
      default: return 'Where this drop would end cannot be worked out.';
    }
  }

  async function load() {
    const info = await fetch('data/flow.json' + V).then((r) => r.json());
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data/flow.png' + V; });
    const g = Object.assign(document.createElement('canvas'), { width: info.width, height: info.height }).getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    return { info, data: g.getImageData(0, 0, info.width, info.height).data };
  }
  function streams({ info, data }) {
    const c = Object.assign(document.createElement('canvas'), { width: info.width, height: info.height }), g = c.getContext('2d');
    const paint = g.createImageData(info.width, info.height);
    for (let i = 0; i < data.length; i += 4) {
      const size = (data[i + 1] >> 4) & 3;                         // 0 none, 1 thread, 2 run, 3 creek
      if (size) paint.data.set([60, 170, 255, [0, 110, 190, 255][size]], i);
    }
    g.putImageData(paint, 0, 0);
    return c.toDataURL();
  }

  const api = { ENDS, cell, locate, place, trace, sentence, load, streams };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FarmWater = api;
})(typeof window === 'undefined' ? globalThis : window);
