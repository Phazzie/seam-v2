export function pluginRootOf(hookFile: string): string;
export function dataDirAbove(start: string): string | null;
export function dirsIn(raw: string, env?: NodeJS.ProcessEnv): string[];
export function guardEnv(raw: string, pluginRoot: string, baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
