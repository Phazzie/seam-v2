// One door for every pipeline command. Each command returns the sentence to print, or throws a
// plain sentence the caller prints and exits on.
import { isPipeCommand } from '../pipeline/commands.ts';
import type { Ctx } from '../types.ts';
import { claimTurn, gradeOffered, offerNext } from './pipebuild.ts';
import { recheck, recordNote, recordVerdict } from './pipegrade.ts';
import { addPackage, commitPaths, designCheck, runCi, writeCutover, writeMocks, writePr } from './pipelate.ts';
import { flipCheck, probeServices } from './service-proof.ts';
import { advancePhase, checkPlan, checkTests, showFreezePage, writeSkeletons } from './pipeplan.ts';
import { vitestRunner } from './pipeexam.ts';

/** Run a pipeline command. `command` is already known to be one of them. */
export async function runPipe(ctx: Ctx, command: string, args: readonly string[]): Promise<string> {
  const word = command.toLowerCase();
  if (!isPipeCommand(word)) throw new Error(`"${command}" is not a seam command.`);
  switch (word) {
    case 'check-plan': return checkPlan(ctx);
    case 'skeleton': return writeSkeletons(ctx);
    case 'advance': return advancePhase(ctx);
    case 'check-tests': return checkTests(ctx, args.includes('--run') ? vitestRunner(ctx) : undefined);
    case 'freeze-page': return showFreezePage(ctx);
    case 'next':
    case 'resume': return offerNext(ctx);
    case 'claim': return claimTurn(ctx, args[0]);
    case 'grade': return gradeOffered(ctx);
    case 'recheck': return recheck(ctx, args[0]);
    case 'note': return recordNote(ctx, args[0], args.slice(1));
    case 'verdict': return recordVerdict(ctx, args[0], args.slice(1));
    case 'probe': return probeServices(ctx, args);
    case 'mocks': return writeMocks(ctx);
    case 'flip-check': return flipCheck(ctx, args);
    case 'design-check': return designCheck(ctx, args);
    case 'cutover': return writeCutover(ctx);
    case 'ci': return runCi(ctx);
    case 'add': return addPackage(ctx, args[0]);
    case 'commit': return commitPaths(ctx, args);
    case 'pr': return writePr(ctx);
    default: return word;
  }
}
