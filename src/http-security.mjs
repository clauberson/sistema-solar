import { isIP } from 'node:net';
import { extname, posix as pathPosix } from 'node:path';

const SENSITIVE_FILENAMES = new Set([
  '.env', '.env.local', '.env.production', '.env.development', '.npmrc', '.gitignore',
  'wp-config.php', 'config.php', 'database.yml', 'credentials.json', 'id_rsa', 'id_ed25519'
]);

const SENSITIVE_EXTENSIONS = new Set([
  '.bak', '.backup', '.old', '.orig', '.sql', '.sqlite', '.sqlite3', '.db', '.log', '.pem', '.key', '.crt', '.p12', '.pfx'
]);

const DEV_ALLOWED_PREFIXES = [
  '/src/', '/node_modules/.vite/', '/@vite/', '/@id/'
];

export function decodeRequestPath(pathname) {
  try {
    const decoded = decodeURIComponent(pathname || '/');
    if (decoded.includes('\0') || decoded.includes('\\')) return null;
    return decoded.startsWith('/') ? decoded : `/${decoded}`;
  } catch {
    return null;
  }
}

export function isSensitivePath(pathname) {
  const decoded = decodeRequestPath(pathname);
  if (!decoded) return true;
  const rawSegments = decoded.toLowerCase().split('/').filter(Boolean);
  if (rawSegments.some((segment) => segment === '..')) return true;

  const normalized = pathPosix.normalize(decoded).toLowerCase();
  const segments = normalized.split('/').filter(Boolean);

  if (segments.some((segment) => segment.startsWith('.'))) return true;
  if (segments.some((segment) => SENSITIVE_FILENAMES.has(segment))) return true;
  if (segments.some((segment) => SENSITIVE_EXTENSIONS.has(extname(segment)))) return true;

  return false;
}

export function isAllowedDevPath(pathname) {
  const decoded = decodeRequestPath(pathname);
  if (!decoded) return false;
  if (decoded === '/' || decoded === '/index.html') return true;
  const segments = decoded.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '..')) return false;
  if (decoded.startsWith('/node_modules/.vite/')) return true;
  if (DEV_ALLOWED_PREFIXES.some((prefix) => prefix !== '/node_modules/.vite/' && decoded.startsWith(prefix))) {
    return !segments.some((segment) => segment.startsWith('.'));
  }
  return false;
}

export function hasAmbiguousRequestFraming(method, headers = {}, rawHeaders = []) {
  const normalizedMethod = String(method || 'GET').toUpperCase();
  const contentLength = headers['content-length'];
  const transferEncoding = headers['transfer-encoding'];

  let contentLengthCount = 0;
  let transferEncodingCount = 0;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = String(rawHeaders[i] || '').toLowerCase();
    if (name === 'content-length') contentLengthCount += 1;
    if (name === 'transfer-encoding') transferEncodingCount += 1;
  }

  if (contentLengthCount > 1 || transferEncodingCount > 1) return true;
  if (contentLength && transferEncoding) return true;
  if (Array.isArray(contentLength) || Array.isArray(transferEncoding)) return true;
  if (typeof contentLength === 'string' && contentLength.includes(',')) return true;

  if (['GET', 'HEAD', 'OPTIONS'].includes(normalizedMethod)) {
    if (transferEncoding) return true;
    if (contentLength && String(contentLength).trim() !== '0') return true;
  }

  return false;
}

export function parseAllowedOrigins(raw, { isProd = false, port = 5173 } = {}) {
  const origins = new Set(
    String(raw || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => {
        try { return new URL(value).origin; } catch { return null; }
      })
      .filter(Boolean)
  );

  if (!isProd) {
    origins.add(`http://localhost:${port}`);
    origins.add(`http://127.0.0.1:${port}`);
  }
  return origins;
}

export function evaluateCorsOrigin(origin, allowedOrigins) {
  if (!origin) return { allowed: true, origin: null };
  let normalized;
  try {
    normalized = new URL(origin).origin;
  } catch {
    return { allowed: false, origin: null };
  }
  return { allowed: allowedOrigins.has(normalized), origin: normalized };
}

