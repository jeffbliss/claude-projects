import * as THREE from 'three';
import { OrbitControls } from './vendor/three/controls/OrbitControls.js';
import { Line2 } from './vendor/three/lines/Line2.js';
import { LineGeometry } from './vendor/three/lines/LineGeometry.js';
import { LineMaterial } from './vendor/three/lines/LineMaterial.js';

const V = new URL(import.meta.url).search;       // the page's version, for everything loaded here (see CLAUDE.md)
const $ = (id) => document.getElementById(id);
const feet = (m) => Math.round(m * 3.28084).toLocaleString('en-US');
const { names, credits } = FarmContent;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// The way back to where the reader came from (content.js). Without one the link stays "Back to the map".
FarmContent.backLink($('way-back'));

// Says what is happening, or what went wrong and what to do about it.
function tell(words, way) {
  $('loading').hidden = !words;
  if (words) $('loading').firstElementChild.replaceChildren(words, ...(way ? [document.createElement('br'), way] : []));
}
const again = () => Object.assign(document.createElement('button'), { type: 'button', className: 'plain solid', textContent: 'Try again', onclick: () => location.reload() });
// A link to the flat map; for a reader who came from the tour or a topic it is the same way back as the one at the top.
const flat = () => {
  const a = Object.assign(document.createElement('a'), { className: 'button', href: './', textContent: 'Open the flat map' });
  FarmContent.backLink(a);
  return a;
};
// Stops the page for good, with the message up.
function giveUp(words, way) {
  if (window.farmReady) farmReady();
  tell(words, way);
  $('panel').classList.add('failed');
  $('dock').hidden = $('hint').hidden = true;        // nothing to turn or zoom
  throw new Error(words);
}
const orGiveUp = (promise) => promise.catch(() => giveUp('The 3D model did not load. Check your connection, then try again.', again()));

const canvas = $('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  giveUp('This device cannot show the 3D model. Everything else is on the flat map.', flat());
}
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); tell('The 3D model stopped. This can happen when a device runs short of memory.', again()); });
canvas.addEventListener('webglcontextrestored', () => tell(null));

tell('Loading the shape of the land\u2026');
const scene3 = await orGiveUp(fetch('3d/scene.json' + V).then((r) => (r.ok ? r.json() : Promise.reject(r.status))));
const N = scene3.grid;
const W = scene3.widthMetres, H = scene3.heightMetres;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Heights arrive as a picture: red and green hold centimetres above the base level.
async function loadHeights(name) {
  const img = await loadImage('3d/' + name + '.png' + V);
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, N, N).data;
  const out = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) out[i] = scene3.base + (px[i * 4] * 256 + px[i * 4 + 1]) * scene3.unit;
  return out;
}

const withTrees = await orGiveUp(loadHeights('height'));
// The ground without its trees is only needed when the trees come off or the fly-along starts.
let bare = null;
async function needBare() {
  if (bare) return true;
  $('busy').hidden = false;
  try { bare = await loadHeights('ground'); trouble(null); } catch (e) { trouble('The bare ground did not load. Check your connection, then try again.'); }
  $('busy').hidden = true;
  return !!bare;
}
const trouble = (words) => { $('note').textContent = words || about; };
const about = 'The land in this model rises ' + feet(scene3.high - scene3.low) + ' feet from its lowest point to its highest (' + feet(scene3.low) + ' to ' + feet(scene3.high)
  + ' feet above sea level). Its shape was measured by laser in April 2020.';
const low = scene3.low;

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1f1d);
const camera = new THREE.PerspectiveCamera(40, 1, 10, 30000);
camera.position.set(-W * 0.25, W * 0.55, H * 1.05);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 150;
controls.maxDistance = W * 2.2;
controls.autoRotateSpeed = 0.6;
controls.target.set(0, 20, 0);

// The land: a grid of points, x east, z south, y up.
const geometry = new THREE.PlaneGeometry(W, H, N - 1, N - 1);
geometry.rotateX(-Math.PI / 2);
const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
const land = new THREE.Mesh(geometry, material);
scene.add(land);

// A dark skirt so the block of land reads as solid.
const skirt = new THREE.Mesh(new THREE.BoxGeometry(W, 60, H), new THREE.MeshBasicMaterial({ color: 0x2a2f2c }));
skirt.position.y = -32;
scene.add(skirt);

let heights = withTrees;
let factor = 2;
const trackLine = { object: null, points: null };

