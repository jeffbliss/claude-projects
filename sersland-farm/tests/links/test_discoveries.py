#!/usr/bin/env python3
"""Checks what the menu and the tour say about the discoveries and the mapped fields against the data as it is now.
   python3 tests/links/test_discoveries.py        from the project folder. Uses shapely and node when they are there.

For each discovery in data/traces.json it works out which field outlines in data/crops/crops.json contain its place
(fields in one piece or several, holes included), prints the whole table, and then checks the expectations listed just
below. Nothing else is typed in: change the data and the table changes with it.

The question is asked three ways, and the answers must agree: by this script's own arithmetic (piece by piece: inside
the outer line and in none of its holes), by shapely, and by the site's own script (crops.js, FarmCrops.fieldAt), which
is the one the map uses. Without shapely or without node that comparison is skipped and says so.

One PASS, FAIL or SKIP line per check; exits with 1 if anything failed."""
import json, math, os, re, shutil, subprocess, sys

# ---- What is expected. Everything else below is computed. ---------------------
DISCOVERIES, FIELDS = 14, 21
IN_ONE_FIELD, IN_NO_FIELD, IN_TWO_OR_MORE = 8, 6, 0
HOME = ("terrace-farmstead", 5)            # this discovery lies in this field
ACRES = 55.7                               # that field, as mapped
MIXED = (19, 26)                           # more than one crop in this many of this many years

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
failed = 0


def load(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return json.load(f)


def check(ok, name, note=""):
    global failed
    failed += not ok
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, (": " + note) if note else ""))
    return ok


crops, traces = load("data", "crops", "crops.json"), load("data", "traces.json")
found, fields = traces["discoveries"], crops["fields"]["features"]


# ---- Which fields hold a place ---------------------------------------------------
def in_ring(ring, x, y):
    """Whether a line from the place to the east crosses the ring an odd number of times."""
    odd = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay):
            odd = not odd
    return odd


def pieces(geometry):
    """The pieces of a field: each a list of rings, the outer line first and then its holes."""
    return {"Polygon": [geometry["coordinates"]], "MultiPolygon": geometry["coordinates"]}[geometry["type"]]


def holds(geometry, lon, lat):
    return any(in_ring(piece[0], lon, lat) and not any(in_ring(hole, lon, lat) for hole in piece[1:]) for piece in pieces(geometry))


def to_edge(geometry, lon, lat):
    """Meters from a place to the nearest outline of a field, holes included."""
    kx, ky, best = 111320.0 * math.cos(math.radians(lat)), 111132.0, float("inf")
    for piece in pieces(geometry):
        for ring in piece:
            for (ax, ay), (bx, by) in zip(ring, ring[1:]):
                px, py, dx, dy = (ax - lon) * kx, (ay - lat) * ky, (bx - ax) * kx, (by - ay) * ky
                t = max(0.0, min(1.0, -(px * dx + py * dy) / (dx * dx + dy * dy))) if dx or dy else 0.0
                best = min(best, math.hypot(px + t * dx, py + t * dy))
    return best


# ---- The table -------------------------------------------------------------------
table = {}
print("Discovery             Field   Nearest outline")
for d in found:
    inside = [f["properties"]["field"] for f in fields if holds(f["geometry"], d["lon"], d["lat"])]
    table[d["id"]] = inside
    meters, nearest = min((to_edge(f["geometry"], d["lon"], d["lat"]), f["properties"]["field"]) for f in fields)
    print("%-20s  %-6s  %d m from the edge of field %d" % (d["id"], ", ".join(map(str, inside)) or "none", round(meters), nearest))
print()

# ---- The checks ------------------------------------------------------------------
check(len(found) == DISCOVERIES, "%d discoveries" % DISCOVERIES, "" if len(found) == DISCOVERIES else "there are %d" % len(found))
check(len(fields) == FIELDS, "%d mapped fields" % FIELDS, "" if len(fields) == FIELDS else "there are %d" % len(fields))
check(len({d["id"] for d in found}) == len(found), "each discovery has its own id")
kinds = [f["geometry"]["type"] for f in fields]
check(set(kinds) <= {"Polygon", "MultiPolygon"}, "field outlines are areas", "%d in one piece, %d in several, %d holes" % (
    kinds.count("Polygon"), kinds.count("MultiPolygon"), sum(len(piece) - 1 for f in fields for piece in pieces(f["geometry"]))))

