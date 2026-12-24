#!/usr/bin/env python3
"""Checks data/change/ (built by tools/change.py), then that change.js works out the same map and acres.
Run:  python3 tests/change/test_change.py     needs numpy, scipy, Pillow and node"""
import json, os, re, subprocess, sys, tempfile
import numpy as np
from PIL import Image
from scipy import ndimage as ni

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
DATA = os.path.join(ROOT, "data", "change")
info = json.load(open(os.path.join(DATA, "change.json")))
image = Image.open(os.path.join(DATA, "cells.png"))
bad = []


def check(ok, what):
    if not ok:
        bad.append(what)


grid, dates, acre = info["grid"], info["dates"], info["grid"]["acresPerCell"]
W, H, N = grid["width"], grid["height"], len(dates)
check(image.size == (W, H) and image.mode == "RGB", "cells.png has the size and mode change.json gives")
red, green, blue = np.moveaxis(np.asarray(image), -1, 0)
check(not (green & 128).any(), "no unused bits set")
check(sum(os.path.getsize(os.path.join(DATA, f)) for f in os.listdir(DATA)) < 1_000_000, "the data stays under a megabyte")
layers = {l["id"] for l in json.load(open(os.path.join(ROOT, "tiles", "layers.json")))["layers"]}
reg = json.load(open(os.path.join(ROOT, "data", "registration.json")))["layers"]
old = [i for i, d in enumerate(dates) if d["layer"].startswith("photo_")]
check(old == list(range(4)), "the four old photos come first")
for i, d in enumerate(dates):
    check(d["layer"] in layers, d["layer"] + " is a layer of the map")
    if i in old:
        check(reg[d["layer"]]["reliableForChange"] and reg[d["layer"]]["smallestTrustworthyChangeFeet"] == d["trustworthyFeet"], d["id"] + " follows registration.json")

woods = [(red >> i & 1).astype(bool) for i in range(N)]
known = [~(green >> i & 1).astype(bool) if i in old else np.ones((H, W), bool) for i in range(N)]
areas = {"farm": (green >> 4 & 1).astype(bool), "map": np.ones((H, W), bool)}

# The areas registration.json calls unreliable are left out: test the middle of every one.
bounds = grid["bounds"]
north, south = (np.log(np.tan(np.pi / 4 + np.radians(v) / 2)) for v in (bounds[1][0], bounds[0][0]))
for i in old:
    for area in reg[dates[i]["layer"]]["unreliableAreas"]:
        lon, lat = np.mean(area["polygon"][:4], 0)
        col = int((lon - bounds[0][1]) / (bounds[1][1] - bounds[0][1]) * W)
        row = int((north - np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))) / (north - south) * H)
        if 0 <= col < W and 0 <= row < H:
            check(not known[i][row, col], "%s: unreliable area at %d, %d is left out" % (dates[i]["id"], col, row))

near = lambda a, b, by=.11: abs(a - b) <= by
for i, d in enumerate(dates):
    for name, area in areas.items():
        a = d["acres"][name]
        check(near(a["woods"], (woods[i] & known[i] & area).sum() * acre) and near(a["seen"], (known[i] & area).sum() * acre), d["id"] + " acres match the picture")
        check(a["low"] <= a["woods"] <= a["high"] and .08 < a["woods"] / a["seen"] < .4, d["id"] + " woods acres are plausible")
    lab, n = ni.label(woods[i])
    check(n == 0 or np.bincount(lab.ravel())[1:].min() * acre >= info["smallestAcres"] - 1e-6, d["id"] + " has no woods under a quarter acre")
for key, both in info["pairs"].items():
    for name, p in both.items():
        check(near(p["compared"] + p["leftOut"], areas[name].sum() * acre), key + ": compared + left out = the whole")
        check(near(p["net"], p["after"] - p["before"]) and near(p["netRange"][0], p["gained"][0] - p["lost"][1]) and near(p["netRange"][1], p["gained"][1] - p["lost"][0]), key + ": net")
        for g in ("gained", "lost"):
            check(p[g][0] <= p[g][1] and near(sum(p[g + "ByEvidence"].values()), p[g][0], .16), key + ": " + g + " adds up")
