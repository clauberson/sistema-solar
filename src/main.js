import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { accuracyForDate, AU_KM, heliocentricPosition, MS_PER_DAY, orbitPoints } from './astronomy.js';
import { ASTEROID_BELT, BODIES, COMETS, HISTORICAL_EVENTS, SATELLITES } from './data.js';
import { asteroidPosition, cometPosition, createAsteroidSeeds, satelliteOffset } from './local-ephemeris.js';
import { fetchHorizonsVector } from './horizons-client.js';
import { seededRandom } from './prng.js';
import { formatSpeed, satelliteDisplayDistance, sliderToDaysPerSecond, visualDistance } from './sim-math.js';
import './style.css';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const sceneHost = $('#scene');
const app = $('#app');
const pauseButton = $('#pauseButton');
const reverseButton = $('#reverseButton');
const forwardButton = $('#forwardButton');
const nowButton = $('#nowButton');
const topViewButton = $('#topViewButton');
const speedRange = $('#speedRange');
const speedValue = $('#speedValue');
const focusSelect = $('#focusSelect');
const eventSelect = $('#eventSelect');
const travelButton = $('#travelButton');
const eventNote = $('#eventNote');
const gridToggle = $('#gridToggle');
const orbitToggle = $('#orbitToggle');
const labelToggle = $('#labelToggle');
const moonToggle = $('#moonToggle');
const beltToggle = $('#beltToggle');
const cometToggle = $('#cometToggle');
const dateInput = $('#dateInput');
const utcTimeLabel = $('#utcTime');
const accuracyBadge = $('#accuracyBadge');
const accuracyText = $('#accuracyText');
const scaleText = $('#scaleText');
const modeNote = $('#modeNote');
const jplStatus = $('#jplStatus');
const jplText = $('#jplText');
const jplSyncButton = $('#jplSyncButton');
const infoKicker = $('#infoKicker');
const infoTitle = $('#infoTitle');
const infoDot = $('.planet-dot');
const infoDistance = $('#infoDistance');
const infoXYZ = $('#infoXYZ');
const infoOrbit = $('#infoOrbit');
const infoAccuracy = $('#infoAccuracy');
// #app also carries data-mode as state; only actual buttons may call setMode().
const modeButtons = $$('.mode-switch button[data-mode]');
const stepButtons = $$('[data-step-days], [data-step-years]');

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const SCI_AU_SCALE = 5;
const VISUAL_GRID_SIZE = 156;
const SCI_GRID_SIZE = 320;
// Tied directly to BODIES.length: the gravity-well shader has exactly one
// slot per primary body, so this can never silently drift out of sync.
const MAX_WELLS = BODIES.length;
const ORBIT_REFRESH_MS = 2 * 365.25 * MS_PER_DAY;
const JPL_EXACT_WINDOW_MS = 90_000;
const SATELLITE_SCI_LOG_SCALE = 0.55;
const SATELLITE_VISUAL_LOG_SCALE = 1.25;
const MIN_CONTINUOUS_DAYS_PER_SECOND = 0.25;
const MAX_CONTINUOUS_DAYS_PER_SECOND = 120;
const OVERVIEW_OPTION_VALUE = 'Sistema Solar';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030207);
scene.fog = new THREE.FogExp2(0x030207, 0.0065);

const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 1600);
camera.position.set(48, 35, 70);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
sceneHost.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'label-layer';
sceneHost.appendChild(labelRenderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
// Keep V1's visual limits/target, but remove momentum so release is final.
controls.enableDamping = false;
controls.dampingFactor = 0;
controls.rotateSpeed = 1;
controls.zoomSpeed = 1;
controls.enablePan = true;
controls.minDistance = 5;
controls.maxDistance = 180;
controls.minPolarAngle = 0;
controls.maxPolarAngle = Math.PI * 0.495;
controls.target.set(0, -4, 0);

scene.add(new THREE.HemisphereLight(0x8b75b6, 0x130b1e, 0.46));
const sunLight = new THREE.PointLight(0xffe2a1, 900, 900, 1.45);
scene.add(sunLight);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const focusDelta = new THREE.Vector3();
const pickable = [];
const bodyByName = new Map();
const bodyByKey = new Map();
const planetOrbitLines = new Map();
const exactOverrides = new Map();
const wellUniforms = Array.from({ length: MAX_WELLS }, () => new THREE.Vector4(9999, 9999, 0, 1));

const gravityGeometry = new THREE.PlaneGeometry(VISUAL_GRID_SIZE, VISUAL_GRID_SIZE, 180, 180);
gravityGeometry.rotateX(-Math.PI / 2);
const gravityMaterial = new THREE.ShaderMaterial({
  wireframe: true,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: { uWells: { value: wellUniforms }, uTime: { value: 0 }, uOpacity: { value: 0.62 } },
  vertexShader: `
    uniform vec4 uWells[${MAX_WELLS}];
    uniform float uTime;
    varying float vDepth;
    varying float vPulse;
    void main() {
      vec3 p = position;
      float h = 0.0;
      for (int i = 0; i < ${MAX_WELLS}; i++) {
        vec2 d = p.xz - uWells[i].xy;
        h -= uWells[i].z / sqrt(dot(d, d) + uWells[i].w);
      }
      h = max(h, -19.0);
      p.y += h;
      vDepth = clamp(-h / 19.0, 0.0, 1.0);
      vPulse = 0.5 + 0.5 * sin(uTime * 0.45 + length(p.xz) * 0.08);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }
  `,
  fragmentShader: `
    uniform float uOpacity;
    varying float vDepth;
    varying float vPulse;
    void main() {
      vec3 farColor = vec3(0.32, 0.11, 0.46);
      vec3 deepColor = vec3(0.93, 0.56, 1.0);
      vec3 color = mix(farColor, deepColor, vDepth * 0.92 + vPulse * 0.05);
      gl_FragColor = vec4(color, uOpacity * (0.36 + vDepth * 0.78));
    }
  `
});
const gravityGrid = new THREE.Mesh(gravityGeometry, gravityMaterial);
gravityGrid.frustumCulled = false;
scene.add(gravityGrid);

const underGrid = new THREE.GridHelper(VISUAL_GRID_SIZE, 78, 0x4b246e, 0x28153a);
underGrid.position.y = -0.16;
underGrid.material.transparent = true;
underGrid.material.opacity = 0.18;
scene.add(underGrid);

const scientificGrid = new THREE.GridHelper(SCI_GRID_SIZE, 64, 0x49637d, 0x233040);
scientificGrid.material.transparent = true;
scientificGrid.material.opacity = 0.30;
scientificGrid.visible = false;
scene.add(scientificGrid);

const axes = new THREE.AxesHelper(12);
axes.visible = false;
axes.material.transparent = true;
axes.material.opacity = 0.55;
scene.add(axes);

function makeStars() {
  const rand = seededRandom();
  const count = 3600;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 180 + rand() * 520;
    const theta = rand() * Math.PI * 2;
    const u = rand() * 2 - 1;
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = r * s * Math.cos(theta);
    positions[i * 3 + 1] = r * u * 0.72 + 24;
    positions[i * 3 + 2] = r * s * Math.sin(theta);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  scene.add(new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xd9d6f1, size: 0.32, transparent: true, opacity: 0.76, sizeAttenuation: true })));
}
makeStars();

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,245,190,1)');
  gradient.addColorStop(0.2, 'rgba(255,184,61,.9)');
  gradient.addColorStop(0.52, 'rgba(255,110,20,.25)');
  gradient.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeAsteroidTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,.92)');
  gradient.addColorStop(0.76, 'rgba(255,255,255,.42)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(canvas);
}

