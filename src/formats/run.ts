// The build's own notes: which file was offered, which files have passed their tests, and the
// describer's account of each. Kept apart from .seam/state.json so the guard's state format
// does not have to grow every time the build loop learns something new.
import { join } from 'node:path';
import { z } from 'zod';
import { atomicWrite } from '../lib/atomic.ts';
import { loadJson, parseWith } from './read.ts';

export const RUN_PATH = '.seam/run.json';

export const RunSchema = z.strictObject({
  version: z.literal(1),
  /** The file `seam next` offered the builder, until `seam grade` passes it or parks it. */
  offered: z.string().nullable(),
  /** Files whose tests, lock and code rules passed, waiting for a describer and a checker. */
  tested: z.array(z.string()),
  /** A test is current only while the exact source and lock still match. Older runs need a new grade. */
  proofs: z.record(z.string(), z.strictObject({
    // Older reviews remain readable. New evidence stores hashes, never private example titles.
    caseSets: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)).optional(),
    key: z.string(), ids: z.array(z.string()), review: z.string().optional(), account: z.string().optional(),
  })).default({}),
  /** The describer's account of a file, keyed by the file's path. */
  accounts: z.record(z.string(), z.string()),
  /** Plain notes for a file: a failed promise, a stuck step, why it is waiting. */
  notes: z.record(z.string(), z.array(z.string())),
  /** Promise ids the owner marked as honest empty cases, so a hollow pass is allowed. */
  exemptions: z.array(z.string()),
  rehearsal: z.strictObject({
    revision: z.string().regex(/^[a-f0-9]{64}$/), at: z.number(), suites: z.array(z.string()).min(1),
  }).optional(),
  live: z.strictObject({ revision: z.string(), at: z.number(), phase: z.string() }).optional(),
  /** Addresses the probe actually called, and where the answer was saved. */
  probes: z.array(z.strictObject({ address: z.string(), status: z.number().int(), saved: z.string(), id: z.string().optional(), digest: z.string().optional(), captured: z.number().optional() })),
});
export type Run = z.infer<typeof RunSchema>;

/** A run record for a project that has not started the build loop. */
export function emptyRun(): Run {
  return { version: 1, offered: null, tested: [], proofs: {}, accounts: {}, notes: {}, exemptions: [], probes: [] };
}

/** Check run data that is already parsed. Throws a plain-English error if it doesn't fit. */
export function parseRun(raw: unknown, label = 'the run'): Run {
  return parseWith(RunSchema, raw, label);
}

/** Read `<root>/.seam/run.json`. An absent file is an empty run; a damaged one throws. */
export function loadRun(root: string): Run {
  return loadJson(RunSchema, root, RUN_PATH) ?? emptyRun();
}

/** Write `.seam/run.json`. The caller holds the project lock and then accepts the file into the guard's record. */
export function writeRun(root: string, run: Run): void {
  atomicWrite(join(root, RUN_PATH), `${JSON.stringify(parseRun(run), null, 2)}\n`);
}
