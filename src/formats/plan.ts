// The plan file: plan/plan.json. It says what will be built, file by file, with the
// steps and promises each file must keep. Frozen at approval; builders never see it whole.
import { posix } from 'node:path';
import { z } from 'zod';
import { PROMISE_ID_PATTERN, SEAM_ID_PATTERN, headerTextProblem } from './header.ts';
import { loadJson, parseWith } from './read.ts';

export const PLAN_PATH = 'plan/plan.json';

/** A line of text that will be copied into a file header, so it must be safe there. */
const headerText = z.string().superRefine((text, ctx) => {
  const problem = headerTextProblem(text);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

// These strings become code. Allow only ordinary app-relative TypeScript paths
// and named types. No free-form statements, aliases, absolute or parent paths.
function modulePath(path: string): boolean {
  return /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.tsx?$/.test(path) &&
    !path.replace(/\.tsx?$/, '').split('/').some(part => /^(?:node_modules|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(part));
}

const TypeImportSchema = z.strictObject({
  from: z.string().refine(path => path.startsWith('contracts/') && path.endsWith('.ts') && modulePath(path),
    'Use a contract such as contracts/session.ts relative to the app.'),
  names: z.array(z.string().regex(/^[A-Z][A-Za-z0-9_]*$/, 'Use an uppercase initial for a named contract type.')).min(1),
});

export const FilePlanSchema = z.strictObject({
  path: z.string().min(1),
  kind: z.enum(['code', 'mock', 'adapter', 'screen', 'config']),
  purpose: headerText,
  inputs: headerText,
  outputs: headerText,
  imports: z.array(z.string()),
  typeImports: z.array(TypeImportSchema).optional(),
  mockBindings: z.array(z.strictObject({
    name: headerText, service: headerText, outcome: z.enum(['success', 'fault']),
    promise: z.string().regex(PROMISE_ID_PATTERN),
  })).min(1).optional(),
  exports: z.array(z.strictObject({ name: z.string().min(1), signature: z.string().min(1) })),
  steps: z.array(headerText).min(3, 'needs at least 3 steps, each one specific and checkable'),
  promises: z.array(
    z.strictObject({
      id: z.string().regex(PROMISE_ID_PATTERN, 'promise ids look like P-pricing-1 (P-, a name, a number)'),
      text: headerText,
    }),
  ),
  estLines: z.number().int().nonnegative(),
}).superRefine((file, ctx) => {
  if (file.mockBindings && file.kind !== 'mock') {
    ctx.addIssue({ code: 'custom', path: ['mockBindings'], message: 'Only mock files can select captured responses.' });
  }
  if (!file.typeImports?.length) return;
  if (!modulePath(file.path) || /^contracts\//i.test(file.path) || file.kind === 'config') {
    ctx.addIssue({ code: 'custom', path: ['path'], message: 'Type imports require an app-relative TypeScript source file.' });
  }
  const seen = new Set(file.exports.map(item => item.name));
  for (const { names } of file.typeImports) for (const name of names) {
    if (seen.has(name)) ctx.addIssue({ code: 'custom', path: ['typeImports'], message: 'Duplicate binding ' + name });
    seen.add(name);
  }
});
export type FilePlan = z.infer<typeof FilePlanSchema>;

const probeFields = {
  address: z.string().min(1),
  keys: z.array(z.string().min(1)).min(1),
  body: z.record(z.string(), z.json()).optional(),
};

const ServiceSchema = z.strictObject({
  ...probeFields, name: z.string(), mutating: z.boolean(), bearer: z.boolean().optional(),
  // Old plans remain readable. A new probe or release requires both cases.
  keys: probeFields.keys.optional(),
  status: z.number().int().min(200).max(299).optional(),
  fault: z.strictObject({ ...probeFields, status: z.number().int().min(400).max(499) }).optional(),
});

export const SeamPlanSchema = z.strictObject({
  id: z.string().regex(SEAM_ID_PATTERN, 'seam ids use lowercase letters, numbers and dashes'),
  name: z.string().min(1),
  services: z.array(ServiceSchema),
  files: z.array(FilePlanSchema),
});
export type SeamPlan = z.infer<typeof SeamPlanSchema>;

const ReviewSchema = z.strictObject({
  tables: z.array(z.strictObject({
    promise: z.string().regex(PROMISE_ID_PATTERN), source: headerText, table: headerText,
    column: z.number().int().nonnegative(), handler: z.string().regex(/^[A-Za-z_$][\w$]*$/),
    expect: z.enum(['true', 'false', 'nonempty-array']),
  })).min(1).optional(),
  version: z.literal(1),
  items: z.array(z.strictObject({
    promise: z.string().regex(PROMISE_ID_PATTERN), source: headerText,
    action: headerText, outcome: headerText, failure: headerText, test: headerText,
  })).min(1),
  exclusions: z.array(z.strictObject({ source: headerText, reason: headerText })),
});

export const PlanSchema = z.strictObject({
  version: z.literal(1),
  appRoot: z.string(),
  seams: z.array(SeamPlanSchema),
  buildOrder: z.array(z.string()),
  config: z.array(z.string()),
  generated: z.array(z.string()),
  packages: z.array(z.string()),
  legacyRoot: z.string().nullable(),
  behaviorReview: ReviewSchema.optional(),
}).superRefine((plan, ctx) => {
  const root = posix.normalize(plan.appRoot.replace(/\\/g, '/')).replace(/\/$/, '');
  for (const seam of plan.seams) for (const file of seam.files) {
    if (file.typeImports?.length && file.path.startsWith(root + '/')) {
      ctx.addIssue({ code: 'custom', message: file.path + ' must be relative to the app when using type imports.' });
    }
  }
});
export type Plan = z.infer<typeof PlanSchema>;

/** Check plan data that is already parsed. Throws a plain-English error if it doesn't fit. */
export function parsePlan(raw: unknown, label = 'the plan'): Plan {
  return parseWith(PlanSchema, raw, label);
}

/** Read `<root>/plan/plan.json`. Null if absent; throws if present but unreadable or invalid. */
export function loadPlan(root: string): Plan | null {
  return loadJson(PlanSchema, root, PLAN_PATH);
}
