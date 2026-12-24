#!/usr/bin/env python3
"""Check the site's files: tiles, data, privacy rules and wording.

Usage (from the project folder):  python3 tests/validate.py [--quick] [--only WORD]
  --quick      open one tile in 25 instead of every tile
  --only WORD  run only the checks whose name contains WORD

Prints one PASS / FAIL / SKIP line per check and exits with 1 if anything failed.
SKIP means the file a check needs is not present yet.
Needs numpy, Pillow and shapely. To add a check, write a function under @check("name"):
return a short string to pass, call fail(...) to fail, skip(...) when there is nothing to check.
"""
import glob, hashlib, html.parser, json, math, os, re, shutil, subprocess, sys
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import numpy as np
from PIL import Image
from shapely import transform
from shapely.geometry import LineString, Point, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QUICK = "--quick" in sys.argv
ONLY = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else ""
CHECKS = []

R = 6378137.0
FARM_LAT = 43.25
# Metres per degree on the WGS84 ellipsoid at the farm.
M_LAT = 111132.95 - 559.85 * math.cos(2 * math.radians(FARM_LAT)) + 1.17 * math.cos(4 * math.radians(FARM_LAT))
M_LON = (111412.88 * math.cos(math.radians(FARM_LAT)) - 93.5 * math.cos(3 * math.radians(FARM_LAT))
         + 0.12 * math.cos(5 * math.radians(FARM_LAT)))
ACRE = 4046.8564
IOWA = (-96.64, 40.37, -90.14, 43.51)


class Failed(Exception): pass
class Skipped(Exception): pass


def fail(*lines):
    lines = [str(x) for x in lines]
    more = len(lines) - 25
    raise Failed("\n        ".join(lines[:25] + (["... and %d more" % more] if more > 0 else [])))


def skip(why="not present yet"): raise Skipped(why)


def check(name):
    def add(fn):
        CHECKS.append((name, fn))
        return fn
    return add


def path(*p): return os.path.join(ROOT, *p)


def need(*p):
    if not os.path.exists(path(*p)): skip("/".join(p) + " not present yet")
    return path(*p)


@lru_cache(None)
def load(name):
    with open(need(*name.split("/")), encoding="utf-8") as f: return json.load(f)


def metres(geom): return transform(geom, lambda xy: xy * (M_LON, M_LAT))
def acres(geom): return metres(geom).area / ACRE


@lru_cache(None)
def farm(): return unary_union([shape(f["geometry"]) for f in load("data/parcels.geojson")["features"]])


@lru_cache(None)
def map_bounds():
    (s, w), (n, e) = load("tiles/layers.json")["bounds"]
    return w, s, e, n


def nodes(value, at=""):
    """Every (path, value) inside a JSON document."""
    yield at, value
    if isinstance(value, dict):
        for k, v in value.items(): yield from nodes(v, at + "/" + str(k))
    elif isinstance(value, list):
        for i, v in enumerate(value): yield from nodes(v, "%s[%d]" % (at, i))


def number(v):
    """A plain number, or the number in a {value: ...} entry."""
    if isinstance(v, dict): v = v.get("value")
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


# ---- Tiles --------------------------------------------------------------

def merc_tile(lat, lon, z):
    n = 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def expected_tiles(bounds, z):
    (s, w), (n, e) = bounds
    x0, y0 = merc_tile(n, w, z)
    x1, y1 = merc_tile(s, e, z)
    hair = 1e-4
    return {(x, y) for x in range(math.floor(x0 + hair), math.ceil(x1 - hair)) for y in range(math.floor(y0 + hair), math.ceil(y1 - hair))}


def layer_files(folder):
    out = {}
    for p in glob.glob(path("tiles", folder, "*", "*", "*.*")):
        z, x, name = p.split(os.sep)[-3:]
        out[int(z), int(x), int(name.split(".")[0])] = p
    return out


def tile_sets():
    meta = load("tiles/layers.json")
    sets = [(l["id"], l, l.get("bounds", meta["bounds"])) for l in meta["layers"] if "url" not in l]
    if meta.get("backdrop"): sets.append(("backdrop", meta["backdrop"], meta["backdrop"]["bounds"]))
    if os.path.exists(path("tiles/terrain.json")):
        t = load("tiles/terrain.json")
        sets.append(("terrain", t, t["bounds"]))
    return sets


def bad_tile(p):
    try:
        with Image.open(p) as im:
            if im.size != (512, 512): return "%s is %dx%d" % (p, *im.size)
            im.load()
    except Exception as e:
        return "%s does not open: %s" % (p, e)


@check("tiles: layers.json is well formed")
def _():
    meta, bad, ids = load("tiles/layers.json"), [], set()
    for l in meta["layers"]:
        for key in ("id", "label", "kind", "year", "minZoom", "maxZoom", "tiles", "bytes"):
            if key not in l: bad.append("%s has no %s" % (l.get("id"), key))
        if l.get("id") in ids: bad.append("%s is listed twice" % l["id"])
        ids.add(l.get("id"))
        if not 0 <= l.get("minZoom", 0) <= l.get("maxZoom", 0) <= 22: bad.append("%s zooms" % l["id"])
    if meta.get("tileSize") != 512: bad.append("tileSize is not 512")
    if bad: fail(*bad)
    return "%d layers" % len(ids)


