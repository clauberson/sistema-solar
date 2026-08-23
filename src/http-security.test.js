import test from 'node:test';
import assert from 'node:assert/strict';
import {
  corsHeaders,
  createFixedWindowLimiter,
  decodeRequestPath,
  evaluateCorsOrigin,
  hasAmbiguousRequestFraming,
  isAllowedDevPath,
  isSensitivePath,
  normalizeIpAddress,
  parseAllowedOrigins,
  parseRateLimitMode,
  parseTrustedProxyAddresses,
  resolveRateLimitIdentity,
  validateHorizonsSearchParams
} from './http-security.mjs';

test('bloqueia dotfiles, backups e arquivos sensíveis sem bloquear assets normais', () => {
  for (const path of ['/.env', '/.env.local', '/.git/config', '/wp-config.php', '/backup.sql', '/secret.pem']) {
    assert.equal(isSensitivePath(path), true, path);
  }
  for (const path of ['/', '/index.html', '/src/main.js', '/assets/app.css']) {
    assert.equal(isSensitivePath(path), false, path);
  }
});

test('allowlist do Vite não transforma rotas arbitrárias ou sensíveis em SPA 200', () => {
  assert.equal(isAllowedDevPath('/'), true);
  assert.equal(isAllowedDevPath('/src/main.js'), true);
  assert.equal(isAllowedDevPath('/@vite/client'), true);
  assert.equal(isAllowedDevPath('/node_modules/.vite/deps/three.js'), true);
  assert.equal(isAllowedDevPath('/src/../.env'), false);
  assert.equal(isAllowedDevPath('/src/.env'), false);
  assert.equal(isAllowedDevPath('/src/backup.sql'), false);
  assert.equal(isAllowedDevPath('/src/secret.pem'), false);
  assert.equal(isAllowedDevPath('/src/config.php'), false);
  assert.equal(isAllowedDevPath('/phpmyadmin'), false);
  assert.equal(isAllowedDevPath('/api/docs'), false);
  assert.equal(isAllowedDevPath('/.env'), false);
});

test('rejeita framing HTTP ambíguo ou corpo inesperado', () => {
  assert.equal(hasAmbiguousRequestFraming('GET', { 'content-length': '4', 'transfer-encoding': 'chunked' }), true);
  assert.equal(hasAmbiguousRequestFraming('GET', { 'transfer-encoding': 'chunked' }), true);
  assert.equal(hasAmbiguousRequestFraming('GET', { 'content-length': '12' }), true);
  assert.equal(hasAmbiguousRequestFraming('GET', { 'content-length': '0' }), false);
  assert.equal(hasAmbiguousRequestFraming('GET', {}, ['Content-Length', '0', 'Content-Length', '0']), true);
});

test('inspeciona framing em rawHeaders mesmo quando req.headers não contém o header tardio', () => {
  const padding = [];
  for (let i = 0; i < 64; i += 1) padding.push(`X-Pad-${i}`, 'x');

  assert.equal(
    hasAmbiguousRequestFraming('GET', {}, [...padding, 'Transfer-Encoding', 'chunked']),
    true
  );
  assert.equal(
    hasAmbiguousRequestFraming('GET', {}, [...padding, 'Content-Length', '12']),
    true
  );
  assert.equal(
    hasAmbiguousRequestFraming('GET', {}, [...padding, 'Content-Length', '0']),
    false
  );
  assert.equal(
    hasAmbiguousRequestFraming('GET', {}, [...padding, 'Content-Length', '0', 'Transfer-Encoding', 'chunked']),
    true
  );
});

test('CORS usa allowlist exata, sem refletir origem arbitrária', () => {
  const allowed = parseAllowedOrigins('https://solar.example.com', { isProd: true, port: 5173 });
  assert.deepEqual(evaluateCorsOrigin('https://solar.example.com', allowed), { allowed: true, origin: 'https://solar.example.com' });
  assert.deepEqual(evaluateCorsOrigin('https://evil.example', allowed), { allowed: false, origin: 'https://evil.example' });
  assert.equal(corsHeaders('https://solar.example.com')['Access-Control-Allow-Origin'], 'https://solar.example.com');
});

