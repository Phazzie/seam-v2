# Installable Seam packages

Choose a main commit with successful **CI** and **Distribution** runs. Under the Distribution run's artifacts, download `seam-v2-<commit>` and extract it once. The inner archives carry the version from `hosts/openai/plugin.json`. A pull request runs the same packaging checks without uploading anything. The workflow does not publish a public release or change an installed plugin.

| Archive suffix | Contents and use |
|---|---|
| `-chatgpt.zip` | Standalone skill with its own references and CLI. Upload this inner ZIP through the skill upload interface where available. Execution requires a workspace with script access and Node 24. |
| `-portable.zip` | Portable OpenAI plugin with `plugin.json` at the archive root. Use a client that accepts a portable plugin. No desktop hooks are registered. |
| `-codex.zip` | Local marketplace with `.agents/` and `plugins/`. Extract both, preserving hidden directories. Follow [Codex installation](OPENAI.md) using the extracted directory as the marketplace. If an extractor discards execute bits on Unix, restore the launcher with `chmod +x plugins/seam-v2/bin/seam`. |

From the directory containing the three ZIPs, run `sha256sum --check SHA256SUMS` on Linux or `shasum -a 256 -c SHA256SUMS` on macOS. On Windows compare `Get-FileHash -Algorithm SHA256 *.zip` with `Get-Content SHA256SUMS`. Use files from the trusted workflow run. The checksums detect transfer errors.

## Reproduce from a clean Git checkout

Use Node 24, npm and Python 3.10 or newer. Run these commands from the repository root. Choose an output directory that does not exist.

```sh
npm ci
npm run build
python3 hosts/release.py ../seam-release
```

The build step is required to catch committed bundles that no longer match the source. Packaging refuses changed or untracked build inputs, mismatched manifests and an existing destination. Each package is assembled from a fixed list of runtime files. The script normalizes ZIP timestamps and permissions, then extracts each archive into a fresh path and runs the packaged CLI against a disposable source tree. Repeating a build in the same environment yields the same checksums.

For every archive the smoke test checks the installed file layout and documentation links, surveys the reference source, previews the example blueprint and confirms that the generated skeleton matches the preview.

For the standalone ChatGPT ZIP the test also runs [the guided tutorial](GUIDED.md) using the extracted instructions, CLI and example test. The disposable project links to the checkout's locked dependencies. The test must fail on the unfinished skeleton before the script records the baseline. The script then implements the example and verifies that `P-turn-1` passes while all approval, live service and cutover flags remain false.

Host installation, hook delivery, actor identity, approvals and live service checks require separate evidence. See [the rebuild workflow](REBUILD.md).
