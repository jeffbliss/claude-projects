"""Read a window out of a remote tiled GeoTIFF with HTTP range requests.

No GDAL here, so the tile bytes are wrapped in a tiny one-tile TIFF and handed
to Pillow, whose libtiff undoes the compression and the predictor.
"""
import io, struct, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

TYPES = {1: "B", 2: "c", 3: "H", 4: "I", 5: "II", 11: "f", 12: "d", 16: "Q", 17: "q", 18: "Q"}


def fetch(url, start, length):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"Range": "bytes=%d-%d" % (start, start + length - 1),
                                                       "User-Agent": "tile-fetch/1.0"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception:
            if attempt == 3:
                raise


class Cog:
    def __init__(self, url):
        self.url = url
        head = fetch(url, 0, 262144)
        self.bo = bo = "<" if head[:2] == b"II" else ">"
        big = struct.unpack(bo + "H", head[2:4])[0] == 43
        if big:
            off = struct.unpack(bo + "Q", head[8:16])[0]
            n = struct.unpack(bo + "Q", head[off:off + 8])[0]
            p, es, cf, vs = off + 8, 20, "Q", 8
        else:
            off = struct.unpack(bo + "I", head[4:8])[0]
            n = struct.unpack(bo + "H", head[off:off + 2])[0]
            p, es, cf, vs = off + 2, 12, "I", 4
        self.tags = {}
        for i in range(n):
            e = head[p + i * es:p + (i + 1) * es]
            tag, typ = struct.unpack(bo + "HH", e[:4])
            cnt = struct.unpack(bo + cf, e[4:4 + vs])[0]
            fmt = TYPES.get(typ)
            if not fmt:
                continue
            size = struct.calcsize(bo + fmt) * cnt
            if size <= vs:
                raw = e[4 + vs:4 + vs + size]
            else:
                o = struct.unpack(bo + cf, e[4 + vs:4 + 2 * vs])[0]
                raw = head[o:o + size] if o + size <= len(head) else fetch(url, o, size)
            self.tags[tag] = np.frombuffer(raw, dtype=np.dtype(bo + {"B": "u1", "c": "S1", "H": "u2", "I": "u4",
                                           "II": "u4", "f": "f4", "d": "f8", "Q": "u8", "q": "i8"}[fmt]))
        t = self.tags
        self.width, self.height = int(t[256][0]), int(t[257][0])
        self.tw, self.th = int(t[322][0]), int(t[323][0])
        self.bits, self.fmt = int(t[258][0]), int(t.get(339, [1])[0])
        self.compression, self.predictor = int(t[259][0]), int(t.get(317, [1])[0])
        sx, sy = t[33550][0], t[33550][1]
        tie = t[33922]
        self.x0, self.y0, self.res = tie[3] - tie[0] * sx, tie[4] + tie[1] * sy, (sx, sy)
        nd = t.get(42113)
        self.nodata = float(b"".join(nd).rstrip(b"\0").decode()) if nd is not None else None

    def _tile(self, idx):
        off, cnt = int(self.tags[324][idx]), int(self.tags[325][idx])
        if cnt == 0:
            return None
        data = fetch(self.url, off, cnt)
        entries = [(256, 3, self.tw), (257, 3, self.th), (258, 3, self.bits), (259, 3, self.compression),
                   (262, 3, 1), (273, 4, 8 + 2 + 12 * 11 + 4), (277, 3, 1), (278, 3, self.th),
                   (279, 4, cnt), (317, 3, self.predictor), (339, 3, self.fmt)]
        ifd = struct.pack("<H", len(entries))
        for tag, typ, val in entries:
            ifd += struct.pack("<HHI", tag, typ, 1) + (struct.pack("<HH", val, 0) if typ == 3 else struct.pack("<I", val))
        tif = b"II" + struct.pack("<HI", 42, 8) + ifd + struct.pack("<I", 0) + data
        return np.array(Image.open(io.BytesIO(tif)))

    def window(self, xmin, ymin, xmax, ymax):
        """Return (array, x of left edge, y of top edge) covering the box, in the file's coordinates."""
        sx, sy = self.res
        c0 = max(0, int((xmin - self.x0) // sx)); c1 = min(self.width, int((xmax - self.x0) // sx) + 1)
        r0 = max(0, int((self.y0 - ymax) // sy)); r1 = min(self.height, int((self.y0 - ymin) // sy) + 1)
        if c0 >= c1 or r0 >= r1:
            return None
        across = -(-self.width // self.tw)
        tiles = [(ty, tx) for ty in range(r0 // self.th, (r1 - 1) // self.th + 1)
                 for tx in range(c0 // self.tw, (c1 - 1) // self.tw + 1)]
        with ThreadPoolExecutor(6) as pool:
            got = list(pool.map(lambda t: self._tile(t[0] * across + t[1]), tiles))
        ty0, tx0 = tiles[0]
        rows = (tiles[-1][0] - ty0 + 1) * self.th
        cols = (tiles[-1][1] - tx0 + 1) * self.tw
        out = np.full((rows, cols), np.nan, dtype=np.float32)
        for (ty, tx), a in zip(tiles, got):
            if a is not None:
                out[(ty - ty0) * self.th:(ty - ty0 + 1) * self.th, (tx - tx0) * self.tw:(tx - tx0 + 1) * self.tw] = a
        out = out[r0 - ty0 * self.th:r1 - ty0 * self.th, c0 - tx0 * self.tw:c1 - tx0 * self.tw]
        if self.nodata is not None:
            out[out == self.nodata] = np.nan
        return out, self.x0 + c0 * sx, self.y0 - r0 * sy
