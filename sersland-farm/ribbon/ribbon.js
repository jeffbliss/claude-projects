// Draws the ribbon in ribbon.html from ribbon.json and the photo strips (both built by tools/build_ribbon.py).
(async () => {
  const V = new URL(document.currentScript.src).search;
  const MILE = 1609.344, FEET = 3.28084;
  const WINDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const $ = (id) => document.getElementById(id);
  // The page's name and the way back to where the reader came from are the same words as on every page (content.js).
  $('title').textContent = FarmContent.names.ribbon;
  document.title = FarmContent.names.ribbon + ' \u00b7 Sersland Farm';
  FarmContent.backLink($('way-back'));
  $('fly').href = FarmContent.carry('3d.html#fly=0');
  const d = await fetch('ribbon/ribbon.json' + V).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .catch(() => {
      const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Try again', onclick: () => location.reload() });
      $('facts').replaceChildren('The ribbon did not load. Check your connection, then try again. ', again);
      for (const e of document.querySelectorAll('.stage, .go, details, #mile, #where')) e.style.display = 'none';
    });
  $('credit').textContent = FarmContent.credits.ribbon;
  if (window.farmReady) farmReady();
  if (!d) return;

  const scroll = $('scroll'), strip = $('strip'), slide = $('slide');
  const ROW = 34, last = d.ground.length - 1;
  const lowest = d.low - 24, highest = d.high + 100;
  const at = (s) => Math.max(0, Math.min(last, Math.round(s / d.step)));
  const dist = (i) => Math.min(i * d.step, d.length);
  const piece = (list, s) => list.find((p) => s < p[1]) || list[list.length - 1];
  const feet = (v) => Math.round(v).toLocaleString('en-US');
  let ppm = 1, place = 0;

  function add(html, left, top, width, cls) {
    const e = document.createElement('div');
    e.className = cls || '';
    e.style.cssText = 'left:' + left + 'px;top:' + top + 'px;' + (width == null ? '' : 'width:' + width + 'px;');
    e.innerHTML = html;
    strip.append(e);
    return e;
  }

  function draw() {
    const css = getComputedStyle(document.documentElement);
    const band = parseFloat(css.getPropertyValue('--band')), tall = parseFloat(css.getPropertyValue('--profile'));
    ppm = band / (2 * d.half);
    const pad = scroll.clientWidth * 0.3, after = scroll.clientWidth - pad;   // the red needle stands at 30%
    const X = (s) => s * ppm, Y = (f) => tall - (f - lowest) / (highest - lowest) * tall;
    const photoTop = ROW, tickTop = photoTop + band, landTop = tickTop + ROW, coverTop = landTop + tall + 2, againTop = coverTop + 34;
    strip.replaceChildren();
    $('feet').innerHTML = [1000, 1100, 1200].map((f) => '<span style="top:' + (landTop + Y(f)) + 'px">' + feet(f) + ' ft</span>').join('');
    const over = [];
    strip.style.width = X(d.length) + pad + after + 'px';
    strip.style.height = againTop + 38 + 'px';

    for (let k = 0; k < d.strips; k++) {
      const a = k * d.strip, b = Math.min(a + d.strip, d.length), w = X(b - a);
      add('<img alt="" ' + (k ? 'loading="lazy" ' : '') + 'src="ribbon/strip_' + String(k + 1).padStart(2, '0') + '.webp' + V + '" style="width:' + X(d.strip + d.flap) + 'px">', pad + X(a), photoTop, w + (k < d.strips - 1 ? 1 : 0), 'photo').style.height = band + 'px';

      const from = Math.max(0, Math.floor(a / d.step)), to = Math.min(last, Math.ceil(b / d.step));
      const top = [], land = [], line = [];
      for (let i = from; i <= to; i++) {
        const x = X(dist(i) - a).toFixed(1);
        top.push(x + ',' + Y(d.ground[i] + d.tree[i]).toFixed(1));
        land.push(x + ',' + Y(d.ground[i]).toFixed(1));
        const cut = i > from && d.cuts.some((c) => c > dist(i - 1) && c <= dist(i));
        line.push((i === from || cut ? 'M' : 'L') + x + ' ' + (band / 2 - d.side[i] * ppm).toFixed(1));
      }
      const foot = ' ' + X(dist(to) - a) + ',' + tall + ' ' + X(dist(from) - a) + ',' + tall;
      let marks = '', rings = '', grid = '';
      for (let f = Math.ceil(lowest / 50) * 50; f < highest; f += 50) grid += '<path d="M0 ' + Y(f) + 'H' + w + '" stroke="#1d231f" stroke-opacity=".2"/>';
      for (const h of d.sinks) {
        if (h.s < a || h.s >= b) continue;
        const x = X(h.s - a), y = band / 2 - h.v * ppm, g = Y(d.ground[at(h.s)]);
        const ring = (c, sw, dash) => '<circle cx="' + x + '" cy="' + y + '" r="9" fill="none" stroke="' + c + '" stroke-width="' + sw + '"' + (dash ? ' stroke-dasharray="4 3"' : '') + '/>';
        rings += ring('#101010', 6) + ring('#35e0ff', 3, h.old);
        marks += '<path d="M' + x + ' ' + (g + 4) + 'l-8 13h16z" fill="' + (h.old ? '#fff' : '#35e0ff') + '" stroke="#0b6b8a" stroke-width="2"/>';
      }
      over.push(() => add('<svg width="' + w + '" height="' + band + '"><path d="' + line.join('') + '" fill="none" stroke="#101010" stroke-width="5" stroke-linejoin="round"/><path d="' + line.join('') + '" fill="none" stroke="#ffd23f" stroke-width="2.6" stroke-linejoin="round"/>' + rings + '</svg>', pad + X(a), photoTop, w));
      add('<svg width="' + (w + 1) + '" height="' + tall + '"><polygon points="' + top.join(' ') + foot + '" fill="#6f9f5b"/><polygon points="' + land.join(' ') + foot + '" fill="#b79f7c"/>' + grid + '<polyline points="' + land.join(' ') + '" fill="none" stroke="#1d231f" stroke-width="2.5"/></svg>', pad + X(a), landTop, w + 1);
      if (marks) over.push(() => add('<svg width="' + w + '" height="' + tall + '">' + marks + '</svg>', pad + X(a), landTop, w));
    }

    over.forEach((f) => f());        // lines and marks go on top of every strip, so none is cut at a seam

    d.heading.forEach(([a, b, w], i) => {
      const room = X(b - a), arrow = '<svg width="20" height="20" viewBox="-11 -11 22 22" aria-hidden="true"><path transform="rotate(' + (90 - d.bearing[i]) + ')" d="M0 -11L6 8L0 4L-6 8Z" fill="#1d231f"/></svg><b>N</b>';
      add('<span>' + arrow + (room > 190 ? 'heading ' : '') + (room > 125 ? WINDS[w] : '') + '</span>', pad + X(a), 2, room, 'seg way');
    });
    for (const [a, b, w] of d.woods) {
      const name = w ? 'woods' : 'open ground';
      add(X(b - a) > (w ? 66 : 112) ? '<span>' + name + '</span>' : '', pad + X(a), coverTop, X(b - a), 'seg cover' + (w ? ' woods' : ''));
    }
    for (const r of d.again) add('<span>driven before, near mile ' + (r.first / MILE).toFixed(1) + '</span>', pad + X(r.a), againTop, X(r.b - r.a), 'seg again');
    for (let t = 0; t * MILE / 10 <= d.length; t++) {
      const whole = t % 10 === 0, climb = d.climbByMile[t / 10];
      let words = whole ? 'Mile ' + t / 10 : (t / 10).toFixed(1);
      if (whole && (t / 10 + 1) * MILE <= d.length) words += ' · climbs ' + climb + ' feet in the next mile';
      // The climb note runs over the next ticks, so those keep their line and lose their number.
      const hidden = !whole && t % 10 <= Math.floor(330 / X(MILE / 10));
      add(hidden ? '' : '<span>' + words + '</span>', pad + X(t * MILE / 10), tickTop, null, 'tick' + (whole ? ' whole' : '')).style.height = (hidden ? 6 : ROW - 4) + 'px';
    }
    scroll.scrollLeft = place * ppm;
  }

  function show() {
    const s = place, i = at(s), near = d.again.find((r) => s >= r.a && s < r.b);
    $('mile').textContent = 'Mile ' + (s / MILE).toFixed(2);
    if (s > 5) {
      const tree = d.tree[i] >= 10 ? ', trees up to ' + feet(d.tree[i]) + ' feet tall' : '';
      $('facts').textContent = feet(d.ground[i]) + ' feet above sea level, in ' + (piece(d.woods, s)[2] ? 'woods' : 'open ground') + tree + ', heading ' + WINDS[piece(d.heading, s)[2]] + (near ? '. Driven before.' : '.');
    }
    $('dot').setAttribute('cx', d.x[i]);
    $('dot').setAttribute('cy', d.y[i]);
    slide.value = Math.round(s);
    slide.setAttribute('aria-valuetext', 'Mile ' + (s / MILE).toFixed(1));
    $('back').disabled = s < 5;
    $('on').disabled = s > d.length - 5;
    $('fly').href = FarmContent.carry('3d.html#fly=' + (s / MILE).toFixed(2));
  }
  // ribbon.html#mile=3.2 opens at mile 3.2.
  const asked = /^#mile=([\d.]+)$/.exec(location.hash);
  const go = (s, behavior) => scroll.scrollTo({ left: Math.max(0, Math.min(d.length, s)) * ppm, behavior });

  $('where').innerHTML = '<polyline points="' + d.x.map((x, i) => x + ',' + d.y[i]).join(' ') + '" fill="none" stroke="#1d231f" stroke-width="16" stroke-linejoin="round"/><circle id="dot" r="48" fill="#ffd23f" stroke="#1d231f" stroke-width="16"/>';
  const y = (f) => (64 - (f - lowest) / (highest - lowest) * 64).toFixed(1);
  const line = (v) => d.ground.map((g, i) => dist(i).toFixed(0) + ',' + y(g + (v ? v[i] : 0))).join(' ') + ' ' + d.length + ',64 0,64';
  $('all').setAttribute('viewBox', '0 0 ' + d.length + ' 64');
  $('all').innerHTML = '<polygon points="' + line(d.tree) + '" fill="#6f9f5b"/><polygon points="' + line() + '" fill="#8d7656"/>';
  slide.max = Math.round(d.length);

  for (const words of d.notes) {
    const p = document.createElement('p');
    p.textContent = words;
    $('notes').append(p);
  }

  scroll.addEventListener('scroll', () => {
    const s = Math.max(0, Math.min(d.length, scroll.scrollLeft / ppm));
    if (Math.abs(s - place) * ppm < 1) return;
    place = s;
    show();
  }, { passive: true });
  slide.addEventListener('input', () => go(+slide.value));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('on').onclick = () => go((Math.floor(place / MILE + 0.02) + 1) * MILE, still ? 'auto' : 'smooth');
  $('back').onclick = () => go((Math.ceil(place / MILE - 0.02) - 1) * MILE, still ? 'auto' : 'smooth');
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; draw(); } });
  if (asked) place = Math.min(d.length, asked[1] * MILE);
  draw();
  show();
})();
