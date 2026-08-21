import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HORIZONS_TARGETS } from './src/data.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 5173);
const IS_PROD = process.env.NODE_ENV === 'production';
const HORIZONS_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_JPL_INTERVAL_MS = 650;
const cache = new Map();
let queue = Promise.resolve();
let lastJplAt = 0;

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon'
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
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
      response = await fetch(`${HORIZONS_URL}?${params}`, { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'sistema-solar-v3/3.0' } });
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

async function handleApi(req, res, url) {
  if (url.pathname !== '/api/horizons') return false;
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Método não permitido.' });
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
    sendJson(res, status, { error: error.name === 'AbortError' ? 'Timeout ao consultar o JPL Horizons.' : error.message });
  }
  return true;
}

async function serveStatic(req, res, url) {
  let relative = decodeURIComponent(url.pathname);
  if (relative === '/') relative = '/index.html';
  const safe = normalize(relative).replace(/^(\.\.(\/|\\|$))+/, '');
  let file = join(DIST, safe);
  try {
    const meta = await stat(file);
    if (meta.isDirectory()) file = join(file, 'index.html');
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch {
    try {
      const content = await readFile(join(DIST, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(content);
    } catch {
      res.writeHead(404); res.end('Build não encontrado. Execute npm run build.');
    }
  }
}

let vite;
if (!IS_PROD) {
  const { createServer } = await import('vite');
  vite = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'spa' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (await handleApi(req, res, url)) return;
  if (vite) {
    vite.middlewares(req, res, (error) => {
      if (error) { res.statusCode = 500; res.end(error.message); }
      else { res.statusCode = 404; res.end('Not found'); }
    });
    return;
  }
  await serveStatic(req, res, url);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Sistema Solar V3 em http://localhost:${PORT} (${IS_PROD ? 'produção' : 'desenvolvimento'})`);
});
