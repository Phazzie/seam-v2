# Seam for Gemini Code

Gemini Code does not load a Cursor plugin or a Claude Code plugin. It reads `.gemini/settings.json` and sends `BeforeTool` / `AfterTool`. The guard turns `write_file`, `replace`, `read_file`, and `run_shell_command` into its own tools, and a denial is `{ "decision": "deny", "reason" }`.

## Install

From the seam repo, the command in `settings.json` is `node gemini-plugin/run.mjs`. That script finds `dist/hook.mjs` by walking up from its folder, or from `SEAM_HOME` if you set it.

In another project, copy this `settings.json` to `.gemini/settings.json` and change both commands to `node` plus the full path of this `run.mjs`. Set `SEAM_HOME` to the seam repo.

Gemini's website does not call this program before an edit.
