import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { accuracyForDate, AU_KM, heliocentricPosition, MS_PER_DAY, orbitPoints } from './astronomy.js';
import { BODIES } from './data.js';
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
const gridToggle = $('#gridToggle');
const orbitToggle = $('#orbitToggle');
const labelToggle = $('#labelToggle');
const dateInput = $('#dateInput');
const utcTimeLabel = $('#utcTime');
const accuracyBadge = $('#accuracyBadge');
const accuracyText = $('#accuracyText');
const scaleText = $('#scaleText');
const modeNote = $('#modeNote');
const infoTitle = $('#infoTitle');
const infoDot = $('.planet-dot');
const infoDistance = $('#infoDistance');
const infoXYZ = $('#infoXYZ');
const infoOrbit = $('#infoOrbit');
const infoAccuracy = $('#infoAccuracy');
const modeButtons = $$('[data-mode]');
const stepButtons = $$('[data-step-days], [data-step-years]');

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEG = Math.PI / 180;
const MAX_WELLS = 9;
const SCI_AU_SCALE = 5;
const VISUAL_GRID_SIZE = 156;
const SCI_GRID_SIZE = 320;
const ORBIT_REFRESH_MS = 2 * 365.25 * MS_PER_DAY;
const visualDistance = (au) => 8 + 11 * Math.log2(1 + au);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030207);
scene.fog = new THREE.FogExp2(0x030207, 0.0065);

const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 700);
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
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.minDistance = 3;
controls.maxDistance = 420;
controls.maxPolarAngle = Math.PI * 0.499;
controls.target.set(0, -4, 0);

scene.add(new THREE.HemisphereLight(0x8b75b6, 0x130b1e, 0.46));
const sunLight = new THREE.PointLight(0xffe2a1, 850, 420, 1.5);
scene.add(sunLight);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const tempV3 = new THREE.Vector3();
const pickable = [];
const bodyByName = new Map();
const orbitLines = new Map();
const wellUniforms = Array.from({ length: MAX_WELLS }, () => new THREE.Vector4(9999, 9999, 0, 1));

const gravityGeometry = new THREE.PlaneGeometry(VISUAL_GRID_SIZE, VISUAL_GRID_SIZE, 180, 180);
gravityGeometry.rotateX(-Math.PI / 2);
const gravityMaterial = new THREE.ShaderMaterial({
  wireframe: true,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {
    uWells: { value: wellUniforms },
    uTime: { value: 0 },
    uOpacity: { value: 0.62 }
  },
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
        float r2 = dot(d, d);
        h -= uWells[i].z / sqrt(r2 + uWells[i].w);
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
      float alpha = uOpacity * (0.36 + vDepth * 0.78);
      gl_FragColor = vec4(color, alpha);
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
  const count = 3200;
  const positions = new Float32Array(count * 3);
  let seed = 71337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const r = 170 + rand() * 280;
    const theta = rand() * Math.PI * 2;
    const u = rand() * 2 - 1;
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = r * s * Math.cos(theta);
    positions[i * 3 + 1] = r * u * 0.72 + 24;
    positions[i * 3 + 2] = r * s * Math.sin(theta);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xd9d6f1, size: 0.32, transparent: true, opacity: 0.76, sizeAttenuation: true });
  scene.add(new THREE.Points(geometry, material));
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

function createBody(body) {
  const isSun = body.key === 'sun';
  const geometry = new THREE.SphereGeometry(1, isSun ? 48 : 32, isSun ? 28 : 20);
  const material = isSun
    ? new THREE.MeshBasicMaterial({ color: body.color })
    : new THREE.MeshStandardMaterial({ color: body.color, roughness: 0.82, metalness: 0.02 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.bodyName = body.name;
  scene.add(mesh);
  pickable.push(mesh);

  if (isSun) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(), color: 0xffa72f, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.78
    }));
    halo.scale.set(4.2, 4.2, 1);
    mesh.add(halo);
  }

  if (body.key === 'earth') {
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.06, 28, 16),
      new THREE.MeshBasicMaterial({ color: 0x84cfff, transparent: true, opacity: 0.12, side: THREE.BackSide })
    );
    mesh.add(atmosphere);
  }

  if (body.ring) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.35, 2.2, 72),
      new THREE.MeshBasicMaterial({ color: 0xd8c59a, side: THREE.DoubleSide, transparent: true, opacity: 0.62 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = 0.18;
    mesh.add(ring);
  }

  const labelEl = document.createElement('div');
  labelEl.className = 'planet-label';
  labelEl.textContent = body.name;
  const label = new CSS2DObject(labelEl);
  mesh.add(label);

  body.mesh = mesh;
  body.label = label;
  body.positionData = null;
  bodyByName.set(body.name, body);

  const option = document.createElement('option');
  option.value = body.name;
  option.textContent = body.name;
  focusSelect.appendChild(option);
}

