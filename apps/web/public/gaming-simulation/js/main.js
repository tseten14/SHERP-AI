// Tseten Sherpa — World Simulation
import * as THREE from 'three';
import { Frame } from './geo.js';
import { World } from './world.js';
import { makeMaterials } from './materials.js';
import { GROUND_COLOR } from './streets.js';
import { ChunkManager } from './chunks.js';
import { Character } from './character.js';
import { loadProfile, saveProfile, NAME_MAX } from './profile.js';
import { Multiplayer } from './multiplayer.js';
import { Player, RUN, SPRINT } from './player.js';
import { Labels, CATS, escapeHtml } from './labels.js';
import { MiniMap } from './minimap.js';
import { Terrain } from './terrain.js';
import { TouchControls } from './touch.js';
import { Vehicle, loadCars, CAR_TYPES, CAR_MODELS } from './vehicles.js';
import { Traffic, updateLights } from './traffic.js';
import { AudioGate, Soundscape } from './soundscape.js';
import { Atmosphere, TIME_MODES, WEATHER_MODES } from './atmosphere.js';
import { milesHere, speedLimit, MPH_PER_MS, KMH_PER_MS } from './limits.js';
import { FarView } from './farview.js';
import { takeParkedCar } from './props.js';
import { placePhotos } from './photos.js';
import { skyControls } from './sky-controls.js';
import { Globe, searchPlaces, placeName, WALK_ZOOM } from './globe.js';
import { Navigator } from './navigate.js';
import { RoadSigns } from './roadsigns.js';
import { Arcade } from './arcade.js';
import { SpeedCams } from './speedcams.js';
import { Races } from './races.js';
import { DrivingEffects } from './drivingfx.js';
import { updateTrees, updateTreeDetail } from './trees.js';
import { Pedestrians } from './pedestrians.js';
import { isSoftwareRenderer, optimizeLighting, RenderQuality } from './rendering.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const MOUSE_SENS = 0.0024;
const FOV = 62;
// Phones and tablets: lighter rendering (their GPUs and batteries are smaller).
const MOBILE = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
// RealWorld uses this engine in Ann Arbor. World Simulation keeps the Davis start.
const REALWORLD = params.get('product') === 'realworld';
const EMBED = params.get('embed') === 'shell';
if (EMBED) document.body.dataset.embed = 'shell';
const START = REALWORLD
  ? { lat: 42.27695, lon: -83.73825, bearing: 0 }
  : { lat: 38.54428, lon: -121.7438, bearing: 0 };
let travel = 'foot';

// ---------- renderer / scene ----------
optimizeLighting();
// Standard depth allows early fragment rejection on GPUs. The former logarithmic
// fragment depth forced hidden surfaces through expensive lighting as well.
// MSAA is decided before we can inspect the driver. Tests pin both paths
// explicitly so even a CPU-only host exercises normal rendering too.
const softwareTest = params.get('test') === 'software';
const renderer = new THREE.WebGLRenderer({ antialias: !softwareTest, powerPreference: 'high-performance' });
const software = TEST ? softwareTest : isSoftwareRenderer(renderer.getContext());
const quality = new RenderQuality(renderer, MOBILE, software);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
$('world').appendChild(renderer.domElement);
const touch = new TouchControls(renderer.domElement, {
  stick: $('stick'), knob: $('stick-knob'), jump: $('btn-jump'), boost: $('btn-boost'), sideButtons: document.querySelectorAll('#stick-side button'),
});
if (MOBILE) touch.enable();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.3, 30000);  // far view: ~20 km

// Ground beyond the loaded chunks, so the horizon never shows a void.
const farGround = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: GROUND_COLOR, roughness: 1 }));
farGround.position.y = -0.05;
scene.add(farGround);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  quality.resize();
});

const materials = makeMaterials(renderer);
// Sky, sun, fog, weather and night lighting (atmosphere.js).
const atmo = new Atmosphere({ renderer, scene, materials, mobile: MOBILE, software });
const drivingFX = new DrivingEffects(scene, MOBILE);
const pedestrians = new Pedestrians(scene, MOBILE);
const minimap = new MiniMap($('minimap'));
const profile = loadProfile();
const character = new Character(profile.look);
const mp = new Multiplayer({ scene, camera, tags: $('tags'), onChange: showOnline });
mp.setProfile(profile.name, profile.look);
// Online unless the player chose to hide, or this place is where they really are (then they
// start hidden until they go online themselves). Tests stay offline unless given ?relay=.
const HIDE_KEY = 'openworld.hidden';
let atOwnLocation = false;
function wantOnline() {
  let hidden = false;
  try { hidden = localStorage.getItem(HIDE_KEY) === '1'; } catch { /* storage unavailable */ }
  return !hidden && !atOwnLocation && (!TEST || params.has('relay'));
}
function setVisible(on) {
  try { if (on) localStorage.removeItem(HIDE_KEY); else localStorage.setItem(HIDE_KEY, '1'); } catch { /* storage unavailable */ }
  if (on) atOwnLocation = false;
  mp.setOnline(on);
  flash(on ? 'Online: other players can see you' : 'Hidden: other players can\'t see you');
}
function showOnline(status, count) {
  const el = $('online'), short = touch.enabled;
  el.classList.toggle('on', status === 'online');
  el.querySelector('.label').textContent = {
    off: short ? 'Off' : 'Hidden',
    connecting: short ? '…' : 'Connecting…',
    offline: short ? '!' : 'Offline, retrying',
    online: short ? String(count) : `Online · ${count ? `${count} nearby` : 'nobody nearby'}`,
  }[status];
}
character.root.visible = false;
scene.add(character.root);

// ---------- session state ----------
let mode = 'boot';             // 'globe' | 'loading' | 'street'
let rearHeld = false;
let session = 0;
let frame = null, world = null, chunks = null, labels = null, player = null, spawn = null, traffic = null, far = null;
let globe = null;
let roadSigns = null;
let arcade = null, speedCams = null, races = null;
const nav = new Navigator($('nav'));
nav.onChange = (line) => { if (globe) globe.setRoute(line); };

function setMode(m) {
  rearHeld = false;
  mode = m;
  if (m === 'street') {
    last = performance.now();
    frames = fpsT = 0;
    quality.resetTiming();
  }
  document.body.dataset.mode = m;
  if (m !== 'globe') cancelSearch('search');
  if (m !== 'street') playing = false;
  keys.clear();
  dragging = false;
  if (m !== 'street') { $('sky-panel').hidePopover?.(); cancelSearch('address'); if (labels) labels.hideAll(); setOverlay(false); touch.reset(); closePhotos(); $('address').classList.add('hidden'); }
}

function getGlobe() {
  if (!globe) {
    globe = new Globe($('globe'), { lat: START.lat, lon: START.lon, zoom: 1.6 });
    globe.on('move', updateWalkButton);
    globe.on('moveend', updateCenter);
    updateCenter();
    updateWalkButton();
  }
  return globe;
}

// Spawn on the street nearest to the chosen point: its sidewalk if there is one, else the
// street edge. Without a street nearby (parks, countryside) use the nearest open ground.
function findSpawn(w, bearingDeg) {
  const free = (x, z) => !w.buildingAt(x, z) && !w.blocked(x, z, 0.45);
  let spot = null;
  const rd = w.nearestRoad(0, 0, 250);
  if (rd) {
    const a = rd.road.p[rd.seg], b = rd.road.p[rd.seg + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l, nx = -tz, nz = tx;
    const near = -rd.x * nx - rd.z * nz >= 0 ? 1 : -1; // side of the street the point is on
    const at = (side, d, along) => ({ x: rd.x + nx * side * d + tx * along, z: rd.z + nz * side * d + tz * along });
    search: for (const along of [0, 3, -3, 6, -6, 10, -10]) {
      for (const side of [near, -near]) {
        for (let d = rd.road.hw - 0.5; d < rd.road.hw + 9; d += 0.4) {
          const p = at(side, d, along);
          if (w.onSidewalk(p.x, p.z) && free(p.x, p.z)) { spot = p; break search; }
        }
      }
    }
    // No sidewalk: stand near the edge of the street, as far from the center as there is room.
    for (let d = rd.road.hw - 1.2; !spot && d >= 0; d -= 0.4) {
      const p = at(near, d, 0);
      if (free(p.x, p.z)) spot = p;
    }
  }
  for (let r = 0; !spot && r <= 60; r += 0.75) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 0.75);
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2, x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      if (free(x, z)) { spot = { x, z }; break; }
    }
  }
  spot ??= { x: 0, z: 0 };
  // Face along the street, in the direction closest to the map's bearing.
  let yaw = (-bearingDeg * Math.PI) / 180;
  const st = w.nearestRoad(spot.x, spot.z, 60);
  if (st) {
    const a = st.road.p[st.seg], b = st.road.p[st.seg + 1];
    const along = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
    const diff = (t) => Math.abs(Math.atan2(Math.sin(t - yaw), Math.cos(t - yaw)));
    yaw = diff(along) <= diff(along + Math.PI) ? along : along + Math.PI;
  }
  return { ...spot, yaw };
}

