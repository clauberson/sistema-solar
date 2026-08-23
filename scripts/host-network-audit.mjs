import { execFileSync } from 'node:child_process';

const WATCH = new Map([
  [22, 'SSH'],
  [445, 'SMB'],
  [3389, 'RDP']
]);

let output;
try {
  output = execFileSync('ss', ['-lntp'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (error) {
  console.error('Não foi possível executar `ss -lntp`. Execute este audit em Linux/Ubuntu com iproute2 instalado.');
  process.exitCode = 1;
  process.exit();
}

const found = [];
for (const line of output.split('\n')) {
  const match = line.match(/LISTEN\s+\d+\s+\d+\s+(\S+):(\d+)\s+/);
  if (!match) continue;
  const port = Number(match[2]);
  if (!WATCH.has(port)) continue;
  found.push({ port, service: WATCH.get(port), line: line.trim() });
}

console.log('Host network audit (separado do scan da aplicação web)');
if (!found.length) {
  console.log('Nenhuma das portas observadas no relatório anterior (22, 445, 3389) está em LISTEN neste momento.');
  process.exit();
}

for (const item of found) {
  console.log(`- ${item.port}/${item.service}: LISTEN`);
  console.log(`  ${item.line}`);
}
console.log('\nRevise cada serviço no host. Feche/restrinja o que não for necessário; não classifique isso como falha do Sistema Solar V3.');