function createOrbit(body) {
  if (body.key === 'sun') return;
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.LineBasicMaterial({ color: 0x8f719f, transparent: true, opacity: 0.28 });
  const line = new THREE.Line(geometry, material);
  line.userData.body = body;
  scene.add(line);
  orbitLines.set(body.key, line);
}

for (const body of BODIES) {
  createBody(body);
  createOrbit(body);
}

let mode = 'visual';
let simDate = new Date();
let running = !prefersReducedMotion;
let direction = 1;
let daysPerSecond = 40;
let focusedBody = null;
let targetCameraOffset = new THREE.Vector3(9, 6, 13);
let lastOrbitEpochMs = 0;
let lastUiUpdateMs = 0;

function displayRadius(body) {
  return mode === 'scientific' ? body.radiusScientific : body.radiusVisual;
}

function scientificScenePosition(position) {
  return new THREE.Vector3(
    position.x * SCI_AU_SCALE,
    position.z * SCI_AU_SCALE,
    position.y * SCI_AU_SCALE
  );
}

function visualScenePosition(position) {
  const r = Math.max(position.distanceAu, 1e-9);
  const scale = visualDistance(r) / r;
  return new THREE.Vector3(position.x * scale, position.z * scale, position.y * scale);
}

function scenePosition(position) {
  return mode === 'scientific' ? scientificScenePosition(position) : visualScenePosition(position);
}

