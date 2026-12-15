// The words each role is handed. They are produced by the script, from the plan, so the model
// does not write its own instructions. A builder sees promises, never tests.
import type { FilePlan } from '../formats/plan.ts';

/** A short token the main session quotes back, so a start can be tied to a `seam next`. */
export function makeToken(random: () => number = Math.random): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 8 }, () => alphabet[Math.floor(random() * alphabet.length)]).join('');
}

/** What the builder is told. `note` is the previous try's failure, when there was one. */
export function builderPrompt(file: FilePlan, path: string, note: string): string {
  const promises = file.promises.map((promise) => `  ${promise.id}: ${promise.text}`).join('\n');
  const lines = [
    `Fill in ${path} and nothing else.`,
    `Purpose: ${file.purpose}`,
    'Make these sentences true. Do not look for the tests; you will not be shown them.',
    promises,
    'Write the code under the step markers that are already in the file. Leave the header, the signatures and the step lines as they are.',
    'If you are stuck, say which step and which promise, and what you tried. That is a good result.',
  ];
  if (note) lines.push(`The last try failed: ${note}`);
  return lines.join('\n');
}

/** What the describer is told. `review` is the comment-stripped copy. `path` is the file the note is about. */
export function describerPrompt(path: string, review: string): string {
  return [
    `Read ${review} and say what it does, in a few sentences. The comments have already been removed.`,
    'You have not seen the plan. Do not guess what it was supposed to do. Say only what the code does.',
    `When you answer, you are describing ${path}.`,
  ].join('\n');
}

/** What the checker is told: the plan's promises, the describer's account, and the file. */
export function checkerPrompt(path: string, file: FilePlan, account: string): string {
  const steps = file.steps.map((step, index) => `  ${index + 1}. ${step}`).join('\n');
  return [
    `Compare ${path} with its plan. The describer, who did not see the plan, said:`,
    account,
    'The steps:',
    steps,
    'The promises:',
    file.promises.map((promise) => `  ${promise.id}: ${promise.text}`).join('\n'),
    'Reply with one line: PASS and a line number for every step (1:12 2:18 3:24), or FAIL and the promise that the code does not keep.',
  ].join('\n');
}
