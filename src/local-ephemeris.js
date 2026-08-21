import { J2000_JD, MS_PER_DAY, julianDate } from './astronomy.js';

const DEG = Math.PI / 180;
const GAUSSIAN_YEAR_DAYS = 365.2568983;

// Visual depletions around the main Kirkwood resonances with Jupiter.
// These are not empty zones: a small fraction of particles remains so the
// rendered belt looks depleted instead of artificially cut into rings.
export const KIRKWOOD_GAPS = Object.freeze([
  { resonance: '3:1', centerAu: 2.50, halfWidthAu: 0.040, depletion: 0.90 },
  { resonance: '5:2', centerAu: 2.82, halfWidthAu: 0.035, depletion: 0.84 },
  { resonance: '7:3', centerAu: 2.95, halfWidthAu: 0.025, depletion: 0.72 },
  { resonance: '2:1', centerAu: 3.27, halfWidthAu: 0.045, depletion: 0.90 }
]);

function normalizeRad(value) {
  return ((value % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
}

function solveEllipticKepler(M, e) {
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 24; i++) {
    const delta = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return E;
}

function rotateOrbital(xPrime, yPrime, iDeg, nodeDeg, argPeriDeg) {
  const i = iDeg * DEG;
  const O = nodeDeg * DEG;
  const w = argPeriDeg * DEG;
  const cosO = Math.cos(O); const sinO = Math.sin(O);
  const cosI = Math.cos(i); const sinI = Math.sin(i);
  const cosW = Math.cos(w); const sinW = Math.sin(w);

  return {
    x: (cosO * cosW - sinO * sinW * cosI) * xPrime + (-cosO * sinW - sinO * cosW * cosI) * yPrime,
    y: (sinO * cosW + cosO * sinW * cosI) * xPrime + (-sinO * sinW + cosO * cosW * cosI) * yPrime,
    z: (sinW * sinI) * xPrime + (cosW * sinI) * yPrime
  };
}

export function cometPosition(comet, date) {
  const jd = julianDate(date);
  const periodDays = Math.pow(comet.a, 1.5) * GAUSSIAN_YEAR_DAYS;
  const meanMotion = Math.PI * 2 / periodDays;
  const M = normalizeRad((jd - comet.perihelionJd) * meanMotion);
  const E = solveEllipticKepler(M, comet.e);
  const xPrime = comet.a * (Math.cos(E) - comet.e);
  const yPrime = comet.a * Math.sqrt(1 - comet.e * comet.e) * Math.sin(E);
  const p = rotateOrbital(xPrime, yPrime, comet.i, comet.node, comet.argPeri);
  return { ...p, distanceAu: Math.hypot(p.x, p.y, p.z), source: 'fallback-comet' };
}

export function satelliteOffset(satellite, date, kmPerAu = 149_597_870.7) {
  const daysFromJ2000 = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / MS_PER_DAY;
  const angle = normalizeRad((satellite.phaseDeg * DEG) + daysFromJ2000 * Math.PI * 2 / satellite.periodDays);
  const r = satellite.distanceKm / kmPerAu;
  const inc = satellite.inclinationDeg * DEG;
  return { x: Math.cos(angle) * r, y: Math.sin(angle) * r * Math.cos(inc), z: Math.sin(angle) * r * Math.sin(inc) };
}

export function createAsteroidSeeds(config) {
  let seed = config.seed;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  const drawSemimajorAxis = () => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const a = config.minAu + (config.maxAu - config.minAu) * rand();
      const gap = KIRKWOOD_GAPS.find(({ centerAu, halfWidthAu }) => Math.abs(a - centerAu) <= halfWidthAu);
      if (!gap || rand() >= gap.depletion) return a;
    }
    return config.minAu + (config.maxAu - config.minAu) * rand();
  };

  return Array.from({ length: config.count }, (_, index) => {
    const a = drawSemimajorAxis();
    // Most main-belt objects stay close to the ecliptic and use modest
    // eccentricities; a long tail still creates natural vertical structure.
    const e = 0.008 + Math.pow(rand(), 1.65) * 0.16;
    const i = Math.pow(rand(), 2.45) * config.maxInclinationDeg;
    const node = rand() * 360;
    const argPeri = rand() * 360;
    const mean0 = rand() * Math.PI * 2;
    const size = 0.6 + rand() * 1.6;
    return { index, a, e, i, node, argPeri, mean0, size };
  });
}

export function asteroidPosition(seed, date) {
  const days = julianDate(date) - J2000_JD;
  const periodDays = Math.pow(seed.a, 1.5) * GAUSSIAN_YEAR_DAYS;
  const M = normalizeRad(seed.mean0 + days * Math.PI * 2 / periodDays);
  const E = solveEllipticKepler(M, seed.e);
  const xPrime = seed.a * (Math.cos(E) - seed.e);
  const yPrime = seed.a * Math.sqrt(1 - seed.e * seed.e) * Math.sin(E);
  return rotateOrbital(xPrime, yPrime, seed.i, seed.node, seed.argPeri);
}
