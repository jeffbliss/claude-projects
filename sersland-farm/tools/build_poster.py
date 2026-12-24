"""Build the pictures for poster.html from the tiles already in tiles/:
poster/farm.jpg (the 2023 photo with the trail drawn on) and three small panels.

Usage: python3 tools/build_poster.py
"""
import glob, math, os, re, sys
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_tiles as ft

OUT = os.path.join(ft.ROOT, "poster")


def mosaic(layer, z):
    tx0, ty0, tx1, ty1, _ = ft.track_extent()
    f = 2 ** (z - ft.BASE_Z)
    x0, y0, nx, ny = int(tx0 * f), int(ty0 * f), int((tx1 - tx0 + 1) * f), int((ty1 - ty0 + 1) * f)
    im = Image.new("RGB", (nx * ft.TILE, ny * ft.TILE))
    for i in range(nx):
        for j in range(ny):
            p = os.path.join(ft.ROOT, "tiles", layer, str(z), str(x0 + i), "%d.webp" % (y0 + j))
            if os.path.exists(p):
                im.paste(Image.open(p).convert("RGB"), (i * ft.TILE, j * ft.TILE))
    west, south, east, north = ft.tile_bounds(z, x0, y0)[0], ft.tile_bounds(z, x0, y0 + ny - 1)[1], ft.tile_bounds(z, x0 + nx - 1, y0)[2], ft.tile_bounds(z, x0, y0)[3]
    return im, (west, south, east, north)


def square(im, box):
    """Crop to the square around the trail that the poster shows (the tiles cover more ground)."""
    t = ft.track_extent()[4]
    x0, y0 = ft.merc(t[0], t[1])
    x1, y1 = ft.merc(t[2], t[3])
    half = max(x1 - x0, y1 - y0) / 2 * 1.12
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    sx, sy = im.width / (box[2] - box[0]), im.height / (box[3] - box[1])
    px = [round((cx - half - box[0]) * sx), round((box[3] - cy - half) * sy), round((cx + half - box[0]) * sx), round((box[3] - cy + half) * sy)]
    return im.crop(px), (cx - half, cy - half, cx + half, cy + half)


def trail(im, box, width):
    gpx = open(os.path.join(ft.ROOT, "sersland-farm.gpx")).read()
    pts = [ft.merc(float(a), float(b)) for a, b in re.findall(r'<trkpt lat="([^"]+)" lon="([^"]+)"', gpx)]
    sx, sy = im.width / (box[2] - box[0]), im.height / (box[3] - box[1])
    line = [((x - box[0]) * sx, (box[3] - y) * sy) for x, y in pts]
    d = ImageDraw.Draw(im)
    d.line(line, fill=(16, 16, 16), width=width * 2, joint="curve")
    d.line(line, fill=(255, 210, 63), width=width, joint="curve")


def main():
    os.makedirs(OUT, exist_ok=True)
    big, box = square(*mosaic("naip_2023_nc", 17))
    big = big.resize((5400, 5400), Image.LANCZOS)
    trail(big, box, 9)
    big.save(os.path.join(OUT, "farm.jpg"), quality=88, optimize=True, progressive=True)
    for layer, name in (("photo_1930s", "1930s"), ("topo_1906", "1906"), ("lidar_ground", "ground")):
        if not os.path.isdir(os.path.join(ft.ROOT, "tiles", layer)):
            continue
        im, b = square(*mosaic(layer, 16))
        im = im.resize((1700, 1700), Image.LANCZOS)
        trail(im, b, 4)
        im.save(os.path.join(OUT, name + ".jpg"), quality=86, optimize=True)
    for p in sorted(glob.glob(os.path.join(OUT, "*.jpg"))):
        print(os.path.basename(p), round(os.path.getsize(p) / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