function addLabel(mesh, text, className = 'planet-label') {
  const el = document.createElement('div');
  el.className = className;
  el.textContent = text;
  const label = new CSS2DObject(el);
  mesh.add(label);
  return label;
}

function registerSelectable(record, mesh, label) {
  record.mesh = mesh;
  record.label = label;
  record.positionData = null;
  mesh.userData.bodyName = record.name;
  pickable.push(mesh);
  bodyByName.set(record.name, record);
  bodyByKey.set(record.key, record);
  const option = document.createElement('option');
  option.value = record.name;
  option.textContent = record.name;
  focusSelect.appendChild(option);
}

function createPrimaryBody(body) {
  const isSun = body.key === 'sun';
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, isSun ? 48 : 32, isSun ? 28 : 20),
    isSun
      ? new THREE.MeshBasicMaterial({ color: body.color })
      : new THREE.MeshStandardMaterial({ color: body.color, roughness: 0.82, metalness: 0.02 })
  );
  scene.add(mesh);

  if (isSun) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTexture(), color: 0xffa72f, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.78 }));
    halo.scale.set(4.2, 4.2, 1);
    mesh.add(halo);
  }
  if (body.key === 'earth') {
    mesh.add(new THREE.Mesh(new THREE.SphereGeometry(1.06, 28, 16), new THREE.MeshBasicMaterial({ color: 0x84cfff, transparent: true, opacity: 0.12, side: THREE.BackSide })));
  }
  if (body.ring) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 2.2, 72), new THREE.MeshBasicMaterial({ color: 0xd8c59a, side: THREE.DoubleSide, transparent: true, opacity: 0.62 }));
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = 0.18;
    mesh.add(ring);
  }
  registerSelectable(body, mesh, addLabel(mesh, body.name));

  if (!isSun) {
    const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x8f719f, transparent: true, opacity: 0.28 }));
    scene.add(line);
    planetOrbitLines.set(body.key, line);
  }
}
BODIES.forEach(createPrimaryBody);

function createSatellite(satellite) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshStandardMaterial({ color: satellite.color, roughness: 0.9 }));
  scene.add(mesh);
  registerSelectable(satellite, mesh, addLabel(mesh, satellite.name, 'moon-label'));
}
SATELLITES.forEach(createSatellite);

function createComet(comet) {
  const group = new THREE.Group();
  const nucleus = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), new THREE.MeshBasicMaterial({ color: comet.color }));
  group.add(nucleus);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.65, 6, 18, 1, true), new THREE.MeshBasicMaterial({ color: comet.color, transparent: true, opacity: 0.20, side: THREE.DoubleSide, depthWrite: false }));
  group.add(tail);
  scene.add(group);
  comet.group = group;
  comet.tail = tail;
  registerSelectable(comet, nucleus, addLabel(nucleus, comet.name, 'comet-label'));
}
COMETS.forEach(createComet);

for (const event of HISTORICAL_EVENTS) {
  const option = document.createElement('option');
  option.value = event.id;
  option.textContent = `${event.name} · ${new Date(event.date).getUTCFullYear()}`;
  eventSelect.appendChild(option);
}

const asteroidSeeds = createAsteroidSeeds(ASTEROID_BELT);
const asteroidPositions = new Float32Array(ASTEROID_BELT.count * 3);
// Module-level scratch vectors for the per-frame hot paths. Each is used and
// consumed within a single loop iteration, never retained.
const asteroidScratch = new THREE.Vector3();
const bodyScratch = new THREE.Vector3();
const cometScratch = new THREE.Vector3();
const cometAwayScratch = new THREE.Vector3();
const satelliteScratch = new THREE.Vector3();
const CONE_UP_AXIS = new THREE.Vector3(0, 1, 0);
const asteroidGeometry = new THREE.BufferGeometry();
asteroidGeometry.setAttribute('position', new THREE.BufferAttribute(asteroidPositions, 3));
const asteroidBelt = new THREE.Points(asteroidGeometry, new THREE.PointsMaterial({
  color: 0xb8aa96,
  map: makeAsteroidTexture(),
  size: 0.105,
  transparent: true,
  opacity: 0.68,
  alphaTest: 0.035,
  depthWrite: false,
  sizeAttenuation: true
}));
scene.add(asteroidBelt);

