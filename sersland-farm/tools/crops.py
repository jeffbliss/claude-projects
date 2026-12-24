#!/usr/bin/env python3
"""Crop history: what the USDA's yearly crop maps show in each working field, 2000 to 2025. Writes data/crops/crops.json.

Usage:  python3 tools/crops.py CACHE_DIR [--laser DIR]
  CACHE_DIR   keeps the downloads (cdl_YEAR.tif, field_layer.geojson). Fetched if missing; see crops_fetch.py
  --laser     folder with geotree.npz, the 1 m ground and surface models used by stats.py (default: CACHE_DIR)
Needs numpy, scipy, shapely, pyproj, rasterio, affine. Checks: python3 tests/crops/run.py

HOW IT WORKS
  Fields     crops_fields.py. The numbers are FROZEN: they are written in crops_outlines.json ("field") and a rebuild only copies them, never
             renumbers. They were given from north to south, west to east for ties. A new field takes the next free number.
  Shares     points every 5 m inside a field are looked up in each year's map, so a square that is half in the field counts half.
             Classes are grouped into seven plain ones (GROUPS). Shares are whole percents that add up to 100.
  Reading    woods and "other" are set aside first (squares on a field's edge catch trees and roads). One crop with 60% or more of the
             rest is the reading. Otherwise every crop with 20% or more is named, up to three, largest first. On ground that is cropped,
             hay and grass are added together, because the USDA's own check finds that its maps miss about half of Iowa's
             alfalfa, most of it shown as grass. They are called "hay" only when hay alone has the 60%.
  Left out   a year is left out of a field's record ("Crop unclear" on the page) when
               the photo of that summer contradicts it (crops_checked.json, judged by eye, one entry per field and photo year), or
               there is no photo that year and a third or more of the field, which is open ground, is called woods, or
               there is no photo that year, a cropped field is called 60% or more hay or grass, and the photo before or after it
               shows that the map was wrong in just that way on the same field.
             A field in contour strips has several crops in every photo, so hay or grass over 60% or more of it is never believed.
             The shares are still written, so nothing is hidden.

crops.json
  made, label, caveat, outlineNote, method, checkNote, stripNote, smallest     words and the smallest field, in acres
  groups      [{ id, name, letter, color }] in the order used by every list of shares
  years       [{ year, meters, photo, source, sha256, fetched, check }]  meters: size of one square. photo: flown date of the photo used in the
              check, or null. check: the USDA's own accuracy figures, percent of that crop's ground that the map got right (found) and
              percent of what the map called that crop that was right (right), with where they apply; null where none are published
  fields      GeoJSON. Each feature's properties: field, acres (as mapped), use (crop, strips, grass), label [lat, lon], bounds
              [[s, w], [n, e]], shares [[7 whole percents] per year], reading [[group ids] per year; [] when left out; "green" means hay or grass],
              left {year: why}, summary, photos (one sentence on what the photos show), soils [{ name, percent, csr2 }], csr2
  farm        acres, and byYear: acres per group plus "none" for the years left out. Each is the sum over fields of acres x share.
"""
import argparse, datetime, hashlib, json, os, re
import numpy as np
import pyproj, rasterio, shapely
import crops_fetch, crops_fields
import fetch_tiles as ft
import lidar_tiles as lt

ACRE = crops_fields.ACRE
YEARS = range(2000, 2026)
GROUPS = [("corn", "Corn", "C", "#e3a008"), ("soybeans", "Soybeans", "S", "#1b7f4d"), ("hay", "Hay and alfalfa", "H", "#d9579a"),
          ("grain", "Small grains, such as oats", "O", "#5b4bb7"), ("grass", "Pasture and grass", "G", "#6fae2f"),
          ("woods", "Woods", "W", "#5d6b61"), ("other", "Other", "X", "#9aa19d")]
IDS = [g[0] for g in GROUPS]
# Crop map codes. 25 is the class that held alfalfa, other hay and oats together in the 2000 to 2003 maps; 61 is idle ground, which here means land
# resting under grass; 62 and 176 are pasture and grass; 63 was woods in the early maps.
CODES = {**dict.fromkeys((1, 12, 13), "corn"), 5: "soybeans", **dict.fromkeys((25, 36, 37, 58), "hay"),
         **dict.fromkeys((21, 22, 23, 24, 26, 27, 28, 29, 205), "grain"), **dict.fromkeys((59, 60, 61, 62, 152, 176), "grass"),
         **dict.fromkeys((63, 141, 142, 143, 190), "woods")}
