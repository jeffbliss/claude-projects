"""Checks import_naip.py makes on a finished mosaic: coverage of the farm, and position against a newer photo."""
import json, math, os, re
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from scipy import ndimage
from shapely import transform as reshape
from shapely.geometry import LineString, box, mapping, shape
import fetch_tiles as ft

CHECK_Z = 15                        # comparisons are made at this tile zoom, 1.7 m per pixel
FEET = 1 / 0.3048
SEAM_LAT = 43.25                    # the USGS quadrangle sheets 4309143 and 4309151 meet here


def farm_shapes(site):
    """The farm outlines and the recorded route, in web mercator."""
    to_merc = lambda pts: np.array([ft.merc(lat, lon) for lon, lat in pts])
    outlines = [reshape(shape(f["geometry"]), to_merc)
                for f in json.loads(Path(site, "data", "parcels.geojson").read_text())["features"]]
    routes = []
    for seg in Path(site, "sersland-farm.gpx").read_text().split("<trkseg")[1:]:
        pts = [(float(b), float(a)) for a, b in re.findall(r'lat="([-\d.]+)" lon="([-\d.]+)"', seg)]
        if len(pts) > 1:
            routes.append(reshape(LineString(pts), to_merc))
    return outlines, routes


def coverage(have, bounds, site):
    """Share of blank picture in each place that matters. Returns (lines to print, problems, farm mask)."""
    h, w = have.shape
    grid = from_bounds(*bounds, w, h)
    west, south, east, north = bounds
    burn = lambda geoms: rasterize([(mapping(g), 1) for g in geoms], (h, w), transform=grid, all_touched=True).astype(bool)
    outlines, routes = farm_shapes(site)
    strip = 150 / math.cos(math.radians(SEAM_LAT))
    seam = ft.merc(SEAM_LAT, 0)[1]
    lines, problems = [], []

    def report(name, blanks, of, whole):
        lines.append("  %-34s %s" % (name, "complete" if not blanks else "%d of %d have gaps" % (blanks, of) if whole
                                     else "%.2f%% blank" % (100 * blanks / of)))
        if blanks:
            problems.append(lines[-1].strip())

    masks = [burn([g]) for g in outlines]
    report("farm outlines (%d)" % len(masks), sum(bool((m & ~have).any()) for m in masks), len(masks), True)
    route = burn(routes)
    report("recorded route", int((route & ~have).sum()), int(route.sum()), False)
    for name, area in (("west edge", (west, south, west + strip, north)), ("east edge", (east - strip, south, east, north)),
                       ("north edge", (west, north - strip, east, north)), ("south edge", (west, south, east, south + strip)),
                       ("sheet seam at latitude 43.25", (west, seam - strip, east, seam + strip)),
                       ("whole map", bounds)):
        m = burn([box(*area)])
        report(name, int((m & ~have).sum()), int(m.sum()), False)
    return lines, problems, np.logical_or.reduce(masks + [route])


def grey(img):
    return np.asarray(img.convert("RGB"), np.float32) @ np.array([0.299, 0.587, 0.114], np.float32)


@lru_cache(32)
def published(site, layer, extent):
    """A published layer over the whole map at CHECK_Z, as an RGB picture."""
    tx0, ty0, tx1, ty1 = extent
    s = 1 << (ft.BASE_Z - CHECK_Z)
    x0, y0, x1, y1 = tx0 // s, ty0 // s, tx1 // s, ty1 // s
    out = Image.new("RGB", ((x1 - x0 + 1) * ft.TILE, (y1 - y0 + 1) * ft.TILE))
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            with Image.open(os.path.join(site, "tiles", layer, str(CHECK_Z), str(x), "%d.webp" % y)) as t:
                out.paste(t.convert("RGB"), ((x - x0) * ft.TILE, (y - y0) * ft.TILE))
    px = ft.TILE // s
    ox, oy = (tx0 - x0 * s) * px, (ty0 - y0 * s) * px
    return out.crop((ox, oy, ox + (tx1 - tx0 + 1) * px, oy + (ty1 - ty0 + 1) * px))


def detail(a):
    """Edges and texture with the broad light and dark taken out, so two seasons can be compared."""
    return ndimage.gaussian_filter(a, 1) - ndimage.gaussian_filter(a, 8)


def fingerprint(img):
    """The detail of a picture at half size, for telling whether two are the same photo."""
    return detail(ndimage.uniform_filter(grey(img), 2)[::2, ::2])


@lru_cache(32)
def published_fingerprint(site, layer, extent):
    return fingerprint(published(site, layer, extent))


def likeness(a, b, have):
    """0 to 1: how nearly two fingerprints are the same photo."""
    have = have[::2, ::2]
    return float(np.corrcoef(a[have], b[have])[0, 1])


def shift(a, b):
    """How far picture a sits from picture b, in pixels (right, down), and how clear the match is."""
    win = np.outer(np.hanning(a.shape[0]), np.hanning(a.shape[1]))
    edges = lambda p: np.hypot(ndimage.sobel(p, 0), ndimage.sobel(p, 1))
    fa, fb = (np.fft.rfft2((lambda e: (e - e.mean()) * win)(edges(p))) for p in (a, b))
    cross = fa * np.conj(fb)
    peak = np.fft.irfft2(cross / np.maximum(np.abs(cross), 1e-9), a.shape)
    peak = ndimage.gaussian_filter(peak, 1, mode="wrap")
    r, c = np.unravel_index(peak.argmax(), peak.shape)
    strength = float((peak[r, c] - peak.mean()) / peak.std())
    fine = lambda lo, mid, hi: 0.0 if 2 * mid - lo - hi <= 0 else float((hi - lo) / (2 * (2 * mid - lo - hi)))
    h, w = peak.shape
    dr = r + fine(peak[r - 1, c], peak[r, c], peak[(r + 1) % h, c])
    dc = c + fine(peak[r, c - 1], peak[r, c], peak[r, (c + 1) % w])
    return dc - w if dc > w / 2 else dc, dr - h if dr > h / 2 else dr, strength


def patches(a, b, have, metres, size=256, least=8.0):
    """Compare two pictures square by square. Returns one (feet east, feet north) per clear match."""
    out = []
    for y in range(0, a.shape[0] - size + 1, size // 2):
        for x in range(0, a.shape[1] - size + 1, size // 2):
            part = (slice(y, y + size), slice(x, x + size))
            if have[part].all():
                dx, dy, strength = shift(a[part], b[part])
                if strength >= least and math.hypot(dx, dy) < size / 6:
                    out.append((dx * metres * FEET, -dy * metres * FEET))
    return np.array(out).reshape(-1, 2)


def offset(found):
    """Typical offset and the size most squares stay under, or None when too few squares matched."""
    if len(found) < 8:
        return None
    east, north = np.median(found, 0)
    return {"east": float(east), "north": float(north), "typical": float(math.hypot(east, north)),
            "most": float(np.percentile(np.hypot(*found.T), 90)), "squares": len(found)}
