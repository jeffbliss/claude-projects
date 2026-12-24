# Sersland Farm

A static site (GitHub Pages) showing one farm from the air. `index.html` + `app.js` is the main Leaflet map, `maplibre.html` + `maplibre.js` the tilt-and-turn version, `3d.html` the three.js model, `poster.html` the printable poster. Everything under `tiles/`, `data/`, `3d/` and `poster/` is built by the scripts in `tools/`.

## Rules for what the pages show

- No owner or family names, no street address, no wells, no added labels for family places.
- Nothing on any page says who the site is for or why it was made.
- Property lines are outlines only; never publish parcel attributes.
- The GPS track was driven in a side-by-side on June 13, 2021. Never describe the recording as a walk.
- Text a visitor reads uses American spelling. Existing ids, keys and file names stay as they are.
- Say only what the data supports, in plain words, and state a caveat in one sentence where one is needed.

## Estimating effort

Estimates are for Claude doing the work, not a person. Do not quote human hours or days. A feature that is one script plus a small change to the pages is minutes of work; say "small", "medium" or "large" by how many files and checks it involves, and name what could actually hold it up (a blocked host, a long tile build, a result that has to be judged by eye).

## Ideas backlog

Not approved to build; kept for later.

- **What the State Missed.** Printable pocket cards for a dozen pits, benches and lanes that the laser survey shows but the state sinkhole inventory does not list, each with "Go and look. What is it?" and tick boxes. Built from closed hollows in the 0.5 m ground model minus the inventoried sinkholes, hand-picked. Call them "unexplained", never "sinkholes": some will be ponds, culverts or laser flaws.
