// A line can serve several steps, but it must contain implementation code in a planned
// function. The checker still has to judge what that code means.
import ts from 'typescript';
import { parseSource } from '../lib/codeprint.ts';
import type { FilePlan } from '../formats/plan.ts';
import type { Verdict } from './verdict.ts';

export function checkCitations(file: FilePlan, text: string, verdict: Verdict): void {
  if (!verdict.pass) return;
  const source = parseSource(file.path, text);
  const lines = new Set<number>();
  function collect(n: ts.Node): void {
    if (n.getChildCount(source) > 0) {
      for (const child of n.getChildren(source)) collect(child);
    } else if (!(n.kind >= ts.SyntaxKind.FirstPunctuation && n.kind <= ts.SyntaxKind.LastPunctuation) && n.getWidth(source) > 0) {
      lines.add(source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1);
    }
  }
  for (const node of source.statements) {
    if (!ts.isFunctionDeclaration(node) || !node.name || !node.body) continue;
    if (file.exports.some(exp => exp.name === node.name?.text)) node.body.statements.forEach(collect);
  }
  if (verdict.cites.length !== file.steps.length) throw new Error('Cite each planned step exactly once.');
  for (const { step, line } of verdict.cites) {
    if (!lines.has(line)) throw new Error('Step ' + step + ' needs implementation code. Check line ' + line + '.');
  }
}