@check("tiles: extents are valid and inside Iowa")
def _():
    bad = []
    for name, _l, ((s, w), (n, e)) in tile_sets():
        if not (IOWA[0] < w < e < IOWA[2] and IOWA[1] < s < n < IOWA[3]): bad.append("%s: %s" % (name, (s, w, n, e)))
    if bad: fail(*bad)
    w, s, e, n = map_bounds()
    if not all(w <= x <= e and s <= y <= n for y, x in load("tiles/layers.json")["track"]): fail("the route's box is not inside the map")


@check("tiles: none missing, none outside the extent")
def _():
    bad, total = [], 0
    for name, l, bounds in tile_sets():
        have = set(layer_files(name))
        want = {(z, x, y) for z in range(l["minZoom"], l["maxZoom"] + 1) for x, y in expected_tiles(bounds, z)}
        total += len(want)
        if want - have: bad.append("%s: %d missing, such as %s" % (name, len(want - have), sorted(want - have)[0]))
        if have - want: bad.append("%s: %d outside the stated zooms or extent, such as %s" % (name, len(have - want), sorted(have - want)[0]))
    if bad: fail(*bad)
    return "%d tiles" % total


@check("tiles: counts and bytes match layers.json")
def _():
    bad = []
    for name, l, _b in tile_sets():
        files = layer_files(name).values()
        size = sum(os.path.getsize(p) for p in files)
        if (len(files), size) != (l["tiles"], l["bytes"]):
            bad.append("%s: listed %d tiles, %d bytes; on disk %d, %d" % (name, l["tiles"], l["bytes"], len(files), size))
    if bad: fail(*bad)


@check("tiles: every tile folder is listed")
def _():
    known = {name for name, _l, _b in tile_sets()}
    extra = [d for d in os.listdir(path("tiles")) if os.path.isdir(path("tiles", d)) and d not in known]
    if extra: fail("not in layers.json: " + ", ".join(sorted(extra)))


@check("tiles: each opens and is 512 x 512")
def _():
    files = sorted(p for name, _l, _b in tile_sets() for p in layer_files(name).values())
    if QUICK: files = files[::25]
    with ProcessPoolExecutor() as pool: bad = [b for b in pool.map(bad_tile, files, chunksize=64) if b]
    if bad: fail(*bad)
    return "%d opened" % len(files)


# ---- Data files ---------------------------------------------------------

# How far outside the map a file's shapes may reach, in degrees. The tornado's path is 10 miles long.
REACH = {"tornado.geojson": 0.25}


@check("data: every JSON file can be read")
def _():
    files, bad = [p for p in text_files() if p.endswith((".json", ".geojson"))], []
    for p in files:
        try: json.load(open(p, encoding="utf-8"), parse_constant=lambda c: bad.append("%s holds %s" % (os.path.relpath(p, ROOT), c)))
        except ValueError as e: bad.append("%s: %s" % (os.path.relpath(p, ROOT), e))
    if bad: fail(*bad)
    return "%d files" % len(files)


@check("data: map shapes are lon/lat, valid and near the farm")
def _():
    w, s, e, n = map_bounds()
    bad, count = [], 0
    for p in sorted(glob.glob(path("data", "*.geojson"))):
        name = os.path.basename(p)
        pad = REACH.get(name, 0.03)
        for i, f in enumerate(json.load(open(p, encoding="utf-8"))["features"]):
            g = shape(f["geometry"])
            count += 1
            x0, y0, x1, y1 = g.bounds
            if not (w - pad <= x0 and x1 <= e + pad and s - pad <= y0 and y1 <= n + pad):
                bad.append("%s #%d reaches %s%s" % (name, i, g.bounds, " (lat and lon swapped?)" if s - pad <= x0 <= n + pad else ""))
            if not g.is_valid: bad.append("%s #%d is not a valid shape" % (name, i))
    if bad: fail(*bad)
    return "%d shapes" % count


@check("parcels: outlines do not overlap; area is sensible")
def _():
    shapes = [shape(f["geometry"]) for f in load("data/parcels.geojson")["features"]]
    bad = [i for i, g in enumerate(shapes) if not g.is_valid or g.geom_type not in ("Polygon", "MultiPolygon")]
    if bad: fail("not valid outlines: %s" % bad)
    laps = [(i, j, acres(shapes[i].intersection(shapes[j]))) for i in range(len(shapes)) for j in range(i)]
    over = ["outlines %d and %d share %.2f acres" % l for l in laps if l[2] > 0.1]
    total = acres(farm())
    if over: fail(*over)
    if not 840 <= total <= 885: fail("%.1f acres in all; expected about 864" % total)
    return "%d outlines, %.1f acres, %.3f acres of overlap" % (len(shapes), total, sum(l[2] for l in laps))


