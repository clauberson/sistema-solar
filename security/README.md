# V3 Security hardening / Deep Eye profile

This directory documents the hardening introduced after the Deep Eye scan of the V3 development server.

## Scope of this branch

Implemented items from the security review:

1. **Correct 404 behavior and sensitive-path blocking**
   - Unknown paths no longer fall back to `index.html` with HTTP 200.
   - Dotfiles, backup/database/key material and common sensitive filenames return 404.
   - Development mode exposes only the Vite paths required by this project.

3. **Explicit CORS policy**
   - `/api/horizons` never reflects arbitrary origins.
   - Development allows only `http://localhost:<PORT>` and `http://127.0.0.1:<PORT>` by default.
   - Production is same-origin by default. Set `APP_ORIGIN` to a comma-separated exact allowlist only when cross-origin access is intentionally required.

4. **HTTP/API hardening**
   - `/api/horizons`: GET/OPTIONS only, strict query schema, target allowlist, ISO UTC date validation, rate limiting and sanitized errors.
   - Unknown `/api/*` endpoints return JSON 404.
   - Static content: GET/HEAD only.
   - Ambiguous CL/TE framing and request bodies on bodyless methods are rejected using both parsed and raw request headers.
   - Header count/size and timeout limits are set on the Node HTTP server.

7. **Stack-aware Deep Eye profile**
   - `scripts/deepeye-webapp-profile.py` generates a profile from your existing Deep Eye config.
   - It removes checks that do not apply to Node/Three.js/Vite: Log4Shell, PHP/mobile/Frida and application WebSocket checks.
   - Local mode also removes request-smuggling checks because Vite dev-server results are not representative of the production proxy chain.

8. **Request-smuggling retest path**
   - The application rejects ambiguous request framing itself.
   - `scripts/request-framing-check.mjs` performs a non-desynchronizing precheck against an authorized target.
   - The precheck requires a successful 2xx/3xx control request before accepting probe rejections, preventing generic 401/403/404/429 responses from producing a false green result.
   - A conclusive smuggling assessment must still be run through the real CDN/reverse-proxy/backend chain.

9. **Host ports separated from application findings**
   - Deep Eye application profiles remove `port_scanner` and reconnaissance `port_scanning`.
   - `scripts/host-network-audit.mjs` audits the previously reported host ports separately.

## Rate limiting deployment modes

The safe default is application-level limiting:

```bash
npm start
```

This is equivalent to:

```bash
RATE_LIMIT_MODE=direct npm start
```

Use `edge` only when a CDN/reverse proxy already enforces an equivalent or stricter rate limit for `/api/horizons`:

```bash
RATE_LIMIT_MODE=edge npm start
```

If the Node process itself must rate-limit individual clients behind a trusted reverse proxy, declare the proxy addresses explicitly:

```bash
RATE_LIMIT_MODE=trusted-proxy \
TRUSTED_PROXY_IPS=10.0.0.10,10.0.0.11 \
npm start
```

`X-Forwarded-For` is only trusted when the immediate peer address is present in `TRUSTED_PROXY_IPS`. Never enable `trusted-proxy` with an empty or broad/unverified proxy list.

### Caveats

`direct` mode identifies clients by the TCP peer address. If the process is reached over a Unix domain socket (for example `proxy_pass http://unix:/tmp/app.sock`), `remoteAddress` is undefined for every connection, so all clients collapse into a single shared bucket and can exhaust each other's quota. The server logs a `[rate-limit]` warning the first time this happens; in that topology use `trusted-proxy` (with the proxy addresses declared) or `edge`.

Limiting is per-process and in-memory: counters reset on restart and are not shared between instances. Behind a load balancer with several replicas, the effective limit is the configured limit multiplied by the number of processes. Enforce limits at the edge when that matters.

## Generate Deep Eye profiles

Run from the Deep Eye virtualenv so `PyYAML` is available.

### Local Vite/dev scan

```bash
python /path/to/sistema-solar/scripts/deepeye-webapp-profile.py \
  --base-config /path/to/deep-eye/config/config.yaml \
  --output /tmp/deepeye-solar-local.yaml \
  --mode local \
  --target http://localhost:5173

python /path/to/deep-eye/deep_eye.py -c /tmp/deepeye-solar-local.yaml
```

### Production/proxy scan

```bash
python /path/to/sistema-solar/scripts/deepeye-webapp-profile.py \
  --base-config /path/to/deep-eye/config/config.yaml \
  --output /tmp/deepeye-solar-production.yaml \
  --mode production \
  --target https://solar.example.com

python /path/to/deep-eye/deep_eye.py -c /tmp/deepeye-solar-production.yaml
```

Production mode intentionally keeps `http_smuggling` and `h2_smuggle` enabled. Run it only against infrastructure you own or are explicitly authorized to test.

## CORS production setting

If frontend and API are served from the same origin, no `APP_ORIGIN` is required.

For an intentional cross-origin deployment:

```bash
APP_ORIGIN=https://app.example.com npm start
```

Multiple exact origins:

```bash
APP_ORIGIN=https://app.example.com,https://preview.example.com npm start
```

Do not use wildcards or reflect the incoming `Origin` header.

## Request-framing precheck

Local:

```bash
npm run security:request-framing -- http://localhost:5173/
```

Authorized production proxy:

```bash
npm run security:request-framing -- https://solar.example.com/
```

Choose a path that normally returns 2xx/3xx to a well-formed GET. The script first verifies this control response; only then are malformed CL/TE probes evaluated. Expected probe result: a 4xx response or a clean edge-side close/reset.

This is a gate, not a full proof that every proxy/backend parsing differential is impossible.

## Host network audit

On Ubuntu/Linux:

```bash
npm run security:host-audit
```

This checks the host-level ports called out by the earlier report (22/SSH, 445/SMB, 3389/RDP) and keeps them outside the web-application vulnerability count.

## Recommended validation

```bash
npm install
npm run check
npm test
npm run build
```

Then verify at minimum:

```bash
curl -i http://localhost:5173/.env
curl -i http://localhost:5173/phpmyadmin
curl -i http://localhost:5173/api/docs
curl -i http://localhost:5173/src/backup.sql
curl -i -H 'Origin: https://evil.localhost' 'http://localhost:5173/api/horizons?target=earth&date=2026-08-21T21:00:00.000Z'
```

Expected: the fake/sensitive paths return 404 and the untrusted CORS origin returns 403.
