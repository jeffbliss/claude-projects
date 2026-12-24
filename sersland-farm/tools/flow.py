#!/usr/bin/env python3
"""Work out which way water runs over the ground, for the "Follow the water" view.

From the 1 m bare-ground model: resample to a grid of about 3.5 m, decide where water can stop,
then record for every cell its downhill neighbour, where a drop let go there ends up, and how much
ground drains through it. Water can stop in three kinds of place:

  a mapped sinkhole   the lowest cell inside each outline in the state inventory;
  a hollow            the lowest cell of a closed hollow that is NOT in the inventory, is at least
                      HOLLOW_DEPTH deep and could hold HOLLOW_RUNOFF of water off all the ground that
                      drains to it, so ordinary rain would not spill out of it (quarry pits, ponds,
                      dug basins, sinkholes nobody has listed). What happens there is not known;
  the edge            the outer ring of cells: beyond it there is no ground model.

Every smaller hollow is filled to its brim so the water spills on; most are flaws in the grid or
road banks with a culvert the laser cannot see.

Usage: python3 tools/flow.py CACHE_DIR      (CACHE_DIR holds geotree.npz, as for lidar_tiles.py)
Writes data/flow.png and data/flow.json. For each pixel of flow.png (read by water.js and stats.py):
  red    low 8 bits of the ground height, in whole feet above "baseFeet"
  green  bits 0-3  direction 0-8 (0 = stops here; 1-8 = N, NE, E, SE, S, SW, W, NW)
         bits 4-5  stream class 0-3 (how much ground drains through: under 2.5, 15, 100 acres, or more)
         bits 6-7  high 2 bits of the height
  blue   where a drop let go here ends: 0 cannot be determined, 1 mapped sinkhole, 2 leaves the
         modeled area, 3 hollow not in the inventory, 4 no ground data
"""
import heapq, json, math, os, sys
import numpy as np
from scipy import ndimage
from PIL import Image, ImageDraw
from numba import njit
import fetch_tiles as ft
import lidar_tiles as lt

PER_TILE = 128
HOLLOW_DEPTH = 0.3          # metres
HOLLOW_RUNOFF = 0.0508      # metres of water off the whole catchment: 2 inches
UNKNOWN, SINKHOLE, EDGE, HOLLOW, NO_DATA = range(5)
FT = 0.3048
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


@njit(cache=True)
def fates(z, d, stop, steps):
    """Hand each stopping cell's fate up to everything that drains to it. The downhill neighbour is always lower, so go from the lowest up."""
    rows, cols = z.shape
    out = stop.copy()
    for i in np.argsort(z.ravel()):
        r, c = i // cols, i % cols
        k = d[r, c]
        if k:
            out[r, c] = out[r + steps[k][0], c + steps[k][1]]
    return out


def frame():
    """The grid shared with stats.py: columns, rows, and its edges in web-map metres."""
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    west, south, _, _ = ft.tile_bounds(ft.BASE_Z, tx0, ty1)
    _, _, east, north = ft.tile_bounds(ft.BASE_Z, tx1, ty0)
    return (tx1 - tx0 + 1) * PER_TILE, (ty1 - ty0 + 1) * PER_TILE, west, south, east, north


def masks(path, keep=lambda p: True):
    """One mask on the grid for each polygon in a GeoJSON file, holes left out."""
    W, H, west, south, east, north = frame()
    # Pillow counts a pixel's centre as its whole number, hence the half.
    px = lambda x, y: ((ft.merc(y, x)[0] - west) / (east - west) * W - 0.5, (north - ft.merc(y, x)[1]) / (north - south) * H - 0.5)
    for f in json.load(open(path))["features"]:
        g = f["geometry"]
        polys = {"Polygon": [g["coordinates"]], "MultiPolygon": g["coordinates"]}.get(g["type"], [])
        for rings in polys if keep(f["properties"]) else []:
            m = Image.new("1", (W, H))
            draw = ImageDraw.Draw(m)
            for k, ring in enumerate(rings):
                draw.polygon([px(x, y) for x, y in ring], fill=0 if k else 1, outline=0 if k else 1)
            yield np.asarray(m)


def lowest(z, where):
    i = np.argmin(np.where(where, z, np.inf))
    return i // z.shape[1], i % z.shape[1]


