import test from 'node:test';
import assert from 'node:assert/strict';
import { ASTEROID_BELT, COMETS, SATELLITES } from './data.js';
import { asteroidPosition, cometPosition, createAsteroidSeeds, satelliteOffset } from './local-ephemeris.js';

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

test('asteroid belt is deterministic and bounded in count', () => {
  const seedsA = createAsteroidSeeds(ASTEROID_BELT);
  const seedsB = createAsteroidSeeds(ASTEROID_BELT);
  assert.equal(seedsA.length, ASTEROID_BELT.count);
  assert.deepEqual(seedsA.slice(0, 5), seedsB.slice(0, 5));
  const p = asteroidPosition(seedsA[0], new Date('2000-01-01T12:00:00Z'));
  assert.ok([p.x, p.y, p.z].every(Number.isFinite));
});
