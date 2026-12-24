#!/usr/bin/env python3
"""Build "Traces of the Past" (traces.html): data/traces.json, the picture chips and the overview map.

Usage:  python3 tools/traces.py LAZ_DIR [--grid CACHE.npz] [--only ID] [--profiles]
        then, for the printable guide:  python3 tools/traces_guide.py
        LAZ_DIR holds the raw point-cloud tiles used by pointcloud_tiles.py. Only the ones under a chip matter.
        --grid keeps the 0.5 m ground grid between runs. --profiles only prints the ground cross-sections the text quotes.
Needs numpy, scipy, Pillow, pyproj, shapely and laspy[lazrs].
Reads   tools/traces_find.py (the words and places), tiles/, data/sinkholes.geojson, data/registration.json, sersland-farm.gpx
Writes  data/traces.json, traces/<id>_<role>.jpg, traces/overview.jpg, traces/cover.jpg

Every picture comes from public-domain or State of Iowa sources (USDA, USGS, Iowa DNR). The Esri spring photo is never used.

data/traces.json
  title, caution, photoNote    strings shown on the page and in the guide
  levels      [{name, means}]  the three confidence levels in plain words
  overview    {image, bounds [[south, west], [north, east]], scaleFeet, spots: [{n, x, y}] as fractions of the picture}
  discoveries [{
    n           number, 1 up, in tour order
    id, name, kind
    confidence  "Strong evidence" | "Likely" | "Possible"
    text        2 to 4 plain sentences
    evidence    [string]
    dates       [{when, what}], only what a photo or a map supports
    note        optional extra sentence for the page; photoNote: the part of it about the old photo, for the guide
    lat, lon, zoom    marker and Leaflet zoom
    line        optional [[[lat, lon], ...], ...]   paths
    outline     optional [[[lat, lon], ...], ...]   rings
    routeFeet   feet from the recorded route to the nearest part of the feature, to the nearest 10 (0 = the route runs along it)
    layers      [tile layer id], best first
    images      [{role "old"|"old2"|"today"|"ground", src, layer, caption, acrossFeet}]
  }]
"""
import argparse, glob, json, math, os, re, sys
import numpy as np
from scipy import ndimage
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon, shape
import fetch_tiles as ft
import lidar_tiles as lt
from traces_find import DISCOVERIES, PROFILES

OUT = os.path.join(ft.ROOT, "traces")
RES = 0.5
PX = 760              # chip size
FEET = 3.28084
TO_LL = Transformer.from_crs(26915, 4326, always_xy=True)
TO_UTM = Transformer.from_crs(4326, 26915, always_xy=True)
LAYERS = {l["id"]: l for l in json.load(open(os.path.join(ft.ROOT, "tiles", "layers.json")))["layers"]}
GRID = (606101.0, 4792534.0, 8374, 11846)      # west, north, columns, rows of the 0.5 m ground grid


def utm(p):
    return 600000 + p[0], 4700000 + p[1]


def latlon(p):
    lon, lat = TO_LL.transform(*utm(p))
    return [round(lat, 6), round(lon, 6)]


def rings(v):
    return [] if not v else v if isinstance(v[0][0], (list, tuple)) else [v]


# ---- The ground ------------------------------------------------------------
def ground_grid(laz_dir):
    """Mean height of the ground returns in 0.5 m cells, gaps filled from their neighbours."""
    import laspy
    x0, y0, cols, rows = GRID
    total, count = np.zeros(rows * cols), np.zeros(rows * cols, np.int32)
    for path in sorted(glob.glob(os.path.join(laz_dir, "*.laz"))):
        pts = laspy.read(path)
        keep = np.asarray(pts.classification) == 2
        c = ((np.asarray(pts.x)[keep] - x0) / RES).astype(int)
        r = ((y0 - np.asarray(pts.y)[keep]) / RES).astype(int)
        ok = (c >= 0) & (c < cols) & (r >= 0) & (r < rows)
        flat = r[ok] * cols + c[ok]
        total += np.bincount(flat, np.asarray(pts.z)[keep][ok], rows * cols)
        count += np.bincount(flat, minlength=rows * cols).astype(np.int32)
    dem = np.where(count > 0, total / np.maximum(count, 1), np.nan).reshape(rows, cols).astype(np.float32)
    for sigma in (0.6, 1.2, 2.5, 6.0, 20.0):
        gap = np.isnan(dem)
        if not gap.any():
            break
        w = ndimage.gaussian_filter((~gap).astype(np.float32), sigma)
        v = ndimage.gaussian_filter(np.where(gap, 0, dem), sigma)
        dem = np.where(gap & (w > 0.02), v / np.maximum(w, 1e-6), dem)
    return ndimage.gaussian_filter(np.where(np.isnan(dem), np.nanmedian(dem), dem), 0.7)


