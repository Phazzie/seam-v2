// The static half of the exam: no skipped tests, no focused tests, and every test actually checks something.
import ts from 'typescript';
import { parseSource } from '../lib/codeprint.ts';

const TEST_NAMES = new Set(['it', 'test']);
const SUITE_NAMES = new Set(['describe', 'suite']);
const SKIPPED = new Set(['skip', 'todo', 'only']);

/** A call named `it` or `test`, including `it.skip` (the name is the object, the skip is separate). */
function testCallee(node: ts.CallExpression): string | null {
  const expr = node.expression;
  if (ts.isIdentifier(expr) && TEST_NAMES.has(expr.text)) return expr.text;
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) && TEST_NAMES.has(expr.expression.text)) return expr.name.text;
  return null;
}

/** `describe.skip` / `describe.only` (and `suite.*`). The modifier is the property name. */
function suiteModifier(node: ts.CallExpression): string | null {
  const expr = node.expression;
  if (!ts.isPropertyAccessExpression(expr) || !SKIPPED.has(expr.name.text)) return null;
  return ts.isIdentifier(expr.expression) && SUITE_NAMES.has(expr.expression.text) ? expr.name.text : null;
}

/** Does this test callback contain an `expect` or `assert` call? A test without one checks nothing. */
function hasAssertion(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(child)) {
      const expr = child.expression;
      const name = ts.isIdentifier(expr) ? expr.text : ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) ? expr.expression.text : '';
      if (name === 'expect' || name === 'assert') found = true;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** What is wrong with this test file. A file that does not parse is one problem, not a pass. */
export function testProblems(path: string, text: string): string[] {
  const sf = parseSource(path, text);
  const problems: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const suite = suiteModifier(node);
      if (suite !== null) problems.push(`${path} uses describe.${suite}`);
      const name = testCallee(node);
      if (name !== null && SKIPPED.has(name)) problems.push(`${path} uses .${name}`);
      if (name !== null && TEST_NAMES.has(name)) {
        const body = node.arguments[1];
        if (body === undefined || !hasAssertion(body)) problems.push(`${path} has a test with no assertion`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return problems;
}
