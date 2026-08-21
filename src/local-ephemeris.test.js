import test from 'node:test';
import assert from 'node:assert/strict';
import { ASTEROID_BELT, COMETS, SATELLITES } from './data.js';
import { asteroidPosition, cometPosition, createAsteroidSeeds, KIRKWOOD_GAPS, satelliteOffset } from './local-ephemeris.js';

test('satellite fallback returns finite AU offsets', () => {
  const d = new Date('2026-08-21T12:00:00Z');
  for (const sat of SATELLITES) {
    const p = satelliteOffset(sat, d);
    assert.ok([p.x, p.y, p.z].every(Number.isFinite));
    assert.ok(Math.hypot(p.x, p.y, p.z) > 0);
  }
});

test('comet fallback positions remain finite', () => {
  const d = new Date('2020-07-03T00:00:00Z');
  for (const comet of COMETS) {
    const p = cometPosition(comet, d);
    assert.ok([p.x, p.y, p.z, p.distanceAu].every(Number.isFinite));
    assert.ok(p.distanceAu > 0);
  }
});

test('asteroid belt is deterministic, bounded and structurally plausible', () => {
  const seedsA = createAsteroidSeeds(ASTEROID_BELT);
  const seedsB = createAsteroidSeeds(ASTEROID_BELT);
  assert.equal(seedsA.length, ASTEROID_BELT.count);
  assert.deepEqual(seedsA.slice(0, 5), seedsB.slice(0, 5));

  const p = asteroidPosition(seedsA[0], new Date('2000-01-01T12:00:00Z'));
  assert.ok([p.x, p.y, p.z].every(Number.isFinite));
  assert.ok(seedsA.every((seed) => seed.a >= ASTEROID_BELT.minAu && seed.a <= ASTEROID_BELT.maxAu));
  assert.ok(seedsA.every((seed) => seed.i >= 0 && seed.i <= ASTEROID_BELT.maxInclinationDeg));

  const insideGap = seedsA.filter((seed) => KIRKWOOD_GAPS.some(({ centerAu, halfWidthAu }) => Math.abs(seed.a - centerAu) <= halfWidthAu));
  assert.ok(insideGap.length < 180, `Kirkwood gaps pouco depletadas: ${insideGap.length} objetos`);

  const nearEcliptic = seedsA.filter((seed) => seed.i < ASTEROID_BELT.maxInclinationDeg / 2);
  assert.ok(nearEcliptic.length > seedsA.length * 0.75, 'cinturão deveria permanecer concentrado perto da eclíptica');
});
