import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { isPipeCommand } from '../../src/pipeline/commands.ts';
import { isKind } from '../../src/cli/moves.ts';

test('the documented Claude command resolves to the whole rebuild workflow', () => {
  const read = (file: string) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
  const manifest = JSON.parse(read('.claude-plugin/plugin.json'));
  const workflow = read('skills/start/SKILL.md');
  const name = /^name: (.+)$/m.exec(workflow)?.[1];
  expect(read('docs/PROCESS.md')).toContain('/' + manifest.name + ':' + name);
  expect(workflow).toContain('seam init --legacy legacy --app-root replacement');
  const requests = [...workflow.matchAll(/\x60seam request (\w+)\x60/g)].map(m => m[1]);
  expect(requests).toEqual(['features', 'freeze', 'flips', 'cutover']);
  expect(requests.every(isKind)).toBe(true);
  for (const match of workflow.matchAll(/\x60seam ([a-z-]+)/g)) {
    expect(['init','install-shortcut','report','request'].includes(match[1]) || isPipeCommand(match[1]), match[1]).toBe(true);
  }
  expect(workflow.match(/seam flip-check --real/g)).toHaveLength(2);
});
