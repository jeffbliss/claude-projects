"""Bake Iowa DNR's sinkhole inventory into data/sinkholes.geojson, with a depth for each
outlined sinkhole measured from the 1 m ground model: the lowest point on its outline (where
water would spill out) minus the lowest point inside.

Usage: python3 tools/sinkholes.py POLYGONS.geojson POINTS.geojson ELEVATION.npz
The two GeoJSON files come from .../geospatial/rest/services/Geology/Karst/MapServer/1 and /0.
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lidar_tiles as lt

polys, points, npz = sys.argv[1:4]
z = np.load(npz)
dem, gx, gy = z["dem"], float(z["gx"]), float(z["gy"])
out = []
linked = set()
for f in json.load(open(polys))["features"]:
    ring = f["geometry"]["coordinates"][0]
    lon, lat = np.array(ring).T
    x, y = lt.utm15(lon, lat)
    c, r = x - gx, gy - y
    c0, r0, c1, r1 = int(c.min()) - 2, int(r.min()) - 2, int(c.max()) + 3, int(r.max()) + 3
    if c0 < 0 or r0 < 0 or c1 > dem.shape[1] or r1 > dem.shape[0]:
        continue
    mask = Image.new("1", (c1 - c0, r1 - r0))
    ImageDraw.Draw(mask).polygon(list(zip(c - c0, r - r0)), fill=1, outline=1)
    inside = np.asarray(mask, bool)
    win = dem[r0:r1, c0:c1]
    rim = lt.sample(dem, gx, gy, x, y)
    depth = float(np.nanmin(rim) - np.nanmin(win[inside])) if inside.any() else 0.0
    area = 0.5 * abs(np.sum(x[:-1] * y[1:] - x[1:] * y[:-1]))
    linked.add(f["properties"]["KPOLYID"])
    out.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[round(a, 6), round(b, 6)] for a, b in ring]]},
                "properties": {"depthFt": round(max(depth, 0) * 3.28084, 1), "acrossFt": int(round(2 * math.sqrt(area / math.pi) * 3.28084))}})
old = 0
for f in json.load(open(points))["features"]:
    if f["properties"].get("KPolyID") in linked:
        continue
    old += 1
    out.append({"type": "Feature", "geometry": f["geometry"], "properties": {"historic": True}})
os.makedirs(os.path.join(os.path.dirname(__file__), "..", "data"), exist_ok=True)
json.dump({"type": "FeatureCollection", "features": out},
          open(os.path.join(os.path.dirname(__file__), "..", "data", "sinkholes.geojson"), "w"), separators=(",", ":"))
d = sorted((f["properties"]["depthFt"] for f in out if "depthFt" in f["properties"]), reverse=True)
print("%d outlined, %d historic points; deepest %s ft; median %.1f ft" % (len(d), old, d[:5], d[len(d) // 2]))
