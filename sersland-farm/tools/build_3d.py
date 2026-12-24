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
    # Only trees stand up in the model. A building or silo raised from a handful of height samples
    # turns into a lump with the roof smeared down its sides, so anything tall that is not green in
    # the 2023 infrared photo stays flat and is shown by the photo alone.
    fine = mosaic("naip_2023_cir", ft.BASE_Z, tx0, ty0, tx1, ty1)           # bands: infrared, red, green
    fw, fh = fine.size
    px = np.asarray(fine, np.float32)
    green = (px[..., 0] - px[..., 1]) / np.maximum(px[..., 0] + px[..., 1], 1) > 0.12
    green = ndimage.binary_opening(green, iterations=2)
    fx = west + (east - west) * (np.arange(fw) + 0.5) / fw
    fy = north - (north - south) * (np.arange(fh) + 0.5) / fh
    flon = np.degrees(fx / ft.R)
    flat = np.degrees(2 * np.arctan(np.exp(fy / ft.R)) - math.pi / 2)
    above = np.zeros((fh, fw), np.float32)
    tall = np.maximum(dsm - dem, 0)
    for r0 in range(0, fh, 1024):
        Ef, Nf = lt.utm15(*np.meshgrid(flon, flat[r0:r0 + 1024]))
        above[r0:r0 + 1024] = lt.sample(tall, gx, gy, Ef, Nf)
    # Smoothed, because single tree tops at the model's spacing would alias into spikes.
    above = ndimage.grey_opening(above, size=(5, 5))      # drops power lines and other thin things over grass
    trees = ndimage.gaussian_filter(above * green, 3.0)
    cols = (mx - west) / (east - west) * fw - 0.5
    rows = (north - my) / (north - south) * fh - 0.5
    trees = ndimage.map_coordinates(trees, np.meshgrid(rows, cols, indexing="ij"), order=1, mode="nearest")

    heights = {}
    ground = lt.sample(ndimage.gaussian_filter(dem, 1.5), gx, gy, E, N)
    for name, h in (("height", ground + trees), ("ground", ground)):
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