@check("sinkholes: each has what its pop-up needs")
def _():
    bad, mapped, past = [], 0, 0
    for i, f in enumerate(load("data/sinkholes.geojson")["features"]):
        q = f["properties"]
        if q.get("historic"):
            past += 1
            if f["geometry"]["type"] != "Point": bad.append("#%d is historic but not a point" % i)
        else:
            mapped += 1
            if not (5 <= (q.get("acrossFt") or 0) <= 2000 and 0 <= (q["depthFt"] if q.get("depthFt") is not None else -1) <= 100): bad.append("#%d: %s" % (i, q))
    if bad: fail(*bad)
    inside = sum(farm().contains(shape(f["geometry"]).centroid) for f in load("data/sinkholes.geojson")["features"] if not f["properties"].get("historic"))
    return "%d outlined (%d centered on the farm), %d historic" % (mapped, inside, past)


@check("soils: cover the farm; ratings in range")
def _():
    feats, bad = load("data/soils.geojson")["features"], []
    for i, f in enumerate(feats):
        q = f["properties"]
        if not q.get("name"): bad.append("#%d has no name" % i)
        if "csr" not in q or not (q["csr"] is None or 5 <= q["csr"] <= 100): bad.append("#%d rating %s" % (i, q.get("csr")))
        if q.get("top") and not all(q.get(k) for k in ("topName", "deep", "deepName")): bad.append("#%d has colors half filled in" % i)
    bare = acres(farm().difference(unary_union([shape(f["geometry"]) for f in feats]))) / acres(farm()) * 100
    if bare > 0.5: bad.append("%.2f%% of the farm has no soil" % bare)
    if bad: fail(*bad)
    return "%d areas, %.3f%% of the farm uncovered" % (len(feats), bare)


def raster_mask(info, geom):
    """True where a raster's cell centers fall inside a lon/lat shape."""
    from shapely import contains_xy, prepare
    W, H = info["width"], info["height"]
    x = info["west"] + (np.arange(W) + 0.5) / W * (info["east"] - info["west"])
    y = info["north"] - (np.arange(H) + 0.5) / H * (info["north"] - info["south"])
    prepare(geom)
    return contains_xy(geom, *np.meshgrid(np.degrees(x / R), np.degrees(2 * np.arctan(np.exp(y / R)) - math.pi / 2)))


def raster_fits(name, info, size):
    if size != (info["width"], info["height"]): fail("%s is %s, its JSON says %s" % (name, size, (info["width"], info["height"])))
    (s, w), (n, e) = info["bounds"]
    if max(abs(a - b) for a, b in zip((w, s, e, n), map_bounds())) > 1e-5: fail(name + " does not cover the map's extent")
    if abs(math.degrees(info["west"] / R) - w) > 1e-6 or abs(math.degrees(info["east"] / R) - e) > 1e-6: fail(name + ": bounds disagree with west and east")


@check("land cover: codes are known; farm shares add up")
def _():
    info = load("data/landcover.json")
    with Image.open(need("data", "landcover.png")) as im:
        raster_fits("landcover.png", info, im.size)
        px = np.asarray(im.convert("RGB"))
    bad, inside = [], raster_mask(info, farm())
    group = {"82": "crops", "81": "hay", "41": "woods", "42": "woods", "43": "woods"}
    for band, year in enumerate(info["years"]):
        codes, n = np.unique(px[..., band][inside], return_counts=True)
        odd = [int(c) for c in np.unique(px[..., band]) if c and str(c) not in info["classes"]]
        if odd: bad.append("%s holds codes not in the table: %s" % (year, odd))
        said = info["farm"][str(year)]
        if abs(sum(said.values()) - 100) > 0.25: bad.append("%s shares add to %.1f" % (year, sum(said.values())))
        for kind in ("crops", "hay", "woods"):
            got = sum(k for c, k in zip(codes, n) if group.get(str(c)) == kind) / n.sum() * 100
            if abs(got - said.get(kind, 0)) > 1: bad.append("%s %s: says %.1f%%, the picture gives %.1f%%" % (year, kind, said.get(kind, 0), got))
    if bad: fail(*bad)


# ---- Water --------------------------------------------------------------

STEP = np.array([(0, 0), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)])      # row, column


@lru_cache(None)
def flow():
    """Height in feet, direction, stream class and named ending of every cell (format: top of tools/flow.py)."""
    info = load("data/flow.json")
    if "ends" not in info: fail("flow.json does not say how a drop can end (\"ends\"); rebuild it with tools/flow.py")
    with Image.open(need("data", "flow.png")) as im:
        raster_fits("flow.png", info, im.size)
        px = np.asarray(im.convert("RGB")).astype(np.int64)
    red, green, blue = px[..., 0], px[..., 1], px[..., 2]
    return info, info["baseFeet"] + red + (green >> 6) * 256, green & 15, blue


@lru_cache(None)
def flow_ends():
    """The cell each cell's water stops at, following directions for up to 2**15 steps (the page allows 30,000)."""
    _i, _h, turn, _e = flow()
    r, c = np.indices(turn.shape)
    r, c = r + STEP[turn, 0], c + STEP[turn, 1]
    if ((r < 0) | (c < 0) | (r >= turn.shape[0]) | (c >= turn.shape[1])).any(): fail("some cells point off the grid")
    to = (r * turn.shape[1] + c).ravel()
    for _n in range(15): to = to[to]
    return to


