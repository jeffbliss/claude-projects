#!/usr/bin/env python3
"""Build the files the 3D view needs: a height map and one draped picture per layer.

Usage:  python3 tools/build_3d.py CACHE_DIR      (CACHE_DIR holds geotree.npz from lidar_tiles.py)
Reads the finished tiles under tiles/, so run it after the tile scripts.
Writes 3d/height.png (16-bit heights in the red and green channels), 3d/<layer>.jpg and 3d/scene.json
"""
import json, math, os, sys
import numpy as np
from scipy import ndimage
from PIL import Image
import fetch_tiles as ft
import lidar_tiles as lt

Image.MAX_IMAGE_PIXELS = None
GRID = 640            # height samples per side
TEXTURE = 4096        # pixels per side of each draped picture
DRAPES = [("naip_2023_nc", "Photo, 2023"), ("naip_2025_nc", "Photo, 2025"),
          ("lidar_canopy", "Tree height"), ("lidar_trails", "Hidden trails")]


def mosaic(layer, z, tx0, ty0, tx1, ty1):
    f = 1 << (z - ft.BASE_Z)
    out = Image.new("RGB", ((tx1 - tx0 + 1) * f * ft.TILE, (ty1 - ty0 + 1) * f * ft.TILE))
    for x in range(tx0 * f, (tx1 + 1) * f):
        for y in range(ty0 * f, (ty1 + 1) * f):
            with Image.open(os.path.join(ft.ROOT, "tiles", layer, str(z), str(x), "%d.webp" % y)) as t:
                out.paste(t.convert("RGB"), ((x - tx0 * f) * ft.TILE, (y - ty0 * f) * ft.TILE))
    return out


def main():
    saved = np.load(os.path.join(sys.argv[1], "geotree.npz"))
    dem, dsm, gx, gy = saved["dem"], saved["dsm"], float(saved["gx"]), float(saved["gy"])
    dem = np.where(np.isnan(dem), np.nanmedian(dem), dem)
    dsm = np.where(np.isnan(dsm), dem, dsm)
    # Tree tops at this spacing would alias into spikes, so smooth the surface first.
    surface = ndimage.gaussian_filter(np.maximum(dsm, dem), 2.5)

    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    west, south, _, _ = ft.tile_bounds(ft.BASE_Z, tx0, ty1)
    _, _, east, north = ft.tile_bounds(ft.BASE_Z, tx1, ty0)
    mx = west + (east - west) * np.arange(GRID) / (GRID - 1)
    my = north - (north - south) * np.arange(GRID) / (GRID - 1)
    lon = np.degrees(mx / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp(my / ft.R)) - math.pi / 2)
    E, N = lt.utm15(*np.meshgrid(lon, lat))
    out = os.path.join(ft.ROOT, "3d")
    os.makedirs(out, exist_ok=True)
    heights = {}
    for name, grid in (("height", surface), ("ground", ndimage.gaussian_filter(dem, 1.5))):
        h = lt.sample(grid, gx, gy, E, N)
        heights[name] = h
        q = np.round((h - 250.0) * 100).astype(np.uint16)          # centimetres above 250 m
        rgb = np.stack([q >> 8, q & 255, np.zeros_like(q)], axis=-1).astype(np.uint8)
        Image.fromarray(rgb).save(os.path.join(out, name + ".png"), optimize=True)

    meta = json.load(open(os.path.join(ft.ROOT, "tiles", "layers.json")))
    have = {l["id"]: l for l in meta["layers"]}
    drapes = []
    for lid, label in DRAPES:
        if lid not in have:
            continue
        z = min(have[lid]["maxZoom"], 17)
        img = mosaic(lid, z, tx0, ty0, tx1, ty1).resize((TEXTURE, TEXTURE), Image.LANCZOS)
        img.save(os.path.join(out, lid + ".jpg"), quality=84, optimize=True, progressive=True)
        drapes.append({"id": lid, "label": label})
        print("  %s %.1f MB" % (lid, os.path.getsize(os.path.join(out, lid + ".jpg")) / 1e6), flush=True)

    mid = math.radians((lat[0] + lat[-1]) / 2)
    json.dump({
        "grid": GRID, "base": 250.0, "unit": 0.01,
        "bounds": [[float(lat[-1]), float(lon[0])], [float(lat[0]), float(lon[-1])]],
        "widthMetres": float((east - west) * math.cos(mid)), "heightMetres": float((north - south) * math.cos(mid)),
        "low": float(heights["ground"].min()), "high": float(heights["ground"].max()),
        "drapes": drapes,
    }, open(os.path.join(out, "scene.json"), "w"), indent=1)
    print("ground %.0f-%.0f m" % (heights["ground"].min(), heights["ground"].max()))


if __name__ == "__main__":
    main()