async function enterStreet(lat, lon, bearing = 0) {
  // A second destination can replace the shared scene during any await.
  // Only the latest visit may spawn a player or dismiss the loading screen.
  const token = ++session;
  setMode('loading');
  window.game.ready = false;
  delete document.documentElement.dataset.ready;
  $('local-start').classList.add('hidden');
  $('davis-start').classList.add('hidden');
  $('retry-scene').classList.add('hidden');
  if (globe) globe.hide();
  $('loading-text').textContent = 'Building the neighborhood…';
  $('loading-bar').style.width = '0%';
  if (chunks) chunks.dispose();
  if (labels) labels.clear();
  if (roadSigns) roadSigns.clear();
  minimap.clear();
  clearVehicles();
  player = null;
  droneRig.visible = false;
  drivingFX.clear();
  pedestrians.clear();
  sound.reset();
  character.root.visible = false;

  frame = new Frame(lat, lon);
  const nearby = destinations.find(([, , y, x]) => Math.abs(y - lat) < 0.2 && Math.abs(x - lon) < 0.2);
  atmo.setPlace(lat, lon, nearby?.[5]);
  milesThere = milesHere(lat, lon);
  const terrain = new Terrain(frame);
  world = new World(frame, terrain);
  if (traffic) traffic.dispose();
  traffic = new Traffic({ scene, world });
  traffic.onHorn = c => sound.horn(c);
  traffic.miles = milesThere;
  arcade = new Arcade({ world, traffic, flash,
    hud: { box: $('arcade'), points: $('sp-total'), nitro: $('arcade').querySelector('.nitro i'), pops: $('sp-pops') } });
  world.onBreak = () => arcade.smashed();
  if (speedCams) speedCams.dispose();
  if (races) races.dispose();
  const award = (pts, label, nitro) => arcade.award(pts, label, nitro);
  speedCams = new SpeedCams({ scene, world, pop: eventPop, award });
  races = new Races({ scene, world, traffic, pop: eventPop, award, flash, hud: { box: $('race') } });
  mp.setWorld(frame, world);
  labels = new Labels(world, scene, camera, $('tags'));
  labels.onChange = setLabelButtons;
  setLabelButtons(labels.mode);
  roadSigns = new RoadSigns(scene, world);
  chunks = new ChunkManager({ frame, world, scene, labels, minimap, materials, terrain, signs: roadSigns });
  try {
    const people = pedestrians.prepare();
    // The campus atlas is shared by Angell Hall and Burton Tower. Start it
    // during loading even when the first camera faces away from campus.
    const nearCampus = Math.hypot(...frame.toLocal(42.278, -83.739)) < 2200;
    const atlas = nearCampus ? materials.campusPhoto.map : null;
    // Parked cars use the car models, so give them a moment to load first.
    await Promise.race([carsReady, new Promise((r) => setTimeout(r, 5000))]);
    if (token !== session) return false;
    await chunks.warmup(0, 0, (p) => { $('loading-bar').style.width = `${Math.round(p * 90)}%`; });
    if (token !== session) return false;
    $('loading-text').textContent = 'Preparing the first view…';
    // Don't hold the scene for slow character downloads. Rigs have a fallback.
    await Promise.race([Promise.all([people, character.ready]), new Promise(r => setTimeout(r, 500))]);
    if (token !== session) return false;
    if (atlas?.image) renderer.initTexture(atlas);
    await renderer.compileAsync(scene, camera);
  } catch (e) {
    if (token !== session) return false;
    console.warn(e);
    $('local-start').classList.toggle('hidden', lat === destinations[0][2] && lon === destinations[0][3]);
    $('davis-start').classList.toggle('hidden', lat === destinations[1][2] && lon === destinations[1][3]);
    $('loading-text').textContent = 'Unable to load the nearby streets. Check your connection and try again.';
    $('retry-scene').classList.remove('hidden');
    return false;
  }
  if (token !== session) return false;
  if (far) far.dispose();
  far = new FarView({ scene, frame, base: terrain.base });
  spawn = findSpawn(world, bearing);
  player = new Player(world, character, camera);
  player.spawn(spawn.x, spawn.z, spawn.yaw);
  character.root.visible = true;
  nav.reframe(frame, spawn.x, spawn.z);
  placeName(lat, lon).then((n) => { if (token === session) world.placeName = n; }).catch(() => {});
  // Upload geometry, textures and shadow maps while the loading screen is
  // still up. The cost of that draw must not advance the player's clock.
  setTravel('foot');
  player.update(0, { fwd: 0, right: 0, lookX: 0, lookY: 0, zoom: 0 });
  atmo.follow(player.pos);
  atmo.sky.position.copy(camera.position);
  renderer.render(scene, camera);
  $('loading-bar').style.width = '100%';
  setMode('street');
  if (!profile.saved && !TEST && !REALWORLD) openProfile();
  else if (REALWORLD || TEST) { playing = true; setOverlay(false); mp.setOnline(wantOnline()); }
  else { startOrPause(); mp.setOnline(wantOnline()); }
  window.game.ready = true;
  document.documentElement.dataset.ready = 'true';
  if (window.parent !== window) {
    window.parent.postMessage({ type: 'sherp-street', ready: true }, location.origin);
  }
  return true;
}

// ---------- globe / map ----------
function openGlobe(kind) {
  if (locked) document.exitPointerLock();
  const g = getGlobe();
  setMode('globe');
  g.show();
  $('globe-back').classList.toggle('hidden', !player);
  $('drive-to').classList.toggle('hidden', !player);
  if (player && frame) {
    const [lat, lon] = frame.toLatLon(player.pos.x, player.pos.z);
    const bearing = (-player.camYaw * 180) / Math.PI;
    if (kind === 'globe' && !g.offline) {
      g.jumpTo({ lat, lon, zoom: 17, bearing, pitch: 55 });
      g.flyTo({ lat, lon, zoom: 2.2, bearing: 0, pitch: 0, duration: 3500 });
    } else {
      g.jumpTo({ lat, lon, zoom: 17.3, bearing, pitch: 0 });
    }
  }
  updateWalkButton();
}

function backToStreet() {
  if (!player) return;
  globe.hide();
  setMode('street');
  startPlaying();
}

function updateCenter() {
  const { lat, lon } = globe.view;
  const label = lat.toFixed(5) + '°, ' + lon.toFixed(5) + '°';
  $('map-center').textContent = label;
}

function updateWalkButton() {
  if (!globe) return;
  const ok = globe.view.zoom >= WALK_ZOOM;
  const label = ok ? 'Walk here' : 'Zoom in to walk';
  if ($('walk').textContent !== label) $('walk').textContent = label;
  $('walk').classList.toggle('dim', !ok);
}

$('walk').addEventListener('click', () => {
  const v = globe.view;
  if (v.zoom < WALK_ZOOM) { globe.flyTo({ ...v, zoom: 16.8, duration: 2000 }); return; }
  if (player && frame) {
    // Close by: just move within the current world.
    const [x, z] = frame.toLocal(v.lat, v.lon);
    if (Math.hypot(x - player.pos.x, z - player.pos.z) < 500 && world.near(x, z).length) {
      player.spawn(x, z, (-v.bearing * Math.PI) / 180);
      backToStreet();
      return;
    }
  }
  enterStreet(v.lat, v.lon, v.bearing);
});
$('globe-back').addEventListener('click', backToStreet);

// Navigate from where you are to the point in the middle of the map.
$('drive-to').addEventListener('click', () => {
  if (!player || !frame) return;
  const v = globe.view, dest = { lat: v.lat, lon: v.lon, name: '' };
  const p = player.vehicle || player.pos;
  nav.start(frame, p.x, p.z, dest);
  placeName(v.lat, v.lon).then((n) => { if (n) dest.name = n; }).catch(() => {});
  backToStreet();
});

