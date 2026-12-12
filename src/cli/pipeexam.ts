// The exam's real runner: put the given texts in place, run vitest once, and put the files back.
// A test of the check itself passes a fake runner instead, so this never has to run for the unit tests.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { atomicWrite, removeFile } from '../lib/atomic.ts';
import type { ExamRunner } from '../pipeline/exam.ts';
import type { Ctx } from '../types.ts';
import { readText } from './pipeio.ts';

/** A runner that uses `npx vitest run` in the project. One run covers every file it was given. */
export function vitestRunner(ctx: Ctx): ExamRunner {
  return async (files) => {
    const saved = new Map(files.map((file) => [file.path, readText(ctx.root, file.path)]));
    try {
      for (const file of files) {
        const abs = join(ctx.root, file.path);
        mkdirSync(dirname(abs), { recursive: true });
        atomicWrite(abs, file.text);
      }
      const result = spawnSync('npx', ['vitest', 'run'], { cwd: ctx.root, encoding: 'utf8' });
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
      return files.map((file) => ({ path: file.path, failed: result.status !== 0, output }));
    } finally {
      for (const [path, text] of saved) {
        if (text === null) removeFile(join(ctx.root, path));
        else atomicWrite(join(ctx.root, path), text);
      }
    }
  };
}
