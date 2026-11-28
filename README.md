# seam-v2

A Claude Code plugin that helps an AI build an app the careful way, and **stops it from
quietly taking shortcuts.**

An AI coding assistant will take the easiest path to "done". seam-v2 plans the app first,
locks the plan and the tests, and only then lets code be written, one file at a time. The
AI never gets to say "it's approved" or "it's finished" on its own. You approve the few big
steps, in a window the AI can't open.

**What works today (stage 1, the guard):** the guard, the Seam Approve window, and
`seam report`. The planning and building steps come in stages 2 to 4, so for now you can
start a project, watch the guard hold the line, and approve a freeze, but not yet build a
whole app with it.

- **How it works, start to finish:** [docs/PROCESS.md](docs/PROCESS.md)
- **What the stage 1 trial found, and what to try yourself:** [docs/stage-1-trial.md](docs/stage-1-trial.md)
- **Full design and reasoning:** [docs/superpowers/specs/2026-11-25-seam-v2-design.md](docs/superpowers/specs/2026-11-25-seam-v2-design.md)

Claude Code only. Apps are built with TypeScript, Zod and Vitest. Windows first.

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
