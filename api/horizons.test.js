import assert from 'node:assert/strict';
import test from 'node:test';
import { createHorizonsHandler } from './horizons.js';

function mockExchange({ method = 'GET', url = '/api/horizons?target=jupiter&date=2020-12-21T18:22:00.000Z', headers = {} } = {}) {
  const req = { method, url, headers: { host: 'example.vercel.app', ...headers }, socket: { remoteAddress: '203.0.113.7' } };
  const res = {
    status: null,
    headers: null,
    body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body = '') { this.body = body; }
  };
  return { req, res };
}

const JPL_PAYLOAD = {
  signature: { version: '1.2', source: 'NASA/JPL Horizons API' },
  result: '$$SOE\n X = 1.0 Y = 2.0 Z = 3.0\n VX= 0.01 VY= 0.02 VZ= 0.03\n$$EOE'
};

test('rejects non-GET methods', async () => {
  const handler = createHorizonsHandler({ fetchImpl: async () => { throw new Error('must not fetch'); } });
  const { req, res } = mockExchange({ method: 'POST' });
  await handler(req, res);
  assert.equal(res.status, 405);
});

test('rejects unknown targets and out-of-range dates without fetching', async () => {
  const handler = createHorizonsHandler({ fetchImpl: async () => { throw new Error('must not fetch'); } });

  const unknown = mockExchange({ url: '/api/horizons?target=pluto&date=2020-12-21T18:22:00.000Z' });
  await handler(unknown.req, unknown.res);
  assert.equal(unknown.res.status, 400);

  const old = mockExchange({ url: '/api/horizons?target=jupiter&date=1500-01-01T00:00:00.000Z' });
  await handler(old.req, old.res);
  assert.equal(old.res.status, 400);
});

test('redirects to a minute-aligned URL for CDN caching', async () => {
  const handler = createHorizonsHandler({ fetchImpl: async () => { throw new Error('must not fetch'); } });
  const { req, res } = mockExchange({ url: '/api/horizons?target=jupiter&date=2020-12-21T18:22:37.500Z' });
  await handler(req, res);
  assert.equal(res.status, 307);
  assert.match(res.headers.Location, /date=2020-12-21T18%3A22%3A00\.000Z/);
});

test('returns the same payload shape as server.mjs with CDN cache headers', async () => {
  let fetchedUrl = null;
  const handler = createHorizonsHandler({
    fetchImpl: async (url) => {
      fetchedUrl = String(url);
      return { ok: true, status: 200, json: async () => JPL_PAYLOAD };
    }
  });
  const { req, res } = mockExchange();
  await handler(req, res);

  assert.equal(res.status, 200);
  assert.match(res.headers['Cache-Control'], /s-maxage=86400/);
  assert.match(fetchedUrl, /COMMAND=%27599%27/);
  const body = JSON.parse(res.body);
  assert.equal(body.target, 'jupiter');
  assert.equal(body.targetLabel, 'Júpiter');
  assert.equal(body.requestedDate, '2020-12-21T18:22:00.000Z');
  assert.deepEqual(
    { x: body.vector.x, y: body.vector.y, z: body.vector.z },
    { x: 1, y: 2, z: 3 }
  );
  assert.equal(body.units, 'AU, AU/day');
});

test('sanitizes upstream failures', async () => {
  const handler = createHorizonsHandler({
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) })
  });
  const { req, res } = mockExchange();
  await handler(req, res);
  assert.equal(res.status, 502);
  assert.equal(JSON.parse(res.body).error, 'Falha ao consultar o JPL Horizons.');
  assert.equal(res.headers['Cache-Control'], 'no-store');
});
