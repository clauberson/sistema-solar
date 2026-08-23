import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HORIZONS_TARGETS } from './src/data.js';
import {
  corsHeaders,
  createFixedWindowLimiter,
  decodeRequestPath,
  evaluateCorsOrigin,
  hasAmbiguousRequestFraming,
  isAllowedDevPath,
  isSensitivePath,
  parseAllowedOrigins,
  parseRateLimitMode,
  parseTrustedProxyAddresses,
  resolveRateLimitIdentity,
  validateHorizonsSearchParams
} from './src/http-security.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 5173);
const IS_PROD = process.env.NODE_ENV === 'production';
const HORIZONS_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_JPL_INTERVAL_MS = 650;
const MAX_URL_LENGTH = 2048;
const MAX_HEADER_SIZE = 16 * 1024;
const MAX_HEADER_COUNT = 64;
const ALLOWED_ORIGINS = parseAllowedOrigins(process.env.APP_ORIGIN, { isProd: IS_PROD, port: PORT });
const RATE_LIMIT_MODE = parseRateLimitMode(process.env.RATE_LIMIT_MODE);
const TRUSTED_PROXY_ADDRESSES = parseTrustedProxyAddresses(process.env.TRUSTED_PROXY_IPS);
if (RATE_LIMIT_MODE === 'trusted-proxy' && TRUSTED_PROXY_ADDRESSES.size === 0) {
  throw new Error('RATE_LIMIT_MODE=trusted-proxy exige TRUSTED_PROXY_IPS com os IPs exatos dos proxies confiáveis.');
}
const checkApiRateLimit = createFixedWindowLimiter({ limit: 30, windowMs: 60_000, maxBuckets: 10_000 });
const cache = new Map();
let queue = Promise.resolve();
let lastJplAt = 0;
let warnedUnidentifiedClient = false;

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon'
};

function writeHead(res, status, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    ...headers
  });
}

function sendJson(req, res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  writeHead(res, status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...headers
  });
  if (req.method === 'HEAD') return res.end();
  res.end(payload);
}

function sendText(req, res, status, text, headers = {}) {
  const payload = String(text);
  writeHead(res, status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...headers
  });
  if (req.method === 'HEAD') return res.end();
  res.end(payload);
}

function sendEmpty(res, status, headers = {}) {
  writeHead(res, status, { 'Content-Length': '0', ...headers });
  res.end();
}

function formatHorizonsDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function parseVector(result) {
  const start = result.indexOf('$$SOE');
  const end = result.indexOf('$$EOE');
  if (start < 0 || end < 0 || end <= start) throw new Error('Horizons não retornou uma tabela de vetores.');
  const section = result.slice(start, end);
  const position = section.match(/X\s*=\s*([+\-0-9.E]+)\s+Y\s*=\s*([+\-0-9.E]+)\s+Z\s*=\s*([+\-0-9.E]+)/i);
  const velocity = section.match(/VX\s*=\s*([+\-0-9.E]+)\s+VY\s*=\s*([+\-0-9.E]+)\s+VZ\s*=\s*([+\-0-9.E]+)/i);
  if (!position) throw new Error('Não foi possível interpretar o vetor XYZ do Horizons.');
  const [x, y, z] = position.slice(1).map(Number);
  const [vx, vy, vz] = velocity ? velocity.slice(1).map(Number) : [null, null, null];
  if (![x, y, z].every(Number.isFinite)) throw new Error('Horizons retornou coordenadas inválidas.');
  return { x, y, z, vx, vy, vz, distanceAu: Math.hypot(x, y, z) };
}

function enqueue(task) {
  const run = queue.then(async () => {
    const waitMs = Math.max(0, MIN_JPL_INTERVAL_MS - (Date.now() - lastJplAt));
    if (waitMs) await new Promise((resolvePromise) => setTimeout(resolvePromise, waitMs));
    try { return await task(); } finally { lastJplAt = Date.now(); }
  });
  queue = run.catch(() => {});
  return run;
}

