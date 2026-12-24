"""Find, open and inspect the photo files given to import_naip.py."""
import glob, hashlib, os, re, shutil, zipfile
from dataclasses import dataclass, field
import numpy as np
import rasterio
from pyproj import CRS, Transformer
from rasterio.enums import ColorInterp
from rasterio.windows import from_bounds as window_from_bounds
from scipy import ndimage

RASTERS = (".tif", ".tiff", ".jp2", ".j2k")
SIDECARS = (".tfw", ".tifw", ".j2w", ".jpw", ".wld", ".prj", ".xml", ".txt", ".ovr", ".msk")
DRIVERS = {".tif": "GTiff", ".tiff": "GTiff", ".jp2": "JP2OpenJPEG", ".j2k": "JP2OpenJPEG", ".sid": "MrSID"}
MAX_UNZIPPED = 60e9
FARM_CRS = 26915                    # NAD83 / UTM zone 15N, the grid Iowa's photos are delivered on
# One quarter quad: n_4309143_se_15_1_20060718.tif, or m_... for four-band files. Any later date is a version.
QUAD = re.compile(r"[a-z]{0,2}_?(\d{7})_(ne|nw|se|sw)_(\d{2})_([0-9.hm]+)_(\d{8})", re.I)
# One county: ortho_1-1_1n_s_ia191_2006_1 or naip_1-1_2n_s_ia191_2004_1
COUNTY = re.compile(r"(?:ortho|naip)_\S*?_[a-z]{2}(\d{3})_(\d{4})", re.I)

SID_HELP = """This is a MrSID file (.sid), and the reader installed here cannot open that format.
If it is inside a zip, unzip it first. Convert it once with either of these free tools, then run this command again on the .tif it makes:
  1. mrsidgeodecode, from the free "MrSID Decode SDK" published by Extensis (formerly LizardTech):
       mrsidgeodecode -i COUNTY.sid -o COUNTY.tif -of tifg
  2. OSGeo4W for Windows (the installer that comes with QGIS) with its "gdal-mrsid" package:
       gdal_translate -of GTiff -a_srs EPSG:26915 -projwin 605900 4792800 611000 4786200 COUNTY.sid COUNTY.tif
     (-projwin keeps only the land around the farm, so the result is small)
Or fetch the quarter-quad GeoTIFFs instead, which need no conversion.
File: %s"""


class Stop(Exception):
    """Something the person running the import has to sort out. The message says what."""


@dataclass
class Photo:
    path: str
    crs: object
    size: tuple
    bounds: tuple                   # in the file's own grid
    pixel: float                    # metres on the ground
    colours: tuple                  # band numbers of red, green, blue
    infrared: int                   # band number, or 0
    mask_band: int                  # band number of a see-through mask, or 0
    nodata: object
    day: str                        # YYYYMMDD, or ""
    day_from: str
    file_year: int
    notes: list = field(default_factory=list)

    @property
    def name(self):
        return os.path.basename(self.path)


def unpack(archive, into, depth=0):
    """Copy the photos and their side files out of a zip, one folder per archive, ignoring any paths inside it."""
    if not zipfile.is_zipfile(archive):
        raise Stop("This zip file is damaged or not finished downloading: %s" % archive)
    folder = os.path.join(into, "%03d" % len(os.listdir(into)))
    os.makedirs(folder)
    with zipfile.ZipFile(archive) as z:
        wanted = [i for i in z.infolist() if not i.is_dir()
                  and i.filename.lower().endswith(RASTERS + SIDECARS + (".sid", ".zip"))]
        if sum(i.file_size for i in wanted) > MAX_UNZIPPED:
            raise Stop("This zip file unpacks to more than %d GB: %s" % (MAX_UNZIPPED / 1e9, archive))
        for i in wanted:
            target = os.path.join(folder, os.path.basename(i.filename.replace("\\", "/")))
            with z.open(i) as src, open(target, "wb") as dst:
                shutil.copyfileobj(src, dst)
    found = files_in(folder)
    for inner in [p for p in found if p.lower().endswith(".zip")]:
        if depth < 2:
            found += unpack(inner, into, depth + 1)
    return found


def files_in(folder):
    return sorted(p for p in glob.glob(os.path.join(glob.escape(folder), "**", "*"), recursive=True) if os.path.isfile(p))


