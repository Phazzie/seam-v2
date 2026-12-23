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
require('node:diagnostics_channel').subscribe('undici:request:headers', ({request, response}) => {
  const index = targets.findIndex(t => t.method === request.method &&
    t.address === request.origin + request.path && t.status === response.statusCode);
  if (index !== -1) require('node:fs').appendFileSync(process.env.SEAM_NETWORK_LOG, index + '\\n');
});
`;

export function networkEnvironment(root: string, targets?: Capture[]): NodeJS.ProcessEnv {
  const setup = join(root, 'network.cjs');
  writeFileSync(setup, targets ? live : offline);
  const env = testEnvironment();
  env.SEAM_MODE = targets ? 'real' : 'mock';
  env.SEAM_NETWORK_LOG = join(root, 'network.log');
  env.NODE_OPTIONS = '--require="' + setup.replace(/\\/g, '/') + '"';
  if (targets) {
    env.SEAM_TARGETS = JSON.stringify(targets.map(({ address, method, status }) => ({ address, method, status })));
    for (const target of targets.filter(t => t.bearer)) {
      env.SEAM_LIVE_BEARER = liveBearer(target.address);
      env.SEAM_LIVE_ORIGIN = new URL(target.address).origin;
    }
  }
  return env;
}
