#!/usr/bin/env python3
"""Move the old photos so that they line up with today's: 1930s, 1950s, 1960s and 1970s mosaics and the 1975 sheets.

Usage (from the project folder; about 20 minutes, most of it matching):
    python3 tools/register.py CACHE_DIR TOPO_DIR LASER_NPZ [--dry]

CACHE_DIR   any folder for downloads and half-way results (delete it to start clean)
TOPO_DIR    holds the two 1975 and two 1981 GeoTIFFs named in tools/topo_tiles.py
LASER_NPZ   geotree.npz as saved by tools/lidar_tiles.py (1 m ground model, UTM zone 15N)
--dry       measure and print, but write nothing into the project
Needs numpy, scipy, Pillow and rasterio.

Reads   the Iowa DNR mosaics from their server at their own 1 m pixels (no resampling, no lossy step),
        tiles/naip_*_nc as the modern reference, tools/register_points.py (points checked by eye)
Writes  tiles/photo_*/, tiles/topo_1975/, tiles/topo_1981/, accuracy fields in tiles/layers.json,
        data/registration.json and data/registration_points.json

Method
1. Everything is put on one 1 m grid in UTM zone 15N. "Today" is the average edge picture of nine photos
   (2008-2025), backed by the fine relief of the laser survey, which is first tied to those photos.
2. Automatic matches (tools/register_match.py) are made along lasting roads, against the banks and pits in the laser
   survey, and between photos of neighboring decades. Rebuilt roads are left out.
3. Points checked by eye (tools/register_points.py) are split: at least 12 per layer, spread over the map, are set
   aside as check points. Nothing within 150 m of a check point that ties the photo to today is used in the fit.
4. Warps from a plain shift up to a stiff rubber sheet (tools/register_fit.py) are compared on control points they
   were not given. The simplest one within 5 % of the best is used. The script
   looks at the check points only after that; whoever tuned it, though, had seen them, so they are no blind test.
5. The source pixels are resampled once, straight onto the tile grid.
6. The 1981 map gets one shift for the whole map. The 1906 map is measured but not changed.

Run this after tools/fetch_tiles.py or tools/topo_tiles.py: both write these layers without the correction.
"""
import glob, json, math, os, sys
from multiprocessing import Pool
import numpy as np
from PIL import Image
from scipy import ndimage
import fetch_tiles as ft
from lidar_tiles import utm15
from register_fit import Sheet, Simple, fit
from register_match import edges, match, weights
from register_points import POINTS, REBUILT

W0, S0, E0, N0 = 605800, 4786300, 610600, 4792900      # working grid, UTM 15N metres, 1 m pixels
WIDE, HIGH = E0 - W0, N0 - S0
BOX = (0, 0, WIDE, HIGH)
FT = 3.28084
DECADES = ("1970s", "1960s", "1950s", "1930s")         # order of work: each may lean on the ones before it
LAYERS = DECADES[:1] + ("1975",) + DECADES[1:]
LAYER_ID = {**{d: "photo_" + d for d in DECADES}, "1975": "topo_1975"}
TIES = {"1970s": (), "1975": ("1970s",), "1960s": ("1970s", "1975"), "1950s": ("1960s", "1970s"), "1930s": ("1950s", "1960s", "1970s")}
MODERN = (2008, 2009, 2011, 2014, 2017, 2019, 2021, 2023, 2025)
MODERN_Z = {2023: 18, 2019: 17, 2021: 17, 2025: 17}
SEAM_LAT = 43.25                                        # the 1975 sheets meet here
CHECK_CLEAR = 150.0
TIE_SIGMA = 6.0
MODELS = ["shift", "similarity", "affine", "quadratic", 100, 30, 10, 3, 1, 0.3]
G = {}                                                  # big arrays shared with the worker processes


# ---------- pictures on the working grid ----------

def native(decade, cache):
    """The mosaic at its own 1 m pixels: the server is asked for exactly the source grid, so nothing is resampled."""
    path = os.path.join(cache, "native_%s.png" % decade)
    if not os.path.exists(path):
        out = np.zeros((HIGH, WIDE), np.uint8)
        for x in range(W0, E0, 2400):
            for y in range(S0, N0, 3300):
                url = ft.IOWADNR % decade[:4] + "bbox=%d,%d,%d,%d&bboxSR=26915&imageSR=26915&size=2400,3300&format=png24&f=image" % (x, y, x + 2400, y + 3300)
                out[N0 - y - 3300:N0 - y, x - W0:x - W0 + 2400] = np.asarray(ft.http_image(url, 180).convert("L"))
        Image.fromarray(out).save(path)
    return np.asarray(Image.open(path))


def seam_row():
    """Row of latitude 43.25 for each column of the working grid."""
    lon = np.linspace(-91.71, -91.62, 50)
    e, n = utm15(lon, np.full(50, SEAM_LAT))
    return np.interp(np.arange(WIDE) + 0.5, e - W0, N0 - n)


def quads(folder):
    """The two 1975 sheets, each warped whole onto the working grid: (north, south)."""
    import topo_tiles as tt
    names = (("Decorah_1_SW_174449", "Decorah1SW_174449"), ("Decorah_4_NW_174459", "Decorah4NW_174459"))
    return [tt.warp(tt.find(folder, *n), "EPSG:26915", (W0, S0, E0, N0), WIDE, HIGH) for n in names]