check(len(info["pairs"]) == N * (N - 1) // 2 and info["default"] == ["1950s", "2025"], "every pair is there")
for layer, t in info["checks"]["byEye"].items():
    check(t["all"]["checked"] >= 50 and t["all"]["agree"] / t["all"]["checked"] >= .9, layer + " agrees with the eye on nine spots in ten")

words = "".join(open(os.path.join(ROOT, f)).read() for f in ("change.js", "change.css")) + json.dumps(info, ensure_ascii=False)
for w in ("lidar", "raster", "classifier", "pixel ", "polygon", "family", "homestead", "deeded property", "family's"):
    text = json.dumps(info, ensure_ascii=False) if w in ("raster", "pixel ", "polygon") else words
    check(not re.search(w, text, re.I), "says nothing of " + w)

# change.js: same classes, no stray patches, and B to A is A to B turned around.
script = r"""
const fs = require('fs'), [root, raw, out] = process.argv.slice(1), rules = require(root + '/change.js').rules;
const data = JSON.parse(fs.readFileSync(root + '/data/change/change.json')), { width: w, height: h } = data.grid;
const cells = rules.unpack(fs.readFileSync(raw), w, h), all = [], n = data.dates.length;
for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const r = rules.compare(cells, data, i, j); all.push(Buffer.from(r.kind), Buffer.from(r.level)); }
const back = rules.compare(cells, data, n - 1, 0); all.push(Buffer.from(back.kind), Buffer.from(back.level));
fs.writeFileSync(out, Buffer.concat(all));
"""
with tempfile.TemporaryDirectory() as tmp:
    raw, out = os.path.join(tmp, "raw"), os.path.join(tmp, "out")
    open(raw, "wb").write(np.asarray(image.convert("RGBA")).tobytes())
    subprocess.run(["node", "-e", script, os.path.abspath(ROOT), raw, out], check=True)
    maps = np.fromfile(out, np.uint8).reshape(-1, 2, H, W)
k = 0
for i in range(N):
    for j in range(i + 1, N):
        kind, level = maps[k]
        k += 1
        key = dates[i]["id"] + "|" + dates[j]["id"]
        check(kind.max() <= 5, key + ": known classes only")
        check((kind == 0).sum() == (~(known[i] & known[j])).sum() and not kind[~(known[i] & known[j])].any(), key + ": areas not compared are left out")
        for name, area in areas.items():
            p = info["pairs"][key][name]
            for g, v in (("gained", 3), ("lost", 4)):
                sure, way = kind == v, (woods[j] & ~woods[i]) if v == 3 else (woods[i] & ~woods[j])
                reach = max(dates[i]["trustworthyFeet"], dates[j]["trustworthyFeet"]) / grid["feetPerCell"]
                strip = way & (kind == 5) & (ni.distance_transform_edt(~sure) <= reach) if sure.any() else sure
                check(near(p[g][1], (area & (sure | strip)).sum() * acre), "%s %s: high end of %s is the patches and their edge strip" % (key, name, g))
                check(near(p[g][0], (area & (kind == v)).sum() * acre), "%s %s: change.js finds the same %s acres" % (key, name, g))
                for word, l in (("strong", 3), ("likely", 2), ("possible", 1)):
                    check(near(p[g + "ByEvidence"][word], (area & (kind == v) & (level == l)).sum() * acre), "%s %s: change.js agrees on %s %s" % (key, name, word, g))
        for v in (3, 4):
            lab, n = ni.label(kind == v)
            check(n == 0 or np.bincount(lab.ravel())[1:].min() * acre >= info["smallestAcres"] - 1e-6, key + ": no change under a quarter acre")
turned = maps[-1][0]
first = maps[N - 2][0]
check((turned == np.array([0, 1, 2, 4, 3, 5])[first]).all(), "turning the dates around turns gained into lost")
print("\n".join("FAIL " + b for b in bad) or "change data: all checks passed (%d pairs)" % len(info["pairs"]))
sys.exit(bool(bad))