let mode = 'visual';
let simDate = new Date();
let running = !prefersReducedMotion;
let direction = 1;
let daysPerSecond = 8;
let focusedBody = null;
let lastFocusPosition = null;
let targetCameraOffset = new THREE.Vector3(9, 6, 13);
let lastOrbitEpochMs = 0;
let lastUiUpdateMs = 0;
let lastBeltEpochMs = Number.NaN;
let jplRequestController = null;
let jplRequestContext = null;
let jplError = null;

function exactOverrideFor(key) {
  const override = exactOverrides.get(key);
  return override && Math.abs(simDate.getTime() - override.dateMs) <= JPL_EXACT_WINDOW_MS ? override : null;
}

function scientificScenePosition(position, target = new THREE.Vector3()) {
  return target.set(position.x * SCI_AU_SCALE, position.z * SCI_AU_SCALE, position.y * SCI_AU_SCALE);
}

function visualScenePosition(position, target = new THREE.Vector3()) {
  const r = Math.max(position.distanceAu ?? Math.hypot(position.x, position.y, position.z), 1e-9);
  const scale = visualDistance(r) / r;
  return target.set(position.x * scale, position.z * scale, position.y * scale);
}

// `target`, when provided, is written into and returned instead of allocating
// a new Vector3 — used by the asteroid belt loop, which calls this thousands
// of times per frame.
function scenePosition(position, target) {
  return mode === 'scientific' ? scientificScenePosition(position, target) : visualScenePosition(position, target);
}

function gravityDeformationEnabled() {
  return mode === 'visual' && gridToggle.checked;
}

function surfaceHeightAt(x, z, excludeWellIndex = -1) {
  let h = 0;
  for (let i = 0; i < wellUniforms.length; i++) {
    if (i === excludeWellIndex) continue;
    const well = wellUniforms[i];
    const dx = x - well.x;
    const dz = z - well.y;
    h -= well.z / Math.sqrt(dx * dx + dz * dz + well.w);
  }
  return Math.max(h, -19);
}

function centralSurfaceHeight(x, z) {
  const sun = BODIES[0];
  return Math.max(-sun.well / Math.sqrt(x * x + z * z + sun.soft), -19);
}

function primaryRadius(body) {
  return mode === 'scientific' ? body.radiusScientific : body.radiusVisual;
}

function satelliteRadius(sat) {
  const normalized = Math.cbrt(Math.max(sat.radiusKm, 100) / 1737.4);
  return (mode === 'scientific' ? 0.16 : 0.20) * Math.max(0.52, normalized);
}

function computePrimaryPositions() {
  for (const body of BODIES) {
    const exact = exactOverrideFor(body.key);
    if (body.key === 'sun') {
      body.positionData = exact?.vector
        ? { ...exact.vector, distanceKm: exact.vector.distanceAu * AU_KM, source: 'jpl', exact }
        : { x: 0, y: 0, z: 0, distanceAu: 0, distanceKm: 0, source: 'origin' };
    } else if (exact) {
      body.positionData = { ...exact.vector, distanceKm: exact.vector.distanceAu * AU_KM, source: 'jpl', exact };
    } else {
      body.positionData = { ...heliocentricPosition(body.key, simDate), source: 'planet-model' };
    }
  }
}

function computeCometPositions() {
  for (const comet of COMETS) {
    const exact = exactOverrideFor(comet.key);
    if (exact) {
      comet.positionData = { ...exact.vector, distanceKm: exact.vector.distanceAu * AU_KM, source: 'jpl', exact };
    } else {
      const fallback = cometPosition(comet, simDate);
      comet.positionData = { ...fallback, distanceKm: fallback.distanceAu * AU_KM };
    }
  }
}

function computeSatellitePositions() {
  for (const sat of SATELLITES) {
    const exact = exactOverrideFor(sat.key);
    if (exact) {
      sat.positionData = { ...exact.vector, distanceKm: exact.vector.distanceAu * AU_KM, source: 'jpl', exact };
      continue;
    }
    const parent = bodyByKey.get(sat.parent);
    const offset = satelliteOffset(sat, simDate, AU_KM);
    const x = parent.positionData.x + offset.x;
    const y = parent.positionData.y + offset.y;
    const z = parent.positionData.z + offset.z;
    const distanceAu = Math.hypot(x, y, z);
    sat.positionData = { x, y, z, distanceAu, distanceKm: distanceAu * AU_KM, parentOffset: offset, source: 'satellite-fallback' };
  }
}

function updateWells() {
  if (!gravityDeformationEnabled()) return;
  for (let i = 0; i < BODIES.length; i++) {
    const body = BODIES[i];
    const p = body.key === 'sun'
      ? bodyScratch.set(0, 0, 0)
      : visualScenePosition(body.positionData, bodyScratch);
    wellUniforms[i].set(p.x, p.z, body.well, body.soft);
  }
}