def find(source, scratch):
    """Every photo file in a folder, a zip or a single path. Returns (paths, notes)."""
    if not os.path.exists(source):
        raise Stop("There is nothing at %s" % source)
    paths = files_in(source) if os.path.isdir(source) else [source]
    for p in [p for p in paths if p.lower().endswith(".zip")]:
        paths += unpack(p, scratch)
    rasters, sids, notes, seen = [], [], [], set()
    for p in paths:
        ext, stem = os.path.splitext(p)[1].lower(), os.path.splitext(os.path.basename(p))[0].lower()
        if ext == ".sid":
            sids.append(p)
        elif ext in (".jpg", ".jpeg", ".png", ".gif"):
            notes.append("%s: ignored. A picture like this is a preview, not the original photo." % os.path.basename(p))
        elif ext in RASTERS:
            if stem in seen:
                notes.append("%s: ignored, a second copy of a sheet already found." % os.path.basename(p))
            else:
                seen.add(stem)
                rasters.append(p)
    with rasterio.Env() as env:
        can_read_sid = "MrSID" in env.drivers()
    if sids and can_read_sid:
        rasters += [p for p in sids if os.path.splitext(os.path.basename(p))[0].lower() not in seen]
    elif sids and not rasters:
        raise Stop(SID_HELP % os.path.basename(sids[0]))
    elif sids:
        notes += ["%s: ignored. MrSID cannot be read here, and other files were supplied." % os.path.basename(p) for p in sids]
    if not rasters:
        raise Stop("No GeoTIFF, JPEG2000 or MrSID photo was found in %s" % source + "".join("\n  " + n for n in notes))
    return rasters, notes


def sidecar_day(path):
    """The one photo date in an FGDC metadata file beside the photo, or "" when it gives a range or none."""
    stem = os.path.splitext(path)[0]
    for p in (stem + ".xml", path + ".xml", stem + ".txt"):
        if not os.path.exists(p):
            continue
        text = open(p, encoding="utf-8", errors="replace").read(2000000)
        block = re.search(r"<timeperd>(.*?)</timeperd>", text, re.S | re.I)
        if not block:
            continue
        days = set(re.findall(r"<(?:caldate|begdate|enddate)>\s*(\d{4}-?\d{2}-?\d{2})\s*<", block.group(1), re.I))
        if len(days) == 1:
            return days.pop().replace("-", "")
    return ""


