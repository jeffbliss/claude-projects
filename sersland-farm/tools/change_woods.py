"""Finds woods in one photo layer, for tools/change.py. Needs numpy, scipy, scikit-learn and Pillow.

Every date is sorted on one grid, 1152 x 1664 cells of about 11.4 feet, lined up with the map tiles. A cell is never judged by its own
brightness: the photos differ in film, season, crops and exposure, even from one flight strip to the next.

1. features()  measures each cell's surroundings (20 to 100 feet): tone, roughness at several sizes relative to that tone, dark specks (tree
               shadows), whether the pattern runs in rows (crops) or in every direction (trees), and, in color photos, color and infrared.
2. learn()     a boosted-tree classifier learns woods and open ground for that one photo. Its first teacher is the laser survey of 2020 (trees over
               13 feet). Woods have changed since the old photos, so it then drops every cell where photo and laser survey clearly disagree and
               learns again. Each cell is judged by a classifier that never saw that quarter of the map.
3. refine()    draws the edge. Around each cell it compares tone and roughness with the nearest sure woods and the nearest sure open ground, within
               a few hundred feet, so a dark flight strip is compared with itself.
4. correct()   sets each photo's cut-off so that, along the edges of woods, it calls as many spots woods as an eye does (CUTOFF in change.py),
               and puts right the places found plainly wrong by eye (tools/change_corrections.json).
"""
import json, math, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ni
import fetch_tiles as ft
import lidar_tiles as lt

TX, TY, NX, NY = 16076, 24012, 9, 13            # whole zoom-16 tiles, as in tiles/layers.json
PER = 128                                       # cells per tile
W, H = NX * PER, NY * PER
WEST, SOUTH, _, _ = ft.tile_bounds(ft.BASE_Z, TX, TY + NY - 1)
_, _, EAST, NORTH = ft.tile_bounds(ft.BASE_Z, TX + NX - 1, TY)
CELL = (EAST - WEST) / W * math.cos(math.radians(43.2512))      # meters on the ground
FEET = CELL * 3.28084
ACRE = CELL ** 2 / 4046.8564
G = ni.gaussian_filter


def lonlat(n=1):
    """Longitude and latitude of the cell centers, or of n x n points in each cell."""
    x = WEST + (EAST - WEST) * (np.arange(W * n) + .5) / (W * n)
    y = NORTH - (NORTH - SOUTH) * (np.arange(H * n) + .5) / (H * n)
    return np.meshgrid(np.degrees(x / ft.R), np.degrees(2 * np.arctan(np.exp(y / ft.R)) - math.pi / 2))


def draw(rings, cells=False, scale=4):
    """The cells more than half covered by any of the rings (lon, lat, or grid cells)."""
    m = Image.new("L", (W * scale, H * scale), 0)
    d = ImageDraw.Draw(m)
    for ring in rings:
        pts = ring if cells else [((ft.merc(y, x)[0] - WEST) / (EAST - WEST) * W, (NORTH - ft.merc(y, x)[1]) / (NORTH - SOUTH) * H) for x, y in ring]
        d.polygon([(a * scale - .5, b * scale - .5) for a, b in pts], fill=1)
    return np.asarray(m).reshape(H, scale, W, scale).mean((1, 3)) > .5


def stitch(layer):
    """The layer's tiles as one picture, four pixels to a cell."""
    im = Image.new("RGB", (NX * ft.TILE, NY * ft.TILE))
    for x in range(NX):
        for y in range(NY):
            im.paste(Image.open(os.path.join(ft.ROOT, "tiles", layer, str(ft.BASE_Z), str(TX + x), "%d.webp" % (TY + y))).convert("RGB"), (x * ft.TILE, y * ft.TILE))
    return np.asarray(im).astype(np.float32)


def down(a):
    return a.reshape(H, 4, W, 4).mean((1, 3))


def tree_cover(geotree):
    """Share of each cell under trees (or anything else) over 4 m tall in the laser survey of April 2020."""
    z = np.load(geotree)
    tall = ni.maximum_filter(np.nan_to_num(z["dsm"] - z["dem"]), 3).astype(np.float32)
    e, n = lt.utm15(*lonlat(4))
    return (lt.sample(tall, float(z["gx"]), float(z["gy"]), e, n) > 4).astype(np.float32).reshape(H, 4, W, 4).mean((1, 3))


