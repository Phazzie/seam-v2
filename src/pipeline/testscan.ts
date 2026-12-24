// The static half of the exam: no skipped tests, no focused tests, and every test actually checks something.
import ts from 'typescript';
import { parseProblem, parseSource } from '../lib/codeprint.ts';

const TEST_NAMES = new Set(['it', 'test']);
const SUITE_NAMES = new Set(['describe', 'suite']);
const SKIPPED = new Set(['skip', 'todo', 'only']);

/** In test.each(rows)(title, fn) the outer call registers the test. The table alone registers nothing. */
function registrationTarget(node: ts.CallExpression): ts.Expression {
  const expr = node.expression;
  const factory = ts.isCallExpression(expr) ? expr.expression : ts.isTaggedTemplateExpression(expr) ? expr.tag : null;
  if (factory && ts.isPropertyAccessExpression(factory) && factory.name.text === 'each') return factory.expression;
  return expr;
}

/** A call named `it` or `test`, including `it.skip` (the name is the object, the skip is separate). */
function testCallee(expr: ts.Expression): string | null {
  if (ts.isIdentifier(expr) && TEST_NAMES.has(expr.text)) return expr.text;
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) && TEST_NAMES.has(expr.expression.text)) return expr.name.text;
  return null;
}

/** `describe.skip` / `describe.only` (and `suite.*`). The modifier is the property name. */
function suiteModifier(expr: ts.Expression): string | null {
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

/** Discover titles and check their callbacks in the same traversal so both use the same registration rules. */
export function scanTests(path: string, text: string): { titles: string[]; problems: string[] } {
  const sf = parseSource(path, text);
  const broken = parseProblem(sf);
  if (broken) return { titles: [], problems: [path + ': ' + broken] };
  const titles: string[] = [];
  const problems: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const target = registrationTarget(node);
      const suite = suiteModifier(target);
      if (suite !== null) problems.push(`${path} uses describe.${suite}`);
      const name = testCallee(target);
      if (name !== null && SKIPPED.has(name)) problems.push(`${path} uses .${name}`);
      if (name !== null && TEST_NAMES.has(name)) {
        const [title, second, third] = node.arguments;
        const body = second && ts.isObjectLiteralExpression(second) ? third : second;
        if (body === undefined || !hasAssertion(body)) problems.push(`${path} has a test with no assertion`);
        else if (title && ts.isStringLiteralLike(title)) titles.push(title.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { titles, problems };
}

export function testProblems(path: string, text: string): string[] {
  return scanTests(path, text).problems;
}
