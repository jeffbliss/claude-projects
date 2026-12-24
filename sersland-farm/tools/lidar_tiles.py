#!/usr/bin/env python3
"""Build lidar layers for the map: bare-earth hillshade, surface hillshade and canopy height.

Source: Iowa's 2020 statewide 1 m lidar elevation models (USGS 3DEP flights of
2019-2020), served as cloud-optimized GeoTIFFs by the University of Northern
Iowa GeoTREE Center. Both files are in UTM zone 15N (NAD83), metres.

Usage:  python3 tools/lidar_tiles.py [CACHE_DIR]
Needs numpy, scipy and Pillow.
Writes tiles/lidar_*/ and adds the layers to tiles/layers.json
"""
import json, math, os, sys
import numpy as np
from scipy import ndimage
from PIL import Image
import cog
import fetch_tiles as ft

GEOTREE = "https://geotree.geog.uni.edu/cog/iowa_statewide_%s_2020.tif"
TOP_Z = 17           # 0.43 m per pixel here; the data is 1 m
EXAGGERATION = 2.0


def utm15(lon, lat):
    """Longitude/latitude (degrees, GRS80) to UTM zone 15N easting/northing, Krueger series."""
    a, f = 6378137.0, 1 / 298.257222101
    n = f / (2 - f)
    A = a / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64)
    al = (n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16, 13 * n ** 2 / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240)
    e = math.sqrt(f * (2 - f))
    phi, lam = np.radians(lat), np.radians(lon + 93.0)
    t = np.sinh(np.arctanh(np.sin(phi)) - e * np.arctanh(e * np.sin(phi)))
    xi, eta = np.arctan2(t, np.cos(lam)), np.arctanh(np.sin(lam) / np.sqrt(1 + t * t))
    x, y = eta.copy(), xi.copy()
    for j, c in enumerate(al, 1):
        y += c * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
        x += c * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
    return 500000 + 0.9996 * A * x, 0.9996 * A * y


def hillshade(z):
    """Multidirectional hillshade, 0-1: four lights, each weighted by how squarely it hits the slope."""
    dy, dx = np.gradient(z * EXAGGERATION)
    slope = np.arctan(np.hypot(dx, dy))
    aspect = np.arctan2(dy, -dx)
    alt = math.radians(45)
    total = np.zeros_like(z)
    weight = np.zeros_like(z)
    for az in (225, 270, 315, 360):
        azr = math.radians(360 - az + 90)
        shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(azr - aspect)
        w = np.sin(aspect - azr) ** 2
        total += np.clip(shade, 0, 1) * w
        weight += w
    return total / np.maximum(weight, 1e-6)


def trail_relief(z, res):
    """Red relief image for finding trails: red deepens with slope, and brightness follows the
    local relief (the ground minus a smoothed copy of itself), so a bench cut across a hillside
    shows as a pale thread through the red, and a rut or ditch as a dark one."""
    dy, dx = np.gradient(z, res)
    steep = np.clip(np.degrees(np.arctan(np.hypot(dx, dy))) / 40.0, 0, 1) ** 0.8
    local = z - ndimage.gaussian_filter(z, 4.0 / res)
    light = 0.62 + 0.38 * np.tanh(local / 0.45)
    flat, red = np.array([250, 247, 240], np.float32), np.array([188, 30, 24], np.float32)
    rgb = (flat * (1 - steep[..., None]) + red * steep[..., None]) * light[..., None]
    return rgb.astype(np.float32)


def sample(grid, gx0, gy0, x, y, res=1.0):
    """Bilinear sample of a grid (left edge gx0, top edge gy0, cell size res) at UTM points x, y."""
    c = np.clip((x - gx0) / res - 0.5, 0, grid.shape[1] - 1.001)
    r = np.clip((gy0 - y) / res - 0.5, 0, grid.shape[0] - 1.001)
    c0, r0 = c.astype(np.int32), r.astype(np.int32)
    fc, fr = (c - c0).astype(np.float32), (r - r0).astype(np.float32)
    top = grid[r0, c0] * (1 - fc) + grid[r0, c0 + 1] * fc
    bot = grid[r0 + 1, c0] * (1 - fc) + grid[r0 + 1, c0 + 1] * fc
    return top * (1 - fr) + bot * fr


RAMP = np.array([[2, 222, 236, 170], [6, 160, 208, 110], [12, 86, 168, 78], [20, 34, 122, 62],
                 [28, 14, 84, 60], [40, 8, 48, 52]], dtype=np.float32)   # height m, r, g, b


