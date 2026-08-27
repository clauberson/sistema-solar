import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearHorizonsClientCache, fetchHorizonsVector } from './horizons-client.js';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

function setupFetch() {
  let calls = 0;
  globalThis.window = { location: { origin: 'http://localhost:5173' } };
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({
      vector: { x: 1, y: 2, z: 3, distanceAu: Math.sqrt(14) },
      apiVersion: '1.0'
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return () => calls;
}

function restoreGlobals() {
  globalThis.fetch = originalFetch;
  globalThis.window = originalWindow;
}

test('reutiliza a resposta do Horizons dentro da mesma janela de minuto', async () => {
  const getCalls = setupFetch();
  clearHorizonsClientCache();

  try {
    const date = new Date('2026-01-05T03:07:09.000Z');
    await fetchHorizonsVector('599', date);
    const cached = await fetchHorizonsVector('599', new Date('2026-01-05T03:07:59.000Z'));

    assert.equal(getCalls(), 1);
    assert.equal(cached.cachedClient, true);
  } finally {
    restoreGlobals();
    clearHorizonsClientCache();
  }
});

test('descarta a entrada menos recentemente usada ao exceder o limite do cache', async () => {
  const getCalls = setupFetch();
  clearHorizonsClientCache();

  try {
    const baseDate = new Date('2026-01-05T03:07:09.000Z');
    await fetchHorizonsVector('first', baseDate);
    for (let index = 0; index < 250; index++) {
      await fetchHorizonsVector(`target-${index}`, new Date(baseDate.getTime() + (index + 1) * 60_000));
    }

    await fetchHorizonsVector('first', baseDate);
    assert.equal(getCalls(), 252);
  } finally {
    restoreGlobals();
    clearHorizonsClientCache();
  }
});
