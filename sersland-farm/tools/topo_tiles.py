"""Old USGS topographic maps as tile layers: the 1981 1:24,000 sheets and the 1906 1:62,500-era
Decorah sheet (surveyed 1901-03, published at 1:125,000).

Usage: python3 tools/topo_tiles.py DIR
DIR holds the GeoTIFFs from https://prd-tnm.s3.amazonaws.com/StagedProducts/Maps/HistoricalTopo/GeoTIFF/IA/ :
  IA_Freeport_174697_1981_24000_geo.tif, IA_Postville NW_175392_1981_24000_geo.tif, IA_Decorah_174460_1906_125000_geo.tif
(any file whose name contains Freeport_174697, PostvilleNW_175392 / Postville NW_175392, Decorah_174460),
plus the 1975 orthophotoquads IA_Decorah 1 SW_174449_1975 and IA_Decorah 4 NW_174459_1975.
Needs rasterio (pip install rasterio).

The 1981 sheets sit within a few metres of today's photos as published. The 1906 sheet is about
200 m off here as published, so it is refitted to nine road junctions that are still in place
(about 25 m RMS): good enough to see which roads and lanes are old, not to place a fence.
"""
import glob, json, math, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage
import rasterio
from rasterio.vrt import WarpedVRT
from rasterio.transform import from_bounds
from rasterio.enums import Resampling
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_tiles as ft
import lidar_tiles as lt

TOP_Z = 16
# Junctions matched by eye: (pixel in the 1906 sheet as published) -> (pixel where it really is),
# both in a 4 m grid whose north-west corner is FRAME_W, FRAME_N (UTM zone 15N).
A = np.array([(985, 826), (1384, 828), (1385, 1027), (195, 531), (378, 527), (190, 243), (380, 145), (185, 1238), (600, 1232)], float)
FRAME_W, FRAME_N, EXTRA = 605117.0, 4791770.0, 300
B = np.array([(1041, 829), (1444, 829), (1449, 1028), (226, 531), (424, 529), (226, 240), (424, 141), (247, 1234), (649, 1234)], float)


def find(folder, *keys):
    for k in keys:
        hit = glob.glob(os.path.join(folder, "*%s*.tif" % k))
        if hit:
            return hit[0]
    raise SystemExit("missing GeoTIFF for " + keys[0])


def warp(path, crs, bounds, w, h):
    with rasterio.open(path) as src, WarpedVRT(src, crs=crs, transform=from_bounds(*bounds, w, h), width=w, height=h,
                                               resampling=Resampling.cubic) as v:
        return v.read([1, 2, 3]).transpose(1, 2, 0)


def main():
    folder = sys.argv[1]
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    f = 1 << (TOP_Z - ft.BASE_Z)
    X0, Y0 = tx0 * f, ty0 * f
    W, H = (tx1 - tx0 + 1) * f * ft.TILE, (ty1 - ty0 + 1) * f * ft.TILE
    west, _, _, north = ft.tile_bounds(TOP_Z, X0, Y0)
    step = ft.tile_size_m(TOP_Z) / ft.TILE
    merc = (west, north - H * step, west + W * step, north)

    # 1981: two sheets that meet along latitude 43.25; take each side from its own sheet so the margins never show.
    north81 = warp(find(folder, "Freeport_174697"), "EPSG:3857", merc, W, H)
    south81 = warp(find(folder, "PostvilleNW_175392", "Postville NW_175392", "Postville%20NW_175392"), "EPSG:3857", merc, W, H)
    seam = ft.merc(43.25, -91.66)[1]
    row = int(round((north - seam) / step))
    m81 = north81.copy()
    m81[row:] = south81[row:]

    # 1975: USGS orthophotoquads (air photos printed as map sheets), flown 26 September 1975. Same seam.
    n75 = warp(find(folder, "Decorah_1_SW_174449", "Decorah 1 SW_174449"), "EPSG:3857", merc, W, H)
    s75 = warp(find(folder, "Decorah_4_NW_174459", "Decorah 4 NW_174459"), "EPSG:3857", merc, W, H)
    m75 = n75.copy()
    m75[row:] = s75[row:]

    # 1906: warp as published into a UTM grid, apply the refit, then resample onto the tile grid.
    # The junctions were measured in a 1545 x 1545 grid with this corner and these cell sizes;
    # EXTRA more rows on top carry the map north of it.
    n, rx, ry = 1545, 6182 / 1545, 6171 / 1545
    box = (FRAME_W, FRAME_N + EXTRA * ry - (n + EXTRA) * ry, FRAME_W + n * rx, FRAME_N + EXTRA * ry)
    raw = Image.fromarray(warp(find(folder, "Decorah_174460"), "EPSG:26915", box, n, n + EXTRA))
    shift = np.array([0, EXTRA])
    M = np.c_[A + shift, np.ones(len(A))]
    C, *_ = np.linalg.lstsq(M, B + shift, rcond=None)
    inv = np.linalg.inv(np.vstack([C.T, [0, 0, 1]]))
    fixed = np.asarray(raw.transform((n, n + EXTRA), Image.AFFINE, tuple(inv[:2].ravel()), Image.BICUBIC))
    lon = np.degrees((west + (np.arange(W) + 0.5) * step) / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp((north - (np.arange(H) + 0.5) * step) / ft.R)) - math.pi / 2)
    E, N = lt.utm15(*np.meshgrid(lon, lat))
    cols = (E - box[0]) / rx - 0.5
    rows = (box[3] - N) / ry - 0.5
    m06 = np.stack([ndimage.map_coordinates(fixed[..., k].astype(np.float32), [rows, cols], order=1, mode="nearest")
                    for k in range(3)], axis=-1).clip(0, 255).astype(np.uint8)

    path = os.path.join(ft.ROOT, "tiles", "layers.json")
    meta = json.load(open(path))
    new = {"topo_1981": ("1981 map", 1981, m81), "topo_1906": ("1906 map", 1906, m06), "topo_1975": ("1975", 1975, m75)}
    meta["layers"] = [l for l in meta["layers"] if l["id"] not in new]
    for lid, (label, year, img) in new.items():
        stats = ft.cut_pyramid(Image.fromarray(img), lid, TOP_Z, X0, Y0)
        print("  %s: %d tiles, %.1f MB" % (lid, stats["tiles"], stats["bytes"] / 1e6), flush=True)
        photo = {"kind": "bw", "flown": "1975-09-26"} if lid == "topo_1975" else {"kind": "map"}
        meta["layers"].append({"id": lid, "label": label, **photo, "year": year, "maxZoom": TOP_Z,
                               "minZoom": ft.MIN_Z, "via": "usgs", **stats})
    json.dump(meta, open(path, "w"), indent=1)


if __name__ == "__main__":
    main()
