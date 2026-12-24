#!/usr/bin/env python3
"""Grid the lidar point cloud's ground returns at 0.5 m and render them for finding trails.

The published elevation models are 1 m. The point cloud behind them (USGS 3DEP,
IA_EasternIA_2019_B19, work unit IA_Eastern_3_2019) is dense enough in most
places to grid at half that, which is about what a foot trail needs.

Usage:  python3 tools/pointcloud_tiles.py LAZ_DIR
        LAZ_DIR holds the USGS_LPC_IA_EasternIA_2019_B19_15TXH*.laz tiles for the area
        (listed by https://tnmaccess.nationalmap.gov/api/v1/products, dataset "Lidar Point Cloud (LPC)").
Needs numpy, scipy, Pillow and laspy[lazrs].
Writes tiles/lidar_trails_50cm/, tiles/lidar_ground_50cm/ and updates tiles/layers.json
"""
import glob, json, math, os, sys
import numpy as np
from scipy import ndimage
from PIL import Image
import laspy
import fetch_tiles as ft
import lidar_tiles as lt

RES = 0.5
TOP_Z = 18           # 0.22 m per pixel here, so 0.5 m cells stay crisp


def main():
    laz_dir = sys.argv[1]
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    f = 1 << (TOP_Z - ft.BASE_Z)
    X0, Y0 = tx0 * f, ty0 * f
    W, H = (tx1 - tx0 + 1) * f * ft.TILE, (ty1 - ty0 + 1) * f * ft.TILE
    west, _, _, north = ft.tile_bounds(TOP_Z, X0, Y0)
    step = ft.tile_size_m(TOP_Z) / ft.TILE
    lon = np.degrees((west + (np.arange(W) + 0.5) * step) / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp((north - (np.arange(H) + 0.5) * step) / ft.R)) - math.pi / 2)
    # UTM extent from the four edges (cheap), then the full grid row by row later.
    ex, ey = lt.utm15(np.array([lon[0], lon[-1], lon[0], lon[-1]]), np.array([lat[0], lat[0], lat[-1], lat[-1]]))
    gx0, gy0 = math.floor(ex.min()) - 10, math.ceil(ey.max()) + 10
    cols = int((math.ceil(ex.max()) + 10 - gx0) / RES)
    rows = int((gy0 - (math.floor(ey.min()) - 10)) / RES)
    total = np.zeros((rows, cols), np.float64)
    count = np.zeros((rows, cols), np.uint16)

    files = sorted(glob.glob(os.path.join(laz_dir, "*.laz")))
    ground = everything = 0
    for path in files:
        with laspy.open(path) as reader:
            for pts in reader.chunk_iterator(4_000_000):
                everything += len(pts)
                keep = np.asarray(pts.classification) == 2
                x, y, z = np.asarray(pts.x)[keep], np.asarray(pts.y)[keep], np.asarray(pts.z)[keep]
                c = ((x - gx0) / RES).astype(np.int64)
                r = ((gy0 - y) / RES).astype(np.int64)
                ok = (c >= 0) & (c < cols) & (r >= 0) & (r < rows)
                flat = r[ok] * cols + c[ok]
                total += np.bincount(flat, weights=z[ok], minlength=rows * cols).reshape(rows, cols)
                count += np.bincount(flat, minlength=rows * cols).reshape(rows, cols).astype(np.uint16)
                ground += int(ok.sum())
        print("  %s  ground points so far %d" % (os.path.basename(path)[-15:], ground), flush=True)

    filled = count > 0
    area = rows * cols * RES * RES
    print("ground returns: %.2f per m2 overall, %.0f%% of 0.5 m cells hit, %d files, %d points read"
          % (ground / area, 100 * filled.mean(), len(files), everything), flush=True)

    dem = np.where(filled, total / np.maximum(count, 1), np.nan).astype(np.float32)
    # Fill empty cells from their neighbours: normalised Gaussian averaging, widening until none are left.
    for sigma in (0.6, 1.2, 2.5, 6.0, 20.0):
        gap = np.isnan(dem)
        if not gap.any():
            break
        w = ndimage.gaussian_filter((~gap).astype(np.float32), sigma)
        v = ndimage.gaussian_filter(np.where(gap, 0, dem), sigma)
        est = v / np.maximum(w, 1e-6)
        dem = np.where(gap & (w > 0.02), est, dem)
    dem = np.where(np.isnan(dem), np.nanmedian(dem), dem)
    dem = ndimage.gaussian_filter(dem, 0.5)          # takes the speckle off single returns

    del total, count, filled
    relief = lt.trail_relief(dem, RES)
    del dem
    # Resample onto the tile grid a band of rows at a time: the full grid of coordinates would not fit in memory.
    out = np.zeros((len(lat), len(lon), 3), np.uint8)
    for r0 in range(0, len(lat), 1024):
        E, N = lt.utm15(*np.meshgrid(lon, lat[r0:r0 + 1024]))
        for k in range(3):
            out[r0:r0 + 1024, :, k] = lt.sample(relief[..., k], gx0, gy0, E, N, RES)
    del relief
    layers = {"lidar_trails_50cm": Image.fromarray(out)}
    info = {"lidar_trails_50cm": ("Trail relief 50 cm", "trails50")}

    path = os.path.join(ft.ROOT, "tiles", "layers.json")
    meta = json.load(open(path))
    meta["layers"] = [l for l in meta["layers"] if l["id"] not in info]
    for lid, img in layers.items():
        stats = ft.cut_pyramid(img, lid, TOP_Z, X0, Y0)
        print("  %s: %d tiles, %.1f MB" % (lid, stats["tiles"], stats["bytes"] / 1e6), flush=True)
        meta["layers"].append({"id": lid, "label": info[lid][0], "kind": info[lid][1], "year": 2020,
                               "maxZoom": TOP_Z, "minZoom": ft.MIN_Z, "via": "usgs",
                               "groundPerM2": round(ground / area, 2), **stats})
    json.dump(meta, open(path, "w"), indent=1)


if __name__ == "__main__":
    main()
