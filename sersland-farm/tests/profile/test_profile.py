#!/usr/bin/env python3
"""Checks data/profile.json against the trip's independently known numbers.   python3 tests/profile/test_profile.py
Standard library only. To check against the private recording as well, set TIMED_GPX to its path."""
import json, math, os, re, unittest
from pathlib import Path
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PATH = os.path.join(ROOT, "data", "profile.json")
TEXT = Path(PATH).read_text(encoding="utf-8")
D = json.loads(TEXT)
MAX_MPH, MAX_GRADE = 26, 36


def undo(values, scale):
    out, v = [], 0
    for x in values:
        v += x
        out.append(v / scale)
    return out


LAT, LON, SEC = undo(D["lat"], 1e6), undo(D["lon"], 1e6), undo(D["sec"], 10)
MILES = [min(i * D["stepMiles"], D["lengthMiles"]) for i in range(D["count"] - 1)] + [D["lengthMiles"]]


def ground_miles(a, b, c, d):
    """Great-circle distance: a different formula from the one that built the file."""
    p, q = math.radians(a), math.radians(c)
    h = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(d - b) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h)) / 1609.344


def gpx():
    text = Path(ROOT, "sersland-farm.gpx").read_text()
    return [(float(a), float(b)) for a, b in re.findall(r'<trkpt lat="([^"]+)" lon="([^"]+)"', text)]


class Profile(unittest.TestCase):
    def test_lists_line_up(self):
        for k in ("lat", "lon", "sec", "ground", "grade", "tree", "mph"):
            self.assertEqual(len(D[k]), D["count"], k)

    def test_distance(self):
        s = D["summary"]["distance"]["value"]
        self.assertAlmostEqual(s, 12.16, delta=.02)
        pts = gpx()
        self.assertAlmostEqual(sum(ground_miles(*a, *b) for a, b in zip(pts, pts[1:])), s, delta=.03)
        self.assertAlmostEqual(sum(ground_miles(a, b, c, d) for a, b, c, d in zip(LAT, LON, LAT[1:], LON[1:])), s, delta=.12)

    def test_time_and_average(self):
        self.assertEqual(D["summary"]["elapsed"]["value"], 5752)
        self.assertAlmostEqual(SEC[-1], 5752, delta=.1)
        self.assertAlmostEqual(D["summary"]["averageMph"]["value"], 7.61, delta=.05)
        s = D["summary"]
        self.assertEqual(s["moving"]["value"] + s["stopped"]["value"], 5752)
        self.assertAlmostEqual(sum(p["seconds"] for p in D["stops"]), s["stopped"]["value"], delta=len(D["stops"]))

    def test_always_forward(self):
        self.assertTrue(all(b > a for a, b in zip(MILES, MILES[1:])))
        self.assertTrue(all(b > a for a, b in zip(SEC, SEC[1:])))
        self.assertEqual(SEC[0], 0)

    def test_speed_plausible(self):
        self.assertGreaterEqual(min(D["mph"]), 0)
        self.assertLessEqual(max(D["mph"]), MAX_MPH)
        self.assertAlmostEqual(max(D["mph"]), D["summary"]["topMph"]["value"], delta=1)
        # The published speeds must add back up to the distance driven.
        moved = sum((a + b) / 2 * (t2 - t1) / 3600 for a, b, t1, t2 in zip(D["mph"], D["mph"][1:], SEC, SEC[1:]))
        self.assertAlmostEqual(moved, 12.16, delta=.4)

    def test_heights_and_grades(self):
        s = D["summary"]
        self.assertAlmostEqual(min(D["ground"]), s["lowFt"]["value"], delta=1)
        self.assertAlmostEqual(max(D["ground"]), s["highFt"]["value"], delta=1)
        self.assertLessEqual(max(map(abs, D["grade"])), MAX_GRADE)
        self.assertTrue(0 <= min(D["tree"]) and max(D["tree"]) < 150)
        self.assertAlmostEqual(s["ascentFt"]["value"] - s["descentFt"]["value"], D["ground"][-1] - D["ground"][0], delta=1.5)
        self.assertTrue(s["ascentFt"]["range"][0] < s["ascentFt"]["value"] < s["ascentFt"]["range"][1])
        for h in D["steepest"]["up"] + D["steepest"]["down"]:
            i, j = (round(h[k] / D["stepMiles"]) for k in ("mile", "endMile"))
            self.assertAlmostEqual((D["ground"][j] - D["ground"][i]) / h["feet"] * 100, h["gradePct"], delta=1.5)

    def test_agrees_with_ribbon(self):
        r = json.loads(Path(ROOT, "ribbon", "ribbon.json").read_text())
        s = D["summary"]
        self.assertEqual((r["climb"], r["low"], r["high"]), (s["ascentFt"]["value"], s["lowFt"]["value"], s["highFt"]["value"]))
        self.assertAlmostEqual(r["woodsShare"] * 100, s["woodsPct"]["value"], delta=1)
        self.assertEqual(len({h["id"] for h in r["sinks"]}), s["sinkholes"]["value"])

    def test_every_total_says_where_it_comes_from(self):
        for k, v in D["summary"].items():
            if isinstance(v, dict) and k != "gpsHeights":
                self.assertIn(v["basis"], ("measured", "calculated", "estimated"), k)
                self.assertTrue(v["how"], k)

    def test_private(self):
        self.assertIsNone(re.search(r"\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2}|\d[TZ]\b|\b[AP]M\b|\bCDT\b", TEXT))
        numbers = [abs(float(n)) for n in re.findall(r"-?\d+(?:\.\d+)?", TEXT)]
        self.assertFalse([n for n in numbers if n > 1e8], "looks like a clock time")
        self.assertNotIn("walk", TEXT.lower())

    def test_small(self):
        self.assertLess(os.path.getsize(PATH), 200 * 1024)

    @unittest.skipUnless(os.environ.get("TIMED_GPX"), "TIMED_GPX not set")
    def test_against_recording(self):
        rows = re.findall(r'<trkpt lat="([^"]+)" lon="([^"]+)">.*?<time>(.*?)</time>', Path(os.environ["TIMED_GPX"]).read_text(), re.S)
        self.assertEqual([(float(a), float(b)) for a, b, _ in rows], gpx())
        t = [datetime.fromisoformat(r[2].replace("Z", "+00:00")).timestamp() for r in rows]
        # Where the trip really was at each recorded second, against where the file puts it.
        import bisect
        worst = 0
        for (a, b, _), when in zip(rows, t):
            i = min(bisect.bisect_left(SEC, when - t[0]), len(SEC) - 1)
            j = max(i - 1, 0)
            u = (when - t[0] - SEC[j]) / (SEC[i] - SEC[j]) if i > j else 0
            worst = max(worst, ground_miles(float(a), float(b), LAT[j] + u * (LAT[i] - LAT[j]), LON[j] + u * (LON[i] - LON[j])) * 5280)
        self.assertLess(worst, 25)


if __name__ == "__main__":
    unittest.main()
