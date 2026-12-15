# Seam for Cursor and Grok

Cursor does not treat a Claude Code plugin as a closed gate. It renames the shell tool to `Shell`, it can leave `cwd` empty, and a crash allows the call unless the hook says `failClosed`. This folder is the Cursor plugin. The decision is still `dist/hook.mjs` in the seam repo.

## Install

Cursor reads this folder as a plugin. From the seam repo:

```
cursor-plugin/
```

Copy that directory to `~/.cursor/plugins/local/seam/` if you want it on every project on this machine. The hook script walks up from its own folder until it finds `dist/hook.mjs`. Set `SEAM_HOME` to the seam repo when the plugin is not inside that repo.

Cursor's importer can still drop `failClosed` on a plugin hook. For a gate that stays shut when the script crashes, also copy `hosts/cursor/hooks.json` to the project's `.cursor/hooks.json`. The command there is `node cursor-plugin/hooks/run.mjs`, which is right when the project is the seam repo. In another project, change the command to `node` plus the full path of `cursor-plugin/hooks/run.mjs`, and set `SEAM_HOME`.

## What it checks

`preToolUse` covers writes, reads, and shell commands. A denial comes back as `{ "permission": "deny" }`. A call with no project directory is refused.

## Gemini Code

Gemini Code does not load Cursor plugins. Its install file is `gemini-plugin/`.