def main():
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    f = 1 << (TOP_Z - ft.BASE_Z)
    X0, Y0 = tx0 * f, ty0 * f
    W, H = (tx1 - tx0 + 1) * f * ft.TILE, (ty1 - ty0 + 1) * f * ft.TILE
    west, _, _, north = ft.tile_bounds(TOP_Z, X0, Y0)
    step = ft.tile_size_m(TOP_Z) / ft.TILE
    mx = west + (np.arange(W) + 0.5) * step
    my = north - (np.arange(H) + 0.5) * step
    lon = np.degrees(mx / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp(my / ft.R)) - math.pi / 2)
    # The corners are enough to size the elevation window; the full grid of coordinates is made a band at a time.
    ex, ey = utm15(np.array([lon[0], lon[-1], lon[0], lon[-1]]), np.array([lat[0], lat[0], lat[-1], lat[-1]]))
    box = (ex.min() - 5, ey.min() - 5, ex.max() + 5, ey.max() + 5)
    print("UTM box %.0f %.0f %.0f %.0f" % box, flush=True)

    cache = os.path.join(sys.argv[1], "geotree.npz") if len(sys.argv) > 1 else None
    if cache and os.path.exists(cache):
        saved = np.load(cache)
        dem, dsm, gx, gy = saved["dem"], saved["dsm"], float(saved["gx"]), float(saved["gy"])
    else:
        dem, gx, gy = cog.Cog(GEOTREE % "dem").window(*box)
        dsm, _, _ = cog.Cog(GEOTREE % "dsm").window(*box)
        if cache:
            np.savez(cache, dem=dem, dsm=dsm, gx=gx, gy=gy)
    print("dem %s  %.1f-%.1f m,  dsm to %.1f m" % (dem.shape, np.nanmin(dem), np.nanmax(dem), np.nanmax(dsm)), flush=True)
    dem = np.where(np.isnan(dem), np.nanmedian(dem), dem)
    dsm = np.where(np.isnan(dsm), dem, dsm)

    def onto_tiles(grid):
        """Resample a UTM grid onto the tile grid, a band of rows at a time to stay within memory."""
        out = np.zeros((H, W), np.float32)
        for r0 in range(0, H, 1024):
            E, N = utm15(*np.meshgrid(lon, lat[r0:r0 + 1024]))
            out[r0:r0 + 1024] = sample(grid, gx, gy, E, N)
        return out

    def rgb(grid3):
        return Image.fromarray(np.stack([onto_tiles(grid3[..., k]) for k in range(3)], axis=-1).clip(0, 255).astype(np.uint8))

    def layers():
        ground = np.clip(hillshade(dem) * 1.15, 0, 1).astype(np.float32)
        yield "lidar_ground", Image.fromarray((onto_tiles(ground) * 255).astype(np.uint8)).convert("RGB")
        surface = np.clip(hillshade(dsm) * 1.15, 0, 1).astype(np.float32)
        yield "lidar_surface", Image.fromarray((onto_tiles(surface) * 255).astype(np.uint8)).convert("RGB")
        height = np.clip(dsm - dem, 0, 60)
        base = (0.35 + 0.65 * ground)[..., None] * np.array([236, 232, 222], dtype=np.float32)
        colour = np.stack([np.interp(height, RAMP[:, 0], RAMP[:, k]) for k in (1, 2, 3)], axis=-1).astype(np.float32)
        colour *= (0.55 + 0.45 * surface)[..., None]
        mix = np.clip((height - 1.0) / 1.5, 0, 1)[..., None]
        canopy = base * (1 - mix) + colour * mix
        del base, colour, mix, ground, surface, height
        yield "lidar_canopy", rgb(canopy)
        del canopy
        yield "lidar_trails", rgb(trail_relief(dem, 1.0))

    info = {
        "lidar_trails": ("Trail relief", "trails"),
        "lidar_ground": ("Lidar ground", "ground"),
        "lidar_surface": ("Lidar surface", "surface"),
        "lidar_canopy": ("Canopy height", "canopy"),
    }
    path = os.path.join(ft.ROOT, "tiles", "layers.json")
    meta = json.load(open(path))
    meta["layers"] = [l for l in meta["layers"] if l["id"] not in info]
    for lid, img in layers():
        stats = ft.cut_pyramid(img, lid, TOP_Z, X0, Y0)
        print("  %s: %d tiles, %.1f MB" % (lid, stats["tiles"], stats["bytes"] / 1e6), flush=True)
        meta["layers"].append({"id": lid, "label": info[lid][0], "kind": info[lid][1], "year": 2020,
                               "maxZoom": TOP_Z, "minZoom": ft.MIN_Z, "via": "geotree", **stats})
    json.dump(meta, open(path, "w"), indent=1)


if __name__ == "__main__":
    main()
