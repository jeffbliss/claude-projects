#!/usr/bin/env python3
"""Add a year of USDA aerial photos (NAIP) to the maps from files on this computer.

    python3 tools/import_naip.py --year 2006 --input ~/Downloads/naip2006 --dry-run --preview /tmp/2006.jpg
    python3 tools/import_naip.py --year 2006 --input ~/Downloads/naip2006 --write-manifest

The first line checks everything and writes nothing to the site. Look at the preview (new photo on
the left, a published one on the right) for cloud, odd colour or stripes, which only an eye can judge.
The second line adds the year. Both maps then show it on their year slider, with no other change.

--input takes a folder, a single file or a zip. Inside may be:
  * quarter-quad sheets, GeoTIFF or JPEG2000. The map needs four:
        4309143 SE and 4309151 NE   the farm itself
        4309143 SW and 4309151 NW   a thin strip along the map's west edge
    For 2006, USGS EarthExplorer lists them as N_4309143_SE_15_1_20060718, N_4309151_NE_15_1_20060718,
    N_4309143_SW_15_1_20060718 and N_4309151_NW_15_1_20060718, so expect names such as
    n_4309143_se_15_1_20060718.tif. In 2004, 2005 and 2007 the dates and sizes in the names differ.
  * every sheet for the county (Winneshiek, FIPS 19191). Only the ones that touch the map are used.
  * one county mosaic. USDA shares these free, with no sign-in, at https://nrcs.app.box.com/v/naip
    in the folder for the year, then "ia":
        naip_1-1_2n_s_ia191_2004_1.zip    32 MB      ortho_1-1_1n_s_ia191_2006_1.zip   534 MB
        naip_1-1_2n_s_ia191_2005_1.zip   117 MB      naip_1-1_2n_s_ia191_2007_1.zip    134 MB
    Each holds one MrSID image (.sid), which usually has to be converted first; the tool says how if so.
    The image does not carry its flight day, but the sheet index in the same zip (the .shp and .dbf) does.
    For the sheets on the farm it says 2004-08-13, 2005-07-13 (the index stamps the whole county 2005-07-10, but the metadata's source list gives July 13 for the farm's sheets), 2006-07-18 and 2007-08-25: give that to
    --date. (In 2007 the western edge of the map, off the farm, was flown on September 4.)
World files (.tfw, .j2w), .prj and .xml files beside a photo are used when present. Preview JPEGs are ignored.

Options
  --date YYYY-MM-DD   the day it was flown, only if the paperwork proves it. Otherwise the day comes from
                      the file names, and if it is not certain the layer is labelled by month or year alone.
  --crs EPSG:26915    map grid, for files that carry none or call it "unnamed" (converted MrSID files do)
  --bands 1,2,3[,4]   red, green, blue and infrared band numbers, if the tool reads them wrongly
  --reference ID      published layer to measure position against (default: nearest colour photo in time)
  --allow-gaps        write the layer even though part of the map would be empty
  --allow-offset      write the layer even though it sits more than 50 feet from the reference
  --replace           overwrite this year if it is already published
  --write-manifest    add the entry to tiles/layers.json as well as printing it
  --out FOLDER        write to FOLDER/tiles instead of the site (used by the tests)

Writes tiles/naip_YEAR_nc and, for four-band files, tiles/naip_YEAR_cir (near-infrared shown as red,
red as green, green as blue, like the published infrared layers). Nothing is sharpened or recoloured.
The original files are never copied into the site: keep them outside this public repository.
After an import, never run the main step of fetch_tiles.py until its LAYERS list names the imported
years: it rebuilds tiles/layers.json from that list and would drop any it does not know.
Needs numpy, scipy, Pillow, rasterio, pyproj and shapely. Tests: python3 tests/import_naip/test_import_naip.py
"""
import argparse, datetime, json, math, os, re, shutil, sys, tempfile
import numpy as np
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject
from scipy import ndimage
import fetch_tiles as ft
import import_naip_check as check
import import_naip_read as read
from import_naip_read import Stop

SITE = ft.ROOT
GROUND = math.cos(math.radians(43.25))      # ground metres per web-mercator metre here
COARSEST = 2.5                              # metres per pixel; NAIP was never coarser than 2
SAME_PHOTO = 0.9                            # different years of the published photos never pass 0.75
MOST_OFFSET_FT = 50
NOTED_OFFSET_FT = 20                        # beyond this the maps show a caution
SOURCE = "USDA Farm Service Agency, National Agriculture Imagery Program"