function heightAt(lat, lon) {
  const [[s, w], [n, e]] = scene3.bounds;
  // The grid is evenly spaced in web-mercator, so convert latitude the same way.
  const my = (v) => Math.log(Math.tan(Math.PI / 4 + (v * Math.PI) / 360));
  const u = (lon - w) / (e - w), v = (my(n) - my(lat)) / (my(n) - my(s));
  const cx = Math.min(N - 1.001, Math.max(0, u * (N - 1))), cy = Math.min(N - 1.001, Math.max(0, v * (N - 1)));
  const x0 = Math.floor(cx), y0 = Math.floor(cy), fx = cx - x0, fy = cy - y0;
  const at = (x, y) => heights[y * N + x];
  const h = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  return { x: (u - 0.5) * W, z: (v - 0.5) * H, h };
}

function shape() {
  const pos = geometry.attributes.position;
  for (let i = 0; i < N * N; i++) pos.setY(i, (heights[i] - low) * factor);
  pos.needsUpdate = true;
  geometry.computeBoundingSphere();
  if (trackLine.points) {
    // Ride the line on a running average of the surface so it clears the treetops without jittering.
    const at = trackLine.points.map(([lat, lon]) => heightAt(lat, lon));
    const flat = [];
    const span = 12;
    for (let i = 0; i < at.length; i++) {
      let top = 0;
      for (let j = Math.max(0, i - span); j <= Math.min(at.length - 1, i + span); j++) top = Math.max(top, at[j].h);
      flat.push(at[i].x, (top - low) * factor + 4, at[i].z);
    }
    trackLine.object.geometry.setPositions(flat);
  }
}

// Pictures to drape over the land.
const loader = new THREE.TextureLoader();
const textures = {};
let wanted = null;
function drape(id) {
  for (const b of $('drapes').children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  const apply = (t) => { material.map = t; material.needsUpdate = true; };
  wanted = id;
  if (textures[id]) return apply(textures[id]);
  // The first photo comes as a small copy, then the full one takes its place, unless the device says it has little memory.
  const quick = id === 'naip_2023_nc' && !material.map, little = navigator.deviceMemory && navigator.deviceMemory <= 2;
  if (material.map) $('busy').hidden = false;
  const got = (last) => (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    if (last) textures[id] = t;
    if (wanted === id) { const old = material.map; apply(t); if (old && !Object.values(textures).includes(old)) old.dispose(); $('busy').hidden = true; }
    tell(null);
    if (!last) loader.load('3d/' + id + '.jpg' + V, got(true));
  };
  loader.load((quick ? '3d/naip_2023_small.webp' : '3d/' + id + '.jpg') + V, got(!quick || little), undefined, () => {
    $('busy').hidden = true;
    if (!material.map) return tell('The photo did not load. Check your connection, then try again.', again());
    trouble('That picture did not load. Check your connection, then choose it again.');
  });
}
for (const d of scene3.drapes) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.id = d.id;
  b.textContent = d.label;
  b.addEventListener('click', () => drape(d.id));
  $('drapes').append(b);
}

// The 2021 ride. Its line is in the model only while it is asked for: by its box, or by the fly-along, which is about the ride.
let rideChoice = false;                             // the reader's own choice, put back when the fly-along stops
function showRide(on) {
  $('track').checked = on;
  if (!trackLine.object) return;
  if (on) scene.add(trackLine.object); else scene.remove(trackLine.object);
}
try {
  const { segments } = await fetch('data/route.json' + V).then((r) => r.json());
  let lat = 0, lon = 0;                             // each segment is a first place, then the change to each next one, in millionths of a degree
  trackLine.points = segments.flatMap((flat) => {
    lat = lon = 0;
    return flat.flatMap((v, i) => { if (i % 2 === 0) { lat += v; return []; } lon += v; return [[lat / 1e6, lon / 1e6]]; });
  });
  const lineMaterial = new LineMaterial({ color: 0xffd23f, linewidth: 3.5, depthTest: true });
  trackLine.object = new Line2(new LineGeometry(), lineMaterial);
  trackLine.material = lineMaterial;
  rideChoice = $('track').checked;                  // the box as it stands now, however long the file took
  showRide(rideChoice);
} catch (e) {
  $('track').closest('label').hidden = true;
}

// ---- Fly along the ride --------------------------------------------------
// The camera follows a smoothed copy of the ride, a little behind and above it.
const flight = { on: false, paused: false, t: 0, path: null, miles: 0, heading: null, last: 0 };
const marker = new THREE.Mesh(new THREE.SphereGeometry(6, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }));
marker.visible = false;
scene.add(marker);

