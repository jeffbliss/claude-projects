#!/usr/bin/env python3
"""Pull the farm trail out straight: the pictures, numbers and printable PDF behind ribbon.html.

Distance along the GPS track runs left to right. At each step a line is laid across the trail and
the 2023 photo is read along it, so the trail runs through the middle of a straight band. Ground
and tree heights come from the April 2020 laser survey, read along the same track.

Usage:  python3 tools/build_ribbon.py CACHE_DIR [--no-photos]
        CACHE_DIR holds geotree.npz, written by lidar_tiles.py
Needs numpy, scipy and Pillow, and Node with Playwright for the PDF.
ribbon/ribbon.js, which draws the page from these, is written by hand.
Writes ribbon/strip_NN.webp, ribbon/ribbon.json and ribbon/sersland-farm-trail-ribbon.pdf
"""
import base64, glob, io, json, math, os, re, subprocess, sys, tempfile, textwrap
import numpy as np
from scipy import ndimage
from PIL import Image
import fetch_tiles as ft
from lidar_tiles import sample, utm15

OUT = os.path.join(ft.ROOT, "ribbon")
MILE, FT = 1609.344, 3.28084
HALF = 65.0            # ground shown on each side of the trail, metres
PX = 0.3               # metres per picture pixel
PAGE = MILE / 2        # ground on one strip
FLAP = PAGE * 0.025     # extra ground at the right end of each strip, for the page overlap
STEP = 4.0             # metres between samples in ribbon.json
PAPER = (247, 244, 236)
WINDS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]


def smooth(a, metres):
    return ndimage.gaussian_filter1d(a, metres, mode="nearest")


def read_track():
    """The GPS track in UTM metres, one point per metre driven."""
    gpx = open(os.path.join(ft.ROOT, "sersland-farm.gpx")).read()
    pts = np.array([(float(b), float(a)) for a, b in re.findall(r'<trkpt lat="([^"]+)" lon="([^"]+)"', gpx)])
    x, y = utm15(pts[:, 0], pts[:, 1])
    s = np.r_[0, np.hypot(np.diff(x), np.diff(y)).cumsum()]
    q = np.arange(0, s[-1], 1.0)
    return np.interp(q, s, x), np.interp(q, s, y), s[-1]