def relief(dem, e, n, half):
    """Gray relief for one chip: openness (how much sky and how much ground a point sees within 15 m) over slope.
    Unlike a hillshade it has no light direction, so a ditch looks the same whichever way it runs."""
    pad = 40
    x0, y0, _, _ = GRID
    c0, r0 = int((e - half - x0) / RES) - pad, int((y0 - n - half) / RES) - pad
    size = int(2 * half / RES) + 2 * pad
    z = dem[r0:r0 + size, c0:c0 + size]
    diff = np.zeros_like(z)
    for k in range(16):
        up, down = np.full_like(z, -9.0), np.full_like(z, 9.0)
        for s in (1, 2, 3, 4, 6, 8, 11, 14, 18, 23, 30):
            dy, dx = round(math.sin(k * math.pi / 8) * s), round(math.cos(k * math.pi / 8) * s)
            t = (np.roll(z, (-dy, -dx), (0, 1)) - z) / (s * RES)
            up, down = np.maximum(up, t), np.minimum(down, t)
        diff += -np.arctan(up) - np.arctan(down)
    openness = np.clip(0.5 + diff / 16 / math.radians(24), 0, 1)
    gy, gx = np.gradient(z, RES)
    flat = 1 - np.clip(np.degrees(np.arctan(np.hypot(gx, gy))) / 50, 0, 1)
    gray = (255 * (0.55 * openness + 0.45 * flat * (0.4 + 0.6 * openness))).clip(0, 255)[pad:-pad, pad:-pad]
    lo, hi = np.percentile(gray, [0.5, 99.5])
    lo, hi = min(lo, 60), max(hi, 200)
    img = Image.fromarray(((gray - lo) / (hi - lo) * 235 + 12).clip(0, 255).astype(np.uint8))
    return img.resize((PX, PX), Image.LANCZOS).convert("RGB")


