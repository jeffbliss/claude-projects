#!/usr/bin/env python3
"""Work out which way water runs over the ground, for the "Follow the water" view.

From the 1 m bare-ground model: resample to a grid of about 3.5 m, fill closed hollows so water
spills out of them (except the sinkholes in the state inventory, which are left open as places
where water goes underground), then record for every cell its downhill neighbour and how much
ground drains through it.

Usage: python3 tools/flow.py CACHE_DIR      (CACHE_DIR holds geotree.npz, as for lidar_tiles.py)
Writes data/flow.png and data/flow.json
  flow.png: red and green = ground height in tenths of a metre above 250 m (red is the high byte);
            blue = direction 0-8 in the low four bits (0 = stops here; 1-8 = N, NE, E, SE, S, SW, W, NW)
                   plus a stream class 0-3 in the next two bits (how much ground drains through).
"""
import heapq, json, math, os, sys
import numpy as np
from scipy import ndimage
from PIL import Image, ImageDraw
from numba import njit
import fetch_tiles as ft
import lidar_tiles as lt

PER_TILE = 128
STEPS = np.array([(0, 0), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)])


@njit(cache=True)
def fill(z, open_cell):
    """Priority-flood: raise every closed hollow to its spill level plus a hair, so each cell has a way down."""
    rows, cols = z.shape
    out = z.copy()
    done = np.zeros(z.shape, np.bool_)
    heap = [(0.0, 0, 0)][:0]
    for r in range(rows):
        for c in range(cols):
            if r == 0 or c == 0 or r == rows - 1 or c == cols - 1 or open_cell[r, c]:
                heapq.heappush(heap, (out[r, c], r, c))
                done[r, c] = True
    while len(heap) > 0:
        h, r, c = heapq.heappop(heap)
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr, cc = r + dr, c + dc
                if (dr != 0 or dc != 0) and 0 <= rr < rows and 0 <= cc < cols and not done[rr, cc]:
                    done[rr, cc] = True
                    if out[rr, cc] <= h:
                        out[rr, cc] = h + 1e-4
                    heapq.heappush(heap, (out[rr, cc], rr, cc))
    return out


@njit(cache=True)
def directions(z, open_cell, steps):
    rows, cols = z.shape
    d = np.zeros(z.shape, np.uint8)
    for r in range(1, rows - 1):
        for c in range(1, cols - 1):
            if open_cell[r, c]:
                continue
            best, k = 0.0, 0
            for i in range(1, 9):
                dr, dc = steps[i]
                drop = (z[r, c] - z[r + dr, c + dc]) / (1.41421356 if dr != 0 and dc != 0 else 1.0)
                if drop > best:
                    best, k = drop, i
            d[r, c] = k
    return d


@njit(cache=True)
def gather(z, d, steps):
    """How many cells drain through each cell: visit from the highest down, passing the count along."""
    rows, cols = z.shape
    acc = np.ones(z.shape, np.float32)
    order = np.argsort(-z.ravel())
    for i in order:
        r, c = i // cols, i % cols
        k = d[r, c]
        if k:
            acc[r + steps[k][0], c + steps[k][1]] += acc[r, c]
    return acc


def main():
    saved = np.load(os.path.join(sys.argv[1], "geotree.npz"))
    dem, gx, gy = saved["dem"], float(saved["gx"]), float(saved["gy"])
    dem = ndimage.gaussian_filter(np.where(np.isnan(dem), np.nanmedian(dem), dem), 1.5)
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    W, H = (tx1 - tx0 + 1) * PER_TILE, (ty1 - ty0 + 1) * PER_TILE
    west, south, _, _ = ft.tile_bounds(ft.BASE_Z, tx0, ty1)
    _, _, east, north = ft.tile_bounds(ft.BASE_Z, tx1, ty0)
    mx = west + (east - west) * (np.arange(W) + 0.5) / W
    my = north - (north - south) * (np.arange(H) + 0.5) / H
    lon = np.degrees(mx / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp(my / ft.R)) - math.pi / 2)
    z = lt.sample(dem, gx, gy, *lt.utm15(*np.meshgrid(lon, lat))).astype(np.float64)

    # Inventoried sinkholes stay open: the lowest cell inside each outline swallows the water.
    mask = Image.new("I", (W, H), 0)
    draw = ImageDraw.Draw(mask)
    sinks = json.load(open(os.path.join(ft.ROOT, "data", "sinkholes.geojson")))["features"]
    n = 0
    for s in sinks:
        g = s["geometry"]
        rings = [g["coordinates"][0]] if g["type"] == "Polygon" else [p[0] for p in g["coordinates"]] if g["type"] == "MultiPolygon" else []
        for ring in rings:
            n += 1
            pts = [((ft.merc(y, x)[0] - west) / (east - west) * W, (north - ft.merc(y, x)[1]) / (north - south) * H) for x, y in ring]
            draw.polygon(pts, fill=n, outline=n)
    label = np.asarray(mask)
    open_cell = np.zeros((H, W), bool)
    ids = np.unique(label[label > 0])
    low = ndimage.minimum_position(z, label, ids)
    for r, c in low:
        open_cell[r, c] = True
    filled = fill(z, open_cell)
    d = directions(filled, open_cell, STEPS)
    acc = gather(filled, d, STEPS)
    cell = (east - west) / W * math.cos(math.radians(lat[H // 2]))
    acres = acc * cell * cell / 4046.86
    stream = np.digitize(acres, [2.5, 15, 100]).astype(np.uint8)        # threads, runs, creeks
    q = np.round((z - 250.0) * 10).astype(np.uint16)
    rgb = np.stack([q >> 8, q & 255, d | (stream << 4)], axis=-1).astype(np.uint8)
    Image.fromarray(rgb).save(os.path.join(ft.ROOT, "data", "flow.png"), optimize=True)
    json.dump({"width": W, "height": H, "bounds": [[float(lat[-1] - (lat[-2] - lat[-1]) / 2), float(lon[0] - (lon[1] - lon[0]) / 2)],
                                                   [float(lat[0] + (lat[0] - lat[1]) / 2), float(lon[-1] + (lon[1] - lon[0]) / 2)]],
               "west": west, "east": east, "north": north, "south": south, "cellMetres": round(cell, 3), "base": 250.0, "unit": 0.1,
               "sinkholes": int(len(ids))}, open(os.path.join(ft.ROOT, "data", "flow.json"), "w"), indent=1)
    print("grid %dx%d, cell %.2f m, %d open sinkholes, %.1f%% of cells in filled hollows, stream cells %s, %.0f KB"
          % (W, H, cell, len(ids), 100 * (filled - z > 0.05).mean(), np.bincount(stream.ravel()).tolist(),
             os.path.getsize(os.path.join(ft.ROOT, "data", "flow.png")) / 1e3))
    Image.fromarray(((stream > 0) * 255).astype(np.uint8)).save("/tmp/claude-0/s/797939690561/scratchpad/streams.png") if os.path.isdir("/tmp/claude-0/s/797939690561/scratchpad") else None


if __name__ == "__main__":
    main()
