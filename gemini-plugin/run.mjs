// Finds the built guard and runs it with this process's stdin and stdout.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function findHook() {
  const fromEnv = process.env.SEAM_HOME;
  if (typeof fromEnv === 'string' && fromEnv !== '') {
    const named = join(fromEnv, 'dist', 'hook.mjs');
    if (existsSync(named)) return named;
  }
  let dir = here;
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, 'dist', 'hook.mjs');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

const hook = findHook();
if (hook === null) {
  process.stderr.write('seam guard could not find dist/hook.mjs, so it was blocked to be safe\n');
  process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'seam guard could not find its program, so it was blocked to be safe' }));
  process.exit(0);
}

const child = spawn(process.execPath, [hook], { stdio: 'inherit' });
child.on('exit', (code, signal) => {
  if (signal !== null) process.exit(2);
  process.exit(code ?? 2);
});
child.on('error', () => process.exit(2));
