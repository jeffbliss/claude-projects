#!/usr/bin/env python3
"""Build elevation tiles for the 3D view of maplibre.html.

Usage:  python3 tools/terrain_tiles.py GEOTREE_NPZ [SURROUNDINGS_NPZ]
Needs numpy, scipy and Pillow.

GEOTREE_NPZ is the 1 m elevation cache written by tools/lidar_tiles.py (dem, gx, gy in UTM 15N).
The country around the farm, out to the edge of the backdrop photo, comes from an 8 m overview
inside the same statewide file. SURROUNDINGS_NPZ is where to cache that (it is read if it exists).

Writes tiles/terrain/<z>/<x>/<y>.png and tiles/terrain.json

Tiles are 512 px, on the same grid as the pictures, in "terrarium" encoding:
    metres = red * 256 + green + blue / 256 - 32768
Heights are relative to "base" in terrain.json, not to sea level. The map treats ground without
tiles as height 0, so a base near the farm's own height, with the outermost ground eased down (or
up) to it, leaves no cliff at the edge of the data.
"""
import json, math, os, shutil, struct, sys
import numpy as np
from scipy import ndimage
from PIL import Image
import cog
import fetch_tiles as ft
from lidar_tiles import GEOTREE, sample, utm15

TOP_Z = 15           # 1.7 m per pixel here
MIN_Z = 9            # the map looks one level below its own zoom, so go well under its lowest zoom
OVERVIEW_M = 8       # cell size wanted for the surroundings
SMOOTH_M = 1.5       # gaussian smoothing of the 1 m ground
FEATHER_M = 150      # width of the blend from the 1 m ground into the 8 m surroundings
EASE_M = 900         # width of the easing to the base height at the outer edge
FARM_STEP = 1 / 16   # heights are rounded to this many metres on the farm ...
OUTER_STEP = 1 / 2   # ... and this many around it, which keeps the files small


def overview(url, res):
    """The Cog for the reduced copy, inside a big little-endian GeoTIFF, whose cells are `res` metres."""
    full = cog.Cog(url)
    off = struct.unpack("<Q", cog.fetch(url, 8, 8))[0]
    while off:
        n = struct.unpack("<Q", cog.fetch(url, off, 8))[0]
        raw = cog.fetch(url, off + 8, n * 20 + 8)
        tags = {}
        for i in range(n):
            tag, typ, count = struct.unpack("<HHQ", raw[i * 20:i * 20 + 12])
            tags[tag] = (typ, count, raw[i * 20 + 12:i * 20 + 20])
        off = struct.unpack("<Q", raw[n * 20:])[0]

        def values(tag):
            typ, count, inline = tags[tag]
            dtype = {3: "<u2", 4: "<u4", 16: "<u8"}[typ]
            size = count * np.dtype(dtype).itemsize
            data = inline[:size] if size <= 8 else cog.fetch(url, struct.unpack("<Q", inline)[0], size)
            return np.frombuffer(data, dtype=dtype)

        width = int(values(256)[0])
        if round(full.width / width) != res:
            continue
        full.tags = {**full.tags, 324: values(324), 325: values(325)}
        full.res = (full.width / width * full.res[0],) * 2
        full.width, full.height = width, int(values(257)[0])
        full.tw, full.th = int(values(322)[0]), int(values(323)[0])
        full.compression = int(values(259)[0])
        full.predictor = int(values(317)[0]) if 317 in tags else 1
        return full
    raise RuntimeError("no %s m overview in %s" % (res, url))


def fill(grid):
    """Replace missing cells with the nearest one that has a height."""
    gaps = np.isnan(grid)
    if gaps.any():
        near = ndimage.distance_transform_edt(gaps, return_distances=False, return_indices=True)
        grid = grid[tuple(near)]
    return grid


