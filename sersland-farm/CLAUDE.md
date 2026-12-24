# Sersland Farm

A static site (GitHub Pages) showing one farm from the air. `index.html` + `app.js` is the main Leaflet map, `maplibre.html` + `maplibre.js` the tilt-and-turn version, `3d.html` the three.js model, `poster.html` the printable poster. Everything under `tiles/`, `data/`, `3d/` and `poster/` is built by the scripts in `tools/`.

- `content.js`: every word, place and credit the two maps share. Edit text here, not in `app.js` or `maplibre.js`. Places are `[lat, lon]` with Leaflet zooms; the tilt map converts them.
- `data/stats.json`: every calculated number on the maps, written by `tools/stats.py` (methods and units are in its docstring). Rerun it when the trail, parcels, soils, sinkholes, water model or laser survey data change. A card whose number is missing is left out.
- `water.js`: traces a drop of rain and says how it ended, for both maps and for node. It reads `data/flow.png` and `data/flow.json`, written by `tools/flow.py`; the format is described there.
- `node tests/water/test.js` checks the tracer and the water model. Run it after changing either.

## Rules for what the pages show

- No owner or family names, no street address, no wells, no added labels for family places.
- Nothing on any page says who the site is for or why it was made.
- Property lines are outlines only; never publish parcel attributes.
- The GPS track was driven in a side-by-side on June 13, 2021. Never describe the recording as a walk.
- Text a visitor reads uses American spelling. Existing ids, keys and file names stay as they are.
- Say only what the data supports, in plain words, and state a caveat in one sentence where one is needed.
- Never type a calculated number into a page or into `content.js`; take it from `data/stats.json`.
- Acres are "as mapped", never deeded.
- The water view is a model of the ground's shape. Say "appears to drain", never that water was seen to go somewhere or that two places connect underground. A drop's ending comes from the model's record, never from the length of its path.
- The 1987 tornado is a dashed line between two recorded points. Never draw its footprint, and do not alter its points or its recorded length to make them agree.
- The corn rating is CSR2, not the older CSR. Soil colors are typical of each named soil, not samples from here.
- People lived here long before the 1848 survey. Never call that time empty or "before" history, and use the names Ho-Chunk, Dakota, Sauk and Meskwaki.

## Estimating effort

Estimates are for Claude doing the work, not a person. Do not quote human hours or days. A feature that is one script plus a small change to the pages is minutes of work; say "small", "medium" or "large" by how many files and checks it involves, and name what could actually hold it up (a blocked host, a long tile build, a result that has to be judged by eye).

## Ideas backlog

Not approved to build; kept for later.

- **What the State Missed.** Printable pocket cards for a dozen pits, benches and lanes that the laser survey shows but the state sinkhole inventory does not list, each with "Go and look. What is it?" and tick boxes. Built from closed hollows in the 0.5 m ground model minus the inventoried sinkholes, hand-picked. Call them "unexplained", never "sinkholes": some will be ponds, culverts or laser flaws.
- **Farm history and oral history archive.** A private, location-based way to keep the land's history. Pin a memory to a spot on the map, with a place and a date; record spoken stories on a phone or tablet, with optional transcription; add written recollections and old photographs. Subjects: what former buildings were for, past farming practices and equipment and how they changed, the history of individual fields, who planted which groves, how and why trails were built, major weather, former roads, bridges, fences and crossings, ownership timelines where appropriate, and explanations of odd features found in the laser survey and old photos. Takes contributions from several generations, and offers a chronological browser, export in open portable formats, long-term backups, and possibly a printable history book of stories, photos and maps. Storage must be private, local-first or access-controlled: recordings, photographs and private stories must never be committed to a public repository.