export function corsHeaders(origin) {
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin'
  };
}

export function validateHorizonsSearchParams(searchParams) {
  const allowed = new Set(['target', 'date']);
  for (const key of searchParams.keys()) {
    if (!allowed.has(key)) return { ok: false, error: `Parâmetro não permitido: ${key}` };
  }
  if (searchParams.getAll('target').length !== 1 || searchParams.getAll('date').length !== 1) {
    return { ok: false, error: 'Informe target e date exatamente uma vez.' };
  }

  const target = searchParams.get('target') || '';
  const rawDate = searchParams.get('date') || '';
  if (!/^[a-z0-9_-]{1,32}$/i.test(target)) return { ok: false, error: 'Target inválido.' };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(rawDate)) {
    return { ok: false, error: 'Date deve estar em formato ISO UTC.' };
  }
  const date = new Date(rawDate);
  if (Number.isNaN(date.getTime())) return { ok: false, error: 'Data inválida.' };
  const year = date.getUTCFullYear();
  if (year < 1600 || year > 2500) return { ok: false, error: 'A integração Horizons aceita datas entre 1600 e 2500.' };
  return { ok: true, target, date };
}

export function normalizeIpAddress(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const mappedIpv4 = raw.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  const candidate = mappedIpv4 || raw;
  return isIP(candidate) ? candidate : null;
}

export function parseTrustedProxyAddresses(raw) {
  const addresses = new Set();
  for (const item of String(raw || '').split(',')) {
    const normalized = normalizeIpAddress(item);
    if (normalized) addresses.add(normalized);
  }
  return addresses;
}

export function parseRateLimitMode(raw, { isProd = false } = {}) {
  const mode = String(raw || '').trim().toLowerCase() || (isProd ? 'edge' : 'direct');
  if (!['edge', 'direct', 'trusted-proxy'].includes(mode)) {
    throw new Error('RATE_LIMIT_MODE deve ser edge, direct ou trusted-proxy.');
  }
  return mode;
}

export function resolveRateLimitIdentity(req, { mode = 'direct', trustedProxies = new Set() } = {}) {
  if (mode === 'edge') return null;
  const remote = normalizeIpAddress(req?.socket?.remoteAddress) || 'unknown';
  if (mode === 'direct') return remote;
  if (mode !== 'trusted-proxy') throw new Error(`Modo de rate limit inválido: ${mode}`);

  if (remote === 'unknown' || !trustedProxies.has(remote)) return remote;
  const forwarded = Array.isArray(req?.headers?.['x-forwarded-for'])
    ? req.headers['x-forwarded-for'][0]
    : req?.headers?.['x-forwarded-for'];
  const firstHop = String(forwarded || '').split(',')[0].trim();
  return normalizeIpAddress(firstHop) || remote;
}

export function createFixedWindowLimiter({
  limit = 30,
  windowMs = 60_000,
  maxBuckets = 10_000,
  sweepIntervalMs = windowMs
} = {}) {
  const buckets = new Map();
  let nextSweepAt = 0;

  function evictExpired(now) {
    for (const [id, bucket] of buckets) {
      if (now >= bucket.resetAt) buckets.delete(id);
    }
  }

  function enforceBound() {
    while (buckets.size >= maxBuckets) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }

  function check(key, now = Date.now()) {
    if (now >= nextSweepAt || buckets.size >= maxBuckets) {
      evictExpired(now);
      nextSweepAt = now + sweepIntervalMs;
    }

    const id = key || 'unknown';
    const existing = buckets.get(id);
    if (!existing || now >= existing.resetAt) {
      if (existing) buckets.delete(id);
      enforceBound();
      const next = { count: 1, resetAt: now + windowMs };
      buckets.set(id, next);
      return { allowed: true, remaining: Math.max(0, limit - 1), resetAt: next.resetAt };
    }

    existing.count += 1;
    return {
      allowed: existing.count <= limit,
      remaining: Math.max(0, limit - existing.count),
      resetAt: existing.resetAt
    };
  }

  Object.defineProperty(check, 'bucketCount', { value: () => buckets.size });
  return check;
}