def arguments(argv):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--year", type=int, required=True)
    p.add_argument("--input", required=True)
    p.add_argument("--date")
    p.add_argument("--crs")
    p.add_argument("--bands")
    p.add_argument("--reference")
    p.add_argument("--preview")
    p.add_argument("--out", default=SITE)
    for flag in ("dry-run", "write-manifest", "allow-gaps", "allow-offset", "replace"):
        p.add_argument("--" + flag, action="store_true")
    a = p.parse_args(argv)
    if a.bands:
        if not re.fullmatch(r"[1-9](,[1-9]){2,3}", a.bands):
            raise Stop("--bands takes three or four band numbers, such as 1,2,3,4")
        a.bands = [int(b) for b in a.bands.split(",")]
    if a.date:
        try:
            when = datetime.date.fromisoformat(a.date)
        except ValueError:
            raise Stop("--date must look like 2006-07-18")
        if when.year != a.year:
            raise Stop("--date %s is not in %d" % (a.date, a.year))
    return a


def top_zoom(pixel):
    """The first zoom whose tiles are at least as fine as the photo: 1 m gives 16, 2 m gives 15."""
    z = ft.MIN_Z
    while ft.tile_size_m(z) / ft.TILE * GROUND > pixel * 1.02:
        z += 1
    return z


def choose(photos, year, mercator_box):
    """Split the photos into those to use and notes on the rest."""
    use, notes = [], []
    for p in photos:
        west, south, east, north = read.Transformer.from_crs(p.crs, 3857, always_xy=True).transform_bounds(*p.bounds, densify_pts=21)
        if p.file_year and p.file_year != year:
            notes.append("%s: not used, its name or metadata says %d" % (p.name, p.file_year))
        elif east <= mercator_box[0] or west >= mercator_box[2] or north <= mercator_box[1] or south >= mercator_box[3]:
            notes.append("%s: not used, outside the map" % p.name)
        elif p.pixel > COARSEST:
            raise Stop("%s has %.1f m pixels. That is a preview or a reduced copy, not the original photo." % (p.name, p.pixel))
        else:
            use.append(p)
    if not use:
        raise Stop("None of these files covers the farm in %d.\n  %s" % (year, "\n  ".join(notes)))
    if max(p.pixel for p in use) > 1.2 * min(p.pixel for p in use):
        raise Stop("These files have different pixel sizes (%s m). Give one set at a time, sharpest first choice."
                   % ", ".join(sorted({"%.1f" % p.pixel for p in use})))
    if len({bool(p.infrared) for p in use}) > 1:
        raise Stop("Some of these files have a near-infrared band and some do not. Give one set at a time.")
    return use, notes


def mosaic(photos, bounds, size):
    """Warp each photo once onto the map grid. Where photos overlap, each pixel comes from the photo
    whose edge is farther away, so the join falls mid-overlap. Returns (bands, have, sheet_at, overlap notes)."""
    w, h = size
    grid = from_bounds(*bounds, w, h)
    count = 4 if photos[0].infrared else 3
    out = np.zeros((count, h, w), np.uint8)
    depth, sheet_at = np.zeros((h, w), np.float32), np.full((h, w), -1, np.int8)
    notes = []
    for i, p in enumerate(photos):
        part = read.read_part(p, bounds)
        if part is None:
            notes.append("  %s: blank over the map" % p.name)
            continue
        bands, valid, transform = part
        # Carry the edge colours a little way into the blanks so the edge pixels do not mix with black.
        bands = np.where(valid, bands, 0)
        for b in bands:
            for _ in range(2):
                spread = ndimage.grey_dilation(b, size=3)
                b[:] = np.where(valid | (b > 0), b, spread)
        warp = lambda a, how: reproject(a, np.zeros(a.shape[:-2] + (h, w), np.uint8), src_transform=transform, src_crs=p.crs,
                                        dst_transform=grid, dst_crs="EPSG:3857", resampling=how, num_threads=4)[0]
        cover = warp(np.where(valid, 255, 0).astype(np.uint8), Resampling.bilinear) >= 128
        new = warp(bands, Resampling.bilinear)
        both = cover & (sheet_at >= 0)
        if both.sum() > 20000:
            notes.append("  " + agreement(p, new, out, both, (bounds[2] - bounds[0]) / w * GROUND))
        reach = ndimage.distance_transform_edt(np.pad(cover, 1, constant_values=True))[1:-1, 1:-1].astype(np.float32)
        take = cover & ((sheet_at < 0) | (reach > depth))
        out[:, take] = new[:, take]
        depth[take], sheet_at[take] = reach[take], i
    return out, sheet_at >= 0, sheet_at, notes


