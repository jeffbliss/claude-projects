"""Acres, checks and words for data/change/change.json. Called by tools/change.py."""
import calendar, json, math, os
import numpy as np
from scipy import ndimage as ni
import fetch_tiles as ft
import change_woods as cw
from change_woods import W, H, FEET, ACRE

WORDS = {
    "title": "Where woods changed",
    "caveat": "Worked out from photographs. Edges and small patches can be wrong, and old photos sit up to about {feet} feet out of place, more in a few spots.",
    "acresNote": "Mapped acres, not deeded acres.",
    "rangeNote": "The low end counts only patches that pass every test. The high end adds the doubtful strip along the edges of those patches, about as wide as the photos can be out of place. Doubtful patches standing alone are in neither.",
    "checksNote": "The same process that drew this map also checked it, so these are development checks, not an independent test.",
    "laserNote": "The new photos were sorted by a computer that learned from the 2020 laser survey. Their close match to that survey is not independent proof.",
    "woodsMeans": "“Woods” here means trees standing close together over at least a quarter acre and about 50 feet wide. Single trees and fence rows are not counted. Trees around farm buildings are, where they stand close enough.",
}
CLASSES = [
    {"id": "gained", "value": 3, "label": "Woods gained", "color": "#1fd1a5", "pattern": "slanted lines", "means": "Open ground or scattered trees before, woods after"},
    {"id": "lost", "value": 4, "label": "Woods lost", "color": "#ff9d2e", "pattern": "dots", "means": "Trees before, open ground or only scattered trees after"},
    {"id": "kept", "value": 2, "label": "Woods both times", "color": "#b99cff", "pattern": "outline", "means": "Trees in both pictures"},
    {"id": "edge", "value": 5, "label": "Too close to call", "color": "#ffffff", "pattern": "fine dots", "means": "Dotted white. Edges of woods and small patches, where a difference may only be a photo sitting out of place"},
    {"id": "out", "value": 0, "label": "Not compared", "color": "#e4e0d4", "pattern": "crossed lines", "means": "An old photo is out of place here, or was not checked"},
]
CONFIDENCE = [
    {"level": 3, "name": "Strong evidence", "means": "At least two photos before the change and two after it agree, and the patch is an acre or more."},
    {"level": 2, "name": "Likely", "means": "Only one photo stands on one side of the change, or the patch is under an acre."},
    {"level": 1, "name": "Possible", "means": "The photos in between disagree, or only one photo stands on each side."},
]
METHOD = [
    "The computer sorted each photo into woods and open ground by the pattern of tree crowns and shadows, not by how dark it is. It learned what woods look like from the laser survey of April 2020, which measured how tall things stand.",
    "Dark crops that fooled it were found by eye and put right.",
    "A change counts only if it is wider than the photos can be out of place, covers a quarter acre, and shows in the photos on both sides in time.",
    "Photos show only the days they were taken, so a change is given as a span between two photos, never a year.",
]
LEFT_OUT = [
    {"what": "Crops and pasture", "why": "They cannot be told apart reliably in black-and-white photos, so both are “open ground”."},
    {"what": "Ponds, quarries and buildings", "why": "Too small or too few for the computer to judge reliably. The larger ones were studied by hand in Traces of the Past."},
    {"what": "The 1975 photo", "why": "It is a coarse print in which woods and dark fields run together."},
]

# From trustRule in data/registration.json.
LESS_CERTAIN = {"1930s": "The 1930s photo is less certain: it missed the first limit set for how well a photo must line up, and passed only after that limit was loosened."}


def land_cover(work):
    """Woods in the USGS Annual NLCD (30 m squares) on this grid, for 1985 and 2024."""
    import pyproj
    import landcover
    tr = pyproj.Transformer.from_crs(4326, 5070, always_xy=True)
    lon, lat = cw.lonlat()
    x, y = tr.transform(lon, lat)
    snap = lambda v, up: (math.ceil((v - 15) / 30) if up else math.floor((v - 15) / 30)) * 30 + 15
    box = (snap(x.min(), 0) - 60, snap(y.min(), 0) - 60, snap(x.max(), 1) + 60, snap(y.max(), 1) + 60)
    col, row = ((x - box[0]) / 30).astype(int), ((box[3] - y) / 30).astype(int)
    folder = os.path.join(work, "nlcd")
    os.makedirs(folder, exist_ok=True)
    return {year: np.isin(landcover.fetch(year, box, folder)[row, col], (41, 42, 43, 90)) for year in (1985, 2024)}


def acres(m):
    return round(float(m.sum()) * ACRE, 1)


def pair_numbers(change, level, area, reach):
    """Acres inside an area. gained and lost are [patches that pass every test, those plus the doubtful cells within `reach` cells of them that point
    the same way]. netRange sets the low end of one against the high end of the other. net is after less before, every doubtful cell included."""
    c = change["map"]
    n = lambda m: acres(m & area)
    out = {"compared": n(c > 0), "leftOut": n(c == 0), "before": n(change["a"] & (c > 0)), "after": n(change["b"] & (c > 0))}
    for key, value, extra in (("gained", 3, change["b"] & ~change["a"]), ("lost", 4, change["a"] & ~change["b"])):
        sure = c == value
        strip = extra & (c == 5) & (ni.distance_transform_edt(~sure) <= reach) if sure.any() else sure
        out[key] = [n(sure), n(sure | strip)]
        out[key + "ByEvidence"] = {name: n((c == value) & (level == k)) for name, k in (("strong", 3), ("likely", 2), ("possible", 1))}
    out["net"] = round(out["after"] - out["before"], 1)
    out["netRange"] = [round(out["gained"][0] - out["lost"][1], 1), round(out["gained"][1] - out["lost"][0], 1)]
    return out


