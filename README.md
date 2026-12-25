# seam-v2

Seam V2 helps a coding assistant rebuild an app from its original behavior. It connects each promise to a planned file, a skeleton, an implementation and a test.

**Start here** · [Install packages](docs/DISTRIBUTION.md) · [Read the original and plan](docs/REBUILD.md) · [Build and check in ChatGPT or another Node workspace](docs/GUIDED.md)

The guided workflow connects each promise to the original source paths, inventory and feature lines, generated skeleton, implementation and executed tests. Check unmapped sources even when the tests pass. The guarded workflow below adds desktop enforcement and owner decisions on supported hosts.

An AI coding assistant will take the easiest path to "done". seam-v2 plans the app first,
locks the plan and the tests, and only then lets code be written, one file at a time. The
AI never gets to say "it's approved" or "it's finished" on its own. You approve the few big
steps, in a window the AI can't open.

**What works today:** the guard, the Seam Approve window, `seam report`, and the scripts
for planning, the build loop, probes, flips and cutover (`seam check-plan`, `seam skeleton`,
`seam advance`, `seam next`, `seam grade`, `seam verdict`, `seam probe`, `seam cutover`,
and the rest of that list). The guard is still the seatbelt. The scripts do the bookkeeping
and never mark a file done because a model said so.

[How to check a build](docs/VERIFICATION.md) covers the required test names, local Vitest installation,
review sequence and limits. The CLI runs the tests. The session still coordinates the agents and relays
the description and verdict. A full live Claude session with the Windows approval window and an overnight
run still need validation.

- **How it works, start to finish:** [docs/PROCESS.md](docs/PROCESS.md)
- **What the stage 1 trial found, and what to try yourself:** [docs/stage-1-trial.md](docs/stage-1-trial.md)
- **Full design and reasoning:** [docs/superpowers/specs/2026-11-25-seam-v2-design.md](docs/superpowers/specs/2026-11-25-seam-v2-design.md)

## Which host can run it?

A plugin can give an assistant instructions. Enforcing a rule also requires the host to send its tool calls to Seam before they run. Apps use TypeScript, Zod and Vitest. Owner approvals are Windows-first.

