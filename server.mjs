import http from 'node:http';
import { realpathSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HORIZONS_TARGETS } from './src/data.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '127.0.0.1';
// The --prod flag exists because `NODE_ENV=production node ...` is POSIX-only:
// cmd.exe reads the assignment as the program name, so the npm script would
// fail outright on Windows. The env var is still honoured for deploy platforms
// that set it.
const IS_PROD = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
const HORIZONS_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 5000;
const MIN_JPL_INTERVAL_MS = 650;
const MAX_QUEUE_LENGTH = 40;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const RATE_LIMIT_MAX_BUCKETS = 5000;

const cache = new Map();
const rateLimitBuckets = new Map();
let queue = Promise.resolve();
let queueLength = 0;
let lastJplAt = 0;

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon'
};

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': [
      "default-src 'self'",
      "base-uri 'none'",
      "connect-src 'self' https://ssd.jpl.nasa.gov",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "object-src 'none'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'",
      "frame-ancestors 'none'"
    ].join('; '),
    'Permissions-Policy': 'camera=(), geolocation=(), microphone=()'
  };
}

function sendJson(res, status, body, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...securityHeaders(), ...extraHeaders });
  res.end(JSON.stringify(body));
}

function sendText(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeaders() });
  res.end(body);
}

export function formatHorizonsDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export function parseVector(result) {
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

// Bounded fixed-window limiter keyed by direct socket address. This process
// does not sit behind a trusted reverse proxy by default, so X-Forwarded-For
// is deliberately never trusted here (trivially spoofable otherwise).
function evictExpiredBuckets(now) {
  let evicted = 0;
  for (const [key, bucket] of rateLimitBuckets) {
    if (now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
      rateLimitBuckets.delete(key);
      evicted++;
    }
  }
  return evicted;
}

function rateLimitRetryAfter(identity) {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(identity);
  if (bucket && now - bucket.windowStart < RATE_LIMIT_WINDOW_MS) {
    bucket.count += 1;
    return bucket.count > RATE_LIMIT_MAX_REQUESTS
      ? Math.max(1, Math.ceil((bucket.windowStart + RATE_LIMIT_WINDOW_MS - now) / 1000))
      : 0;
  }

  if (!bucket && rateLimitBuckets.size >= RATE_LIMIT_MAX_BUCKETS) {
    // Only expired buckets may be reclaimed. Evicting by insertion order would
    // let a client rotating source addresses (an IPv6 /64 is enough) push out
    // its own still-throttled bucket and reset its window at will.
    if (evictExpiredBuckets(now) === 0) {
      // Table full of live buckets: refuse new identities rather than evict a
      // throttled one. Fails closed, so the cap cannot be bypassed.
      return Math.ceil(RATE_LIMIT_WINDOW_MS / 1000);
    }
  }

  rateLimitBuckets.set(identity, { windowStart: now, count: 1 });
  return 0;
}

function pruneCache() {
  if (cache.size <= CACHE_MAX_ENTRIES) return;
  const overflow = cache.size - CACHE_MAX_ENTRIES;
  const keys = cache.keys();
  for (let i = 0; i < overflow; i++) {
    const key = keys.next().value;
    if (key === undefined) break;
    cache.delete(key);
  }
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
  if (!target) throw Object.assign(new Error('Alvo não permitido.'), { status: 400 });

  const roundedIso = new Date(Math.floor(date.getTime() / 60000) * 60000).toISOString();
  const key = `${targetKey}|${roundedIso}`;
  const existing = cache.get(key);
  if (existing && Date.now() - existing.cachedAt < CACHE_TTL_MS) return { ...existing.value, cached: true };

  if (queueLength >= MAX_QUEUE_LENGTH) {
    throw Object.assign(new Error('Muitas consultas pendentes ao JPL Horizons no momento. Tente novamente em instantes.'), { status: 503, expose: true });
  }
  queueLength++;

  try {
    return await enqueue(async () => {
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
        response = await fetch(`${HORIZONS_URL}?${params}`, { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'sistema-solar-v3/3.0' } });
      } finally {
        clearTimeout(timeout);
      }
      if (!response.ok) throw Object.assign(new Error(`JPL Horizons respondeu HTTP ${response.status}.`), { status: 502 });
      const payload = await response.json();
      if (payload.error) throw Object.assign(new Error('JPL Horizons rejeitou a consulta.'), { status: 502 });
      const version = payload.signature?.version || 'desconhecida';
      if (!String(version).startsWith('1.')) throw Object.assign(new Error('Versão inesperada da API Horizons.'), { status: 502 });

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
      pruneCache();
      return value;
    });
  } finally {
    queueLength--;
  }
}

