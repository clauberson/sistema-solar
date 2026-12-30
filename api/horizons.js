// Vercel serverless version of the /api/horizons proxy that server.mjs
// serves locally. The validation, upstream query and response shape are the
// same; what changes is where the state lives:
//
// - The 24h in-memory cache becomes CDN cache. Requests are redirected to a
//   minute-aligned URL first, so every visitor asking for the same target in
//   the same minute shares one cache entry — the same precision the local
//   cache already applied (its key is target + minute).
// - The rate limit and the JPL spacing queue are per-instance and therefore
//   best-effort: a cold instance starts empty and parallel instances do not
//   see each other. They still bound a single instance's upstream traffic,
//   and the CDN cache absorbs repeated queries before they reach JPL.
import { formatHorizonsDate, parseVector } from '../server.mjs';
import { HORIZONS_TARGETS } from '../src/data.js';

const HORIZONS_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const MIN_JPL_INTERVAL_MS = 650;
const MAX_QUEUE_LENGTH = 40;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const RATE_LIMIT_MAX_BUCKETS = 5000;
const UPSTREAM_TIMEOUT_MS = 12_000;

function securityHeaders() {
  return { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
}

function sendJson(res, status, body, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...securityHeaders(),
    ...extraHeaders
  });
  res.end(JSON.stringify(body));
}

export function createHorizonsHandler({ fetchImpl = fetch } = {}) {
  const rateLimitBuckets = new Map();
  let queue = Promise.resolve();
  let queueLength = 0;
  let lastJplAt = 0;

  function isRateLimited(identity) {
    const now = Date.now();
    const bucket = rateLimitBuckets.get(identity);
    if (bucket && now - bucket.windowStart < RATE_LIMIT_WINDOW_MS) {
      bucket.count += 1;
      return bucket.count > RATE_LIMIT_MAX_REQUESTS;
    }
    if (!bucket && rateLimitBuckets.size >= RATE_LIMIT_MAX_BUCKETS) {
      // Reclaim only expired buckets; if the table is full of live ones,
      // refuse the new identity instead of evicting a throttled one.
      for (const [key, entry] of rateLimitBuckets) {
        if (now - entry.windowStart >= RATE_LIMIT_WINDOW_MS) rateLimitBuckets.delete(key);
      }
      if (rateLimitBuckets.size >= RATE_LIMIT_MAX_BUCKETS) return true;
    }
    rateLimitBuckets.set(identity, { windowStart: now, count: 1 });
    return false;
  }

  function enqueue(task) {
    const run = queue.then(async () => {
      const waitMs = Math.max(0, MIN_JPL_INTERVAL_MS - (Date.now() - lastJplAt));
      if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
      try { return await task(); } finally { lastJplAt = Date.now(); }
    });
    queue = run.catch(() => {});
    return run;
  }

  async function queryHorizons(targetKey, date) {
    const target = HORIZONS_TARGETS[targetKey];
    if (queueLength >= MAX_QUEUE_LENGTH) {
      throw Object.assign(
        new Error('Muitas consultas pendentes ao JPL Horizons no momento. Tente novamente em instantes.'),
        { status: 503, expose: true }
      );
    }
    queueLength++;
    try {
      return await enqueue(async () => {
        const params = new URLSearchParams({
          format: 'json', COMMAND: `'${target.command}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS',
          CENTER: `'500@10'`, REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'ICRF', OUT_UNITS: 'AU-D', VEC_TABLE: '2',
          VEC_CORR: 'NONE', VEC_LABELS: 'YES', CSV_FORMAT: 'NO', TIME_TYPE: 'UT', TLIST_TYPE: 'CAL',
          TLIST: `'${formatHorizonsDate(date)}'`
        });

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
        let response;
        try {
          response = await fetchImpl(`${HORIZONS_URL}?${params}`, {
            signal: controller.signal,
            headers: { Accept: 'application/json', 'User-Agent': 'sistema-solar-v3/3.0' }
          });
        } finally {
          clearTimeout(timeout);
        }
        if (!response.ok) throw Object.assign(new Error(`JPL Horizons respondeu HTTP ${response.status}.`), { status: 502 });
        const payload = await response.json();
        if (payload.error) throw Object.assign(new Error('JPL Horizons rejeitou a consulta.'), { status: 502 });
        const version = payload.signature?.version || 'desconhecida';
        if (!String(version).startsWith('1.')) throw Object.assign(new Error('Versão inesperada da API Horizons.'), { status: 502 });

        return {
          target: targetKey,
          targetLabel: target.label,
          requestedDate: date.toISOString(),
          vector: parseVector(payload.result || ''),
          source: payload.signature?.source || 'NASA/JPL Horizons API',
          apiVersion: version,
          referencePlane: 'ECLIPTIC J2000 / ICRF',
          units: 'AU, AU/day',
          cached: false
        };
      });
    } finally {
      queueLength--;
    }
  }

  return async function handler(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Método não permitido.' });
      return;
    }

    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      sendJson(res, 400, { error: 'Requisição inválida.' });
      return;
    }

    // On Vercel the function sits behind the platform proxy, so the client
    // address is the first X-Forwarded-For entry. Locally server.mjs never
    // trusts that header; here the platform sets it, and spoofing it only
    // moves the caller to another best-effort bucket.
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const identity = forwarded || req.socket?.remoteAddress || 'unknown';
    if (isRateLimited(identity)) {
      sendJson(res, 429, { error: 'Muitas requisições. Aguarde antes de tentar novamente.' });
      return;
    }

    const target = url.searchParams.get('target');
    const date = new Date(url.searchParams.get('date') || '');
    if (!target || !HORIZONS_TARGETS[target] || Number.isNaN(date.getTime())) {
      sendJson(res, 400, { error: 'Informe target e date ISO válidos.' });
      return;
    }
    const year = date.getUTCFullYear();
    if (year < 1600 || year > 2500) {
      sendJson(res, 400, { error: 'A integração Horizons desta aplicação aceita datas entre 1600 e 2500.' });
      return;
    }

    // Minute-align the URL so the CDN cache key matches the precision the
    // local cache already used. The client cache is keyed by minute too.
    const aligned = new Date(Math.floor(date.getTime() / 60000) * 60000);
    if (aligned.getTime() !== date.getTime()) {
      url.searchParams.set('date', aligned.toISOString());
      res.writeHead(307, { Location: `${url.pathname}?${url.searchParams}`, ...securityHeaders() });
      res.end();
      return;
    }

    try {
      const value = await queryHorizons(target, aligned);
      sendJson(res, 200, value, {
        'Cache-Control': 'public, max-age=0, s-maxage=86400, stale-while-revalidate=3600'
      });
    } catch (error) {
      const status = Number(error.status) || (error.name === 'AbortError' ? 504 : 502);
      if (status >= 500) console.error(`[horizons] ${target} ${aligned.toISOString()} -> ${status}:`, error);
      const message = error.name === 'AbortError'
        ? 'Timeout ao consultar o JPL Horizons.'
        : status < 500 || error.expose
          ? error.message
          : 'Falha ao consultar o JPL Horizons.';
      sendJson(res, status, { error: message });
    }
  };
}

export default createHorizonsHandler();