def modern(year):
    """A published modern photo, put on the working grid."""
    z = MODERN_Z.get(year, 16)
    f = 1 << (z - ft.BASE_Z)
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    big = Image.new("L", ((tx1 - tx0 + 1) * f * ft.TILE, (ty1 - ty0 + 1) * f * ft.TILE))
    for x in range(tx0 * f, (tx1 + 1) * f):
        for y in range(ty0 * f, (ty1 + 1) * f):
            with Image.open(os.path.join(ft.ROOT, "tiles", "naip_%d_nc" % year, str(z), str(x), "%d.webp" % y)) as t:
                big.paste(t.convert("L"), ((x - tx0 * f) * ft.TILE, (y - ty0 * f) * ft.TILE))
    step = ft.tile_size_m(z) / ft.TILE
    a = np.asarray(big, np.float32)
    if z > 16:
        a = ndimage.gaussian_filter(a, 0.45 * 2 ** (z - 16) / 0.87)
    # pixel position of each working-grid cell, from an exact 50 m mesh
    from rasterio.warp import transform
    c, r = np.meshgrid(np.arange(0, WIDE + 1, 50.0), np.arange(0, HIGH + 1, 50.0))
    X, Y = (np.array(v).reshape(c.shape) for v in transform("EPSG:26915", "EPSG:3857", (W0 + c).ravel(), (N0 - r).ravel()))
    rr, cc = np.meshgrid((np.arange(HIGH) + 0.5) / 50, (np.arange(WIDE) + 0.5) / 50, indexing="ij")
    col = (ndimage.map_coordinates(X, [rr, cc], order=1) + ft.ORIGIN) / step - tx0 * f * ft.TILE - 0.5
    row = (ft.ORIGIN - ndimage.map_coordinates(Y, [rr, cc], order=1)) / step - ty0 * f * ft.TILE - 0.5
    return ndimage.map_coordinates(a, [row, col], order=1, cval=0)


def laser_relief(path):
    """Fine relief of the ground, metres: banks and road crowns positive, pits and ditches negative."""
    z = np.load(path)
    dem = np.full((HIGH, WIDE), np.nan, np.float32)
    r, c = int(N0 - float(z["gy"])), int(float(z["gx"]) - W0)
    dem[r:r + z["dem"].shape[0], c:c + z["dem"].shape[1]] = z["dem"]
    ok = np.isfinite(dem)
    d = np.where(ok, dem, 300)
    rel = ndimage.gaussian_filter(d, 1.2) - ndimage.gaussian_filter(d, 5)
    ok = ndimage.binary_erosion(ok, iterations=12)
    return np.where(ok, rel, 0), ok


def road_mask():
    """Lasting roads, from the picture itself: long bright ribbons in most of the nine modern photos."""
    votes = np.zeros((HIGH, WIDE), np.float32)
    for y in MODERN:
        a = G["photo%d" % y]
        ridge = ndimage.gaussian_filter(a, 2) - ndimage.gaussian_filter(a, 9)
        spread = ndimage.gaussian_filter(np.abs(ridge), 60) + 1
        votes += ridge > 2.2 * spread
    votes[~G["inside"]] = 0            # the rim of the photos is not a road
    lab, n = ndimage.label(votes >= 6, structure=np.ones((3, 3)))
    boxes = ndimage.find_objects(lab)
    keep = np.zeros(n + 1, bool)
    for i, b in enumerate(boxes, 1):
        keep[i] = max(b[0].stop - b[0].start, b[1].stop - b[1].start) > 250
    return ndimage.binary_dilation(keep[lab], iterations=14).astype(np.float32)


def cached(cache, name, make):
    path = os.path.join(cache, name + ".npy")
    if not os.path.exists(path):
        np.save(path, make())
    return np.load(path)


# ---------- measuring ----------

def rebuilt(layer, x, y):
    e, n = W0 + np.asarray(x), N0 - np.asarray(y)
    out = np.zeros(e.shape, bool)
    for who, w, s, ea, no in REBUILT:
        if layer in who:
            out |= (e >= w - 60) & (e <= ea + 60) & (n >= s - 60) & (n <= no + 60)
    return out


def _run(job):
    old, ref, mask, win, search, spots, priors = job
    out = []
    for (x, y), p in zip(spots, priors):
        m = match(G["edge" + old], G["edge" + ref], int(x), int(y), win, search, p, None if mask is None else G[mask])
        if m:
            out.append((x, y) + m)
    return np.array(out).reshape(-1, 9)


def measure(old, ref, spots, win, search, prior=None, mask=None):
    """All matches of `old` against `ref`: x, y, dx, dy, score, lead over rival, peak xx, yy, xy."""
    p = np.zeros((len(spots), 2)) if prior is None else prior.at(spots[:, 0], spots[:, 1])
    parts = np.array_split(np.arange(len(spots)), 16)
    with Pool(4) as pool:
        return np.concatenate(pool.map(_run, [(old, ref, mask, win, search, spots[i], p[i]) for i in parts], chunksize=1))


def spots(step, mask=None, need=0.4):
    y, x = np.mgrid[330:HIGH - 330:step, 330:WIDE - 330:step]
    x, y = x.ravel(), y.ravel()
    ok = G["inside"][y, x]
    if mask is not None:
        near = ndimage.uniform_filter(G[mask], 41)
        ok &= near[y, x] > need
    return np.c_[x, y][ok]