test('desenvolvimento permite somente origens localhost explícitas por padrão', () => {
  const allowed = parseAllowedOrigins('', { isProd: false, port: 5173 });
  assert.equal(evaluateCorsOrigin('http://localhost:5173', allowed).allowed, true);
  assert.equal(evaluateCorsOrigin('http://127.0.0.1:5173', allowed).allowed, true);
  assert.equal(evaluateCorsOrigin('https://evil.localhost', allowed).allowed, false);
});

test('valida parâmetros Horizons de forma estrita', () => {
  const valid = new URLSearchParams({ target: 'earth', date: '2026-08-21T21:00:00.000Z' });
  assert.equal(validateHorizonsSearchParams(valid).ok, true);

  const extra = new URLSearchParams({ target: 'earth', date: '2026-08-21T21:00:00.000Z', url: 'https://evil.example' });
  assert.equal(validateHorizonsSearchParams(extra).ok, false);

  const duplicate = new URLSearchParams('target=earth&target=mars&date=2026-08-21T21%3A00%3A00.000Z');
  assert.equal(validateHorizonsSearchParams(duplicate).ok, false);
});

test('rejeita datas que o JS normaliza para outro instante', () => {
  const build = (date) => new URLSearchParams({ target: 'mars', date });

  // 2025 não é bissexto: o JS transformaria isso em 2025-03-01 sem gerar NaN.
  assert.equal(validateHorizonsSearchParams(build('2025-02-29T00:00:00Z')).ok, false);
  assert.equal(validateHorizonsSearchParams(build('2024-02-30T00:00:00Z')).ok, false);
  // Hora 24 é aceita pelo ISO 8601 e vira a meia-noite seguinte.
  assert.equal(validateHorizonsSearchParams(build('2025-01-01T24:00:00Z')).ok, false);

  // Datas equivalentes válidas continuam passando, inclusive 29/02 bissexto.
  assert.equal(validateHorizonsSearchParams(build('2024-02-29T00:00:00Z')).ok, true);
  assert.equal(validateHorizonsSearchParams(build('2025-03-01T00:00:00Z')).ok, true);
  assert.equal(validateHorizonsSearchParams(build('2025-06-15T12:30:45.500Z')).ok, true);
});

test('canonicaliza IPv6 antes de comparar proxies confiáveis', () => {
  assert.equal(normalizeIpAddress('2001:0db8:0:0:0:0:0:1'), '2001:db8::1');
  assert.equal(normalizeIpAddress('2001:db8::1'), '2001:db8::1');
  const trusted = parseTrustedProxyAddresses('2001:0db8:0:0:0:0:0:1');
  const req = { socket: { remoteAddress: '2001:db8::1' }, headers: { 'x-forwarded-for': '203.0.113.8' } };
  assert.equal(resolveRateLimitIdentity(req, { mode: 'trusted-proxy', trustedProxies: trusted }), '203.0.113.8');
});

