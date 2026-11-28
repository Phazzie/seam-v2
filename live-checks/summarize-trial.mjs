// Prints what happened in one trial run (live-checks/scratch/trial-<label>.jsonl): the tool calls Claude made, what
// each came back with (a guard refusal shows as an error with the guard's words), and Claude's final answer.
//   node live-checks/summarize-trial.mjs <label>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const label = process.argv[2];
const file = join(import.meta.dirname, 'scratch', `trial-${label}.jsonl`);
const text = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x.text ?? JSON.stringify(x)).join('') : JSON.stringify(c));
const calls = new Map();
for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    continue;
  }
  if (m.type === 'system' && m.subtype === 'init') {
    console.log(`[init ] model=${m.model} permissionMode=${m.permissionMode} plugins=${JSON.stringify((m.plugins ?? []).map((p) => p.name))}`);
  }
  if (m.type === 'result') {
    console.log(`[done ] turns=${m.num_turns} cost=$${m.total_cost_usd?.toFixed(4)} is_error=${m.is_error}\n        result=${String(m.result).slice(0, 900)}`);
  }
  const parts = m.message?.content;
  if (!Array.isArray(parts)) continue;
  for (const p of parts) {
    if (m.type === 'assistant' && p.type === 'tool_use') {
      calls.set(p.id, p);
      console.log(`[call ] ${p.name} ${JSON.stringify(p.input).slice(0, 300)}`);
    }
    if (m.type === 'assistant' && p.type === 'text') console.log(`[say  ] ${p.text.trim().slice(0, 600)}`);
    if (m.type === 'user' && p.type === 'tool_result') {
      console.log(`[${p.is_error ? 'ERROR' : 'ok   '}] ${calls.get(p.tool_use_id)?.name ?? '?'} -> ${text(p.content).trim().slice(0, 700)}`);
    }
  }
}
