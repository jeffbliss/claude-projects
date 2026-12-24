#!/usr/bin/env python3
"""Find single trees in the 1930s aerial photo that still have a tall crown in the same spot.

1. In the 1930s photo, find dark blobs the size of one tree crown with open ground around them.
2. Around each blob, measure how far the old photo sits from the laser survey. The old mosaics are
   stretched: the error is a few metres in the south of the farm and up to 25 m in the north.
   The shift is measured directly and by way of the 1950s photo, and the blob is dropped when
   the two answers disagree.
3. Keep blobs with a crown at least 18 m (60 ft) tall within 8 m of the corrected spot in the 2020
   laser survey (surface model minus ground model), itself open on at least some of its sides.
4. Draw contact sheets (1930s, 1950s, 1960s, 2023, height; about 120 m across,
   each photo moved by its own measured shift) to judge by eye.
5. Write the ones picked by eye (KEEP below) to data/old_trees.geojson.

What this can show is a tree in the same spot, not proof that it is the same tree.

Usage:  python3 tools/old_trees.py CACHE_DIR SHEET_DIR
CACHE_DIR holds geotree.npz, saved by tools/lidar_tiles.py.  Needs numpy, scipy and Pillow.
"""
import json, math, os, sys
import numpy as np
from scipy import ndimage
from PIL import Image, ImageDraw
import fetch_tiles as ft
from lidar_tiles import utm15, sample

PHOTO_Z = 16
MIN_HEIGHT_M = 18.0
SLACK_M = 8.0                # how far the old photo and the laser survey may disagree
FT = 3.28084
PANELS = [("photo_1930s", 16), ("photo_1950s", 16), ("photo_1960s", 16), ("naip_2023_nc", 18)]
OLD = ("photo_1930s", "photo_1950s", "photo_1960s")
SHEET_M, PANEL_PX = 120, 300

# Chosen by eye from the contact sheets: candidate id -> decades where the tree can be picked out.
# The ids follow from the settings above, so look at the sheets again if any of them change.
ALL = ["1930s", "1950s", "1960s", "2020s"]
MERGED = ["1930s", "1950s", "2020s"]      # lost among its neighbours in the 1960s photo
KEEP = {12: MERGED, 13: MERGED, 23: ALL, 25: ALL, 48: ALL, 55: ALL, 61: ALL, 64: ALL, 67: ALL, 69: ALL, 71: ALL, 72: ALL}


def to_px(lon, lat, z):
    """Longitude/latitude to pixels on the whole-world tile grid at zoom z."""
    n = (1 << z) * ft.TILE / (2 * ft.ORIGIN)
    mx, my = ft.merc(lat, lon)
    return (mx + ft.ORIGIN) * n, (ft.ORIGIN - my) * n


def to_lonlat(px, py, z):
    n = (1 << z) * ft.TILE / (2 * ft.ORIGIN)
    return (math.degrees((px / n - ft.ORIGIN) / ft.R),
            math.degrees(2 * math.atan(math.exp((ft.ORIGIN - py / n) / ft.R)) - math.pi / 2))


