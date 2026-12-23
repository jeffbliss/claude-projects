# Data sources

- `cities.json` is built by `tools/build-cities.mjs`. Places, coordinates and populations are from [GeoNames](https://www.geonames.org/) (CC BY 4.0), read from the [all-the-cities](https://github.com/zeke/all-the-cities) package (MIT). Article titles are from [Wikidata](https://www.wikidata.org/) (CC0).
- `countries-50m.json` and `countries-10m.json` are unchanged from [world-atlas 2.0.2](https://github.com/topojson/world-atlas), made from public domain [Natural Earth](https://www.naturalearthdata.com/) data. world-atlas is under the ISC licence:

  > Copyright 2013-2019 Michael Bostock
  >
  > Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.
  >
  > THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

Quick facts, text and photos aren't stored here. The page reads them from Wikipedia when a city is opened.
