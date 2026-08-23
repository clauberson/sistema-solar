import net from 'node:net';
import tls from 'node:tls';

const rawTarget = process.argv[2];
if (!rawTarget) {
  console.error('Uso: node scripts/request-framing-check.mjs https://host-autorizado.example');
  process.exit(2);
}

const target = new URL(rawTarget);
if (!['http:', 'https:'].includes(target.protocol)) {
  console.error('Apenas http:// ou https:// são suportados.');
  process.exit(2);
}

const port = Number(target.port || (target.protocol === 'https:' ? 443 : 80));
// URL.hostname keeps the brackets around an IPv6 literal ('[::1]'), which
// net/tls.connect would try to resolve as a DNS name. Connect to the bare
// address; the Host header keeps using target.host, brackets and all.
const host = target.hostname.replace(/^\[(.+)\]$/, '$1');
const requestPath = `${target.pathname || '/'}${target.search || ''}`;

const controlProbe = {
  name: 'well-formed control request',
  request: `GET ${requestPath} HTTP/1.1\r\nHost: ${target.host}\r\nConnection: close\r\n\r\n`
};

const probes = [
  {
    name: 'CL.TE ambiguity rejection',
    request: `GET ${requestPath} HTTP/1.1\r\nHost: ${target.host}\r\nContent-Length: 4\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n0\r\n\r\n`
  },
  {
    name: 'unexpected TE on GET rejection',
    request: `GET ${requestPath} HTTP/1.1\r\nHost: ${target.host}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n0\r\n\r\n`
  }
];

function runProbe(probe) {
  return new Promise((resolvePromise, reject) => {
    const chunks = [];
    let transportError = null;
    // SNI carries a DNS name only, never an IP literal (RFC 6066).
    const options = { host, port, rejectUnauthorized: true };
    if (!net.isIP(host)) options.servername = host;
    const socket = target.protocol === 'https:' ? tls.connect(options) : net.connect({ host, port });
    socket.setTimeout(7000);
    socket.on('connect', () => socket.write(probe.request));
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('timeout', () => socket.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    socket.on('error', (error) => { transportError = error; });
    socket.on('close', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const status = Number(text.match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/m)?.[1] || 0);
      const cleanDisconnect = status === 0 && !text && (!transportError || ['ECONNRESET', 'EPIPE'].includes(transportError.code));
      if (transportError && !cleanDisconnect) return reject(transportError);
      const firstLine = text.split('\r\n')[0]
        || (transportError?.code ? `(connection closed: ${transportError.code})` : '(connection closed without HTTP response)');
      resolvePromise({ status, cleanDisconnect, firstLine });
    });
  });
}

console.log(`Authorized request-framing precheck: ${target.origin}${requestPath}`);

let control;
try {
  control = await runProbe(controlProbe);
} catch (error) {
  console.error(`FAIL - ${controlProbe.name}: ${error.message}`);
  console.error('O alvo precisa responder a uma requisição GET bem formada antes dos probes de framing.');
  process.exit(1);
}

const controlSucceeded = control.status >= 200 && control.status < 400;
console.log(`${controlSucceeded ? 'PASS' : 'FAIL'} - ${controlProbe.name}: ${control.firstLine}`);
if (!controlSucceeded) {
  console.error('Precheck abortado: escolha uma rota autorizada que responda 2xx/3xx ao controle.');
  console.error('Isso evita interpretar 401/403/404/429 genéricos como evidência de rejeição de framing.');
  process.exit(1);
}

let failures = 0;
for (const probe of probes) {
  try {
    const result = await runProbe(probe);
    const rejected = (result.status >= 400 && result.status < 500 && result.status !== 429) || result.cleanDisconnect;
    console.log(`${rejected ? 'PASS' : 'FAIL'} - ${probe.name}: ${result.firstLine}`);
    if (!rejected) failures += 1;
  } catch (error) {
    console.log(`WARN - ${probe.name}: ${error.message}`);
    failures += 1;
  }
}

console.log('\nEste script é um precheck de rejeição de framing ambíguo; ele não prova sozinho ausência de request smuggling.');
console.log('A validação conclusiva deve atravessar a cadeia real CDN/reverse-proxy/backend sob autorização.');
process.exitCode = failures ? 1 : 0;
