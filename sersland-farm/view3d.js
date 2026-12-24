import * as THREE from 'three';
import { OrbitControls } from './vendor/three/controls/OrbitControls.js';
import { Line2 } from './vendor/three/lines/Line2.js';
import { LineGeometry } from './vendor/three/lines/LineGeometry.js';
import { LineMaterial } from './vendor/three/lines/LineMaterial.js';

const $ = (id) => document.getElementById(id);
const scene3 = await (await fetch('3d/scene.json')).json();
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
  const img = await loadImage('3d/' + name + '.png');
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, N, N).data;
  const out = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) out[i] = scene3.base + (px[i * 4] * 256 + px[i * 4 + 1]) * scene3.unit;
  return out;
}

const [withTrees, bare] = await Promise.all([loadHeights('height'), loadHeights('ground')]);
const low = scene3.low;

const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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
function drape(id) {
  for (const b of $('drapes').children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  const apply = (t) => { material.map = t; material.needsUpdate = true; };
  if (textures[id]) return apply(textures[id]);
  loader.load('3d/' + id + '.jpg', (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    textures[id] = t;
    apply(t);
    $('loading').hidden = true;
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

// The trails.
try {
  const xml = new DOMParser().parseFromString(await (await fetch('sersland-farm.gpx')).text(), 'application/xml');
  trackLine.points = Array.from(xml.getElementsByTagName('trkpt'), (p) => [+p.getAttribute('lat'), +p.getAttribute('lon')]);
  const lineMaterial = new LineMaterial({ color: 0xffd23f, linewidth: 3.5, depthTest: true });
  trackLine.object = new Line2(new LineGeometry(), lineMaterial);
  trackLine.material = lineMaterial;
  scene.add(trackLine.object);
} catch (e) {
  $('track').closest('label').hidden = true;
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (trackLine.material) trackLine.material.resolution.set(w, h);
}
window.addEventListener('resize', resize);

$('trees').addEventListener('change', (e) => { heights = e.target.checked ? withTrees : bare; shape(); });
$('track').addEventListener('change', (e) => { if (trackLine.object) trackLine.object.visible = e.target.checked; });
$('spin').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });
$('exaggerate').addEventListener('input', (e) => {
  factor = +e.target.value;
  $('exaggerate-out').textContent = factor + '×';
  shape();
});
$('collapse').addEventListener('click', (e) => {
  const open = $('controls').hidden;
  $('controls').hidden = !open;
  e.target.textContent = open ? 'Hide' : 'Show';
  e.target.setAttribute('aria-expanded', String(open));
});
canvas.addEventListener('pointerdown', () => { $('hint').hidden = true; }, { once: true });

const feet = (m) => Math.round(m * 3.28084).toLocaleString('en-US');
$('note').textContent = 'The land here rises ' + feet(scene3.high - scene3.low) + ' feet from its lowest point to its highest ('
  + feet(scene3.low) + ' to ' + feet(scene3.high) + ' feet above sea level). Shape measured by laser from the air, 2019–2020.';

if (window.innerWidth < 700) $('collapse').click();
resize();
shape();
drape(scene3.drapes[0].id);
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
