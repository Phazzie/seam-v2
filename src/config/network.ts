// Installed in Node and its Vitest workers before project code. A guard against
// accidental I/O in trusted tests, not isolation from malicious processes.
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import type { Capture } from '../pipeline/captures.ts';
import { liveBearer, testEnvironment } from './verify.ts';

const offline = `
const net = require('node:net');
const deny = () => {
  require('node:fs').appendFileSync(process.env.SEAM_NETWORK_LOG, 'blocked\\n');
  throw new Error('Seam blocked a network request in mock mode.');
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  // Only an explicit local IPC path can pass. A numeric string denotes a TCP port.
  const pipe = typeof first === 'string' ? first : first?.path;
  if (typeof pipe === 'string' && Number.isNaN(Number(pipe)) && first?.port === undefined) {
    return connect.apply(this, args);
  }
  return deny();
};
globalThis.fetch = deny;
globalThis.WebSocket = class { constructor() { deny(); } };
require('node:dgram').Socket.prototype.send = deny;
`;

const live = `
const targets = JSON.parse(process.env.SEAM_TARGETS);
const match = (method, address, status) => targets.findIndex(t =>
  t.method === method && t.address === address && t.status === status);
const record = (index, outcome) =>
  require('node:fs').appendFileSync(process.env.SEAM_NETWORK_LOG, outcome + ':' + index + '\\n');
require('node:diagnostics_channel').subscribe('undici:request:headers', ({request, response}) => {
  const index = match(request.method, request.origin + request.path, response.statusCode);
  if (index !== -1) record(index, 'headers');
});
// A status alone cannot establish that the service still returns the probed fields.
// Read a decoded clone before resolving fetch so the caller keeps the original body
// and a status-only assertion cannot finish before the check. Never log body data.
const nativeFetch = globalThis.fetch;
globalThis.fetch = async function(input, init) {
  const response = await nativeFetch(input, init);
  const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase();
  const index = match(method, response.url, response.status);
  if (index !== -1 && !response.redirected) {
    const json = await response.clone().json().catch(() => null);
    const valid = json !== null && typeof json === 'object' && !Array.isArray(json) &&
      targets[index].keys.every(key => Object.hasOwn(json, key) && json[key] !== null);
    record(index, valid ? 'valid' : 'invalid');
  }
  return response;
};
`;

export function networkEnvironment(root: string, targets?: Capture[]): NodeJS.ProcessEnv {
  const setup = join(root, 'network.cjs');
  writeFileSync(setup, targets ? live : offline);
  const env = testEnvironment();
  env.SEAM_MODE = targets ? 'real' : 'mock';
  env.SEAM_NETWORK_LOG = join(root, 'network.log');
  env.NODE_OPTIONS = '--require="' + setup.replace(/\\/g, '/') + '"';
  if (targets) {
    env.SEAM_TARGETS = JSON.stringify(targets.map(({ address, method, status, keys }) => ({ address, method, status, keys })));
    for (const target of targets.filter(t => t.bearer)) {
      env.SEAM_LIVE_BEARER = liveBearer(target.address);
      env.SEAM_LIVE_ORIGIN = new URL(target.address).origin;
    }
  }
  return env;
}