def agreement(photo, new, out, both, metres):
    """How well a photo matches the ones already laid down, where they overlap."""
    ys, xs = np.nonzero(both)
    cut = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
    tone = np.array([0.299, 0.587, 0.114], np.float32)
    a, b = (np.tensordot(tone, x[:3][(slice(None),) + cut].astype(np.float32), 1) for x in (new, out))
    m = both[cut]
    found = []
    for size in (256, 128):
        found = check.patches(a, b, m, metres, size)
        if len(found) >= 3:
            break
    text = "%s: overlaps its neighbours, brightness differs by %.0f of 255 on average" % (photo.name, np.abs(a - b)[m].mean())
    if len(found) < 3:
        return text + ", too little detail to measure the join"
    return text + ", join out by %.1f feet" % math.hypot(*np.median(found, 0))


def flown(photos, sheet_at, farm, given):
    """The flight day if every sheet on the farm agrees, the month if only that agrees, else None (year alone)."""
    if given:
        return given, "given on the command line"
    on_farm = [p for i, p in enumerate(photos) if (farm & (sheet_at == i)).any()]
    days = [p.day for p in on_farm]
    if not days or not all(days):
        return None, "not certain, so labelled by year"
    try:
        for d in days:
            datetime.datetime.strptime(d, "%Y%m%d")
    except ValueError:
        return None, "the date in a file name is not a real day, so labelled by year"
    if len(set(days)) == 1:
        return "%s-%s-%s" % (days[0][:4], days[0][4:6], days[0][6:]), "from the " + on_farm[0].day_from
    if len({d[:6] for d in days}) == 1:
        return "%s-%s" % (days[0][:4], days[0][4:6]), "the sheets on the farm were flown on different days"
    return None, "the sheets on the farm were flown in different months"


def colour_problem(bands, have):
    r, g, b = (float(np.median(x[have])) for x in bands[:3])
    if r > 1.25 * g:
        return "The colours look like infrared, not natural colour (typical red %.0f, green %.0f, blue %.0f)." % (r, g, b)
    if np.abs(bands[0][have].astype(np.int16) - bands[1][have]).mean() < 1:
        return "This photo is black and white, not natural colour."
    return None


def compare(img, have, meta, extent, metres, args):
    """Measure position against published photos and make sure this is not one of them again."""
    small = img.resize((metres["w"], metres["h"]), Image.BOX)
    mask = np.asarray(Image.fromarray(have.astype(np.uint8) * 255).resize(small.size, Image.BOX)) == 255
    new, mark = check.grey(small), check.fingerprint(small)
    colour = [l for l in meta["layers"] if l["kind"] == "nc" and l["id"] != "naip_%d_nc" % args.year]
    if not colour:
        return ["  no published colour photo to compare with"], [], None, small, None
    want = args.reference or min(colour, key=lambda l: (abs(l["year"] - args.year), -l["year"]))["id"]
    if want not in [l["id"] for l in colour]:
        raise Stop("--reference %s is not a published colour photo. Choose from: %s" % (want, ", ".join(l["id"] for l in colour)))
    lines, problems, found, shown = [], [], None, None
    for l in colour:
        same = check.likeness(mark, check.published_fingerprint(SITE, l["id"], extent), mask) if mask.any() else 0
        if same > SAME_PHOTO:
            raise Stop("This is the same photo as the published %s (likeness %.2f of 1). It is not a %d photo."
                       % (l["label"], same, args.year))
        if l["id"] == want:
            shown = check.published(SITE, l["id"], extent)
            found = check.offset(check.patches(new, check.grey(shown), mask, metres["px"]))
            if found is None:
                problems.append("position could not be measured against %s: too few places match" % l["label"])
                lines.append("  " + problems[-1])
            else:
                lines.append("  against %s: typically %.0f feet off (%.0f east, %.0f north), nine squares in ten within %.0f feet, %d squares"
                             % (l["label"], found["typical"], found["east"], found["north"], found["most"], found["squares"]))
                if found["typical"] > MOST_OFFSET_FT:
                    problems.append("the photo sits %.0f feet from %s" % (found["typical"], l["label"]))
    return lines, problems, found, small, shown


