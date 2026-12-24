#!/usr/bin/env python3
"""Checks the crop history: its data, the panel and the printed cards.   python3 tests/crops/run.py
The browser checks run test_browser.js, which needs node and Playwright, and are skipped without them."""
import json, os, re, shutil, subprocess, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
IDS = ["corn", "soybeans", "hay", "grain", "grass", "woods", "other"]


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


DATA = json.loads(read("data", "crops", "crops.json"))
FIELDS = [f["properties"] for f in DATA["fields"]["features"]]
CHECKED = json.loads(read("tools", "crops_checked.json"))["fields"]


class Crops(unittest.TestCase):
    def test_years(self):
        self.assertEqual([y["year"] for y in DATA["years"]], list(range(2000, 2026)))
        for y in DATA["years"]:
            self.assertIn(y["meters"], (10, 30, 56))
            self.assertRegex(y["sha256"], r"^[0-9a-f]{64}$")
            self.assertRegex(y["fetched"], r"^\d{4}-\d\d-\d\d$")
            self.assertRegex(y["source"], r"^https://(nassgeodata\.gmu\.edu|www\.nass\.usda\.gov)/")

    def test_fields(self):
        self.assertEqual([p["field"] for p in FIELDS], list(range(1, len(FIELDS) + 1)))
        for p in FIELDS:
            self.assertGreaterEqual(p["acres"], DATA["smallest"])
            self.assertTrue(len(p["shares"]) == len(p["reading"]) == len(DATA["years"]))
            for y, s, r in zip(DATA["years"], p["shares"], p["reading"]):
                self.assertEqual((len(s), sum(s)), (len(IDS), 100), (p["field"], y["year"]))
                self.assertEqual(not r, str(y["year"]) in p["left"], "a year is read or has a reason, never both")
                self.assertLessEqual(len(r), 3)
            self.assertTrue(set(p["left"].values()) <= set(DATA["why"]))
            self.assertTrue(90 <= sum(s["percent"] for s in p["soils"]) <= 102, p["field"])
            self.assertTrue(5 <= p["csr2"] <= 100)

    def test_photo_check(self):
        """Years the photos contradict are left out, and at least 40 field-years were checked."""
        photo_years = {str(y["year"]) for y in DATA["years"] if y["photo"]}
        n = 0
        for p in FIELDS:
            seen = CHECKED[str(p["field"])]["years"]
            self.assertEqual(set(seen), photo_years)
            for year, verdict in seen.items():
                n += 1
                if verdict in ("grass", "woods"):
                    self.assertEqual(p["left"].get(year), verdict)
        self.assertGreaterEqual(n, 40)

    def test_totals(self):
        for i, total in enumerate(DATA["farm"]["byYear"]):
            for k, name in enumerate(IDS):
                want = sum(p["acres"] * p["shares"][i][k] / 100 for p in FIELDS if p["reading"][i])
                self.assertAlmostEqual(total[name], want, delta=.06)
            self.assertAlmostEqual(sum(total.values()), DATA["farm"]["acres"], delta=.5)
        self.assertAlmostEqual(DATA["farm"]["acres"], sum(p["acres"] for p in FIELDS), delta=.05)

    def test_acres_against_farm(self):
        """The fields should be most of the farm that is not woods, and never more than it."""
        stats = json.loads(read("data", "stats.json"))
        open_land = stats["farm"]["mappedAcres"] - stats["trees"]["wooded"]["farm"]["acres"]
        self.assertTrue(.75 * open_land < DATA["farm"]["acres"] < open_land, (DATA["farm"]["acres"], open_land))

    def test_groups(self):
        self.assertEqual([g["id"] for g in DATA["groups"]], IDS)
        self.assertEqual(len({g["letter"] for g in DATA["groups"]}), len(IDS))
        used = {k for p in FIELDS for r in p["reading"] for k in r}
        self.assertTrue(used <= set(IDS) | {"green"}, used)

    def test_frozen_numbers(self):
        """Field numbers are on printed cards. The middle of each field must stay inside the outline that has its number."""
        from shapely.geometry import Point, Polygon
        from pyproj import Transformer
        rough = json.loads(read("tools", "crops_outlines.json"))["fields"]
        self.assertEqual([f["field"] for f in rough], [p["field"] for p in FIELDS])
        utm = Transformer.from_crs(4326, 26915, always_xy=True).transform
        for f, p in zip(rough, FIELDS):
            x, y = utm(p["label"][1], p["label"][0])
            self.assertTrue(Polygon(f["ring"]).buffer(0).contains(Point(x - 600000, y - 4780000)), p["field"])

    def test_words(self):
        words = " ".join([DATA["caveat"], DATA["stripNote"], DATA["outlineNote"], DATA["method"], DATA["checkNote"], *DATA["why"].values(), *(p["summary"] + p["photos"] for p in FIELDS)])
        text = words + read("crops.js") + read("fields.js") + read("fields.html")
        self.assertIsNone(re.search(r"(?i)\b(wells?|owners?|deed(ed)?|CSR|NDVI|raster|pixel counts?|farmstead|street)\b", text.replace("-owner", "")))
        self.assertIn("not the farm's records", DATA["caveat"])
        self.assertIn('content="noindex"', read("fields.html"))
        for link in re.findall(r'(?:src|href)="((?!https?:)[^"]+\.(?:js|css|json)[^"]*)"', read("fields.html")):
            self.assertIn("?v=", link)

    def test_size(self):
        folder = os.path.join(ROOT, "data", "crops")
        self.assertEqual(os.listdir(folder), ["crops.json"])
        self.assertLess(os.path.getsize(os.path.join(folder, "crops.json")), 1_500_000)

    def test_browser(self):
        if not shutil.which("node"):
            self.skipTest("node is not installed")
        env = dict(os.environ)
        env.setdefault("NODE_PATH", subprocess.run(["npm", "root", "-g"], capture_output=True, text=True).stdout.strip())
        done = subprocess.run(["node", os.path.join(HERE, "test_browser.js")], capture_output=True, text=True, env=env, timeout=300)
        if "Cannot find module 'playwright'" in done.stderr:
            self.skipTest("Playwright is not installed")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)


if __name__ == "__main__":
    unittest.main()
