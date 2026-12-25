import type { Plan } from '../formats/plan.ts';
import { mentionsPath } from './survey.ts';
import { promiseIds, tracedLines, type TraceLine } from './trace.ts';

/**
 * Trace the reviewed documents to the IDs used by the execution report.
 * A path mention is a claim to inspect, never proof of equivalent behavior.
 * Keep private prose, examples and file contents out of the report.
 */
export function sourceCoverage(plan: Plan, sources: string[], features: string, inventory: string, trace: TraceLine[]) {
  const links = new Map([...promiseIds(plan)].map(id => [id, {
    id, featureLines: [] as number[], inventoryLines: [] as number[], sources: new Set<string>(),
  }]));
  for (const { line, ids } of tracedLines(features, trace)) {
    for (const id of ids) links.get(id)!.featureLines.push(line);
  }
  const mapped = new Set<string>();
  const unlinkedInventoryLines: number[] = [];
  for (const { line, text, ids } of tracedLines(inventory, trace)) {
    const paths = sources.filter(path => mentionsPath(text, path));
    if (!paths.length) unlinkedInventoryLines.push(line);
    for (const path of paths) mapped.add(path);
    for (const id of ids) {
      const link = links.get(id)!;
      link.inventoryLines.push(line);
      for (const path of paths) link.sources.add(path);
    }
  }
  return {
    links: [...links.values()].map(link => ({ ...link, sources: [...link.sources].sort() })),
    unmappedSources: sources.filter(path => !mapped.has(path)),
    unlinkedInventoryLines,
  };
}
