#!/usr/bin/env python3
"""Hill profile and trip playback data for the recorded route: data/profile.json, drawn by profile.js.

The ground, trees, woods, sinkholes and climbing come from build_ribbon.survey(), so the profile and
the trail ribbon always agree. This script adds what the ribbon does not have: time and speed.

Usage:  python3 tools/build_profile.py CACHE_DIR TIMED_GPX
        CACHE_DIR holds geotree.npz, written by lidar_tiles.py
        TIMED_GPX is the original recording with a time on every point. It is private: keep it outside
        the repository. Only seconds since the start and smoothed speed are written out.
Needs numpy, scipy and Pillow.

How the awkward parts of the recording are handled
  Sampling     Points are 0.3 to 313 ft apart, so everything is read again every 4 m (13.1 ft) along the
               line, the same places ribbon.json uses. Longer gaps stay straight lines at a steady speed.
  Same second  Ten points carry the same whole-second time as the point before. Their positions are kept;
               their times are dropped, so no speed is ever worked out across zero seconds.
  Stops        The recorder writes a point only after it has moved, so a stop shows up as a long wait
               between two points close together. Slower than 1 mph is stopped; stops less than 10 s and
               10 m apart are joined; those shorter than 10 s are ignored.
  Speed        Distance against time at one-second steps, smoothed with a 4 s Gaussian (about a
               ten-second average). Point-to-point speeds are never published.
  Heights      GPS heights are used only as a check. Ground heights are from the laser survey.
"""
import json, math, os, re, sys
from datetime import datetime
import numpy as np
from scipy import ndimage
import fetch_tiles as ft
import build_ribbon as ribbon
from lidar_tiles import utm15

MILE, FT, MPH = 1609.344, 3.28084, 2.236936
STEP = 4                # metres between samples
GRADE_OVER = 30         # metres of trail each slope is measured across
STEEP_OVER = 100        # metres: the shortest hill that can be called one of the steepest
STOPPED_MPH, STOP_LEAST, STOP_JOIN_S, STOP_JOIN_M = 1.0, 10, 10, 10
SPEED_SIGMA = 4         # seconds


def read_gpx(path):
    """lat, lon, height (m) and time (s since the first point; NaN without times)."""
    rows = []
    for lat, lon, body in re.findall(r'<trkpt lat="([^"]+)" lon="([^"]+)">(.*?)</trkpt>', open(path).read(), re.S):
        when = re.search(r"<time>(.*?)</time>", body)
        rows.append((float(lat), float(lon), float(re.search(r"<ele>(.*?)</ele>", body)[1]),
                     datetime.fromisoformat(when[1].replace("Z", "+00:00")).timestamp() if when else math.nan))
    a = np.array(rows)
    a[:, 3] -= a[0, 3]
    return a


def find_stops(t, s):
    """[start s, end s, start m, end m] of each stop, from recorded points with distinct times."""
    slow = np.diff(s) / np.diff(t) * MPH < STOPPED_MPH
    stops = []
    for i in np.flatnonzero(slow):
        if stops and t[i] - stops[-1][1] < STOP_JOIN_S and s[i] - stops[-1][3] < STOP_JOIN_M:
            stops[-1][1], stops[-1][3] = t[i + 1], s[i + 1]
        else:
            stops.append([t[i], t[i + 1], s[i], s[i + 1]])
    return [p for p in stops if p[1] - p[0] >= STOP_LEAST]


def steepest(ground, sign, count=3):
    """The steepest stretches STEEP_OVER long that do not overlap: (start metre, percent)."""
    grade = sign * (ground[STEEP_OVER:] - ground[:-STEEP_OVER]) / STEEP_OVER * 100
    out = []
    for _ in range(count):
        i = int(grade.argmax())
        out.append((i, sign * float(grade[i])))
        grade[max(0, i - STEEP_OVER - 50):i + STEEP_OVER + 50] = -np.inf
    return out


def retraced(x, y, stretches):
    """Each stretch driven before: where, where it was driven first, and whether it ran the other way."""
    out = []
    for r in stretches:
        a, b = r["a"], r["b"] - 1

        def earlier(i):
            return int(np.hypot(x[:a - 150] - x[i], y[:a - 150] - y[i]).argmin())
        spots = [earlier(i) for i in np.linspace(a, b, 9).astype(int)]
        out.append((a, b, spots[0], spots[-1], bool(np.median(np.diff(spots)) < 0)))
    return out