def features(rgb, infrared=None):
    g = rgb.mean(-1)
    mid = down(G(g, 6))
    out = [down(g), down(G(g, 3)), mid, down(G(g, 14))]
    base = G(g, 8) + 12
    last = g
    for s in (1, 2, 4):
        now = G(g, s)
        band = (last - now) / base
        last = now
        out += [np.sqrt(down(G(band * band, w))) for w in (6, 14)]
    half = g[::2, ::2]
    lo, hi = (down(G(ni.percentile_filter(half, p, 9).repeat(2, 0).repeat(2, 1), 4)) for p in (10, 90))
    out += [lo, hi, (hi - lo) / (mid + 12)]
    gy, gx = np.gradient(G(g, 1.2) / base)
    for w in (8, 16):
        a, b, c = (down(G(q, w)) for q in (gx * gx, gy * gy, gx * gy))
        out += [np.sqrt((a - b) ** 2 + 4 * c * c) / (a + b + 1e-9), np.log(a + b + 1e-7)]
    around = ni.zoom(ni.median_filter(down(g)[::8, ::8], 15), 8, order=1)
    out += [mid / (around + 10), around]
    if np.abs(rgb[..., 0] - rgb[..., 2]).mean() > 1:            # a color photo
        total = rgb.sum(-1) + 1
        for i in range(3):
            out += [down(G(rgb[..., i] / total, 3)), down(G(rgb[..., i] / total, 10))]
    if infrared is not None:
        green = (infrared[..., 0] - infrared[..., 1]) / (infrared[..., 0] + infrared[..., 1] + 1)
        out += [down(G(green, 3)), down(G(green, 10)), down(G(infrared[..., 0], 3))]
    return np.stack(out, -1).astype(np.float32)


def learn(f, cover, rounds=3):
    """Chance of woods in every cell."""
    from sklearn.ensemble import HistGradientBoostingClassifier
    f = f.reshape(H * W, -1)
    near = G(cover, 2)
    sure, woods = (np.abs(near - .5) > .25).ravel(), (near > .5).ravel()
    row, col = np.mgrid[:H, :W]
    fold = ((row // 208 * 3 + col // 192 * 5) % 4).ravel()
    use, rng, p = sure, np.random.default_rng(1), np.zeros(H * W, np.float32)
    for _ in range(rounds):
        for k in range(4):
            pick = np.flatnonzero(use & (fold != k))
            pick = rng.choice(pick, min(150000, len(pick)), replace=False)
            m = HistGradientBoostingClassifier(max_iter=120, max_leaf_nodes=15, learning_rate=.08, l2_regularization=5, class_weight="balanced", min_samples_leaf=200, random_state=1)
            p[fold == k] = m.fit(f[pick], woods[pick]).predict_proba(f[fold == k])[:, 1]
        smooth = G(p.reshape(H, W), 3).ravel()
        use = sure & ~((smooth > .6) & ~woods) & ~((smooth < .4) & woods)
    return p.reshape(H, W)


def refine(p, rgb):
    p = G(p, 1.5)
    g = rgb.mean(-1)
    band = (G(g, .7) - G(g, 3)) / (G(g, 8) + 12)
    f = np.stack([down(G(g, 2)), 20 * np.log(np.sqrt(down(G(band * band, 4))) + .01), down(ni.minimum_filter(G(g, 1), 7))], -1)
    woods, bare = ni.binary_erosion(p > .9, iterations=4), ni.binary_erosion(p < .1, iterations=4)

    def nearby(m):                              # average of f over the cells in m, those within a few hundred feet counting most
        weigh = lambda a: G(a.astype(np.float32), 22) + .02 * G(a.astype(np.float32), 90)
        tiny = 1e-6 * m.mean()
        return np.stack([(weigh(f[..., i] * m) + tiny * f[m][:, i].mean()) / (weigh(m) + tiny) for i in range(3)], -1)
    mw, mb = nearby(woods), nearby(bare)
    spread = np.linalg.inv(np.cov(np.where(woods[..., None], f - mw, f - mb)[woods | bare].T) + np.eye(3) * 4)
    far = lambda m: np.einsum("...i,ij,...j", f - m, spread, f - m)
    local = np.clip(.5 * (far(mb) - far(mw)), -6, 6)
    prior = np.clip(np.log((p + .02) / (1.02 - p)), -4, 4)
    return G(1 / (1 + np.exp(-(.8 * local + .3 * prior))), 1.6).astype(np.float32)


def correct(chance, layer, cutoff):
    """Moves the photo's own cut-off to one half and puts in the hand corrections. Also gives the cells those cover."""
    c = np.clip(chance, .001, .999)
    chance = 1 / (1 + (1 - c) / c * cutoff / (1 - cutoff))
    todo = json.load(open(os.path.join(ft.ROOT, "tools", "change_corrections.json"))).get(layer, {})
    touched = np.zeros((H, W), bool)
    for kind, value in (("open", .03), ("woods", .97)):
        m = draw(todo.get(kind, []), cells=True)
        chance[m] = value
        touched |= m
    return chance, touched
