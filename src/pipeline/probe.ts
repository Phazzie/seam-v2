// The probe calls only addresses the plan already lists, and it does not make a call that changes
// something unless the caller has explicitly allowed that address.
import type { Plan } from '../formats/plan.ts';

/** One outside service the plan named. */
export interface ServiceCall {
  seam: string;
  name: string;
  address: string;
  mutating: boolean;
}

/** What a probe did with one address. */
export type ProbeOutcome =
  | { address: string; called: true; status: number; body: string }
  | { address: string; called: false; reason: string };

/** The smallest fetch the probe needs. Passed in so a test never touches the network. */
export interface ProbeFetch {
  (address: string): Promise<{ status: number; body: string }>;
}

/** Every service the plan lists, in seam order. */
export function servicesOf(plan: Plan): ServiceCall[] {
  return plan.seams.flatMap((seam) => seam.services.map((service) => ({
    seam: seam.id, name: service.name, address: service.address, mutating: service.mutating,
  })));
}

/**
 * Call `services`, but only when the address is on `allowed`. A mutating call is skipped unless its
 * address is also in `allowMutating`. An address that is not on the list is not called.
 */
export async function runProbe(
  services: readonly ServiceCall[],
  allowed: ReadonlySet<string>,
  allowMutating: ReadonlySet<string>,
  fetchImpl: ProbeFetch,
): Promise<ProbeOutcome[]> {
  const outcomes: ProbeOutcome[] = [];
  for (const service of services) {
    if (!allowed.has(service.address)) {
      outcomes.push({ address: service.address, called: false, reason: 'not on the approved list' });
      continue;
    }
    if (service.mutating && !allowMutating.has(service.address)) {
      outcomes.push({ address: service.address, called: false, reason: 'this call changes something, so it waits for the owner' });
      continue;
    }
    const response = await fetchImpl(service.address);
    outcomes.push({ address: service.address, called: true, status: response.status, body: response.body });
  }
  return outcomes;
}
