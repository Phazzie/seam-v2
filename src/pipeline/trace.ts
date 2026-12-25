// Nothing on the features list is allowed to quietly have no promise. A feature line is a bullet or a
// numbered line. It is covered when it names a promise id, or when plan/trace.json maps it to one.
import { z } from 'zod';
import { normalize } from '../lib/text.ts';
import type { Plan } from '../formats/plan.ts';
import { parseWith } from '../formats/read.ts';
import { buildable } from './planfiles.ts';

/** One line of the features list or the inventory, and the promises that cover it. */
export interface TraceLine {
  text: string;
  promises: string[];
}

const TraceSchema = z.array(z.strictObject({ text: z.string().min(1), promises: z.array(z.string().min(1)) }));

/** Check a plan/trace.json that is already parsed. */
export function parseTrace(raw: unknown): TraceLine[] {
  return parseWith(TraceSchema, raw, 'plan/trace.json');
}

const FEATURE = /^(?:[-*+]|\d+[.)])\s+\S/;

function bullets(text: string) {
  return normalize(text).split('\n').map((value, i) => ({ line: i + 1, text: value.trim() }))
    .filter(row => FEATURE.test(row.text));
}

/** The feature lines of a features list: bullets and numbered lines, not headings or blanks. */
export function featureLines(text: string): string[] {
  return bullets(text).map(row => row.text);
}

/** Inline and exact-text links are additive, including repeated mappings for a single feature. */
export function tracedLines(text: string, trace: readonly TraceLine[]) {
  const byText = new Map<string, Set<string>>();
  for (const row of trace) {
    const ids = byText.get(row.text) ?? new Set<string>();
    for (const id of row.promises) ids.add(id);
    byText.set(row.text, ids);
  }
  return bullets(text).map(row => {
    const inline = row.text.match(/(?<![\w-])P-[a-z0-9-]+-\d+(?![\w-])/g) ?? [];
    return { ...row, ids: new Set([...inline, ...(byText.get(row.text) ?? [])]) };
  });
}

/** Promise ids the plan actually declares. */
export function promiseIds(plan: Plan): Set<string> {
  return new Set(buildable(plan).flatMap((item) => item.file.promises.map((promise) => promise.id)));
}

/**
 * Feature lines no promise covers, and promise ids the trace names that the plan does not have.
 * A line that already contains a promise id needs no trace entry.
 */
export function uncovered(plan: Plan, features: string, trace: readonly TraceLine[]): string[] {
  const known = promiseIds(plan);
  const problems: string[] = [];
  const rows = tracedLines(features, trace);
  const present = new Set(rows.map(row => row.text));
  for (const { text } of trace) {
    if (!present.has(text)) problems.push(`plan/trace.json has no matching bullet for: ${text}`);
  }
  for (const { text, ids } of rows) {
    if (!ids.size) problems.push(`no promise covers: ${text}`);
    for (const id of ids) if (!known.has(id)) problems.push(`${id} is named for "${text}" but the plan has no such promise`);
  }
  return problems;
}
