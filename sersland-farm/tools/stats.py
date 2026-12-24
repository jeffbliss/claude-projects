#!/usr/bin/env python3
"""Work out every calculated number the pages quote, and write them to data/stats.json.

content.js reads that file, so no page carries a number of its own. Run this again after changing
data/parcels.geojson, sinkholes.geojson, soils.geojson, flow.png, landcover.png, tornado.geojson or
the trail, and after tools/flow.py.

Usage: python3 tools/stats.py CACHE_DIR
  CACHE_DIR  holds geotree.npz: the 1 m ground model and the surface rebuilt from the raw laser
             points by tools/pointcloud_surface.py (the one the tree-height picture was made from)
Needs numpy, scipy, shapely, Pillow, numba.

Units and method, by block of the output:
  trail      miles along the public GPX, on the ellipsoid.
  farm       acres inside the property outlines, measured on the map (UTM zone 15N). These are MAPPED
             acres, not deeded acres: the outlines are a county GIS layer, not a survey. Ground
             enclosed by the outlines but not part of them (holes) is left out of every figure here.
             "box" is [[south, west], [north, east]] in degrees, from the parcel outlines alone; the
             recorded route plays no part.
  elevation  feet above sea level (NAVD 88), lowest and highest 1 m cell of the April 2020 ground
             model inside the outlines.
  sinkholes  counted from the Iowa DNR outlines. "farm" counts outlines whose center is inside the
             property outlines. Width is that of a circle of the same area, in feet. Depth is
             measured by tools/sinkholes.py, in feet. "map" counts outlines on the pictured area.
  water      percent of the farm's surface, by where a drop let go there ends in data/flow.png
             (tools/flow.py). A model of the shape of the land, not observed drainage.
  soils      mapped acres and percent of the farm by soil series, from the USDA survey's areas. An area
             mapped as a complex of two soils is counted under the first, which covers more of it.
             "mapUnits" counts the survey's finer divisions, by slope and wear, that touch the farm by
             a tenth of an acre or more. Ratings are Iowa's CSR2, 5 to 100.
  trees      feet, surface minus ground, over WOODED ground: cells where at least half of the
             surrounding 25 m square stands 10 ft or more high, in patches of an acre or more (this
             leaves out buildings, fencerows and lone trees). "allGround" is every cell, for contrast.
  cover      percent of the farm by land-cover class, from data/landcover.png (30 m squares).
  tornado    miles between the recorded start and end, and yards from that line to the farm.
"""
import json, math, os, re, sys
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
import shapely
from shapely.geometry import shape
from shapely.ops import unary_union
import fetch_tiles as ft
import flow
import lidar_tiles as lt

ACRE, FT, MILE, YARD = 4046.8564224, 0.3048, 1609.344, 0.9144


def load(name):
    return json.load(open(os.path.join(ft.ROOT, "data", name)))


def utm(geom):
    return shapely.transform(shape(geom), lambda p: np.column_stack(lt.utm15(p[:, 0], p[:, 1])))


def miles(points):
    """Length of a line of (lon, lat) points. UTM distances, corrected for the projection's scale along the way."""
    lon, lat = np.array(points).T
    x, y = lt.utm15(lon, lat)
    k = 0.9996 * (1 + ((x[1:] + x[:-1]) / 2 - 500000) ** 2 / (2 * 6378000.0 ** 2))
    return float((np.hypot(np.diff(x), np.diff(y)) / k).sum() / MILE)


def union(name, size):
    out = np.zeros(size, bool)
    for m in flow.masks(os.path.join(ft.ROOT, "data", name)):
        out |= m
    return out


def share(part, whole):
    return round(100 * float(part) / float(whole), 1)


def spread(h):
    return {"mean": round(float(h.mean()), 1), "median": round(float(np.median(h)), 1), "p95": round(float(np.percentile(h, 95)), 1),
            "p99": round(float(np.percentile(h, 99)), 1), "max": round(float(h.max()), 1), "acres": round(h.size / ACRE, 1)}


def box(outlines):
    """[[south, west], [north, east]] around every corner of the outlines, in degrees to 6 decimals. Outlines only."""
    def corners(c):
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for part in c:
                yield from corners(part)
    lon, lat = zip(*(p[:2] for f in outlines["features"] for p in corners(f["geometry"]["coordinates"])))
    return [[round(min(lat), 6), round(min(lon), 6)], [round(max(lat), 6), round(max(lon), 6)]]


