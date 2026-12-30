import { guidedProgress } from './guided-progress.ts';
import { history } from './history.ts';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { hash, hashFile, normalize } from '../lib/text.ts';
import { contractIssues } from './contract-issues.ts';
import { previewInputs } from './draft.ts';
import { surveyedSources } from './inventory.ts';
import { checkGuided } from './guided-check.ts';
import { createGuided, guidedFiles, guidedRoot, validateInputs } from './guided-files.ts';
import { checkTypes } from './guided-types.ts';
import { fingerprintsOf } from './pending.ts';
import { readText } from './pipeio.ts';
import { coverageProblems } from './promises.ts';

const evidence = {
  mode: 'guided', guarded: false, ownerApproval: false, independentReview: false,
  liveServicesVerified: false, readyForCutover: false,
};

function inputs(root: string) {
  const { draft, plan } = previewInputs(root);
  const files = guidedFiles(root, plan);
  return { draft, plan, files };
}

/** A caller keeps the baseline ID outside the writable project. This comparison is not an owner lock. */
function snapshot(root: string, { plan, files, draft }: ReturnType<typeof inputs>) {
  validateInputs(root, plan);
  const current = fingerprintsOf(root, plan);
  if (plan.legacyRoot) {
    const legacy = join(root, plan.legacyRoot);
    for (const path of surveyedSources(legacy)) current['legacy/' + path] = hashFile(readFileSync(join(legacy, path)));
  }
  const baseline = { ...current };
  const unfinished: string[] = [];
  for (const { key, text } of files) {
    const actual = readText(root, key);
    if (actual === null || !current[key]) throw new Error('Missing planned source ' + key);
    if (normalize(actual) === normalize(text)) unfinished.push(key);
    baseline[key] = hash(text);
  }
  return {
    baseline, current,
    baselineId: hash(JSON.stringify([draft.draftId, baseline])),
    revision: hash(JSON.stringify(current)),
    unfinished,
  };
}

const usage = 'Use guided scaffold <draftId>, guided baseline <draftId>, guided status <baselineId>, guided verify <baselineId> or guided history <baselineId> <commit>.';

export function guided(cwd: string, args: string[]) {
  const [action, expected, commit] = args;
  if (args.length !== (action === 'history' ? 3 : 2) || !['history', 'scaffold', 'baseline', 'status', 'verify'].includes(action) || !/^[a-f0-9]{64}$/.test(expected)) {
    throw new Error(usage);
  }
  const root = guidedRoot(cwd);
  const project = inputs(root);
  const { draft, plan, files } = project;
  const { draftId, services, buildOrder, sourceCoverage, behaviorReview, tableChecks } = draft;
  if (action !== 'history' && action !== 'verify' && action !== 'status' && draftId !== expected) throw new Error('Draft changed. Review a fresh preview first.');
  if (action === 'scaffold') {
    createGuided(root, files);
    return { ...evidence, draftId, tableChecks, buildOrder, created: files.map(f => f.key),
      next: 'Write tests and contracts before implementation. Run guided baseline with this draft ID.' };
  }
  const { baseline, current, ...before } = snapshot(root, project);
  if (action === 'baseline') {
    if (before.unfinished.length !== files.length) throw new Error('Baseline requires the original unmodified skeletons.');
    const appRoot = join(root, plan.appRoot);
    const issues = [...contractIssues(root, appRoot), ...coverageProblems({ root, appRoot, plan })];
    if (issues.length) throw new Error(issues.join('\n'));
    const testTypesChecked = checkTypes(root, plan, 'baseline');
    return { ...evidence, draftId, tableChecks, baselineId: before.baselineId, testTypesChecked, buildOrder, services, sourceCoverage, behaviorReview,
      next: 'Save this baseline ID outside the project. Implement the planned bodies, then run guided verify with that ID.' };
  }
  if (before.baselineId !== expected) throw new Error('Baseline mismatch. Check the reference, plan, tests, contracts, fixtures and configuration.');
  if (action === 'history') {
    if (before.unfinished.length) throw new Error('Complete the skeletons before comparing history.');
    return { ...evidence, baselineId: expected, ...history(root,commit,baseline,current,files.map(f=>f.key)) };
  }
  if (action === 'status') {
    const requirements = guidedProgress(plan, files, before.unfinished, sourceCoverage);
    return { ...evidence, draftId, tableChecks, ...before, requirements, services, behaviorReview,
      next: before.unfinished.length ? 'Continue in build order. Changed files still need verification.'
        : 'Run guided verify with the original baseline ID. Changed files can still be incomplete.' };
  }
  if (before.unfinished.length) throw new Error('Unfinished skeletons: ' + before.unfinished.join(', '));
  const testTypesChecked = checkTypes(root, plan);
  const { passed, comparison } = checkGuided(root, plan);
  const after = snapshot(root, inputs(guidedRoot(root)));
  if (after.baselineId !== before.baselineId || after.revision !== before.revision) {
    throw new Error('Inputs changed during verification. Discard these results.');
  }
  return { ...evidence, draftId, tableChecks, baselineId: expected, revision: before.revision, services, passed, comparison, sourceCoverage, behaviorReview,
    requirements: guidedProgress(plan, files, before.unfinished, sourceCoverage, comparison),
    testTypesChecked,
    typeChecked: files.map(f => f.key).filter(path => /\.(?:[cm]?ts|tsx)$/i.test(path)),
    controls: 'Per-file throwing and empty implementations rejected by offline tests.',
    next: 'Run the full app type check, build and user journeys. Real integrations, approvals and independent review remain separate.' };
}
