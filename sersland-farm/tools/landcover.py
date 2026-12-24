#!/usr/bin/env python3
"""Land cover from the USGS Annual National Land Cover Database (NLCD), for the soils view.

NLCD sorts every 30 m square of the country into a kind of cover (crops, hay or pasture, woods,
developed ...) for each year from 1985. This fetches the newest year and 1985 for the map's area
from Esri's hosted copy of the USGS data, and writes them as one small picture the map can read.

Usage: python3 tools/landcover.py [SCRATCH_DIR]
Needs rasterio, pyproj, shapely, numpy, Pillow.
Writes data/landcover.png (red = class code in the newest year, green = class code in 1985, on a
grid of about 7 m so the 30 m squares keep their shape) and data/landcover.json
"""
import calendar, datetime, json, math, os, sys, urllib.request
import numpy as np
from PIL import Image, ImageDraw
import pyproj, rasterio
from shapely.geometry import shape
import fetch_tiles as ft

SERVICE = "https://di-nlcd.img.arcgis.com/arcgis/rest/services/USA_NLCD_Annual_LandCover/ImageServer/exportImage"
YEARS = (2024, 1985)
PER_TILE = 64
# NLCD class codes -> plain name and the colour NLCD's own legend uses.
CLASSES = {11: ("Open water", "#466b9f"), 21: ("Developed: lawns, roadsides, farmyards", "#dec5c5"), 22: ("Developed: roads and buildings", "#d99282"),
           23: ("Developed: built up", "#eb0000"), 24: ("Developed: built up", "#ab0000"), 31: ("Bare ground or rock", "#b3ac9f"),
           41: ("Woods (leafy trees)", "#68ab5f"), 42: ("Woods (evergreens)", "#1c5f2c"), 43: ("Woods (mixed)", "#b5c58f"),
           52: ("Brush", "#ccb879"), 71: ("Grassland", "#dfdfc2"), 81: ("Hay or pasture", "#dcd939"), 82: ("Row crops", "#ab6c28"),
           90: ("Wooded wetland", "#b8d9eb"), 95: ("Marsh", "#6c9fb8")}


def fetch(year, box, folder):
    path = os.path.join(folder, "nlcd_%d.tif" % year)
    if not os.path.exists(path):
        x0, y0, x1, y1 = box
        t = calendar.timegm(datetime.datetime(year, 6, 1).timetuple()) * 1000
        url = ("%s?bbox=%d,%d,%d,%d&bboxSR=5070&imageSR=5070&size=%d,%d&format=tiff&pixelType=U8&interpolation=RSP_NearestNeighbor"
               "&time=%d&renderingRule=%%7B%%22rasterFunction%%22%%3A%%22None%%22%%7D&f=image" % (SERVICE, x0, y0, x1, y1, (x1 - x0) // 30, (y1 - y0) // 30, t))
        urllib.request.urlretrieve(url, path)
    with rasterio.open(path) as r:
        return r.read(1)


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else "."
    meta = json.load(open(os.path.join(ft.ROOT, "tiles", "layers.json")))
    (s, w), (n, e) = meta["bounds"]
    albers = pyproj.Transformer.from_crs(4326, 5070, always_xy=True)
    xs, ys = albers.transform([w, e, w, e], [s, s, n, n])
    # NLCD's 30 m squares have their edges at 15 m past each multiple of 30 in this projection.
    snap = lambda v, up: (math.ceil((v - 15) / 30) if up else math.floor((v - 15) / 30)) * 30 + 15
    box = (snap(min(xs), 0) - 60, snap(min(ys), 0) - 60, snap(max(xs), 1) + 60, snap(max(ys), 1) + 60)
    grids = [fetch(y, box, folder) for y in YEARS]

    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    W, H = (tx1 - tx0 + 1) * PER_TILE, (ty1 - ty0 + 1) * PER_TILE
    west, south, _, _ = ft.tile_bounds(ft.BASE_Z, tx0, ty1)
    _, _, east, north = ft.tile_bounds(ft.BASE_Z, tx1, ty0)
    mx = west + (east - west) * (np.arange(W) + 0.5) / W
    my = north - (north - south) * (np.arange(H) + 0.5) / H
    lon = np.degrees(mx / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp(my / ft.R)) - math.pi / 2)
    LON, LAT = np.meshgrid(lon, lat)
    ax, ay = albers.transform(LON, LAT)
    col = np.clip(((ax - box[0]) / 30).astype(int), 0, grids[0].shape[1] - 1)
    row = np.clip(((box[3] - ay) / 30).astype(int), 0, grids[0].shape[0] - 1)
    now, then = grids[0][row, col], grids[1][row, col]
    Image.fromarray(np.stack([now, then, np.zeros_like(now)], axis=-1)).save(os.path.join(ft.ROOT, "data", "landcover.png"), optimize=True)

    # Shares inside the property outlines, counted on the fine grid.
    mask = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(mask)
    for f in json.load(open(os.path.join(ft.ROOT, "data", "parcels.geojson")))["features"]:
        g = shape(f["geometry"])
        for part in getattr(g, "geoms", [g]):
            d.polygon([((ft.merc(y, x)[0] - west) / (east - west) * W, (north - ft.merc(y, x)[1]) / (north - south) * H) for x, y in part.exterior.coords], fill=1)
    inside = np.asarray(mask) > 0

    def shares(a):
        groups = {"crops": (82,), "hay": (81,), "woods": (41, 42, 43, 90), "other": ()}
        out = {k: round(100 * float(np.isin(a[inside], v).mean()), 1) for k, v in groups.items() if v}
        out["other"] = round(100 - sum(out.values()), 1)
        return out
    info = {"width": W, "height": H, "west": west, "east": east, "north": north, "south": south,
            "bounds": [[float(lat[-1] - (lat[-2] - lat[-1]) / 2), float(lon[0] - (lon[1] - lon[0]) / 2)],
                       [float(lat[0] + (lat[0] - lat[1]) / 2), float(lon[-1] + (lon[1] - lon[0]) / 2)]],
            "years": list(YEARS), "classes": {str(k): {"name": v[0], "colour": v[1]} for k, v in CLASSES.items()},
            "farm": {str(YEARS[0]): shares(now), str(YEARS[1]): shares(then)}}
    json.dump(info, open(os.path.join(ft.ROOT, "data", "landcover.json"), "w"), indent=1)
    print(info["farm"], "changed on farm: %.1f%%" % (100 * (now[inside] != then[inside]).mean()), "%d KB" % (os.path.getsize(os.path.join(ft.ROOT, "data", "landcover.png")) / 1e3))


if __name__ == "__main__":
    main()