function updatePrimaryMeshes(deltaSeconds = 0) {
  updateWells();
  for (let bodyIndex = 0; bodyIndex < BODIES.length; bodyIndex++) {
    const body = BODIES[bodyIndex];
    const radius = primaryRadius(body);
    body.mesh.scale.setScalar(radius);
    body.label.position.set(0, 1 + 0.62 / Math.max(radius, 0.25), 0);
    const p = body.key === 'sun'
      ? bodyScratch.set(0, 0, 0)
      : scenePosition(body.positionData, bodyScratch);
    if (gravityDeformationEnabled()) {
      if (body.key === 'sun') {
        p.y += surfaceHeightAt(p.x, p.z) + radius * 0.74;
      } else {
        const supportHeight = surfaceHeightAt(p.x, p.z, bodyIndex);
        p.y += supportHeight + radius * 1.08 + 0.12;
      }
    }
    body.mesh.position.copy(p);
    if (body.rotationHours && deltaSeconds > 0) {
      body.mesh.rotation.y += Math.sign(body.rotationHours) * deltaSeconds * (2.5 / Math.sqrt(Math.abs(body.rotationHours)));
    }
    body.label.visible = labelToggle.checked;
  }
  sunLight.position.copy(bodyByKey.get('sun').mesh.position);
}

function satelliteSceneDisplayDistance(sat, parent) {
  return satelliteDisplayDistance({
    parentRadius: primaryRadius(parent),
    moonRadius: satelliteRadius(sat),
    clearance: mode === 'scientific' ? 0.18 : 0.38,
    distanceKm: sat.distanceKm,
    logScale: mode === 'scientific' ? SATELLITE_SCI_LOG_SCALE : SATELLITE_VISUAL_LOG_SCALE
  });
}

// Writes into satelliteScratch and returns it; the caller must copy the value
// before the next call.
function satelliteScenePosition(sat) {
  const parent = bodyByKey.get(sat.parent);
  let offsetX;
  let offsetY;
  let offsetZ;
  if (sat.positionData.source === 'jpl') {
    offsetX = sat.positionData.x - parent.positionData.x;
    offsetY = sat.positionData.y - parent.positionData.y;
    offsetZ = sat.positionData.z - parent.positionData.z;
  } else {
    ({ x: offsetX, y: offsetY, z: offsetZ } = sat.positionData.parentOffset);
  }

  const local = satelliteScratch.set(offsetX, offsetZ, offsetY);
  if (local.lengthSq() < 1e-16) local.set(1, 0, 0);
  local.normalize().multiplyScalar(satelliteSceneDisplayDistance(sat, parent));
  return local.add(parent.mesh.position);
}

function shouldShowSatelliteLabel(sat) {
  return labelToggle.checked
    && moonToggle.checked
    && (focusedBody?.key === sat.key || focusedBody?.key === sat.parent);
}

function updateSatelliteMeshes() {
  for (const sat of SATELLITES) {
    const radius = satelliteRadius(sat);
    sat.mesh.scale.setScalar(radius);
    sat.label.position.set(0, 1.5, 0);
    sat.mesh.position.copy(satelliteScenePosition(sat));
    sat.mesh.visible = moonToggle.checked;
    sat.label.visible = shouldShowSatelliteLabel(sat);
  }
}

function updateCometMeshes() {
  const sunPosition = bodyByKey.get('sun').mesh.position;
  for (const comet of COMETS) {
    const p = scenePosition(comet.positionData, cometScratch);
    if (gravityDeformationEnabled()) p.y += centralSurfaceHeight(p.x, p.z) + 0.25;
    comet.group.position.copy(p);
    comet.group.visible = cometToggle.checked;
    comet.mesh.visible = cometToggle.checked;
    comet.label.visible = cometToggle.checked && labelToggle.checked;
    comet.mesh.scale.setScalar(mode === 'scientific' ? 0.16 : comet.radiusVisual);
    comet.label.position.set(0, 1.6, 0);

    const away = cometAwayScratch.copy(p).sub(sunPosition).normalize();
    comet.tail.position.copy(away).multiplyScalar(3.2);
    comet.tail.quaternion.setFromUnitVectors(CONE_UP_AXIS, away);
    const heliocentric = Math.max(comet.positionData.distanceAu, 0.2);
    const tailScale = Math.max(0.6, Math.min(2.6, 2.2 / Math.sqrt(heliocentric)));
    comet.tail.scale.setScalar(tailScale);
  }
}

function updateBodies(deltaSeconds = 0) {
  computePrimaryPositions();
  computeCometPositions();
  computeSatellitePositions();
  updatePrimaryMeshes(deltaSeconds);
  updateSatelliteMeshes();
  updateCometMeshes();
  gravityMaterial.uniforms.uTime.value = performance.now() * 0.001;
}

function updateOrbitLines(force = false) {
  const stale = Math.abs(simDate.getTime() - lastOrbitEpochMs) > ORBIT_REFRESH_MS;
  if (!force && !stale) return;
  for (const body of BODIES) {
    if (body.key === 'sun') continue;
    const points = orbitPoints(body.key, simDate, mode === 'scientific' ? 300 : 220).map((p) => {
      const v = scenePosition({ ...p, distanceAu: Math.hypot(p.x, p.y, p.z) });
      if (gravityDeformationEnabled()) v.y += centralSurfaceHeight(v.x, v.z) + 0.16;
      return v;
    });
    const line = planetOrbitLines.get(body.key);
    line.geometry.dispose();
    line.geometry = new THREE.BufferGeometry().setFromPoints(points);
    line.visible = orbitToggle.checked;
  }
  lastOrbitEpochMs = simDate.getTime();
}

function updateAsteroidBelt(force = false) {
  asteroidBelt.visible = beltToggle.checked;
  if (!asteroidBelt.visible && !force) return;

  const epochMs = simDate.getTime();
  if (!force && epochMs === lastBeltEpochMs) return;
  lastBeltEpochMs = epochMs;

  const deformed = gravityDeformationEnabled();
  for (let i = 0; i < asteroidSeeds.length; i++) {
    const p = asteroidPosition(asteroidSeeds[i], simDate);
    const sceneP = scenePosition(p, asteroidScratch);
    if (deformed) sceneP.y += centralSurfaceHeight(sceneP.x, sceneP.z) + 0.1;
    asteroidPositions[i * 3] = sceneP.x;
    asteroidPositions[i * 3 + 1] = sceneP.y;
    asteroidPositions[i * 3 + 2] = sceneP.z;
  }
  asteroidGeometry.attributes.position.needsUpdate = true;
}