def crossings(x, y, again):
    """Places the route cuts across an earlier part of itself, outside the retraced stretches."""
    px, py = x[::STEP], y[::STEP]
    ax, ay, bx, by = px[:-1], py[:-1], px[1:], py[1:]
    skip = 150 // STEP
    hits = []
    for i in range(skip, len(ax)):
        j = slice(0, i - skip)

        def side(ox, oy, qx, qy, rx, ry):
            return (qx - ox) * (ry - oy) - (qy - oy) * (rx - ox)
        hit = ((side(ax[i], ay[i], bx[i], by[i], ax[j], ay[j]) > 0) != (side(ax[i], ay[i], bx[i], by[i], bx[j], by[j]) > 0)) & \
              ((side(ax[j], ay[j], bx[j], by[j], ax[i], ay[i]) > 0) != (side(ax[j], ay[j], bx[j], by[j], bx[i], by[i]) > 0))
        for k in np.flatnonzero(hit):
            later, first = i * STEP, int(k) * STEP
            if any(a - 60 <= later <= b + 60 for a, b, *_ in again):
                continue
            if not hits or later - hits[-1][0] > 60:
                hits.append((later, first))
    return hits


def climb_range(cache, x, y):
    """Total climb (ft) over a spread of reasonable smoothing choices and a trail up to 16 ft to one side."""
    saved = np.load(os.path.join(cache, "geotree.npz"))
    dem, gx, gy = saved["dem"], float(saved["gx"]), float(saved["gy"])
    totals = []
    for path in (3, 6, 10):
        px, py = ribbon.smooth(x, path), ribbon.smooth(y, path)
        for shift, turns in ((0, 1), (5, 8)):
            for k in range(turns):
                a = k * math.pi / 4
                raw = ribbon.sample(dem, gx, gy, px + shift * math.cos(a), py + shift * math.sin(a))
                totals += [ribbon.climbed(ribbon.smooth(raw, s)).sum() * FT for s in (5, 10)]
    return min(totals), max(totals)