function surfaceHeightAt(x, z) {
  let h = 0;
  for (const well of wellUniforms) {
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

function updateWells() {
  if (mode !== 'visual') return;
  for (let i = 0; i < BODIES.length; i++) {
    const body = BODIES[i];
    let x = 0;
    let z = 0;
    if (body.key !== 'sun') {
      const p = visualScenePosition(body.positionData);
      x = p.x;
      z = p.z;
    }
    wellUniforms[i].set(x, z, body.well, body.soft);
  }
}

function updateBodies(deltaSeconds = 0) {
  for (const body of BODIES) {
    if (body.key === 'sun') {
      body.positionData = { x: 0, y: 0, z: 0, distanceAu: 0, distanceKm: 0, elements: null, accuracy: accuracyForDate(simDate) };
    } else {
      body.positionData = heliocentricPosition(body.key, simDate);
    }
  }

  updateWells();

  for (const body of BODIES) {
    const radius = displayRadius(body);
    body.mesh.scale.setScalar(radius);
    body.label.position.set(0, 1 + 0.62 / Math.max(radius, 0.25), 0);

    let p = new THREE.Vector3(0, 0, 0);
    if (body.key !== 'sun') p = scenePosition(body.positionData);

    if (mode === 'visual') {
      p.y += surfaceHeightAt(p.x, p.z) + radius * 0.74;
    }
    body.mesh.position.copy(p);

    if (body.rotationHours && deltaSeconds > 0) {
      const visualRotation = Math.sign(body.rotationHours) * deltaSeconds * (2.5 / Math.sqrt(Math.abs(body.rotationHours)));
      body.mesh.rotation.y += visualRotation;
    }
  }

  sunLight.position.copy(bodyByName.get('Sol').mesh.position);
  gravityMaterial.uniforms.uTime.value = performance.now() * 0.001;
}

function updateOrbitLines(force = false) {
  const stale = Math.abs(simDate.getTime() - lastOrbitEpochMs) > ORBIT_REFRESH_MS;
  if (!force && !stale) return;

  for (const body of BODIES) {
    if (body.key === 'sun') continue;
    const points = orbitPoints(body.key, simDate, mode === 'scientific' ? 300 : 220).map((p) => {
      const positionData = { ...p, distanceAu: Math.hypot(p.x, p.y, p.z) };
      const v = scenePosition(positionData);
      if (mode === 'visual') v.y += centralSurfaceHeight(v.x, v.z) + 0.16;
      return v;
    });
    const line = orbitLines.get(body.key);
    line.geometry.dispose();
    line.geometry = new THREE.BufferGeometry().setFromPoints(points);
    line.visible = orbitToggle.checked;
  }
  lastOrbitEpochMs = simDate.getTime();
}

function sliderToDaysPerSecond(value) {
  const min = Math.log(0.25);
  const max = Math.log(3650);
  return Math.exp(min + (max - min) * (value / 100));
}

function formatSpeed(value) {
  if (value < 1) return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} dia/s`;
  if (value < 1000) return `${Math.round(value).toLocaleString('pt-BR')} dias/s`;
  return `${(value / 365.25).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} anos/s`;
}

function setSpeedFromSlider() {
  daysPerSecond = sliderToDaysPerSecond(Number(speedRange.value));
  speedValue.textContent = formatSpeed(daysPerSecond);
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
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return;
  const year = date.getFullYear();
  if (year < 1000 || year > 3000) return;
  simDate = date;
  updateBodies();
  updateOrbitLines(forceOrbits);
  updateTimeUi(true);
}

function stepDays(days) {
  setSimulationDate(new Date(simDate.getTime() + days * MS_PER_DAY));
}

function stepYears(years) {
  const d = new Date(simDate);
  d.setFullYear(d.getFullYear() + years);
  setSimulationDate(d);
}

function formatCoordinate(value) {
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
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
}

function updateSelectedInfo() {
  if (!focusedBody) {
    infoTitle.textContent = 'Sistema Solar';
    infoDistance.textContent = mode === 'scientific' ? 'Distâncias lineares em UA' : 'Distâncias comprimidas para visualização';
    infoXYZ.textContent = 'Selecione um planeta para ver coordenadas eclípticas J2000.';
    infoOrbit.textContent = mode === 'scientific' ? 'Grade: 1 quadrícula = 1 UA' : 'Malha gravitacional conceitual inspirada no vídeo.';
    infoAccuracy.textContent = accuracyForDate(simDate).label;
    infoDot.style.background = '#b266ff';
    infoDot.style.color = '#b266ff';
    return;
  }

  const body = focusedBody;
  const hex = `#${body.color.toString(16).padStart(6, '0')}`;
  infoDot.style.background = hex;
  infoDot.style.color = hex;
  infoTitle.textContent = body.name;

  if (body.key === 'sun') {
    infoDistance.textContent = 'Centro heliocêntrico da visualização';
    infoXYZ.textContent = 'X 0,000 · Y 0,000 · Z 0,000 UA';
    infoOrbit.textContent = `Raio médio usado como referência visual: ${body.radiusKm.toLocaleString('pt-BR')} km`;
    infoAccuracy.textContent = accuracyForDate(simDate).label;
    return;
  }

  const p = body.positionData;
  infoDistance.textContent = `${p.distanceAu.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} UA · ${(p.distanceKm / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} milhões km`;
  infoXYZ.textContent = `X ${formatCoordinate(p.x)} · Y ${formatCoordinate(p.y)} · Z ${formatCoordinate(p.z)} UA`;
  infoOrbit.textContent = `a ${p.elements.a.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} UA · e ${p.elements.e.toLocaleString('pt-BR', { maximumFractionDigits: 5 })} · i ${p.elements.I.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}°`;
  infoAccuracy.textContent = p.accuracy.label;
}

function selectBody(name) {
  if (name === 'Sistema Solar') {
    focusedBody = null;
    focusSelect.value = 'Sistema Solar';
    updateSelectedInfo();
    return;
  }
  const body = bodyByName.get(name);
  if (!body) return;
  focusedBody = body;
  focusSelect.value = name;
  updateSelectedInfo();

  const radius = displayRadius(body);
  const d = Math.max(mode === 'scientific' ? 4 : 5.5, radius * (mode === 'scientific' ? 8 : 7.5));
  targetCameraOffset.set(d * 0.8, d * 0.55, d);
}

function setMode(nextMode) {
  if (!['visual', 'scientific'].includes(nextMode)) return;
  mode = nextMode;
  app.dataset.mode = mode;
  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));

  const scientific = mode === 'scientific';
  gridToggle.disabled = scientific;
  gravityGrid.visible = !scientific && gridToggle.checked;
  underGrid.visible = !scientific && gridToggle.checked;
  scientificGrid.visible = scientific;
  axes.visible = scientific;
  for (const line of orbitLines.values()) {
    line.material.color.setHex(scientific ? 0x5d86a4 : 0x8f719f);
    line.material.opacity = scientific ? 0.36 : 0.28;
  }
  scene.fog.density = scientific ? 0.00115 : 0.0065;
  controls.maxDistance = scientific ? 520 : 180;
  scaleText.textContent = scientific ? '1 UA = 5 unidades 3D · grade = 1 UA' : 'Distância radial comprimida logaritmicamente';
  modeNote.textContent = scientific
    ? 'Posições heliocêntricas eclípticas J2000. Distâncias lineares; raios dos planetas ampliados para visibilidade.'
    : 'Visual inspirado no vídeo: distâncias comprimidas + malha gravitacional conceitual.';

  if (scientific) {
    camera.position.set(165, 120, 235);
    controls.target.set(0, 0, 0);
  } else {
    camera.position.set(48, 35, 70);
    controls.target.set(0, -4, 0);
  }
  controls.update();
  lastOrbitEpochMs = 0;
  updateBodies();
  updateOrbitLines(true);
  if (focusedBody) selectBody(focusedBody.name);
  updateTimeUi(true);
}

