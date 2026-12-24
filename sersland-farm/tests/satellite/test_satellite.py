#!/usr/bin/env python3
"""Checks the satellite pictures, their list and the panel.   python3 tests/satellite/test_satellite.py
Needs Pillow. The panel check runs test_component.js, which needs node and Playwright, and is skipped without them."""
import datetime, json, os, re, shutil, subprocess, unittest
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DIR = os.path.join(ROOT, "data", "satellite")
MAX_BYTES = 3_000_000


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


META = json.loads(read("data", "satellite", "satellite.json"))
SCENES = META["scenes"]


class Satellite(unittest.TestCase):
    def test_pictures(self):
        self.assertEqual(sorted(os.listdir(DIR)), sorted([s["file"] for s in SCENES] + ["satellite.json"]), "no missing or stray files")
        for s in SCENES:
            with Image.open(os.path.join(DIR, s["file"])) as im:
                im.load()
                self.assertEqual((im.size, im.mode), ((META["width"], META["height"]), "RGB"), s["file"])
                self.assertGreater(len(im.getcolors(1 << 22)), 1000, s["file"] + " looks blank")

    def test_size(self):
        self.assertLess(sum(os.path.getsize(os.path.join(DIR, f)) for f in os.listdir(DIR)), MAX_BYTES)

    def test_dates(self):
        dates = [s["date"] for s in SCENES]
        self.assertEqual(dates, sorted(set(dates)))
        for s in SCENES:
            d = datetime.date.fromisoformat(s["date"])
            self.assertEqual(s["label"], "%s %d, %d" % (d.strftime("%B"), d.day, d.year))
            self.assertEqual(s["product"].split("_")[3], d.strftime("%Y%m%d"))
            self.assertEqual(s["satellite"], "Landsat %d" % int(s["product"][2:4]))
            self.assertTrue(s["caption"])

    def test_playback(self):
        play = [s for s in SCENES if s["playback"]]
        self.assertEqual(play[0]["date"], "1984-07-07")
        self.assertFalse([s["date"] for s in play if s["winter"] or s["hazy"]])
        self.assertEqual([s["date"] for s in SCENES if s["winter"]], ["1982-11-15", "1983-01-27"])

    def test_tornado_pair(self):
        dates = {s["date"] for s in SCENES}
        pair = next(c for c in META["comparisons"] if c["id"] == "tornado-1987")
        self.assertEqual(pair["dates"], ["1987-07-16", "1987-08-01"])
        self.assertLessEqual(set(pair["dates"]), dates)
        passed = json.loads(read("data", "tornado.geojson"))["features"][0]["properties"]["date"]
        self.assertTrue(pair["dates"][0] < passed < pair["dates"][1])

    def test_bounds(self):
        (s, w), (n, e) = META["bounds"]
        (ms, mw), (mn, me) = json.loads(read("tiles", "layers.json"))["bounds"]
        self.assertTrue(s <= ms and w <= mw and n >= mn and e >= me, "covers the whole map")

    def test_nothing_private(self):
        for name in ("data/satellite/satellite.json", "satellite.js", "satellite.css", "tools/landsat.py"):
            text = read(name)
            self.assertIsNone(re.search(r"/tmp/|scratchpad|handoff|/root/|/home/|[?&](sig|se|st|token)=|scenes\.csv|chatgpt", text, re.I), name)
        for s in SCENES:
            with open(os.path.join(DIR, s["file"]), "rb") as f:
                self.assertIsNone(re.search(rb"EXIF|XMP |ICCP", f.read(64)), s["file"])

    def test_panel(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node is not installed")
        env = dict(os.environ)
        npm = shutil.which("npm")
        if npm and "NODE_PATH" not in env:
            env["NODE_PATH"] = subprocess.run([npm, "root", "-g"], capture_output=True, text=True).stdout.strip()
        if subprocess.run([node, "-e", "require('playwright')"], env=env, capture_output=True).returncode:
            self.skipTest("Playwright is not installed")
        done = subprocess.run([node, os.path.join(HERE, "test_component.js")], env=env, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)


if __name__ == "__main__":
    unittest.main()
