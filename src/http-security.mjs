import { isIP } from 'node:net';
import { extname, posix as pathPosix } from 'node:path';

const SENSITIVE_FILENAMES = new Set([
  '.env', '.env.local', '.env.production', '.env.development', '.npmrc', '.gitignore',
  'wp-config.php', 'config.php', 'database.yml', 'credentials.json', 'id_rsa', 'id_ed25519'
]);

const SENSITIVE_EXTENSIONS = new Set([
  '.bak', '.backup', '.old', '.orig', '.sql', '.sqlite', '.sqlite3', '.db', '.log', '.pem', '.key', '.crt', '.p12', '.pfx'
]);

// '/node_modules/.vite/' is deliberately absent: it is the one prefix allowed to
// contain a hidden segment, so isAllowedDevPath handles it ahead of this list.
const DEV_ALLOWED_PREFIXES = [
  '/src/', '/@vite/', '/@id/'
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

// Both functions below expect an already-decoded pathname (i.e. the output of
// decodeRequestPath). Callers must decode exactly once and pass the result in;
// decoding here too would re-run decodeURIComponent on already-decoded text,
// which can throw (and thus over-block) on filenames containing a literal '%'.
export function isSensitivePath(decodedPath) {
  if (!decodedPath) return true;
  const rawSegments = decodedPath.toLowerCase().split('/').filter(Boolean);
  if (rawSegments.some((segment) => segment === '..')) return true;

  const normalized = pathPosix.normalize(decodedPath).toLowerCase();
  const segments = normalized.split('/').filter(Boolean);

  if (segments.some((segment) => segment.startsWith('.'))) return true;
  if (segments.some((segment) => SENSITIVE_FILENAMES.has(segment))) return true;
  if (segments.some((segment) => SENSITIVE_EXTENSIONS.has(extname(segment)))) return true;

  return false;
}

export function isAllowedDevPath(decodedPath) {
  if (!decodedPath) return false;
  if (decodedPath === '/' || decodedPath === '/index.html') return true;
  const segments = decodedPath.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '..')) return false;

  // Vite owns this hidden cache directory. It is the only hidden-path exception.
  if (decodedPath.startsWith('/node_modules/.vite/')) return true;

  // Do not allow sensitive files merely because they live under /src or another
  // otherwise valid development prefix.
  if (isSensitivePath(decodedPath)) return false;

  if (DEV_ALLOWED_PREFIXES.some((prefix) => decodedPath.startsWith(prefix))) {
    return !segments.some((segment) => segment.startsWith('.'));
  }
  return false;
}

function collectRawHeaderValues(rawHeaders, targetName) {
  const values = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = String(rawHeaders[i] || '').toLowerCase();
    if (name === targetName) values.push(String(rawHeaders[i + 1] ?? ''));
  }
  return values;
}

