---
name: seam-v2
description: Audit a project against its blueprint, skeletons, implementation and tests. Use for Seam V2 rebuilds, architectural drift, missing features or readiness reviews.
---

# Compare the plan to the working app

Start with the owner's intended behavior. Identify the revision, application root, and any legacy source. Use the original plan and examples to distinguish an intentional change from a regression. In a rebuild keep the original and replacement separate.

1. Read `plan/plan.json`, `plan/inventory.md` and the feature list when present. Record each promised result, affected entry point and owner decision to keep, change or retire it. Identify missing inputs before assuming a feature is complete.
2. Compare each promise with its skeleton or locked contract. Check file ownership, exported names, parameter and return types, dependencies, errors and side effects. Use a recorded skeleton or a disposable checkout. Never regenerate skeletons over working code.
3. Follow the call from the entry point through the implementation to storage or external services. Distinguish a real integration from a mock, hard-coded response or unused function. Check the failure and restart paths.
4. Match promises to tests by ID and inspect their assertions. When execution is available in a trusted project, run relevant tests and the build. With an initialized Seam CLI, start with `seam report`. Use `seam check-tests --run` before freeze or `seam ci` for the completed working copy when appropriate. Keep existing review and owner approval steps intact.
5. Report one row per promise with expected behavior, skeleton evidence, implementation path, test result and remaining work. Mark gaps as missing, changed, failing or unverified. Give a short priority order with a reproducible acceptance check for each fix.

If only uploaded files or repository browsing are available, perform a read-only comparison and identify what still needs execution. A visible skill does not establish that the host runs hooks. Do not infer CI, live service success, agent identity or owner approval from source alone. For local setup and limits see `docs/OPENAI.md` in this plugin.