METERS = {2006: 56, 2007: 56, 2024: 10, 2025: 10}
SMALLEST = 5
STATE, NATION = "Iowa", "the whole country"
EARLY = "the two satellite paths that cross this part of Iowa"
META = "https://www.nass.usda.gov/research-and-science/cropland/metadata/metadata-"
# From the accuracy report in each year's metadata: (found, right) for corn, soybeans and alfalfa. A pair of figures is the range over two districts.
CHECK = {2000: (EARLY, [93.7, 95.1], [77.0, 95.2], [24.8, 39.8]), 2001: (EARLY, [86.5, 92.5], [88.4, 93.4], [93.2, 96.3]),
         2002: (EARLY, [93.5, 98.7], [97.1, 99.4], [79.8, 89.4]), 2003: (EARLY, [76.7, 95.3], [73.5, 94.1], [70.3, 99.6]),
         2004: (EARLY, [96.8, 97.6], [98.0, 98.5], [88.1, 91.4]), 2005: (EARLY, [95.5, 97.1], [94.6, 97.1], [40.8, 65.5]),
         2006: ("the two halves of Iowa it was made in", [86.9, 88.2], [85.5, 88.3], None),
         2007: (STATE, 97.5, 97.0, 69.1), 2008: (STATE, 96.9, 96.0, 30.7), 2009: (STATE, 97.7, 97.1, 31.0), 2010: (STATE, 96.6, 95.8, 32.1),
         2011: (STATE, 98.3, 97.4, 65.9), 2012: (STATE, 96.6, 95.6, 62.3), 2013: (STATE, 97.0, 96.3, 61.9), 2014: (STATE, 97.7, 97.2, 70.2),
         2015: (STATE, 98.5, 98.1, 72.3), 2016: (STATE, 98.5, 98.0, 63.1), 2017: (STATE, 92.1, 91.7, 38.7), 2018: (STATE, 92.4, 92.2, 49.1),
         2019: (STATE, 95.2, 94.5, 45.8), 2020: (STATE, 95.3, 94.5, 48.0), 2021: (STATE, 95.0, 94.6, 50.3), 2022: (STATE, 94.2, 93.9, 49.9),
         2023: (STATE, 94.3, 94.3, 50.1), 2024: (NATION, 92.6, 91.2, 79.6), 2025: (NATION, 92.2, 91.0, 67.3)}
CAVEAT = "This is a satellite's best guess, not the farm's records, and it makes mistakes. If you remember it differently, trust your memory and correct it."
LABEL = "Estimated from satellite pictures (USDA Cropland Data Layer)"
OUTLINE_NOTE = "Today's field outlines are used for every year, so in older years an outline may take in parts of fields that were laid out differently."
METHOD = "Squares on the satellite maps are 30 meters (about 100 feet) across, but 56 meters (about 180 feet) in 2006 and 2007 and 10 meters (about 33 feet) in 2024 and 2025."
CHECK_NOTE = "The photos were read by the same process that made these estimates, not by someone independent."
STRIPS = "Until 2023 one square of the satellite map was about as wide as many of the contour strips, so strips blur together or go missing. From 2024 the squares are finer and the strips show."
WORDS = {"corn": "corn", "soybeans": "soybeans", "hay": "hay", "grain": "small grains", "grass": "grass", "green": "hay or grass"}
MONTHS = "January February March April May June July August September October November December".split()


def points(shape, step=5):
    x0, y0, x1, y1 = shape.bounds
    x, y = np.meshgrid(np.arange(x0 + step / 2, x1, step), np.arange(y0 + step / 2, y1, step))
    inside = shapely.contains_xy(shape, x, y)
    return x[inside], y[inside]


def whole(parts):
    """Whole percents that add up to 100, nearest to the true shares."""
    p = 100 * np.asarray(parts, float) / np.sum(parts)
    out = np.floor(p).astype(int)
    for i in np.argsort(out - p)[:100 - out.sum()]:
        out[i] += 1
    return out.tolist()


def read(share, use):
    s = dict(zip(IDS, share))
    rest = sum(v for k, v in s.items() if k not in ("woods", "other"))
    if not rest:
        return []
    s = {k: s[k] / rest for k in ("corn", "soybeans", "hay", "grain", "grass")}
    if s["hay"] < .6 and not (use == "grass" and s["grass"] >= .6):
        name = "grass" if use == "grass" and s["grass"] >= s["hay"] else "green"
        s[name] = s.pop("hay") + s.pop("grass")
    order = sorted(s, key=lambda k: -s[k])
    if s[order[0]] >= .6:
        return order[:1]
    return [k for k in order if s[k] >= .2][:3]


WHY = {"woods": "The satellite reading did not fit this open ground, so no crop is given.",
       "grass": "The satellite reading could not be trusted here this year, so no crop is given."}


