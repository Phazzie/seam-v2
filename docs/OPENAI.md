# Seam V2 in ChatGPT and Codex

The packager creates two folders for different uses.

- **ChatGPT and portable hosts** can use the rebuild and review skill in `portable/seam-v2/`. Where supported, import that folder as a plugin with `plugin.json` at its root. Give the skill access to the plan, skeletons, implementation and tests. It can report differences and [build and verify a fresh replacement](GUIDED.md) in a writable Node workspace. The package includes the CLI under `skills/seam-v2/scripts/dist/` for Node 24 workspaces. It registers no desktop hooks and has no hosted service. See [source-first rebuilds](REBUILD.md).
- **Codex** uses `plugins/seam-v2/` through the local marketplace. It adds the CLI and two local hooks to the same review skill. Codex CLI 0.172.0-alpha.2 discovered the skill but skipped both hooks when a portable root manifest was present. Keep the two folders separate.

## Build a local marketplace

From a Git checkout of Seam V2 with Node.js 24 or later, choose an output directory that does not exist. Use the committed build or rebuild it first if you changed the source. The packager copies the tracked runtime files, setup notes and review skill, without changing your host configuration.

```sh
node hosts/package-openai.mjs ../seam-local
codex plugin marketplace add ../seam-local
codex plugin add seam-v2@seam-local
```

For a prebuilt package, extract the whole marketplace, including the hidden `.agents` directory, and point `codex plugin marketplace add` at its root. Keep that local marketplace available for updates.

## Enable local checking

1. Inspect the installed plugin, then open `/hooks` in Codex or **Settings → Hooks** on desktop. Review the two Seam hooks before trusting them. Repeat the review when the scripts change. Use one hook installation per project. Remove duplicate Seam registrations from project settings if you previously installed the standalone adapter.
2. Ensure the host can run Node.js 24 or later. Add the installed plugin's `bin` directory to the shell's `PATH` for `seam`. For manual commands you can also run `node /path/to/plugins/seam-v2/dist/seam.mjs report` with the actual plugin path.
3. Initialize a new Git project from its root in your own terminal. Set `SEAM_DATA_DIR` to the absolute path of this plugin's Codex hook data folder (`PLUGIN_DATA`). For the local marketplace above, the CLI convention is `$CODEX_HOME/plugins/data/seam-v2-seam-local` with `CODEX_HOME` defaulting to `~/.codex`. For an existing project, check the recorded location in `.seam/env.json` before switching hosts. If the folders differ, keep the existing installation and data together.

For example, in a POSIX shell with the plugin's `bin` on your path, run these commands in a new project.

```sh
data="${CODEX_HOME:-$HOME/.codex}/plugins/data/seam-v2-seam-local"
mkdir -p "$data"
SEAM_DATA_DIR="$data" seam init
seam report
```

Check that `seam report` also works inside Codex. Ask the agent to run `seam approve` in a disposable initialized project. The guard should deny the request and explain where the owner approves. Review the hook log. A missing command, shell error or host approval prompt is insufficient evidence.

## What has to work in the host

The pre-tool hook checks Bash commands and `apply_patch`. Submit one addition or one contiguous update per patch. Moves, deletes, multiple files and multiple hunks are refused. The post-tool hook checks for unexpected file changes after supported tool calls. Hosted tools and direct app calls can fall outside the hook lifecycle. A skipped, timed-out or untrusted hook cannot guarantee enforcement.

The portable skill does not include the five Claude Code agents. A guarded builder write requires the claimed agent's identity and role. Package installation and simulated hook calls leave the live ChatGPT interface, builder handoff and owner approval workflow unverified. For the remaining checks see [verification](VERIFICATION.md).

See [OpenAI plugin packaging](https://developers.openai.com/plugins/build/plugins) and [Codex hook coverage and trust](https://learn.chatgpt.com/docs/hooks).
