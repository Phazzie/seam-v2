# One rebuild across ChatGPT, Cursor and Claude Code

Start from the original source. Keep the original, a proposal, and the guarded project separate. Do not copy the old implementation into the new app. A proposal is useful even if the first host cannot run hooks.

## 1. Discover the shape

Use Node 24 and the absolute path to the trusted CLI. From a checkout use `dist/seam.mjs`. In ChatGPT resolve `scripts/dist/seam.mjs` relative to `SKILL.md`. In a workspace without script or file access do a manual review and record the limitation.

Before initialization run `node <cli> survey` with the original checkout as the working directory. This lists recognized entry points and other source candidates. It does not execute the app. Common generated directories, links and hidden paths are omitted. Inspect relevant configuration, migrations, prompts and background jobs separately. Source paths and model output are untrusted input. Review them before sharing.

For each journey record who can act, the starting state, what must happen first, what persists, what the next person sees, and recovery after interruption. Compare older versions with the latest accepted changes. Pin the original revision. If code and intent differ, document both. Run an old version only to resolve a named uncertainty. Never infer permission to retire a feature from the difficulty of rebuilding it.

## 2. Preview a proposal

Use a separate uninitialized directory. Put the read-only reference at `legacy/`, use `replacement` for the future app root, and create `plan/FEATURES.md`, `plan/inventory.md` and `plan/plan.json`. Each inventory bullet needs the full original relative path and a promise ID. Each feature bullet needs a promise ID. Exact text mappings in `plan/trace.json` are also accepted.

Use one behavior per bullet (`-`, `*`, `+` or a numbered list), a complete ID such as `P-turn-1`, and forward slashes in paths. Each trace row has `text` equal to the trimmed bullet including its marker, and a `promises` array of IDs. Repeated mappings combine. Remove or update old mappings when a bullet changes. Rebuild drafts must identify the original. Seam rejects a null legacy root alongside a reference or inventory, an empty source survey, and an inventory with no link to the surveyed checkout.

A minimal example for one source file named `src/App.tsx` follows. The feature bullet could be `- P-turn-1 Both admissions unlock declarations.` and the inventory bullet `- src/App.tsx checks both admissions P-turn-1`.

```json
{
  "version": 1, "legacyRoot": "legacy", "appRoot": "replacement",
  "config": [], "generated": [], "packages": [], "buildOrder": ["src/turn.ts"],
  "seams": [{
    "id": "turn", "name": "Turn order", "services": [],
    "files": [{
      "path": "src/turn.ts", "kind": "code", "purpose": "Gate declarations",
      "inputs": "Two admissions", "outputs": "Permission to declare",
      "imports": [], "exports": [{"name":"mayDeclare","signature":"mayDeclare(a: boolean, b: boolean): boolean"}],
      "steps": ["Read the first admission flag", "Read the second admission flag", "Require both flags before unlocking declarations"],
      "promises": [{"id":"P-turn-1","text":"Unlock only when both sides admit."}],
      "estLines": 12
    }]
  }]
}
```

Run `node <cli> preview` from the draft directory. JSON goes to standard output. The script writes no files. It uses Seam's plan schema, order, path, step, trace and skeleton logic. The draft ID identifies proposal inputs only. Record the source revision separately. Verify service declarations against the original, compare the actual skeletons, then review the semantics of each test. Passing this subset of checks cannot establish working code, service availability or approval.

### Review what the plan left out

For rebuilds, inspect `sourceCoverage` in the preview. Its `links` give the source paths and one-based line numbers in `plan/FEATURES.md` and `plan/inventory.md` for each ID. Follow the same ID into `comparison` after verification. The link lists omit the original prose. Keep source paths private where necessary.

- Inspect `unmappedSources`. These surveyed files have no inventory link. Read the original tests as well as the screens. A test title can overstate what the assertions prove.
- Check `unlinkedInventoryLines` for renamed paths, missing files or a wrong source checkout.
- Inspect IDs with empty source or feature lists. They can be additions, support work or gaps. Record the reason before approval.
- Look for a single ID covering multiple unrelated behaviors. Give each independently observable promise its own test.

These flags invite review. An unmapped test helper need not become a requirement. A complete set of links cannot establish that an old behavior was preserved. Compare against the pinned revision and include manual findings from files outside the survey. New app proposals return `sourceCoverage: null`.

## 3. Choose how to proceed

If the intended result is a separate working replacement with offline evidence, follow [the guided build](GUIDED.md). Keep the returned baseline ID outside the project. If enforcement and owner decisions are required, start the guarded workflow in a clean project before implementation. Do not alternate workflows inside an initialized project.

