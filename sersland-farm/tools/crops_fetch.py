#!/usr/bin/env python3
"""Download the yearly USDA crop maps (Cropland Data Layer) for the crop history. Used by crops.py.

Three sources, because no single one has the best copy of every year:
  cropscape  CropScape's GetCDLFile service (nassgeodata.gmu.edu) gives a clipped GeoTIFF in seconds. Used for most years.
  release    the national files on www.nass.usda.gov, for years where CropScape still serves an older or coarser copy:
             2008 and 2009 (reissued at 30 m; CropScape gives 56 m) and 2024 and 2025 (made at 10 m; CropScape gives 30 m).
             Each is a zip of 2 to 10 GB. The zip is read as a stream and never stored, and only the part of the picture near
             this latitude is kept while reading, so it takes 5 to 20 minutes a file and about 4 GB of scratch room.
Everything is in USA Albers, EPSG:5070.
"""
import os, re, struct, time, urllib.request, zlib

SERVICE = "https://nassgeodata.gmu.edu/axis2/services/CDLService/GetCDLFile?year=%d&bbox=%d,%d,%d,%d"
RELEASE = "https://www.nass.usda.gov/sites/default/files/Research_and_Science/Cropland/Release/datasets/%d_%dm_cdls.zip"
BOX = (347505, 2255445, 352395, 2262045)       # the map's area and a 300 m margin, on the edges of the 30 m squares
FROM_RELEASE = {2008: 30, 2009: 30, 2024: 10, 2025: 10}


def address(year):
    return RELEASE % (year, FROM_RELEASE[year]) if year in FROM_RELEASE else SERVICE % ((year,) + BOX)


def cropscape(year, path):
    for attempt in range(5):
        try:
            answer = urllib.request.urlopen(SERVICE % ((year,) + BOX), timeout=120).read().decode()
            link = re.search(r"<returnURL>(.*?)</", answer)[1]
            data = urllib.request.urlopen(link, timeout=120).read()
            open(path, "wb").write(data)
            return
        except Exception as e:
            print(year, "try again:", e)
            time.sleep(5)
    raise SystemExit("CropScape did not answer for %d" % year)


def release(url, path, box=BOX):
    """Cut a window from the GeoTIFF inside a zip on the web, reading the zip once from start to finish."""
    import rasterio
    from rasterio.windows import from_bounds
    web = urllib.request.urlopen(url, timeout=120)

    def exact(n):
        got = b""
        while len(got) < n:
            more = web.read(n - len(got))
            if not more:
                raise EOFError(url)
            got += more
        return got
    while True:                                                     # step over the small files at the front of the zip
        head = exact(30)
        assert head[:4] == b"PK\3\4", "not a zip"
        _, _, method, _, _, _, size, _, name, extra = struct.unpack("<HHHHHIIIHH", head[4:])
        name = exact(name).decode()
        exact(extra)
        if name.endswith(".tif"):
            break
        exact(size)
    unpack = zlib.decompressobj(-15) if method == 8 else None
    part, at, keep = path + ".part", 0, None
    with open(part, "wb") as out:
        while not (unpack and unpack.eof):
            raw = web.read(1 << 20)
            if not raw:
                break
            data = unpack.decompress(raw) if unpack else raw
            if keep is None:
                # These files list their blocks at the very end. Keep the start, the end, and the rows around this latitude.
                big = struct.unpack("<H", data[2:4])[0] == 43
                end = struct.unpack("<Q", data[8:16])[0] if big else struct.unpack("<I", data[4:8])[0]
                keep = ((0, 1 << 20), (int(end * .18), int(end * .45)), (end - (1 << 28), 1 << 62)) if end > 1 << 30 else ((0, 1 << 62),)
            for a, b in keep:
                i, j = max(at, a), min(at + len(data), b)
                if i < j:
                    out.seek(i)
                    out.write(data[i - at:j - at])
            at += len(data)
        out.truncate(at)
    with rasterio.open(part) as src:
        window = from_bounds(*box, src.transform).round_offsets().round_lengths()
        cut = src.read(1, window=window)
        assert cut.any(), "the kept part of the file does not reach this farm"
        with rasterio.open(path, "w", driver="GTiff", width=cut.shape[1], height=cut.shape[0], count=1, dtype=cut.dtype, crs=5070,
                           transform=src.window_transform(window), compress="deflate") as dst:
            dst.write(cut, 1)
    os.remove(part)


def fetch(year, folder):
    path = os.path.join(folder, "cdl_%d.tif" % year)
    if not os.path.exists(path):
        print("fetching", year)
        if year in FROM_RELEASE:
            release(address(year), path)
        else:
            cropscape(year, path)
    return path