function buildPath() {
  const raw = trackLine.points;
  const R = 6371008.8, rad = Math.PI / 180;
  const dist = [0];
  for (let i = 1; i < raw.length; i++) {
    const dLat = (raw[i][0] - raw[i - 1][0]) * rad, dLon = (raw[i][1] - raw[i - 1][1]) * rad * Math.cos(raw[i][0] * rad);
    dist.push(dist[i - 1] + R * Math.hypot(dLat, dLon));
  }
  const keep = heights;
  heights = bare;                                   // feet above sea level are read from the bare ground
  const ground = raw.map(([lat, lon]) => heightAt(lat, lon));
  heights = keep;
  // Smooth the line so the camera glides rather than twitching at every GPS wobble.
  const span = 14, smooth = [];
  for (let i = 0; i < raw.length; i++) {
    let x = 0, z = 0, n = 0;
    for (let j = Math.max(0, i - span); j <= Math.min(raw.length - 1, i + span); j++) { x += ground[j].x; z += ground[j].z; n++; }
    smooth.push({ x: x / n, z: z / n, h: ground[i].h, d: dist[i] });
  }
  flight.path = smooth;
  flight.total = dist[dist.length - 1];
}

function surfaceAt(x, z, grid) {
  const cx = Math.min(N - 1.001, Math.max(0, (x / W + 0.5) * (N - 1))), cy = Math.min(N - 1.001, Math.max(0, (z / H + 0.5) * (N - 1)));
  return grid[Math.round(cy) * N + Math.round(cx)];
}

function along(d) {
  const p = flight.path;
  let lo = 0, hi = p.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid].d <= d) lo = mid; else hi = mid; }
  const f = (d - p[lo].d) / Math.max(1e-6, p[hi].d - p[lo].d);
  return { x: p[lo].x + (p[hi].x - p[lo].x) * f, z: p[lo].z + (p[hi].z - p[lo].z) * f, h: p[lo].h + (p[hi].h - p[lo].h) * f };
}

function flyFrame(now) {
  const dt = Math.max(0, Math.min(0.1, (now - flight.last) / 1000));      // the first frame can carry a time from before the start
  flight.last = now;
  if (!flight.paused) flight.t = Math.min(flight.total, flight.t + dt * flight.total / 200);   // the whole trail in 200 seconds
  const here = along(flight.t), ahead = along(Math.min(flight.total, flight.t + 160));
  let dx = ahead.x - here.x, dz = ahead.z - here.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len; dz /= len;
  // Turn the camera slowly toward the way the trail is heading.
  if (!flight.heading) flight.heading = { x: dx, z: dz };
  const k = flight.paused ? 0 : Math.min(1, dt * 0.9);
  flight.heading.x += (dx - flight.heading.x) * k;
  flight.heading.z += (dz - flight.heading.z) * k;
  const hl = Math.hypot(flight.heading.x, flight.heading.z) || 1;
  const y = (surfaceAt(here.x, here.z, heights) - low) * factor;
  const cx = here.x - (flight.heading.x / hl) * 330, cz = here.z - (flight.heading.z / hl) * 330;
  const floor = (surfaceAt(cx, cz, withTrees) - low) * factor + 60;
  camera.position.set(cx, Math.max(y + 190, floor), cz);
  camera.lookAt(here.x + dx * 60, y, here.z + dz * 60);
  marker.position.set(here.x, y + 12, here.z);
  $('flight-at').value = Math.round(1000 * flight.t / flight.total);
  $('flight-text').textContent = 'Mile ' + (flight.t / 1609.344).toFixed(1) + ' of ' + (flight.total / 1609.344).toFixed(1)
    + ' · ' + feet(here.h) + ' feet above sea level';
  if (flight.t >= flight.total && !flight.paused) pauseFlight(true);
}

