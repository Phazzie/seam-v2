# Seam for Cursor and Grok in Cursor

This plugin sends Cursor Agent's read, write and shell requests to the guard in `dist/hook.mjs`. Keep the full Seam checkout and Node.js 24 or later available to the editor.

In a separate uninitialized workspace you can also use the same [guided workflow](../docs/GUIDED.md) as ChatGPT. Use the CLI from the full checkout.

## Install once

Choose one installation method so each tool call reaches the guard once.

- **One project** — Run `node hosts/render.mjs cursor` from the Seam checkout. Merge the printed hooks into the project's `.cursor/hooks.json`. Keep `failClosed` enabled.
- **Local plugin** — Copy `cursor-plugin/` to `~/.cursor/plugins/local/seam/` and set `SEAM_HOME` in the editor's environment to the absolute path of the full checkout. Restart the editor. If your version drops `failClosed` when it loads the plugin, disable the plugin hooks and use the project setup.

## Verify in Cursor

Add the checkout's `bin/` folder to the editor's `PATH` for the `seam` command. For a new project, create a private data folder outside the project, set `SEAM_DATA_DIR` to its absolute path and run `seam init` in the project. Existing projects keep their data location in `.seam/env.json`.

Ask the agent to run `seam report` and then `seam approve` in the project. The report should run. The guard should refuse approval and direct you to the owner's approval window. Check Cursor's Hooks output for one Seam decision per call.

The [native hooks](https://cursor.com/docs/hooks) require an explicit `allow` or `deny` before a tool runs. Silence can block an allowed call with `failClosed` enabled. After a tool succeeds or fails, the guard checks for unexpected file changes and can return a warning in `additional_context`.

The tests exercise the runner with simulated Cursor events. A complete build with real Cursor subagents still needs verification, including builder identity and file ownership.

Use the seam-start command for a new source survey or to resume a project. Follow the [shared rebuild handoff](../docs/REBUILD.md) in the full checkout.
