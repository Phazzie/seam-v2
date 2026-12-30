import { expect, test } from 'vitest';
import { historyEnvironment } from '../../src/config/cli.ts';

test('history uses local git without inheriting repository overrides or credentials',()=>{
  const env = historyEnvironment({Path:'bin',SystemRoot:'win',GIT_DIR:'elsewhere',GIT_WORK_TREE:'other',TOKEN:'private'});
  expect(env).toEqual({Path:'bin',SystemRoot:'win',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_NOSYSTEM:'1'});
});