function tellFlight() {
  $('flight-at').setAttribute('aria-valuetext', $('flight-text').textContent);
  $('flight-ribbon').href = FarmContent.carry('ribbon.html#mile=' + (flight.t / 1609.344).toFixed(2));
}
function pauseFlight(p) {
  flight.paused = p;
  $('flight-pause').textContent = p ? (flight.t >= flight.total ? 'Again' : 'Go') : 'Pause';
  tellFlight();
}
async function setFlight(on, mile) {
  if (on && !await needBare()) return;
  flight.on = on;
  $('flight').hidden = !on;
  $('dock').hidden = on;
  marker.visible = on;
  controls.enabled = !on;
  $('hint').hidden = true;
  showRide(on || rideChoice);
  if (on) {
    if (!flight.path) buildPath();
    flight.heading = null;
    flight.last = performance.now();
    if (mile != null) flight.t = Math.min(flight.total, Math.max(0, mile * 1609.344));
    if (flight.t >= flight.total) flight.t = 0;
    pauseFlight(mile != null && calm);              // a link can open the flight, but it waits for a press when less motion is asked for
    controls.autoRotate = false;
    $('spin').checked = false;
    if (!$('controls').hidden) $('collapse').click();
    $('flight-pause').focus();
  } else {
    home();
    $($('controls').hidden ? 'collapse' : 'fly').focus();
  }
}

// ---- Buttons and keys that move the model -----------------------------------
function home() {
  camera.position.set(-W * 0.25, W * 0.55, H * 1.05);
  controls.target.set(0, 20, 0);
}
function turn(by, tilt = 0) {
  const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  s.theta += by;
  s.phi = Math.min(controls.maxPolarAngle, Math.max(0.05, s.phi + tilt));
  camera.position.setFromSpherical(s).add(controls.target);
}
function closer(times) {
  const v = camera.position.clone().sub(controls.target);
  camera.position.copy(controls.target).add(v.setLength(Math.min(controls.maxDistance, Math.max(controls.minDistance, v.length() * times))));
}
const MOVES = { 'zoom-in': () => closer(0.75), 'zoom-out': () => closer(1.33), left: () => turn(-0.3), right: () => turn(0.3), home };
for (const [id, act] of Object.entries(MOVES)) $(id).addEventListener('click', act);
canvas.addEventListener('keydown', (e) => {
  const act = { ArrowLeft: MOVES.left, ArrowRight: MOVES.right, ArrowUp: () => turn(0, -0.1), ArrowDown: () => turn(0, 0.1), '+': MOVES['zoom-in'], '=': MOVES['zoom-in'], '-': MOVES['zoom-out'], Home: home }[e.key];
  if (!act || flight.on) return;
  act();
  e.preventDefault();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && flight.on) setFlight(false); });

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (trackLine.material) trackLine.material.resolution.set(w, h);
}
window.addEventListener('resize', resize);

$('trees').addEventListener('change', async (e) => {
  if (!e.target.checked && !await needBare()) { e.target.checked = true; return; }
  heights = $('trees').checked ? withTrees : bare;
  shape();
});
$('track').addEventListener('change', (e) => { rideChoice = e.target.checked; showRide(rideChoice); });
$('spin').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });
$('exaggerate').addEventListener('input', (e) => {
  factor = +e.target.value;
  $('exaggerate-out').textContent = factor + '×';
  shape();
});
$('collapse').addEventListener('click', (e) => {
  const open = $('controls').hidden;
  $('controls').hidden = !open;
  e.target.textContent = open ? 'Hide menu' : 'Menu';
  e.target.setAttribute('aria-expanded', String(open));
});
if (trackLine.points) {
  $('fly').hidden = false;
  $('fly').addEventListener('click', () => setFlight(true));
  $('flight-stop').addEventListener('click', () => setFlight(false));
  $('flight-pause').addEventListener('click', () => {
    if (flight.t >= flight.total) flight.t = 0;
    pauseFlight(!flight.paused);
  });
  $('flight-at').addEventListener('input', (e) => { flight.t = flight.total * e.target.value / 1000; flight.heading = null; requestAnimationFrame(tellFlight); });
}
canvas.addEventListener('pointerdown', () => { $('hint').hidden = true; }, { once: true });

trouble(null);
$('credit').textContent = credits.model;
$('fly').textContent = '▶ ' + names.fly;

if (window.matchMedia('(max-width: 767px) and (orientation: portrait), (max-height: 520px)').matches) $('collapse').click();
resize();
shape();
tell('Laying the photo over it\u2026');
drape(scene3.drapes[0].id);
renderer.setAnimationLoop((now) => { if (flight.on) flyFrame(now); else controls.update(); renderer.render(scene, camera); });

// 3d.html#fly starts the fly-along; #fly=3.2 starts it at mile 3.2.
const asked = /^#fly(?:=([\d.]+))?$/.exec(location.hash);
if (asked && trackLine.points) setFlight(true, +asked[1] || 0);
if (window.farmReady) farmReady();
