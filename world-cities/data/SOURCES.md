# Data sources

- `cities.json` is built by `tools/build-cities.mjs`.
  - Cities of 15,000 people or more, and capitals, are from [GeoNames](https://www.geonames.org/) (CC BY 4.0), read from the [all-the-cities](https://github.com/zeke/all-the-cities) package (MIT).
  - Incorporated places in the United States, with their 2025 populations, are from the US Census Bureau's [population estimates](https://www.census.gov/programs-surveys/popest.html) and [gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html) (public domain). Only Lone Chimney, Oklahoma is left out, because it has no Wikipedia article.
  - Article titles are from [Wikidata](https://www.wikidata.org/) (CC0).
- `lakes.json` is built by `tools/build-lakes.mjs` from public domain [Natural Earth](https://www.naturalearthdata.com/) data. It holds lakes of 400 km² or more, with their shores simplified.
- `countries-50m.json` and `countries-10m.json` are unchanged from [world-atlas 2.0.2](https://github.com/topojson/world-atlas), made from Natural Earth data. `us-states-10m.json` is `states-10m.json`, unchanged, from [us-atlas 3.0.1](https://github.com/topojson/us-atlas), made from US Census Bureau data (public domain). Both packages are under the ISC licence:

  > Copyright 2013-2019 Michael Bostock
  >
  > Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.
  >
  > THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

Quick facts, text and photos aren't stored here. The page reads them from Wikipedia when a city is opened.