async function queryHorizons(targetKey, date) {
  const target = HORIZONS_TARGETS[targetKey];
  if (!target) throw Object.assign(new Error('Alvo não permitido.'), { status: 400 });

  const roundedIso = new Date(Math.floor(date.getTime() / 60000) * 60000).toISOString();
  const key = `${targetKey}|${roundedIso}`;
  const existing = cache.get(key);
  if (existing && Date.now() - existing.cachedAt < CACHE_TTL_MS) return { ...existing.value, cached: true };

  return enqueue(async () => {
    const recheck = cache.get(key);
    if (recheck && Date.now() - recheck.cachedAt < CACHE_TTL_MS) return { ...recheck.value, cached: true };

    const params = new URLSearchParams({
      format: 'json', COMMAND: `'${target.command}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS',
      CENTER: `'500@10'`, REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'ICRF', OUT_UNITS: 'AU-D', VEC_TABLE: '2',
      VEC_CORR: 'NONE', VEC_LABELS: 'YES', CSV_FORMAT: 'NO', TIME_TYPE: 'UT', TLIST_TYPE: 'CAL',
      TLIST: `'${formatHorizonsDate(date)}'`
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let response;
    try {
      response = await fetch(`${HORIZONS_URL}?${params}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'sistema-solar-v3/3.0' }
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) throw Object.assign(new Error(`JPL Horizons respondeu HTTP ${response.status}.`), { status: 502 });
    const payload = await response.json();
    if (payload.error) throw Object.assign(new Error(payload.error), { status: 502 });
    const version = payload.signature?.version || 'desconhecida';
    if (!String(version).startsWith('1.')) throw Object.assign(new Error(`Versão inesperada da API Horizons: ${version}.`), { status: 502 });

    const value = {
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
    cache.set(key, { cachedAt: Date.now(), value });
    return value;
  });
}

function apiCorsPolicy(req) {
  const policy = evaluateCorsOrigin(req.headers.origin, ALLOWED_ORIGINS);
  return {
    ...policy,
    headers: policy.allowed ? corsHeaders(policy.origin) : {}
  };
}

async function handleApi(req, res, url) {
  if (url.pathname !== '/api/horizons') return false;

  const cors = apiCorsPolicy(req);
  if (!cors.allowed) {
    sendJson(req, res, 403, { error: 'Origem não permitida.' });
    return true;
  }

  if (req.method === 'OPTIONS') {
    sendEmpty(res, 204, { ...cors.headers, Allow: 'GET, OPTIONS' });
    return true;
  }
  if (req.method !== 'GET') {
    sendJson(req, res, 405, { error: 'Método não permitido.' }, { ...cors.headers, Allow: 'GET, OPTIONS' });
    return true;
  }

  const validation = validateHorizonsSearchParams(url.searchParams);
  if (!validation.ok) {
    sendJson(req, res, 400, { error: validation.error }, cors.headers);
    return true;
  }
  const { target, date } = validation;
  if (!HORIZONS_TARGETS[target]) {
    sendJson(req, res, 400, { error: 'Alvo não permitido.' }, cors.headers);
    return true;
  }

  const rateIdentity = resolveRateLimitIdentity(req, {
    mode: RATE_LIMIT_MODE,
    trustedProxies: TRUSTED_PROXY_ADDRESSES
  });
  if (rateIdentity) {
    if (rateIdentity === 'unknown' && !warnedUnidentifiedClient) {
      warnedUnidentifiedClient = true;
      console.warn(
        '[rate-limit] Conexão sem remoteAddress: todos os clientes dividem um único bucket ' +
        'e podem receber 429 uns pelos outros. Em proxy via Unix socket use ' +
        'RATE_LIMIT_MODE=trusted-proxy com TRUSTED_PROXY_IPS, ou RATE_LIMIT_MODE=edge se o proxy já limita.'
      );
    }
    const rate = checkApiRateLimit(rateIdentity);
    if (!rate.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000));
      sendJson(req, res, 429, { error: 'Muitas consultas ao Horizons. Tente novamente em instantes.' }, {
        ...cors.headers,
        'Retry-After': String(retryAfterSeconds)
      });
      return true;
    }
  }

  try {
    sendJson(req, res, 200, await queryHorizons(target, date), cors.headers);
  } catch (error) {
    const status = Number(error.status) || (error.name === 'AbortError' ? 504 : 502);
    const message = error.name === 'AbortError' ? 'Timeout ao consultar o JPL Horizons.' : error.message;
    sendJson(req, res, status, { error: message }, cors.headers);
  }
  return true;
}

function resolveDistPath(pathname) {
  const decoded = decodeRequestPath(pathname);
  if (!decoded || isSensitivePath(decoded)) return null;
  const requested = decoded === '/' ? '/index.html' : decoded;
  const file = resolve(DIST, `.${requested}`);
  const distPrefix = DIST.endsWith(sep) ? DIST : `${DIST}${sep}`;
  if (file !== DIST && !file.startsWith(distPrefix)) return null;
  return file;
}