@check("water: heights and directions are in range")
def _():
    _i, feet, turn, ends = flow()
    bad = []
    if feet.min() < 800 or feet.max() > 1350: bad.append("heights run from %d to %d feet" % (feet.min(), feet.max()))
    if turn.max() > 8: bad.append("%d cells have a direction above 8" % (turn > 8).sum())
    if ends.max() >= len(_i["ends"]): bad.append("an ending is not in the list in flow.json")
    if bad: fail(*bad)
    return "%d to %d feet" % (feet.min(), feet.max())


@check("water: every drop comes to a stated end")
def _():
    info, _h, turn, ends = flow()
    to, names = flow_ends(), info["ends"]
    bad = []
    lost = (turn.ravel()[to] != 0).sum()
    if lost: bad.append("%d cells never stop: water goes round in a circle" % lost)
    wrong = (ends.ravel()[to] != ends.ravel()).sum()
    if wrong: bad.append("%d cells name a different ending from the place their water stops" % wrong)
    blank = (ends == names.index("unknown")).sum()
    if blank: bad.append("%d cells end with no reason" % blank)
    if bad: fail(*bad)
    return ", ".join("%s %.1f%%" % (n, (ends == i).mean() * 100) for i, n in enumerate(names) if (ends == i).any())


@check("water: each stop is where it says it is")
def _():
    info, _h, turn, ends = flow()
    H, W = turn.shape
    r, c = np.where(turn == 0)
    rim = (r == 0) | (c == 0) | (r == H - 1) | (c == W - 1)
    kind = np.array(info["ends"])[ends[r, c]]
    bad = []
    if ((kind == "edge") & ~rim).any(): bad.append("%d \"edge\" stops are inside the map" % ((kind == "edge") & ~rim).sum())
    lon = np.degrees((info["west"] + (c + 0.5) / W * (info["east"] - info["west"])) / R)
    lat = np.degrees(2 * np.arctan(np.exp((info["north"] - (r + 0.5) / H * (info["north"] - info["south"])) / R)) - math.pi / 2)
    holes = STRtree([metres(shape(f["geometry"])) for f in load("data/sinkholes.geojson")["features"] if not f["properties"].get("historic")])
    near = np.array([len(holes.query(Point(a * M_LON, b * M_LAT), predicate="dwithin", distance=6)) > 0 for a, b in zip(lon, lat)])
    for i in np.where((kind == "sinkhole") & ~near)[0]: bad.append("a \"sinkhole\" stop at %.6f, %.6f has no mapped sinkhole" % (lat[i], lon[i]))
    for i in np.where((kind == "hollow") & near)[0]: bad.append("a \"hollow\" stop at %.6f, %.6f is at a mapped sinkhole" % (lat[i], lon[i]))
    for name, key in (("sinkhole", "sinkholes"), ("hollow", "hollows")):
        # Two outlines that touch can share one lowest cell, so a couple fewer stops than outlines is right.
        if key in info and not info[key] - 3 <= (kind == name).sum() <= info[key]: bad.append("flow.json counts %d %s, the picture has %d stops" % (info[key], key, (kind == name).sum()))
    if bad: fail(*bad)
    return ", ".join("%d %s" % ((kind == n).sum(), n) for n in info["ends"] if (kind == n).any())


# ---- The recorded route -------------------------------------------------

@lru_cache(None)
def route():
    root = ET.parse(need("sersland-farm.gpx")).getroot()
    ns = {"g": root.tag[1:].split("}")[0]}
    pts = root.findall(".//g:trkpt", ns)
    return np.array([(float(p.get("lon")), float(p.get("lat"))) for p in pts]), pts


def route_steps(): return np.hypot(*(np.diff(route()[0], axis=0) * (M_LON, M_LAT)).T)


@check("route: whole, unbroken and 12.16 miles")
def _():
    xy, _p = route()
    miles, jump = route_steps().sum() / 1609.344, route_steps().max()
    if len(xy) != 2202: fail("%d points, expected 2,202" % len(xy))
    # The recording itself has one 95 m gap near its end; anything longer means points were lost.
    if jump > 100: fail("a jump of %.0f m between two points" % jump)
    if abs(miles - 12.16) > 0.06: fail("%.2f miles" % miles)
    return "%d points, %.2f miles, longest step %.0f m" % (len(xy), miles, jump)


@check("route: the public file has no time on any point")
def _():
    timed = sum(1 for p in route()[1] if any(k.tag.endswith("}time") for k in p.iter()))
    if timed: fail("%d points carry a time" % timed)


# ---- Files that arrive later --------------------------------------------

# Feet above sea level. Keys are matched on their last part.
HEIGHT_KEYS = re.compile(r"^(ground|low|high|lowFt|highFt|lowest\w*|highest\w*|(min|max)?elev\w*)$", re.I)


