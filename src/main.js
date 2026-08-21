import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import './style.css';

const sceneHost = document.querySelector('#scene');
const pauseButton = document.querySelector('#pauseButton');
const resetButton = document.querySelector('#resetButton');
const topViewButton = document.querySelector('#topViewButton');
const speedRange = document.querySelector('#speedRange');
const speedValue = document.querySelector('#speedValue');
const focusSelect = document.querySelector('#focusSelect');
const gridToggle = document.querySelector('#gridToggle');
const orbitToggle = document.querySelector('#orbitToggle');
const labelToggle = document.querySelector('#labelToggle');
const simTimeLabel = document.querySelector('#simTime');
const infoTitle = document.querySelector('#infoTitle');
const infoText = document.querySelector('#infoText');
const infoDot = document.querySelector('.planet-dot');

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030207);
scene.fog = new THREE.FogExp2(0x030207, 0.0065);

const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 500);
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
controls.minDistance = 5;
controls.maxDistance = 180;
controls.maxPolarAngle = Math.PI * 0.495;
controls.target.set(0, -4, 0);

scene.add(new THREE.HemisphereLight(0x8b75b6, 0x130b1e, 0.46));
const sunLight = new THREE.PointLight(0xffe2a1, 650, 180, 1.6);
scene.add(sunLight);

const DEG = Math.PI / 180;
const MAX_WELLS = 9;
const START_CAMERA = new THREE.Vector3(48, 35, 70);
const START_TARGET = new THREE.Vector3(0, -4, 0);
const tempV3 = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const pickable = [];
const orbitLines = [];
const planetByName = new Map();

// Distâncias reais em UA são comprimidas logaritmicamente para manter os 8 planetas visíveis.
const visualDistance = (au) => 8 + 11 * Math.log2(1 + au);

const bodies = [
  { name: 'Sol', a: 0, e: 0, i: 0, period: Infinity, radius: 3.15, color: 0xffc84a, mass: 1, well: 70, soft: 12, M0: 0, node: 0, peri: 0 },
  { name: 'Mercúrio', a: 0.387, e: 0.2056, i: 7.00, period: 87.97, radius: 0.40, color: 0xa9a3a0, mass: 0.00000017, well: 1.3, soft: 0.8, M0: 174.8, node: 48.3, peri: 29.1 },
  { name: 'Vênus', a: 0.723, e: 0.0068, i: 3.39, period: 224.70, radius: 0.68, color: 0xd9ad62, mass: 0.00000245, well: 1.6, soft: 1.1, M0: 50.4, node: 76.7, peri: 54.9 },
  { name: 'Terra', a: 1.000, e: 0.0167, i: 0.00, period: 365.26, radius: 0.72, color: 0x3c86d8, mass: 0.00000300, well: 1.7, soft: 1.1, M0: 357.5, node: -11.3, peri: 114.2 },
  { name: 'Marte', a: 1.524, e: 0.0934, i: 1.85, period: 686.98, radius: 0.54, color: 0xbb5b3c, mass: 0.00000032, well: 1.5, soft: 1.0, M0: 19.4, node: 49.6, peri: 286.5 },
  { name: 'Júpiter', a: 5.203, e: 0.0489, i: 1.30, period: 4332.59, radius: 1.72, color: 0xc59d78, mass: 0.000954, well: 4.2, soft: 3.0, M0: 20.0, node: 100.5, peri: 273.9 },
  { name: 'Saturno', a: 9.537, e: 0.0565, i: 2.49, period: 10759.22, radius: 1.48, color: 0xd4bd83, mass: 0.000286, well: 3.4, soft: 2.7, M0: 317.0, node: 113.7, peri: 339.4, ring: true },
  { name: 'Urano', a: 19.191, e: 0.0472, i: 0.77, period: 30688.5, radius: 1.02, color: 0x8bd5dc, mass: 0.0000437, well: 2.2, soft: 2.0, M0: 142.2, node: 74.0, peri: 96.9 },
  { name: 'Netuno', a: 30.070, e: 0.0086, i: 1.77, period: 60182, radius: 1.00, color: 0x4169d8, mass: 0.0000515, well: 2.3, soft: 2.0, M0: 256.2, node: 131.8, peri: 273.2 }
];

const wellUniforms = Array.from({ length: MAX_WELLS }, () => new THREE.Vector4(9999, 9999, 0, 1));
const gridGeometry = new THREE.PlaneGeometry(156, 156, 180, 180);
gridGeometry.rotateX(-Math.PI / 2);

