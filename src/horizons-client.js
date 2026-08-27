const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 250;
const CACHE = new Map();

function cacheKey(target, date) {
  const minute = new Date(Math.floor(date.getTime() / 60000) * 60000).toISOString();
  return `${target}|${minute}`;
}

function readCached(key) {
  const entry = CACHE.get(key);
  if (!entry) return null;

  if (Date.now() - entry.cachedAt >= CACHE_TTL_MS) {
    CACHE.delete(key);
    return null;
  }

  // Refresh insertion order so the oldest entry is the least recently used.
  CACHE.delete(key);
  CACHE.set(key, entry);
  return { ...entry.payload, cachedClient: true };
}

function pruneCache() {
  while (CACHE.size > CACHE_MAX_ENTRIES) {
    const oldestKey = CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    CACHE.delete(oldestKey);
  }
}

export async function fetchHorizonsVector(target, date, { signal } = {}) {
  if (!target) throw new Error('Alvo JPL não informado.');
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('Data inválida para o JPL Horizons.');

  const key = cacheKey(target, date);
  const cached = readCached(key);
  if (cached) return cached;

  const url = new URL('/api/horizons', window.location.origin);
  url.searchParams.set('target', target);
  url.searchParams.set('date', date.toISOString());

  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Horizons indisponível (${response.status}).`);
  if (!payload?.vector) throw new Error('Resposta do Horizons sem vetor de posição.');

  CACHE.set(key, { cachedAt: Date.now(), payload });
  pruneCache();
  return payload;
}

export function clearHorizonsClientCache() { CACHE.clear(); }