function setSpeedFromSlider() {
  daysPerSecond = sliderToDaysPerSecond(Number(speedRange.value), MIN_CONTINUOUS_DAYS_PER_SECOND, MAX_CONTINUOUS_DAYS_PER_SECOND);
  speedValue.textContent = formatSpeed(daysPerSecond);
}

function setRunning(nextRunning) {
  running = Boolean(nextRunning);
  pauseButton.textContent = running ? 'Pausar' : 'Continuar';
}

function setDirection(nextDirection) {
  direction = nextDirection;
  setRunning(true);
}

setSpeedFromSlider();

function toDateInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function syncDateInput() {
  if (document.activeElement !== dateInput) dateInput.value = toDateInputValue(simDate);
}

function setSimulationDate(date, { forceOrbits = true } = {}) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  // Local, deliberately: this bound mirrors the datetime-local input's own
  // min/max attributes (index.html), which the browser interprets in local
  // time, and stepYears/toDateInputValue work in local time too. Gating on
  // UTC here would reject dates the input itself advertises as valid.
  // The server's /api/horizons bound is separately checked in UTC, which is
  // correct there because it receives an ISO instant on the wire.
  const year = date.getFullYear();
  if (year < 1600 || year > 2500) return false;
  simDate = date;
  updateBodies();
  updateOrbitLines(forceOrbits);
  updateAsteroidBelt(true);
  if (focusedBody) positionCameraAtFocus({ preserveOffset: true });
  updateTimeUi(true);
  return true;
}

function stepDays(days) {
  setSimulationDate(new Date(simDate.getTime() + days * MS_PER_DAY));
}

function stepYears(years) {
  const d = new Date(simDate);
  const targetYear = d.getFullYear() + years;
  const month = d.getMonth();
  const day = Math.min(d.getDate(), new Date(targetYear, month + 1, 0).getDate());
  d.setFullYear(targetYear, month, day);
  setSimulationDate(d);
}

function formatCoordinate(value) {
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
}

function positionSource(record) {
  if (record.positionData?.source === 'jpl') return `NASA/JPL Horizons v${record.positionData.exact.apiVersion}`;
  if (record.kind === 'planet') return accuracyForDate(simDate).label;
  if (record.kind === 'comet') return 'Órbita local aproximada · sincronizável com Horizons';
  if (record.parent) return 'Órbita local simplificada · sincronizável com Horizons';
  if (record.kind === 'star') return 'Origem heliocêntrica';
  return 'Modelo local';
}

function updateTimeUi(force = false) {
  const now = performance.now();
  if (!force && now - lastUiUpdateMs < 120) return;
  lastUiUpdateMs = now;
  syncDateInput();
  utcTimeLabel.textContent = simDate.toISOString().replace('T', ' ').replace('.000Z', ' UTC').replace('Z', ' UTC');
  const accuracy = accuracyForDate(simDate);
  accuracyBadge.textContent = accuracy.label;
  accuracyBadge.dataset.level = accuracy.level;
  accuracyText.textContent = accuracy.message;
  updateSelectedInfo();
  updateJplUi();
}

function updateSelectedInfo() {
  if (!focusedBody) {
    infoKicker.textContent = 'Sistema completo';
    infoTitle.textContent = 'Sistema Solar';
    infoDistance.textContent = mode === 'scientific' ? 'Distâncias heliocêntricas lineares em UA' : 'Distâncias comprimidas para visualização';
    infoXYZ.textContent = 'Selecione planeta, lua ou cometa para consultar coordenadas.';
    infoOrbit.textContent = `${SATELLITES.length} luas modeladas · ${ASTEROID_BELT.count.toLocaleString('pt-BR')} asteroides visuais · ${COMETS.length} cometas`;
    infoAccuracy.textContent = 'Planetas: modelo JPL aproximado · exatidão sob demanda: Horizons';
    infoDot.style.background = '#b266ff';
    return;
  }

  const body = focusedBody;
  const color = body.color ?? 0xb266ff;
  infoDot.style.background = `#${color.toString(16).padStart(6, '0')}`;
  infoTitle.textContent = body.name;
  infoKicker.textContent = body.parent
    ? `Satélite de ${bodyByKey.get(body.parent)?.name ?? body.parent}`
    : body.kind === 'comet'
      ? 'Cometa'
      : body.kind === 'star'
        ? 'Estrela'
        : 'Dados heliocêntricos';

  const p = body.positionData;
  if (!p) return;
  if (body.key === 'sun') {
    infoDistance.textContent = 'Centro heliocêntrico';
    infoXYZ.textContent = 'X 0,000 · Y 0,000 · Z 0,000 UA';
    infoOrbit.textContent = `Raio médio: ${body.radiusKm.toLocaleString('pt-BR')} km`;
    infoAccuracy.textContent = positionSource(body);
    return;
  }

  infoDistance.textContent = `${p.distanceAu.toLocaleString('pt-BR', { minimumFractionDigits: 5, maximumFractionDigits: 5 })} UA · ${(p.distanceKm / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} milhões km`;
  infoXYZ.textContent = `X ${formatCoordinate(p.x)} · Y ${formatCoordinate(p.y)} · Z ${formatCoordinate(p.z)} UA`;
  if (body.parent) {
    infoOrbit.textContent = `Distância média ao planeta: ${body.distanceKm.toLocaleString('pt-BR')} km · período ${body.periodDays.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} d`;
  } else if (body.kind === 'comet') {
    infoOrbit.textContent = `a ≈ ${body.a.toLocaleString('pt-BR')} UA · e ≈ ${body.e.toLocaleString('pt-BR', { maximumFractionDigits: 5 })} · i ≈ ${body.i.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}°`;
  } else if (p.elements) {
    infoOrbit.textContent = `a ${p.elements.a.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} UA · e ${p.elements.e.toLocaleString('pt-BR', { maximumFractionDigits: 5 })} · i ${p.elements.I.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}°`;
  } else {
    infoOrbit.textContent = body.kind || 'corpo celeste';
  }
  infoAccuracy.textContent = positionSource(body);
}

