// Cross-platform replacement for a shell `for` loop: npm runs scripts through
// cmd.exe on Windows, which cannot parse POSIX `for ...; do ...; done` and does
// not expand globs. Enumerating in Node keeps `npm run check` working on every
// platform while still covering files added later.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const files = [
  join(root, 'server.mjs'),
  join(root, 'server.test.js'),
  ...readdirSync(join(root, 'src'))
    .filter((name) => name.endsWith('.js') || name.endsWith('.mjs'))
    .sort()
    .map((name) => join(root, 'src', name))
];

let failed = 0;
for (const file of files) {
  const { status } = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (status !== 0) failed++;
}

if (failed > 0) {
  console.error(`\n${failed} arquivo(s) com erro de sintaxe.`);
  process.exit(1);
}
console.log(`${files.length} arquivo(s) verificados.`);
