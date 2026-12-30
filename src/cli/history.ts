// Compare committed snapshots without checking out old code or trusting commit authors or timestamps.
import { execFileSync } from 'node:child_process';
import { hashFile } from '../lib/text.ts';

type Snapshot = Record<string,string>;

export function history(root: string, earlier: string, baseline: Snapshot, current: Snapshot, paths: string[]) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(earlier)) throw new Error('Supply a full baseline commit ID.');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
  function git(...args: string[]) {
    try {
      return execFileSync('git',['--no-pager','--no-replace-objects','--literal-pathspecs',...args],{
        cwd:root, env:{...env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'},
        maxBuffer:16*1024*1024, timeout:10000, stdio:['ignore','pipe','pipe'],
      });
    } catch {
      throw new Error('History unavailable. Use a full local repository and an ancestor commit.');
    }
  }
  const line = (...args:string[])=>git(...args).toString().trim();
  if (line('rev-parse','--show-prefix') || line('rev-parse','--is-shallow-repository') !== 'false') {
    throw new Error('Use the root of a full Git checkout.');
  }
  const head = line('rev-parse','--verify','HEAD');
  if (earlier === head || line('rev-parse','--verify',earlier+'^{commit}') !== earlier) {
    throw new Error('Use a distinct earlier commit for the baseline.');
  }
  git('merge-base','--is-ancestor',earlier,head);
  const cache = new Map<string,string>();
  function mismatch(commit:string, expected:Snapshot) {
    const blobs = new Map<string,string>();
    for (const entry of git('ls-tree','-rz',commit).toString().split('\0')) {
      const match = /^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/s.exec(entry);
      if (match) blobs.set(match[2],match[1]);
    }
    return Object.keys(expected).filter(key=>{
      const id = blobs.get(key);
      if (!id) return true;
      if (!cache.has(id)) cache.set(id,hashFile(git('cat-file','blob',id)));
      return cache.get(id) !== expected[key];
    });
  }
  const baselineMismatch = mismatch(earlier,baseline);
  const headMismatch = mismatch(head,current);
  const preexisting = paths.filter(path=>line('rev-list','--full-history','--max-count=1',earlier+'^@','--',path));
  return {
    earlier, head, baselineMismatch, headMismatch, preexisting,
    snapshotsMatch: !baselineMismatch.length && !headMismatch.length,
    independentReview:false, testExecutionProven:false,
    limits:'Checks tracked inputs against two commits. Prior paths require review. Cannot prove writing order, independent identity or test execution.',
  };
}