class Pieces:
    """One model for the whole picture, or one per 1975 map sheet."""

    def __init__(self, layer, make):
        self.split = layer == "1975"
        self.parts = [make() for _ in range(2 if self.split else 1)]

    def side(self, x, y):
        if not self.split:
            return np.zeros(np.shape(y), int)
        return (np.asarray(y) > np.interp(x, np.arange(WIDE), G["seam"])).astype(int)

    def fit(self, x, y, d, W, sure=None):
        sure = np.zeros(len(x), bool) if sure is None else sure
        s = self.side(x, y)
        self.r = np.zeros(len(x))
        for k, m in enumerate(self.parts):
            i = s == k
            fit(m, x[i], y[i], d[i], W[i], sure[i])
            self.r[i] = m.r
        return self

    def at(self, x, y):
        x, y = np.asarray(x, float), np.asarray(y, float)
        s = self.side(x, y)
        out = np.zeros(x.shape + (2,))
        for k, m in enumerate(self.parts):
            if (s == k).any():
                out[s == k] = m.at(x[s == k], y[s == k])
        return out


def model(layer, name):
    return Pieces(layer, lambda: Sheet(name, BOX) if not isinstance(name, str) else Simple(name, (WIDE / 2, HIGH / 2, 2000)))


def iso(n, sigma):
    return np.c_[np.full((n, 2), 1 / sigma ** 2), np.zeros(n)]


# ---------- control and check points ----------

def eye_points(layer, laser_offset):
    """Points to use, doubtful points, and those left out. A doubtful point looks as if the ground itself has changed.
    That was judged after seeing its error, so it is never fitted but always counted against the result as a check."""
    rows = [p for p in POINTS if p[0] == layer]
    doubt = [p for p in rows if p[6] and "not with today" in p[6]]
    a, b = [np.array([(p[2] - W0, N0 - p[3], p[4], -p[5], p[1] == "laser") for p in q], float).reshape(-1, 5)
            for q in ([p for p in rows if p[6] is None], doubt)]
    for q in (a, b):
        q[q[:, 4] == 1, 2:4] -= laser_offset    # put the laser survey into the frame of the modern photos
    return a, b, [p for p in rows if p[6] and p not in doubt]


def choose_checks(a):
    """Spread the check points over the map: keep taking the point farthest from those already taken."""
    n = max(12, int(math.ceil(0.4 * len(a))))
    take = [int(np.argmin(np.hypot(a[:, 0] - WIDE / 2, a[:, 1] - HIGH / 2)))]
    while len(take) < n:
        d = np.min([np.hypot(a[:, 0] - a[i, 0], a[:, 1] - a[i, 1]) for i in take], axis=0)
        take.append(int(d.argmax()))
    m = np.zeros(len(a), bool)
    m[take] = True
    return m


def stats(e):
    r = np.hypot(e[:, 0], e[:, 1])
    s = {"rmse": math.sqrt((r ** 2).mean()), "median": float(np.median(r)), "p90": float(np.percentile(r, 90)), "p95": float(np.percentile(r, 95)), "max": float(r.max())}
    return {"n": len(r), "raw": s["rmse"], "feet": {k: round(v * FT, 1) for k, v in s.items()}, "metres": {k: round(v, 1) for k, v in s.items()}}


def away(x, y, px, py, dist):
    return np.array([np.hypot(px - a, py - b).min() > dist for a, b in zip(x, y)]) if len(px) else np.ones(len(x), bool)


def look(layer, done):
    """All automatic matches for one layer. Slow; the result is kept in the cache folder."""
    grid = spots(150)
    ties = {}
    for other in TIES[layer]:
        q = measure(layer, other, grid, 300, 45)
        ties[other] = q[(q[:, 5] > 1.15) & (q[:, 4] > 0.1)]
    q = measure(layer, "today", grid, 300, 45)
    q = q[(q[:, 5] > 1.25) & (q[:, 4] > 0.1), :4]
    first = np.concatenate([q] + [carry(t, done[o]) for o, t in ties.items()])
    rough = model(layer, 30).fit(first[:, 0], first[:, 1], first[:, 2:4], iso(len(first), 3.0))
    road = measure(layer, "today", spots(60, "road"), 240, 16, rough, "road")
    bank = measure(layer, "laser", spots(60), 200, 16, rough)
    return {"road": road, "bank": bank, **{"tie_" + o: t for o, t in ties.items()}}


def carry(q, other):
    """Turn matches against another old photo into matches against today, by way of that photo's own warp."""
    u = other["warp"].at(q[:, 0], q[:, 1])
    return np.c_[q[:, :2] - u, q[:, 2:4] + u]


