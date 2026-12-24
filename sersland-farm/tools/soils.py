#!/usr/bin/env python3
"""Paint the farm in the colours of its own soils.

Soil map units are USDA NRCS's SSURGO survey (polygons, names, and iacornsr, Iowa's corn suitability
rating; its values here match published CSR2 ratings, not the older CSR, so the pages call it CSR2).
Colours are the Munsell colours in USDA's Official Series Description for each soil, as moist
soil, at the surface and about 20 inches (50 cm) down. They are the typical colours of each
named soil, not samples taken on this farm.

Usage: python3 tools/soils.py SOILS.geojson OSD_DIR
  SOILS.geojson  SSURGO map units for the area (fields MUSYM, muname, compname, iacornsr, slopegradwta, drclassdcd)
  OSD_DIR        one NAME.json per soil series from https://github.com/ncss-tech/SoilKnowledgeBase (inst/extdata/OSD)
Needs colour-science, shapely, Pillow, numpy.
Writes data/soils.geojson, tiles/soil_colour/ and updates tiles/layers.json
"""
import json, math, os, re, sys, warnings
import numpy as np
from PIL import Image, ImageDraw
import colour
from shapely.geometry import shape, box, mapping
import fetch_tiles as ft

warnings.filterwarnings("ignore")
TOP_Z = 16
DEPTH = 50          # cm: the subsoil colour is read from the layer found at this depth
C = colour.CCS_ILLUMINANTS["CIE 1931 2 Degree Standard Observer"]["C"]      # Munsell colours are defined under illuminant C


def munsell_rgb(hue, value, chroma):
    if hue in ("N", None, "NA") or not chroma:
        y = colour.munsell_colour_to_xyY('N%s' % value)[2]
        g = colour.XYZ_to_sRGB(colour.xyY_to_XYZ([C[0], C[1], y]), illuminant=C)
    else:
        g = colour.XYZ_to_sRGB(colour.xyY_to_XYZ(colour.munsell_colour_to_xyY("%s %s/%s" % (hue, value, chroma))), illuminant=C)
    return [int(round(255 * min(1, max(0, v)))) for v in g]


def describe(h):
    """(name in words, Munsell notation, rgb) for one soil layer, or None when no moist colour is given."""
    hue, value, chroma = h.get("moist_hue"), h.get("moist_value"), h.get("moist_chroma")
    if value in (None, "NA"):
        return None
    notation = "N %s/" % value if hue in ("N", None, "NA") else "%s %s/%s" % (hue, value, chroma)
    m = re.search(r"([a-z][a-z ]+?) \(%s\)" % re.escape(notation.replace("N ", "N ")), h.get("narrative", ""))
    words = m.group(1).strip() if m else ""
    words = re.sub(r"^.*(centimeters|inches); ", "", words)
    if not words and notation.startswith("N "):
        words = "black" if float(value) <= 2.5 else "dark gray" if float(value) <= 4 else "gray"
    try:
        return words, notation, munsell_rgb(hue, value, chroma)
    except Exception:
        return None


def series(osd_dir, name):
    path = os.path.join(osd_dir, name.upper().replace(" ", "") + ".json")
    if not os.path.exists(path):
        return None
    layers = json.load(open(path))["HORIZONS"][0]
    top = next((d for d in map(describe, layers) if d), None)
    def spans(h):
        return isinstance(h["top"], (int, float)) and isinstance(h["bottom"], (int, float)) and h["top"] <= DEPTH < h["bottom"]
    deep = next((describe(h) for h in layers if spans(h) and describe(h)), None)
    if not deep:
        deep = next((d for d in map(describe, reversed(layers)) if d), top)
    return top, deep