const gridMaterial = new THREE.ShaderMaterial({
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

const gravityGrid = new THREE.Mesh(gridGeometry, gridMaterial);
gravityGrid.frustumCulled = false;
scene.add(gravityGrid);

// Uma segunda malha muito suave dá profundidade ao tecido sem competir com a principal.
const underGrid = new THREE.GridHelper(156, 78, 0x4b246e, 0x28153a);
underGrid.position.y = -0.16;
underGrid.material.transparent = true;
underGrid.material.opacity = 0.18;
scene.add(underGrid);

function makeStars() {
  const count = 2600;
  const positions = new Float32Array(count * 3);
  let seed = 71337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const r = 95 + rand() * 120;
    const theta = rand() * Math.PI * 2;
    const u = rand() * 2 - 1;
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = r * s * Math.cos(theta);
    positions[i * 3 + 1] = r * u * 0.72 + 24;
    positions[i * 3 + 2] = r * s * Math.sin(theta);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xd9d6f1, size: 0.26, transparent: true, opacity: 0.76, sizeAttenuation: true });
  const stars = new THREE.Points(geometry, material);
  scene.add(stars);
}
makeStars();

function solveEccentricAnomaly(meanAnomaly, eccentricity) {
  let E = meanAnomaly;
  for (let i = 0; i < 6; i++) {
    E -= (E - eccentricity * Math.sin(E) - meanAnomaly) / (1 - eccentricity * Math.cos(E));
  }
  return E;
}

function orbitalPosition(body, simDays) {
  if (body.name === 'Sol') return new THREE.Vector3(0, 0, 0);

  const a = visualDistance(body.a);
  const M = ((body.M0 * DEG) + (Math.PI * 2 * simDays) / body.period) % (Math.PI * 2);
  const E = solveEccentricAnomaly(M, body.e);
  const x = a * (Math.cos(E) - body.e);
  const z = a * Math.sqrt(1 - body.e * body.e) * Math.sin(E);

  const v = new THREE.Vector3(x, 0, z);
  const nodeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), body.node * DEG);
  const incQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), body.i * DEG);
  const periQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), body.peri * DEG);
  v.applyQuaternion(periQ).applyQuaternion(incQ).applyQuaternion(nodeQ);
  return v;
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

function createPlanet(body) {
  const segments = body.name === 'Sol' ? 48 : 32;
  const geometry = new THREE.SphereGeometry(body.radius, segments, Math.max(20, segments / 2));
  const material = body.name === 'Sol'
    ? new THREE.MeshBasicMaterial({ color: body.color })
    : new THREE.MeshStandardMaterial({ color: body.color, roughness: 0.82, metalness: 0.02 });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.bodyName = body.name;
  scene.add(mesh);
  pickable.push(mesh);

  if (body.name === 'Sol') {
    const haloMat = new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      color: 0xffa72f,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.78
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(12, 12, 1);
    mesh.add(halo);
  }

  if (body.name === 'Terra') {
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(body.radius * 1.06, 28, 16),
      new THREE.MeshBasicMaterial({ color: 0x84cfff, transparent: true, opacity: 0.12, side: THREE.BackSide })
    );
    mesh.add(atmosphere);
  }

  if (body.ring) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(body.radius * 1.35, body.radius * 2.2, 72),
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
  label.position.set(0, body.radius + 0.6, 0);
  mesh.add(label);

  body.mesh = mesh;
  body.label = label;
  planetByName.set(body.name, body);
}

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

for (const body of bodies) {
  createPlanet(body);
  const option = document.createElement('option');
  option.value = body.name;
  option.textContent = body.name;
  focusSelect.appendChild(option);
}

function createOrbitLine(body) {
  if (body.name === 'Sol') return;
  const count = 180;
  const points = [];
  const a = visualDistance(body.a);
  for (let i = 0; i <= count; i++) {
    const E = (i / count) * Math.PI * 2;
    const x = a * (Math.cos(E) - body.e);
    const z = a * Math.sqrt(1 - body.e * body.e) * Math.sin(E);
    const v = new THREE.Vector3(x, 0, z);
    const nodeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), body.node * DEG);
    const incQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), body.i * DEG);
    const periQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), body.peri * DEG);
    v.applyQuaternion(periQ).applyQuaternion(incQ).applyQuaternion(nodeQ);
    points.push(v);
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({ color: 0x8f719f, transparent: true, opacity: 0.22 });
  const line = new THREE.Line(geometry, material);
  line.userData.body = body;
  scene.add(line);
  orbitLines.push(line);
}
for (const body of bodies) createOrbitLine(body);

function updateWells(simDays) {
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    const p = orbitalPosition(body, simDays);
    wellUniforms[i].set(p.x, p.z, body.well, body.soft);
  }
}

