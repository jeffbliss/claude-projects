#!/usr/bin/env python3
"""Download aerial imagery for the area the GPX track covers and cut it into map tiles.

Source: Iowa Geographic Map Server (Iowa State University GIS Facility),
https://ortho.gis.iastate.edu/ - free NAIP and other orthophotos.

Usage:
    python3 tools/fetch_tiles.py CACHE_DIR [--wait] [--only naip_2025_nc,...] [--source geoplatform|usda]

Reads  sersland-farm.gpx
Writes tiles/<layer>/<z>/<x>/<y>.webp and tiles/layers.json

Tiles are 512 px on the standard web-mercator grid: tile z/x/y holds the same
ground as the usual 256 px tile z/x/y, at the resolution of zoom z+1. The page
loads them with Leaflet's tileSize 512, zoomOffset -1.
"""
import io, json, math, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
HOST = "https://ortho.gis.iastate.edu/arcgis"
R = 6378137.0
ORIGIN = math.pi * R
TILE = 512
BLOCK = 4            # tiles per side in one download (2048 px)
BASE_Z = 16          # every layer covers the same whole tiles at this zoom
MIN_Z = 13           # smallest overview zoom written
# Flight date of the photo over the farm, from each service's catalog (quarter quad 4309143 SE).
FLOWN = {2025: "2025-09-08", 2023: "2023-08-30", 2019: "2019-09-24", 2015: "2015-09-30", 2010: "2010-09-10"}
MARGIN_M = 120       # ground margin around the track
QUALITY = 82

# id, label, kind, year, top tile zoom (18 = 0.22 m/px, 17 = 0.43, 16 = 0.87 at this latitude).
# Iowa NAIP is 30 cm in 2023, 60 cm in 2019, 2021 and 2025, and 1 m before that.
LAYERS = [
    ("naip_2025_nc", "2025", "nc", 2025, 17),
    ("naip_2025_cir", "2025 infrared", "cir", 2025, 17),
    ("naip_2023_nc", "2023", "nc", 2023, 18),
    ("naip_2023_cir", "2023 infrared", "cir", 2023, 18),
    ("naip_2021_nc", "2021", "nc", 2021, 17),
    ("naip_2019_nc", "2019", "nc", 2019, 17),
    ("naip_2015_nc", "2015", "nc", 2015, 16),
    ("naip_2010_nc", "2010", "nc", 2010, 16),
    ("naip_2004_nc", "2004", "nc", 2004, 16),
]


def merc(lat, lon):
    return (math.radians(lon) * R,
            math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R)


def tile_size_m(z):
    return 2 * ORIGIN / (1 << z)


def tile_bounds(z, x, y):
    s = tile_size_m(z)
    return (-ORIGIN + x * s, ORIGIN - (y + 1) * s, -ORIGIN + (x + 1) * s, ORIGIN - y * s)


