// Only forward OS settings the local Node and Vitest processes need.
export function testEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { CI: 'true' };
  for (const key of ['PATH', 'HOME', 'USERPROFILE', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LOCALAPPDATA', 'APPDATA', 'PATHEXT', 'ComSpec']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

/** Only the explicitly selected HTTPS origin may receive a test token. */
export function liveBearer(address: string): string {
  const url = new URL(address);
  const token = process.env.SEAM_LIVE_BEARER;
  if (!token || url.protocol !== 'https:' || url.origin !== process.env.SEAM_LIVE_ORIGIN) {
    throw new Error('Authenticated probes need an exact HTTPS SEAM_LIVE_ORIGIN and SEAM_LIVE_BEARER.');
  }
  return token;
}
