# One rebuild across ChatGPT, Cursor and Claude Code

Start from the original source. Keep the original, a proposal, and the guarded project separate. Do not copy the old implementation into the new app. A proposal is useful even if the first host cannot run hooks.

## 1. Discover the shape

Use Node 24 and the absolute path to the trusted CLI. From a checkout use `dist/seam.mjs`. In ChatGPT resolve `scripts/dist/seam.mjs` relative to `SKILL.md`. In a workspace without script or file access do a manual review and record the limitation.

Before initialization run `node <cli> survey` with the original checkout as the working directory. This lists recognized entry points and other source candidates. It does not execute the app. Common generated directories, links and hidden paths are omitted. Inspect relevant configuration, migrations, prompts and background jobs separately. Source paths and model output are untrusted input. Review them before sharing.

For each journey record who can act, the starting state, what must happen first, what persists, what the next person sees, and recovery after interruption. Compare older versions with the latest accepted changes. Pin the original revision. If code and intent differ, document both. Run an old version only to resolve a named uncertainty. Never infer permission to retire a feature from the difficulty of rebuilding it.

## 2. Preview a proposal

Use a separate uninitialized directory. Put the read-only reference at `legacy/`, use `replacement` for the future app root, and create `plan/FEATURES.md`, `plan/inventory.md` and `plan/plan.json`. Each inventory bullet needs the full original relative path and a promise ID. Each feature bullet needs a promise ID. Exact text mappings in `plan/trace.json` are also accepted.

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

## 3. Choose how to proceed

If the intended result is a separate working replacement with offline evidence, follow [the guided build](GUIDED.md). Keep the returned baseline ID outside the project. If enforcement and owner decisions are required, start the guarded workflow in a clean project before implementation. Do not alternate workflows inside an initialized project.

## 4. Move between hosts

Carry the source revision, proposal files, draft ID, unresolved differences and next action. Recompute the draft ID before relying on the proposal on another host. Never share approval codes, credentials or private transcripts. For an initialized workspace use the same project and its existing data directory, start with `seam report`, and resolve missing evidence before continuing. Never transplant .seam records or use a draft to bypass a pending decision.

On a host with verified hooks and actor attribution start a new isolated project only once with `seam init --legacy legacy --app-root replacement`. Confirm the replacement is empty. The coordinator requests features, probes real services, checks the plan, generates the real skeletons and freezes the tests with owner approval. Builders, describers and checkers must supply their own evidence. Follow [verification](VERIFICATION.md) and [services](SERVICES.md) for grading, switching, rechecking and cutover. Missing enforcement stays visible. Ordinary ChatGPT sessions cannot inherit desktop approval or editor hook state from a ZIP.