pauseButton.addEventListener('click', () => {
  running = !running;
  pauseButton.textContent = running ? 'Pausar' : 'Continuar';
  pauseButton.setAttribute('aria-pressed', String(!running));
});
reverseButton.addEventListener('click', () => {
  direction = -1;
  running = true;
  pauseButton.textContent = 'Pausar';
});
forwardButton.addEventListener('click', () => {
  direction = 1;
  running = true;
  pauseButton.textContent = 'Pausar';
});
nowButton.addEventListener('click', () => setSimulationDate(new Date()));
topViewButton.addEventListener('click', () => {
  focusedBody = null;
  focusSelect.value = 'Sistema Solar';
  camera.position.set(0.01, mode === 'scientific' ? 380 : 112, 0.01);
  controls.target.set(0, mode === 'scientific' ? 0 : -5, 0);
  controls.update();
  updateSelectedInfo();
});
speedRange.addEventListener('input', setSpeedFromSlider);
focusSelect.addEventListener('change', () => selectBody(focusSelect.value));
modeButtons.forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));

stepButtons.forEach((button) => button.addEventListener('click', () => {
  if (button.dataset.stepDays) stepDays(Number(button.dataset.stepDays));
  if (button.dataset.stepYears) stepYears(Number(button.dataset.stepYears));
}));

dateInput.addEventListener('change', () => {
  const value = dateInput.value;
  if (!value) return syncDateInput();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return syncDateInput();
  setSimulationDate(parsed);
});

gridToggle.addEventListener('change', () => {
  if (mode === 'scientific') return;
  gravityGrid.visible = gridToggle.checked;
  underGrid.visible = gridToggle.checked;
});
orbitToggle.addEventListener('change', () => {
  for (const line of orbitLines.values()) line.visible = orbitToggle.checked;
});
labelToggle.addEventListener('change', () => {
  for (const body of BODIES) body.label.visible = labelToggle.checked;
});

renderer.domElement.addEventListener('pointerdown', (event) => {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(pickable, false)[0];
  if (hit) selectBody(hit.object.userData.bodyName);
});

function resize() {
  const width = sceneHost.clientWidth;
  const height = sceneHost.clientHeight;
  camera.aspect = width / Math.max(height, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  labelRenderer.setSize(width, height);
}
window.addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
setMode('visual');
setSimulationDate(new Date(), { forceOrbits: true });
if (prefersReducedMotion) pauseButton.textContent = 'Continuar';

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  if (running) {
    const deltaDays = delta * daysPerSecond * direction;
    const next = new Date(simDate.getTime() + deltaDays * MS_PER_DAY);
    const year = next.getFullYear();
    if (year >= 1000 && year <= 3000) simDate = next;
    else running = false;
  }

  updateBodies(delta);
  updateOrbitLines(false);

  if (focusedBody) {
    focusedBody.mesh.getWorldPosition(tempV3);
    controls.target.lerp(tempV3, 0.075);
    const desired = tempV3.clone().add(targetCameraOffset);
    camera.position.lerp(desired, 0.035);
  }

  updateTimeUi(false);
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}
animate();