function updateJplUi() {
  if (jplRequestContext) {
    jplSyncButton.disabled = true;
    jplStatus.dataset.state = 'loading';
    jplStatus.textContent = 'Consultando JPL…';
    jplText.textContent = `Obtendo vetor de ${jplRequestContext.body.name} para ${jplRequestContext.date.toISOString()}…`;
    return;
  }
  if (!focusedBody?.horizonsTarget) {
    jplSyncButton.disabled = true;
    jplStatus.dataset.state = 'idle';
    jplStatus.textContent = 'Selecione um corpo';
    jplText.textContent = 'Planetas, luas e cometas selecionados podem ser sincronizados com o JPL Horizons.';
    return;
  }
  jplSyncButton.disabled = false;
  const exact = exactOverrideFor(focusedBody.key);
  if (exact) {
    jplStatus.dataset.state = 'ok';
    jplStatus.textContent = 'JPL sincronizado';
    jplText.textContent = `${exact.source} · API ${exact.apiVersion} · ${new Date(exact.dateMs).toISOString()}`;
  } else if (jplError?.bodyKey === focusedBody.key && Math.abs(simDate.getTime() - jplError.dateMs) <= JPL_EXACT_WINDOW_MS) {
    jplStatus.dataset.state = 'error';
    jplStatus.textContent = 'JPL indisponível';
    jplText.textContent = `${jplError.message} O simulador continua usando o modelo local.`;
  } else {
    jplStatus.dataset.state = 'idle';
    jplStatus.textContent = 'Fallback local';
    jplText.textContent = `Sincronize ${focusedBody.name} para obter o vetor heliocêntrico exato nesta data.`;
  }
}

function focusedScenePosition(body = focusedBody) {
  if (!body?.mesh || body.mesh.visible === false) return null;
  return body.kind === 'comet' ? body.group.position : body.mesh.position;
}

function overviewCenter() {
  // Keep the exact visual-navigation pivot used by V1. The V1 camera behavior
  // is the compatibility baseline because its click-drag interaction is known
  // to be stable and predictable.
  return new THREE.Vector3(0, -4, 0);
}

function alignOverviewTarget({ preserveOffset = true } = {}) {
  const center = overviewCenter();
  if (preserveOffset) {
    const offset = camera.position.clone().sub(controls.target);
    camera.position.copy(center).add(offset);
  }
  controls.target.copy(center);
  controls.update();
}

function configureCameraNavigation() {
  const scientific = mode === 'scientific';

  if (!scientific) {
    // controls.update() runs every frame, so damping would keep applying a
    // residual rotation after release. Manual input must end with zero momentum.
    controls.enableDamping = false;
    controls.dampingFactor = 0;
    controls.rotateSpeed = 1;
    controls.zoomSpeed = 1;
    controls.enablePan = true;
    controls.minDistance = 5;
    controls.maxDistance = 180;
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = Math.PI * 0.495;
    return;
  }

  controls.enableDamping = false;
  controls.dampingFactor = 0;
  controls.rotateSpeed = 0.7;
  controls.zoomSpeed = 0.8;
  controls.enablePan = false;
  controls.minDistance = 2;
  controls.maxDistance = 1000;
  controls.minPolarAngle = Math.PI * 0.03;
  controls.maxPolarAngle = Math.PI * 0.97;
}

function setOverviewCamera() {
  lastFocusPosition = null;
  const center = overviewCenter();
  const offset = mode === 'scientific'
    ? new THREE.Vector3(165, 120, 235)
    : new THREE.Vector3(48, 35, 70);
  camera.position.copy(center).add(offset);
  controls.target.copy(center);
  controls.update();
}

function positionCameraAtFocus({ preserveOffset = false } = {}) {
  const focusPos = focusedScenePosition();
  if (!focusPos) return;
  if (!preserveOffset) {
    camera.position.copy(focusPos).add(targetCameraOffset);
  } else {
    const relative = camera.position.clone().sub(controls.target);
    camera.position.copy(focusPos).add(relative);
  }
  controls.target.copy(focusPos);
  lastFocusPosition = focusPos.clone();
  controls.update();
}

function selectBody(name) {
  if (name === OVERVIEW_OPTION_VALUE) {
    focusedBody = null;
    focusSelect.value = name;
    updateSatelliteMeshes();
    setOverviewCamera();
    updateSelectedInfo();
    updateJplUi();
    return;
  }

  const body = bodyByName.get(name);
  if (!body) return;
  focusedBody = body;
  focusSelect.value = name;

  if (body.parent && !moonToggle.checked) moonToggle.checked = true;
  if (body.kind === 'comet' && !cometToggle.checked) cometToggle.checked = true;
  updateSatelliteMeshes();
  updateCometMeshes();

  const size = body.parent ? 3.2 : body.kind === 'comet' ? 4.5 : Math.max(primaryRadius(body), 0.5) * 7.5;
  targetCameraOffset.set(size * 0.8, size * 0.58, size);
  positionCameraAtFocus();
  updateSelectedInfo();
  updateJplUi();
}

