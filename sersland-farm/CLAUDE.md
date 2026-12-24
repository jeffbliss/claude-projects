# Sersland Farm

A static site (GitHub Pages) about one farm. No framework, no build step for the pages, no offline mode. Everything under `tiles/`, `data/`, `3d/` and `poster/` is built by the scripts in `tools/`.

## Pages and scripts

- `index.html` + `app.js`: the main map, flat (Leaflet). `maplibre.html` + `maplibre.js`: the same map with hills (MapLibre). To the reader they are one map; never mention the libraries.
- `ui.js`: everything the two maps share: the menu, years, comparison, legend, lines and marks, taps, tour, fact cards, the trip panel, location, messages, keyboard. `app.js` and `maplibre.js` only draw. The "host" interface they implement, and the "stage" interface for adding a component with `FarmUI.addTool`, are described at the top of `ui.js`. A new control goes in `ui.js` once, never in one map.
- `content.js`: every name, note, legend, card, message and credit the pages share. Edit text here. Places are `[lat, lon]` with Leaflet zooms; the hill map converts them. Taking the spring photo off the site is one line there (`OFFER_SPRING`).
- `style.css`: both maps and the 3D page. `maplibre.css`: additions for the hill map.
- `profile.js`, `satellite.js`, `water.js`: components that know nothing about any map. `ui.js` loads each one, and its data, the first time it is opened. `profile.js` also has its own description at its top.
- `3d.html` + `view3d.js`: the three.js model. `ribbon.html` + `ribbon/ribbon.js`: the trail mile by mile. `poster.html`: the poster, with a small photo on screen and the full one only for printing. `traces.html` + `traces.js`: the discoveries.
- Links between pages: `ribbon.html#mile=3.2`, `3d.html#fly=3.2`, and `#view=...&photo=...` between the two maps.
- Versions: browsers keep old copies of files, and an old script with a new page does not work. Every local script, style sheet and data file is asked for with `?v=...`. The number stands only in the `.html` files; the scripts pass on the one they were loaded with. **Change it on every deploy**, in all pages at once: `sed -i -E 's/\?v=[0-9a-z]+/?v=NEW/g' *.html` (NEW is the date and a letter, like 20261224c). Tiles are not versioned, except the older photos and maps, and any layer with a `rev` in `tiles/layers.json`: change its `rev` when its tiles are remade under the same names.
- The short script at the top of each page shows "Reload the page" when a script or data file is missing. The page's own script calls `farmReady()` when it is up.
- `data/route.json`: the recorded route in a small form for drawing. `sersland-farm.gpx` is only a download.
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

## Layout and wording of the maps

- A desktop monitor is the main way the site is used. Design for it first, then the laptop, the tablet and the phone. These are four layouts, not one that is scaled: 1440 px and wider, 1024 to 1439, 768 to 1023, and below 768. Height matters as much as width: under 900 px the menu is packed tighter, and at 560 px or less (a phone on its side, a page zoomed far in) panels stand at the side.
- Always in reach without opening anything: the year, the four main views, "Property lines", "Recorded route", and the quiet link "Show entire farm" beside them. Sinkholes, the tornado, "Crop history" and the other views are under "More views and map details". On a phone the menu starts closed, so these are one tap away; that is accepted, because the name of the picture stays in sight.
- "Recorded route" and "Property lines" start off. The trip, its replay and the tour cards that speak of the route show it while they are open, then put the reader's own choice back.
- "Show entire farm", the tour and the trip fit a fixed box (`farm.whole`, from content.js) around every parcel and the whole route, whatever is switched on. After a turn or a resize the maps fit it again only if the reader was looking at it.
- Keep it calm: the year and the four main views stand out; "Satellite pictures" and "Where woods changed" are text links. One button at the bottom of the menu switches maps, and hands over the view, year, place, zoom and line choices in the address. A position found by "Where I am" never goes into an address.
- An old picture that sits off gets one short line beside its name, "Old photo may be shifted. See Key.", never a message over the map. The figures are in the Key, by year. So are doubts about the date a photo was taken.
- The name or year of the picture on the map is always in sight, with the menu open or hidden.
- "Storms and floods" is three stories, defined once in `stories()` in content.js; the fact card about the tornado is the same story. Sources and caveats go under "Details and sources". What a story puts on the map (dashed line, satellite pair, later photo, "Approximate report location") goes away with its card. Never snap that marker to a road, draw where water stood, or say that the farm was damaged.
- Closing the tour, the facts or a story puts back the reader's photo, view, comparison, switches and place on the map.
- One panel at a time along the bottom. On a phone the menu takes at most 60% of the height and closes when a view is chosen, but not when a switch is flipped.
- Every color or mark on the map is explained in the legend, and nothing is told by color alone. Touch targets are at least 44 px and type at least 16 px, except the scale bar and the map's credit line (14 px) and the N on the compass (15 px).
- Names: "Sersland Farm" (title), "Through the years", "Compare years", "Satellite pictures", "Where woods changed", "Explore the land", "Aerial photo", "More views and map details", "Explore the trails", "Hills along the route", "Discover the past" (tour, then traces, then facts, then the quiet link "Storms and floods"), "Print and download", "Hide menu", "Show entire farm" (also on the 3D model), "See the hills in 3D", "Back to the flat map". Use the same words on every page.

