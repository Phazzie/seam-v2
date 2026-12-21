// The seam commands the later stages add. The guard's command list and the CLI both read this,
// so a command cannot be runnable in one place and refused in the other.

/** Commands the main AI may run. The owner's window commands (approve, edit, repair) stay off this list. */
export const PIPE_COMMANDS = [
  'check-plan', 'skeleton', 'advance', 'check-tests', 'freeze-page',
  'next', 'claim', 'grade', 'recheck', 'note', 'verdict', 'resume',
  'probe', 'mocks', 'flip-check', 'design-check', 'cutover', 'ci', 'add', 'commit', 'pr',
] as const;

export type PipeCommand = (typeof PIPE_COMMANDS)[number];

/** Is `word` one of the pipeline commands, in any letter case? */
export const isPipeCommand = (word: string): word is PipeCommand =>
  (PIPE_COMMANDS as readonly string[]).includes(word.toLowerCase());
