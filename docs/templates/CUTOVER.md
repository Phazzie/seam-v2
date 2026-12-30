# Rehearse a guarded rebuild before asking to switch

Before freezing, list `plan/cutover.json` in the plan's config array and put the file at the project root under plan/. Use one line per value, up to 500 characters. Include no credentials, real records or personal addresses. These descriptions appear in the approval summary and local PR draft. Explain why a step is inapplicable when appropriate.

```json
{
  "owner": "Release operator and data steward",
  "schema": "Local v1 entries become v2 entries with stable IDs",
  "accounts": "Match by immutable ID and reject ambiguous matches",
  "backup": "Copy synthetic records and verify counts before changing them",
  "migration": "Copy into a new store and compare ownership and record counts",
  "rollback": "Restore the untouched snapshot and read it with the old reader",
  "newWrites": "Replay the journal by ID once, including writes received during the switch"
}
```

Create `tests/cutover/rollback.test.ts` with a test title starting with the relevant existing promise ID. Exercise the planned code on synthetic data. Force a failure after the first write. Restore, retry and compare ownership, record counts, content and duplicate protection. Simulate an intervening write and verify it survives recovery. For a stateless site, exercise switching back to the previous compatible route and document why no database restore is needed.

In the flip phase run `seam cutover`. Review all assertions, the current build ID, live results and rollback instructions before requesting approval. This only records an offline rehearsal. A successful run never deploys, modifies a live database or proves a production restore.