# ---- Pictures from the tiles -----------------------------------------------
def from_tiles(layer, e, n, half, px=PX):
    """A north-up (UTM) square cut from a tile layer."""
    z = min(LAYERS[layer]["maxZoom"], 18 if half < 260 else 17)
    step = ft.tile_size_m(z) / ft.TILE
    g = (np.arange(px) + 0.5) / px * 2 * half - half
    E, N = np.meshgrid(e + g, n - g)
    lon, lat = TO_LL.transform(E, N)
    gx = (np.radians(lon) * ft.R + ft.ORIGIN) / step
    gy = (ft.ORIGIN - np.log(np.tan(math.pi / 4 + np.radians(lat) / 2)) * ft.R) / step
    tx0, tx1, ty0, ty1 = int(gx.min() // 512), int(gx.max() // 512), int(gy.min() // 512), int(gy.max() // 512)
    im = Image.new("RGB", ((tx1 - tx0 + 1) * 512, (ty1 - ty0 + 1) * 512))
    for x in range(tx0, tx1 + 1):
        for y in range(ty0, ty1 + 1):
            p = os.path.join(ft.ROOT, "tiles", layer, str(z), str(x), "%d.webp" % y)
            if os.path.exists(p):
                im.paste(Image.open(p).convert("RGB"), ((x - tx0) * 512, (y - ty0) * 512))
    a = np.asarray(im).astype(np.float32)
    scale = 2 * half / px / (step * math.cos(math.radians(lat.mean())))
    if scale > 1:
        a = ndimage.gaussian_filter(a, (scale / 2, scale / 2, 0))
    out = np.stack([ndimage.map_coordinates(a[..., k], [gy - ty0 * 512 - 0.5, gx - tx0 * 512 - 0.5], order=1) for k in range(3)], -1)
    if LAYERS[layer]["kind"] == "bw":
        lo, hi = np.percentile(out, [1, 99])
        out = (out - lo) / (hi - lo + 1) * 238 + 8
    elif LAYERS[layer]["kind"] == "nc":
        out = 255 * (out / 255) ** 0.8              # the summer photo is dark in the woods
    return Image.fromarray(out.clip(0, 255).astype(np.uint8))


def dress(img, half, arrows):
    """White arrows with a dark edge, and a scale bar. Both read in gray."""
    big = img.resize((PX * 2, PX * 2), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    k = 2 * PX / (2 * half)
    for (de, dn, bearing) in arrows:
        x, y, b = (half + de) * k, (half - dn) * k, math.radians(bearing)
        fx, fy = math.sin(b), -math.cos(b)
        def at(back, side):
            return x - fx * back - fy * side, y - fy * back + fx * side
        shape_ = [at(0, 0), at(52, 34), at(52, 13), at(128, 13), at(128, -13), at(52, -13), at(52, -34)]
        d.polygon(shape_, fill=(255, 255, 255))
        d.line(shape_ + shape_[:2], fill=(15, 20, 17), width=8, joint="curve")
    across = 2 * half * FEET
    feet = next(f for f in (1000, 500, 200, 100, 50) if f < across * 0.42)
    w = feet / FEET * k
    x0, y0 = 36, 2 * PX - 44
    d.rectangle([x0 - 10, y0 - 12, x0 + w + 10, y0 + 24], fill=(255, 255, 255))
    d.rectangle([x0, y0, x0 + w, y0 + 12], fill=(15, 20, 17))
    return big.resize((PX, PX), Image.LANCZOS), feet


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("laz_dir")
    ap.add_argument("--grid")
    ap.add_argument("--only")
    ap.add_argument("--profiles", action="store_true")
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    if args.grid and os.path.exists(args.grid):
        dem = np.load(args.grid)["dem"]
    else:
        dem = ground_grid(args.laz_dir)
        if args.grid:
            np.savez(args.grid, dem=dem)

    if args.profiles:
        for name, (a, b) in PROFILES.items():
            count = int(math.dist(a, b) * FEET / 10) + 1
            line = [(a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count) for i in range(count + 1)]
            h = [float(lt.sample(dem, GRID[0], GRID[1], np.array([utm(p)[0]]), np.array([utm(p)[1]]), RES)[0]) * FEET for p in line]
            print("%s, height in feet every 10 feet:\n   %s" % (name, " ".join("%.0f" % (v - min(h)) for v in h)))
        return

    text = open(os.path.join(ft.ROOT, "sersland-farm.gpx")).read()
    route = LineString([TO_UTM.transform(float(b), float(a)) for a, b in re.findall(r'lat="([-\d.]+)" lon="([-\d.]+)"', text)])
    sinks = [shape(f["geometry"]) for f in json.load(open(os.path.join(ft.ROOT, "data", "sinkholes.geojson")))["features"]]

    lined_up = json.load(open(os.path.join(ft.ROOT, "data", "registration.json")))["layers"]
    fits = [lined_up[k] for k in ("photo_1930s", "photo_1950s", "photo_1960s", "photo_1970s")]

    out = []
    for i, d in enumerate(DISCOVERIES, 1):
        e, n = utm(d.get("view", d["at"]))
        images = []
        for role, layer, caption in d["chips"]:
            half = d.get("wide", {}).get(layer, d["half"])
            arrows = [(utm(a)[0] - e, utm(a)[1] - n, a[2]) for a in d["arrows"]]
            if layer == "ground":
                img = relief(dem, e, n, half)
            else:
                img = from_tiles(layer, e, n, half)
            if layer == "topo_1906":
                spot = utm(d["at"])
                arrows = [(spot[0] - e - 25, spot[1] - n - 45, 30)]      # the map is only good to 100 feet or so: point near, not at
            img, bar = dress(img, half, arrows)
            src = "traces/%s_%s.jpg" % (d["id"], role)
            if not args.only or args.only == d["id"]:
                img.save(os.path.join(ft.ROOT, src), quality=84, optimize=True, progressive=True)
            images.append({"role": role, "src": src, "layer": layer, "caption": caption, "acrossFeet": round(2 * half * FEET, -1), "barFeet": bar})
        lines, outlines = rings(d.get("line")), rings(d.get("outline"))
        parts = [LineString([utm(p) for p in r]) for r in lines] + [Polygon([utm(p) for p in r]) for r in outlines] or [Point(*utm(d["at"]))]
        near = min(route.distance(p) for p in parts) * FEET
        fill = {"area%d" % k: "%.0f" % (Polygon([utm(p) for p in r]).area / 4046.86) for k, r in enumerate(outlines)}
        hole = Point(*latlon(d["at"])[::-1])
        ring = min((s for s in sinks if s.geom_type == "Polygon"), key=hole.distance)
        across = [TO_UTM.transform(*c[:2]) for c in ring.exterior.coords]
        fill["hollow"] = "%d" % round(max(math.dist(a, b) for a in across for b in across) * FEET, -1)
        lat, lon = latlon(d["at"])
        item = {"n": i, "id": d["id"], "name": d["name"], "kind": d["kind"], "confidence": d["confidence"], "text": d["text"],
                "evidence": [s.format(**fill) for s in d["evidence"]], "dates": [{"when": a, "what": b} for a, b in d["dates"]],
                "lat": lat, "lon": lon, "zoom": 18.5 if d["half"] < 120 else 17.5 if d["half"] < 200 else 16.5}
        # Say so where the old photo on show is known to sit well out of place (data/registration.json).
        off = [(LAYERS[c[1]]["label"], a["errorFeet"]) for c in d["chips"][:1] for a in lined_up.get(c[1], {}).get("unreliableAreas", [])
               if a["errorFeet"] and Polygon(a["polygon"]).contains(Point(lon, lat))]
        placed = ["Around here the %s photo sits up to about %d feet out of place." % (name, round(feet, -1)) for name, feet in off]
        if placed:
            item["photoNote"] = " ".join(placed)
        if placed or d.get("note"):
            item["note"] = " ".join(([d["note"]] if d.get("note") else []) + placed)
        if lines:
            item["line"] = [[latlon(p) for p in r] for r in lines]
        if outlines:
            item["outline"] = [[latlon(p) for p in r + r[:1]] for r in outlines]
        item.update(routeFeet=int(round(near, -1)), layers=d["layers"], images=images)
        out.append(item)
        print(i, d["id"], item["routeFeet"], "ft from the route", fill)

    # The overview: the whole trail area in one picture, bare ground, with the outlines and the route on it.
    pts = [utm(d["at"]) for d in DISCOVERIES]
    e, n = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2, (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2 + 30
    half, px = 1780, 1500
    im = Image.blend(from_tiles("lidar_ground", e, n, half, px), Image.new("RGB", (px, px), "white"), 0.35).resize((px * 2, px * 2), Image.LANCZOS)
    draw = ImageDraw.Draw(im)
    def at(p):
        return (p[0] - e + half) / half * px, (n + half - p[1]) / half * px
    for f in json.load(open(os.path.join(ft.ROOT, "data", "parcels.geojson")))["features"]:
        for ring in shape(f["geometry"]).geoms if f["geometry"]["type"] == "MultiPolygon" else [shape(f["geometry"])]:
            draw.line([at(TO_UTM.transform(*c[:2])) for c in ring.exterior.coords], fill=(60, 66, 62), width=3)
    path = [at(c) for c in route.coords]
    draw.line(path, fill=(255, 255, 255), width=13, joint="curve")
    draw.line(path, fill=(20, 24, 22), width=6, joint="curve")
    im = im.resize((px, px), Image.LANCZOS)
    crop = 1240                                      # the discoveries lie in a tall strip
    im = im.crop(((px - crop) // 2, 0, (px + crop) // 2, px))
    im.save(os.path.join(OUT, "overview.jpg"), quality=84, optimize=True)
    w, h = im.size
    spots = [{"n": i, "x": round((at(p)[0] / 2 - (px - w) / 2) / w, 4), "y": round(at(p)[1] / 2 / h, 4)} for i, p in enumerate(pts, 1)]
    # The guide's cover: the old curved road, the looping creek and the woods in the 1950s.
    from_tiles("photo_1950s", 607290, 4788330, 330, 1700).crop((0, 200, 1700, 1500)).save(os.path.join(OUT, "cover.jpg"), quality=80, optimize=True)
    data = {
        "title": "Traces of the Past",
        "caution": "Some of these places are on steep ground, near sinkholes or beside old quarry walls. A mark on this map does not mean a place is safe to reach or open to visit.",
        "photoNote": "The old photos have been lined up with today’s. Most things in them sit within about %d to %d feet of where they are now, but a few spots are off by %d feet or more. Look for the shape, not the exact point."
                     % (min(f["accuracyFeet"] for f in fits), max(f["accuracyFeet"] for f in fits), round(max(f["after"]["p95Feet"] for f in fits), -1)),
        "levels": [
            {"name": "Strong evidence", "means": "Two or more sources agree, and there is no other good explanation."},
            {"name": "Likely", "means": "The evidence fits well, but one part of the story is not proven."},
            {"name": "Possible", "means": "A fair guess. Another explanation could turn out to be right."}],
        "overview": {"image": "traces/overview.jpg", "scaleFeet": 1000, "scaleFraction": round(1000 / FEET / (2 * half * w / px), 4), "spots": spots},
        "discoveries": out}
    json.dump(data, open(os.path.join(ft.ROOT, "data", "traces.json"), "w"), indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