@check("profile: lengths and heights agree with the route")
def _():
    d = load("data/profile.json")
    n, bad = d["count"], []
    for k in d["columns"]:
        if isinstance(d.get(k), list) and k not in ("woods",) and len(d[k]) != n: bad.append("%s has %d values, not %d" % (k, len(d[k]), n))
    g = np.array([v for v in d["ground"] if v is not None], float)
    if g.min() < 850 or g.max() > 1250: bad.append("ground runs %.0f to %.0f feet" % (g.min(), g.max()))
    if abs(d["lengthMiles"] - route_steps().sum() / 1609.344) > 0.06: bad.append("%.2f miles" % d["lengthMiles"])
    if abs(d["stepMiles"] * (n - 1) - d["lengthMiles"]) > 0.01: bad.append("steps do not add to the length")
    if "sec" in d and min(d["sec"][1:]) < 0: bad.append("time runs backward")
    if "mph" in d and not 0 <= min(d["mph"]) <= max(d["mph"]) <= 45: bad.append("speeds from %s to %s mph" % (min(d["mph"]), max(d["mph"])))
    line = LineString(route()[0] * (M_LON, M_LAT))
    lat, lon = np.cumsum(d["lat"]) / 1e6, np.cumsum(d["lon"]) / 1e6
    off = max(line.distance(Point(x * M_LON, y * M_LAT)) for x, y in zip(lon[::20], lat[::20]))
    if off > 5: bad.append("a point sits %.0f m from the recorded route" % off)
    if bad: fail(*bad)
    return "%.2f miles, %.0f to %.0f feet" % (d["lengthMiles"], g.min(), g.max())


@check("registration: photos line up no worse than before")
def _():
    d, bad, pairs = load("data/registration.json"), [], 0
    for at, v in nodes(d):
        if not isinstance(v, dict): continue
        b, a = v.get("before"), v.get("after")
        for key in (set(b) & set(a) if isinstance(b, dict) and isinstance(a, dict) else [None]):
            if key and not re.search(r"median|rms|p9|mean|max|error|metre|meter|feet|ft|_m$", key, re.I): continue
            nb, na = (number(b.get(key)), number(a.get(key))) if key else (number(b), number(a))
            if nb is None or na is None: continue
            pairs += 1
            if na > nb * 1.02 + 0.05: bad.append("%s %s: %.2f before, %.2f after" % (at, key or "", nb, na))
        poor = v.get("reliable") is False or str(v.get("status", v.get("rating", ""))).lower() in ("unreliable", "rejected", "failed", "not corrected")
        if poor and not any(isinstance(v.get(k), str) and len(v[k]) > 10 for k in ("reason", "why", "note", "caveat")): bad.append("%s is marked unreliable with no reason" % at)
    if bad: fail(*bad)
    if not pairs: fail("no before/after pair found; the layout may have changed")
    return "%d before/after pairs" % pairs


def sane_numbers(d):
    """Areas and shares anywhere in a document."""
    for at, v in nodes(d):
        key = re.sub(r"\[\d+\]$", "", at).split("/")[-1]
        n = number(v)
        if n is not None and not math.isfinite(n): yield "%s is %s" % (at, n)
        if n is not None and re.search(r"acres?$|Acres|areaM2|sqft", key) and not re.search(r"change|net|diff|delta", at, re.I) and n < 0: yield "%s is negative" % at
        if n is not None and re.search(r"(Pct|_pct|percent)$", key) and not re.search(r"change|grade|slope|steep|net|diff", at, re.I) and not 0 <= n <= 100: yield "%s is %s percent" % (at, n)
        if isinstance(v, dict) and re.search(r"^(shares?|percentages)$", key, re.I):
            parts = [number(x) for x in v.values()]
            if parts and None not in parts and min(abs(sum(parts) - 100), abs(sum(parts) - 1) * 100) > 1: yield "%s adds to %.2f" % (at, sum(parts))


@check("other results: areas, shares and heights are sensible")
def _():
    files = [p for p in sorted(glob.glob(path("data", "*.json"))) if os.path.basename(p) not in ("flow.json", "landcover.json")]
    bad = []
    for p in files:
        d = load("data/" + os.path.basename(p))
        bad += ["%s %s" % (os.path.basename(p), x) for x in sane_numbers(d)]
        for at, v in nodes(d):
            if HEIGHT_KEYS.match(at.split("/")[-1]) and number(v) is not None and not 850 <= number(v) <= 1250:
                bad.append("%s %s is %s feet" % (os.path.basename(p), at, number(v)))
    if bad: fail(*bad)
    missing = [k for k in ("traces", "stats", "registration") if not os.path.exists(path("data", k + ".json"))]
    if not glob.glob(path("data", "*change*")): missing.append("landscape change")
    return "%s%s" % (", ".join(os.path.basename(p) for p in files) or "none", "; not present yet: " + ", ".join(missing) if missing else "")


