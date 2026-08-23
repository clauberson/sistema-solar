import test from 'node:test';
import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import { formatHorizonsDate, parseVector, resolveDistPath } from './server.mjs';

const DIST = join(process.cwd(), 'dist');

test('formatHorizonsDate pads to Horizons calendar format in UTC', () => {
  const date = new Date('2026-01-05T03:07:09.000Z');
  assert.equal(formatHorizonsDate(date), '2026-01-05 03:07:09');
});

test('parseVector extracts XYZ and velocity from a Horizons vector table', () => {
  const result = [
    '$$SOE',
    '2461000.000000000 = A.D. 2026-Jan-05 12:00:00.0000 TDB',
    ' X = 1.234567890123E+00 Y =-5.678901234567E-01 Z = 2.345678901234E-03',
    ' VX= 1.111111111111E-02 VY= 2.222222222222E-02 VZ=-3.333333333333E-04',
    '$$EOE'
  ].join('\n');
  const vector = parseVector(result);
  assert.equal(vector.x, 1.234567890123);
  assert.equal(vector.y, -0.5678901234567);
  assert.equal(vector.z, 0.002345678901234);
  assert.equal(vector.vx, 0.01111111111111);
  assert.ok(vector.distanceAu > 0);
});

test('parseVector rejects a response without a vector table', () => {
  assert.throws(() => parseVector('no markers here'), /não retornou uma tabela/);
});

test('parseVector rejects non-finite coordinates', () => {
  // 1E999 matches the coordinate regex but Number()s to Infinity, so this
  // actually reaches the isFinite guard. A literal like NaN would fail the
  // regex first and throw the wrong error.
  const result = ['$$SOE', ' X = 1E999 Y = 1.0 Z = 1.0', '$$EOE'].join('\n');
  assert.throws(() => parseVector(result), /coordenadas inválidas/);
});

test('parseVector rejects a table whose XYZ line is unparseable', () => {
  const result = ['$$SOE', ' X = ? Y = ? Z = ?', '$$EOE'].join('\n');
  assert.throws(() => parseVector(result), /interpretar o vetor XYZ/);
});

test('resolveDistPath keeps normal paths inside dist/', () => {
  const file = resolveDistPath('/assets/index.js');
  assert.ok(file.endsWith(`${sep}assets${sep}index.js`));
});

test('resolveDistPath neutralizes path traversal, keeping the result inside dist/', () => {
  const file = resolveDistPath('/../../etc/passwd');
  assert.equal(file, join(DIST, 'etc', 'passwd'));
});

test('resolveDistPath neutralizes encoded path traversal attempts', () => {
  const file = resolveDistPath('/..%2f..%2fetc/passwd');
  assert.equal(file, join(DIST, 'etc', 'passwd'));
});

test('resolveDistPath rejects a malformed percent-encoded path instead of throwing', () => {
  assert.equal(resolveDistPath('/%ZZ'), null);
});