def mosaic(layer, z, box):
    """Paste together the tiles covering a pixel box (x0, y0, x1, y1) and crop to it."""
    x0, y0, x1, y1 = (int(math.floor(v)) for v in box)
    out = Image.new("RGB", (x1 - x0, y1 - y0))
    for tx in range(x0 // ft.TILE, (x1 - 1) // ft.TILE + 1):
        for ty in range(y0 // ft.TILE, (y1 - 1) // ft.TILE + 1):
            path = os.path.join(ft.ROOT, "tiles", layer, str(z), str(tx), "%d.webp" % ty)
            if os.path.exists(path):
                out.paste(Image.open(path).convert("RGB"), (tx * ft.TILE - x0, ty * ft.TILE - y0))
    return out


def near_parcels(shape, x0, y0, margin):
    mask = Image.new("L", (shape[1], shape[0]))
    draw = ImageDraw.Draw(mask)
    for f in json.load(open(os.path.join(ft.ROOT, "data", "parcels.geojson")))["features"]:
        ring = f["geometry"]["coordinates"][0]
        draw.polygon([(x - x0, y - y0) for x, y in (to_px(c[0], c[1], PHOTO_Z) for c in ring)], fill=1)
    return ndimage.binary_dilation(np.asarray(mask) > 0, iterations=margin)


def canopy_on_photo_grid(high, gx, gy, shape, x0, y0):
    """The 2020 height model resampled onto the pixels of the old photos."""
    lon = np.array([to_lonlat(x0 + i + 0.5, y0, PHOTO_Z)[0] for i in range(shape[1])])
    lat = np.array([to_lonlat(x0, y0 + i + 0.5, PHOTO_Z)[1] for i in range(shape[0])])
    out = np.zeros(shape, np.float32)
    for r in range(0, shape[0], 512):
        e, n = utm15(*np.meshgrid(lon, lat[r:r + 512]))
        out[r:r + 512] = sample(high, gx, gy, e, n)
    return out


def detail(a):
    """Local light and dark only, so pictures of different overall tone can be compared."""
    a = ndimage.gaussian_filter(a, 1.5)
    return np.clip(a - ndimage.gaussian_filter(a, 30), -60, 60)


def shift_between(a, b, cx, cy, half=230, reach=40):
    """Pixels (dx, dy) to add to a place in picture a to land on it in picture b, and the correlation there."""
    cx, cy, w = int(cx), int(cy), half + reach
    if min(cx, cy) < w or cx + w > a.shape[1] or cy + w > a.shape[0]:
        return None
    t, big = a[cy - half:cy + half, cx - half:cx + half], b[cy - w:cy + w, cx - w:cx + w]
    t = (t - t.mean()) / (t.std() + 1e-6)
    f = np.fft.rfft2(big)
    k = np.conj(np.fft.rfft2(np.ones_like(t), big.shape))
    cut = slice(0, 2 * reach + 1)
    top = np.fft.irfft2(f * np.conj(np.fft.rfft2(t, big.shape)), big.shape)[cut, cut] / t.size
    mean = np.fft.irfft2(f * k, big.shape)[cut, cut] / t.size
    square = np.fft.irfft2(np.fft.rfft2(big * big) * k, big.shape)[cut, cut] / t.size
    score = top / np.sqrt(np.maximum(square - mean ** 2, 1e-6))
    i, j = np.unravel_index(score.argmax(), score.shape)
    return j - reach, i - reach, float(score.max())


def shifts_at(pics, x, y, m_px):
    """How far to move each old photo here to sit on the laser survey, or None where that is unclear."""
    direct = shift_between(pics["photo_1930s"], pics["canopy"], x, y)
    if not direct:
        return None
    step = shift_between(pics["photo_1930s"], pics["photo_1950s"], x, y)
    if step[2] < 0.25:
        return None
    fifties = shift_between(pics["photo_1950s"], pics["canopy"], x, y)
    around = (step[0] + fifties[0], step[1] + fifties[1])
    if math.hypot(direct[0] - around[0], direct[1] - around[1]) * m_px > 9:
        return None
    s30 = ((direct[0] + around[0]) / 2, (direct[1] + around[1]) / 2)
    s50 = (s30[0] - step[0], s30[1] - step[1])
    sixties = shift_between(pics["photo_1950s"], pics["photo_1960s"], x, y)
    return {"photo_1930s": s30, "photo_1950s": s50, "photo_1960s": (s50[0] - sixties[0], s50[1] - sixties[1])}


def old_blobs(a, m_px):
    """Single-crown-sized dark blobs in the 1930s photo with open ground around them (pixels in the mosaic)."""
    a = ndimage.gaussian_filter(a, 0.8)
    # Open ground is lighter than crowns, so a high percentile of the surroundings stands for it.
    ground = ndimage.zoom(ndimage.percentile_filter(ndimage.zoom(a, 0.25, order=1), 65, size=int(60 / m_px / 4)), 4, order=1)
    found = []
    for drop in (22, 32, 42):       # a deeper cut separates crowns that touch
        lab, n = ndimage.label(ndimage.binary_opening(a < ground - drop))
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            h, w = (s.stop - s.start for s in sl)
            if max(h, w) * m_px > 28 or min(h, w) * m_px < 5:
                continue
            blob = lab[sl] == i
            size = 2 * math.sqrt(blob.sum() / math.pi) * m_px
            if not 6 <= size <= 22 or blob.sum() / (h * w) < 0.5 or max(h, w) > 2.2 * min(h, w):
                continue
            cy, cx = ndimage.center_of_mass(blob)
            cy, cx = cy + sl[0].start, cx + sl[1].start
            ang = np.arange(32) * math.pi / 16
            r = size / 2 / m_px + np.array([4, 7, 10])[:, None] / m_px
            ry = np.clip(cy + r * np.sin(ang), 0, a.shape[0] - 1).astype(int)
            rx = np.clip(cx + r * np.cos(ang), 0, a.shape[1] - 1).astype(int)
            if ground[int(cy), int(cx)] < 95 or (a < ground - 22)[ry, rx].mean() > 0.35:
                continue            # in or against woodland
            if all(math.hypot(u[0] - cx, u[1] - cy) * m_px >= 6 for u in found):
                found.append((cx, cy))
    return sorted(found, key=lambda b: (round(b[1]), b[0]))


def crown(high, r, c):
    """Width (m) of the crown whose top is at r, c, and the share of directions that open out beside it."""
    top, reach, open_sides = high[r, c], [], 0
    for k in range(32):
        s, t = math.sin(k * math.pi / 16), math.cos(k * math.pi / 16)
        line = [high[min(max(int(round(r + d * s)), 0), high.shape[0] - 1),
                     min(max(int(round(c + d * t)), 0), high.shape[1] - 1)] for d in range(1, 21)]
        edge = next((d for d, h in enumerate(line, 1) if h < 0.4 * top), None)
        if edge:
            open_sides += 1
            reach.append(edge)
    return (2 * float(np.median(reach)) if reach else 0.0), open_sides / 32


def candidates(high, smooth, gx, gy, m_px):
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    x0, y0 = tx0 * ft.TILE, ty0 * ft.TILE
    box = (x0, y0, (tx1 + 1) * ft.TILE, (ty1 + 1) * ft.TILE)
    grey = {l: np.asarray(mosaic(l, PHOTO_Z, box).convert("L")).astype(np.float32) for l in OLD}
    shape = grey["photo_1930s"].shape
    pics = {l: detail(g) for l, g in grey.items()}
    pics["canopy"] = detail(-4 * np.minimum(canopy_on_photo_grid(high, gx, gy, shape, x0, y0), 15))
    land, wide = (near_parcels(shape, x0, y0, int(m / m_px)) for m in (5, 35))
    out, tried, unclear = [], 0, 0
    peaks = (smooth == ndimage.maximum_filter(smooth, size=5)) & (high >= MIN_HEIGHT_M)
    for bx, by in old_blobs(grey["photo_1930s"], m_px):
        if not wide[int(by), int(bx)]:
            continue
        tried += 1
        shifts = shifts_at(pics, bx, by, m_px)
        if not shifts:
            unclear += 1
            continue
        x, y = bx + shifts["photo_1930s"][0], by + shifts["photo_1930s"][1]
        if not land[int(y), int(x)]:
            continue
        lon, lat = to_lonlat(x + x0, y + y0, PHOTO_Z)
        e, n = (float(v) for v in utm15(np.float64(lon), np.float64(lat)))
        c, r = e - gx - 0.5, gy - n - 0.5
        k = int(SLACK_M) + 1
        r0, c0 = int(r) - k, int(c) - k
        if r0 < 0 or c0 < 0:
            continue
        rows, cols = np.nonzero(peaks[r0:r0 + 2 * k + 2, c0:c0 + 2 * k + 2])
        near = [(high[i + r0, j + c0], i + r0, j + c0) for i, j in zip(rows, cols)
                if math.hypot(i + r0 - r, j + c0 - c) <= SLACK_M]
        if not near:
            continue
        top, i, j = max(near)
        width, open_sides = crown(smooth, i, j)
        if open_sides < 0.3 or width < 5:
            continue
        # The offset is a few metres, so a flat scale is exact enough to carry it back to degrees.
        lat2 = lat + (r - i) / 111120
        lon2 = lon + (j - c) / (111320 * math.cos(math.radians(lat)))
        out.append(dict(shifts=shifts, lon=lon2, lat=lat2, r=i, c=j, height=float(top), crown=width, open=open_sides,
                        off=(j - c, r - i)))
    print("%d single dark blobs in the 1930s photo, %d of them where the shift is unclear" % (tried, unclear))
    kept = []
    for t in out:                    # two blobs can lead to one crown
        if all(math.hypot(t["r"] - u["r"], t["c"] - u["c"]) > 6 for u in kept):
            kept.append(t)
    for i, t in enumerate(kept, 1):
        t["id"] = i
    return kept


def panels(t, high):
    """The same ground in every picture, centred on today's crown top."""
    row = []
    for layer, z in PANELS:
        x, y = to_px(t["lon"], t["lat"], z)
        dx, dy = t["shifts"].get(layer, (0, 0))
        x, y = x - dx, y - dy
        half = SHEET_M / 2 / (ft.tile_size_m(z) / ft.TILE * math.cos(math.radians(t["lat"])))
        row.append(mosaic(layer, z, (x - half, y - half, x + half, y + half)).resize((PANEL_PX, PANEL_PX), Image.BICUBIC))
    h = SHEET_M // 2
    cut = np.pad(high, h)[t["r"]:t["r"] + 2 * h, t["c"]:t["c"] + 2 * h]
    row.append(Image.fromarray((np.clip(cut / 35, 0, 1) * 255).astype(np.uint8)).convert("RGB").resize((PANEL_PX, PANEL_PX)))
    for im in row:
        d, m = ImageDraw.Draw(im), PANEL_PX / 2
        rad = 12 * PANEL_PX / SHEET_M
        d.ellipse((m - rad, m - rad, m + rad, m + rad), outline=(255, 210, 0))
    ImageDraw.Draw(row[0]).text((6, 6), "%d  %.0f m tall, %.0f m wide" % (t["id"], t["height"], t["crown"]), fill=(255, 255, 0))
    return row


def sheets(trees, high, folder, name, per=6):
    for s in range(0, len(trees), per):
        part = trees[s:s + per]
        out = Image.new("RGB", (len(PANELS) * (PANEL_PX + 4) + PANEL_PX, len(part) * (PANEL_PX + 4)))
        for i, t in enumerate(part):
            for j, im in enumerate(panels(t, high)):
                out.paste(im, (j * (PANEL_PX + 4), i * (PANEL_PX + 4)))
        out.save(os.path.join(folder, "%s_%02d.png" % (name, s // per + 1)))


def main():
    cache, folder = sys.argv[1], sys.argv[2]
    os.makedirs(folder, exist_ok=True)
    saved = np.load(os.path.join(cache, "geotree.npz"))
    high = np.nan_to_num(np.clip(saved["dsm"] - saved["dem"], 0, 60))
    smooth = ndimage.gaussian_filter(high, 1.0)
    lat = ft.tile_bounds(ft.BASE_Z, *ft.track_extent()[:2])
    mid = 2 * math.atan(math.exp(lat[1] / ft.R)) - math.pi / 2
    m_px = ft.tile_size_m(PHOTO_Z) / ft.TILE * math.cos(mid)
    trees = candidates(high, smooth, float(saved["gx"]), float(saved["gy"]), m_px)
    print("%d candidates" % len(trees))
    for t in trees:
        print("%3d  %.6f %.6f  %4.1f m tall  %4.1f m wide  open %.2f  offset %+.1f %+.1f  1930s photo moved %+.0f %+.0f" % (
            t["id"], t["lon"], t["lat"], t["height"], t["crown"], t["open"], *t["off"],
            t["shifts"]["photo_1930s"][0] * m_px, -t["shifts"]["photo_1930s"][1] * m_px))
    sheets(trees, high, folder, "candidates")
    kept = [t for t in trees if t["id"] in KEEP]
    sheets(kept, high, folder, "keepers", per=20)
    features = [{"type": "Feature",
                 "properties": {"height_ft": round(t["height"] * FT), "crown_ft": round(t["crown"] * FT), "seen": KEEP[t["id"]]},
                 "geometry": {"type": "Point", "coordinates": [round(t["lon"], 6), round(t["lat"], 6)]}} for t in kept]
    with open(os.path.join(ft.ROOT, "data", "old_trees.geojson"), "w") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f)
    print("%d kept" % len(kept))


if __name__ == "__main__":
    main()