function followFocusedBody() {
  const focusPos = focusedScenePosition();
  if (!focusPos) {
    lastFocusPosition = null;
    return;
  }

  if (!lastFocusPosition) {
    controls.target.copy(focusPos);
    lastFocusPosition = focusPos.clone();
    return;
  }

  focusDelta.copy(focusPos).sub(lastFocusPosition);
  // Tracking owns only the common world-space translation. OrbitControls owns
  // the relative camera-to-target offset and orientation chosen by the user.
  camera.position.add(focusDelta);
  controls.target.add(focusDelta);
  lastFocusPosition.copy(focusPos);
}

function setMode(nextMode) {
  if (!['visual', 'scientific'].includes(nextMode)) return;
  mode = nextMode;
  app.dataset.mode = mode;
  modeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  const scientific = mode === 'scientific';
  configureCameraNavigation();
  gridToggle.disabled = scientific;
  gravityGrid.visible = !scientific && gridToggle.checked;
  underGrid.visible = !scientific && gridToggle.checked;
  scientificGrid.visible = scientific;
  axes.visible = scientific;
  planetOrbitLines.forEach((line) => {
    line.material.color.setHex(scientific ? 0x5d86a4 : 0x8f719f);
    line.material.opacity = scientific ? 0.36 : 0.28;
  });
  scene.fog.density = scientific ? 0.00075 : 0.0065;
  controls.maxDistance = scientific ? 1000 : 180;
  camera.far = scientific ? 6000 : 1600;
  camera.updateProjectionMatrix();
  scaleText.textContent = scientific ? '1 UA = 5 unidades 3D · grade = 1 UA' : 'Distância radial comprimida logaritmicamente';
  modeNote.textContent = scientific
    ? 'Posições heliocêntricas eclípticas J2000. Luas usam separação local ampliada e ordenada para permanecerem visíveis.'
    : 'Visual inspirado no vídeo: distâncias solares comprimidas + malha gravitacional conceitual.';

  lastOrbitEpochMs = 0;
  updateBodies();
  updateOrbitLines(true);
  updateAsteroidBelt(true);
  if (focusedBody) positionCameraAtFocus();
  else setOverviewCamera();
  updateTimeUi(true);
}

function storeExact(body, payload, date) {
  exactOverrides.set(body.key, {
    vector: payload.vector,
    dateMs: date.getTime(),
    source: payload.source,
    apiVersion: payload.apiVersion,
    referencePlane: payload.referencePlane,
    cached: payload.cached
  });
}

async function syncSelectedWithJpl() {
  if (!focusedBody?.horizonsTarget || jplRequestController) return;

  const bodyAtRequest = focusedBody;
  const dateAtRequest = new Date(simDate);
  const wasRunning = running;
  running = false;
  pauseButton.textContent = 'Continuar';
  const requestController = new AbortController();
  jplRequestController = requestController;
  jplRequestContext = { body: bodyAtRequest, date: dateAtRequest };
  jplError = null;
  updateJplUi();

  let succeeded = false;
  try {
    if (bodyAtRequest.parent) {
      const parentBody = bodyByKey.get(bodyAtRequest.parent);
      if (parentBody?.horizonsTarget) {
        const parentPayload = await fetchHorizonsVector(parentBody.horizonsTarget, dateAtRequest, { signal: requestController.signal });
        storeExact(parentBody, parentPayload, dateAtRequest);
      }
    }

    const payload = await fetchHorizonsVector(bodyAtRequest.horizonsTarget, dateAtRequest, { signal: requestController.signal });
    storeExact(bodyAtRequest, payload, dateAtRequest);
    succeeded = true;

    if (Math.abs(simDate.getTime() - dateAtRequest.getTime()) <= JPL_EXACT_WINDOW_MS) {
      updateBodies();
      if (focusedBody === bodyAtRequest) positionCameraAtFocus({ preserveOffset: true });
      updateSelectedInfo();
    }
  } catch (error) {
    if (error.name !== 'AbortError' && jplRequestController === requestController) {
      jplError = { bodyKey: bodyAtRequest.key, dateMs: dateAtRequest.getTime(), message: error.message };
    }
  } finally {
    if (jplRequestController === requestController) {
      jplRequestController = null;
      jplRequestContext = null;
      if (!succeeded && wasRunning) {
        running = true;
        pauseButton.textContent = 'Pausar';
      }
      updateJplUi();
    }
  }
}

async function travelToSelectedEvent() {
  const event = HISTORICAL_EVENTS.find((item) => item.id === eventSelect.value);
  if (!event) return;
  running = false;
  pauseButton.textContent = 'Continuar';
  setSimulationDate(new Date(event.date));
  selectBody(event.focus);
  eventNote.textContent = event.note;
  if (focusedBody?.horizonsTarget) await syncSelectedWithJpl();
}

pauseButton.addEventListener('click', () => setRunning(!running));
reverseButton.addEventListener('click', () => setDirection(-1));
forwardButton.addEventListener('click', () => setDirection(1));
nowButton.addEventListener('click', () => setSimulationDate(new Date()));
topViewButton.addEventListener('click', () => {
  focusedBody = null;
  focusSelect.value = OVERVIEW_OPTION_VALUE;
  lastFocusPosition = null;
  const center = overviewCenter();
  camera.position.set(center.x + 0.01, center.y + (mode === 'scientific' ? 420 : 112), center.z + 0.01);
  controls.target.copy(center);
  controls.update();
  updateSatelliteMeshes();
  updateSelectedInfo();
  updateJplUi();
});
speedRange.addEventListener('input', setSpeedFromSlider);
focusSelect.addEventListener('change', () => selectBody(focusSelect.value));
modeButtons.forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));
stepButtons.forEach((button) => button.addEventListener('click', () => {
  if (button.dataset.stepDays) stepDays(Number(button.dataset.stepDays));
  if (button.dataset.stepYears) stepYears(Number(button.dataset.stepYears));
}));
eventSelect.addEventListener('change', () => {
  const event = HISTORICAL_EVENTS.find((item) => item.id === eventSelect.value);
  if (event) eventNote.textContent = event.note;
});
travelButton.addEventListener('click', travelToSelectedEvent);
jplSyncButton.addEventListener('click', syncSelectedWithJpl);

