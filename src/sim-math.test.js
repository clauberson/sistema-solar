import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSpeed, satelliteDisplayDistance, sliderToDaysPerSecond, visualDistance } from './sim-math.js';

test('visualDistance grows logarithmically and stays finite near zero', () => {
  assert.equal(visualDistance(0), 8);
  assert.ok(visualDistance(1) > visualDistance(0));
  assert.ok(Number.isFinite(visualDistance(-5)), 'negative input must clamp, not produce NaN');
});

test('sliderToDaysPerSecond maps 0..100 onto min..max on a log scale', () => {
  assert.ok(Math.abs(sliderToDaysPerSecond(0, 0.25, 120) - 0.25) < 1e-9);
  assert.ok(Math.abs(sliderToDaysPerSecond(100, 0.25, 120) - 120) < 1e-9);
  const mid = sliderToDaysPerSecond(50, 0.25, 120);
  assert.ok(mid > 0.25 && mid < 120);
  // Log scale, not linear: the midpoint is the geometric mean, well below 60.
  assert.ok(Math.abs(mid - Math.sqrt(0.25 * 120)) < 1e-9);
});

test('formatSpeed switches units around 1 day/s', () => {
  assert.equal(formatSpeed(40), '40 dias/s');
  assert.equal(formatSpeed(0.5), '0,5 dia/s');
});

test('satelliteDisplayDistance increases with parent size and orbital distance', () => {
  const near = satelliteDisplayDistance({ parentRadius: 1, moonRadius: 0.2, clearance: 0.38, distanceKm: 384_400, logScale: 1.25 });
  const far = satelliteDisplayDistance({ parentRadius: 1, moonRadius: 0.2, clearance: 0.38, distanceKm: 3_560_854, logScale: 1.25 });
  assert.ok(far > near);
  assert.ok(near > 1);
});