def write(out_dir, dates, old, feet, woods, known, farm, votes, single, touched, cover, nlcd, set_right, compare, confidence):
    reg = json.load(open(os.path.join(ft.ROOT, "data", "registration.json")))["layers"]
    everywhere = np.ones((H, W), bool)
    lon, lat = cw.lonlat()
    listed = []
    for i, (key, label, layer, flown, uses) in enumerate(dates):
        d = {"id": key, "label": label, "layer": layer, "flown": flown, "photos": [u for u in uses if u != "laser"], "laser": "laser" in uses,
             "trustworthyFeet": feet[i], "acres": {}}
        if i < old:
            d["outOfPlaceFeet"], d["worstFeet"] = reg[layer]["accuracyFeet"], round(reg[layer]["afterWithoutDoubtfulPoints"]["p95Feet"])
        for name, area in (("farm", farm), ("map", everywhere)):
            seen = area & known[i]
            low, high = acres((votes[i] > .7) & seen), acres((votes[i] > .3) & seen)
            mid = acres(woods[i] & seen)
            d["acres"][name] = {"seen": acres(seen), "woods": mid, "low": min(low, mid), "high": max(high, mid)}
        if key in LESS_CERTAIN:
            d["lessCertain"] = LESS_CERTAIN[key]
        listed.append(d)
    pairs = {}
    for i in range(len(dates)):
        for j in range(i + 1, len(dates)):
            ok = known[i] & known[j]
            reach = max(feet[i], feet[j]) / FEET
            c = compare(woods[i], woods[j], ok, max(feet[i], feet[j]))
            level = confidence(c, woods, known, i, j)
            both = {"map": c, "a": woods[i], "b": woods[j]}
            pairs[dates[i][0] + "|" + dates[j][0]] = {"farm": pair_numbers(both, level, farm, reach), "map": pair_numbers(both, level, everywhere, reach)}
    checks = check(dates, single, woods, cover, nlcd, farm, touched)
    height = (lat[0, 0] - lat[-1, 0]) / (H - 1) / 2
    width = (lon[0, -1] - lon[0, 0]) / (W - 1) / 2
    worst = max(d.get("worstFeet", 0) for d in listed)
    words = dict(WORDS, caveat=WORDS["caveat"].format(feet=int(math.ceil(worst / 5) * 5)))
    info = {**words, "cells": "cells.png", "grid": {"width": W, "height": H, "feetPerCell": round(FEET, 4), "acresPerCell": round(ACRE, 8),
            "bounds": [[float(lat[-1, 0] - height), float(lon[0, 0] - width)], [float(lat[0, 0] + height), float(lon[0, -1] + width)]]},
            "smallestAcres": .25, "farmAcres": acres(farm), "mapAcres": acres(everywhere), "default": [dates[1][0], dates[-1][0]],
            "dates": listed, "classes": CLASSES, "confidence": CONFIDENCE, "method": METHOD, "leftOut": LEFT_OUT, "pairs": pairs, "checks": checks}
    text = json.dumps(info, indent=1, ensure_ascii=False)
    open(os.path.join(out_dir, "change.json"), "w").write(text)
    print("farm acres", info["farmAcres"])
    for d in listed:
        print(d["id"], d["acres"])
    print(json.dumps(pairs[dates[0][0] + "|" + dates[-1][0]], indent=1))
    print(json.dumps(checks, indent=1))


def agreement(a, b):
    """Overall share of cells that agree, and of each map's woods found in the other."""
    return {"agree": round(float((a == b).mean()) * 100, 1), "woodsAlsoInOther": round(float((a & b).sum() / a.sum()) * 100, 1), "otherAlsoHere": round(float((a & b).sum() / b.sum()) * 100, 1)}


def check(dates, single, woods, cover, nlcd, farm, touched):
    import change
    out = {"laser": {}, "byEye": {}, "landCover": {}, "handCorrectedPercent": {k: round(100 * float(v.mean()), 1) for k, v in touched.items() if v.any()}}
    truth = change.tidy(ni.gaussian_filter(cover, 1.6) > .5)
    inner = np.abs(np.where(truth, ni.distance_transform_edt(truth), -ni.distance_transform_edt(~truth))) > 30 / FEET
    for layer in ("naip_2019_nc", "naip_2021_nc", "naip_2023_nc"):
        m = change.tidy(single[layer] > .5)
        out["laser"][layer] = dict(agreement(m, truth), agreeAwayFromEdges=round(float((m == truth)[inner].mean()) * 100, 1))
    path = os.path.join(ft.ROOT, "tools", "change_checkpoints.json")
    points = json.load(open(path)) if os.path.exists(path) else {"layers": {}}
    for layer, rows in points["layers"].items():
        m, table = change.tidy(single[layer] > .5), {}
        for col, row, place, eye in rows:
            t = table.setdefault(place, {"checked": 0, "agree": 0, "couldNotTell": 0})
            if eye == "?":
                t["couldNotTell"] += 1
            else:
                t["checked"] += 1
                t["agree"] += int((eye == "woods") == bool(m[row, col]))
        t = {"checked": sum(v["checked"] for v in table.values()), "agree": sum(v["agree"] for v in table.values())}
        out["byEye"][layer] = dict(table, all=t)
    share = lambda m: {"farmPercent": round(100 * float(m[farm].mean()), 1), "mapPercent": round(100 * float(m.mean()), 1)}
    for year, near in ((1985, (3, 4)), (2024, (len(dates) - 1,))):
        out["landCover"][str(year)] = dict(share(nlcd[year]), ours={dates[i][0]: dict(share(woods[i]), **agreement(woods[i], nlcd[year])) for i in near})
    return out
