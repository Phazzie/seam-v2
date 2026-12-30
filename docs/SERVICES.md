# Verifying a rebuild

Start with a clean replacement directory alongside the existing application. Pass both to
`seam init --legacy original --app-root replacement`. Preserve the original through acceptance.

In a rebuild, use bullets in `plan/inventory.md` with exact paths relative to the original tree.
Document one behavior per line. Link every bullet in both that file and `plan/FEATURES.md` to
a promise on a buildable file, inline or through `plan/trace.json`. For example:

    - src/services/Sync.ts delivers a change to the other participant P-sync-1

Seam checks the inventory before feature approval and checks the links at planning,
freeze and release. Detection includes common Next and SvelteKit routes, React entry
points, phase components, state and service files, named React Context and Provider modules,
and API handlers. Next middleware and proxy files beside their app or pages router and nested
API routes under apps, packages, sites and services are included. Use exact forward-slash paths. Inspect other
frameworks, hidden flows, infrastructure and data migrations manually. A path match
does not establish behavioral equivalence. Review the mapping with the owner.

## Probe the actual interface

Use synthetic data on a test service you control. Each entry in a seam's `services`
must provide a successful case and a distinct deliberate client error on the same origin.
Within one seam, every method, URL and expected status combination must be unique.
Separate operations into different seams if they differ only by JSON body.
The old address-only format still parses. Complete it before recording new evidence.
Old frozen projects need an owner-reviewed plan change and fresh evidence.

```json
{
  "name": "catalog",
  "address": "https://sandbox.example.test/items/known",
  "mutating": false,
  "status": 200,
  "keys": ["price"],
  "fault": {
    "address": "https://sandbox.example.test/items/missing",
    "status": 404,
    "keys": ["error"]
  }
}
```

1. In the probe phase run `seam probe`. HTTPS is required except on loopback. There are no redirects.
   Each response must match its status and contain all selected, non-null top-level
   JSON fields. Contract tests must still check types, semantics and downstream behavior.
   The run record stores times, status codes and hashes. Only selected fields become
   fixtures. Common sensitive keys are masked recursively. Never use private data, real
   user records, credentials in URLs or secrets in bodies. Review nested and free-text
   fields before committing. Redaction cannot identify every kind of personal information.
2. A JSON object in `body` on either case selects POST for that case. Mark the service
   `mutating: true` and use `--mutating` in the owner's terminal. Use only isolated,
   reversible test operations. For bearer authentication add `bearer: true`, set
   `SEAM_LIVE_ORIGIN` to the exact HTTPS origin and `SEAM_LIVE_BEARER` to a limited
   test token in the owner environment. Use `--auth` in that terminal. The same flags
   apply to live checks. One authenticated origin per run is supported.
3. In the tests phase write mock promise tests and `tests/real/<seam-id>.test.ts`
   before freezing. Mock grading, controls and `seam ci` block ordinary Node socket,
   fetch and WebSocket requests, including errors swallowed by the test. This guard
   covers Seam's runner. It does not sandbox untrusted code or a separate npm command.
4. Finish and review every file. Run `seam ci`, then `seam flip-check --real`.
   This explicitly runs trusted project tests in real mode. They should exercise the
   adapter via Node's native fetch for both cases and assert exact application outcomes.
   Use a direct call to Node's global `fetch` with the same endpoint, method and
   status as the probe. Each service seam runs separately. Empty, skipped, missing,
   unexpected or failing suites and missing observed HTTP responses block approval.
   Seam checks both Undici's headers event and the required non-null JSON fields
   on a decoded copy of each matching response. A malformed reply fails even if
   another call succeeded. The observer waits for the JSON before returning the
   original response to the test. Use small, finite responses. It records no body
   data and cannot establish which line initiated the call or validate its request
   body, field types or business meaning. Other transports need instrumentation
   before they can pass. Use test credentials only. A real test can access the network.
5. Request flips and let the owner decide. After switching, repeat reviews on changed
   files, run `seam ci` and `seam flip-check --real` again, then `seam cutover`
   and request cutover. Proof expires after one hour and binds to the phase, lock and
   fingerprinted project inputs. Include dependency locks and runner config in the
   plan. Approval checks again. A failed live rerun clears the prior result.
   Earlier header-only proofs require a fresh `seam flip-check --real` after upgrading.

A project with no external services can skip the live commands. Audit that declaration
against the original application's dependencies. A green offline CI run by itself
does not certify service availability or a production deployment.

## Generate a mock from specific responses

For automatic generation add a `mockBindings` array to the mock file entry. Each exported function needs exactly one binding. Name an existing service in the same seam, a success or fault capture and the promise whose test checks that result. For example, a file with two exports might contain the following property.

```text
"mockBindings": [
  {"name":"price","service":"catalog","outcome":"success","promise":"P-pricing-1"},
  {"name":"missingTax","service":"tax","outcome":"fault","promise":"P-pricing-2"}
]
```

Provide explicit TypeScript return contracts for the saved JSON. After probing and freezing, run `seam mocks` with the original skeletons and failing tests in place. The command checks captured file digests, compiles proposed mocks and runs offline tests in disposable copies. Each linked test must detect removing that export’s return value. Assert the expected fields and values as well. Generation skips edited files. Review, normal grading and real service testing remain necessary.

The generator supports direct fixture returns. Write a custom implementation for transformations, asynchronous behavior and request-dependent responses. Older plans without bindings remain readable. Automatic generation requires explicit bindings even for one service. Keep synthetic failures separate from real captures.