export function hasAmbiguousRequestFraming(method, headers = {}, rawHeaders = []) {
  const normalizedMethod = String(method || 'GET').toUpperCase();
  const parsedContentLength = headers['content-length'];
  const parsedTransferEncoding = headers['transfer-encoding'];
  const rawContentLengths = collectRawHeaderValues(rawHeaders, 'content-length');
  const rawTransferEncodings = collectRawHeaderValues(rawHeaders, 'transfer-encoding');

  const contentLengthPresent = rawContentLengths.length > 0 || parsedContentLength != null;
  const transferEncodingPresent = rawTransferEncodings.length > 0 || parsedTransferEncoding != null;

  if (rawContentLengths.length > 1 || rawTransferEncodings.length > 1) return true;
  if (contentLengthPresent && transferEncodingPresent) return true;
  if (Array.isArray(parsedContentLength) || Array.isArray(parsedTransferEncoding)) return true;

  const contentLengthValues = rawContentLengths.length
    ? rawContentLengths
    : (parsedContentLength == null ? [] : [String(parsedContentLength)]);
  const transferEncodingValues = rawTransferEncodings.length
    ? rawTransferEncodings
    : (parsedTransferEncoding == null ? [] : [String(parsedTransferEncoding)]);

  if (contentLengthValues.some((value) => value.includes(','))) return true;
  if (transferEncodingValues.some((value) => value.includes(','))) return true;

  // This application exposes no request-body endpoints. Inspect raw headers as
  // well as req.headers because req.headers collapses repeated fields into a
  // single joined value, which would hide a duplicated framing header.
  if (['GET', 'HEAD', 'OPTIONS'].includes(normalizedMethod)) {
    if (transferEncodingValues.length) return true;
    if (contentLengthValues.some((value) => value.trim() !== '0')) return true;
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
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/.exec(rawDate);
  if (!parts) return { ok: false, error: 'Date deve estar em formato ISO UTC.' };
  const date = new Date(rawDate);
  if (Number.isNaN(date.getTime())) return { ok: false, error: 'Data inválida.' };

  // Some out-of-range values roll over instead of producing NaN: 2025-02-29
  // becomes 2025-03-01 and hour 24 becomes the next midnight. Querying Horizons
  // for a different instant than the caller asked for would silently return the
  // wrong ephemeris, so require the parsed instant to match what was submitted.
  const [, year, month, day, hour, minute, second, millisecond] = parts;
  const rolledOver = date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() + 1 !== Number(month)
    || date.getUTCDate() !== Number(day)
    || date.getUTCHours() !== Number(hour)
    || date.getUTCMinutes() !== Number(minute)
    || date.getUTCSeconds() !== Number(second)
    || date.getUTCMilliseconds() !== Number(millisecond || 0);
  if (rolledOver) return { ok: false, error: 'Data inválida.' };
  if (Number(year) < 1600 || Number(year) > 2500) {
    return { ok: false, error: 'A integração Horizons aceita datas entre 1600 e 2500.' };
  }
  return { ok: true, target, date };
}

export function normalizeIpAddress(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;

  const family = isIP(raw);
  if (family === 4) return raw;
  if (family !== 6) return null;

  // Route every IPv6 literal through the URL serializer first so dotted-quad
  // and hex-group forms of the same IPv4-mapped address (e.g. ::ffff:192.0.2.128
  // vs ::ffff:c000:0280) converge on one canonical hex representation before
  // we check for the IPv4-mapped prefix, instead of matching the dotted form
  // as a special case up front and letting the hex form fall through unmapped.
  let canonical;
  try {
    canonical = new URL(`http://[${raw}]/`).hostname.slice(1, -1).toLowerCase();
  } catch {
    return null;
  }

  const mapped = canonical.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
  }

  return canonical;
}

export function parseTrustedProxyAddresses(raw) {
  const addresses = new Set();
  for (const item of String(raw || '').split(',')) {
    const normalized = normalizeIpAddress(item);
    if (normalized) addresses.add(normalized);
  }
  return addresses;
}

export function parseRateLimitMode(raw) {
  // Safe standalone default: npm start must retain application-level limiting.
  // Edge mode is explicit and should only be selected when the trusted edge
  // actually enforces an equivalent or stricter limit.
  const mode = String(raw || '').trim().toLowerCase() || 'direct';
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

  // Forwarding headers are trusted only when the immediate peer is trusted.
  if (remote === 'unknown' || !trustedProxies.has(remote)) return remote;

  const forwardedHeader = Array.isArray(req?.headers?.['x-forwarded-for'])
    ? req.headers['x-forwarded-for'].join(',')
    : String(req?.headers?.['x-forwarded-for'] || '');
  if (!forwardedHeader.trim()) return remote;

  // Walk from the trusted-proxy side (rightmost XFF hop) toward the client.
  // Trusted intermediaries are peeled off; the first non-trusted valid address
  // is the client identity. If the trusted-side chain is malformed, fail closed
  // to the immediate peer instead of accepting an attacker-controlled earlier hop.
  const hops = forwardedHeader.split(',').map((value) => value.trim()).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i -= 1) {
    const hop = normalizeIpAddress(hops[i]);
    if (!hop) return remote;
    if (trustedProxies.has(hop)) continue;
    return hop;
  }

  return remote;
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

  // Map iteration follows insertion order, and every bucket expires exactly
  // windowMs after it is created, so the first entry is both the one closest to
  // expiring and the one belonging to whoever has been active longest — that is,
  // the client most likely to be over the limit right now. Evicting it to make
  // room would hand an active abuser a fresh counter, so only buckets that are
  // still under the limit may be sacrificed. Callers that get `false` must deny
  // the request rather than forget a client that is currently being throttled.
  function makeRoom() {
    if (buckets.size < maxBuckets) return true;
    // evictExpired already ran for this call, so every bucket left here is live.
    for (const [id, bucket] of buckets) {
      if (bucket.count < limit) {
        buckets.delete(id);
        return true;
      }
    }
    return false;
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
      if (!makeRoom()) {
        // Every tracked client is already over the limit. Shed this request
        // instead of dropping one of them to admit a new identity.
        return { allowed: false, remaining: 0, resetAt: now + windowMs };
      }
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
