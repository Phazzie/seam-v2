# Seam for Gemini Code

Gemini Code does not load a Cursor plugin or a Claude Code plugin. It reads `.gemini/settings.json` and sends `BeforeTool` / `AfterTool`. The guard turns `write_file`, `replace`, `read_file`, and `run_shell_command` into its own tools, and a denial is `{ "decision": "deny", "reason" }`.

## Install

From the seam repo, the command in `settings.json` is `node gemini-plugin/run.mjs`. That script finds `dist/hook.mjs` by walking up from its folder, or from `SEAM_HOME` if you set it.

For another project, run `node hosts/render.mjs gemini` from the Seam checkout. Merge the printed hooks into `.gemini/settings.json`. If set, `SEAM_HOME` should point to that same checkout.

Gemini's website does not call this program before an edit.