@check("numbers told in more than one place agree")
def _():
    """Trail miles, climb, and low and high ground in the ribbon, the profile and the statistics."""
    facts = {"trail miles": [("route", route_steps().sum() / 1609.344, 0.06)], "climb": [], "low ground on the trail": [], "high ground on the trail": []}
    ribbon = load("ribbon/ribbon.json")
    facts["trail miles"].append(("ribbon", ribbon["length"] / 1609.344, 0.06))
    for name, key in (("climb", "climb"), ("low ground on the trail", "low"), ("high ground on the trail", "high")): facts[name].append(("ribbon", ribbon[key], 0))
    if os.path.exists(path("data/profile.json")):
        q = load("data/profile.json")["summary"]
        facts["trail miles"].append(("profile", number(q["distance"]), 0.06))
        for name, key in (("climb", "ascentFt"), ("low ground on the trail", "lowFt"), ("high ground on the trail", "highFt")): facts[name].append(("profile", number(q[key]), 2))
    if os.path.exists(path("data/stats.json")):
        for at, v in nodes(load("data/stats.json")):
            n = number(v)
            if n is not None and re.search(r"(trail|route)\w*/?\w*(miles|length|distance)", at, re.I) and not at.endswith("/value") and n > 9: facts["trail miles"].append(("stats " + at, n, 0.06))
    bad = []
    for name, said in facts.items():
        for who, v, slack in said[1:]:
            if v is None or abs(v - said[0][1]) > slack + 0.001 * abs(v): bad.append("%s: %s %.2f, %s %s" % (name, said[0][0], said[0][1], who, v))
    if bad: fail(*bad)
    return ", ".join("%s x%d" % (k, len(v)) for k, v in facts.items())


@check("tests kept in other folders pass")
def _():
    ran, bad = [], []
    for p in sorted(glob.glob(path("tests", "*", "*test*.*")) + glob.glob(path("tests", "*", "run.*"))):
        tool = {".py": [sys.executable], ".js": ["node"], ".mjs": ["node"]}.get(os.path.splitext(p)[1])
        if not tool or p.split(os.sep)[-2] in ("perf", "visual", "site"): continue      # these need the folder served, and are run by hand
        done = subprocess.run(tool + [p], cwd=ROOT, capture_output=True, text=True, timeout=600)
        ran.append(os.path.relpath(p, ROOT))
        if done.returncode: bad.append("%s exited with %d: %s" % (ran[-1], done.returncode, (done.stdout + done.stderr).strip()[-400:]))
    if bad: fail(*bad)
    if not ran: skip("none present yet")
    return ", ".join(ran)


# ---- Privacy ------------------------------------------------------------

TEXT = (".html", ".js", ".mjs", ".json", ".geojson", ".css", ".md", ".py", ".gpx", ".svg", ".txt", ".webmanifest", ".xml")


@lru_cache(None)
def text_files():
    out = []
    for d, dirs, names in os.walk(ROOT):
        dirs[:] = [x for x in dirs if x not in ("vendor", "__pycache__", "node_modules", ".git")]
        out += [os.path.join(d, n) for n in names if n.endswith(TEXT)]
    return sorted(out)


def hits(pattern, files=None):
    found = []
    for p in files or text_files():
        for i, line in enumerate(open(p, encoding="utf-8", errors="replace"), 1):
            for m in re.finditer(pattern, line): found.append("%s:%d  %s" % (os.path.relpath(p, ROOT), i, line[max(0, m.start() - 25):m.end() + 25].strip()))
    return found


@check("privacy: property outlines carry nothing but their shape")
def _():
    d = load("data/parcels.geojson")
    extra = [k for k in d if k not in ("type", "features")]
    for i, f in enumerate(d["features"]):
        if f.get("properties"): extra.append("outline %d: %s" % (i, sorted(f["properties"])))
        extra += ["outline %d: %s" % (i, k) for k in f if k not in ("type", "geometry", "properties")]
    if extra: fail(*extra)


@check("privacy: no data field is about owners or addresses")
def _():
    word = re.compile(r"(^|_)(owner|deed|mail|address|addr|taxpayer|grantor|grantee|occupant|tenant|contact|phone|email|parcel_?(id|no|num))", re.I)
    bad = []
    for p in text_files():
        if p.endswith((".json", ".geojson")):
            for at, _v in nodes(json.load(open(p, encoding="utf-8"))):
                key = re.sub(r"(?<=[a-z])(?=[A-Z])", "_", re.sub(r"\[\d+\]", "", at).split("/")[-1])
                if word.search(key): bad.append("%s: %s" % (os.path.relpath(p, ROOT), at))
    code = [p for p in text_files() if p.endswith((".js", ".mjs", ".py", ".html")) and p != os.path.abspath(__file__)]
    bad += hits(r"(?i)\b(owner|deed(ed)?|mailing|taxpayer|grantor|grantee)_?\w*[\"']?\s*[:=\]]", code)
    if bad: fail(*sorted(set(bad)))


