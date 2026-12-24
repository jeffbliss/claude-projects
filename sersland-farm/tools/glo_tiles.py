#!/usr/bin/env python3
""""The surveyors' map": the land as the government surveyors recorded it between 1836 and 1859.

Two public-domain sources from the State of Iowa's GLO collection (Iowa State University / Iowa DNR):
  the township plats drawn from the first land survey (scanned, georeferenced, 4 m cells), and
  the vegetation the surveyors noted along their lines, compiled into broad areas.
The picture is the surveyors' own ink over a paper-coloured relief of the ground, with tree and
grass marks drawn where they recorded timber or prairie. The marks show the kind of cover over a
broad area; they are not individual trees.

Usage: python3 tools/glo_tiles.py GLO_maps_96.tif GLO_VEGETATION.geojson
Writes tiles/glo_survey/ and updates tiles/layers.json
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import rasterio
from rasterio.vrt import WarpedVRT
from rasterio.transform import from_bounds
from rasterio.enums import Resampling
from shapely.geometry import shape, box
import fetch_tiles as ft

TOP_Z = 15
PAPER = np.array([233, 221, 192], np.float32)
# Per kind of cover: paper tint, tree marks per acre-sized cell, grass marks.
COVER = {"PRA": ((226, 212, 150), 0.0, 1.0), "TBR": ((205, 205, 160), 0.55, 0.25), "TSO": ((196, 204, 158), 0.9, 0.1),
         "TIM": ((180, 196, 150), 1.6, 0.0)}


def main():
    plat_path, veg_path = sys.argv[1:3]
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    # TOP_Z is one level above the base zoom's tiles, so work on the parent tiles that cover the same area.
    scale = 2 ** (ft.BASE_Z - TOP_Z)
    bx0, by0 = tx0 // scale, ty0 // scale
    bx1, by1 = tx1 // scale, ty1 // scale
    W, H = (bx1 - bx0 + 1) * ft.TILE, (by1 - by0 + 1) * ft.TILE
    west, _, _, north = ft.tile_bounds(TOP_Z, bx0, by0)
    step = ft.tile_size_m(TOP_Z) / ft.TILE
    merc = (west, north - H * step, west + W * step, north)

    def px(lon, lat):
        mx, my = ft.merc(lat, lon)
        return ((mx - west) / step, (north - my) / step)

    lo = ft.tile_bounds(TOP_Z, bx0, by1)
    hi = ft.tile_bounds(TOP_Z, bx1, by0)
    to_deg = lambda mx, my: (math.degrees(mx / ft.R), math.degrees(2 * math.atan(math.exp(my / ft.R)) - math.pi / 2))
    w_, s_ = to_deg(lo[0], lo[1]); e_, n_ = to_deg(hi[2], hi[3])
    frame = box(w_, s_, e_, n_)

    tint = Image.new("RGB", (W, H), tuple(int(v) for v in PAPER))
    kind = Image.new("L", (W, H), 0)
    dt, dk = ImageDraw.Draw(tint), ImageDraw.Draw(kind)
    codes = sorted(COVER)
    for feat in json.load(open(veg_path))["features"]:
        code = feat["properties"]["VEG_TYPE"].strip()
        g = shape(feat["geometry"]).buffer(0).intersection(frame)
        for part in getattr(g, "geoms", [g]):
            if part.geom_type == "Polygon" and code in COVER:
                ring = [px(x, y) for x, y in part.exterior.coords]
                dt.polygon(ring, fill=COVER[code][0]); dk.polygon(ring, fill=codes.index(code) + 1)
    tint = tint.filter(ImageFilter.GaussianBlur(10))          # the surveyors' areas had no hard edges

    # Relief from the bare-ground tiles, kept faint, as on a shaded paper map.
    shade = Image.new("L", (W, H), 205)
    for x in range(bx0, bx1 + 1):
        for y in range(by0, by1 + 1):
            t = os.path.join(ft.ROOT, "tiles", "lidar_ground", str(TOP_Z), str(x), "%d.webp" % y)
            if os.path.exists(t):
                shade.paste(Image.open(t).convert("L"), ((x - bx0) * ft.TILE, (y - by0) * ft.TILE))
    a = np.asarray(tint, np.float32) * (0.72 + 0.36 * np.asarray(shade, np.float32)[..., None] / 255)
    img = Image.fromarray(a.clip(0, 255).astype(np.uint8))

    # Marks: one try per cell of about an acre, kept or not by the cover's density.
    d = ImageDraw.Draw(img)
    rng = np.random.default_rng(1850)
    kinds = np.asarray(kind)
    cell = 64 / (step * math.cos(math.radians(43.25)))          # pixels in 64 m
    for gy in np.arange(0, H, cell / 2):
        for gx in np.arange(0, W, cell / 2):
            x, y = gx + rng.uniform(0, cell / 2), gy + rng.uniform(0, cell / 2)
            if not (0 <= int(x) < W and 0 <= int(y) < H) or not kinds[int(y), int(x)]:
                continue
            _, trees, grass = COVER[codes[kinds[int(y), int(x)] - 1]]
            u = rng.uniform()
            if u < trees / 4:
                r = rng.uniform(4.5, 7.5)
                d.ellipse([x - r + 2, y - r + 3, x + r + 2, y + r + 3], fill=(120, 118, 92))            # shadow
                d.ellipse([x - r, y - r, x + r, y + r], fill=(74, 98, 62), outline=(52, 70, 46))
                d.ellipse([x - r * 0.55, y - r * 0.6, x + r * 0.15, y + r * 0.05], fill=(98, 124, 78))  # light side
            elif u < trees / 4 + grass / 5:
                for k in (-3, 0, 3):
                    d.line([x + k, y, x + k * 1.6, y - 6], fill=(150, 132, 70), width=1)

    # The surveyors' ink.
    with rasterio.open(plat_path) as src, WarpedVRT(src, crs="EPSG:3857", transform=from_bounds(*merc, W, H), width=W, height=H,
                                                    resampling=Resampling.bilinear) as v:
        band = v.read(1)
        table = src.colormap(1)
    dark = np.array([i in table and sum(table[i][:3]) / 3 < 128 for i in range(256)])
    ink = Image.fromarray((dark[band] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    k = np.asarray(ink, np.float32)[..., None] / 255
    a = np.asarray(img, np.float32) * (1 - 0.88 * k) + np.array([52, 36, 24], np.float32) * 0.88 * k
    img = Image.fromarray(a.clip(0, 255).astype(np.uint8))

    lid = "glo_survey"
    stats = ft.cut_pyramid(img, lid, TOP_Z, bx0, by0)
    path = os.path.join(ft.ROOT, "tiles", "layers.json")
    meta = json.load(open(path))
    meta["layers"] = [l for l in meta["layers"] if l["id"] != lid]
    meta["layers"].append({"id": lid, "label": "The surveyors' map", "kind": "survey", "year": 1848, "maxZoom": TOP_Z,
                           "minZoom": ft.MIN_Z, "via": "glo", **stats})
    json.dump(meta, open(path, "w"), indent=1)
    print("%s: %d tiles, %.1f MB" % (lid, stats["tiles"], stats["bytes"] / 1e6))


if __name__ == "__main__":
    main()