def main():
    saved = np.load(os.path.join(sys.argv[1], "geotree.npz"))
    dem, gx, gy = saved["dem"], float(saved["gx"]), float(saved["gy"])
    gap = np.isnan(dem)
    dem = ndimage.gaussian_filter(np.where(gap, np.nanmedian(dem), dem), 1.5)
    W, H, west, south, east, north = frame()
    mx = west + (east - west) * (np.arange(W) + 0.5) / W
    my = north - (north - south) * (np.arange(H) + 0.5) / H
    lon = np.degrees(mx / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp(my / ft.R)) - math.pi / 2)
    at = lt.utm15(*np.meshgrid(lon, lat))
    z = lt.sample(dem, gx, gy, *at).astype(np.float64)
    missing = lt.sample(gap.astype(np.float32), gx, gy, *at) > 0
    cell = (east - west) / W * math.cos(math.radians(lat[H // 2]))

    stop = np.zeros((H, W), np.uint8)
    stop[0], stop[-1], stop[:, 0], stop[:, -1] = EDGE, EDGE, EDGE, EDGE
    stop[missing] = NO_DATA
    n = 0
    for m in masks(os.path.join(ft.ROOT, "data", "sinkholes.geojson")):
        if m.any():
            n += 1
            stop[lowest(z, m)] = SINKHOLE

    # First pass: let every other hollow spill, to learn how deep each is and how much ground feeds it.
    filled = fill(z, stop > 0)
    d = directions(filled, stop > 0, STEPS)
    acc = gather(filled, d, STEPS)
    label, count = ndimage.label(filled - z > 0.02, np.ones((3, 3)))
    ids = np.arange(1, count + 1)
    depth = ndimage.maximum(filled - z, label, ids)
    runoff = ndimage.sum(filled - z, label, ids) / ndimage.maximum(acc, label, ids)
    kept = ids[(depth >= HOLLOW_DEPTH) & (runoff >= HOLLOW_RUNOFF)]
    for i in kept:
        stop[lowest(z, label == i)] = HOLLOW
    # Second pass: inside the hollows that hold their water, turn it toward the lowest cell. Everywhere else the
    # directions stand; opening the hollows and starting over would pull in creeks from across their rims.
    held = np.isin(label, kept)
    inside = fill(np.where(held, z, 1e6), (stop == HOLLOW))
    d[held] = directions(inside, stop > 0, STEPS)[held]
    filled = np.where(held, inside, filled)
    acc = gather(filled, d, STEPS)
    end = fates(filled, d, stop, STEPS)

    acres = acc * cell * cell / 4046.8564
    stream = np.digitize(acres, [2.5, 15, 100]).astype(np.uint8)        # threads, runs, creeks
    feet = np.round(z / FT).astype(int)
    base = int(feet.min())
    q = feet - base
    assert q.max() < 1024
    rgb = np.stack([q & 255, d | (stream << 4) | ((q >> 8) << 6), end], axis=-1).astype(np.uint8)
    png = os.path.join(ft.ROOT, "data", "flow.png")
    Image.fromarray(rgb).save(png, optimize=True)
    json.dump({"width": W, "height": H, "bounds": [[float(lat[-1] - (lat[-2] - lat[-1]) / 2), float(lon[0] - (lon[1] - lon[0]) / 2)],
                                                   [float(lat[0] + (lat[0] - lat[1]) / 2), float(lon[-1] + (lon[1] - lon[0]) / 2)]],
               "west": west, "east": east, "north": north, "south": south, "cellMetres": round(cell, 3), "baseFeet": base,
               "ends": ["unknown", "sinkhole", "edge", "hollow", "nodata"], "sinkholes": n, "hollows": len(kept)},
              open(os.path.join(ft.ROOT, "data", "flow.json"), "w"), indent=1)
    print("grid %dx%d, cell %.2f m, %d sinkholes, %d other hollows, ends %s, stream cells %s, %.0f KB"
          % (W, H, cell, n, len(kept), np.bincount(end.ravel(), minlength=5).tolist(), np.bincount(stream.ravel()).tolist(), os.path.getsize(png) / 1e3))


if __name__ == "__main__":
    main()
