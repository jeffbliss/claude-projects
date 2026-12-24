#!/usr/bin/env python3
"""Works out where woods have come and gone since the 1930s, for "See what changed" (change.js).

Usage: python3 tools/change.py WORK_DIR GEOTREE.npz
    WORK_DIR     keeps the slow steps (about half an hour on four processors the first time, a minute after that). Delete it to start fresh.
    GEOTREE.npz  the laser survey's ground and surface models that tools/lidar_tiles.py keeps in its cache folder
Needs numpy, scipy, scikit-learn, Pillow, rasterio, pyproj, shapely. Fetches the USGS land cover for 1985 and 2024 if WORK_DIR has no copy.

Reads   tiles/ (photos), data/registration.json, data/parcels.geojson, tools/change_corrections.json, tools/change_checkpoints.json
Writes  data/change/cells.png    one pixel per cell: red = woods, one bit per date, oldest first; green = bits 0-3 "not used" for the four old
                                 photos, 4 inside the property lines, 5 and 6 woods in the USGS land cover of 1985 and 2024;
                                 blue = the date did not fit its neighbors in time and was set to agree with them, one bit per date
        data/change/change.json  grid, dates, words, acres and checks (the page uses its numbers; change.js works out the map itself)

How a photo is sorted into woods and open ground is in change_woods.py. After that:
  - Woods are patches at least about 50 feet wide and a quarter acre in size. Smaller clearings are filled. Single trees and fence rows do not count.
  - Photos from about the same years vote together (USES below), which takes out shade and season.
  - A cell that differs from the dates on both sides of it for one date only is set to agree with them.
  - compare(): a change must lie farther from the woods of the other date than the photos can be out of place (data/registration.json,
    smallestTrustworthyChangeFeet), be that wide itself, and cover a quarter acre. Nearer than that it is "edge, uncertain".
  - Areas marked unreliable for an old photo are left out of every comparison that uses it.
compare(), confidence() and the acres are repeated in change.js; tests/change/ checks that both give the same answers.
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ni
import fetch_tiles as ft
import change_woods as cw
from change_woods import W, H, FEET, ACRE

OUT = os.path.join(ft.ROOT, "data", "change")
MODERN_FEET = 30                                # the same rule for new photos: tree crowns, lean and shade blur an edge by about this much
SMALLEST_ACRES = .25
SMALLEST = int(np.ceil(SMALLEST_ACRES / ACRE))  # cells
BIG = int(np.ceil(1 / ACRE))
# id, name on the page, picture shown, when flown, photos that vote (the first counts double)
DATES = [
    ("1930s", "1930s", "photo_1930s", "between 1936 and 1941", ["photo_1930s"]),
    ("1950s", "1950s", "photo_1950s", "in the 1950s", ["photo_1950s"]),
    ("1960s", "1960s", "photo_1960s", "between June 27 and August 7, 1964", ["photo_1960s"]),
    ("1970s", "1970s", "photo_1970s", "between July 24 and 31, 1971", ["photo_1970s"]),
    ("2006", "2006", "naip_2006_nc", "on July 18, 2006", ["naip_2006_nc", "naip_2008_nc"]),
    ("2014", "2014", "naip_2014_nc", "in September 2014", ["naip_2014_nc", "naip_2013_nc", "naip_2015_nc"]),
    ("2021", "2021", "naip_2021_nc", "on August 22, 2021", ["naip_2021_nc", "naip_2019_nc", "laser"]),
    ("2025", "2025", "naip_2025_nc", "on September 8, 2025", ["naip_2025_nc", "naip_2023_nc"]),
]
OLD = 4
# Where "woods" starts in each photo's score. For the old photos: 56 spots each near the edge of woods were read by eye, and this is the score at
# which the computer calls as many of them woods as the eye did. For new photos: the score that gives the laser survey's area of tree cover.
CUTOFF = {"photo_1930s": .82, "photo_1950s": .84, "photo_1960s": .76, "photo_1970s": .88}
FOUR = ni.generate_binary_structure(2, 1)


def cached(work, name, make):
    path = os.path.join(work, name + ".npy")
    if not os.path.exists(path):
        np.save(path, make())
    return np.load(path)


def chance_of_woods(layer, cover, work):
    def make():
        rgb = cw.stitch(layer)
        twin = layer.replace("_nc", "_cir")
        infrared = cw.stitch(twin) if twin != layer and os.path.isdir(os.path.join(ft.ROOT, "tiles", twin)) else None
        p = cached(work, "P_" + layer, lambda: cw.learn(cw.features(rgb, infrared), cover, 3 if infrared is None and twin == layer else 2))
        print("  sorted", layer, flush=True)
        return cw.refine(p, rgb)
    return cached(work, "C_" + layer, make)


def patches(m, smallest):
    """m without its patches of fewer cells than smallest."""
    lab, n = ni.label(m, FOUR)
    return (np.bincount(lab.ravel(), minlength=n + 1) >= smallest)[lab] & m


def tidy(m):
    """Woods as a person would outline them: about 50 feet wide or more, a quarter acre or more, small gaps filled."""
    y, x = np.mgrid[-2:3, -2:3]
    pad = np.pad(m, 6, mode="edge")
    m = ni.binary_opening(pad, x * x + y * y <= 5)[6:-6, 6:-6]
    m = ~patches(~m, SMALLEST)
    return patches(m, SMALLEST)


def settle(woods, known):
    """Sets a date that differs from both its neighbors in time to agree with them. Dates not used at a cell are passed over."""
    out, changed = woods.copy(), np.zeros_like(woods)
    n = len(woods)
    before, has_before = np.zeros_like(woods), np.zeros_like(woods)
    after, has_after = np.zeros_like(woods), np.zeros_like(woods)
    for i in range(1, n):
        before[i] = np.where(known[i - 1], woods[i - 1], before[i - 1]); has_before[i] = has_before[i - 1] | known[i - 1]
    for i in range(n - 2, -1, -1):
        after[i] = np.where(known[i + 1], woods[i + 1], after[i + 1]); has_after[i] = has_after[i + 1] | known[i + 1]
    for i in range(1, n - 1):
        odd = known[i] & has_before[i] & has_after[i] & (before[i] == after[i]) & (woods[i] != before[i])
        out[i] ^= odd
        changed[i] = odd
    return out, changed


def far_from(m, reach):
    return ni.distance_transform_edt(~m) > reach if m.any() else np.ones_like(m)


def solid(m, reach):
    """The patches of m that are large enough and somewhere as wide as twice the reach given."""
    lab, n = ni.label(m, FOUR)
    area = np.bincount(lab.ravel(), minlength=n + 1)
    wide = ni.maximum(ni.distance_transform_edt(m), lab, np.arange(n + 1))
    return ((area >= SMALLEST) & (np.asarray(wide) > reach))[lab] & m


def compare(a, b, ok, feet):
    """0 left out, 1 open both times, 2 woods both times, 3 woods gained, 4 woods lost, 5 edge or small patch, uncertain."""
    reach = feet / FEET
    gained = solid(b & ~a & ok & far_from(a, reach), reach / 2)
    lost = solid(a & ~b & ok & far_from(b, reach), reach / 2)
    out = np.where(a & b, 2, np.where(a | b, 5, 1))
    out[gained], out[lost], out[~ok] = 3, 4, 0
    return out.astype(np.uint8)


def confidence(change, woods, known, i, j):
    """3 strong evidence, 2 likely, 1 possible, for the gained and lost cells of dates i and j."""
    i, j = min(i, j), max(i, j)
    flips = np.zeros((H, W), np.uint8)
    last = woods[i]
    for k in range(i + 1, j + 1):
        flips += known[k] & (woods[k] != last)
        last = np.where(known[k], woods[k], last)

    def run(k, step, stop):                     # dates in a row, from k toward the other date and beyond, that agree with k
        count, going = np.zeros((H, W), np.uint8), np.ones((H, W), bool)
        while k != stop:
            going &= ~known[k] | (woods[k] == start)
            count += going & known[k]
            k += step
        return count
    start = woods[i]
    early = run(i, 1, len(woods)) + run(i, -1, -1) - 1
    start = woods[j]
    late = run(j, 1, len(woods)) + run(j, -1, -1) - 1
    level = np.where(flips > 1, 1, np.where((early > 1) & (late > 1), 3, np.where((early > 1) | (late > 1), 2, 1)))
    out = np.zeros((H, W), np.uint8)
    for kind in (3, 4):                         # a small patch is never "strong"; stray cells take the level most common around them
        m = change == kind
        lab, n = ni.label(m, FOUR)
        small = (np.bincount(lab.ravel(), minlength=n + 1) < BIG)[lab]
        votes = [ni.uniform_filter((m & (level == v)).astype(np.float64), 9, mode="constant") for v in (1, 2, 3)]
        best = 1 + np.argmax(np.round(np.stack(votes) * 81), 0)
        out[m] = np.where(small, np.minimum(best, 2), best)[m]
    return out


def main():
    work, geotree = sys.argv[1], sys.argv[2]
    os.makedirs(work, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    import change_words
    cover = cached(work, "laser", lambda: cw.tree_cover(geotree))
    reg = json.load(open(os.path.join(ft.ROOT, "data", "registration.json")))["layers"]
    single, touched, votes = {}, {}, []
    for _, _, _, _, uses in DATES:
        total = 0
        for k, layer in enumerate(uses):
            if layer == "laser":
                c = ni.gaussian_filter(cover, 1.6)
            else:
                c = chance_of_woods(layer, cover, work)
                if layer not in CUTOFF:
                    truth = ni.gaussian_filter(cover, 1.6) > .5
                    near = ni.binary_dilation(truth, iterations=8) & ~ni.binary_erosion(truth, iterations=8)
                    CUTOFF[layer] = round(float(np.quantile(c[near], 1 - truth[near].mean())), 3)
                c, touched[layer] = cw.correct(c, layer, CUTOFF[layer])
            single[layer] = c
            total = total + c * (2 if k == 0 and len(uses) > 1 else 1)
        votes.append(total / (len(uses) + (len(uses) > 1)))
    farm = cw.draw([r for f in json.load(open(os.path.join(ft.ROOT, "data", "parcels.geojson")))["features"]
                    for r in ([f["geometry"]["coordinates"][0]] if f["geometry"]["type"] == "Polygon" else [p[0] for p in f["geometry"]["coordinates"]])])
    known = np.ones((len(DATES), H, W), bool)
    feet = []
    for i, (_, _, layer, _, _) in enumerate(DATES):
        if i < OLD:
            if not reg[layer]["reliableForChange"]:
                sys.exit(layer + " is not reliable for change; take it out of DATES")
            known[i] = ~(cw.draw([a["polygon"] for a in reg[layer]["unreliableAreas"]]))
        feet.append(reg[layer]["smallestTrustworthyChangeFeet"] if i < OLD else MODERN_FEET)
    raw = np.stack([tidy(v > .5) for v in votes])
    woods, set_right = settle(raw, known)
    woods = np.stack([tidy(w) for w in woods])
    bits = lambda s: sum((np.uint8(m) << k) for k, m in enumerate(s)).astype(np.uint8)
    nlcd = {y: m for y, m in change_words.land_cover(work).items()}
    green = bits(~known[:OLD]) | np.uint8(farm) << 4 | np.uint8(nlcd[1985]) << 5 | np.uint8(nlcd[2024]) << 6
    Image.fromarray(np.stack([bits(woods), green, bits(set_right)], -1)).save(os.path.join(OUT, "cells.png"), optimize=True)
    np.savez_compressed(os.path.join(work, "result.npz"), woods=woods, raw=raw, known=known, farm=farm, votes=np.stack(votes).astype(np.float16), laser=cover)
    change_words.write(OUT, DATES, OLD, feet, woods, known, farm, votes, single, touched, cover, nlcd, set_right, compare, confidence)


if __name__ == "__main__":
    main()
