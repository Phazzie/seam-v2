import { liveBearer } from '../config/verify.ts';
// A probe is a pair of approved, synthetic JSON requests. Never echo response text on errors.
import type { Plan } from '../formats/plan.ts';
import { hash } from '../lib/text.ts';
import { fixtureModule, fixturePath, type Json } from './fixtures.ts';

export type Capture = {
  seam: string; address: string; status: number; path: string; name: string;
  method: 'GET' | 'POST'; body?: string; keys: string[]; bearer: boolean; fault: boolean; mutating: boolean; id: string;
};

function endpoint(address: string): URL {
  const url = URL.parse(address);
  if (!url || url.username || url.password || url.hash ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))) {
    throw new Error('Use HTTPS or local HTTP probe addresses without credentials or fragments.');
  }
  for (const key of url.searchParams.keys()) if (sensitive(key)) throw new Error('Keep credentials out of probe URLs.');
  return url;
}

const sensitive = (key: string) => /secret|token|authorization|cookie|password|apikey|credential|session|email|phone|privatekey/i.test(key.replace(/[^a-z]/gi, ''));

export function captures(plan: Plan): Capture[] {
  const seen = new Set<string>();
  const observable = new Set<string>();
  return plan.seams.flatMap(seam => seam.services.flatMap(service => {
    if (!service.fault || !service.keys?.length) throw new Error(seam.id + ' needs success keys and a deliberate fault case. See docs/SERVICES.md.');
    const base = endpoint(service.address);
    const cases = [service, service.fault];
    return cases.map((item, index): Capture => {
      const url = endpoint(item.address);
      if (url.origin !== base.origin) throw new Error('A fault must use the same service origin.');
      const fault = index === 1;
      const status = item.status ?? 200;
      const keys = item.keys!;
      if (keys.some(key => key === '__proto__' || sensitive(key))) throw new Error('Choose non-sensitive JSON fields.');
      const bearer = service.bearer ?? false;
      const method = item.body === undefined ? 'GET' : 'POST';
      if (method === 'POST' && !service.mutating) throw new Error('POST probes must be marked mutating.');
      if (item.body !== undefined && JSON.stringify(scrub(item.body)) !== JSON.stringify(item.body)) throw new Error('Use synthetic probe inputs without sensitive fields.');
      const body = item.body === undefined ? undefined : JSON.stringify(item.body);
      const id = hash(JSON.stringify([seam.id, url.href, method, body, keys, status, bearer, service.mutating]));
      const key = JSON.stringify([seam.id, url.href, method, body]);
      if (seen.has(key)) throw new Error('Each probe in a seam needs a distinct request.');
      seen.add(key);
      // The live observer sees response metadata, never request bodies. Reject cases
      // it cannot distinguish before making a call or freezing an impossible plan.
      const identity = JSON.stringify([seam.id, url.href, method, status]);
      if (observable.has(identity)) throw new Error('Ambiguous live targets in ' + seam.id +
        '. Use a different URL, method, status or seam for each operation.');
      observable.add(identity);
      const name = (fault ? 'fault_' : 'success_') + id.slice(0, 16);
      return { seam: seam.id, address: url.href, status, keys, bearer, fault, method, body, mutating: service.mutating,
        name, path: fixturePath(seam.id, name), id };
    });
  }));
}

function scrub(value: Json): Json {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, sensitive(key) ? '[redacted]' : scrub(item)]));
  if (typeof value === 'string' && /\b(?:bearer\s+|sk-[a-z0-9_-]{10,})/i.test(value)) return '[redacted]';
  return value;
}

export async function capture(c: Capture): Promise<string> {
  const label = c.seam + (c.fault ? ' fault' : ' success');
  const headers = new Headers();
  if (c.body !== undefined) headers.set('content-type', 'application/json');
  const token = c.bearer ? liveBearer(c.address) : undefined;
  if (token) headers.set('authorization', 'Bearer ' + token);
  const response = await fetch(c.address, { method: c.method, redirect: 'error', signal: AbortSignal.timeout(15000),
    body: c.body, headers })
    .catch(() => { throw new Error(label + ' request failed.'); });
  if (response.status !== c.status) {
    await response.body?.cancel();
    throw new Error(label + ' expected HTTP ' + c.status + ', received ' + response.status + '.');
  }
  const json = await response.json().catch(() => null) as Json;
  if (!json || typeof json !== 'object' || Array.isArray(json) ||
      c.keys.some(key => !Object.hasOwn(json, key) || json[key] === null)) {
    throw new Error(label + ' did not return the required JSON fields.');
  }
  const safe = scrub(Object.fromEntries(c.keys.map(key => [key, json[key]])));
  const body = JSON.stringify(safe);
  if (token && body.includes(token)) throw new Error('The service echoed a credential.');
  return fixtureModule(c.name, body);
}
