// The exam's real runner: put the given texts in place, run vitest once, and put the files back.
// A test of the check itself passes a fake runner instead, so this never has to run for the unit tests.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { atomicWrite, removeFile } from '../lib/atomic.ts';
import type { ExamRunner, ExamRun } from '../pipeline/exam.ts';
import type { Ctx } from '../types.ts';
import { destination } from './pipeplan.ts';
import { readText } from './pipeio.ts';

type Spawn = typeof spawnSync;

/** Run vitest once for one file and keep that file's result. A failure in one file is not copied onto the others. */
function runOne(ctx: Ctx, file: { path: string; text: string }, spawn: Spawn): ExamRun {
  const key = destination(ctx, file.path);
  const abs = join(ctx.root, key);
  const saved = readText(ctx.root, key);
  try {
    mkdirSync(dirname(abs), { recursive: true });
    atomicWrite(abs, file.text);
    const result = spawn('npx', ['vitest', 'run'], { cwd: ctx.root, encoding: 'utf8' });
    return { path: file.path, failed: result.status !== 0, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` };
  } finally {
    if (saved === null) removeFile(abs);
    else atomicWrite(abs, saved);
  }
}

/** A runner that uses `npx vitest run` in the project, once per file, so each result belongs to that file. */
export function vitestRunner(ctx: Ctx, spawn: Spawn = spawnSync): ExamRunner {
  return async (files) => {
    const results: ExamRun[] = [];
    for (const file of files) results.push(runOne(ctx, file, spawn));
    return results;
  };
}
