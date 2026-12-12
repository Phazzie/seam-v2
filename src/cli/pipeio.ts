// Shared reading for the pipeline commands: plain text, a directory listing, and JSON.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { errorCode } from '../lib/atomic.ts';

/** The text of `<root>/<rel>`, or null when it is not there. */
export function readText(root: string, rel: string): string | null {
  try {
    return readFileSync(join(root, rel), 'utf8');
  } catch (err) {
    if (errorCode(err) === 'ENOENT') return null;
    throw err;
  }
}

/** Every file under `<root>/<rel>`, as paths from `root`, with forward slashes. An absent folder is empty. */
export function listFiles(root: string, rel: string): string[] {
  const base = join(root, rel);
  let entries;
  try {
    entries = readdirSync(base, { recursive: true, withFileTypes: true });
  } catch (err) {
    if (errorCode(err) === 'ENOENT') return [];
    throw err;
  }
  return entries.filter((entry) => entry.isFile()).map((entry) => relative(root, join(entry.parentPath, entry.name)).replace(/\\/g, '/'));
}

/** Parsed JSON, or null when the file is absent. */
export function readJson(root: string, rel: string): unknown {
  const text = readText(root, rel);
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${rel} is not valid JSON.`);
  }
}
