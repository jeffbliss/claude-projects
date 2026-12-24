# Checks for this project

Run everything from the project folder. Nothing here is loaded by the site.

## Files, data, privacy and wording

    python3 tests/validate.py            every check
    python3 tests/validate.py --quick    opens one tile in 25 instead of all of them
    python3 tests/validate.py --only water

One PASS, FAIL or SKIP line per check; exits with 1 if anything failed. SKIP means a file is not present yet. Needs numpy, Pillow and shapely.

It covers: map tiles (none missing, each opens, sizes match `tiles/layers.json`), map shapes, property outlines (no overlaps, no attributes), sinkholes, soils, land cover, the water model, the recorded route, the trail profile, photo registration, numbers told in more than one place, privacy rules, American spelling, and links between pages. It also runs any `*test*` or `run` script in the other folders here, such as `tests/water/`.

The words that must stay out of the project are stored as hashes, so the list itself gives nothing away.

A route that leaves the property outlines is correct and is not checked. A passing run shows the files are consistent; it does not show that a source is right.

To add a check, write a function under `@check("name")` in `validate.py`. Return a short note to pass, call `fail(...)` to fail, or `skip(...)`.

## Pictures of every view

Serve the folder first (`python3 -m http.server 8808`). Needs Playwright with Chromium.

    node tests/visual/shots.js take http://localhost:8808/ /tmp/shots_before
    node tests/visual/shots.js take http://localhost:8808/ /tmp/shots_after
    node tests/visual/shots.js compare /tmp/shots_before /tmp/shots_after

`take` finds the views, overlays and pages itself, and flags blank maps, failed downloads, script errors, and controls or notes that are covered, cut off or off the screen. `compare` flags pictures where more than 1 percent of pixels changed (`--limit=`) and writes marked copies to `differences/`. After a camera move the map can settle a hair off, so a lone small difference in a tour or fact picture is worth a second run before it is believed. Keep the picture folders out of the repository.

## Loading speed

    node tests/perf/measure.js https://jeffbliss.github.io/claude-projects/sersland-farm/ /tmp/perf.json --runs=3
    node tests/perf/measure.js http://localhost:8808/ /tmp/perf.json --pages=index.html

"home" is 25 Mbit/s with 40 ms added; "full" is unlimited. A local server does not compress files, so compare live with live and local with local.

The pictures and timings use a desktop browser set to phone and tablet sizes. They are not tests on real devices.