one = sorted(k for k, v in table.items() if len(v) == 1)
none = sorted(k for k, v in table.items() if not v)
more = sorted(k for k, v in table.items() if len(v) > 1)
check(len(one) == IN_ONE_FIELD, "%d discoveries lie in exactly one field" % IN_ONE_FIELD, "%d do: %s" % (len(one), ", ".join("%s in %d" % (k, table[k][0]) for k in one)))
check(len(none) == IN_NO_FIELD, "%d discoveries lie in no field" % IN_NO_FIELD, "%d do: %s" % (len(none), ", ".join(none)))
check(len(more) == IN_TWO_OR_MORE, "%d discoveries lie in two fields or more" % IN_TWO_OR_MORE, ", ".join("%s in %s" % (k, table[k]) for k in more) if more else "")

name, number = HOME
check(table.get(name) == [number], "%s lies in Field %d" % (name, number), "it lies in %s" % (table.get(name) or "none") if table.get(name) != [number] else "")
home = next((f["properties"] for f in fields if f["properties"]["field"] == number), None)
if check(home is not None, "Field %d exists" % number):
    check(home["acres"] == ACRES, "Field %d is %s acres as mapped" % (number, ACRES), "the data says %s" % home["acres"])
    # Counted from the field's own reading of each year, never from the sentence about it.
    years, mixed = len(home["reading"]), sum(len(r) > 1 for r in home["reading"])
    check(years == len(crops["years"]), "Field %d has a reading for each of the %d years" % (number, len(crops["years"])))
    check((mixed, years) == MIXED, "Field %d: more than one crop in %d of %d years" % ((number,) + MIXED), "counted %d of %d" % (mixed, years))
    said = re.search(r"More than one crop in (\d+) of (?:all |the )?(\d+) years", home["summary"])
    check(bool(said) and (int(said.group(1)), int(said.group(2))) == (mixed, years), "Field %d's summary sentence agrees with that count" % number, home["summary"].split(". ")[0] + ".")

# ---- Two more ways of asking must give the same answers ------------------------
mine = {k: (v[0] if len(v) == 1 else None) for k, v in table.items()}
try:
    from shapely.geometry import Point, shape
    from shapely.validation import make_valid
except ImportError:
    print("SKIP  shapely gives the same fields: shapely is not installed")
else:
    shapes = [(f["properties"]["field"], shape(f["geometry"])) for f in fields]
    check(all(g.is_valid for _, g in shapes), "every field outline is a valid shape", ", ".join("field %d" % n for n, g in shapes if not g.is_valid))
    theirs = {d["id"]: [n for n, g in shapes if make_valid(g).contains(Point(d["lon"], d["lat"]))] for d in found}
    differ = ["%s: here %s, shapely %s" % (k, v or "none", theirs[k] or "none") for k, v in table.items() if v != theirs[k]]
    check(not differ, "shapely gives the same fields for all %d places" % len(table), "; ".join(differ))

node = shutil.which("node")
if not node:
    print("SKIP  crops.js gives the same fields: node is not installed")
else:
    program = """
      const fs = require('fs'), vm = require('vm'), [script, crops, traces] = process.argv.slice(1), window = {};
      vm.runInNewContext(fs.readFileSync(script, 'utf8'), { window });
      const data = JSON.parse(fs.readFileSync(crops, 'utf8'));
      console.log(JSON.stringify(JSON.parse(fs.readFileSync(traces, 'utf8')).discoveries.map((d) => [d.id, window.FarmCrops.fieldAt(data, d.lat, d.lon)])));
    """
    ran = subprocess.run([node, "-e", program, os.path.join(ROOT, "crops.js"), os.path.join(ROOT, "data", "crops", "crops.json"), os.path.join(ROOT, "data", "traces.json")], capture_output=True, text=True, timeout=120)
    if check(ran.returncode == 0, "crops.js runs in node", ran.stderr.strip()[-300:]):
        theirs = dict(json.loads(ran.stdout))
        differ = ["%s: here %s, crops.js %s" % (k, table[k] or "none", theirs.get(k) or "none") for k, v in mine.items() if v != theirs.get(k)]
        check(not differ and len(theirs) == len(table), "crops.js (FarmCrops.fieldAt) gives the same field for all %d places" % len(table), "; ".join(differ))

print()
print("%d failed" % failed if failed else "all passed")
sys.exit(1 if failed else 0)