## Estimating effort

Estimates are for Claude doing the work, not a person. Do not quote human hours or days. A feature that is one script plus a small change to the pages is minutes of work; say "small", "medium" or "large" by how many files and checks it involves, and name what could actually hold it up (a blocked host, a long tile build, a result that has to be judged by eye).

## Ideas backlog

Not approved to build; kept for later.

- **What the State Missed.** Printable pocket cards for a dozen pits, benches and lanes that the laser survey shows but the state sinkhole inventory does not list, each with "Go and look. What is it?" and tick boxes. Built from closed hollows in the 0.5 m ground model minus the inventoried sinkholes, hand-picked. Call them "unexplained", never "sinkholes": some will be ponds, culverts or laser flaws.
- **Farm history and oral history archive.** A private, location-based way to keep the land's history. Pin a memory to a spot on the map, with a place and a date; record spoken stories on a phone or tablet, with optional transcription; add written recollections and old photographs. Subjects: what former buildings were for, past farming practices and equipment and how they changed, the history of individual fields, who planted which groves, how and why trails were built, major weather, former roads, bridges, fences and crossings, ownership timelines where appropriate, and explanations of odd features found in the laser survey and old photos. Takes contributions from several generations, and offers a chronological browser, export in open portable formats, long-term backups, and possibly a printable history book of stories, photos and maps. Storage must be private, local-first or access-controlled: recordings, photographs and private stories must never be committed to a public repository.

### Farmer ideas, not yet decided

From a research round on what someone who farms this land would use. None is approved; each needs a yes or no. (Crop history by field, from the same list, is built.)

1. **Keep-back lines.** Setback zones around sinkholes and streams for manure and spray, plus the ground that drains into each sinkhole.
2. **Where gullies want to start.** Lines in crop fields where runoff gathers on steep ground.
3. **Flood depth in the bottoms.** For the 2- to 500-year floods, from Iowa DNR depth grids (they exist here).
4. **Water arriving at each crossing.** Acres drained and peak flow, for sizing a culvert.
5. **Wet ground and frost pockets.** Ground that stays wet, and cold-air hollows where frost comes first.
6. **Steep-sidehill map.** For tractor safety, with the slope shown under the GPS dot.
7. **Frost and planting odds.** Plus "what kind of year it was" for each photo year. Needs weather and yield data.
8. **Spots that come up short most years.** From satellite greenness. Large, and needs satellite data.
9. **Rent and land-value yardstick.** By soil rating.
10. **Timber map.** Stands and access, brush thickness, trees that died between 2023 and 2025, trees creeping into field edges (partly covered by "Where woods changed").
11. **Field tools on a phone.** Sinkhole warning as you move, a go-to arrow, nearest property corner, a fence-check log, fact cards that open when you reach a spot, creek level before crossing.