def main(cache, timed):
    pub, raw = read_gpx(os.path.join(ft.ROOT, "sersland-farm.gpx")), read_gpx(timed)
    assert len(pub) == len(raw) and np.abs(pub[:, :2] - raw[:, :2]).max() < 1e-7, "the two recordings differ"
    survey = ribbon.survey(cache)
    ux, uy = utm15(raw[:, 1], raw[:, 0])
    s = np.r_[0, np.hypot(np.diff(ux), np.diff(uy)).cumsum()]
    length, ground = survey["length"], survey["ground"]
    assert abs(length - s[-1]) < .01

    keep = np.r_[True, np.diff(raw[:, 3]) > 0]
    assert (np.diff(raw[:, 3]) >= 0).all()
    t, ts = raw[keep, 3], s[keep]
    if not keep[-1]:
        ts[-1] = s[-1]
    stops = find_stops(t, ts)
    clock = np.arange(0, t[-1] + 1)
    pace = ndimage.gaussian_filter1d(np.gradient(np.interp(clock, t, ts)), SPEED_SIGMA, mode="nearest") * MPH

    k = np.minimum(np.arange(0, len(ground) - 1 + STEP, STEP), len(ground) - 1)
    at = k.astype(float)
    at[-1] = length
    lat, lon = np.interp(at, s, raw[:, 0]), np.interp(at, s, raw[:, 1])
    when = np.interp(at, ts, t)
    speed = np.interp(when, clock, pace)
    for a, b, *_ in stops:
        speed[(when >= a) & (when <= b)] = 0
    half = GRADE_OVER // 2
    lo, hi = np.maximum(k - half, 0), np.minimum(k + half, len(ground) - 1)
    grade = (ground[hi] - ground[lo]) / (hi - lo) * 100

    def mi(m):
        return round(float(m) / MILE, 3)

    def fact(value, unit, basis, how):
        return {"value": value, "unit": unit, "basis": basis, "how": how}
    again = retraced(survey["x"], survey["y"], survey["again"])
    cross = crossings(survey["x"], survey["y"], again)
    up = float(survey["climb"].sum() * FT)
    down = up - float(ground[-1] - ground[0]) * FT
    least, most = climb_range(cache, survey["x"], survey["y"])
    still, crept = sum(p[1] - p[0] for p in stops), sum(p[3] - p[2] for p in stops)
    moving = t[-1] - still
    top = int(pace.argmax())
    gps = np.interp(np.arange(len(ground)), s, raw[:, 2])
    gps_jump = np.abs(np.diff(raw[:, 2])).max() * FT
    hills = {}
    for name, sign in (("up", 1), ("down", -1)):
        hills[name] = [{"mile": mi(i), "endMile": mi(i + STEEP_OVER), "feet": round(STEEP_OVER * FT), "gradePct": round(g),
                        "changeFt": round(float(ground[i + STEEP_OVER] - ground[i]) * FT)} for i, g in steepest(ground, sign)]

    summary = {
        "distance": fact(round(length / MILE, 2), "miles", "calculated", "Added up from the recorded GPS positions."),
        "elapsed": fact(round(float(t[-1])), "seconds", "measured", "From the clock in the GPS recording, first point to last."),
        "stopped": fact(round(still), "seconds", "estimated", "Every wait of 10 seconds or more at under 1 mph."),
        "moving": fact(round(moving), "seconds", "estimated", "The whole trip less the stops."),
        "averageMph": fact(round(length / t[-1] * MPH, 1), "mph", "calculated", "Distance divided by the whole time, stops included."),
        "movingMph": fact(round((length - crept) / moving * MPH, 1), "mph", "estimated", "The same, leaving out the stops."),
        "topMph": fact(round(float(pace[top])), "mph", "estimated", "The fastest stretch of about ten seconds. Shorter bursts in the recording cannot be trusted."),
        "topMile": mi(np.interp(top, t, ts)),
        "lowFt": fact(round(float(ground.min()) * FT), "feet", "measured", "Laser survey height of the ground under the route."),
        "highFt": fact(round(float(ground.max()) * FT), "feet", "measured", "Laser survey height of the ground under the route."),
        "ascentFt": dict(fact(round(up), "feet", "estimated", "Laser survey heights along the route, smoothed over about 60 feet; rises and dips under 3.3 feet are left out. Other reasonable choices give %s to %s feet." % (
            format(int(round(least, -1)), ","), format(int(round(most, -1)), ","))), range=[int(round(least, -1)), int(round(most, -1))]),
        "descentFt": fact(round(down), "feet", "estimated", "The climb less the small difference in height between the start and the finish."),
        "woodsPct": fact(round(100 * float(survey["woods"].mean())), "percent", "calculated", "Trees over 10 feet tall cover more than half the ground within about 40 feet."),
        "sinkholes": fact(len({h["id"] for h in survey["sinks"]}), "sinkholes", "calculated", "Those on the state\u2019s map within about 100 feet of the route."),
        "retracedMiles": fact(round(sum(b - a for a, b, *_ in again) / MILE, 1), "miles", "calculated", "Within 40 feet of ground driven earlier in the trip, for at least 260 feet."),
        "gpsHeights": {"largestJumpFt": round(float(gps_jump)), "climbFt": int(round(float(ribbon.climbed(gps).sum()) * FT, -2)),
                       "how": "Heights in the GPS recording are not used. They jump about and would have added up to far too much climbing."},
    }
    data = {
        "about": "Recorded route, side-by-side trip of June 13, 2021. Built by tools/build_profile.py; layout described in profile.js.",
        "stepMiles": STEP / MILE, "lengthMiles": round(length / MILE, 5), "count": len(k),
        "columns": {
            "lat": "GPS position, millionths of a degree: first value, then differences", "lon": "the same",
            "sec": "tenths of a second since the start: first value, then differences. Measured at the recorded points, evenly spread between them",
            "ground": "feet above sea level, laser survey of April 2020 (measured)",
            "grade": "slope in percent across %d feet of trail, uphill positive (calculated)" % round(GRADE_OVER * FT),
            "tree": "feet: tallest tree or roof within 13 feet, laser survey (measured)",
            "mph": "speed smoothed over about ten seconds, 0 while stopped (calculated from the GPS recording)",
            "woods": "[first sample, 1 woods or 0 open] for each stretch (calculated)"},
        "lat": delta(lat * 1e6), "lon": delta(lon * 1e6), "sec": delta(when * 10),
        "ground": [round(float(v) * FT, 1) for v in ground[k]],
        "grade": [int(round(float(v))) for v in grade],
        "tree": [int(round(float(v) * FT)) for v in survey["tree"][k]],
        "mph": [round(float(v), 1) for v in speed],
        "woods": [[a, int(survey["woods"][k[a]])] for a, _ in ribbon.runs(survey["woods"][k])],
        "stops": [{"mile": mi((c + e) / 2), "start": round(float(a)), "seconds": round(float(b - a))} for a, b, c, e in stops],
        "steepest": hills,
        "sinkholes": [{"mile": mi(h["s"]), "id": h["id"], "acrossFt": h["ft"], "historic": h["old"]} for h in survey["sinks"]],
        "retraced": [{"mile": mi(a), "endMile": mi(b), "firstMile": mi(c), "firstEndMile": mi(e), "returnTrip": back} for a, b, c, e, back in again],
        "crossings": [{"mile": mi(a), "firstMile": mi(b)} for a, b in cross],
        "summary": summary, "sinkholesWithinFt": 98,
    }
    assert np.isfinite(speed).all()
    path = os.path.join(ft.ROOT, "data", "profile.json")
    with open(path, "w") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
    print("%s: %.0f KB, %d samples" % (path, os.path.getsize(path) / 1024, len(k)))
    print(json.dumps({q: data[q] for q in ("summary", "stops", "steepest", "retraced", "crossings")}, indent=1))


def delta(values):
    whole = np.round(values).astype(int)
    return [int(whole[0])] + [int(v) for v in np.diff(whole)]


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