def cut(bands, have, layer, top, extent, staging):
    """Cut one layer into tiles in the staging folder, on the same whole tiles as every other layer."""
    tx0, ty0 = extent[:2]
    img = Image.fromarray(np.moveaxis(bands, 0, -1))
    if not have.all():
        img.putalpha(Image.fromarray(have.astype(np.uint8) * 255))
    if top >= ft.BASE_Z:
        x0, y0 = tx0 << (top - ft.BASE_Z), ty0 << (top - ft.BASE_Z)
    else:       # these tiles are larger than the map's edge, so the rest of each one is see-through
        s = 1 << (ft.BASE_Z - top)
        x0, y0, px = tx0 // s, ty0 // s, ft.TILE // s
        ox, oy = (tx0 - x0 * s) * px, (ty0 - y0 * s) * px
        whole = Image.new("RGBA", tuple(-(-n // ft.TILE) * ft.TILE for n in (ox + img.width, oy + img.height)), (0, 0, 0, 0))
        whole.paste(img, (ox, oy))
        img = whole
    keep, ft.ROOT = ft.ROOT, staging
    try:
        return ft.cut_pyramid(img, layer, top, x0, y0)
    finally:
        ft.ROOT = keep


def run(args):
    out_tiles = os.path.join(args.out, "tiles")
    base = "naip_%d_" % args.year
    if any(os.path.exists(os.path.join(out_tiles, base + k)) for k in ("nc", "cir")) and not (args.replace or args.dry_run):
        raise Stop("%d is already there. Add --replace to overwrite it." % args.year)
    with open(os.path.join(SITE, "tiles", "layers.json")) as f:
        meta = json.load(f)
    extent = ft.track_extent()[:4]
    west, south = ft.tile_bounds(ft.BASE_Z, extent[0], extent[3])[:2]
    east, north = ft.tile_bounds(ft.BASE_Z, extent[2], extent[1])[2:]
    bounds = (west, south, east, north)

    with tempfile.TemporaryDirectory(prefix="import_naip_") as scratch:
        unzipped, staging = os.path.join(scratch, "in"), os.path.join(scratch, "out")
        os.makedirs(unzipped)
        paths, notes = read.find(args.input, unzipped)
        photos = [read.inspect(p, args.crs, args.bands) for p in paths]
        photos, more = choose(photos, args.year, bounds)
        print("Files")
        for n in notes + more:
            print("  " + n)
        for p in photos:
            print("  %s\n     grid %s, %d x %d pixels of %.2f m, bounds %s\n     red, green, blue = bands %s; infrared %s; flown %s"
                  % (p.name, p.crs.name, *p.size, p.pixel, ", ".join("%.1f" % b for b in p.bounds), "%d, %d, %d" % p.colours,
                     "band %d" % p.infrared if p.infrared else "none", "%s (%s)" % (p.day, p.day_from) if p.day else "not stated"))
            for n in p.notes:
                print("     " + n)

        top = top_zoom(min(p.pixel for p in photos))
        zoom = 2.0 ** (top - ft.BASE_Z)
        size = tuple(int(n * ft.TILE * zoom) for n in (extent[2] - extent[0] + 1, extent[3] - extent[1] + 1))
        bands, have, sheet_at, notes = mosaic(photos, bounds, size)
        if not have.any():
            raise Stop("These files hold no picture over the map.")
        print("Joins\n" + ("\n".join(notes) or "  one file, no joins"))

        lines, gaps, farm = check.coverage(have, bounds, SITE)
        print("Coverage\n" + "\n".join(lines))
        odd = None if args.bands else colour_problem(bands, have)
        if odd:
            raise Stop(odd + " Check the files, or give the band order with --bands.")
        half = 2.0 ** (check.CHECK_Z - ft.BASE_Z) * ft.TILE
        metres = {"px": ft.tile_size_m(check.CHECK_Z) / ft.TILE * GROUND,
                  "w": int((extent[2] - extent[0] + 1) * half), "h": int((extent[3] - extent[1] + 1) * half)}
        picture = Image.fromarray(np.moveaxis(bands[:3], 0, -1))
        lines, position, found, small, shown = compare(picture, have, meta, extent, metres, args)
        print("Position\n" + "\n".join(lines))
        if args.preview:
            both = Image.new("RGB", (small.width * 2 + 20, small.height), "white")
            both.paste(small, (0, 0))
            if shown:
                both.paste(shown, (small.width + 20, 0))
            both.save(args.preview, quality=88)
            print("Preview\n  %s: new photo left, published photo right" % args.preview)

        if gaps and not args.allow_gaps:
            raise Stop("Part of the map would be empty, so nothing was written:\n  %s\n"
                       "Add the missing sheets, or use --allow-gaps to accept it." % "\n  ".join(gaps))
        if position and not args.allow_offset:
            raise Stop("Nothing was written: %s.\nCheck the files, try another --reference, or use --allow-offset to accept it."
                       % "; ".join(position))

        day, why = flown(photos, sheet_at, farm, args.date)
        print("Date\n  %s (%s)" % (day or args.year, why))
        inputs = [{"file": p.name, "sha256": read.checksum(p.path)} for p in photos]
        entries = []
        kinds = [("nc", str(args.year), bands[:3])]
        if photos[0].infrared:
            kinds.append(("cir", "%d infrared" % args.year, bands[[3, 0, 1]]))
        for kind, label, picture in kinds:
            info = cut(picture, have, base + kind, top, extent, staging)
            entry = {"id": base + kind, "label": label, "kind": kind, "year": args.year, "maxZoom": top, "minZoom": ft.MIN_Z,
                     "via": "import", "flown": day, **info, "source": SOURCE, "inputs": inputs}
            if found and found["typical"] > NOTED_OFFSET_FT:
                entry["accuracyFeet"] = int(math.ceil(found["typical"] / 10) * 10)
            if not have.all():
                entry["blankPercent"] = round(100 * float((~have).mean()), 2)
            entries.append(entry)

        print("Entry for tiles/layers.json\n" + ",\n".join(json.dumps(e, indent=1) for e in entries))
        if args.dry_run:
            print("Dry run: every check passed and nothing was written to the site.")
            return entries
        for k in ("nc", "cir"):         # --replace clears both, so an old infrared layer never outlives its photo
            shutil.rmtree(os.path.join(out_tiles, base + k), ignore_errors=True)
        os.makedirs(out_tiles, exist_ok=True)
        for e in entries:
            shutil.move(os.path.join(staging, "tiles", e["id"]), os.path.join(out_tiles, e["id"]))
        print("Wrote %d tiles, %.1f MB, to %s" % (sum(e["tiles"] for e in entries), sum(e["bytes"] for e in entries) / 1e6, out_tiles))
    if args.write_manifest:
        write_manifest(os.path.join(out_tiles, "layers.json"), meta, entries)
    else:
        print("tiles/layers.json was not changed. The year appears on the maps once the entry above is in it (--write-manifest).")
    oldest = min((l["year"] for l in meta["layers"] if l["kind"] == "nc"), default=args.year)
    if args.year < oldest:
        print('Also check the credits in content.js: they may say the USDA photos begin in %d.' % oldest)
    return entries


def write_manifest(path, meta, entries):
    if os.path.exists(path):
        with open(path) as f:
            meta = json.load(f)
    base = entries[0]["id"].rsplit("_", 1)[0]
    layers = [l for l in meta["layers"] if l["id"] not in (base + "_nc", base + "_cir")]
    # Colour photos are listed newest first, ahead of everything else.
    at = next((i for i, l in enumerate(layers) if l["kind"] not in ("nc", "cir") or l["year"] < entries[0]["year"]), len(layers))
    layers[at:at] = entries
    meta["layers"] = layers
    with open(path + ".tmp", "w") as f:
        json.dump(meta, f, indent=1)
    os.replace(path + ".tmp", path)
    print("Added %s to %s" % (" and ".join(e["id"] for e in entries), path))


def main(argv=None):
    try:
        run(arguments(argv))
    except Stop as e:
        print("\nSTOPPED: %s" % e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