function updateBodies(simDays) {
  updateWells(simDays);

  for (const body of bodies) {
    const p = orbitalPosition(body, simDays);
    const y = surfaceHeightAt(p.x, p.z) + body.radius * 0.74;
    body.mesh.position.set(p.x, y, p.z);

    const rotationRate = body.name === 'Sol' ? 0.002 : (0.0025 + 0.004 / Math.max(body.radius, 0.4));
    body.mesh.rotation.y += rotationRate;
  }

  const sun = planetByName.get('Sol').mesh;
  sunLight.position.copy(sun.position);
  gridMaterial.uniforms.uTime.value = performance.now() * 0.001;

  // As linhas orbitais acompanham visualmente a curvatura central do tecido.
  for (const line of orbitLines) {
    const pos = line.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      let h = -bodies[0].well / Math.sqrt(x * x + z * z + bodies[0].soft);
      h = Math.max(h, -19) + 0.16;
      pos.setY(i, h);
    }
    pos.needsUpdate = true;
  }
}

let simDays = 0;
let running = !prefersReducedMotion;
let daysPerSecond = 40;
let focusedBody = null;
let targetCameraOffset = new THREE.Vector3(9, 6, 13);

function sliderToDaysPerSecond(value) {
  const min = Math.log(0.25);
  const max = Math.log(1200);
  return Math.exp(min + (max - min) * (value / 100));
}

function formatSpeed(value) {
  if (value < 1) return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} dia/s`;
  return `${Math.round(value).toLocaleString('pt-BR')} dias/s`;
}

function setSpeedFromSlider() {
  daysPerSecond = sliderToDaysPerSecond(Number(speedRange.value));
  speedValue.textContent = formatSpeed(daysPerSecond);
}
setSpeedFromSlider();

function selectBody(name) {
  if (name === 'Sistema Solar') {
    focusedBody = null;
    infoTitle.textContent = 'Sistema Solar';
    infoText.textContent = 'Clique em um planeta ou use o seletor para acompanhá-lo.';
    infoDot.style.background = '#b266ff';
    infoDot.style.color = '#b266ff';
    return;
  }

  const body = planetByName.get(name);
  if (!body) return;
  focusedBody = body;
  focusSelect.value = name;
  const orbitalText = body.name === 'Sol'
    ? 'Estrela central do sistema. A malha enfatiza seu poço gravitacional de forma conceitual.'
    : `Distância média: ${body.a.toLocaleString('pt-BR')} UA · Período orbital: ${Math.round(body.period).toLocaleString('pt-BR')} dias · Excentricidade: ${body.e.toLocaleString('pt-BR')}.`;
  infoTitle.textContent = body.name;
  infoText.textContent = orbitalText;
  const hex = `#${body.color.toString(16).padStart(6, '0')}`;
  infoDot.style.background = hex;
  infoDot.style.color = hex;

  const d = Math.max(5.5, body.radius * 7.5);
  targetCameraOffset.set(d * 0.8, d * 0.55, d);
}

speedRange.addEventListener('input', setSpeedFromSlider);
pauseButton.addEventListener('click', () => {
  running = !running;
  pauseButton.textContent = running ? 'Pausar' : 'Continuar';
});
resetButton.addEventListener('click', () => {
  simDays = 0;
  focusedBody = null;
  focusSelect.value = 'Sistema Solar';
  camera.position.copy(START_CAMERA);
  controls.target.copy(START_TARGET);
  controls.update();
  selectBody('Sistema Solar');
});
topViewButton.addEventListener('click', () => {
  focusedBody = null;
  focusSelect.value = 'Sistema Solar';
  camera.position.set(0.01, 112, 0.01);
  controls.target.set(0, -5, 0);
  controls.update();
});
focusSelect.addEventListener('change', () => selectBody(focusSelect.value));
gridToggle.addEventListener('change', () => {
  gravityGrid.visible = gridToggle.checked;
  underGrid.visible = gridToggle.checked;
});
orbitToggle.addEventListener('change', () => {
  for (const line of orbitLines) line.visible = orbitToggle.checked;
});
labelToggle.addEventListener('change', () => {
  for (const body of bodies) body.label.visible = labelToggle.checked;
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
updateBodies(simDays);

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  if (running) simDays += delta * daysPerSecond;

  updateBodies(simDays);

  if (focusedBody) {
    focusedBody.mesh.getWorldPosition(tempV3);
    controls.target.lerp(tempV3, 0.075);
    const desired = tempV3.clone().add(targetCameraOffset);
    camera.position.lerp(desired, 0.035);
  }

  simTimeLabel.textContent = `+${simDays.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias`;
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}
animate();