def left_out(number, use, shares, checked):
    """{year: why} for the years whose reading should not be believed."""
    out, seen = {}, checked[str(number)]["years"]
    photo = sorted(int(y) for y in seen)
    for year, share in zip(YEARS, shares):
        s = dict(zip(IDS, share))
        verdict = seen.get(str(year))
        green = s["hay"] + s["grass"] >= .6 * (100 - s["woods"] - s["other"])
        if use == "strips" and green:
            out[year] = "grass"
        elif verdict:
            if verdict in WHY:
                out[year] = verdict
        elif s["woods"] >= 33:
            out[year] = "woods"
        elif use != "grass" and green and year > photo[0]:
            near = [max((y for y in photo if y < year), default=None), min((y for y in photo if y > year), default=None)]
            if any(y and seen[str(y)] == "grass" for y in near):
                out[year] = "grass"
    return out


def count(n, noun="year"):
    return "%d %s%s" % (n, noun, "" if n == 1 else "s")


def summarize(use, reading, shares):
    """One or two plain sentences, from the years that could be read."""
    good = [(y, r, dict(zip(IDS, s))) for y, r, s in zip(YEARS, reading, shares) if r]
    n = len(good)
    if n < 6:
        return "The satellite maps are not good enough here to say: only %d of %d years could be read." % (n, len(YEARS))
    span = "all %d years" % n if n == len(YEARS) else "the %d years that could be read, out of %d" % (n, len(YEARS))
    single = {k: [y for y, r, _ in good if r == [k]] for k in WORDS}
    green = sorted(single["hay"] + single["grass"] + single["green"])
    mixed = [y for y, r, _ in good if len(r) > 1]
    if use == "grass":
        if len(green) == n:
            return "In grass or hay in %s." % (span if n == len(YEARS) else "every one of " + span)
        return "In grass or hay in %d of %s." % (len(green), span)
    if len(mixed) >= .6 * n:
        mean = {k: np.mean([s[k] for _, _, s in good]) for k in IDS}                # over every year read
        parts = sorted([("corn", mean["corn"]), ("soybeans", mean["soybeans"]), ("hay or grass", mean["hay"] + mean["grass"])], key=lambda p: -p[1])
        return "More than one crop in %d of %s. Over the years read, on average, about %s." % (
            len(mixed), span, ", ".join("%d%% %s" % (5 * round(v / 5), k) for k, v in parts))
    bits = [("corn", single["corn"]), ("soybeans", single["soybeans"]), ("hay or grass", green), ("small grains", single["grain"]), ("more than one crop", mixed)]
    bits = sorted([b for b in bits if b[1]], key=lambda b: -len(b[1]))
    text = "Of %s: %s." % (span, ", ".join("%s in %d" % (k, len(v)) for k, v in bits))
    run = []                                                  # the latest unbroken run of hay or grass
    for y, r, _ in reversed(good):
        if r[0] not in ("hay", "grass", "green") or len(r) > 1:
            break
        run.append(y)
    if len(run) >= 4 and run[0] == YEARS[-1] and run[0] - run[-1] == len(run) - 1:
        text += " In hay or grass every year since %d." % run[-1]
        return text
    pairs = [(a[1][0], b[1][0]) for a, b in zip(good, good[1:]) if b[0] == a[0] + 1 and len(a[1]) == len(b[1]) == 1 and {a[1][0], b[1][0]} <= {"corn", "soybeans"}]
    if len(pairs) >= 8:
        swaps = sum(a != b for a, b in pairs) / len(pairs)
        if swaps >= .7:
            text += " It usually switched between corn and soybeans from one year to the next."
        elif len(single["corn"]) >= .65 * n:
            text += " Corn often followed corn."
        elif len(single["soybeans"]) >= .65 * n:
            text += " Soybeans often followed soybeans."
    return text


def flown(date):
    y, m, *d = date.split("-")
    return "%s %s%s" % (MONTHS[int(m) - 1], str(int(d[0])) + ", " if d else "", y)


