#!/usr/bin/env python3
"""Write data/route.json, the recorded route as the maps draw it, from sersland-farm.gpx. The GPX itself is only for download.

Usage: python3 tools/route.py
Format: {"date": the recording's date in Iowa, "segments": [[lat, lon, then the change to each next point ...], ...]},
in millionths of a degree. The file carries no times beyond the date.
"""
import datetime, json, os, xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo
ROOT = os.environ.get("FARM") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NS = {"g": "http://www.topografix.com/GPX/1/1"}
gpx = ET.parse(os.path.join(ROOT, "sersland-farm.gpx")).getroot()
when = datetime.datetime.fromisoformat(gpx.find("g:metadata/g:time", NS).text.replace("Z", "+00:00"))
segments = []
for seg in gpx.iter("{%s}trkseg" % NS["g"]):
    out, last = [], (0, 0)
    for p in seg.findall("g:trkpt", NS):
        at = round(float(p.get("lat")) * 1e6), round(float(p.get("lon")) * 1e6)
        out += [at[0] - last[0], at[1] - last[1]]
        last = at
    if out:
        segments.append(out)
with open(os.path.join(ROOT, "data", "route.json"), "w") as f:
    json.dump({"date": when.astimezone(ZoneInfo("America/Chicago")).date().isoformat(), "segments": segments}, f, separators=(",", ":"))