# Words about people and occasions that the project's rules keep off the site, held as hashes so this file does not
# publish them. To add one: python3 -c "import hashlib;print(hashlib.sha256(b'word').hexdigest()[:10])"
KEPT_OUT = set("""0422d42c68 06a74647c5 08e5a63ca5 0b4bd77cec 0b80c840b3 17d0eefd73 1980d3927f 1eb4d6a000 21fab105be
285a615116 3107ea0301 40c12bd9c3 42e20cbe94 46bdc56266 474c12b01f 4d902c6910 4ed28f82ca 5681c74cf4
5e5a447cb5 60ecead6c7 69a549a57e 6fe8ecbc1d 73e9a1a781 763c96bc54 7ab7049973 815fbec040 81c16d337a
8644c8af89 88a1881f00 8fb8a1c34a 98aa667548 9d52a3c8e4 9fee8f88b9 a1954b15a7 a892fec0a7 afd1a8fffb
b1eb238525 ba8d3e6a2d bcb9dae6ea c04d87aa70 c146867bb0 cbe6181036 cf0622ef2a dbdc7bf49b e718b2dd3e
f1004e926e f39889eb42 f9e9c349df""".split())


@check("privacy: no kept-out word in any file")
def _():
    bad = []
    for p in text_files():
        for i, line in enumerate(open(p, encoding="utf-8", errors="replace"), 1):
            for m in re.finditer(r"[a-z]+(?:-[a-z]+)*", line.lower()):
                for w in {m.group(), *m.group().split("-")}:
                    if hashlib.sha256(w.encode()).hexdigest()[:10] in KEPT_OUT: bad.append("%s:%d  has a kept-out word at column %d" % (os.path.relpath(p, ROOT), i, m.start() + 1))
    if bad: fail(*bad)
    return "%d files" % len(text_files())


@check("privacy: no street addresses")
def _():
    way = r"(Road|Rd|Street|St|Avenue|Ave|Drive|Dr|Lane|Ln|Highway|Hwy|Court|Ct|Boulevard|Blvd)\b"
    bad = hits(r"\b\d{2,5} (?:[NSEW]\.? )?(?:[A-Z][a-z]+ ){1,2}" + way + r"|\b\d{2,5} (?:[NSEW]\.? )?\d{1,3}(?:st|nd|rd|th) " + way)
    if bad: fail(*bad)


@check("privacy: no water wells on the map")
def _():
    shown = [p for p in text_files() if p.endswith((".html", ".json", ".geojson", ".svg", ".gpx")) or (p.endswith(".js") and os.sep + "tests" + os.sep not in p)]
    bad = hits(r"(?i)\b(the|a|an|old|water|farm|drilled|house|this|that|our|private) wells?\b|\bwells\b|\bwell ?(head|house|log)\b|[\"'>]well[\"'<]", shown)
    if bad: fail(*bad)


@check("privacy: no session links")
def _():
    bad = hits(r"claude\.ai/" + r"(code|chat|share)")
    if bad: fail(*bad)


@check("privacy: printed files")
def _():
    if not shutil.which("pdftotext"): skip("pdftotext is not installed")
    bad, files = [], glob.glob(path("**", "*.pdf"), recursive=True)
    for p in files:
        text = subprocess.run(["pdftotext", p, "-"], capture_output=True, text=True).stdout
        for w in set(re.findall(r"[a-z]+(?:-[a-z]+)*", text.lower())):
            if hashlib.sha256(w.encode()).hexdigest()[:10] in KEPT_OUT: bad.append("%s has a kept-out word" % os.path.relpath(p, ROOT))
        if re.search(r"\besri\b|vantor", text, re.I): bad.append("%s mentions Esri, whose picture may not be printed" % os.path.relpath(p, ROOT))
    if bad: fail(*bad)
    return "%d PDFs" % len(files)


# ---- Words a visitor reads ----------------------------------------------

class Reader(html.parser.HTMLParser):
    """The text and spoken labels of a page, with line numbers."""
    def __init__(self):
        super().__init__()
        self.out, self.quiet = [], 0

    def handle_starttag(self, tag, attrs):
        self.quiet += tag in ("script", "style")
        self.out += [(self.getpos()[0], v) for k, v in attrs if v and k in ("alt", "title", "aria-label", "placeholder")]
        self.out += [(self.getpos()[0], dict(attrs).get("content", ""))] if tag == "meta" and dict(attrs).get("name") == "description" else []

    def handle_endtag(self, tag): self.quiet -= tag in ("script", "style")

    def handle_data(self, data):
        if not self.quiet and data.strip(): self.out.append((self.getpos()[0], data))


# Comments, then strings, then regular expressions, in the order a reader of the code would meet them.
JS_TOKEN = re.compile(r"""//[^\n]*|/\*.*?\*/|'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`|(?<=[(,=:\[!&|?{};\n])\s*/(?:[^/\\\n\[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+/[a-z]*""", re.S)


def js_strings(code):
    """Strings that read as words: with a space in them, or starting with a capital."""
    for m in JS_TOKEN.finditer(code):
        s = next((g for g in m.groups() if g is not None), None)
        if s is None: continue
        s = re.sub(r"\\u\{?([0-9a-fA-F]{4})\}?", lambda u: chr(int(u.group(1), 16)), s)
        s = re.sub(r"\$\{[^}]*\}", " ", re.sub(r"<[^>]*>", " ", s))
        if re.search(r"[A-Za-z] [A-Za-z]|^[A-Z][a-z]", s): yield code.count("\n", 0, m.start()) + 1, s