function openAddress() {
  if (locked) document.exitPointerLock();
  keys.clear();
  touch.reset();
  $('address-status').textContent = '';
  $('address').classList.remove('hidden');
  const input = $('address-q');
  input.focus();
  input.select();
}

function closeAddress(resumePause = true) {
  cancelSearch('address');
  $('address').classList.add('hidden');
  if (!resumePause) return;
  if (mode === 'street' && !locked && !dragLook && !TEST) { playing = false; setOverlay(true); }
}

// Ignore late responses when switching locations or dismissing a dialog.
const searches = new Map();
function cancelSearch(kind) {
  searches.get(kind)?.abort();
  searches.delete(kind);
  $(kind === 'address' ? 'address-status' : 'results').replaceChildren();
}

$('to-address').addEventListener('click', openAddress);
$('address-cancel').addEventListener('click', () => closeAddress());
for (const kind of ['address', 'search']) {
  const input = $(kind + '-q');
  const form = $(kind === 'address' ? 'address-form' : 'search');
  const list = $(kind === 'address' ? 'address-status' : 'results');
  input.addEventListener('input', () => cancelSearch(kind));
  input.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape') return;
    event.preventDefault();
    if (kind === 'address') closeAddress();
    else cancelSearch(kind);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    cancelSearch(kind);
    const q = input.value.trim();
    if (!q) { list.textContent = 'Enter a place name or coordinates.'; return; }
    const controller = new AbortController();
    searches.set(kind, controller);
    list.textContent = 'Searching…';
    try {
      const results = await searchPlaces(q, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
      if (controller.signal.aborted) return;
      if (!results.length) { list.textContent = 'No matches. Try another place or latitude, longitude.'; return; }
      if (kind === 'address') {
        closeAddress(false);
        enterStreet(results[0].lat, results[0].lon, 0);
        return;
      }
      list.replaceChildren();
      for (const result of results) {
        const b = document.createElement('button');
        b.textContent = result.name;
        b.addEventListener('click', () => {
          input.value = result.name;
          list.replaceChildren();
          globe.showPlace(result);
          $('walk').focus();
        });
        list.appendChild(b);
      }
    } catch {
      if (!controller.signal.aborted) list.textContent = 'Place search unavailable. Enter latitude, longitude instead.';
    } finally {
      if (searches.get(kind) === controller) searches.delete(kind);
    }
  });
}

// ---------- input ----------
const keys = new Set();
let mouseDX = 0, mouseDY = 0, zoomAcc = 0, jumpQueued = false;
let locked = false, dragLook = !REALWORLD, dragging = false, playing = false;
let shiftUp = 0, sprintKey = false;  // press Shift again right after letting go (and hold) to sprint

function setOverlay(show) { $('intro').classList.toggle('hidden', !show); }

function startPlaying() {
  const canvas = renderer.domElement;
  if (canvas.requestPointerLock && !dragLook && !TEST) {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => { dragLook = true; playing = true; setOverlay(false); });
  } else {
    playing = true; setOverlay(false);
  }
}

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (locked) { playing = true; setOverlay(false); }
  else if (mode === 'street' && !dragLook && $('address').classList.contains('hidden')) { playing = false; setOverlay(true); }
});
document.addEventListener('pointerlockerror', () => { dragLook = true; playing = true; setOverlay(false); });
document.addEventListener('mousemove', (e) => {
  if (locked || (dragLook && dragging)) { mouseDX += e.movementX; mouseDY += e.movementY; }
});
renderer.domElement.addEventListener('mousedown', () => { if (dragLook) dragging = true; else if (mode === 'street' && !locked) startPlaying(); });
window.addEventListener('mouseup', () => { dragging = false; });
renderer.domElement.addEventListener('wheel', (e) => { zoomAcc += e.deltaY * 0.004; }, { passive: true });
window.addEventListener('blur', () => { keys.clear(); sprintKey = false; rearHeld = false; sound.quiet(); });
$('play').addEventListener('click', startPlaying);
touch.onEnable = () => { if (mode === 'street') { playing = true; setOverlay(false); } };
$('to-globe').addEventListener('click', () => openGlobe('globe'));

const actions = {};
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || (e.target instanceof HTMLButtonElement && e.code === 'Space')) return;
  if ($('sky-panel').matches(':popover-open')) return;
  if (aboutOpen()) { if (e.code === 'Escape') closeAbout(); return; }
  if (profileOpen()) { if (e.code === 'Escape' || e.code === 'Enter') closeProfile(); return; }
  if (mode === 'globe') {
    if (e.code === 'KeyN' && !e.repeat && !e.metaKey && !e.ctrlKey) globe.map.resetNorthPitch();
    if (e.code === 'KeyP' && !e.repeat) { e.preventDefault(); openAddress(); return; }
    if (e.code === 'Escape' && player) backToStreet();
    if ((e.code === 'KeyM' || e.code === 'KeyG') && player && !e.repeat) backToStreet();
    return;
  }
  if (mode !== 'street') return;
  if (!$('address').classList.contains('hidden')) {
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); closeAddress(); }
    return;
  }
  if (photoView) {
    if (e.code === 'Escape') closePhotos();
    else if (e.code === 'KeyP') { closePhotos(); openAddress(); }
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') showPhoto(photoView.i + 1);
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') showPhoto(photoView.i - 1);
    e.preventDefault();
    return;
  }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (!e.repeat) {
    if (e.code === 'Space') jumpQueued = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') sprintKey = performance.now() - shiftUp < 300;
    if (actions[e.code]) actions[e.code]();
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !keys.has('ShiftLeft') && !keys.has('ShiftRight')) {
    sprintKey = false;
    shiftUp = performance.now();
  }
});

// ---------- HUD ----------
function setLabelButtons(m) {
  for (const b of document.querySelectorAll('#labelmode button')) {
    b.classList.toggle('on', b.dataset.mode === m);
    b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  }
}
for (const b of document.querySelectorAll('#labelmode button')) {
  b.addEventListener('click', () => labels && labels.setMode(b.dataset.mode));
}

function renderCard(it) {
  const cat = CATS[it.cat] || CATS.service;
  const p = it.poi || {};
  const rows = [];
  if (p.ad) rows.push(`<div class="row"><span>Address</span>${escapeHtml(p.ad)}</div>`);
  if (p.cu) rows.push(`<div class="row"><span>Cuisine</span>${escapeHtml(p.cu)}</div>`);
  if (p.oh) rows.push(`<div class="row"><span>Hours</span>${escapeHtml(p.oh)}</div>`);
  if (p.ph) rows.push(`<div class="row"><span>Phone</span>${escapeHtml(p.ph)}</div>`);
  if (p.w) rows.push(`<div class="row"><span>Web</span>${escapeHtml(p.w.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</div>`);
  return `<div class="cat" style="color:${cat.color}">${escapeHtml(it.kind || cat.label)}</div><div class="name">${escapeHtml(it.name)}</div>${rows.join('')}`;
}

// Photos of the place on the card (Wikimedia), shown on the card and in the photo viewer.
let cardPhotos = null, photoView = null;

function loadCardPhotos(it) {
  if (!it.name) return;
  const q = it.poi && Number.isFinite(it.poi.x) ? it.poi : it;
  const [lat, lon] = frame.toLatLon(q.x, q.z);
  placePhotos(it.name, lat, lon).then((r) => {
    if (cardId !== it.id || !r.photos.length) return;
    cardPhotos = { name: it.name, ...r };
    const ph = r.photos[0], n = r.photos.length;
    $('card').insertAdjacentHTML('beforeend', `<img class="photo" src="${escapeHtml(ph.thumb)}" alt="">`
      + `<div class="credit">Photo: ${escapeHtml(ph.author)} · ${escapeHtml(ph.license)} · Wikimedia Commons</div>`
      + `<div class="hint">${touch.enabled ? 'Tap' : 'Click'} to see ${n > 1 ? `${n} photos` : 'the photo'}</div>`);
    $('card').classList.add('has-photos');
  });
}

function openPhotos() {
  if (!cardPhotos) { flash('No photos of this place'); return; }
  if (locked) document.exitPointerLock();
  keys.clear();
  touch.reset();
  photoView = { ...cardPhotos, i: 0 };
  showPhoto(0);
  $('photos').classList.remove('hidden');
}

