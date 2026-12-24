#!/usr/bin/env python3
"""Checks tools/import_naip.py with made-up photo sheets.   python3 tests/import_naip/test_import_naip.py

The sheets are built in a temporary folder from a blend of two published photos, so they show the real
roads and fields but match no real year. Nothing is written to the site: every run uses --out.
Needs what the importer needs. Takes a few minutes."""
import contextlib, hashlib, io, json, re, sys, tempfile, unittest, zipfile
from pathlib import Path
import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import ColorInterp
from rasterio.transform import from_bounds, from_origin
from rasterio.warp import Resampling, reproject

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import fetch_tiles as ft
import import_naip
import import_naip_check as check

UTM = "EPSG:26915"
# West, south, east, north in UTM: two wide sheets that overlap by 300 m at latitude 43.25 and cover the map.
NORTH, SOUTH = (605000, 4789200, 611000, 4793800), (605000, 4785000, 611000, 4789500)
FAR = (560000, 4789200, 562000, 4791200)
NAMES = {"n": "n_4309143_se_15_%s_20060718.tif", "s": "n_4309151_ne_15_%s_20060718.tif"}


def site_state():
    """Every tile folder and the manifest's importer entries, to prove the site was left alone."""
    ids = [l["id"] for l in json.loads((ROOT / "tiles/layers.json").read_text())["layers"]]
    return sorted(p.name for p in (ROOT / "tiles").iterdir() if p.name.startswith("naip_")), [i for i in ids if i.startswith("naip_")]


