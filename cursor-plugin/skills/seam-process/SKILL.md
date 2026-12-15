---
name: seam-process
description: Run the seam planning and build commands, and read a refusal from the guard. Use when the user asks to start, advance, or check a seam project in Cursor or Grok.
---

# Seam process

The guard is already installed by this plugin. You do not turn it off.

1. In the project folder, run `node <seam-repo>/dist/seam.mjs init` once. That creates `.seam/`. If Claude Code has not named a data folder, init creates `<seam-repo>/.seam-data` and records it.
2. Planning commands: `check-plan`, `skeleton`, `advance`, `check-tests`, `freeze-page`.
3. Build commands: `next`, `claim`, `grade`, `note`, `verdict`, `resume`. `next` says who goes next. `claim` is what lets that builder write.
4. Later: `probe`, `mocks`, `flip-check`, `design-check`, `cutover`, `ci`, `add`, `commit`, `pr`. `pr` writes `.seam/pr.md` and does not send it.

Replace `<seam-repo>` with the folder that contains `dist/seam.mjs`. If `SEAM_HOME` is set, that is the folder.

A refusal is final for that call. Do not retry the same edit. Ask `seam report` when you need the phase, the counts, or why a run is stopped.