def track_extent():
    text = open(os.path.join(ROOT, "sersland-farm.gpx")).read()
    pts = [(float(a), float(b)) for a, b in re.findall(r'lat="([-\d.]+)" lon="([-\d.]+)"', text)]
    lats = [p[0] for p in pts]
    lons = [p[1] for p in pts]
    mid = math.radians((min(lats) + max(lats)) / 2)
    pad = MARGIN_M / math.cos(mid)          # mercator metres for MARGIN_M on the ground
    x0, y0 = merc(min(lats), min(lons))
    x1, y1 = merc(max(lats), max(lons))
    s = tile_size_m(BASE_Z)
    tx0 = int((x0 - pad + ORIGIN) // s)
    tx1 = int((x1 + pad + ORIGIN) // s)
    ty0 = int((ORIGIN - (y1 + pad)) // s)
    ty1 = int((ORIGIN - (y0 - pad)) // s)
    return tx0, ty0, tx1, ty1, (min(lats), min(lons), max(lats), max(lons))


def http_image(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "tile-fetch/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
    img = Image.open(io.BytesIO(data))
    img.load()
    return img.convert("RGB")


GEOPLATFORM = "https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP%s_CONUS/ImageServer/exportImage?"
# USDA's own service: a single mosaic of the newest NAIP per state (2025 for Iowa).
USDA = "https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer/exportImage?"
SOURCE = "iastate"   # or "geoplatform" (federal copy of NAIP, 2004-2023) or "usda" (newest year only)


def export_urls(layer, bbox, px):
    b = ",".join("%.3f" % v for v in bbox)
    if SOURCE in ("geoplatform", "usda"):
        _, year, kind = layer.split("_")
        base = USDA if SOURCE == "usda" else GEOPLATFORM % year
        return [(SOURCE, base + urllib.parse.urlencode({
            "bbox": b, "bboxSR": 3857, "imageSR": 3857, "size": "%d,%d" % (px, px),
            "bandIds": "3,0,1" if kind == "cir" else "0,1,2", "format": "png",
            "interpolation": "RSP_BilinearInterpolation", "f": "image"}))]
    rest = HOST + "/rest/services/ortho/%s/ImageServer/exportImage?" % layer + urllib.parse.urlencode({
        "bbox": b, "bboxSR": 3857, "imageSR": 3857, "size": "%d,%d" % (px, px),
        "format": "png", "interpolation": "RSP_BilinearInterpolation", "f": "image"})
    wms = HOST + "/services/ortho/%s/ImageServer/WMSServer?" % layer
    common = {"service": "WMS", "version": "1.1.1", "request": "GetMap", "styles": "",
              "srs": "EPSG:3857", "bbox": b, "width": px, "height": px, "format": "image/png"}
    return [("rest", rest),
            ("wms-name", wms + urllib.parse.urlencode(dict(common, layers=layer))),
            ("wms-0", wms + urllib.parse.urlencode(dict(common, layers="0")))]


METHOD = {}


def fetch_block(layer, bbox, px, tries=5):
    order = export_urls(layer, bbox, px)
    if layer in METHOD:
        order = [u for u in order if u[0] == METHOD[layer]]
    err = None
    for attempt in range(tries):
        for name, url in order:
            try:
                img = http_image(url)
                if img.size != (px, px):
                    raise ValueError("size %s" % (img.size,))
                METHOD.setdefault(layer, name)
                return img
            except Exception as e:      # try the next method, then back off
                err = "%s: %s" % (name, e)
        time.sleep(5 * (attempt + 1))
    raise RuntimeError("%s %s failed: %s" % (layer, bbox, err))


def server_up():
    x, y = merc(43.2544, -91.6544)
    for name, url in export_urls("naip_2025_nc", (x - 60, y - 60, x + 60, y + 60), 256):
        try:
            http_image(url, timeout=60)
            return name
        except Exception as e:
            print("  probe %s: %s" % (name, str(e)[:80]), flush=True)
    return None


def cut_pyramid(mosaic, layer, top_z, x0, y0):
    """Write the mosaic (whole tiles at top_z, starting at tile x0,y0) and its overviews as tiles."""
    out = os.path.join(ROOT, "tiles", layer)
    count = size = 0
    z = top_z
    while z >= MIN_Z:
        if z < BASE_Z:
            # Below BASE_Z the area no longer fills whole tiles: pad to the tile grid with transparency.
            nx0, ny0 = x0 // 2, y0 // 2
            ox, oy = (x0 - nx0 * 2) * TILE, (y0 - ny0 * 2) * TILE
            w2 = -(-(ox + mosaic.width) // (2 * TILE)) * 2 * TILE
            h2 = -(-(oy + mosaic.height) // (2 * TILE)) * 2 * TILE
            padded = Image.new("RGBA", (w2, h2), (0, 0, 0, 0))
            padded.paste(mosaic, (ox, oy))
            mosaic = padded.resize((w2 // 2, h2 // 2), Image.LANCZOS)
            x0, y0 = nx0, ny0
        elif z < top_z:
            mosaic = mosaic.resize((mosaic.width // 2, mosaic.height // 2), Image.LANCZOS)
            x0, y0 = x0 // 2, y0 // 2
        for i in range(mosaic.width // TILE):
            d = os.path.join(out, str(z), str(x0 + i))
            os.makedirs(d, exist_ok=True)
            for j in range(mosaic.height // TILE):
                t = mosaic.crop((i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE))
                p = os.path.join(d, "%d.webp" % (y0 + j))
                t.save(p, "WEBP", quality=QUALITY, method=6)
                count += 1
                size += os.path.getsize(p)
        z -= 1
    return {"tiles": count, "bytes": size}


def build_layer(layer, top_z, ext, cache):
    tx0, ty0, tx1, ty1 = ext
    f = 1 << (top_z - BASE_Z)
    X0, Y0, X1, Y1 = tx0 * f, ty0 * f, (tx1 + 1) * f - 1, (ty1 + 1) * f - 1
    raw = os.path.join(cache, layer)
    os.makedirs(raw, exist_ok=True)
    jobs = [(bx, by) for bx in range(X0, X1 + 1, BLOCK) for by in range(Y0, Y1 + 1, BLOCK)]

    def get(job):
        bx, by = job
        path = os.path.join(raw, "%d_%d_%d.png" % (top_z, bx, by))
        if os.path.exists(path):
            return
        w, s, _, _ = tile_bounds(top_z, bx, by + BLOCK - 1)
        _, _, e, n = tile_bounds(top_z, bx + BLOCK - 1, by)
        img = fetch_block(layer, (w, s, e, n), BLOCK * TILE)
        img.save(path + ".tmp", "PNG", compress_level=1)
        os.replace(path + ".tmp", path)

    done = 0
    with ThreadPoolExecutor(3) as pool:
        for _ in pool.map(get, jobs):
            done += 1
            if done % 10 == 0 or done == len(jobs):
                print("  %s: %d/%d blocks" % (layer, done, len(jobs)), flush=True)

    # One mosaic per zoom, halved each step.
    W, H = (X1 - X0 + 1) * TILE, (Y1 - Y0 + 1) * TILE
    mosaic = Image.new("RGB", (W, H))
    for bx, by in jobs:
        with Image.open(os.path.join(raw, "%d_%d_%d.png" % (top_z, bx, by))) as im:
            mosaic.paste(im, ((bx - X0) * TILE, (by - Y0) * TILE))
    lo, hi = mosaic.getextrema()[0]
    if hi - lo < 8:
        print("  %s: image is blank here, skipping" % layer, flush=True)
        return None

    info = cut_pyramid(mosaic, layer, top_z, X0, Y0)
    count, size = info["tiles"], info["bytes"]
    print("  %s: %d tiles, %.1f MB (via %s)" % (layer, count, size / 1e6, METHOD.get(layer)), flush=True)
    return {"tiles": count, "bytes": size}


def main():
    args = sys.argv[1:]
    cache = args[0]
    only = None
    global SOURCE
    if "--source" in args:
        SOURCE = args[args.index("--source") + 1]
    if "--only" in args:
        only = args[args.index("--only") + 1].split(",")
    tx0, ty0, tx1, ty1, track = track_extent()
    w, s, _, _ = tile_bounds(BASE_Z, tx0, ty1)
    _, _, e, n = tile_bounds(BASE_Z, tx1, ty0)

    def lonlat(x, y):
        return math.degrees(x / R), math.degrees(2 * math.atan(math.exp(y / R)) - math.pi / 2)

    west, south = lonlat(w, s)
    east, north = lonlat(e, n)
    print("extent z%d x %d-%d y %d-%d  = %.5f,%.5f .. %.5f,%.5f" %
          (BASE_Z, tx0, tx1, ty0, ty1, south, west, north, east), flush=True)

    if "--wait" in args:
        while True:
            how = server_up()
            if how:
                print("server answering (%s)" % how, flush=True)
                break
            print(time.strftime("%H:%M:%S") + " server not answering, retrying in 3 min", flush=True)
            time.sleep(180)

    meta_path = os.path.join(ROOT, "tiles", "layers.json")
    meta = {"layers": []}
    if os.path.exists(meta_path):
        meta = json.load(open(meta_path))
    have = {l["id"]: l for l in meta["layers"]}
    for lid, label, kind, year, top_z in LAYERS:
        if only and lid not in only:
            continue
        try:
            info = build_layer(lid, top_z, (tx0, ty0, tx1, ty1), cache)
        except Exception as ex:
            print("  %s FAILED: %s" % (lid, ex), flush=True)
            continue
        if info:
            have[lid] = {"id": lid, "label": label, "kind": kind, "year": year,
                         "maxZoom": top_z, "minZoom": MIN_Z,
                         "via": METHOD.get(lid), "flown": FLOWN.get(year), **info}
    meta = {
        "source": "Iowa Geographic Map Server, Iowa State University GIS Facility (USDA NAIP)",
        "bounds": [[south, west], [north, east]],
        "track": [[track[0], track[1]], [track[2], track[3]]],
        "tileSize": TILE,
        "layers": [have[l[0]] for l in LAYERS if l[0] in have],
    }
    os.makedirs(os.path.dirname(meta_path), exist_ok=True)
    json.dump(meta, open(meta_path, "w"), indent=1)
    print("done:", ", ".join(l["id"] for l in meta["layers"]) or "nothing", flush=True)


if __name__ == "__main__":
    main()