def pick_bands(src, forced):
    """Which bands are red, green, blue, near-infrared and mask. Returns (colours, infrared, mask, notes)."""
    if forced:
        if max(forced) > src.count:
            raise Stop("--bands names band %d but %s has %d" % (max(forced), src.name, src.count))
        return tuple(forced[:3]), (forced[3] if len(forced) > 3 else 0), 0, ["band order given by hand"]
    if src.count not in (3, 4, 5):
        raise Stop("%s has %d band(s). A colour photo has 3, or 4 with near-infrared." % (src.name, src.count))
    ci, notes, mask, infrared = src.colorinterp, [], 0, 0
    names = {ColorInterp.red: 0, ColorInterp.green: 1, ColorInterp.blue: 2}
    order = [0, 0, 0]
    for i, c in enumerate(ci, 1):
        if c in names:
            order[names[c]] = i
    colours = tuple(order) if all(order) else (1, 2, 3)
    for b in range(1, src.count + 1):
        if b in colours:
            continue
        # A fourth band is a see-through mask only if it holds nothing but on and off. USDA's
        # four-band files are sometimes labelled "alpha" by mistake, so the values decide.
        step = max(1, max(src.shape) // 1500)
        values = np.unique(src.read(b, out_shape=(src.height // step, src.width // step)))
        if len(values) <= 2 and set(values.tolist()) <= {0, 1, 255}:
            mask = b
            notes.append("band %d is a mask, not near-infrared" % b)
        elif not infrared:
            infrared = b
            if ci[b - 1] == ColorInterp.alpha:
                notes.append("band %d is labelled as a mask but holds real values, so it is read as near-infrared" % b)
    return colours, infrared, mask, notes


def inspect(path, crs, bands):
    driver = DRIVERS[os.path.splitext(path)[1].lower()]
    try:
        src = rasterio.open(path, driver=driver)
    except rasterio.errors.RasterioIOError as e:
        raise Stop("This file will not open as %s: %s\n  %s" % (driver, path, e))
    with src:
        named = CRS.from_user_input(src.crs) if src.crs else None
        if named is not None and not (named.is_projected or named.is_geographic):
            named = None            # MrSID converters often write "unnamed" in place of the grid
        if named is None and not crs:
            raise Stop("%s does not say which map grid it is on. Iowa's USDA photos use NAD83 / UTM zone 15N.\n"
                       "If its paperwork agrees, run again with --crs EPSG:26915" % path)
        grid = CRS.from_user_input(crs) if crs else named
        if src.transform.is_identity:
            raise Stop("%s has no position in it. Put its world file (.tfw or .j2w) beside it." % path)
        if any(t != "uint8" for t in src.dtypes):
            raise Stop("%s stores %s values. The originals are 8-bit." % (path, src.dtypes[0]))
        colours, infrared, mask, notes = pick_bands(src, bands)
        if crs:
            notes.append("map grid given by hand" + (", in place of the file's own %s" % named.name if named is not None and named != grid else ""))
        # Real pixel size on the ground, whatever units the file uses.
        to_utm = Transformer.from_crs(grid, FARM_CRS, always_xy=True)
        r, c = src.height // 2, src.width // 2
        x, y = to_utm.transform(*zip(src.transform * (c, r), src.transform * (c + 1, r)))
        pixel = float(np.hypot(x[1] - x[0], y[1] - y[0]))
        quad, county = QUAD.search(os.path.basename(path)), COUNTY.search(os.path.basename(path))
        day, day_from = (quad.group(5), "file name") if quad else ("", "")
        if not day:
            day = sidecar_day(path)
            day_from = "metadata file" if day else ""
        year = int(quad.group(5)[:4]) if quad else int(county.group(2)) if county else int(day[:4]) if day else 0
        return Photo(path, grid, (src.width, src.height), tuple(src.bounds), pixel, colours, infrared, mask,
                     src.nodata, day, day_from, year, notes)


def blank(bands, valid, nodata):
    """Pixels with no photo in them: outside the file's mask, or part of a solid black or white patch.
    Small pure-black or pure-white spots are real shadow and glare, and stay, even when the file
    names that colour as its "no data" value."""
    out = ~valid
    for solid, least in ((bands.max(0) <= 3, 400), (bands.min(0) >= 254, 400 if nodata == 255 else 4000)):
        solid = solid & valid
        if solid.any():
            lab, n = ndimage.label(solid)
            out |= (np.bincount(lab.ravel(), minlength=n + 1) >= least)[lab] & solid
    return out


def read_part(photo, mercator_box):
    """Read only the part of a photo near the map. Returns (bands, valid, transform), or None if it is all blank."""
    box = Transformer.from_crs(3857, photo.crs, always_xy=True).transform_bounds(*mercator_box, densify_pts=41)
    with rasterio.open(photo.path, driver=DRIVERS[os.path.splitext(photo.path)[1].lower()]) as src:
        w = window_from_bounds(*box, transform=src.transform)
        c0, r0 = max(0, int(w.col_off) - 8), max(0, int(w.row_off) - 8)
        c1 = min(src.width, int(w.col_off + w.width) + 9)
        r1 = min(src.height, int(w.row_off + w.height) + 9)
        if c1 - c0 < 2 or r1 - r0 < 2:
            return None
        win = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
        order = list(photo.colours) + ([photo.infrared] if photo.infrared else [])
        bands = src.read(order, window=win)
        if photo.mask_band:
            valid = src.read(photo.mask_band, window=win) > 0
        elif photo.infrared or photo.nodata is not None:
            # GDAL would take a mislabelled infrared band for a mask, and any pixel of the "no data" colour for a hole.
            valid = np.ones(bands.shape[1:], bool)
            if photo.nodata not in (None, 0, 255):
                valid = ~(bands == photo.nodata).all(0)
        else:
            valid = src.dataset_mask(window=win) > 0
        transform = src.window_transform(win)
    valid = ~blank(bands[:3], valid, photo.nodata)
    return (bands, valid, transform) if valid.any() else None


def checksum(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()
