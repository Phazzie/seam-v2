// Saved probe answers become importable modules, so app code never reads them with fs.
import { createHash } from 'node:crypto';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A JSON value parsed from a probe body, or null when the body is not JSON. */
export function asJson(body: string): Json | null {
  try {
    return JSON.parse(body) as Json;
  } catch {
    return null;
  }
}

/**
 * An identifier for a fixture module. The last path segment keeps the name readable. A short hash
 * of the whole address keeps two addresses that end the same, including ones that differ only by
 * a query, from writing the same file.
 */
export function fixtureName(address: string): string {
  const path = address.split('?')[0] ?? address;
  const last = path.split('/').filter((part) => part.length > 0).pop() ?? 'answer';
  const stem = last.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(' ').map((word, index) => (
    index === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
  )).join('');
  const base = /^[a-zA-Z]/.test(stem) ? stem : `answer${stem}`;
  const id = createHash('sha256').update(address).digest('hex').slice(0, 8);
  return `${base}_${id}`;
}

/** The fixture module for one saved answer. Non-JSON answers are saved as a string. */
export function fixtureModule(name: string, body: string): string {
  const value = asJson(body);
  const literal = value === null ? JSON.stringify(body) : JSON.stringify(value, null, 2);
  return `// Saved by the probe. App code imports this; it does not read the file itself.\nexport const ${name} = ${literal} as const;\n`;
}

/** Where a fixture for `seam` and `name` is written, relative to the app. */
export const fixturePath = (seam: string, name: string): string => `fixtures/${seam}/${name}.ts`;
