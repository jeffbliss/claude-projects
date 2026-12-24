# Inventory of what the site offers

`baseline.json` lists everything the pages offered before the menu was rebuilt, so that a later build can be checked against it: nothing in the list may become unreachable. It holds names of features only.

Each item is `{ id, kind, name, where, seen }`.

- `kind`: `page`, `page-part`, `photo-year`, `view`, `overlay`, `switch`, `control`, `tool`, `tool-part`, `card`, `story`, `download`, `link`, `message`, `data`.
- `id` is stable: it comes from the feature (a layer id, an address, a card's number), not from where it sits in the menu.
- `seen`: `static+runtime` (written in the sources and met on the running pages), `static` (in the sources only) or `runtime` (met on the pages only).

## Making a list

    node tests/inventory/collect.js BASE_URL [--out=FILE] [--static] [--only=flat,hills,messages,pages] [--trace]

`collect.js` builds the list two ways and reconciles them:

1. From the sources it fetches from `BASE_URL`: `content.js`, the menu markup and tool registrations in `ui.js`, `tiles/layers.json`, every link, and every data address in every script.
2. With Playwright at 1920×1080: it opens every menu group and presses every button, stop and option on the two maps, then the other pages. `--static` leaves this part out.

The second part presses the menu as it stood at the baseline (by its ids), so it runs only on a baseline build. On a later build use `--static`, or drive the new menu with `tests/lib/act.js`.

`baseline.json` was joined from part runs (`--only=…`) of the last commit before the rebuild, served from a copy of that commit.

## Comparing

    node tests/inventory/collect.js http://localhost:PORT/ --static --out=/tmp/new.json
    node tests/inventory/compare.js /tmp/new.json            # against baseline.json; exit code 1 if anything is missing
    node tests/inventory/compare.js --merge OUT.json A.json B.json   # join part runs of one build

`compare.js` matches by id, and reports what is missing, what kept its words under another id, what was renamed, and what is new. `--kinds=`, `--skip=REGEX` and `--seen` narrow or widen the report.

## What is simulated, and what is not covered

- Desktop Chromium only; the map with hills is drawn in software and its hills stand up only for the three controls that need them.
- Addresses outside the site are refused, so the spring photo shows its "did not load" line and the links in the stories are read, not followed.
- "Where I am" is given made-up positions; no real position is used or stored.
- A `--static` list says that a feature is still written in the sources. It does not prove that a visitor can reach it.