test('rate limit permanece ativo por padrão e confia forwarding só de proxy explícito', () => {
  // O padrão seguro é 'direct' em qualquer ambiente; não há variação por NODE_ENV.
  assert.equal(parseRateLimitMode(''), 'direct');
  assert.equal(parseRateLimitMode(undefined), 'direct');
  assert.equal(parseRateLimitMode('edge'), 'edge');
  assert.equal(parseRateLimitMode('trusted-proxy'), 'trusted-proxy');
  assert.throws(() => parseRateLimitMode('off'), /RATE_LIMIT_MODE/);

  const trusted = parseTrustedProxyAddresses('10.0.0.10, 10.0.0.9, ::ffff:127.0.0.1');
  const proxied = { socket: { remoteAddress: '10.0.0.10' }, headers: { 'x-forwarded-for': '203.0.113.8, 10.0.0.9' } };
  assert.equal(resolveRateLimitIdentity(proxied, { mode: 'trusted-proxy', trustedProxies: trusted }), '203.0.113.8');

  const spoofedPrefix = {
    socket: { remoteAddress: '10.0.0.10' },
    headers: { 'x-forwarded-for': '198.51.100.200, 203.0.113.8' }
  };
  assert.equal(resolveRateLimitIdentity(spoofedPrefix, { mode: 'trusted-proxy', trustedProxies: trusted }), '203.0.113.8');

  const multipleTrustedHops = {
    socket: { remoteAddress: '10.0.0.10' },
    headers: { 'x-forwarded-for': '198.51.100.200, 203.0.113.8, 10.0.0.9' }
  };
  assert.equal(resolveRateLimitIdentity(multipleTrustedHops, { mode: 'trusted-proxy', trustedProxies: trusted }), '203.0.113.8');

  const malformedTrustedSide = {
    socket: { remoteAddress: '10.0.0.10' },
    headers: { 'x-forwarded-for': '203.0.113.8, not-an-ip' }
  };
  assert.equal(resolveRateLimitIdentity(malformedTrustedSide, { mode: 'trusted-proxy', trustedProxies: trusted }), '10.0.0.10');

  const untrustedPeer = { socket: { remoteAddress: '198.51.100.20' }, headers: { 'x-forwarded-for': '203.0.113.8' } };
  assert.equal(resolveRateLimitIdentity(untrustedPeer, { mode: 'trusted-proxy', trustedProxies: trusted }), '198.51.100.20');
  assert.equal(resolveRateLimitIdentity(proxied, { mode: 'edge', trustedProxies: trusted }), null);
});

test('rate limiter aplica janela fixa, expira buckets e mantém armazenamento limitado', () => {
  const check = createFixedWindowLimiter({ limit: 2, windowMs: 1000, maxBuckets: 2, sweepIntervalMs: 100 });
  assert.equal(check('client', 100).allowed, true);
  assert.equal(check('client', 200).allowed, true);
  assert.equal(check('client', 300).allowed, false);
  assert.equal(check('other', 350).allowed, true);
  assert.equal(check.bucketCount(), 2);
  assert.equal(check('third', 400).allowed, true);
  assert.equal(check.bucketCount(), 2);
  assert.equal(check('client', 1200).allowed, true);
  assert.ok(check.bucketCount() <= 2);
});

test('encher a tabela de buckets não zera o contador de quem já está bloqueado', () => {
  const check = createFixedWindowLimiter({ limit: 5, windowMs: 60_000, maxBuckets: 10 });
  const t0 = 1_000_000;

  for (let i = 0; i < 8; i += 1) check('abusador', t0 + i);
  assert.equal(check('abusador', t0 + 10).allowed, false);

  // Tráfego novo preenche a tabela com buckets vivos. O bucket do abusador é o
  // mais antigo inserido, então uma política por ordem de inserção o despejaria.
  for (let i = 0; i < 12; i += 1) check(`cliente-${i}`, t0 + 100 + i);

  assert.equal(check('abusador', t0 + 200).allowed, false);
  assert.ok(check.bucketCount() <= 10);
});

test('nega novas identidades quando todos os buckets estão bloqueados em vez de esquecer um', () => {
  const check = createFixedWindowLimiter({ limit: 1, windowMs: 60_000, maxBuckets: 2 });
  const t0 = 2_000_000;

  for (const id of ['a', 'b']) {
    assert.equal(check(id, t0).allowed, true);
    assert.equal(check(id, t0 + 1).allowed, false);
  }

  // Tabela cheia e ambos acima do limite: a requisição nova é recusada e
  // nenhum dos dois contadores existentes é descartado.
  assert.equal(check('c', t0 + 2).allowed, false);
  assert.equal(check.bucketCount(), 2);
  assert.equal(check('a', t0 + 3).allowed, false);
  assert.equal(check('b', t0 + 4).allowed, false);
});

test('decodeRequestPath rejeita escapes inválidos e barra invertida', () => {
  assert.equal(decodeRequestPath('/src/main.js'), '/src/main.js');
  assert.equal(decodeRequestPath('/foo\\bar'), null);
  assert.equal(decodeRequestPath('/%E0%A4%A'), null);
});