def main():
    farm = unary_union([utm(f["geometry"]).buffer(0) for f in load("parcels.geojson")["features"]])
    parts = list(getattr(farm, "geoms", [farm]))
    out = {"note": "Written by tools/stats.py, where the method and unit of each number is described. Acres are mapped acres, not deeded."}

    ns = "{http://www.topografix.com/GPX/1/1}"
    segs = [[(float(p.get("lon")), float(p.get("lat"))) for p in s.iter(ns + "trkpt")]
            for s in ET.parse(os.path.join(ft.ROOT, "sersland-farm.gpx")).getroot().iter(ns + "trkseg")]
    out["trail"] = {"miles": round(sum(miles(s) for s in segs), 1)}
    out["farm"] = {"mappedAcres": round(farm.area / ACRE, 1), "enclosedAcresLeftOut": round(sum(shapely.Polygon(h).area for p in parts for h in p.interiors) / ACRE, 1),
                   "box": box(load("parcels.geojson"))}

    saved = np.load(os.path.join(sys.argv[1], "geotree.npz"))
    dem, dsm, gx, gy = saved["dem"], saved["dsm"], float(saved["gx"]), float(saved["gy"])
    inside = Image.new("1", dem.shape[::-1])
    draw = ImageDraw.Draw(inside)
    for p in parts:
        for k, ring in enumerate([p.exterior, *p.interiors]):
            draw.polygon([(x - gx - 0.5, gy - y - 0.5) for x, y in ring.coords], fill=0 if k else 1)
    inside = np.asarray(inside)
    ground = dem[inside] / FT
    out["elevation"] = {"lowestFt": round(float(np.nanmin(ground))), "highestFt": round(float(np.nanmax(ground)))}
    out["elevation"]["riseFt"] = out["elevation"]["highestFt"] - out["elevation"]["lowestFt"]

    (s, w), (n, e) = json.load(open(os.path.join(ft.ROOT, "tiles", "layers.json")))["bounds"]
    picture = shapely.box(w, s, e, n)
    sinks = [f for f in load("sinkholes.geojson")["features"] if not f["properties"].get("historic")]
    here = [f["properties"] for f in sinks if farm.contains(utm(f["geometry"]).centroid)]
    out["sinkholes"] = {"farm": len(here), "map": sum(shape(f["geometry"]).intersects(picture) for f in sinks),
                        "widestFt": max(p["acrossFt"] for p in here), "deepestFt": round(max(p["depthFt"] for p in here))}

    px = np.asarray(Image.open(os.path.join(ft.ROOT, "data", "flow.png")))
    on = union("parcels.geojson", px.shape[:2])
    ends = np.bincount(px[..., 2][on], minlength=5)
    names = load("flow.json")["ends"]
    out["water"] = {"%sPercent" % k: share(ends[i], ends.sum()) for i, k in enumerate(names)}

    acres, units, csr = {}, {}, []
    for f in load("soils.geojson")["features"]:
        p = f["properties"]
        a = utm(f["geometry"]).buffer(0).intersection(farm).area / ACRE
        if a <= 0:
            continue
        units[p["name"]] = units.get(p["name"], 0) + a
        name = re.split(r"[ ,-]", p["name"])[0]
        acres[name] = acres.get(name, 0) + a
        if p["csr"] is not None and a >= 0.1:
            csr.append(p["csr"])
    other = {"Water": "water", "Pits": "quarryPits"}
    total = sum(acres.values())
    out["soils"] = {"series": {k: {"acres": round(v, 1), "percent": share(v, total)} for k, v in sorted(acres.items(), key=lambda i: -i[1])
                               if k not in other and v >= 0.1},
                    **{v + "Acres": round(acres.get(k, 0), 1) for k, v in other.items()},
                    "mapUnits": sum(v >= 0.1 for v in units.values()), "csr2Lowest": min(csr), "csr2Highest": max(csr)}
    out["soils"]["topTwoPercent"] = share(sum(v for k, v in acres.items() if k in list(out["soils"]["series"])[:2]), total)

    h = ((dsm - dem) / FT).astype(np.float32)
    known = np.isfinite(h)
    h = np.where(known, h, 0)
    woods = ndimage.uniform_filter((h >= 10).astype(np.float32), 25) >= 0.5
    label, _ = ndimage.label(woods)
    size = np.bincount(label.ravel())
    size[0] = 0
    woods = (size[label] >= ACRE) & known
    # The model reaches a little past the pictured area; keep to what the map shows.
    W, H, west, south, east, north = flow.frame()
    ex, ey = lt.utm15(np.array([w, e, e, w]), np.array([s, s, n, n]))
    shown = Image.new("1", dem.shape[::-1])
    ImageDraw.Draw(shown).polygon(list(zip(ex - gx - 0.5, gy - ey - 0.5)), fill=1)
    shown = np.asarray(shown)
    out["trees"] = {"wooded": {"map": spread(h[woods & shown]), "farm": spread(h[woods & inside])},
                    "allGround": {"map": spread(h[shown & known]), "farm": spread(h[inside & known])}}

    cover = load("landcover.json")
    lc = np.asarray(Image.open(os.path.join(ft.ROOT, "data", "landcover.png")))
    # The land-cover grid is half as fine as the water grid.
    f = px.shape[0] // lc.shape[0]
    half = on.reshape(lc.shape[0], f, lc.shape[1], f).mean(axis=(1, 3)) >= 0.5
    kinds = {"crops": (82,), "hay": (81,), "woods": (41, 42, 43, 90)}
    out["cover"] = {str(y): {k: round(share(np.isin(lc[..., i][half], v).sum(), half.sum())) for k, v in kinds.items()} for i, y in enumerate(cover["years"])}

    storm = load("tornado.geojson")["features"][0]
    a, b = storm["geometry"]["coordinates"]
    path = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in np.linspace(0, 1, 401)]
    line = utm({"type": "LineString", "coordinates": path})
    track = shapely.union_all([utm({"type": "LineString", "coordinates": s}) for s in segs])
    out["tornado"] = {"recordedMiles": storm["properties"]["miles"], "drawnMiles": round(miles(path), 1),
                      "yardsToFarm": round(line.distance(farm) / YARD), "yardsToTrail": round(line.distance(track) / YARD)}

    json.dump(out, open(os.path.join(ft.ROOT, "data", "stats.json"), "w"), indent=1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