function showPhoto(i) {
  const v = photoView, n = v.photos.length;
  v.i = (i + n) % n;
  const ph = v.photos[v.i];
  const img = $('ph-img');
  img.onerror = () => { img.onerror = null; img.src = ph.thumb; };  // originals smaller than 1280 px
  img.src = ph.large;
  $('ph-title').textContent = v.name;
  $('ph-count').textContent = n > 1 ? `${v.i + 1} / ${n}` : '';
  const link = (url, label) => (url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(label)}</a>` : escapeHtml(label));
  $('ph-credit').innerHTML = `${link(ph.page, ph.title)} · ${escapeHtml(ph.author)} · ${link(ph.licenseUrl, ph.license)} · Wikimedia Commons`
    + (v.more ? ` · ${link(v.more, 'More photos')}` : '');
  for (const b of [$('ph-prev'), $('ph-next')]) b.classList.toggle('hidden', n < 2);
}

function closePhotos() {
  if (!photoView) return;
  photoView = null;
  $('photos').classList.add('hidden');
  $('ph-img').removeAttribute('src');
}

$('card').addEventListener('click', openPhotos);

// ---------- about ----------
const aboutOpen = () => $('about').open;
function openAbout() {
  if (locked) document.exitPointerLock();
  keys.clear();
  touch.reset();
  $('about').showModal();
}
function closeAbout() { $('about').close(); }

// ---------- name and character ----------
const profileOpen = () => !$('profile').classList.contains('hidden');
function setLookButtons() {
  for (const b of document.querySelectorAll('#profile-look button')) b.classList.toggle('on', b.dataset.look === profile.look);
}
function openProfile() {
  if (locked) document.exitPointerLock();
  keys.clear();
  touch.reset();
  playing = false;
  setOverlay(false);
  $('profile-name').value = profile.name;
  setLookButtons();
  $('profile').classList.remove('hidden');
  if (!touch.enabled) $('profile-name').focus();
}
function closeProfile() {
  profile.name = $('profile-name').value;
  saveProfile(profile);
  mp.setProfile(profile.name, profile.look);
  if (mode === 'street' && !mp.wanted) mp.setOnline(wantOnline());
  $('profile').classList.add('hidden');
  $('profile-name').blur();
  if (mode === 'street') startOrPause();
}
// Into the game: straight away on touch screens and in tests, else via the click-to-play panel.
// ---------- cars and bikes ----------
const carsReady = loadCars();
const vehicles = new Set();   // vehicles in this world: summoned ones and parked cars someone took
let myCar = null, myBike = null, myTruck = null;
const droneRig = makeDrone(scene);

// Sound needs a user gesture before the browser will play it.
const audio = new AudioGate();
const sound = new Soundscape(audio);
try { audio.on = localStorage.getItem('openworld.sound') !== 'off'; } catch { /* storage unavailable */ }
for (const ev of ['keydown', 'pointerdown', 'touchstart']) window.addEventListener(ev, () => sound.unlock(), { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) sound.quiet(); });

function clearVehicles() {
  if (player && player.vehicle) player.exit();
  for (const v of vehicles) { scene.remove(v.root); v.dispose(); }
  vehicles.clear();
  myCar = myBike = myTruck = null;
}

function addVehicle(v, x, z, yaw) {
  scene.add(v.root);
  vehicles.add(v);
  v.place(x, z, yaw, world);
  world.obstacles.add(v);
  // Keep the world tidy: at most 8, dropping the oldest one nobody is using.
  if (vehicles.size > 8) {
    const old = [...vehicles].find((o) => !o.driver && o !== myCar && o !== myBike);
    if (old) { vehicles.delete(old); world.obstacles.delete(old); scene.remove(old.root); old.dispose(); }
  }
  return v;
}

// Where a summoned car goes: the right-hand lane of the nearest street, pointing the way the
// camera faces; else just ahead of the player. A bike goes beside the player.
function vehicleSpot(kind) {
  const p = player.pos, fx = -Math.sin(player.camYaw), fz = -Math.cos(player.camYaw);
  const free = (x, z, r) => !world.buildingAt(x, z) && !world.blocked(x, z, r);
  if (kind === 'car') {
    const rd = world.nearestRoad(p.x, p.z, 40);
    if (rd) {
      const a = rd.road.p[rd.seg], b = rd.road.p[rd.seg + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
      if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
      const rx = -tz, rz = tx, lane = rd.road.ow ? 0 : rd.road.hw * 0.28;
      for (const along of [0, 6, -6, 12, -12, 20, -20]) {
        const x = rd.x + tx * along + rx * lane, z = rd.z + tz * along + rz * lane;
        if (free(x, z, 1.1)) return { x, z, yaw: Math.atan2(-tx, -tz) };
      }
    }
    for (const d of [5, 8, 3]) {
      const x = p.x + fx * d, z = p.z + fz * d;
      if (free(x, z, 1.1)) return { x, z, yaw: player.camYaw };
    }
    return null;
  }
  const rx = Math.cos(player.camYaw), rz = -Math.sin(player.camYaw);
  for (const [s, f] of [[1.2, 0.6], [-1.2, 0.6], [0, 1.6], [1.2, -1]]) {
    const x = p.x + rx * s + fx * f, z = p.z + rz * s + fz * f;
    if (free(x, z, 0.45)) return { x, z, yaw: player.camYaw };
  }
  return { x: p.x + rx * 1.2, z: p.z + rz * 1.2, yaw: player.camYaw };
}

function markTravel(next) {
  travel = next;
  document.documentElement.dataset.travel = next;
  for (const button of document.querySelectorAll('#rw-modes button')) {
    const on = button.dataset.travel === next;
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', String(on));
  }
}

function setTravel(next) {
  if (!player || !world) { markTravel(next); return; }
  if (next === 'car' || next === 'truck') {
    if (player.vehicle && (next === 'truck' ? player.vehicle.type !== 'van' : player.vehicle.kind !== 'car' || player.vehicle.type === 'van')) player.exit();
    if (travel === 'drone') {
      player.char.root.visible = true;
      droneRig.visible = false;
    }
    if (!player.vehicle) summon(next === 'truck' ? 'truck' : 'car');
    const ride = next === 'truck' ? myTruck : myCar;
    if (ride && !player.vehicle) player.enter(ride);
    markTravel(player.vehicle ? next : 'foot');
    return;
  }
  if (next === 'foot') {
    if (player.vehicle) player.exit();
    player.char.root.visible = true;
    droneRig.visible = false;
    player.camPitch = 0.16;
    markTravel(next);
    return;
  }
  if (next === 'drone') {
    if (player.vehicle) player.exit();
    player.char.root.visible = false;
    droneRig.visible = true;
    droneRig.position.set(player.pos.x, player.pos.y, player.pos.z);
    droneRig.rotation.y = player.camYaw;
    const ground = world.groundAt(player.pos.x, player.pos.z);
    if (player.pos.y < ground + 8) player.pos.y = ground + 24;
    markTravel('drone');
  }
}

function flyDrone(dt, input) {
  player.camYaw -= input.lookX;
  player.camPitch = Math.max(-1.1, Math.min(1.1, player.camPitch + input.lookY));
  const pace = input.gait >= 2 ? 40 : input.gait >= 1 ? 24 : 14;
  const yaw = player.camYaw;
  const cp = Math.cos(player.camPitch), sp = Math.sin(player.camPitch);
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  player.pos.x += (fx * cp * input.fwd + rx * input.right) * pace * dt;
  player.pos.y += sp * input.fwd * pace * dt;
  player.pos.z += (fz * cp * input.fwd + rz * input.right) * pace * dt;
  const floor = world.groundAt(player.pos.x, player.pos.z) + 1.5;
  if (player.pos.y < floor) player.pos.y = floor;
  player.char.root.visible = false;
  droneRig.position.set(player.pos.x, player.pos.y, player.pos.z);
  droneRig.rotation.y = yaw;
  const back = 7;
  camera.position.set(
    player.pos.x + Math.sin(yaw) * back,
    player.pos.y + 2.4,
    player.pos.z + Math.cos(yaw) * back,
  );
  camera.lookAt(player.pos.x, player.pos.y + 0.3, player.pos.z);
  const p = player.pos;
  document.documentElement.dataset.pos = `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`;
  document.documentElement.dataset.agl = (p.y - world.groundAt(p.x, p.z)).toFixed(1);
}

function makeDrone(target) {
  const rig = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: '#d5dbe1', roughness: 0.4, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: '#242a30', roughness: 0.55 });
  rig.add(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.7), shell));
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.045, 0.07), dark);
    arm.rotation.y = angle;
    rig.add(arm);
  }
  for (const x of [-0.42, 0.42]) for (const z of [-0.42, 0.42]) {
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 8), dark);
    motor.position.set(x, 0.1, z);
    rig.add(motor);
  }
  target.add(rig);
  rig.visible = false;
  return rig;
}

function summon(kind) {
  if (!player || mode !== 'street') return;
  if (player.vehicle) { flash('Get out first (F)'); return; }
  if (kind === 'car' && !myCar && !carsReadyNow()) { flash('Cars are still loading…'); return; }
  if (kind === 'truck' && !myTruck && !carsReadyNow()) { flash('Trucks are still loading…'); return; }
  const spot = vehicleSpot(kind === 'truck' ? 'car' : kind);
  if (!spot) { flash('No room for a vehicle here'); return; }
  if (kind === 'truck') {
    if (!myTruck) myTruck = addVehicle(new Vehicle('car', 'van'), spot.x, spot.z, spot.yaw);
    else { world.obstacles.delete(myTruck); myTruck.place(spot.x, spot.z, spot.yaw, world); world.obstacles.add(myTruck); }
    flash('Box truck');
    return;
  }
  let v = kind === 'car' ? myCar : myBike;
  // Your car already close by: swap it for the next model.
  if (v && kind === 'car' && Math.hypot(v.x - player.pos.x, v.z - player.pos.z) < 15) {
    const next = CAR_TYPES[(CAR_TYPES.indexOf(v.type) + 1) % CAR_TYPES.length];
    const swapped = new Vehicle('car', next);
    vehicles.delete(v); world.obstacles.delete(v); scene.remove(v.root); v.dispose();
    myCar = addVehicle(swapped, v.x, v.z, v.yaw);
    carFlash(swapped);
    return;
  }
  if (v) { world.obstacles.delete(v); v.place(spot.x, spot.z, spot.yaw, world); world.obstacles.add(v); }
  else {
    v = addVehicle(new Vehicle(kind, CAR_TYPES[0]), spot.x, spot.z, spot.yaw);
    if (kind === 'car') myCar = v; else myBike = v;
  }
  if (kind === 'car') carFlash(v);
  else flash(`Your bike is here: ${touch.enabled ? 'tap Get on' : 'press F to get on'}`);
}

function carFlash(v) {
  const m = CAR_MODELS[v.type];
  flash(`${m.label}, top speed ${Math.round(m.maxFwd * 3.6)} km/h · ${touch.enabled ? 'Car again for another model' : 'V again for another model'}`);
}
let carsLoadedFlag = false;
carsReady.then(cars => { carsLoadedFlag = cars.size > 0; });
const carsReadyNow = () => carsLoadedFlag;

// The vehicle the player could get into right now: one of ours, or a parked car.
function vehicleInReach() {
  if (!player || player.vehicle) return null;
  const p = player.pos;
  let best = null, bd = 1.6;
  for (const v of vehicles) {
    if (v.driver) continue;
    const d = v.reach(p.x, p.z);
    if (d < bd) { bd = d; best = v; }
  }
  if (best) return { vehicle: best };
  const parked = carsReadyNow() ? world.parkedCarNear(p.x, p.z, 1.4) : null;
  if (parked) return { parked };
  const moving = traffic ? traffic.nearest(p.x, p.z, 1.4) : null;
  return moving ? { traffic: moving } : null;
}

function useVehicle() {
  if (!player || mode !== 'street') return;
  if (player.vehicle) { player.exit(); return; }
  const r = vehicleInReach();
  if (!r) { flash(touch.enabled ? 'Nothing to get into here: tap Car or Bike' : 'Nothing to get into here: V for a car, B for a bike'); return; }
  let v = r.vehicle;
  if (r.parked) {
    const c = r.parked;
    v = addVehicle(new Vehicle('car', c.type), c.x, c.z, Math.atan2(-c.ux, -c.uz));
    takeParkedCar(c);
  } else if (r.traffic) {
    const t = traffic.take(r.traffic);
    v = addVehicle(new Vehicle('car', t.type), t.x, t.z, t.yaw);
  }
  player.enter(v);
}

// Speed units: the place's own (mph in the US and UK) unless the player picked one.
let milesThere = false;
let unitsPick = null;
try { unitsPick = ['mph', 'kmh'].includes(localStorage.getItem('openworld.units')) ? localStorage.getItem('openworld.units') : null; } catch { /* storage unavailable */ }
const showMiles = () => (unitsPick ? unitsPick === 'mph' : milesThere);
function selectSetting(group, value) {
  for (const button of $(group).querySelectorAll('button')) {
    const current = button.dataset.v === value;
    button.classList.toggle('on', current);
    button.setAttribute('aria-pressed', String(current));
  }
}
function setUnits(u) {
  unitsPick = u;
  try { if (u) localStorage.setItem('openworld.units', u); else localStorage.removeItem('openworld.units'); } catch { /* storage unavailable */ }
  selectSetting('units-mode', u || 'auto');
  flash(`Speed in ${showMiles() ? 'mph' : 'km/h'}`);
}
for (const b of document.querySelectorAll('#units-mode button')) b.addEventListener('click', () => setUnits(b.dataset.v === 'auto' ? null : b.dataset.v));
selectSetting('units-mode', unitsPick || 'auto');

// Big message for events: a title, an optional speed (m/s, shown in the player's units) and a line
// under it (text, or { best } m/s).
let popTimer = null;
function eventPop(title, ms, sub) {
  const miles = showMiles(), unit = miles ? 'mph' : 'km/h', k = miles ? MPH_PER_MS : KMH_PER_MS;
  const big = ms != null ? `<b>${Math.round(ms * k)}</b><small>${unit}</small>` : '';
  const line = sub && typeof sub === 'object' ? `best ${Math.round(sub.best * k)} ${unit}` : sub || '';
  const el = $('event-pop');
  el.innerHTML = `<div class="t">${escapeHtml(title)}</div>${big ? `<div class="v">${big}</div>` : ''}${line ? `<div class="s">${escapeHtml(line)}</div>` : ''}`;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(popTimer);
  popTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// Bottom-of-screen hint: what F does here, or the speed and the road's limit while driving.
function updateDriveHint() {
  const el = $('drive-hint');
  let html = '';
  if (player && player.vehicle) {
    const v = player.vehicle, miles = showMiles();
    const speed = Math.round(v.groundSpeed * (miles ? MPH_PER_MS : KMH_PER_MS));
    const rd = world.nearestRoad(v.x, v.z, 12, (r) => r.kind === 'car' || r.kind === 'service');
    let sign = '', over = false;
    if (rd && v.kind === 'car') {
      const lim = speedLimit(rd.road, milesThere);
      over = v.groundSpeed > lim.ms * 1.08;
      sign = milesThere ? `<span class="limit us"><small>SPEED<br>LIMIT</small>${lim.value}</span>` : `<span class="limit eu">${lim.value}</span>`;
    }
    html = `${sign}${escapeHtml(v.spec.label)} &nbsp; <b class="${over ? 'over' : ''}">${speed}</b> ${miles ? 'mph' : 'km/h'}${touch.enabled ? '' : (v.kind === 'car' ? ' &nbsp; <kbd>Shift</kbd> nitrous &nbsp; <kbd>S</kbd> brake/reverse' : '') + ' &nbsp; <kbd>F</kbd> get out &nbsp; <kbd>Space</kbd> ' + (v.kind === 'car' ? 'handbrake' : 'brake')}`;
  } else if (player) {
    const r = vehicleInReach();
    if (r) {
      const bike = r.vehicle && r.vehicle.kind === 'bike';
      html = touch.enabled ? '' : `<kbd>F</kbd> ${bike ? 'get on the bike' : 'get in the car'}`;
    }
    $('btn-use').textContent = r && r.vehicle && r.vehicle.kind === 'bike' ? 'Get on' : 'Get in';
    $('btn-use').classList.toggle('hidden', !r);
  }
  if (player && player.vehicle) { $('btn-use').textContent = 'Get out'; $('btn-use').classList.remove('hidden'); }
  $('btn-jump').textContent = player?.vehicle?.kind === 'car' ? 'Handbrake' : player?.vehicle ? 'Brake' : 'Jump';
  $('btn-horn').classList.toggle('hidden', player?.vehicle?.kind !== 'car');
  document.body.classList.toggle('driving', !!(player && player.vehicle));
  if (!REALWORLD && travel !== 'drone') {
    const current = player?.vehicle?.kind || 'foot';
    if (current !== travel) markTravel(current);
  }
  if (html !== lastHint) {
    lastHint = html;
    el.innerHTML = html;
  }
  el.classList.toggle('show', !!html);
}
$('btn-car').addEventListener('click', () => summon('car'));
$('btn-bike').addEventListener('click', () => summon('bike'));
$('btn-use').addEventListener('click', useVehicle);
$('btn-horn').addEventListener('click', () => { if (playing && player?.vehicle?.kind === 'car') sound.horn(); });
$('btn-rear').addEventListener('pointerdown', e => { e.preventDefault(); rearHeld = true; $('btn-rear').setPointerCapture(e.pointerId); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) $('btn-rear').addEventListener(ev, () => { rearHeld = false; });

function startOrPause() {
  if (TEST || touch.enabled || dragLook) startPlaying(); else setOverlay(true);
}
$('profile-name').maxLength = NAME_MAX;
$('profile-name').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); closeProfile(); } });
for (const b of document.querySelectorAll('#profile-look button')) {
  b.addEventListener('click', () => { profile.look = b.dataset.look; character.setLook(profile.look); setLookButtons(); });
}
$('profile-done').addEventListener('click', closeProfile);
$('about-profile').addEventListener('click', () => { closeAbout(); openProfile(); });
$('about-btn').addEventListener('click', openAbout);
$('globe-about').addEventListener('click', openAbout);
$('intro-about').addEventListener('click', openAbout);
$('about-close').addEventListener('click', closeAbout);
$('about').addEventListener('click', (e) => { if (e.target === $('about')) closeAbout(); });
$('ph-close').addEventListener('click', closePhotos);
$('ph-prev').addEventListener('click', () => showPhoto(photoView.i - 1));
$('ph-next').addEventListener('click', () => showPhoto(photoView.i + 1));

let flashT = 0;
function flash(text) { $('flash').textContent = text; $('flash').classList.add('show'); flashT = 1.6; }

actions.KeyL = () => { if (labels) { labels.cycle(); flash(`Labels: ${labels.mode}`); } };
actions.KeyR = () => { if (player && spawn) { player.spawn(spawn.x, spawn.z, spawn.yaw); flash('Back to where you started'); } };
actions.KeyM = () => openGlobe('map');
actions.KeyP = openAddress;
actions.KeyI = openAbout;
actions.KeyO = () => setVisible(!mp.wanted);
actions.Escape = () => {
  if (dragLook && !touch.enabled) {
    playing = !playing;
    setOverlay(!playing);
    keys.clear();
    dragging = false;
  }
};
actions.KeyV = () => summon('car');
actions.KeyB = () => summon('bike');
actions.KeyX = () => setTravel('foot');
actions.KeyF = useVehicle;
actions.KeyH = () => { if (playing && player?.vehicle?.kind === 'car') sound.horn(); };
// Time and weather: live (the real ones there) or picked.
function syncQualityButtons() {
  selectSetting('render-quality', quality.mode);
}
for (const b of document.querySelectorAll('#render-quality button')) b.addEventListener('click', () => {
  quality.setMode(b.dataset.v); syncQualityButtons();
});
syncQualityButtons();
function setTimeMode(m) { atmo.setTimeMode(m); syncAtmoButtons(); flash(`Time: ${m === 'live' ? 'live (local time there)' : m}`); }
function setWeatherMode(m) { atmo.setWeatherMode(m); syncAtmoButtons(); flash(`Weather: ${m === 'live' ? 'live (real weather there)' : m}`); }
function syncAtmoButtons() {
  selectSetting('sky-presets', atmo.timeMode);
  selectSetting('sky-weather', atmo.weatherMode);
  selectSetting('time-mode', atmo.timeMode);
  selectSetting('weather-mode', atmo.weatherMode);
}
for (const b of document.querySelectorAll('#time-mode button')) b.addEventListener('click', () => setTimeMode(b.dataset.v));
for (const b of document.querySelectorAll('#weather-mode button')) b.addEventListener('click', () => setWeatherMode(b.dataset.v));
syncAtmoButtons();
const updateSkyPanel = skyControls(atmo, {
  setTimeMode, setWeatherMode, syncAtmoButtons,
  clearInput() { keys.clear(); touch.reset(); dragging = false; jumpQueued = false; },
});
actions.KeyT = () => setTimeMode(TIME_MODES[(TIME_MODES.indexOf(atmo.timeMode) + 1) % TIME_MODES.length]);
actions.KeyY = () => setWeatherMode(WEATHER_MODES[(WEATHER_MODES.indexOf(atmo.weatherMode) + 1) % WEATHER_MODES.length]);

actions.KeyU = () => setUnits(showMiles() ? 'kmh' : 'mph');
actions.KeyN = () => {
  audio.on = !audio.on;
  try { localStorage.setItem('openworld.sound', audio.on ? 'on' : 'off'); } catch { /* storage unavailable */ }
  flash(audio.on ? 'Sound on' : 'Sound off');
};
$('online').addEventListener('click', () => setVisible(!mp.wanted));
showOnline(mp.status, 0);
actions.KeyG = () => openGlobe('globe');

let driveSim = null;
let routeSerial = 0;
let routeLine = null;

function followRoute(vehicle, route) {
  const pts = route.pts;
  const cum = route.cum;
  const n = pts.length;
  let best = Infinity, bi = 0, bt = 0;
  for (let k = 0; k < n - 1; k++) {
    const p = pts[k], q = pts[k + 1];
    const dx = q[0] - p[0], dz = q[1] - p[1];
    const l2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((vehicle.x - p[0]) * dx + (vehicle.z - p[1]) * dz) / l2));
    const d = Math.hypot(p[0] + dx * t - vehicle.x, p[1] + dz * t - vehicle.z);
    if (d < best) { best = d; bi = k; bt = t; }
  }
  const span = cum[Math.min(bi + 1, n - 1)] - cum[bi];
  const along = cum[bi] + span * bt;
  const total = cum[n - 1] || 1;
  const left = total - along;
  if (left < 12) return { fwd: 0, right: 0, brake: 1, arrived: true, fraction: 1 };
  // Stay on the road centerline. If the car has drifted off, aim at the line
  // itself before looking farther ahead.
  const ahead = best > 5 ? 0 : Math.min(12, Math.max(6, Math.abs(vehicle.speed) * 0.7));
  const look = along + ahead;
  let li = bi;
  while (li < n - 2 && cum[li + 1] < look) li++;
  const aim = best > 5 ? pts[bi] : pts[Math.min(li + 1, n - 1)];
  const turn = vehicle.steerToPoint(aim[0], aim[1]);
  const target = best > 5 ? 4 : left < 36 ? 6 : Math.min(12, turn.cornerSpeed || 12);
  const fwd = Math.abs(vehicle.speed) < target ? 0.8 : 0;
  return { fwd, right: turn.steer, brake: 0, arrived: false, fraction: along / total };
}

async function beginSimulation(data) {
  const job = ++routeSerial;
  driveSim = { playing: false, fraction: 0 };
  try {
    const lat = data.from[1], lon = data.from[0];
    const here = player && frame ? frame.toLatLon(player.pos.x, player.pos.z) : null;
    const away = !here || Math.hypot(
      (here[1] - lon) * 111320 * Math.cos((lat * Math.PI) / 180),
      (here[0] - lat) * 110540,
    ) > 70;
    if (away || mode !== 'street' || !player) {
      const stayed = await enterStreet(lat, lon, 0);
      if (stayed === false) return;
    }
    if (job !== routeSerial || !player || !frame) return;
    droneRig.visible = false;
    if (player.vehicle) player.exit();
    summon(data.truck ? 'truck' : 'car');
    const ride = data.truck ? myTruck : myCar;
    if (ride && player.vehicle !== ride) player.enter(ride);
    if (!player.vehicle) throw new Error('No vehicle could be placed at the start.');
    travel = data.truck ? 'truck' : 'car';
    markTravel(travel);
    await nav.start(frame, player.vehicle.x, player.vehicle.z, {
      lat: data.to[1], lon: data.to[0], name: data.name || 'Destination',
    });
    if (job !== routeSerial) return;
    if (!nav.route) throw new Error('No drivable route was found between those points.');
    playing = true;
    setOverlay(false);
    driveSim.playing = !!data.play;
    showRouteLine(nav.route.pts);
    flash(data.play ? 'Driving to the destination' : 'Route ready');
    if (window.parent !== window)
      window.parent.postMessage({ type: 'sherp-route-status', ok: true }, location.origin);
  } catch (error) {
    driveSim = null;
    const message = error instanceof Error ? error.message : 'The trip could not be driven.';
    flash(message);
    if (window.parent !== window)
      window.parent.postMessage({ type: 'sherp-route-status', ok: false, error: message }, location.origin);
  }
}

function showRouteLine(pts) {
  if (routeLine) {
    scene.remove(routeLine);
    routeLine.geometry.dispose();
    routeLine.material.dispose();
  }
  if (!pts || pts.length < 2) return;
  const samples = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = samples[samples.length - 1];
    const b = pts[i];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(dist / 4));
    for (let s = 1; s <= steps; s++) {
      samples.push([
        a[0] + ((b[0] - a[0]) * s) / steps,
        a[1] + ((b[1] - a[1]) * s) / steps,
      ]);
    }
  }
  const width = 0.42;
  const edges = samples.map((sample, i) => {
    const before = samples[Math.max(0, i - 1)];
    const after = samples[Math.min(samples.length - 1, i + 1)];
    let dx = after[0] - before[0];
    let dz = after[1] - before[1];
    const length = Math.hypot(dx, dz) || 1;
    dx /= length;
    dz /= length;
    const [x, z] = sample;
    const y = (world?.groundAt(x, z) ?? 0) + 0.07;
    return [
      [x - dz * width * 0.5, y, z + dx * width * 0.5],
      [x + dz * width * 0.5, y, z - dx * width * 0.5],
    ];
  });
  const verts = [];
  for (let i = 1; i < edges.length; i++) {
    const [a, b] = edges[i - 1];
    const [c, d] = edges[i];
    verts.push(...a, ...c, ...b, ...b, ...c, ...d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  routeLine = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: '#d6fa61',
      depthWrite: false,
      transparent: true,
      opacity: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  routeLine.renderOrder = 12;
  routeLine.frustumCulled = false;
  scene.add(routeLine);
  document.body.dataset.routing = '1';
}

// ---------- loop ----------
let last = performance.now(), hudT = 0, miniT = 0, frames = 0, fpsT = 0, hashT = 0, farT = 0, lightT = 0;
let cardId = null, lastStreet = '', lastHint = '';
function loop(now) {
  // A callback queued during loading can have a timestamp older than the
  // first draw. Ignore it rather than charging that time to the next frame.
  if (now < last) {
    if (activePane) animationFrame = requestAnimationFrame(loop);
    return;
  }
  const elapsed = (now - last) / 1000;
  const dt = Math.min(0.05, elapsed);
  last = now;
  if (flashT > 0) { flashT -= dt; if (flashT <= 0) $('flash').classList.remove('show'); }

  if (mode === 'street' && player) {
    const k = (...c) => c.some((x) => keys.has(x));
    const active = playing;
    const tc = touch.read();
    const shift = k('ShiftLeft', 'ShiftRight') ? (sprintKey ? 2 : 1) : 0;
    const input = {
      fwd: active ? (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0) + tc.fwd : 0,
      right: active ? (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0) + tc.right : 0,
      gait: Math.max(shift, tc.gait),
      jump: active && (jumpQueued || tc.jump),
      brake: active && (k('Space') || tc.brake),
      boost: active && (k('ShiftLeft', 'ShiftRight') || tc.boost),
      lookBack: active && (k('KeyC') || rearHeld),
      wet: atmo.shown.rain,
      snow: atmo.shown.snow,
      lookX: mouseDX * MOUSE_SENS + tc.lookX + (active ? ((k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0)) * 2.2 * dt : 0),
      lookY: mouseDY * MOUSE_SENS + tc.lookY,
      zoom: zoomAcc + tc.zoom,
    };
    if (driveSim?.playing && player.vehicle && nav.route) {
      const cmd = followRoute(player.vehicle, nav.route);
      input.fwd = cmd.fwd;
      input.right = cmd.right;
      input.brake = cmd.brake;
      driveSim.fraction = cmd.fraction;
      if (cmd.arrived) {
        driveSim.playing = false;
        if (window.parent !== window)
          window.parent.postMessage({ type: 'sherp-route-progress', fraction: 1, arrived: true }, location.origin);
      }
    }
    mouseDX = 0; mouseDY = 0; zoomAcc = 0; jumpQueued = false;

    // The crash cam slows the world down.
    const sdt = dt * (arcade ? arcade.timeScale : 1);
    world.drivingWeather = { wet: atmo.shown.rain, snow: atmo.shown.snow };
    if (travel === 'drone') flyDrone(sdt, input);
    else player.update(sdt, input);
    const p = player.pos;
    // Widen the view when sprinting, and with speed and nitrous when driving.
    const dv = player.vehicle;
    const fov = dv
      ? FOV + 12 * Math.min(1, Math.max(0, (dv.groundSpeed - 15) / 30)) + (dv.boosting ? 9 : 0)
      : FOV + 7 * Math.min(1, Math.max(0, (player.speed - RUN) / (SPRINT - RUN)));
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-4 * dt));
      camera.updateProjectionMatrix();
    }
    // Driving: load ahead in the direction of travel.
    const v = player.vehicle;
    if (v) { const [fx, fz] = v.fwd; chunks.update(p.x + fx * v.speed * 3, p.z + fz * v.speed * 3); }
    else chunks.update(p.x, p.z);
    atmo.follow(p);
    atmo.sky.position.copy(camera.position);
    atmo.update(dt, { camera, world, player, traffic, time: now / 1000,
      clockDelta: playing && !document.hidden ? Math.min(1, elapsed) : 0 });
    updateTrees(now / 1000, atmo.weatherMode === 'live' ? (atmo.live?.windSpeed ?? 10.8) / 3.6 : 3, atmo.live?.windDir ?? 240);
    updateTreeDetail(now / 1000, chunks.chunks, p, MOBILE);
    // Keep the background ground just below the lowest nearby terrain, so on a hilltop it doesn't
    // hover over the valley.
    farT -= dt;
    if (farT <= 0) {
      farT = 1;
      let low = world.elevation(p.x, p.z);
      for (const r of [150, 350, 650]) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          low = Math.min(low, world.elevation(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r));
        }
      }
      farGround.position.y = low - 1.5;
      // High above the surroundings (a hill, a tower): the haze lifts so you can see far.
      if (far && far.ready) atmo.viewBoost = Math.min(1, Math.max(0, (camera.position.y - far.lowAround(p.x, p.z) - 40) / 260));
    }
    if (far) { far.update(p); farGround.visible = !far.ready; }
    farGround.position.x = p.x;
    farGround.position.z = p.z;
    labels.update(dt, p.x, p.z);
    roadSigns.update(dt, p.x, p.z);
    mp.update(dt, player);
    traffic.update(sdt, player);
    pedestrians.update(sdt, world, player, traffic, arcade.cam ? null : camera);
    arcade.update(dt, player);
    speedCams.update(sdt, player);
    races.update(sdt, player);
    document.body.classList.toggle('racing', races.active);
    if (player.vehicle) traffic.bump(player.vehicle.x, player.vehicle.z, 0);
    lightT -= dt;
    if (lightT <= 0) {
      lightT = 0.2;
      for (const ch of chunks.chunks.values()) if (ch.lights && ch.state === 'full') updateLights(ch.lights, traffic.time);
    }

    hudT -= dt;
    if (hudT <= 0) {
      hudT = 0.25;
      const loc = world.locate(p.x, p.z);
      const street = loc.street ? `<b>${escapeHtml(loc.street)}</b>${loc.cross ? ` &amp; ${escapeHtml(loc.cross)}` : ''}` : '<b>Exploring</b>';
      const streetLabel = `${street}${loc.area ? `<span>${escapeHtml(loc.area)}</span>` : ''}`;
      if (lastStreet !== streetLabel) {
        lastStreet = streetLabel;
        $('where').innerHTML = streetLabel;
      }
      updateDriveHint();
      nav.update(0.25, p.x, p.z, milesThere);
      if (driveSim && window.parent !== window)
        window.parent.postMessage({
          type: 'sherp-route-progress',
          fraction: driveSim.fraction || 0,
          arrived: !driveSim.playing && driveSim.fraction >= 1,
        }, location.origin);
      const conditions = atmo.label;
      if ($('conditions-text').textContent !== conditions) $('conditions-text').textContent = conditions;
      updateSkyPanel();
      const near = labels.nearest(p.x, p.z, 9);
      const changed = near && near.id !== cardId;
      if (changed) {
        $('card').innerHTML = renderCard(near);
        $('card').classList.remove('has-photos');
        cardPhotos = null;
      }
      cardId = near ? near.id : null;
      if (!near) cardPhotos = null;
      if (changed) loadCardPhotos(near);
      $('card').classList.toggle('show', !!near);
    }
    miniT -= dt;
    if (miniT <= 0) { miniT = 0.05; 
      const fast = player.vehicle ? Math.abs(player.vehicle.speed) : 0;
      const radius = fast > 14 ? 90 + (Math.min(fast, 40) - 14) * 4 : 90;
      minimap.draw(p.x, p.z, player.camYaw, player.yaw, labels.items, mp.positions(), races.line ? { pts: races.line, color: '#ffb02a' } : nav.line,
        [...arcade.markers(), ...speedCams.markers(), ...races.markers()], races.active ? Math.max(radius, 200) : radius);
    }
    hashT -= dt;
    if (hashT <= 0 && !TEST) {
      hashT = 2;
      const [lat, lon] = frame.toLatLon(p.x, p.z);
      history.replaceState(null, '', `#${lat.toFixed(6)},${lon.toFixed(6)}`);
    }
    frames++; fpsT += elapsed;
    if (fpsT > 0.5) { $('fps').textContent = `${Math.round(frames / fpsT)} fps`; frames = 0; fpsT = 0; }
    arcade.applyCamera(camera);
    drivingFX.update(sdt, { world, player, camera, atmo, traffic });
    sound.update(dt, { player, camera, world, weather: atmo.shown, active: active && document.hasFocus() });
    quality.update(elapsed, !document.hidden);
    renderer.render(scene, camera);
  } else sound.quiet();
  if (activePane) animationFrame = requestAnimationFrame(loop);
}