def bearings(cx, cy, radius=95.0, step=5, states=120, jump=9.0):
    """Direction the page runs at each metre (radians, anticlockwise from east), and where it is cut.

    The band folds over itself if the direction turns faster than the band is wide. So the direction
    follows the trail but may only turn gently; where the trail doubles back too sharply for that,
    the band is cut and starts again in the new direction. The best mix is found by a shortest-path
    search over all directions (Viterbi)."""
    dx, dy = np.gradient(cx), np.gradient(cy)
    want = np.arctan2(smooth(dy, 8), smooth(dx, 8))[::step]
    ang = np.arange(states) * 2 * math.pi / states
    miss = 6 * (1 - np.cos(want[:, None] - ang[None])) ** 1.5
    turn = step / radius / (2 * math.pi / states)          # states the direction may move per step
    every = max(1, int(round(1 / turn)))                   # so it moves one state every so many steps
    cost, back = miss[0].copy(), []
    for i in range(1, len(want)):
        opts = [cost]
        if i % every == 0:
            opts += [np.roll(cost, 1) + .01, np.roll(cost, -1) + .01]
        best = int(cost.argmin())
        opts.append(np.full(states, cost[best] + jump))
        opts = np.array(opts)
        k = opts.argmin(0)
        idx = np.arange(states)
        prev = np.where(k == 0, idx, best)
        if len(opts) == 4:
            prev = np.where(k == 1, (idx - 1) % states, np.where(k == 2, (idx + 1) % states, prev))
        back.append((prev, k == len(opts) - 1))
        cost = opts.min(0) + miss[i]
    j = int(cost.argmin())
    path, cuts = [j], []
    for i in range(len(back) - 1, -1, -1):
        prev, cut = back[i]
        if cut[j]:
            cuts.append((i + 1) * step)
        j = int(prev[j])
        path.append(j)
    path, cuts = ang[path[::-1]], cuts[::-1]
    out = np.zeros(len(cx))
    edges = [0] + cuts + [len(cx)]
    for a, b in zip(edges[:-1], edges[1:]):
        k = np.arange(a // step, max(a // step + 1, -(-b // step)))
        out[a:b] = np.interp(np.arange(a, b), k * step, np.unwrap(path[k]))
        out[a:b] = smooth(out[a:b], 12)
    return out, cuts


def runs(flags):
    """[start, end) of each stretch of equal values."""
    edge = np.flatnonzero(np.r_[True, flags[1:] != flags[:-1], True])
    return [(int(a), int(b)) for a, b in zip(edge[:-1], edge[1:])]


def settle(labels, shortest):
    """Fold stretches shorter than `shortest` into the longer neighbour, shortest first."""
    labels = labels.copy()
    while True:
        r = runs(labels)
        if len(r) < 2:
            return labels
        i = min(range(len(r)), key=lambda k: r[k][1] - r[k][0])
        a, b = r[i]
        if b - a >= shortest:
            return labels
        near = [k for k in (i - 1, i + 1) if 0 <= k < len(r)]
        labels[a:b] = labels[r[max(near, key=lambda k: r[k][1] - r[k][0])][0]]


def climbed(e, least=1.0):
    """Metres climbed at each step, ignoring rises and dips smaller than `least` metres."""
    gain, low, high, up = np.zeros(len(e)), 0, 0, False
    for i in range(1, len(e)):
        if up:
            if e[i] > e[high]:
                high = i
            elif e[high] - e[i] > least:
                gain[low:high + 1] = np.r_[0, np.clip(np.diff(e[low:high + 1]), 0, None)]
                up, low = False, i
        else:
            if e[i] < e[low]:
                low = i
            elif e[i] - e[low] > least:
                up, high = True, i
    if up:
        gain[low:high + 1] = np.r_[0, np.clip(np.diff(e[low:high + 1]), 0, None)]
    return gain


def edge_distance(px, py, ring):
    """Distance from points to a polygon, zero inside it."""
    a, b = ring[:-1], ring[1:]
    d = b - a
    wx, wy = px[:, None] - a[:, 0], py[:, None] - a[:, 1]
    t = np.clip((wx * d[:, 0] + wy * d[:, 1]) / np.maximum((d ** 2).sum(1), 1e-9), 0, 1)
    dist = np.hypot(wx - t * d[:, 0], wy - t * d[:, 1]).min(1)
    cross = (a[:, 1] > py[:, None]) != (b[:, 1] > py[:, None])
    at = a[:, 0] + (py[:, None] - a[:, 1]) * d[:, 0] / np.where(d[:, 1] == 0, 1e-9, d[:, 1])
    inside = (cross & (px[:, None] < at)).sum(1) % 2 == 1
    return np.where(inside, 0, dist)


def sinkholes(x, y, cx, cy, th):
    """Every pass within 30 m of a mapped sinkhole: distance driven, side of the trail, and which one."""
    found = []
    for n, f in enumerate(json.load(open(os.path.join(ft.ROOT, "data", "sinkholes.geojson")))["features"]):
        ring = f["geometry"]["coordinates"][0]
        if f["geometry"]["type"] == "Point":           # a few are mapped only as a spot
            ring = [f["geometry"]["coordinates"]] * 2
        ring = np.array(ring)
        rx, ry = utm15(ring[:, 0], ring[:, 1])
        mx, my = rx.mean(), ry.mean()
        reach = np.hypot(rx - mx, ry - my).max() + 30
        near = np.flatnonzero(np.hypot(x - mx, y - my) < reach)
        if not len(near):
            continue
        d = edge_distance(x[near], y[near], np.stack([rx, ry], 1))
        near = near[d <= 30]
        for part in np.split(near, np.flatnonzero(np.diff(near) > 60) + 1):
            if len(part):
                i = int(part[np.hypot(x[part] - mx, y[part] - my).argmin()])
                v = -(mx - cx[i]) * math.sin(th[i]) + (my - cy[i]) * math.cos(th[i])
                found.append({"s": i, "v": round(float(np.clip(v, -HALF + 6, HALF - 6)), 1), "id": n,
                              "ft": round(float(f["properties"].get("acrossFt") or 0)),
                              "old": bool(f["properties"].get("historic"))})
    return sorted(found, key=lambda h: h["s"])


def repeats(x, y, within=12.0, shortest=80):
    """Stretches that follow ground already driven at least 150 m earlier."""
    first = np.full(len(x), -1)
    for i in range(150, len(x)):
        d = np.hypot(x[:i - 150] - x[i], y[:i - 150] - y[i])
        if len(d) and d.min() <= within:
            first[i] = int(d.argmin())
    again = settle(first >= 0, 40)
    out = []
    for a, b in runs(again):
        if again[a] and b - a >= shortest:
            seen = first[a:b][first[a:b] >= 0]
            out.append({"a": a, "b": b, "first": int(seen[0])})
    return out


def merc_fit(cx, cy):
    """UTM to web mercator: a cubic fitted over the farm, good to well under a pixel."""
    lon0, lat0 = -91.654, 43.254
    lon, lat = np.meshgrid(np.linspace(lon0 - .03, lon0 + .03, 25), np.linspace(lat0 - .03, lat0 + .03, 25))
    e, n = utm15(lon.ravel(), lat.ravel())
    m = np.array([ft.merc(a, b) for a, b in zip(lat.ravel(), lon.ravel())])
    e0, n0 = e.mean(), n.mean()

    def terms(e, n):
        u, v = (e - e0) / 1000, (n - n0) / 1000
        return np.stack([u ** i * v ** j for i in range(4) for j in range(4 - i)], -1)
    k = np.linalg.lstsq(terms(e, n), m, rcond=None)[0]
    print("mercator fit error %.3f m" % np.abs(terms(e, n) @ k - m).max())
    return lambda e, n: np.moveaxis(terms(e, n) @ k, -1, 0)


def photo_at(mx, my, z=18, layer="naip_2023_nc"):
    """Bilinear read of the photo tiles at web-mercator points."""
    s = ft.tile_size_m(z)
    px, py = (mx + ft.ORIGIN) / s * ft.TILE - .5, (ft.ORIGIN - my) / s * ft.TILE - .5
    x0, y0 = int(px.min()) // ft.TILE, int(py.min()) // ft.TILE
    x1, y1 = int(px.max() + 1) // ft.TILE, int(py.max() + 1) // ft.TILE
    im = Image.new("RGB", ((x1 - x0 + 1) * ft.TILE, (y1 - y0 + 1) * ft.TILE), PAPER)
    for i in range(x0, x1 + 1):
        for j in range(y0, y1 + 1):
            p = os.path.join(ft.ROOT, "tiles", layer, str(z), str(i), "%d.webp" % j)
            if os.path.exists(p):
                im.paste(Image.open(p).convert("RGB"), ((i - x0) * ft.TILE, (j - y0) * ft.TILE))
            else:
                print("  no tile", p)
    a = np.asarray(im)
    at = [py - y0 * ft.TILE, px - x0 * ft.TILE]
    return np.stack([ndimage.map_coordinates(a[..., k], at, output=np.float32, order=1, mode="nearest") for k in range(3)], -1)


def photo_strips(track, n):
    cx, cy, th = track["cx"], track["cy"], track["th"]
    to_merc = merc_fit(cx, cy)
    v = (HALF - (np.arange(int(2 * HALF / PX)) + .5) * PX)[:, None]
    speed = np.gradient(cx) * np.cos(th) + np.gradient(cy) * np.sin(th)
    turn = np.gradient(np.unwrap(th))
    for c in track["cuts"]:
        turn[max(0, c - 2):c + 2] = 0
        speed[c - 1:c + 1] = speed[c - 2]
    speed, turn = smooth(speed, 3), smooth(turn, 3)
    for old in glob.glob(os.path.join(OUT, "strip_*")):
        os.remove(old)
    lost = total = 0
    for k in range(n):
        s = k * PAGE + (np.arange(int(round((PAGE + FLAP) / PX))) + .5) * PX
        live = s < len(cx) - 1
        i = np.minimum(s, len(cx) - 1.001)
        X, Y, T = np.interp(i, np.arange(len(cx)), cx), np.interp(i, np.arange(len(cx)), cy), np.interp(i, np.arange(len(cx)), th)
        E, N = X - v * np.sin(T), Y + v * np.cos(T)
        rgb = photo_at(*to_merc(E, N))
        # How fast the ground passes along each row; at or below zero the band would run backwards.
        pace = np.interp(i, np.arange(len(cx)), speed) - v * np.interp(i, np.arange(len(cx)), turn)
        blank = (pace < .15) | ~live
        for c in track["cuts"]:
            blank |= np.abs(s - c) < 1.2
        lost += (blank & live).sum(); total += live.sum() * len(v)
        rgb = 255 * (rgb / 255) ** .82           # a little lighter, so the woods do not print black
        rgb[blank] = PAPER
        Image.fromarray(rgb.clip(0, 255).astype(np.uint8)).save(os.path.join(OUT, "strip_%02d.webp" % (k + 1)), quality=80, method=6)
    print("photo left blank at bends: %.1f%%" % (100 * lost / total))


def survey(cache):
    x, y, length = read_track()
    n = len(x)
    cx, cy = smooth(x, 14), smooth(y, 14)
    th, cuts = bearings(cx, cy)
    saved = np.load(os.path.join(cache, "geotree.npz"))
    dem, dsm, gx, gy = saved["dem"], saved["dsm"], float(saved["gx"]), float(saved["gy"])
    r0, r1 = int(gy - y.max()) - 120, int(gy - y.min()) + 120
    c0, c1 = int(x.min() - gx) - 120, int(x.max() - gx) + 120
    dem, dsm, gx, gy = dem[r0:r1, c0:c1], dsm[r0:r1, c0:c1], gx + c0, gy - r0
    assert not np.isnan(dem).any()
    tall = np.where(np.isnan(dsm), 0, dsm - dem).clip(0, 45)
    disk = np.hypot(*np.mgrid[-4:5, -4:5]) <= 4
    tree = smooth(sample(ndimage.maximum_filter(tall, footprint=disk), gx, gy, x, y), 2)
    cover = sample(ndimage.uniform_filter((tall > 3).astype(np.float32), 25), gx, gy, x, y)
    woods = settle(cover > .5, 50)
    # The recorded path jitters across side slopes, which would add false climbing: take the jitter out first.
    ground = smooth(sample(dem, gx, gy, smooth(x, 6), smooth(y, 6)), 5)
    heading = np.round((90 - np.degrees(th)) / 45).astype(int) % 8
    for a, b in zip([0] + cuts, cuts + [n]):
        heading[a:b] = settle(heading[a:b], 90)
    side = -(x - cx) * np.sin(th) + (y - cy) * np.cos(th)
    return {"x": x, "y": y, "cx": cx, "cy": cy, "th": th, "cuts": cuts, "length": length, "ground": ground,
            "tree": tree, "woods": woods, "heading": heading, "side": side, "climb": climbed(ground),
            "sinks": sinkholes(x, y, cx, cy, th), "again": repeats(x, y)}


def pieces(labels):
    return [[a, b, int(labels[a])] for a, b in runs(labels)]


def write_data(t, n):
    """Everything ribbon.html draws, with distances in metres and heights in feet."""
    k = np.minimum(np.arange(0, len(t["x"]) - 1 + STEP, STEP).astype(int), len(t["x"]) - 1)
    west, north = t["x"].min(), t["y"].max()
    size = max(t["x"].max() - west, north - t["y"].min())
    total = np.r_[0, t["climb"].cumsum()] * FT
    miles = [round(float(total[min(len(total) - 1, round((m + 1) * MILE))] - total[round(m * MILE)])) for m in range(math.ceil(t["length"] / MILE))]
    twice = sum(r["b"] - r["a"] for r in t["again"]) / MILE
    notes = [
        "%.1f miles in all, climbing about %s feet along the way, between %s and %s feet above sea level. About %d%% of it is in woods." % (
            t["length"] / MILE, format(int(round(t["climb"].sum() * FT, -2)), ","), format(round(t["ground"].min() * FT), ","), format(round(t["ground"].max() * FT), ","), round(100 * t["woods"].mean())),
        "The page always runs the way the side-by-side was going, so the arrows marked N above the photo show which way is north on it.",
        "Where the trail turns back sharply, the photo is cut with a white line and starts again in the new direction. Small white bites mark bends where the picture would have overlapped itself, and the photo is stretched or squeezed near any bend.",
        "About %.1f miles follow ground driven earlier the same day. Those stretches are drawn again, with a red dashed line and the mile where you saw them first." % twice,
        "The yellow line is the GPS track, which can wander 30 feet or so under trees.",
        "Woods means trees taller than 10 feet cover more than half the ground within about 40 feet of the trail. The green on the profile is the tallest tree within about 13 feet; near buildings it can be a roof.",
        "Solid blue circles are sinkholes on the state\u2019s map; dashed ones were mapped in the past and may be filled in. The photo and the laser survey were made in different years, so trees may differ.",
    ]
    data = {
        "length": round(t["length"], 1), "strip": PAGE, "flap": FLAP, "half": HALF, "strips": n, "step": STEP,
        "climb": round(float(total[-1])), "climbByMile": miles,
        "low": round(float(t["ground"].min() * FT)), "high": round(float(t["ground"].max() * FT)),
        "woodsShare": round(float(t["woods"].mean()), 3),
        "ground": [round(float(v) * FT, 1) for v in t["ground"][k]], "tree": [round(float(v) * FT) for v in t["tree"][k]],
        "side": [round(float(v), 1) for v in t["side"][k]],
        "x": [round(float(v - west) / size * 1000) for v in t["x"][k]], "y": [round(float(north - v) / size * 1000) for v in t["y"][k]],
        "woods": pieces(t["woods"]), "heading": pieces(t["heading"]),
        "bearing": [round(float(90 - math.degrees(t["th"][min(a + 20, b - 1)])) % 360) for a, b, _ in pieces(t["heading"])],
        "cuts": t["cuts"], "again": t["again"], "sinks": t["sinks"], "notes": notes,
    }
    with open(os.path.join(OUT, "ribbon.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    return data


TAPE = ("How to put it together: print on letter paper at full size, not \u201cfit to page\u201d. From page 2 on, cut along the dashed "
        "line, lay the cut edge on the solid line of the page before, and tape. The finished ribbon is about 20 feet long.")
INK, GREEN, EARTH, GOLD, BLUE = "#1d231f", "#6f9f5b", "#b79f7c", "#ffd23f", "#0b6b8a"
SHEET_CSS = """@page{size:11in 8.5in;margin:0}*{box-sizing:border-box}body{margin:0}
svg{display:block;width:11in;height:8.5in;break-after:page;background:#fff}
svg:last-of-type{break-after:auto}text{fill:#1d231f;font-family:Inter,system-ui,sans-serif}.s{font-family:Georgia,"Times New Roman",serif}"""


def mile_name(m):
    whole, half = divmod(round(m * 2), 2)
    return ("%d" % whole if whole or not half else "") + ("\u00bd" if half else "")


def sheet(d, k, photo):
    """One letter page as SVG, in hundredths of an inch."""
    n, strip, end = d["strips"], d["strip"], d["length"]
    a, b = k * strip, min((k + 1) * strip, end)
    last = k == n - 1
    L, W = 42, 1000                               # the strip runs from the cut line at L to the join at L + W
    flap = 0 if last else W * d["flap"] / strip
    X = lambda s: L + (s - a) / strip * W
    top, band = 205, 2 * d["half"] / strip * W    # photo
    bot = top + band
    base, high = 690, bot + 36                    # profile
    lo_ft, hi_ft = d["low"] - 24, d["high"] + 100
    Y = lambda f: base - (f - lo_ft) / (hi_ft - lo_ft) * (base - high)
    right = X(b) + flap
    o = ['<svg viewBox="0 0 1100 850"><defs><clipPath id="c%d"><rect x="%d" y="0" width="%.1f" height="850"/></clipPath></defs>' % (k, L, right - L)]
    put = o.append

    def text(x, y, s, size=15, anchor="start", extra=""):
        put('<text x="%.1f" y="%.1f" font-size="%s" text-anchor="%s" %s>%s</text>' % (x, y, size, anchor, extra, s))

    i0, i1 = int(a // d["step"]), min(len(d["ground"]) - 1, int(math.ceil((b + (0 if last else d["flap"])) / d["step"])))
    at = [min(i * d["step"], end) for i in range(i0, i1 + 1)]
    ground, tree, side = (d[q][i0:i1 + 1] for q in ("ground", "tree", "side"))
    wood = sum(max(0, min(b, q) - max(a, p)) for p, q, w in d["woods"] if w) / (b - a)
    winds = {}
    for p, q, w in d["heading"]:
        winds[w] = winds.get(w, 0) + max(0, min(b, q) - max(a, p))
    main_wind = max(winds, key=winds.get)

    # Heading, facts and the little map that shows where this strip lies.
    text(L, 52, "The trail, mile by mile", 17, extra='class="s" letter-spacing="1.2" font-style="italic"')
    end_name = "%.2f" % (end / MILE) if last else mile_name((k + 1) / 2)
    text(L, 102, ("Mile %s to %s" % (mile_name(k / 2), end_name)) if k else "The first half mile", 46, extra='class="s"')
    lo, hi = min(ground), max(ground)
    climbs = "Climbs %d feet." % d["halfClimb"][k]
    if not last:
        climbs = "Climbs %d feet here, %d feet over the whole mile from %d to %d." % (d["halfClimb"][k], d["climbByMile"][k // 2], k // 2, k // 2 + 1)
    text(L, 132, "%s Ground between %s and %s feet above sea level." % (climbs, format(round(lo), ","), format(round(hi), ",")), 16)
    share = "All woods" if wood > .97 else "All open ground" if wood < .03 else "%d%% woods, %d%% open ground" % (round(wood * 100), 100 - round(wood * 100))
    text(L, 155, "%s. Mostly heading %s." % (share, WINDS[main_wind]), 16)
    mx, my, ms = 932, 30, .135
    pts = lambda i, j: " ".join("%.1f,%.1f" % (mx + d["x"][q] * ms, my + d["y"][q] * ms) for q in range(i, j + 1))
    put('<polyline points="%s" fill="none" stroke="#a9ada6" stroke-width="1.6"/>' % pts(0, len(d["x"]) - 1))
    put('<polyline points="%s" fill="none" stroke="#c4321f" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>' % pts(i0, int(b // d["step"])))
    text(918, 60, "This strip", 13, "end")
    text(918, 77, "in red,", 13, "end")
    text(918, 94, "north at top", 13, "end")

    # Direction of travel, with a needle that points north on the photo below it.
    shown_until = 0
    for (p, q, w), brg in zip(d["heading"], d["bearing"]):
        p0, q0 = max(p, a), min(q, b)
        if q0 - p0 < 24 or X(p0) < shown_until:
            continue
        x = X(p0)
        put('<line x1="%.1f" x2="%.1f" y1="%d" y2="%d" stroke="%s"/>' % (x, x, top - 22, top, INK))
        put('<g transform="translate(%.1f %d) rotate(%d)"><path d="M0 -11L5 8L0 4L-5 8Z" fill="%s"/></g>' % (x + 13, top - 12, 90 - brg, INK))
        text(x + 23, top - 7, "N", 12, extra='font-weight="700"')
        name = "heading " + WINDS[w]
        if X(q0) - x <= 38 + 7.4 * len(name):
            name = WINDS[w]
        if X(q0) - x > 38 + 7.4 * len(name):
            text(x + 38, top - 7, name, 14)
            shown_until = x + 38 + 7.4 * len(name)
        else:
            shown_until = x + 34

    put('<g clip-path="url(#c%d)">' % k)
    put('<image href="%s" x="%d" y="%.1f" width="%.2f" height="%.2f" preserveAspectRatio="none"/>' % (photo, L, top, W * (1 + d["flap"] / strip), band))
    mid = top + band / 2
    line, run = [], []
    for j, s in enumerate(at):
        if run and any(run_s < c <= s for c in d["cuts"]):
            line.append(run); run = []
        run.append("%.1f,%.1f" % (X(s), mid - side[j] / strip * W)); run_s = s
    line.append(run)
    for colour, wide in (("#101010", 3.4), (GOLD, 1.8)):
        for r in line:
            put('<polyline points="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round"/>' % (" ".join(r), colour, wide))
    # Ground and trees.
    treetop = " ".join("%.1f,%.1f" % (X(s), Y(g + h)) for s, g, h in zip(at, ground, tree))
    land = " ".join("%.1f,%.1f" % (X(s), Y(g)) for s, g in zip(at, ground))
    foot = " %.1f,%d %.1f,%d" % (X(at[-1]), base, X(at[0]), base)
    put('<polygon points="%s" fill="%s"/>' % (treetop + foot, GREEN))
    put('<polygon points="%s" fill="%s"/>' % (land + foot, EARTH))
    put('<polyline points="%s" fill="none" stroke="%s" stroke-width="2"/>' % (land, INK))
    put("</g>")
    for f in range(math.ceil(lo_ft / 50) * 50, int(hi_ft), 50):
        put('<line x1="%d" x2="%.1f" y1="%.1f" y2="%.1f" stroke="%s" stroke-opacity=".28" stroke-width=".8"/>' % (L, X(b), Y(f), Y(f), INK))
        text(L + 5, Y(f) - 3, "%s ft" % format(f, ","), 11.5, extra='paint-order="stroke" stroke="#fff" stroke-width="3" stroke-opacity=".7"')

    # Distance: a tick each tenth of a mile.
    for m in range(math.ceil(a / MILE * 10 - 1e-6), int(b / MILE * 10 + 1e-6) + 1):
        x, whole = X(m / 10 * MILE), m % 10 == 0
        put('<line x1="%.1f" x2="%.1f" y1="%.1f" y2="%.1f" stroke="%s" stroke-width="%s"/>' % (x, x, bot, bot + (14 if m % 5 == 0 else 8), INK, 2.4 if whole else 1.2))
        if L + 8 < x < L + W - 8:
            text(x, bot + 24, "%.1f" % (m / 10), 13.5, "middle")
        elif x <= L + 8:
            text(x + 5, bot + 24, "Mile %s" % mile_name(k / 2) if k else "Start", 13.5, extra='font-weight="700"')
        elif not last:
            text(x - 5, bot + 24, "Mile %s" % mile_name((k + 1) / 2), 13.5, "end", 'font-weight="700"')

    for h in d["sinks"]:
        if a <= h["s"] < b:
            x, y = X(h["s"]), mid - h["v"] / strip * W
            dash = ' stroke-dasharray="3 2.4"' if h["old"] else ""
            for colour, wide in (("#101010", 4), ("#35e0ff", 2.2)):
                put('<circle cx="%.1f" cy="%.1f" r="6" fill="none" stroke="%s" stroke-width="%s"%s/>' % (x, y, colour, wide, dash if wide < 4 else ""))
            g = d["ground"][min(len(d["ground"]) - 1, round(h["s"] / d["step"]))]
            put('<path d="M%.1f %.1fl-7 11h14z" fill="%s" stroke="%s" stroke-width="1.8"/>' % (x, Y(g) + 4, "#fff" if h["old"] else "#35e0ff", BLUE))

    # Woods and open ground, then ground already driven.
    for p, q, w in d["woods"]:
        p0, q0 = max(p, a), min(q, b)
        if q0 <= p0:
            continue
        put('<rect x="%.1f" y="%d" width="%.1f" height="22" fill="%s" stroke="#fff"/>' % (X(p0), base + 5, X(q0) - X(p0), "#2f5d34" if w else "#e6dcb4"))
        name = "woods" if w else "open ground"
        if X(q0) - X(p0) > 9 * len(name):
            text((X(p0) + X(q0)) / 2, base + 21, name, 14, "middle", 'style="fill:#fff"' if w else "")
    for r in d["again"]:
        p0, q0 = max(r["a"], a), min(r["b"], b)
        if q0 <= p0:
            continue
        put('<line x1="%.1f" x2="%.1f" y1="%d" y2="%d" stroke="#c4321f" stroke-width="4" stroke-dasharray="9 5"/>' % (X(p0), X(q0), base + 36, base + 36))
        if q0 - p0 > 30:
            words = "Driven before, near mile %.1f" % (r["first"] / MILE)
            right_edge = min(X(p0), L + W - 6.9 * len(words))
            text(right_edge, base + 54, words, 13.5)

    # Joins.
    if k:
        put('<line x1="%d" x2="%d" y1="170" y2="%d" stroke="%s" stroke-dasharray="7 5" stroke-width="1.2"/>' % (L, L, base + 62, INK))
        for y in (164, base + 68):
            put('<path d="M%d %dl-6 -8h12z" fill="%s"/>' % (L, y + 4, INK))
        text(30, 445, "Cut on the dashed line, then lay this edge over page %d" % k, 12, "middle", 'transform="rotate(-90 30 445)"')
    if not last:
        put('<rect x="%.1f" y="%d" width="%.1f" height="%.1f" fill="#fff" fill-opacity=".45"/>' % (L + W, top, flap, base - top))
        put('<line x1="%d" x2="%d" y1="170" y2="%d" stroke="%s" stroke-width="1.2"/>' % (L + W, L + W, base + 62, INK))
        for y in (164, base + 68):
            put('<path d="M%d %dl-6 -8h12z" fill="%s"/>' % (L + W, y + 4, INK))
        text(L + W + 36, 445, "Page %d goes on top of this edge" % (k + 2), 12, "middle", 'transform="rotate(90 %d 445)"' % (L + W + 34))
    text(L, 782, "Page %d of %d" % (k + 1, n), 19, extra='font-weight="700"')
    text(L + W, 777, "Photo: U.S. Department of Agriculture, August 2023. Ground and trees: USGS and State of Iowa laser survey, April 2020.", 11, "end")
    text(L + W, 792, "Trail: GPS in a side-by-side, June 13, 2021. Heights drawn %.1f times steeper than life. Blue marks: sinkholes mapped by the state within 100 feet." % (((base - high) / (hi_ft - lo_ft)) / (W / (strip * FT))), 11, "end")
    if last:
        x = max(right + 45, 420)
        put('<line x1="%.1f" x2="%.1f" y1="%d" y2="%d" stroke="%s" stroke-width="2.4"/>' % (right, right, top, base + 27, INK))
        text(x, 232, "End of the trail", 30, extra='class="s"')
        y = 262
        for words in d["notes"]:
            for j, row in enumerate(textwrap.wrap(words, int((1050 - x) / 7.6))):
                text(x, y, row, 14.5); y += 19
            y += 9
    put("</svg>")
    return "".join(o)


def write_pdf(d):
    """Lay the strips out on letter pages and print them with Playwright's Chromium."""
    pages = []
    for k in range(d["strips"]):
        buf = io.BytesIO()        # Chromium keeps a JPEG as it is inside a PDF, but would unpack a WebP
        Image.open(os.path.join(OUT, "strip_%02d.webp" % (k + 1))).convert("RGB").save(buf, "JPEG", quality=80, optimize=True)
        pages.append(sheet(d, k, "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()))
    pdf = os.path.join(OUT, "sersland-farm-trail-ribbon.pdf")
    with tempfile.TemporaryDirectory() as tmp:
        page = os.path.join(tmp, "ribbon.html")
        with open(page, "w") as f:
            f.write("<!doctype html><meta charset=utf-8><title>The trail, mile by mile</title><style>%s</style>%s" % (SHEET_CSS, "".join(pages)))
        subprocess.run(["node", "-e", """const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
            const p=await b.newPage();await p.goto('file://'+process.argv[1],{waitUntil:'load'});
            await p.pdf({path:process.argv[2],width:'11in',height:'8.5in',printBackground:true});await b.close()})()""", page, pdf], check=True)


def main():
    t = survey(sys.argv[1])
    n = math.ceil(t["length"] / PAGE)
    os.makedirs(OUT, exist_ok=True)
    print("%.2f miles, %d strips, climb %.0f ft, ground %.0f-%.0f ft, woods %.0f%%" % (
        t["length"] / MILE, n, t["climb"].sum() * FT, t["ground"].min() * FT, t["ground"].max() * FT, 100 * t["woods"].mean()))
    print("cuts", [round(c / MILE, 2) for c in t["cuts"]])
    print("driven twice: %.2f miles in %d stretches" % (sum(r["b"] - r["a"] for r in t["again"]) / MILE, len(t["again"])), t["again"])
    print("sinkholes: %d passes of %d" % (len(t["sinks"]), len({h["id"] for h in t["sinks"]})))
    print("tree height p50/p99/max m", np.percentile(t["tree"], [50, 99, 100]), "side max", np.abs(t["side"]).max())
    if "--no-photos" not in sys.argv:
        photo_strips(t, n)
    d = write_data(t, n)
    total = np.r_[0, t["climb"].cumsum()] * FT
    d["halfClimb"] = [round(float(total[min(len(total) - 1, round((k + 1) * PAGE))] - total[round(k * PAGE)])) for k in range(n)]
    d["notes"].insert(1, TAPE)
    write_pdf(d)
    for p in sorted(glob.glob(os.path.join(OUT, "*"))):
        if not p.endswith(".webp"):
            print(os.path.basename(p), "%.2f MB" % (os.path.getsize(p) / 1e6))


if __name__ == "__main__":
    main()