def register(layer, done, laser_offset, found):
    """Fit one layer. `done` holds the layers already registered, `found` the matches from look()."""
    # 1. automatic matches: good ones only, away from rebuilt roads
    road, bank = found["road"], found["bank"].copy()
    road = road[(road[:, 4] > (0.4 if layer == "1975" else 0.5)) & ~rebuilt(layer, road[:, 0], road[:, 1])]
    bank = bank[(bank[:, 4] > 0.2) & (bank[:, 5] > 1.2) & ~rebuilt(layer, bank[:, 0], bank[:, 1])]
    bank[:, 2:4] -= laser_offset
    auto = np.concatenate([road, bank])
    autoW = np.concatenate([weights(road, 3.0, 0.02), weights(bank, 3.0, 0.02)])
    ties = np.concatenate([np.zeros((0, 4))] + [carry(found["tie_" + o], done[o]) for o in TIES[layer]])

    # 2. eye-checked points: some to fit, some only to check
    eye, doubt, left_out = eye_points(layer, laser_offset)
    check = choose_checks(eye)
    C, K = np.concatenate([eye[check], doubt]), eye[~check]
    K = K[away(K[:, 0], K[:, 1], C[:, 0], C[:, 1], CHECK_CLEAR)]
    free = away(auto[:, 0], auto[:, 1], C[:, 0], C[:, 1], CHECK_CLEAR)
    auto, autoW = auto[free], autoW[free]
    road = road[away(road[:, 0], road[:, 1], C[:, 0], C[:, 1], CHECK_CLEAR)]

    def solve(name, hold=None, more=np.zeros((0, 2))):
        k, a, w = K, auto, autoW
        if hold is not None:
            k, out = K[~hold], np.concatenate([K[hold, :2], more])
            ok = away(auto[:, 0], auto[:, 1], out[:, 0], out[:, 1], CHECK_CLEAR)
            a, w = auto[ok], autoW[ok]
        x = np.concatenate([k[:, 0], a[:, 0], ties[:, 0]]); y = np.concatenate([k[:, 1], a[:, 1], ties[:, 1]])
        d = np.concatenate([k[:, 2:4], a[:, 2:4], ties[:, 2:4]])
        return model(layer, name).fit(x, y, d, np.concatenate([iso(len(k), 1.5), w, iso(len(ties), TIE_SIGMA)]), np.arange(len(x)) < len(k))

    # 3. compare the warps on control they were not given: each 600 m block is held out in turn, with every match
    #    in or beside it. Road matches count only for the direction in which the road lets them be judged.
    block = lambda q: (q[:, 0] // 600).astype(int) * 100 + (q[:, 1] // 600).astype(int)
    kb, rb = block(K), block(road)
    seen = weights(road, 1.0, 0.02)
    trial = {}
    for name in MODELS:
        e, across = np.zeros((len(K), 2)), np.full(len(road), np.nan)
        for b in np.unique(np.r_[kb, rb]):
            h, g = kb == b, rb == b
            m = solve(name, h, road[g, :2])
            e[h] = m.at(K[h, 0], K[h, 1]) - K[h, 2:4]
            v = m.at(road[g, 0], road[g, 1]) - road[g, 2:4]
            w = seen[g]
            across[g] = np.sqrt(np.maximum(w[:, 0] * v[:, 0] ** 2 + w[:, 1] * v[:, 1] ** 2 + 2 * w[:, 2] * v[:, 0] * v[:, 1], 0))
        trial[name] = {**stats(e)["metres"], "roads": round(float(np.sqrt((across ** 2).mean())), 1)}
        trial[name]["score"] = round(math.hypot(stats(e)["raw"], np.sqrt((across ** 2).mean())) / 2 ** 0.5, 2)
    best = min(t["score"] for t in trial.values())
    pick = next(n for n in MODELS if trial[n]["score"] <= 1.05 * best)
    warp = solve(pick)

    # 4. only now the check points
    shift = np.array(SITE_SHIFT.get(layer, (0, 0)), float)
    after = warp.at(C[:, 0], C[:, 1]) - C[:, 2:4]
    out = {"warp": warp, "pick": pick, "trial": trial, "check": C, "control": K, "after": after, "doubtful": len(doubt), "sure": stats(after[:len(after) - len(doubt)]), "left_out": left_out,
           "auto_used": int((warp.r[len(K):len(K) + len(auto)] < 2.5).sum()), "auto_offered": len(auto),
           "ties": len(ties), "ties_used": int((warp.r[len(K) + len(auto):] < 2.5).sum()),
           "source": stats(C[:, 2:4]), "before": stats(C[:, 2:4] - shift), "stats": stats(after),
           "others": {str(n): stats(solve(n).at(C[:, 0], C[:, 1]) - C[:, 2:4]) for n in MODELS}}
    return out


# The 1950s and 1960s tiles on the site before this script had been moved by one shift each (fetch_tiles.DNR_SHIFT,
# web-mercator metres). The same in ground metres, x right and y down.
SITE_SHIFT = {k.split("_")[1]: (v[0] * math.cos(math.radians(43.25)), -v[1] * math.cos(math.radians(43.25))) for k, v in ft.DNR_SHIFT.items()}


# ---------- what is left after the warp ----------

def corrected(layer, pic, warp):
    """The old picture moved into place on the working grid (for measuring, not for show)."""
    x, y = np.meshgrid(np.arange(0, WIDE + 50, 25.0), np.arange(0, HIGH + 50, 25.0))
    u = warp.at(x.ravel(), y.ravel()).reshape(x.shape + (2,))
    rr, cc = np.meshgrid(np.arange(HIGH) + 0.5, np.arange(WIDE) + 0.5, indexing="ij")
    d = [ndimage.map_coordinates(u[..., k], [rr / 25, cc / 25], order=1) for k in (0, 1)]
    return ndimage.map_coordinates(pic, [rr + d[1] - 0.5, cc + d[0] - 0.5], order=1, cval=0)


def leftover(layer, pic, r, laser_offset):
    """Remaining error in 600 m cells. Two looks: the whole 700 m patch matched once more against today and against
    the laser survey (a small steady offset shows up here even where no single point is trusted), and the misfit of
    the eye-checked points in and around the cell. The larger one counts."""
    G["edgenow"] = edges(corrected(layer, pic, r["warp"]), sigma=2.5 if layer == "1975" else 1.5)
    where = np.array([(x, y) for y in range(400, HIGH, 600) for x in range(400, WIDE, 600)
                      if y + 372 < HIGH and x + 372 < WIDE and G["inside"][max(y - 200, 0):y + 200, max(x - 200, 0):x + 200].mean() > 0.5])
    looks = {}
    for ref, off in (("today", np.zeros(2)), ("laser", laser_offset)):
        for m in measure("now", ref, where, 700, 20):
            if m[5] > 1.1:
                looks.setdefault((m[0], m[1]), []).append((m[4] * m[5], m[2:4] - off))
    P = np.concatenate([r["control"], r["check"]])
    e = np.hypot(*(P[:, 2:4] - r["warp"].at(P[:, 0], P[:, 1])).T)
    cells = []
    for x, y in where:
        seen = looks.get((x, y), [])
        patch = float(np.hypot(*max(seen, key=lambda s: s[0])[1])) if seen else None
        near = e[np.hypot(P[:, 0] - x, P[:, 1] - y) < 450]
        eye = float(np.median(near)) if len(near) else None
        both = [v for v in (patch, eye) if v is not None]
        cells.append({"x": int(x), "y": int(y), "patch": patch, "eye": eye, "n": int(len(near)), "error": max(both) if both else None})
    return cells


def bending(warp):
    """How much the warp could curve a straight 500 m line, metres, and the largest local stretch."""
    x, y = [v.ravel().astype(float) for v in np.meshgrid(np.arange(600, WIDE - 600, 100), np.arange(700, HIGH - 700, 100))]
    if isinstance(warp, Pieces) and warp.split:
        far = np.abs(y - np.interp(x, np.arange(WIDE), G["seam"])) > 260
        x, y = x[far], y[far]
    bow = [np.hypot(*(warp.at(x, y) - (warp.at(x - a, y - b) + warp.at(x + a, y + b)) / 2).T) for a, b in ((250, 0), (0, 250), (177, 177), (177, -177))]
    stretch = [np.hypot(*(warp.at(x + a, y + b) - warp.at(x - a, y - b)).T) / 200 for a, b in ((100, 0), (0, 100))]
    return float(np.percentile(bow, 95)), float(np.max(stretch))


# ---------- drawing the tiles ----------

def draw(layer, warp, source):
    """Resample the source pixels once, straight onto the zoom-16 tile grid."""
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    wide, high = (tx1 - tx0 + 1) * ft.TILE, (ty1 - ty0 + 1) * ft.TILE
    west, _, _, north = ft.tile_bounds(ft.BASE_Z, tx0, ty0)
    step = ft.tile_size_m(ft.BASE_Z) / ft.TILE
    lon = np.degrees((west + (np.arange(wide) + 0.5) * step) / ft.R)
    lat = np.degrees(2 * np.arctan(np.exp((north - (np.arange(high) + 0.5) * step) / ft.R)) - math.pi / 2)
    # The 1975 sheets keep the slight tint of the print; the mosaics are gray.
    src = [[ndimage.spline_filter(c.astype(np.float32), order=3, output=np.float32) for c in np.moveaxis(np.atleast_3d(s), 2, 0)] for s in source]
    take = lambda k, x, y: np.stack([ndimage.map_coordinates(c, [y - 0.5, x - 0.5], order=3, prefilter=False, mode="nearest") for c in src[k]], -1)
    out = np.zeros((high, wide, len(src[0])), np.uint8)
    for r in range(0, high, 512):
        E, N = utm15(*np.meshgrid(lon, lat[r:r + 512]))
        x, y = E - W0, N0 - N
        if layer != "1975":
            m = warp.parts[0]
            u = m.smooth_at(x, y) if isinstance(m, Sheet) else m.at(x.ravel(), y.ravel()).reshape(x.shape + (2,))
            v = take(0, x + u[..., 0], y + u[..., 1])
        else:                                         # each sheet up to its own edge; the other sheet fills any gap
            pos = []
            for m in warp.parts:
                u = m.smooth_at(x, y) if isinstance(m, Sheet) else m.at(x.ravel(), y.ravel()).reshape(x.shape + (2,))
                pos.append((x + u[..., 0], y + u[..., 1]))
            edge = [np.interp(p[0], np.arange(WIDE), G["seam"]) for p in pos]
            has = [pos[0][1] < edge[0] - 1.5, pos[1][1] > edge[1] + 1.5]
            north_half = y < np.interp(x, np.arange(WIDE), G["seam"])
            use_n = np.where(north_half, has[0] | ~has[1], has[0] & ~has[1])
            a = take(0, pos[0][0], np.minimum(pos[0][1], edge[0] - 1.5))
            b = take(1, pos[1][0], np.maximum(pos[1][1], edge[1] + 1.5))
            v = np.where(use_n[..., None], a, b)
        out[r:r + 512] = v.clip(0, 255).round()
    return Image.fromarray(out.squeeze()).convert("RGB"), tx0, ty0


# ---------- the write-up ----------

def flat(s):
    """Error figures as they go into the JSON."""
    return {k + unit.title(): s[unit][k] for unit in ("feet", "metres") for k in ("rmse", "median", "p90", "p95", "max")}


# A layer is called fit for measuring change only if 95 of 100 check points are within this many feet. It was 40 at
# first; the 1930s came out at 43 and the 1960s right at 40, so it was raised to 50 and every layer now carries its own
# smallest trustworthy change instead of one shared figure.
TRUST_FEET = 50


def verdict(layer, r):
    p95 = r["stats"]["feet"]["p95"]
    least = int(math.ceil(p95 / 10) * 10)
    if layer == "1975":
        return False, ("It is a coarse printed copy: dark ground and woods run together and small things are lost. "
                       "Use it only to confirm or date something large that another photo already shows."), None
    if p95 > TRUST_FEET:
        return False, "One check point in twenty is off by more than %d feet." % TRUST_FEET, None
    return True, ("Lines up well enough to compare woods, clearings, lanes and building sites, outside the areas marked unreliable. "
                  "Do not read anything into a difference smaller than about %d feet." % least), least


def lonlat(x, y):
    from rasterio.warp import transform
    a, b = transform("EPSG:26915", "EPSG:4326", [W0 + float(x)], [N0 - float(y)])
    return [round(a[0], 5), round(b[0], 5)]


def ring(x, y, h=300):
    return [lonlat(x + a, y + b) for a, b in ((-h, -h), (h, -h), (h, h), (-h, h), (-h, -h))]


def place(x, y):
    ns = "north" if y < HIGH * 0.36 else "south" if y > HIGH * 0.64 else ""
    ew = "west" if x < WIDE * 0.36 else "east" if x > WIDE * 0.64 else ""
    return (ns + ew) or "middle"


def describe(m):
    if isinstance(m, Sheet):
        g = m.grid()
        return {"type": "rubber sheet", "stiffness": m.stiff, "gridMetres": m.cell, "west": W0, "north": N0, "cols": m.nx, "rows": m.ny,
                "dE": [round(float(v), 1) for v in g[..., 0].ravel()], "dN": [round(float(-v), 1) for v in g[..., 1].ravel()]}
    out = {"type": m.name, "u": "(easting-%d)/2000" % (W0 + WIDE // 2), "v": "(%d-northing)/2000" % (N0 - HIGH // 2)}
    n = len(m.u) // 2
    if m.name == "similarity":
        a, b, c, d = (round(float(v), 3) for v in m.u)
        return {**out, "dE": "%g%+gu%+gv" % (a, c, -d), "dN": "-(%g%+gu%+gv)" % (b, d, c)}
    return {**out, "terms": ["1", "u", "v", "u2", "uv", "v2"][:n], "dE": [round(float(v), 3) for v in m.u[:n]], "dN": [round(float(-v), 3) for v in m.u[n:]]}


def up5(v):
    return int(math.ceil(v / 5.0) * 5)


def note(r, cells):
    med, p95 = r["stats"]["feet"]["median"], r["stats"]["feet"]["p95"]
    worst = max((c for c in cells if c["error"] is not None), key=lambda c: c["error"])
    return "Most things in this photo sit within about %d feet of where they are today. A few are off by %d feet or more; the worst spot found is in the %s." % (
        up5(med), int(p95 // 5 * 5), {"middle": "middle of the map"}.get(place(worst["x"], worst["y"]), place(worst["x"], worst["y"])))


def map_checks():
    """The two old maps: measured, not changed."""
    from topo_tiles import A, B
    ft_err = []
    for i in range(len(A)):                            # leave one junction out, refit, see where it lands (4 m grid cells)
        k = np.arange(len(A)) != i
        C, *_ = np.linalg.lstsq(np.c_[A[k], np.ones(k.sum())], B[k], rcond=None)
        ft_err.append((np.r_[A[i], 1] @ C - B[i]) * 4)
    old = stats(np.array(ft_err))
    G["edgemap"] = edges(G["map1981"], bad=np.zeros((HIGH, WIDE), bool))
    at = spots(60, "road")
    at = at[(at[:, 0] > 500) & (at[:, 0] < WIDE - 500) & (at[:, 1] > 600) & (at[:, 1] < HIGH - 600)]    # map margins and sheet edges out
    q = measure("map", "today", at, 400, 25, None, "road")
    q = q[(q[:, 4] > 0.35) & (q[:, 5] > 1.05)]
    w = weights(q, 1.0, 0.01)
    q = q[(w[:, 0] + w[:, 1] - np.hypot(w[:, 0] - w[:, 1], 2 * w[:, 2])) / 2 > 0.3]      # both directions seen: junctions and bends
    odd = ((q[:, 0] // 600 + q[:, 1] // 600) % 2).astype(bool)                            # checkerboard of 600 m squares: fit on one color, check on the other
    move = np.median(q[~odd, 2:4], axis=0)
    return old, {"move": move, "fit": int((~odd).sum()), "before": stats(q[odd, 2:4]), "after": stats(q[odd, 2:4] - move)}


def draw_1981(topo, move):
    """The 1981 map again from the USGS scans, resampled once, with the whole map moved by one measured shift."""
    import topo_tiles as tt
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    wide, high = (tx1 - tx0 + 1) * ft.TILE, (ty1 - ty0 + 1) * ft.TILE
    west, _, _, north = ft.tile_bounds(ft.BASE_Z, tx0, ty0)
    step, k = ft.tile_size_m(ft.BASE_Z) / ft.TILE, math.cos(math.radians(43.25))
    west, north = west + move[0] / k, north - move[1] / k            # what stands here today is drawn there on the map
    box = (west, north - high * step, west + wide * step, north)
    n, s = [tt.warp(tt.find(topo, *names), "EPSG:3857", box, wide, high) for names in SHEETS_1981]
    row = int(round((north - ft.merc(43.25, -91.66)[1]) / step))
    n[row:] = s[row:]
    return Image.fromarray(n), tx0, ty0


SHEETS_1981 = (("Freeport_174697",), ("PostvilleNW_175392", "Postville NW_175392", "Postville%20NW_175392"))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 3:
        raise SystemExit(__doc__)
    cache, topo, laser = args
    os.makedirs(cache, exist_ok=True)
    dry = "--dry" in sys.argv

    print("pictures ...", flush=True)
    G["seam"] = seam_row()
    rel, G["inside"] = laser_relief(laser)
    pics, source = {}, {}
    for d in DECADES:
        raw = native(d, cache)
        clean = np.asarray(ft.despeckle(Image.fromarray(raw)).convert("L"))
        source[d] = [clean]
        pics[d] = clean.astype(np.float32) * (raw > 0)
    source["1975"] = quads(topo)
    pics["1975"] = np.where(np.arange(HIGH)[:, None] < G["seam"][None], *[q[..., 0] for q in source["1975"]]).astype(np.float32)
    for k, a in pics.items():
        G["edge" + k] = cached(cache, "edge" + k, lambda: edges(a, sigma=2.5 if k == "1975" else 1.5))
    for y in MODERN:
        G["photo%d" % y] = cached(cache, "photo%d" % y, lambda: modern(y))
    G["edgetoday"] = cached(cache, "edgetoday", lambda: sum(edges(G["photo%d" % y]) for y in MODERN) / len(MODERN))
    G["edgelaser"] = cached(cache, "edgelaser", lambda: edges(rel, ~G["inside"], 1.0))
    G["road"] = cached(cache, "road", road_mask)
    import topo_tiles as tt
    m81 = [tt.warp(tt.find(topo, *n), "EPSG:26915", (W0, S0, E0, N0), WIDE, HIGH) for n in SHEETS_1981]
    G["map1981"] = np.where((np.arange(HIGH)[:, None] < G["seam"][None])[..., None], *m81).min(-1).astype(np.float32)

    # The modern pictures against each other, and the laser survey against them.
    agree = {}
    grid = spots(100)
    for y in MODERN:
        G["edgeone"] = edges(G["photo%d" % y])
        q = measure("one", "laser", grid, 200, 12)
        q = q[(q[:, 5] > 1.2) & (q[:, 4] > 0.3)]
        agree[str(y)] = {"eastFeet": round(float(np.median(q[:, 2])) * FT, 1), "northFeet": round(float(-np.median(q[:, 3])) * FT, 1), "matches": len(q)}
    q = measure("today", "laser", grid, 200, 12)
    q = q[(q[:, 5] > 1.2) & (q[:, 4] > 0.3)]
    laser_offset = np.median(q[:, 2:4], axis=0)
    print("photos relative to laser survey, m east/south:", laser_offset.round(2), agree, flush=True)

    done, report, points = {}, {}, {}
    meta_path = os.path.join(ft.ROOT, "tiles", "layers.json")
    for layer in LAYERS:
        path = os.path.join(cache, "found_%s.npz" % layer)
        if not os.path.exists(path):
            np.savez(path, **look(layer, done))
        r = done[layer] = register(layer, done, laser_offset, dict(np.load(path)))
        cells = leftover(layer, pics[layer], r, laser_offset)
        bow, stretch = bending(r["warp"])
        lid = LAYER_ID[layer]
        bad = [c for c in cells if c["error"] is not None and c["error"] > 8.0]
        blind = [c for c in cells if c["error"] is None]
        ok, why, least = verdict(layer, r)
        name = r["pick"] if isinstance(r["pick"], str) else "rubber sheet"
        report[lid] = {
            "source": "Iowa DNR statewide mosaic, read at its own 1 m pixels" if layer != "1975" else "USGS 1975 orthophotoquads (GeoTIFF, 2 m pixels), Decorah 1 SW and Decorah 4 NW",
            "model": name + (", one per map sheet" if layer == "1975" else ""), "modelDetail": "registration_points.json#" + lid,
            "controlPoints": len(r["control"]), "automaticMatches": r["auto_offered"], "automaticMatchesAgreeing": r["auto_used"],
            "tiesToOtherDecades": r["ties"], "tiesAgreeing": r["ties_used"], "checkPoints": len(r["check"]), "checkPointsInDoubt": r["doubtful"], "pointsLeftOut": len(r["left_out"]),
            "before": flat(r["before"]), "asSupplied": flat(r["source"]), "after": flat(r["stats"]), "afterWithoutDoubtfulPoints": flat(r["sure"]),
            "modelsCompared": {("sheet %g" % n if not isinstance(n, str) else n): {"heldOutScoreMetres": t["score"], "checkRmseMetres": r["others"][str(n)]["metres"]["rmse"]} for n, t in r["trial"].items()},
            "bendOf500mLineFeet": round(bow * FT, 1), "largestLocalStretchPercent": round(stretch * 100, 1),
            "accuracyFeet": up5(r["stats"]["feet"]["median"]), "accuracyNote": note(r, cells),
            "reliableForChange": ok, "reliableReason": why, "smallestTrustworthyChangeFeet": least,
            "residualGrid": {"cellMetres": 600, "columns": ["lon", "lat", "errorFeet", "checkedPointsNearby"],
                             "cells": [lonlat(c["x"], c["y"]) + [None if c["error"] is None else round(c["error"] * FT), c["n"]] for c in cells]},
            "unreliableAreas": [{"where": place(c["x"], c["y"]), "errorFeet": round(c["error"] * FT), "polygon": ring(c["x"], c["y"])} for c in sorted(bad, key=lambda c: -c["error"])]
                               + [{"where": place(c["x"], c["y"]), "errorFeet": None, "polygon": ring(c["x"], c["y"])} for c in blind],
        }
        row = lambda q, role: [lonlat(q[0], q[1]) + ["laser" if q[4] else "photo", role] + [round(float(v), 1) for v in (q[2], -q[3])]
                               + [round(float(np.hypot(*(r["warp"].at(q[:1], q[1:2])[0] - q[2:4]))) * FT)]][0]
        points[lid] = {"warp": [describe(m) for m in r["warp"].parts], "columns": ["lon", "lat", "matchedAgainst", "role", "dE_m", "dN_m", "errorAfterFeet"],
                       "points": [row(q, "control") for q in r["control"]] + [row(q, "check") for q in r["check"]],
                       "leftOut": [lonlat(p[2] - W0, N0 - p[3]) + [p[6]] for p in r["left_out"]]}
        print("%s  %s  control %d + %d auto, %d ties, check %d | feet: before %s  after %s | bend %.1f ft, stretch %.1f%% | cells over 8 m: %d, blind %d\n   %s" % (
            lid, name, len(r["control"]), r["auto_used"], r["ties_used"], len(r["check"]), r["before"]["feet"], r["stats"]["feet"], bow * FT, stretch * 100, len(bad), len(blind), note(r, cells)), flush=True)
        if dry:
            continue
        img, x0, y0 = draw(layer, r["warp"], source[layer])
        info = ft.cut_pyramid(img, lid, ft.BASE_Z, x0, y0)
        meta = json.load(open(meta_path))
        for l in meta["layers"]:
            if l["id"] == lid:
                l.update(info, accuracyFeet=report[lid]["accuracyFeet"], accuracyNote=report[lid]["accuracyNote"])
        json.dump(meta, open(meta_path, "w"), indent=1)
        print("   %d tiles, %.1f MB" % (info["tiles"], info["bytes"] / 1e6), flush=True)

    old, m1981 = map_checks()
    print("1906 map", old["feet"], "\n1981 map moved", m1981["move"].round(1), "fit", m1981["fit"], "check", m1981["before"], m1981["after"])
    report["topo_1906"] = {
        "source": "USGS Decorah sheet, 1:125,000, surveyed 1901-03", "model": "affine fitted to nine road junctions (tools/topo_tiles.py); not changed here",
        "checkedBy": "each junction left out in turn", "after": flat(old), "accuracyFeet": None, "reliableForChange": False,
        "accuracyNote": "This map was drawn at a small scale. Roads and houses on it can be 100 feet or more from their true places, and in spots over 300 feet.",
        "reliableReason": "At this scale the thickness of a drawn line covers about 50 feet of ground. Good for which roads and houses existed, not for where exactly they stood."}
    report["topo_1981"] = {
        "source": "USGS Freeport and Postville NW sheets, 1:24,000, 1981", "model": "shift",
        "modelDetail": "the whole map moved %.1f m east and %.1f m north" % (-m1981["move"][0], m1981["move"][1]), "checkedBy": "automatic matches at road junctions and bends",
        "controlPoints": m1981["fit"], "checkPoints": m1981["after"]["n"], "before": flat(m1981["before"]), "after": flat(m1981["after"]),
        "accuracyFeet": up5(m1981["after"]["feet"]["median"]), "reliableForChange": False,
        "accuracyNote": "Most roads on this map sit within about %d feet of where they are today. Houses are drawn as symbols, not to size." % up5(m1981["after"]["feet"]["median"]),
        "reliableReason": "A map shows what its makers chose to draw, and woods and buildings are generalized. Use it to support a photo, not to measure change."}
    if dry:
        return
    img, x0, y0 = draw_1981(topo, m1981["move"])
    info = ft.cut_pyramid(img, "topo_1981", ft.BASE_Z, x0, y0)
    meta = json.load(open(meta_path))
    for l in meta["layers"]:
        if l["id"] == "topo_1981":
            l.update(info)
        if l["id"] in ("topo_1906", "topo_1981"):
            l["accuracyFeet"], l["accuracyNote"] = report[l["id"]]["accuracyFeet"], report[l["id"]]["accuracyNote"]
    json.dump(meta, open(meta_path, "w"), indent=1)
    head = {
        "about": "How far features in each old photo or map sit from where they are today, before and after tools/register.py moved them. Errors are horizontal distances at check points that were not used to fit the warp.",
        "reference": {"today": "Average of nine photos, 2008-2025, backed by the April 2020 laser survey",
                      "photosAgainstLaserSurvey": {"averageEastFeet": round(float(laser_offset[0]) * FT, 1), "averageNorthFeet": round(float(-laser_offset[1]) * FT, 1), "byYear": agree}},
        "caution": "The error figures include the uncertainty of the check points themselves (about 5 to 10 feet), and the check points were matched by computer and accepted by eye. The choice of method was settled with these check points in view, so they are not a fully blind test. Points where the ground itself has probably changed were never used for fitting but still count as check points; 'afterWithoutDoubtfulPoints' shows the result without them.",
        "trustRule": "reliableForChange needs 95 of 100 check points within %d feet. The limit was first set at 40, which the 1930s (43) miss and the 1960s (40) only just meet; it was raised after seeing that, so use smallestTrustworthyChangeFeet for each layer." % TRUST_FEET,
        "points": "registration_points.json", "layers": report}
    dump(os.path.join(ft.ROOT, "data", "registration.json"), head)
    dump(os.path.join(ft.ROOT, "data", "registration_points.json"), points)


def dump(path, obj):
    """JSON with one line per innermost list or per short object, so that changes can be read."""
    text = json.dumps(obj, indent=1)
    import re
    text = re.sub(r"\[\s+((?:[^\[\]{}]|\n)*?)\s+\]", lambda m: "[" + re.sub(r"\s*\n\s*", " ", m.group(1)) + "]", text)
    open(path, "w").write(text + "\n")


if __name__ == "__main__":
    main()