let activePane = true;
let animationFrame = requestAnimationFrame(loop);
let exploreCenter;
function trustedAppMessage(event) {
  return event.origin === location.origin &&
    (event.source === window || event.source === window.parent);
}
function routePoint(value) {
  return Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
    Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
}
window.addEventListener('message', event => {
  if (!trustedAppMessage(event) || event.source !== window.parent ||
      event.data?.type !== 'sherp-world') return;
  exploreCenter = event.data.center;
  $('explore-center').classList.toggle('hidden', !exploreCenter);
  if (activePane === event.data.active) return;
  activePane = event.data.active;
  if (!activePane) {
    cancelAnimationFrame(animationFrame);
    keys.clear();
    touch.reset();
    sound.quiet();
  } else {
    // Time in another workspace must not count as a slow frame or move the player.
    last = performance.now();
    quality.resetTiming();
    animationFrame = requestAnimationFrame(loop);
    globe?.map.resize();
  }
});
$('explore-center').addEventListener('click', () => {
  if (!exploreCenter || !globe) return;
  cancelSearch('search');
  $('search-q').value = '';
  const [lon, lat] = exploreCenter;
  globe.flyTo({ lat, lon, zoom: 17, duration: 900 });
});

$('full-view').hidden = !document.fullscreenEnabled;
$('full-view').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    flash('Fullscreen unavailable. Check browser settings.');
  }
});
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
  $('full-view').title = label;
  $('full-view').setAttribute('aria-label', label);
  $('full-view').setAttribute('aria-pressed', String(!!document.fullscreenElement));
});