| Host | Install | What to expect |
| --- | --- | --- |
| Claude Code | [Local plugin](#install-it-on-your-computer) | Primary host with five agents, hooks, and the CLI. Check the Windows owner approval flow before leaving a build unattended. |
| [Cursor](cursor-plugin/README.md) | Local plugin or project hooks | Native pre-tool decisions and post-tool checks. The runner has simulated host tests. Verify real builder identity in the editor. |
| [Codex](docs/OPENAI.md) | Local marketplace or standalone hooks | Review skill and trusted shell and patch hooks on supported clients. Run the setup checks in a disposable project. |
| ChatGPT | [Portable rebuild workflow](docs/REBUILD.md) | Survey, preview, scaffold, baseline and verify offline in a Node-enabled workspace. Manual review when execution is unavailable. No desktop hooks in the portable package. |
| Claude chat | See [Claude plugin support](https://support.claude.com/en/articles/13837440-use-plugins-in-claude) | Ordinary chat does not run the hooks or subagents. Use Claude Code for this package. |

The repository is a local distribution. It has no public marketplace listing. A host that omits tool calls or the claimed builder identity cannot enforce the complete workflow.

## Install it on your computer

You need Windows 11, [Node.js](https://nodejs.org) 24 or newer on your PATH, and Claude Code.
Nothing else to install: the plugin's code is already built (`dist/`).

Start Claude Code with the plugin loaded from this folder:

```
claude --plugin-dir C:\Users\trap\plugin-src\seam-v2
```

Do this each time you want the guard on (use the folder where your copy is). In a folder that
isn't a seam project the plugin does nothing at all, so it never gets in the way of other work.
This is the way that was tried and works; a marketplace install was not tried (see
[docs/stage-1-trial.md](docs/stage-1-trial.md#what-the-trial-could-not-check)).

## Start a project

For an existing app use `/seam-v2:start` in Claude Code. The [workflow](skills/start/SKILL.md)
guides the session through an inventory, a separate replacement and the approval gates.
See [setup](docs/PROCESS.md#getting-started) for the folder layout. Live host validation remains open.

Open a terminal in your project's folder (it should be a git repository) and start Claude
Code there with the plugin loaded, as above. Then ask Claude, in plain words:

1. **"Run `seam init`."** This starts the project: it makes a `.seam` folder, which holds the
   plugin's records. Don't edit anything in it by hand.
2. **"Run `seam install-shortcut`."** This puts a **Seam Approve - <project folder>** shortcut on your desktop, one per project.

If Claude Code asks whether Claude may run these, say yes. From then on, the guard watches
every file change, command and file read in that project.

The `seam` command is on Claude's own command line only. In a terminal of your own, run it as
`node C:\Users\trap\plugin-src\seam-v2\dist\seam.mjs report` (or `seam.mjs` with another word).

## The Seam Approve window

This is the only place you approve things. Chat messages can come from automated sources, so
a typed "yes" in the chat can't prove it was you. The window can.

Double-click your project's **Seam Approve - <project folder>** shortcut on your desktop when Claude tells you something is waiting.

- **If something is waiting:** the window shows a plain-English summary and a 4-character
  code. Type the code back to approve it. Three wrong tries and nothing is approved; open the
  window again to have another go.
- **If nothing is waiting:** you get a short menu.
  1. Show the report.
  2. Accept my own edits to protected files. Use this if you changed a locked file yourself:
     it shows what differs, and approving it stops the guard from treating your edit as
     tampering.
  3. Repair a broken record. Puts back the guard's saved copy of a plan, lock or state file
     that can't be read.
  4. Close.

The AI can't open this window and can't run `seam approve`; the guard blocks both.

## `seam report`

Ask Claude to **"run `seam report`"** (or run it yourself) any time. It shows, in plain words:

- the phase the project is in;
- how many files are done, parked and left;
- how many times the guard said no, and the last five;
- any time the guard wasn't watching;
- why a run is stopped, if it is;
- whether something is waiting for your approval.

Every block is also written, one line each, to `.seam/log.md`.

## The planning and build commands

These are for the main session. They move the project and record what happened. They do not
approve anything. Approval is still the Seam Approve window.

- `seam check-plan`, `seam skeleton`, `seam advance`, `seam check-tests`, `seam freeze-page` — planning, up to the freeze.
- `seam next`, `seam claim`, `seam grade`, `seam note`, `seam verdict`, `seam resume` — one file at a time. `seam next` says who goes next and prints their instructions. `seam claim` is what lets that builder write.
- `seam probe`, `seam mocks`, `seam flip-check`, `seam design-check`, `seam recheck`, `seam cutover`, `seam ci`, `seam add`, `seam commit`, `seam pr` — the later steps. `seam pr` writes `.seam/pr.md` and does not send it anywhere. A mutating probe only runs from a real terminal.

If an implementation changes during the flip, run `seam recheck <file>` and repeat the [description and review](docs/VERIFICATION.md#reviewing-a-change-during-the-flip) before cutover.

During the build, a file gets two tries, or three when three or more other files import it. After that it is parked, and so is anything waiting on it.

## Standalone hook configuration

Claude Code loads `hooks/hooks.json` from the plugin folder. For a standalone installation, choose one command from the Seam V2 checkout. Skip this step if a plugin already supplies the hooks. Each prints JSON with the full path to its launcher. The commands leave existing settings untouched.

```sh
node hosts/render.mjs codex
node hosts/render.mjs cursor
node hosts/render.mjs gemini
node hosts/render.mjs grok
```

Merge the printed entries with your host's existing hooks. The JSON under `hosts/` contains repo-relative templates. Copying them directly into another project can make the host look for Seam in the app. Regenerate the settings after moving the plugin. Keep the whole checkout, including its launchers and `dist/`, together. If you set `SEAM_HOME`, point it to this same checkout.

- Codex can use project hooks in `.codex/hooks.json`. Within a Seam project, each patch may add one file or make one contiguous edit. Include context for line removals. Moves, file deletions, multiple files and multiple hunks are refused.
- Cursor uses `.cursor/hooks.json` as an alternative to the [Cursor plugin](cursor-plugin/README.md). Keep the `failClosed` setting. Use this adapter for Grok in Cursor.
- Gemini uses `.gemini/settings.json`. Its launcher translates the host's tool names and denial format.
- Grok's own terminal uses `.grok/hooks/seam.json`.

The standalone Codex and Grok configurations use the same launcher as Cursor to look up the data directory recorded by `seam init`. The guard chooses the response format from the host request and environment. Tests run the printed commands in a separate project and verify that a report is allowed and an agent asking for approval is denied. Verify the wiring in your actual host before relying on it.

The ChatGPT, Gemini, and Grok websites do not call this program before an edit, so the guard cannot run there. A builder write still needs the app to send the agent id that `seam claim` recorded.

## When the guard blocks something

The AI is told no, with a plain reason, before anything happens. For example, trying to write
real code too early gets "only builders write app code", and trying to run `seam approve`
gets "approvals happen only in the owner's approval window". The block is counted and logged.

You don't have to do anything. If the count climbs, the AI keeps reaching for a shortcut;
the fix is to make the right way easier, not to add more walls.

If the main AI changes a protected file in some way the guard couldn't stop beforehand, the
guard puts it back, and everything stops until you look. Open Seam Approve and pick 2.

## Known limits

The guard is a seatbelt for the shortcuts coding AIs really take. It isn't built to stop a
determined person on your own machine. The honest list is in
[section 10 of the design doc](docs/superpowers/specs/2026-11-25-seam-v2-design.md#10-honest-limits),
and what the stage 1 trial could not check is in
[docs/stage-1-trial.md](docs/stage-1-trial.md#what-the-trial-could-not-check).

## Run the tests

Needs Node 24 and `npm install` once. Then, in this folder:

```
npm run build
npm test
npm run typecheck
```

`npm test` runs the unit tests and the cheat tests: one file per known cheat, each trying the
shortcut against the real built guard and expecting a refusal. If you change anything in
`src/`, run `npm run build` first: the tests and Claude Code both run `dist/`, which is
committed.

## Existing apps and real services

Use the [rebuild and service checks](docs/SERVICES.md) to map the original screens and services to promises, record success and failure fixtures, and run `seam flip-check --real` before each switch. Offline CI never authorizes live access.
