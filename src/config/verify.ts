// Only forward OS settings the local Node and Vitest processes need.
export function testEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { CI: 'true' };
  for (const key of ['PATH', 'HOME', 'USERPROFILE', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LOCALAPPDATA', 'APPDATA', 'PATHEXT', 'ComSpec']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}