def main():
    src, osd_dir = sys.argv[1:3]
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    f = 1 << (TOP_Z - ft.BASE_Z)
    X0, Y0 = tx0 * f, ty0 * f
    W, H = (tx1 - tx0 + 1) * f * ft.TILE, (ty1 - ty0 + 1) * f * ft.TILE
    west, _, _, north = ft.tile_bounds(TOP_Z, X0, Y0)
    step = ft.tile_size_m(TOP_Z) / ft.TILE
    meta_path = os.path.join(ft.ROOT, "tiles", "layers.json")
    meta = json.load(open(meta_path))
    (s, w), (n, e) = meta["bounds"]
    frame = box(w, s, e, n)

    def px(lon, lat):
        mx, my = ft.merc(lat, lon)
        return ((mx - west) / step, (north - my) / step)

    paint = Image.new("RGB", (W, H), (120, 110, 95))
    lines = Image.new("L", (W, H), 0)
    draw, edge = ImageDraw.Draw(paint), ImageDraw.Draw(lines)
    out, missing = [], set()
    for feat in json.load(open(src))["features"]:
        p = feat["properties"]
        geom = shape(feat["geometry"]).buffer(0).intersection(frame)
        if geom.is_empty:
            continue
        found = series(osd_dir, p["compname"])
        if found:
            (tw, tn, trgb), (dw, dn, drgb) = found
            props = {"top": "#%02x%02x%02x" % tuple(trgb), "topName": "%s (%s)" % (tw, tn) if tw else tn,
                     "deep": "#%02x%02x%02x" % tuple(drgb), "deepName": "%s (%s)" % (dw, dn) if dw else dn}
            fill = tuple(drgb)
        else:
            missing.add(p["compname"])
            props = {}
            fill = (70, 100, 125) if p["compname"] == "Water" else (150, 148, 142)
        props.update({"name": p["muname"], "csr": p["iacornsr"], "drain": p.get("drclassdcd")})
        for part in getattr(geom, "geoms", [geom]):
            if part.geom_type != "Polygon":
                continue
            ring = [px(x, y) for x, y in part.exterior.coords]
            draw.polygon(ring, fill=fill)
            for hole in part.interiors:
                # A hole belongs to another soil, which is drawn by its own polygon; restore the ground colour first.
                draw.polygon([px(x, y) for x, y in hole.coords], fill=(120, 110, 95))
            edge.line(ring + ring[:1], fill=255, width=2)
        out.append({"type": "Feature", "properties": props, "geometry": mapping(geom.simplify(0.00001))})
    # Holes were cleared after their parents, so paint the small polygons again on top, largest first.
    for feat in sorted(out, key=lambda g: -shape(g["geometry"]).area):
        g = shape(feat["geometry"])
        c = feat["properties"].get("deep")
        fill = tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) if c else ((70, 100, 125) if feat["properties"]["name"] == "Water" else (150, 148, 142))
        for part in getattr(g, "geoms", [g]):
            if part.geom_type == "Polygon" and not part.interiors:
                draw.polygon([px(x, y) for x, y in part.exterior.coords], fill=fill)

    # Shade with the bare-ground relief so the hills show through the paint.
    shade = Image.new("L", (W, H), 200)
    for x in range(X0, X0 + W // ft.TILE):
        for y in range(Y0, Y0 + H // ft.TILE):
            t = os.path.join(ft.ROOT, "tiles", "lidar_ground", str(TOP_Z), str(x), "%d.webp" % y)
            if os.path.exists(t):
                shade.paste(Image.open(t).convert("L"), ((x - X0) * ft.TILE, (y - Y0) * ft.TILE))
    a = np.asarray(paint, np.float32) * (0.45 + 0.75 * np.asarray(shade, np.float32)[..., None] / 255)
    a *= 1 - 0.22 * np.asarray(lines, np.float32)[..., None] / 255
    img = Image.fromarray(a.clip(0, 255).astype(np.uint8))

    def rnd(c):
        return [round(c[0], 6), round(c[1], 6)] if isinstance(c[0], (int, float)) else [rnd(i) for i in c]
    for feat in out:
        feat["geometry"] = {"type": feat["geometry"]["type"], "coordinates": rnd(feat["geometry"]["coordinates"])}
    json.dump({"type": "FeatureCollection", "features": out}, open(os.path.join(ft.ROOT, "data", "soils.geojson"), "w"), separators=(",", ":"))

    lid = "soil_colour"
    stats = ft.cut_pyramid(img, lid, TOP_Z, X0, Y0)
    meta["layers"] = [l for l in meta["layers"] if l["id"] != lid]
    meta["layers"].append({"id": lid, "label": "Soil colors", "kind": "soil", "year": 2020, "maxZoom": TOP_Z,
                           "minZoom": ft.MIN_Z, "via": "nrcs", **stats})
    json.dump(meta, open(meta_path, "w"), indent=1)
    print("%d soil areas, %d tiles, %.1f MB; no colour for: %s" % (len(out), stats["tiles"], stats["bytes"] / 1e6, sorted(missing)))


if __name__ == "__main__":
    main()
