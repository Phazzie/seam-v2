// Nothing on the features list is allowed to quietly have no promise. A feature line is a bullet or a
// numbered line. It is covered when it names a promise id, or when plan/trace.json maps it to one.
import { z } from 'zod';
import { PROMISE_ID_PATTERN } from '../formats/header.ts';
import type { Plan } from '../formats/plan.ts';
import { parseWith } from '../formats/read.ts';
import { plannedFiles } from './planfiles.ts';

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

const FEATURE = /^(?:[-*]|\d+[.)])\s+\S/;

/** The feature lines of a features list: bullets and numbered lines, not headings or blanks. */
export function featureLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => FEATURE.test(line));
}

/** Promise ids the plan actually declares. */
export function promiseIds(plan: Plan): Set<string> {
  return new Set(plannedFiles(plan).flatMap((item) => item.file.promises.map((promise) => promise.id)));
}

/**
 * Feature lines no promise covers, and promise ids the trace names that the plan does not have.
 * A line that already contains a promise id needs no trace entry.
 */
export function uncovered(plan: Plan, features: string, trace: readonly TraceLine[]): string[] {
  const known = promiseIds(plan);
  const problems: string[] = [];
  const byText = new Map(trace.map((line) => [line.text, line.promises]));
  for (const line of featureLines(features)) {
    const inline = [...line.matchAll(/P-[a-z0-9-]+-\d+/g)].map((match) => match[0]).filter((id) => PROMISE_ID_PATTERN.test(id));
    const mapped = byText.get(line) ?? [];
    const ids = [...inline, ...mapped];
    if (ids.length === 0) problems.push(`no promise covers: ${line}`);
    for (const id of ids) if (!known.has(id)) problems.push(`${id} is named for "${line}" but the plan has no such promise`);
  }
  return problems;
}
