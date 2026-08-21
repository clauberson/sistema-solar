const CACHE = new Map();

function cacheKey(target, date) {
  const minute = new Date(Math.floor(date.getTime() / 60000) * 60000).toISOString();
  return `${target}|${minute}`;
}

export async function fetchHorizonsVector(target, date, { signal } = {}) {
  if (!target) throw new Error('Alvo JPL não informado.');
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('Data inválida para o JPL Horizons.');

  const key = cacheKey(target, date);
  if (CACHE.has(key)) return { ...CACHE.get(key), cachedClient: true };

  const url = new URL('/api/horizons', window.location.origin);
  url.searchParams.set('target', target);
  url.searchParams.set('date', date.toISOString());

  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Horizons indisponível (${response.status}).`);
  if (!payload?.vector) throw new Error('Resposta do Horizons sem vetor de posição.');

  CACHE.set(key, payload);
  return payload;
}

export function clearHorizonsClientCache() { CACHE.clear(); }
