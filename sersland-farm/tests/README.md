# Checks for this project

Run everything from the project folder. Nothing here is loaded by the site.

## Files, data, privacy and wording

    python3 tests/validate.py            every check
    python3 tests/validate.py --quick    opens one tile in 25 instead of all of them
    python3 tests/validate.py --only water

One PASS, FAIL or SKIP line per check; exits with 1 if anything failed. SKIP means a file is not present yet. Needs numpy, Pillow and shapely.

It covers: map tiles (none missing, each opens, sizes match `tiles/layers.json`), map shapes, property outlines (no overlaps, no attributes), sinkholes, soils, land cover, the water model, the 2021 ride, the trail profile, photo registration, numbers told in more than one place, privacy rules, American spelling, and links between pages. It also runs any `*test*` or `run` script in the other folders here, such as `tests/water/`.

The words that must stay out of the project are stored as hashes, so the list itself gives nothing away.

A route that leaves the property outlines is correct and is not checked. A passing run shows the files are consistent; it does not show that a source is right.

To add a check, write a function under `@check("name")` in `validate.py`. Return a short note to pass, call `fail(...)` to fail, or `skip(...)`.

## The maps as a visitor uses them

Serve the folder first (`python3 -m http.server 8808`). Needs Playwright with Chromium. About 15 minutes for all of it.

    node tests/site/test.js http://localhost:8808/                    every part
    node tests/site/test.js http://localhost:8808/ --only=tour        one part: opening, tour, ride, start over, return, closing, downloads, touch
    node tests/site/test.js http://localhost:8808/ --shots=/tmp/site  keeps pictures of the opening, the ride, the tablet and the return

It presses, taps and swipes what is on the screen (`tests/lib/act.js` refuses a control that is covered or off the screen) and checks:

- the opening at eleven sizes: the 2023 photo, property lines on, the ride off and not asked for, every parcel at least 12 px clear of the edges and of everything over the map;
- the tour with "Next" alone, the ride at stop 5 only, and the reader's own choice put back;
- "Show 2021 ride" two clicks from the start and in sight without scrolling, its words, and "Hide";
- "Start over" during the replay, while the years play, while comparing and with a field open;
- leaving for a field record and coming back with the browser, and names in an address that are not on the list;
- a field's sheet closed three ways ("Close", the way back in the menu, Escape), each ending at the topic with the whole farm and every map button in sight;
- outlines that fail, a ride that is slow or fails, and answers that arrive after "Hide" or "Start over";
- the menu under one finger at five tablet sizes: both ways, from a slider, a button and the words, with the map, the page, the slider and every switch left alone.

`node tests/lib/selftest.js` checks the helpers themselves. `validate.py` does not run this folder, because it needs the folder served.

## Nothing lost

    node tests/inventory/collect.js http://localhost:8808/ --static --out=/tmp/new.json
    node tests/inventory/compare.js /tmp/new.json --skip='^tool-part:(change|crops|satellite|trip):[a-z-]+$|^page-part:traces.html:map$'
    node tests/inventory/reach.js http://localhost:8808/

`tests/inventory/baseline.json` lists the 638 things the pages offered before the menu was rebuilt (see `tests/inventory/README.md`). `compare.js` shows that none has left the sources. `reach.js` opens "Map tools and prints" and each topic on both maps, presses every view, year, switch, tool, card and row it finds, and follows every link far enough to see that the page or file is there.

Six baseline items are reported as missing and are accounted for: the property lines switch and the `#parcels` and `#route` hand-over (the patterns that find them in `ui.js` no longer match; `tests/site/test.js` and `reach.js` use them), the menu group "Explore the trails" (now "The 2021 ride"), one satellite button the `--skip` hides (its twin `comparison:tornado-1987` is present), and a message no script used.

Other checks by folder: `tests/fit/test.js` (the fitted view, with a ride that strays far from the farm), `tests/crops/` (the crop panel, and turning a tablet with it open), `tests/links/test_discoveries.py` (which mapped field each discovery lies in), `tests/satellite/`, `tests/change/`, `tests/profile/`, `tests/water/`. `validate.py` runs these.

## Pictures of every view

Serve the folder first (`python3 -m http.server 8808`). Needs Playwright with Chromium.

    node tests/visual/shots.js take http://localhost:8808/ /tmp/shots_before
    node tests/visual/shots.js take http://localhost:8808/ /tmp/shots_after
    node tests/visual/shots.js compare /tmp/shots_before /tmp/shots_after

`take` finds the views, overlays, topics, tour stops and pages itself, and flags blank maps, failed downloads, script errors, and controls or notes that are covered, cut off or off the screen. `compare` flags pictures where more than 1 percent of pixels changed (`--limit=`) and writes marked copies to `differences/`. After a camera move the map can settle a hair off, so a lone small difference in a tour or fact picture is worth a second run before it is believed. Keep the picture folders out of the repository.

## Loading speed

    node tests/perf/measure.js https://jeffbliss.github.io/claude-projects/sersland-farm/ /tmp/perf.json --runs=3
    node tests/perf/measure.js http://localhost:8808/ /tmp/perf.json --pages=index.html

"home" is 25 Mbit/s with 40 ms added; "full" is unlimited. A local server does not compress files, so compare live with live and local with local.

The pictures and timings use a desktop browser set to phone and tablet sizes. They are not tests on real devices.