def smoothstep(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def halve(grid):
    return grid.reshape(grid.shape[0] // 2, 2, grid.shape[1] // 2, 2).mean(axis=(1, 3))


def write_tiles(height, on_farm, z, x0, y0, out):
    count = size = 0
    step = np.where(on_farm > 0, FARM_STEP * (1 if z == TOP_Z else 2), OUTER_STEP)
    v = np.round((np.round(height / step) * step + 32768) * 256).astype(np.uint32)
    rgb = np.stack([v >> 16, (v >> 8) & 255, v & 255], axis=-1).astype(np.uint8)
    for i in range(rgb.shape[1] // ft.TILE):
        d = os.path.join(out, str(z), str(x0 + i))
        os.makedirs(d, exist_ok=True)
        for j in range(rgb.shape[0] // ft.TILE):
            p = os.path.join(d, "%d.png" % (y0 + j))
            Image.fromarray(rgb[j * ft.TILE:(j + 1) * ft.TILE, i * ft.TILE:(i + 1) * ft.TILE]).save(p, compress_level=9)
            count += 1
            size += os.path.getsize(p)
    return count, size


def main():
    saved = np.load(sys.argv[1])
    dem, gx, gy = fill(saved["dem"]), float(saved["gx"]), float(saved["gy"])
    dem = ndimage.gaussian_filter(dem, SMOOTH_M)

    # The backdrop's extent, in whole tiles at TOP_Z.
    meta = json.load(open(os.path.join(ft.ROOT, "tiles", "layers.json")))
    (south, west), (north, east) = (meta.get("backdrop") or meta)["bounds"]
    s = ft.tile_size_m(TOP_Z)
    mx0, my0 = ft.merc(south, west)
    mx1, my1 = ft.merc(north, east)
    X0, X1 = round((mx0 + ft.ORIGIN) / s), round((mx1 + ft.ORIGIN) / s)
    Y0, Y1 = round((ft.ORIGIN - my1) / s), round((ft.ORIGIN - my0) / s)
    step = s / ft.TILE
    mx = -ft.ORIGIN + X0 * s + (np.arange((X1 - X0) * ft.TILE) + 0.5) * step
    my = ft.ORIGIN - Y0 * s - (np.arange((Y1 - Y0) * ft.TILE) + 0.5) * step
    lon, lat = np.degrees(mx / ft.R), np.degrees(2 * np.arctan(np.exp(my / ft.R)) - math.pi / 2)
    E, N = utm15(*np.meshgrid(lon, lat))

    cache = sys.argv[2] if len(sys.argv) > 2 else None
    if cache and os.path.exists(cache):
        o = np.load(cache)
        around, ax, ay, res = o["dem"], float(o["gx"]), float(o["gy"]), float(o["res"])
    else:
        c = overview(GEOTREE % "dem", OVERVIEW_M)
        around, ax, ay = c.window(E.min() - 50, N.min() - 50, E.max() + 50, N.max() + 50)
        res = c.res[0]
        if cache:
            np.savez(cache, dem=around, gx=ax, gy=ay, res=res)
    print("surroundings %s at %.2f m, %.0f-%.0f m, %d gaps" %
          (around.shape, res, np.nanmin(around), np.nanmax(around), np.isnan(around).sum()), flush=True)
    height = sample(fill(around), ax, ay, E, N, res)

    # Lay the 1 m ground over it, feathered.
    inside = np.minimum(np.minimum(E - gx, gx + dem.shape[1] - E), np.minimum(gy - N, N - (gy - dem.shape[0])))
    mix = smoothstep(inside / FEATHER_M).astype(np.float32)
    height = height * (1 - mix) + sample(dem, gx, gy, E, N) * mix

    base = float(round(np.median(dem)))
    ground = step * math.cos(math.radians((south + north) / 2))      # metres on the ground per pixel
    rows, cols = np.arange(height.shape[0]), np.arange(height.shape[1])
    edge = np.minimum(np.minimum(rows, rows[::-1])[:, None], np.minimum(cols, cols[::-1])[None, :]) * ground
    height = (height - base) * smoothstep(edge / EASE_M).astype(np.float32)

    out = os.path.join(ft.ROOT, "tiles", "terrain")
    shutil.rmtree(out, ignore_errors=True)
    tiles = size = 0
    z, x0, y0 = TOP_Z, X0, Y0
    while True:
        n, b = write_tiles(height, mix, z, x0, y0, out)
        print("  z%d: %d tiles, %.1f MB" % (z, n, b / 1e6), flush=True)
        tiles, size = tiles + n, size + b
        if z == MIN_Z:
            break
        # Fill out to whole tiles one level up. The edge is already at the base height, so zero continues it.
        t = ft.TILE
        pad = (((y0 % 2) * t, ((y0 + height.shape[0] // t) % 2) * t),
               ((x0 % 2) * t, ((x0 + height.shape[1] // t) % 2) * t))
        height, mix = halve(np.pad(height, pad)), halve(np.pad(mix, pad))
        z, x0, y0 = z - 1, x0 // 2, y0 // 2

    json.dump({"encoding": "terrarium", "minZoom": MIN_Z, "maxZoom": TOP_Z, "tileSize": ft.TILE,
               "bounds": [[south, west], [north, east]], "base": base, "tiles": tiles, "bytes": size},
              open(os.path.join(ft.ROOT, "tiles", "terrain.json"), "w"), indent=1)
    print("terrain: %d tiles, %.1f MB, base %.0f m" % (tiles, size / 1e6, base), flush=True)


if __name__ == "__main__":
    main()