class Importer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.before = site_state()
        cls.tmp = tempfile.TemporaryDirectory()
        cls.ext = ft.track_extent()[:4]
        a, b = (np.asarray(check.published(str(ROOT), "naip_%d_nc" % y, cls.ext), np.float32) for y in (2008, 2011))
        rgb = (a * 0.5 + b * 0.5)
        green = rgb[..., 1:2]
        # Infrared: bright where the photo is greener than it is red, as plants are.
        nir = np.clip(90 + 4 * (green - rgb[..., :1]), 5, 250)
        cls.ground = np.moveaxis(np.concatenate([rgb, nir], 2).clip(4, 250).astype(np.uint8), -1, 0)
        w, s = ft.tile_bounds(16, cls.ext[0], cls.ext[3])[:2]
        e, n = ft.tile_bounds(16, cls.ext[2], cls.ext[1])[2:]
        cls.box = (w, s, e, n)
        cls.grid = from_bounds(w, s, e, n, cls.ground.shape[2], cls.ground.shape[1])

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()
        assert site_state() == cls.before, "the test changed the site's tiles"

    def folder(self):
        return Path(tempfile.mkdtemp(dir=self.tmp.name))

    def sheet(self, path, box, pixel=2, bands=3, move=(0, 0), hole=None, order=None, alpha=False, driver="GTiff", crs=UTM):
        w, h = int((box[2] - box[0]) / pixel), int((box[3] - box[1]) / pixel)
        out = np.zeros((bands, h, w), np.uint8)
        # Outside the map the ground is unknown, so carry the edge colour on rather than leave it black.
        pad = 700
        ground = np.pad(self.ground[:bands], ((0, 0), (pad, pad), (pad, pad)), mode="edge")
        reproject(ground, out, src_transform=self.grid * rasterio.Affine.translation(-pad, -pad), src_crs="EPSG:3857",
                  dst_transform=from_origin(box[0], box[3], pixel, pixel), dst_crs=UTM, resampling=Resampling.bilinear)
        if hole:
            x0, y0, x1, y1 = hole
            out[:, int((box[3] - y1) / pixel):int((box[3] - y0) / pixel), int((x0 - box[0]) / pixel):int((x1 - box[0]) / pixel)] = 0
        if order:
            out = out[order]
        extra = {"QUALITY": 100, "REVERSIBLE": "YES"} if driver == "JP2OpenJPEG" else {"photometric": "RGB"}
        if alpha:
            extra["ALPHA"] = "YES"
        with rasterio.open(path, "w", driver=driver, width=w, height=h, count=out.shape[0], dtype="uint8", crs=crs,
                           transform=from_origin(box[0] + move[0], box[3] + move[1], pixel, pixel), **extra) as dst:
            dst.write(out)
        if alpha:
            with rasterio.open(path) as made:
                assert made.colorinterp[3] == ColorInterp.alpha
        return path

    def pair(self, folder, name="1", **kw):
        self.sheet(folder / (NAMES["n"] % name), NORTH, **kw)
        self.sheet(folder / (NAMES["s"] % name), SOUTH, **kw)
        return folder

    def run_it(self, source, *more, year=2006, out=None):
        out = out or self.folder()
        text, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(text), contextlib.redirect_stderr(err):
            code = import_naip.main(["--year", str(year), "--input", str(source), "--out", str(out), *more])
        return code, text.getvalue(), err.getvalue(), out

    def check_layer(self, out, entry):
        """The tiles are exactly those the site's own validator expects, and the counts are true."""
        files = {tuple(int(v) for v in (p.parts[-3], p.parts[-2], p.stem)): p for p in (out / "tiles" / entry["id"]).rglob("*.webp")}
        want = {(z, x, y) for z in range(entry["minZoom"], entry["maxZoom"] + 1)
                for x in range(int(self.ext[0] / 2 ** (16 - z)), int(self.ext[2] / 2 ** (16 - z)) + 1)
                for y in range(int(self.ext[1] / 2 ** (16 - z)), int(self.ext[3] / 2 ** (16 - z)) + 1)}
        self.assertEqual(set(files), want)
        self.assertEqual((entry["tiles"], entry["bytes"]), (len(files), sum(p.stat().st_size for p in files.values())))
        for p in files.values():
            with Image.open(p) as im:
                self.assertEqual(im.size, (512, 512))

    def test_two_metre_colour_sheets(self):
        src = self.pair(self.folder(), "2")
        self.sheet(src / "n_4309999_se_15_2_20060718.tif", FAR)
        self.sheet(src / "n_4309143_se_15_2_20050801.tif", NORTH)
        Image.new("RGB", (389, 512)).save(src / "n_4309143_sw_15_2_20060718.jpg")
        code, text, err, out = self.run_it(src, "--write-manifest")
        self.assertEqual(code, 0, err)
        self.assertIn("outside the map", text)
        self.assertIn("name or metadata says 2005", text)
        self.assertIn("is a preview", text)
        layers = json.loads((out / "tiles/layers.json").read_text())["layers"]
        e = next(l for l in layers if l["id"] == "naip_2006_nc")
        self.assertEqual((e["label"], e["kind"], e["year"], e["flown"], e["maxZoom"], e["minZoom"]),
                         ("2006", "nc", 2006, "2006-07-18", 15, 13))
        self.assertEqual({i["file"]: i["sha256"] for i in e["inputs"]},
                         {n % "2": hashlib.sha256((src / (n % "2")).read_bytes()).hexdigest() for n in NAMES.values()})
        self.assertFalse([l for l in layers if l["id"] == "naip_2006_cir"])
        photos = [l["year"] for l in layers if l["kind"] == "nc"]
        self.assertEqual(photos, sorted(photos, reverse=True))
        self.check_layer(out, e)
        # The picture is the one that went in: right place, right colours, no dark line at the join.
        got = np.asarray(check.published(str(out), "naip_2006_nc", self.ext), np.float32)
        self.assertLess(np.abs(got - np.moveaxis(self.ground[:3], 0, -1)).mean(), 9)
        join = int((self.box[3] - ft.merc(43.25, 0)[1]) / (self.box[3] - self.box[1]) * got.shape[0])
        self.assertGreater(got[join - 120:join + 120].min(-1).mean(1).min(), 40)
        # A second import needs --replace.
        code, _, err, _ = self.run_it(src, out=out)
        self.assertEqual(code, 1)
        self.assertIn("--replace", err)

    def test_one_metre_goes_one_zoom_deeper(self):
        code, _, err, out = self.run_it(self.pair(self.folder(), pixel=1), "--write-manifest")
        self.assertEqual(code, 0, err)
        e = next(l for l in json.loads((out / "tiles/layers.json").read_text())["layers"] if l["id"] == "naip_2006_nc")
        self.assertEqual((e["maxZoom"], e["tiles"]), (16, 170))
        self.check_layer(out, e)

    def test_four_bands_make_an_infrared_layer(self):
        # Labelled "alpha", as some USDA files are: the values must decide.
        code, text, err, out = self.run_it(self.pair(self.folder(), bands=4, alpha=True), "--write-manifest")
        self.assertEqual(code, 0, err)
        self.assertIn("read as near-infrared", text)
        layers = {l["id"]: l for l in json.loads((out / "tiles/layers.json").read_text())["layers"]}
        e = layers["naip_2006_cir"]
        self.assertEqual((e["label"], e["kind"]), ("2006 infrared", "cir"))
        for k in ("nc", "cir"):
            self.check_layer(out, layers["naip_2006_" + k])
        got = np.asarray(check.published(str(out), "naip_2006_cir", self.ext), np.float32)
        self.assertLess(np.abs(got - np.moveaxis(self.ground[[3, 0, 1]], 0, -1)).mean(), 9)

    def test_dry_run_writes_nothing(self):
        out = self.folder()
        shot = self.folder() / "look.jpg"
        code, text, err, _ = self.run_it(self.pair(self.folder()), "--dry-run", "--write-manifest", "--preview", str(shot), out=out)
        self.assertEqual(code, 0, err)
        self.assertIn('"id": "naip_2006_nc"', text)
        self.assertEqual(list(out.iterdir()), [])
        self.assertTrue(shot.exists())

    def test_gaps_are_refused_unless_allowed(self):
        src = self.folder()
        self.sheet(src / (NAMES["n"] % "1"), NORTH, hole=(607000, 4790000, 607600, 4790600))
        self.sheet(src / (NAMES["s"] % "1"), SOUTH)
        code, text, err, out = self.run_it(src)
        self.assertEqual(code, 1)
        self.assertIn("nothing was written", err)
        self.assertEqual(list(out.iterdir()), [])
        code, _, err, out = self.run_it(src, "--allow-gaps", "--write-manifest")
        self.assertEqual(code, 0, err)
        e = next(l for l in json.loads((out / "tiles/layers.json").read_text())["layers"] if l["id"] == "naip_2006_nc")
        self.assertGreater(e["blankPercent"], 0.5)
        self.check_layer(out, e)

    def test_a_missing_sheet_is_a_gap(self):
        src = self.folder()
        self.sheet(src / (NAMES["n"] % "1"), NORTH)
        code, _, err, _ = self.run_it(src)
        self.assertEqual(code, 1)
        for place in ("farm outlines", "recorded route", "west edge", "south edge"):
            self.assertIn(place, err)

    def test_sheets_that_do_not_meet_are_a_gap_at_the_seam(self):
        src = self.folder()
        self.sheet(src / (NAMES["n"] % "1"), (605000, 4789480, 611000, 4793800))
        self.sheet(src / (NAMES["s"] % "1"), (605000, 4785000, 611000, 4789440))
        code, _, err, _ = self.run_it(src)
        self.assertEqual(code, 1)
        self.assertIn("sheet seam", err)

    def test_offset_is_measured_and_a_large_one_refused(self):
        code, text, err, _ = self.run_it(self.pair(self.folder(), move=(8, -6)), "--dry-run")
        self.assertEqual(code, 0, err)
        plain = self.run_it(self.pair(self.folder()), "--dry-run")[1]
        read = lambda t: [float(v) for v in re.search(r"\((-?\d+) east, (-?\d+) north\)", t).groups()]
        moved = np.subtract(read(text), read(plain))
        self.assertLess(np.abs(moved - np.array([8, -6]) / 0.3048).max(), 4)      # feet
        self.assertIn('"accuracyFeet"', text)
        code, _, err, _ = self.run_it(self.pair(self.folder(), move=(24, 0)))
        self.assertEqual(code, 1)
        self.assertIn("feet from", err)

    def test_dates(self):
        src = self.folder()
        self.sheet(src / "n_4309143_se_15_1_20060718.tif", NORTH)
        self.sheet(src / "n_4309151_ne_15_1_20060730.tif", SOUTH)
        self.assertIn('"flown": "2006-07"', self.run_it(src, "--dry-run")[1])
        plain = self.folder()
        self.sheet(plain / "naip_1-1_2n_s_ia191_2006_1.tif", NORTH)
        self.sheet(plain / "south.tif", SOUTH)
        self.assertIn('"flown": null', self.run_it(plain, "--dry-run")[1])
        self.assertIn('"flown": "2006-07-18"', self.run_it(plain, "--dry-run", "--date", "2006-07-18")[1])
        self.assertIn("naip_1-1_2n_s_ia191_2006_1.tif: not used",
                      self.run_it(plain / "naip_1-1_2n_s_ia191_2006_1.tif", year=2005)[2])
        self.assertIn("not in 2006", self.run_it(plain, "--date", "2005-07-18")[2])

    def test_wrong_pictures_are_refused(self):
        real = self.folder()
        keep = self.ground
        type(self).ground = np.moveaxis(np.asarray(check.published(str(ROOT), "naip_2009_nc", self.ext)), -1, 0).copy()
        try:
            self.pair(real)
        finally:
            type(self).ground = keep
        self.assertIn("same photo as the published 2009", self.run_it(real)[2])
        self.assertIn("look like infrared", self.run_it(self.pair(self.folder(), bands=4, order=[3, 0, 1]))[2])
        self.assertIn("preview or a reduced copy", self.run_it(self.pair(self.folder(), pixel=10))[2])
        self.assertIn("None of these files", self.run_it(self.pair(self.folder()), year=2007)[2])

    def test_zip_of_jpeg2000_mosaic_and_missing_grid(self):
        src = self.folder()
        whole = (NORTH[0], SOUTH[1], NORTH[2], NORTH[3])
        self.sheet(src / "county.jp2", whole, driver="JP2OpenJPEG")
        with zipfile.ZipFile(src / "inner.zip", "w") as z:
            z.write(src / "county.jp2", "../../escape/county.jp2")
        with zipfile.ZipFile(src / "outer.zip", "w") as z:
            z.write(src / "inner.zip", "inner.zip")
        code, text, err, _ = self.run_it(src / "outer.zip", "--dry-run")
        self.assertEqual(code, 0, err)
        self.assertIn("one file, no joins", text)
        bare = self.folder()
        self.sheet(bare / "a.tif", whole, crs=None)
        self.assertIn("--crs EPSG:26915", self.run_it(bare)[2])
        self.assertEqual(self.run_it(bare, "--dry-run", "--crs", UTM)[0], 0)

    def test_converted_mrsid_with_an_unnamed_grid_and_white_as_no_data(self):
        src = self.folder()
        p = self.sheet(src / "naip_1-1_2n_s_ia191_2006_1.tif", (NORTH[0], SOUTH[1], NORTH[2], NORTH[3]),
                       crs='LOCAL_CS["unnamed",UNIT["unknown",1]]')
        with rasterio.open(p, "r+") as f:
            f.nodata = 255
            f.write(np.full((3, 5, 5), 255, np.uint8), window=rasterio.windows.Window(1500, 2000, 5, 5))     # a white roof
        self.assertIn("--crs EPSG:26915", self.run_it(src)[2])
        code, text, err, _ = self.run_it(src, "--dry-run", "--crs", UTM)
        self.assertEqual(code, 0, err)
        with rasterio.open(p, "r+") as f:
            f.write(np.full((3, 60, 60), 255, np.uint8), window=rasterio.windows.Window(1500, 2000, 60, 60))  # a hole
        self.assertIn("whole map", self.run_it(src, "--crs", UTM)[2])

    def test_mrsid_and_empty_folders_get_plain_messages(self):
        src = self.folder()
        self.assertIn("No GeoTIFF", self.run_it(src)[2])
        (src / "ortho_1-1_1n_s_ia191_2006_1.sid").write_bytes(b"msid" + bytes(64))
        with rasterio.Env() as env:
            if "MrSID" in env.drivers():
                self.skipTest("this computer can read MrSID")
        code, _, err, _ = self.run_it(src)
        self.assertEqual(code, 1)
        self.assertIn("mrsidgeodecode", err)


if __name__ == "__main__":
    unittest.main(verbosity=2, warnings="ignore")