async function handleApi(req, res, url, clientIdentity) {
  if (url.pathname !== '/api/horizons') return false;
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Método não permitido.' });
    return true;
  }
  const retryAfterSeconds = rateLimitRetryAfter(clientIdentity);
  if (retryAfterSeconds > 0) {
    sendJson(res, 429, { error: 'Muitas requisições. Aguarde antes de tentar novamente.' }, {
      'Retry-After': String(retryAfterSeconds)
    });
    return true;
  }
  const target = url.searchParams.get('target');
  const date = new Date(url.searchParams.get('date') || '');
  if (!target || Number.isNaN(date.getTime())) {
    sendJson(res, 400, { error: 'Informe target e date ISO válidos.' });
    return true;
  }
  const year = date.getUTCFullYear();
  if (year < 1600 || year > 2500) {
    sendJson(res, 400, { error: 'A integração Horizons desta aplicação aceita datas entre 1600 e 2500.' });
    return true;
  }
  try {
    sendJson(res, 200, await queryHorizons(target, date));
  } catch (error) {
    const status = Number(error.status) || (error.name === 'AbortError' ? 504 : 502);
    // Sanitize what the client sees, but never lose the cause: without this
    // log an operator cannot tell a queue overflow from an upstream rejection
    // from an API version bump.
    if (status >= 500) console.error(`[horizons] ${target} ${date.toISOString()} -> ${status}:`, error);
    const message = error.name === 'AbortError'
      ? 'Timeout ao consultar o JPL Horizons.'
      : status < 500 || error.expose
        ? error.message
        : 'Falha ao consultar o JPL Horizons.';
    sendJson(res, status, { error: message });
  }
  return true;
}

export function resolveDistPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const safe = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  const file = join(DIST, safe);
  const distPrefix = DIST.endsWith(sep) ? DIST : `${DIST}${sep}`;
  if (file !== DIST && !file.startsWith(distPrefix)) return null;
  return file;
}

// Lexical containment (resolveDistPath) is not enough on its own: stat/readFile
// follow symlinks, so a link inside dist/ could otherwise serve any file on the
// host. Resolve the real path and re-check that it is still inside DIST.
async function readDistFile(file) {
  const meta = await stat(file);
  const target = meta.isDirectory() ? join(file, 'index.html') : file;
  const real = await realpath(target);
  const distPrefix = DIST.endsWith(sep) ? DIST : `${DIST}${sep}`;
  if (real !== DIST && !real.startsWith(distPrefix)) return null;
  return { path: real, content: await readFile(real) };
}

async function serveStatic(req, res, url) {
  const requestedPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = resolveDistPath(requestedPath);
  if (!file) {
    sendText(res, 400, 'Requisição inválida.');
    return;
  }

  let found = null;
  try {
    found = await readDistFile(file);
  } catch {
    found = null;
  }

  if (!found) {
    // A missing index.html means the build was never run — by far the most
    // likely first-run mistake, and worth saying so instead of a bare 404.
    if (requestedPath === '/index.html') {
      sendText(res, 503, 'Build não encontrado. Execute npm run build.');
      return;
    }
    sendText(res, 404, 'Não encontrado.');
    return;
  }

  // Response writes stay outside the try above: a failure here (client aborted
  // mid-write) must not fall into a handler that writes headers a second time.
  const isHtml = extname(found.path) === '.html';
  res.writeHead(200, {
    'Content-Type': mime[extname(found.path)] || 'application/octet-stream',
    'Content-Length': String(found.content.length),
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
    ...securityHeaders()
  });
  res.end(found.content);
}

// Guards process-level side effects (starting Vite, binding a port, installing
// signal handlers) so this module can be imported from tests without
// spinning up a real server.
//
// Both sides must be canonicalized before comparing:
// - fileURLToPath, not string concatenation, because import.meta.url is
//   percent-encoded (a path with a space or accent would never match).
// - realpath on argv[1], because Node canonicalizes import.meta.url but leaves
//   argv[1] as written — launching through a symlink would otherwise compare a
//   real path against a link path and silently start nothing.
function isEntryPoint() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}
const isMainModule = isEntryPoint();

if (isMainModule) {
  let vite;
  if (!IS_PROD) {
    const { createServer } = await import('vite');
    vite = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'spa' });
  }

  const handleRequest = async (req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      sendText(res, 400, 'Requisição inválida.');
      return;
    }

    const clientIdentity = req.socket.remoteAddress || 'unknown';
    if (await handleApi(req, res, url, clientIdentity)) return;
    if (vite) {
      vite.middlewares(req, res, (error) => {
        if (error) { res.statusCode = 500; res.end(error.message); }
        else { res.statusCode = 404; res.end('Not found'); }
      });
      return;
    }
    await serveStatic(req, res, url);
  };

  // Per-request boundary: an unexpected throw becomes a 500 for that one
  // client instead of an unhandled rejection. This is the actual fix for
  // request-scoped faults; the process handlers below are only a last resort.
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      console.error('Erro ao processar requisição:', error);
      if (res.headersSent) res.destroy();
      else sendText(res, 500, 'Erro interno.');
    });
  });

  server.requestTimeout = 30_000;
  server.headersTimeout = 20_000;

  let shuttingDown = false;
  const shutdown = (signal, code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Recebido ${signal}, encerrando o servidor…`);
    server.close(() => process.exit(code));
    setTimeout(() => process.exit(code || 1), 10_000).unref();
  };

  // Node treats resuming after uncaughtException as undefined behaviour, so
  // log and let the process die: a supervisor restarting a clean process is
  // safer than serving traffic from a possibly-corrupt one.
  process.on('uncaughtException', (error) => {
    console.error('Exceção não capturada, encerrando:', error);
    shutdown('uncaughtException', 1);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('Rejeição de promise não tratada:', reason);
  });

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  server.listen(PORT, HOST, () => {
    console.log(`Sistema Solar V3 em http://${HOST}:${PORT} (${IS_PROD ? 'produção' : 'desenvolvimento'})`);
  });
}
