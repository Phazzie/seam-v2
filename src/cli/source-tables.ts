// Inspect reference data with the parser only. No import, evaluation or execution of the old app.
import ts from 'typescript';
import { join, posix, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import type { Plan } from '../formats/plan.ts';
import { loadEnv } from '../formats/env.ts';
import { effectiveLegacyRoot } from '../lib/roots.ts';
import { normalize } from '../lib/text.ts';
import { parseProblem, parseSource } from '../lib/codeprint.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { buildable } from '../pipeline/planfiles.ts';
import { surveyedSources } from './inventory.ts';
import { readText } from './pipeio.ts';

const TABLE_PATH = 'tests/seam-tables.test.ts';
type Project = {root: string; appRoot: string; plan: Plan | null};
const supported = /\.[cm]?[jt]sx?$/i;

// When the reference is the repository root only the replacement tree is writable.
export function tablePath({root,appRoot,plan}: Project) {
  const legacy = effectiveLegacyRoot(plan,loadEnv(root));
  return legacy && resolve(root,legacy) === resolve(root) ? placePlanPath(root,appRoot,TABLE_PATH) : TABLE_PATH;
}

function unwrap(value: ts.Expression): ts.Expression {
  while (ts.isAsExpression(value) || ts.isSatisfiesExpression(value) || ts.isParenthesizedExpression(value)) {
    value = value.expression;
  }
  return value;
}

function arrays(root: string, path: string) {
  const tree = parseSource(path, readFileSync(join(root,path),'utf8'));
  if (parseProblem(tree)) return [];
  return tree.statements.flatMap(statement => {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) return [];
    return statement.declarationList.declarations.flatMap(decl => {
      if (!decl.initializer || !ts.isIdentifier(decl.name)) return [];
      const init = unwrap(decl.initializer);
      if (!ts.isArrayLiteralExpression(init) || !init.elements.length) return [];
      return [{ table: decl.name.text, rows: init.elements.map(element => {
        const value = unwrap(element);
        return ts.isArrayLiteralExpression(value) ? [...value.elements] : [value];
      }) }];
    });
  });
}

function strings(rows: ts.Expression[][], column: number) {
  const values: string[] = [];
  for (const row of rows) {
    const item = row[column] && unwrap(row[column]);
    if (!item || !ts.isStringLiteralLike(item) || row.slice(0,column).some(ts.isSpreadElement)) return null;
    values.push(item.text);
  }
  return values;
}

/** Candidate counts are safe to review without printing private examples. */
export function discoverTables(root: string, sources = surveyedSources(root)) {
  return sources.filter(path=>supported.test(path)).flatMap(source =>
    arrays(root,source).flatMap(({table,rows})=>{
      const columns = rows[0].map((_,i)=>i).filter(i=>strings(rows,i));
      return columns.length ? [{source,table,rows:rows.length,columns}] : [];
    }));
}

export function selectedTables({root,appRoot,plan}: Project) {
  if (!plan?.behaviorReview?.tables) return [];
  const legacy = effectiveLegacyRoot(plan,loadEnv(root));
  if (!legacy) throw new Error('Table cases require a reference.');
  const base = resolve(root,legacy);
  const sources = new Set(surveyedSources(base,appRoot));
  const selected = new Set<string>();
  return plan.behaviorReview.tables.map(binding=>{
    const {source,table,column,promise,handler} = binding;
    const key = JSON.stringify([source,table,column,promise,handler]);
    if (selected.has(key)) throw new Error('Duplicate table selection for '+promise);
    selected.add(key);
    if (!sources.has(source) || !supported.test(source)) throw new Error('Select a surveyed JS or TS table for '+promise);
    const matches = arrays(base,source).filter(t=>t.table === table);
    const values = matches.length === 1 && strings(matches[0].rows,column);
    if (!values) throw new Error('Expected one table with a literal string in every selected row for '+promise);
    const owner = buildable(plan).find(({file})=>file.promises.some(p=>p.id===promise));
    if (!owner?.file.exports.some(e=>e.name===handler)) throw new Error('Unknown table handler for '+promise);
    const path = placePlanPath(root,appRoot,owner.file.path);
    return {...binding,path,values};
  });
}

export function tableChecks(ctx: Project) {
  return describe(selectedTables(ctx));
}

function describe(tables: ReturnType<typeof selectedTables>) {
  return tables.map(({values,...binding})=>({...binding,rows:values.length}));
}

export function tableTests(ctx: Project): string {
  return render(selectedTables(ctx),tablePath(ctx));
}

function render(tables: ReturnType<typeof selectedTables>, destination: string): string {
  const lines = ["import { expect, test } from 'vitest';"];
  const cases: string[] = [];
  tables.forEach(({handler,path,promise,values,expect},i)=>{
    const spec = posix.relative(posix.dirname(destination),path).replace(supported,'');
    const target = spec.startsWith('.') ? spec : './'+spec;
    lines.push(`import { ${handler} as subject${i} } from ${JSON.stringify(target)};`);
    values.forEach((input,j)=>{
      const title = promise+' table '+(i+1)+' row '+(j+1);
      const assertion = expect === 'nonempty-array' ? 'Array.isArray(value) && value.length > 0' : 'value === '+expect;
      cases.push(`test('${title}', async () => {\n  const value = await subject${i}(${JSON.stringify(input)});\n  expect(${assertion}).toBe(true);\n});`);
    });
  });
  if (!cases.length) throw new Error('Select behaviorReview.tables before generating tests.');
  return [...lines,'',...cases].join('\n')+'\n';
}

export function requireTableTests(ctx: Project) {
  const tables = selectedTables(ctx);
  if (!tables.length) return [];
  const destination = tablePath(ctx);
  const current = readText(ctx.root,destination);
  if (!current || normalize(current) !== normalize(render(tables,destination))) {
    throw new Error('Missing or changed '+destination+'. Review the source table and regenerate before freezing.');
  }
  return describe(tables);
}