async function serveStatic(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    sendText(req, res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
    return;
  }

  const file = resolveDistPath(url.pathname);
  if (!file) {
    sendText(req, res, 404, 'Not found');
    return;
  }

  try {
    const content = await readFile(file);
    const contentType = mime[extname(file)] || 'application/octet-stream';
    writeHead(res, 200, {
      'Content-Type': contentType,
      'Content-Length': String(content.length),
      'Cache-Control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    if (req.method === 'HEAD') return res.end();
    res.end(content);
  } catch {
    if (!res.headersSent) sendText(req, res, 404, 'Not found');
    else res.destroy();
  }
}

function validateRequestEnvelope(req, res) {
  if ((req.url || '').length > MAX_URL_LENGTH) {
    sendText(req, res, 414, 'URI too long');
    return false;
  }
  if ((req.rawHeaders?.length || 0) / 2 > MAX_HEADER_COUNT) {
    sendText(req, res, 431, 'Too many request headers');
    return false;
  }
  if (hasAmbiguousRequestFraming(req.method, req.headers, req.rawHeaders)) {
    sendText(req, res, 400, 'Ambiguous request framing');
    return false;
  }
  return true;
}

let vite;
if (!IS_PROD) {
  const { createServer } = await import('vite');
  vite = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'spa' });
}

const server = http.createServer({ maxHeaderSize: MAX_HEADER_SIZE }, async (req, res) => {
  if (!validateRequestEnvelope(req, res)) return;

  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendText(req, res, 400, 'Bad request');
    return;
  }

  const decodedPath = decodeRequestPath(url.pathname);
  const devInternalPath = Boolean(vite && decodedPath && isAllowedDevPath(decodedPath));
  if (!decodedPath || (isSensitivePath(decodedPath) && !devInternalPath)) {
    sendText(req, res, 404, 'Not found');
    return;
  }

  if (url.pathname.startsWith('/api/') && url.pathname !== '/api/horizons') {
    sendJson(req, res, 404, { error: 'Endpoint não encontrado.' });
    return;
  }
  if (await handleApi(req, res, url)) return;

  if (vite) {
    if (!['GET', 'HEAD'].includes(req.method)) {
      sendText(req, res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      return;
    }
    if (!devInternalPath) {
      sendText(req, res, 404, 'Not found');
      return;
    }
    vite.middlewares(req, res, (error) => {
      if (error) sendText(req, res, 500, 'Internal server error');
      else if (!res.writableEnded) sendText(req, res, 404, 'Not found');
    });
    return;
  }

  await serveStatic(req, res, url);
});

// Exceeding maxHeadersCount makes the parser reject the connection outright
// (HPE_HEADER_OVERFLOW) rather than silently dropping the surplus, so a bound
// here cannot hide a framing header from validateRequestEnvelope. Keep it above
// MAX_HEADER_COUNT so requests in the 65..128 range still reach the handler and
// get the specific 431, while anything beyond that is refused before it is
// fully parsed.
server.maxHeadersCount = MAX_HEADER_COUNT * 2;
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.keepAliveTimeout = 5_000;

server.on('clientError', (error, socket) => {
  if (error.code === 'ECONNRESET' || !socket.writable) return;
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
});

server.listen(PORT, '0.0.0.0', () => {
  const originNote = IS_PROD
    ? (ALLOWED_ORIGINS.size ? [...ALLOWED_ORIGINS].join(', ') : 'same-origin sem CORS; configure APP_ORIGIN para cross-origin')
    : [...ALLOWED_ORIGINS].join(', ');
  console.log(`Sistema Solar V3 em http://localhost:${PORT} (${IS_PROD ? 'produção' : 'desenvolvimento'})`);
  console.log(`CORS /api/horizons: ${originNote}`);
  const rateLimitNote = RATE_LIMIT_MODE === 'edge'
    ? 'edge/proxy confiável (limiter da aplicação desativado)'
    : RATE_LIMIT_MODE === 'trusted-proxy'
      ? `trusted-proxy: ${[...TRUSTED_PROXY_ADDRESSES].join(', ')}`
      : 'direct: endereço do socket';
  console.log(`Rate limit /api/horizons: ${rateLimitNote}`);
});
