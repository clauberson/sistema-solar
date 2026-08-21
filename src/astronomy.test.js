import test from 'node:test';
import assert from 'node:assert/strict';
import { accuracyForDate, heliocentricPosition, julianDate, J2000_JD, orbitalElementsAt } from './astronomy.js';

test('J2000 UTC approximation maps to Julian Date 2451545.0 at noon', () => {
  const d = new Date('2000-01-01T12:00:00.000Z');
  assert.ok(Math.abs(julianDate(d) - J2000_JD) < 1e-9);
});

test('uses short JPL table inside 1800-2050', () => {
  assert.equal(accuracyForDate(new Date('2026-08-21T12:00:00Z')).table, 'short');
});

test('uses long-range table after 2050', () => {
  assert.equal(accuracyForDate(new Date('2200-01-01T00:00:00Z')).table, 'long');
});

test('heliocentric distances are physically plausible at J2000', () => {
  const date = new Date('2000-01-01T12:00:00Z');
  const earth = heliocentricPosition('earth', date);
  const mercury = heliocentricPosition('mercury', date);
  const neptune = heliocentricPosition('neptune', date);
  assert.ok(earth.distanceAu > 0.98 && earth.distanceAu < 1.02);
  assert.ok(mercury.distanceAu > 0.30 && mercury.distanceAu < 0.48);
  assert.ok(neptune.distanceAu > 29.5 && neptune.distanceAu < 30.5);
});

test('all eight planet positions are finite for a modern date', () => {
  const date = new Date('2026-08-21T14:00:00Z');
  for (const key of ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']) {
    const p = heliocentricPosition(key, date);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
    assert.ok(p.distanceAu > 0);
    const el = orbitalElementsAt(key, date);
    assert.ok(el.e >= 0 && el.e < 1);
  }
});