// Handle for automated checks and debugging in the console.
window.game = {
  get world() { return world; }, get player() { return player; }, get labels() { return labels; },
  get chunks() { return chunks; }, camera, renderer, quality,
  setView(camYaw, camPitch, camDist) { player.camYaw = camYaw; player.camPitch = camPitch; if (camDist) player.camDist = camDist; },
  teleport(x, z, yaw = player.yaw) { player.spawn(x, z, yaw); },
  press(code, down) { if (down) keys.add(code); else keys.delete(code); },
  openMap(open) { if (open) openGlobe('map'); else backToStreet(); },
  openGlobe, enterStreet, nav,
  get speedCams() { return speedCams; },
  get races() { return races; },
  get arcade() { return arcade; },
  get spawn() { return spawn; },
  vehicles,
  get traffic() { return traffic; },
  atmo, drivingFX, pedestrians, sound,
  get far() { return far; },
  scene,
  get profile() { return profile; },
  mp,
  character,
  get globe() { return globe; },
  ready: false,
};

// ---------- start ----------
function parseAt(s) {
  if (!s) return null;
  const [lat, lon, bearing] = s.split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, bearing: Number.isFinite(bearing) ? bearing : 0 } : null;
}
if (REALWORLD) {
  document.title = 'RealWorld Simulation';
  const heading = document.querySelector('#intro h1');
  if (heading) heading.textContent = 'RealWorld Simulation';
  const about = document.querySelector('#about h1');
  if (about) about.textContent = 'RealWorld Simulation';
  window.addEventListener('message', (event) => {
    if (!trustedAppMessage(event)) return;
    const data = event.data;
    if (!data || data.type === 'sherp-route') {
      if (data?.type === 'sherp-route' && routePoint(data.from) && routePoint(data.to))
        beginSimulation(data);
      return;
    }
    if (data.type === 'sherp-route-play') {
      if (driveSim) driveSim.playing = !!data.play;
      playing = true;
      return;
    }
    if (data.type !== 'sherp-travel' || !['car', 'truck', 'foot', 'drone'].includes(data.travel)) return;
    if (mode === 'globe') backToStreet();
    setTravel(data.travel);
  });
}
if (!EMBED) $('rw-modes').addEventListener('click', (event) => {
  const next = event.target.closest('button')?.dataset.travel;
  if (next) setTravel(next);
});
const destinations = [
  ['Ann Arbor', 'East Liberty Street', 42.279, -83.74133, 90, 'America/Detroit'],
  ['Davis', 'Central Park', 38.54428, -121.7438, 0, 'America/Los_Angeles'],
  ['New York', 'Bryant Park', 40.7536, -73.9839, 25, 'America/New_York'],
  ['Paris', 'Île de la Cité', 48.8541, 2.3488, 120, 'Europe/Paris'],
  ['Tokyo', 'Shibuya Crossing', 35.65945, 139.70052, 310, 'Asia/Tokyo'],
];
function visit([, , lat, lon, bearing]) {
  if (nav.active) nav.stop();
  enterStreet(lat, lon, bearing);
}
$('landings').open = !matchMedia('(max-width: 650px), (max-height: 565px)').matches;
for (const destination of destinations) {
  const [city, landmark] = destination;
  const button = document.createElement('button');
  button.type = 'button';
  const name = document.createElement('strong'), area = document.createElement('span');
  name.textContent = city;
  area.textContent = landmark;
  button.append(name, area);
  button.addEventListener('click', () => visit(destination));
  $('destinations').append(button);
}
$('local-start').addEventListener('click', () => visit(destinations[0]));
$('davis-start').addEventListener('click', () => visit(destinations[1]));
const at = parseAt(params.get('at')) || parseAt(location.hash.slice(1));
if (params.has('globe')) {
  const g = getGlobe();
  setMode('globe');
  g.show();
  g.ready.then(() => { if (mode === 'globe') window.game.ready = true; });
} else if (at || TEST) {
  const s = at || START;
  enterStreet(s.lat, s.lon, s.bearing);
} else {
  // Start on the street where the player is, if they share their location; otherwise fly to
  // Davis. Don't jump anywhere if they've started exploring the globe while deciding.
  const g = getGlobe();
  setMode('globe');
  g.show();
  updateWalkButton();
  let wandered = false;
  g.on('movestart', (e) => { if (e.originalEvent) wandered = true; });
  $('search').addEventListener('submit', () => { wandered = true; });
  $('landings').addEventListener('click', () => { wandered = true; });
  $('explore-center').addEventListener('click', () => { wandered = true; });
  myLocation().then((pos) => {
    if (wandered || mode !== 'globe' || player) return;
    if (pos) { atOwnLocation = true; enterStreet(pos.lat, pos.lon); }
    else g.ready.then(() => {
      if (!wandered && mode === 'globe' && !player)
        g.flyTo({ lat: START.lat, lon: START.lon, zoom: 16.8, pitch: 45, duration: 1200 });
    });
  });
}

// The device's position, or null if it's refused, unavailable or not allowed (browsers only
// offer it on https and localhost).
function myLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation || !window.isSecureContext) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10 * 60 * 1000 });
  });
}