dateInput.addEventListener('change', () => {
  if (!dateInput.value) {
    dateInput.value = toDateInputValue(simDate);
    return;
  }
  const parsed = new Date(dateInput.value);
  if (!setSimulationDate(parsed)) dateInput.value = toDateInputValue(simDate);
});

function isInteractiveTarget(target) {
  return target instanceof Element && Boolean(target.closest('button, input, select, textarea, [contenteditable="true"]'));
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || isInteractiveTarget(event.target)) return;

  switch (event.key.toLowerCase()) {
    case ' ':
      event.preventDefault();
      setRunning(!running);
      break;
    case 'arrowleft':
      event.preventDefault();
      setDirection(-1);
      break;
    case 'arrowright':
      event.preventDefault();
      setDirection(1);
      break;
    case 'n':
      event.preventDefault();
      nowButton.click();
      break;
    case 'v':
      event.preventDefault();
      topViewButton.click();
      break;
    default:
      break;
  }
});
gridToggle.addEventListener('change', () => {
  if (mode === 'scientific') return;
  gravityGrid.visible = gridToggle.checked;
  underGrid.visible = gridToggle.checked;

  // A malha visual e a deformação vertical são um único estado.
  // Ao alternar, recalcule imediatamente todos os elementos dependentes.
  updateBodies();
  lastOrbitEpochMs = 0;
  lastBeltEpochMs = Number.NaN;
  updateOrbitLines(true);
  updateAsteroidBelt(true);

  if (focusedBody) positionCameraAtFocus({ preserveOffset: true });
  else alignOverviewTarget({ preserveOffset: true });
});
orbitToggle.addEventListener('change', () => planetOrbitLines.forEach((line) => { line.visible = orbitToggle.checked; }));
labelToggle.addEventListener('change', () => {
  BODIES.forEach((body) => { body.label.visible = labelToggle.checked; });
  updateSatelliteMeshes();
  updateCometMeshes();
});
moonToggle.addEventListener('change', updateSatelliteMeshes);
beltToggle.addEventListener('change', () => { asteroidBelt.visible = beltToggle.checked; });
cometToggle.addEventListener('change', updateCometMeshes);

// Track manual interaction movement to distinguish clicks from drags.
let visualDragState = null;
const VISUAL_DRAG_THRESHOLD_PX = 4;

renderer.domElement.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  visualDragState = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    maxMovement: 0
  };
});

renderer.domElement.addEventListener('pointermove', (event) => {
  const state = visualDragState;
  if (!state || state.id !== event.pointerId) return;
  state.maxMovement = Math.max(
    state.maxMovement,
    Math.hypot(event.clientX - state.x, event.clientY - state.y)
  );
});

renderer.domElement.addEventListener('pointerup', (event) => {
  const state = visualDragState;
  visualDragState = null;
  if (!state || state.id !== event.pointerId || event.button !== 0) return;

  if (state.maxMovement > VISUAL_DRAG_THRESHOLD_PX) {
    // OrbitControls registers its move/up handlers during pointerdown, after
    // these application handlers. Any pose sampled here would be one event
    // behind, so selection code must never restore camera state after a drag.
    return;
  }

  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(pickable, false)[0];
  if (hit) selectBody(hit.object.userData.bodyName);
});

renderer.domElement.addEventListener('pointercancel', () => {
  visualDragState = null;
});

let appliedPixelRatio = 0;
function resize() {
  const width = sceneHost.clientWidth;
  const height = sceneHost.clientHeight;
  // setPixelRatio internally re-runs setSize, so only call it when the ratio
  // actually changed — otherwise every resize reallocates the drawing buffer
  // twice.
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  if (pixelRatio !== appliedPixelRatio) {
    appliedPixelRatio = pixelRatio;
    renderer.setPixelRatio(pixelRatio);
  }
  camera.aspect = width / Math.max(height, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  labelRenderer.setSize(width, height);
}

// Both listeners are needed and they cover different events:
// - ResizeObserver catches layout changes of #scene that aren't window
//   resizes (a container resize, the HUD collapsing).
// - window.resize catches a devicePixelRatio change (dragging the window to
//   a HiDPI monitor), which leaves #scene's CSS size untouched and therefore
//   never triggers the observer.
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(sceneHost);
window.addEventListener('resize', resize);
resize();

let runningBeforeContextLoss = false;
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  runningBeforeContextLoss = running;
  setRunning(false);
  console.warn('Contexto WebGL perdido; simulação pausada até a recuperação.');
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  resize();
  if (runningBeforeContextLoss) setRunning(true);
  console.info('Contexto WebGL restaurado.');
});

const clock = new THREE.Clock();
setMode('visual');
setSimulationDate(new Date(), { forceOrbits: true });
if (prefersReducedMotion) setRunning(false);
if (HISTORICAL_EVENTS[0]) eventNote.textContent = HISTORICAL_EVENTS[0].note;

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  if (running) {
    const next = new Date(simDate.getTime() + delta * daysPerSecond * direction * MS_PER_DAY);
    // Same local-time bound as setSimulationDate — see the comment there.
    const year = next.getFullYear();
    if (year >= 1600 && year <= 2500) {
      simDate = next;
    } else {
      running = false;
      pauseButton.textContent = 'Continuar';
    }
  }

  updateBodies(delta);
  followFocusedBody();
  updateOrbitLines();
  updateAsteroidBelt();
  updateTimeUi();

  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}
animate();