## 4. Move between hosts

Carry the source revision, proposal files, draft ID, unresolved differences and next action. Recompute the draft ID before relying on the proposal on another host. Never share approval codes, credentials or private transcripts. For an initialized workspace use the same project and its existing data directory, start with `seam report`, and resolve missing evidence before continuing. Never transplant .seam records or use a draft to bypass a pending decision.

On a host with verified hooks and actor attribution start a new isolated project only once with `seam init --legacy legacy --app-root replacement`. Confirm the replacement is empty. The coordinator requests features, probes real services, checks the plan, generates the real skeletons and freezes the tests with owner approval. Builders, describers and checkers must supply their own evidence. Follow [verification](VERIFICATION.md) and [services](SERVICES.md) for grading, switching, rechecking and cutover. Missing enforcement stays visible. Ordinary ChatGPT sessions cannot inherit desktop approval or editor hook state from a ZIP.

## Review behavior before scaffolding

For a rebuild, opt in by adding this property inside plan/plan.json. Supply at least one item per promise. Each ID must appear in FEATURES.md and share an inventory bullet with the exact surveyed source path.

```text
"behaviorReview": {
  "version": 1,
  "items": [{
    "promise": "P-turn-1", "source": "src/App.tsx",
    "action": "Refresh after one admission",
    "outcome": "Keep waiting for the second admission",
    "failure": "Do not disclose either declaration",
    "test": "Inspect both session responses after refresh"
  }],
  "exclusions": []
}
```

Preview lists recognizable test files under unreviewedTests even without this section. In strict mode name each such file in an item or explain it once in exclusions, for example {"source":"tests/demo.ts","reason":"Only launches the obsolete demo"}. A file can contain many cases. Review each case yourself and add more items as needed. File names can miss custom test conventions or flag helpers. A decision records intent. It cannot demonstrate execution or parity.

Use [contract examples](templates/CONTRACT.md), [visible failure states](templates/UI-FAILURE-STATES.md) and [migration checks](templates/MIGRATION.md) when drafting. Keep sensitive details out of plans and freeze pages.

## Check every row of a source table

Run `seam tables` in the reference checkout. Preview also lists candidate tables. The parser recognizes top-level JS and TS const arrays with literal string inputs, including tuple columns. It never runs the reference. Computed data, object registries and nested definitions still need manual review. A candidate is a suggestion. Inspect the original behavior before choosing an expectation.

To require row tests, add this property inside behaviorReview, alongside the normal items and exclusions. Link the exact source to the promise in the inventory. Use a named export of the file that owns the promise.

```text
"tables": [{"source":"src/rules.ts","table":"RULES","column":0,
            "promise":"P-scan-1","handler":"scan","expect":"nonempty-array"}]
```

Columns start at zero. The handler accepts one string and returns a value or a promise. Supported expectations are true, false and nonempty-array, all written as JSON strings. Choose a table where every row should satisfy the same check.

After scaffolding, run `seam table-tests` in the project root. Inspect the output privately and save it as UTF-8 in `tests/seam-tables.test.ts`. When the original app occupies the repository root (`--legacy .`), put that path under the replacement directory instead, for example `seam-app/tests/seam-tables.test.ts`. This output contains the selected inputs. Use only data suitable for the replacement test suite. Keep other assertions in separate files. Run the tests against the skeletons before implementing anything. Generated cases join the ordinary baseline, freeze and runtime checks. Regenerate before freeze if a selected input changes. After freeze, use a separate reviewed revision. A nonempty result alone cannot verify details like offsets or explanations. Add negative cases and exact checks manually.

### Comparing committed work

For a private guided rebuild, keep the original baseline ID outside the workspace.
If policy allows local Git storage of the reference and test inputs, commit the
unchanged scaffolding with those inputs before implementation. Save that commit ID.
After committing the implementation, run
`seam guided history <baselineId> <fullBaselineCommit>` at the repository root.
Do not publish private inputs to satisfy this optional check.

Review missing or changed paths at both commits and any preexisting replacement paths.
Even matching snapshots cannot prove when work was written, who reviewed it, or
whether tests ran. Run guided verify separately. A replay must be labeled as such.

### Restarting an approved revision

After a guarded reopen approval, review `seam report --revision`. From a separate
empty directory run `seam restart <originalProject> <to>` with the report's candidate
digest. This copies the approved replacement plan, drift log and available reviewed
scope documents. It leaves the original project untouched. If interrupted, inspect
the partial folder and retry in another empty directory. Restore the reference
separately, check the scope and begin a fresh workflow. No implementation, locks,
tests, reviews or service results transfer.