@lru_cache(None)
def visitor_text():
    out = []
    for p in text_files():
        if (os.sep + "tests" + os.sep) in p or (os.sep + "tools" + os.sep) in p: continue
        name, body = os.path.relpath(p, ROOT), open(p, encoding="utf-8", errors="replace").read()
        if p.endswith(".html"):
            r = Reader()
            r.feed(body)
            out += [(name, *x) for x in r.out]
            for m in re.finditer(r"<script(?![^>]*src)[^>]*>(.*?)</script>", body, re.S):
                out += [(name, body.count("\n", 0, m.start(1)) + i, s) for i, s in js_strings(m.group(1))]
        elif p.endswith((".js", ".mjs")): out += [(name, *x) for x in js_strings(body)]
        elif p.endswith((".json", ".geojson")): out += [(name, at, v) for at, v in nodes(json.loads(body)) if isinstance(v, str) and " " in v]
    return out


BRITISH = re.compile(r"""\b(colours?|coloured|grey(ish)?|licences?|centres?|centred|(centi|kilo|milli)?metres?|neighbour\w*|favour\w*|harbour\w*
    |\w*(author|organ|recogn|real|summar|visual|special|minim|maxim|emphas|normal|general|util|character|categor|priorit)is(e|ed|es|ing|ation)
    |analys(e|ed|es|ing)|travelled|travelling|labelled|modelled|modelling|plough\w*|aeroplanes?|storeys?|whilst|programmes?|moulds?|mouldboard|kerbs?|fibres?|cheques?|tonnes?|draughts?|artefacts?|judgement|towards)\b""", re.I | re.X)


@check("wording: American spelling")
def _():
    bad = ["%s:%s  \"%s\" in: %s" % (f, i, m.group(), s.strip()[:70]) for f, i, s in visitor_text() for m in [BRITISH.search(s)] if m]
    if bad: fail(*bad)
    return "%d pieces of text" % len(visitor_text())


@check("wording: the recording is never called a walk")
def _():
    bad = []
    for f, i, s in visitor_text():
        for part in re.split(r"(?<=[.!?:;])\s", s):
            if re.search(r"\b(walk(s|ed|ing)?|hik(e|es|ed|ing)|on foot|strolls?)\b", part, re.I) and re.search(r"trail|track|route|record|gps|mile|trip|driv|2021", part, re.I): bad.append("%s:%s  %s" % (f, i, part.strip()[:90]))
    if bad: fail(*bad)


# ---- Pages --------------------------------------------------------------

def pages(): return sorted(glob.glob(path("*.html")))


@check("pages: each asks search engines not to list it")
def _():
    bad = [os.path.basename(p) for p in pages() if not re.search(r"<meta[^>]*name=[\"']robots[\"'][^>]*noindex", open(p, encoding="utf-8").read())]
    if bad: fail(*bad)
    return "%d pages" % len(pages())


@check("pages: each links back to the main map")
def _():
    bad = [os.path.basename(p) for p in pages() if os.path.basename(p) != "index.html"
           and not re.search(r"<a[^>]*href=[\"'](\./|\.|index\.html|\./index\.html)[\"'#?]", open(p, encoding="utf-8").read())]
    if bad: fail(*bad)


@check("pages: every local file they name exists")
def _():
    bad = []
    for p in pages():
        for ref in re.findall(r"(?:src|href)=[\"']([^\"'#?]+)", open(p, encoding="utf-8").read()):
            if not re.match(r"[a-z]+:|//", ref) and not os.path.exists(os.path.join(ROOT, ref)): bad.append("%s names %s" % (os.path.basename(p), ref))
    for p in text_files():
        if p.endswith(".js") and "tests" not in os.path.relpath(p, ROOT).split(os.sep):
            for ref in re.findall(r"fetch\([\"']([^\"'?]+\.\w+)[\"']\)", open(p, encoding="utf-8").read()):
                if not re.match(r"https?:", ref) and not os.path.exists(os.path.join(ROOT, ref)): bad.append("%s fetches %s" % (os.path.relpath(p, ROOT), ref))
    if bad: fail(*bad)


def main():
    count = {"PASS": 0, "FAIL": 0, "SKIP": 0}
    for name, fn in CHECKS:
        if ONLY not in name: continue
        try: result, note = "PASS", fn() or ""
        except Failed as e: result, note = "FAIL", str(e)
        except Skipped as e: result, note = "SKIP", str(e)
        except Exception as e: result, note = "FAIL", "the check itself stopped: %s: %s" % (type(e).__name__, e)
        count[result] += 1
        print("%s  %s%s" % (result, name, ("\n        " if result == "FAIL" else "  -  ") + note if note else ""), flush=True)
    print("\n%(PASS)d passed, %(FAIL)d failed, %(SKIP)d skipped" % count)
    return 1 if count["FAIL"] else 0


if __name__ == "__main__":
    sys.exit(main())