def main():
    ask = argparse.ArgumentParser()
    ask.add_argument("cache")
    ask.add_argument("--laser")
    a = ask.parse_args()
    checked = json.load(open(os.path.join(ft.HERE, "crops_checked.json")))["fields"]
    layers = json.load(open(os.path.join(ft.ROOT, "tiles", "layers.json")))["layers"]
    photos = {l["year"]: flown(l["flown"]) for l in layers if re.fullmatch(r"naip_\d+_nc", l["id"]) and l.get("flown")}
    fields = crops_fields.build(a.cache, a.laser or a.cache)
    albers = pyproj.Transformer.from_crs(26915, 5070, always_xy=True).transform
    back = pyproj.Transformer.from_crs(26915, 4326, always_xy=True).transform
    spots = [albers(*points(f["shape"])) for f in fields]

    years, table = [], [[] for _ in fields]
    group = np.full(256, IDS.index("other"))
    for code, name in CODES.items():
        group[code] = IDS.index(name)
    for year in YEARS:
        path = crops_fetch.fetch(year, a.cache)
        with rasterio.open(path) as r:
            grid, t = r.read(1), r.transform
        assert abs(t.a - METERS.get(year, 30)) < .01, (year, t.a)
        for rows, (x, y) in zip(table, spots):
            code = grid[((y - t.f) / t.e).astype(int), ((x - t.c) / t.a).astype(int)]
            assert code.all(), "no data in %d" % year
            rows.append(whole(np.bincount(group[code], minlength=len(IDS))))
        where, *found = CHECK[year]
        years.append(dict(year=year, meters=METERS.get(year, 30), photo=photos.get(year), source=crops_fetch.address(year),
                          sha256=hashlib.sha256(open(path, "rb").read()).hexdigest(),
                          fetched=datetime.date.fromtimestamp(os.path.getmtime(path)).isoformat(),
                          check=dict(where=where, corn=found[0], soybeans=found[1], alfalfa=found[2],
                                     source=META + ("ia%02d" % (year % 100) if year < 2024 else "cdl%02d-fgdc-std-001-1998" % (year % 100)))))

    soils = [(f["properties"], crops_fields.utm(f["geometry"])) for f in json.load(open(os.path.join(ft.ROOT, "data", "soils.geojson")))["features"]]
    features, byear = [], [dict.fromkeys(IDS + ["none"], 0.0) for _ in YEARS]
    for f, shares in zip(fields, table):
        shape, number, use = f["shape"], f["number"], f["use"]
        acres = round(shape.area / ACRE, 1)
        assert acres >= SMALLEST
        left = left_out(number, use, shares, checked)
        reading = [[] if y in left else read(s, use) for y, s in zip(YEARS, shares)]
        for total, s, r in zip(byear, shares, reading):
            for k, v in zip(IDS, s):
                total[k if r else "none"] += acres * v / 100
        parts = {}
        for p, g in soils:
            got = g.intersection(shape).area
            if got:
                parts.setdefault((p["name"], p["csr"]), []).append(got)
        parts = sorted(((sum(v) / shape.area * 100, *k) for k, v in parts.items()), reverse=True)
        rated = [(p, c) for p, _, c in parts if c is not None]
        ll = shapely.transform(shape, lambda p: np.round(np.column_stack(back(p[:, 0], p[:, 1])), 6))
        inner = shapely.maximum_inscribed_circle(max(getattr(shape, "geoms", [shape]), key=lambda g: g.area))
        spot = back(*inner.coords[0])
        w, so, e, n = ll.bounds
        features.append(dict(type="Feature", id=number, geometry=shapely.geometry.mapping(ll), properties=dict(
            field=number, acres=acres, use=use, label=[round(spot[1], 6), round(spot[0], 6)], room=round(inner.length), bounds=[[so, w], [n, e]],
            shares=shares, reading=reading, left={str(k): v for k, v in left.items()}, summary=summarize(use, reading, shares), photos=checked[str(number)]["photos"],
            soils=[dict(name=re.sub(r"\s+", " ", name), percent=round(p), csr2=c) for p, name, c in parts if p >= 4.5],
            csr2=round(sum(p * c for p, c in rated) / sum(p for p, _ in rated)))))
    out = dict(made="tools/crops.py", caveat=CAVEAT, label=LABEL, outlineNote=OUTLINE_NOTE, method=METHOD, checkNote=CHECK_NOTE, stripNote=STRIPS, smallest=SMALLEST, why=WHY,
               groups=[dict(id=i, name=n, letter=l, color=c) for i, n, l, c in GROUPS],
               credit="Crops: USDA National Agricultural Statistics Service, Cropland Data Layer",
               outlines=dict(source=crops_fields.LAYER, note="Outlines drawn over the 2023 USDA photo and cut back by the property lines, the USDA-ARS public field layer and laser tree heights."),
               years=years, fields=dict(type="FeatureCollection", features=features),
               farm=dict(acres=round(sum(f["properties"]["acres"] for f in features), 1), byYear=[{k: round(v, 1) for k, v in t.items()} for t in byear]))
    folder = os.path.join(ft.ROOT, "data", "crops")
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, "crops.json"), "w") as fh:
        json.dump(out, fh, separators=(",", ":"), default=lambda v: v.item())
    print(out["farm"]["acres"], "acres in", len(features), "fields;", sum(not r for f in features for r in f["properties"]["reading"]), "of",
          len(features) * len(years), "field-years left out;", os.path.getsize(fh.name) // 1024, "KB")


if __name__ == "__main__":
    main()
