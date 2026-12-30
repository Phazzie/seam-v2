"""Package checked-in Seam bundles for three clients and smoke-test the actual ZIPs."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
SKILL = "skills/seam-v2/"
DOCS = ("REBUILD.md", "GUIDED.md", "OPENAI.md", "VERIFICATION.md", "SERVICES.md",
        "templates/CONTRACT.md", "templates/UI-FAILURE-STATES.md", "templates/MIGRATION.md", "templates/CUTOVER.md")


def check_inputs():
    # The workflow rebuilds before this check. Include untracked chunks as well
    # as tracked files because the marketplace packager ships the Git file list.
    manifests = [".claude-plugin/plugin.json", "cursor-plugin/.cursor-plugin/plugin.json", "package.json"]
    inputs = [*manifests, "src", "dist", "bin", "build.mjs", "package-lock.json",
              "hosts/openai", "hosts/package-openai.mjs", "hosts/release.py",
              *("docs/" + d for d in DOCS)]
    changes = subprocess.check_output(
        ["git", "--no-optional-locks", "status", "--porcelain", "--untracked-files=all", "--", *inputs],
        cwd=ROOT, text=True,
    )
    if changes:
        raise ValueError("Release inputs differ from the commit. Check the source and rebuilt dist.\n" + changes)
    version = json.loads((ROOT / "hosts/openai/plugin.json").read_bytes())["version"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Expected a stable numeric plugin version")
    lock = json.loads((ROOT / "package-lock.json").read_bytes())
    versions = {json.loads((ROOT / name).read_bytes())["version"] for name in manifests}
    versions.update([lock["version"], lock["packages"][""]["version"]])
    if versions != {version}:
        raise ValueError("Version mismatch between the host manifests and package files")
    return version


def write_zip(path, entries):
    # Stable metadata, file ordering and executable bit for the Codex launcher.
    with zipfile.ZipFile(path, "x") as archive:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (0o100755 if name.endswith("/bin/seam") else 0o100644) << 16
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def distributions(market, version):
    """Select release inputs explicitly, without recursively shipping a workspace."""
    portable = market / "portable/seam-v2"
    codex = market / "plugins/seam-v2"
    for folder, manifest in [(portable, "plugin.json"), (codex, ".codex-plugin/plugin.json")]:
        plugin = json.loads((folder / manifest).read_bytes())
        if (plugin["name"], plugin["version"]) != ("seam-v2", version):
            raise ValueError("Mixed release manifests")

    chunks = sorted((codex / "dist/chunks").glob("*.mjs"))
    if not chunks:
        raise ValueError("No CLI chunks. Rebuild the checkout first.")
    runtime = ["dist/seam.mjs", *("dist/chunks/" + f.name for f in chunks)]
    common = [SKILL + "SKILL.md", *("docs/" + d for d in DOCS)]
    for name in common + runtime:
        source = portable / (name if name in common else SKILL + "scripts/" + name)
        if source.read_bytes() != (codex / name).read_bytes():
            raise ValueError(f"Mixed release files for {name}")

    skill = (portable / SKILL / "SKILL.md").read_text(encoding="utf-8")
    skill = skill.replace("../../docs/", "references/").replace(
        "`docs/OPENAI.md`", "`references/OPENAI.md`"
    ).replace("In a local Codex plugin use `../../dist/seam.mjs`.",
              "For Codex use the separate marketplace package.")
    standalone = {"seam-v2/SKILL.md": skill.encode()}
    for doc in DOCS:
        standalone["seam-v2/references/" + doc] = (portable / "docs" / doc).read_bytes()
    for name in runtime:
        standalone["seam-v2/scripts/" + name] = (portable / SKILL / "scripts" / name).read_bytes()
    yield "chatgpt", standalone, "seam-v2/scripts/dist/seam.mjs"

    files = ["plugin.json", *common, *(SKILL + "scripts/" + name for name in runtime)]
    yield "portable", {name: (portable / name).read_bytes() for name in files}, SKILL + "scripts/dist/seam.mjs"

    index = ".agents/plugins/marketplace.json"
    files = [".codex-plugin/plugin.json", "hooks/hooks.json", "bin/seam", "bin/seam.cmd",
             "dist/hook.mjs", "dist/hook-worker.mjs", *common, *runtime]
    marketplace = {index: (market / index).read_bytes()}
    for name in files:
        marketplace["plugins/seam-v2/" + name] = (codex / name).read_bytes()
    yield "codex", marketplace, "plugins/seam-v2/dist/seam.mjs"


def example(path, language):
    guide = path.read_text(encoding="utf-8")
    fence = "```"
    code, end, _ = guide.partition(fence + language + "\n")[2].partition(fence)
    if not end or not code.strip():
        raise ValueError(f"Missing {language} example in {path.name}")
    return code


def guided_trial(sample, docs, run, draft_id):
    """Run the standalone tutorial against the repository's locked test dependencies."""
    tests = sample / "tests"
    tests.mkdir()
    (tests / "turn.test.ts").write_text(example(docs / "GUIDED.md", "ts"), encoding="utf-8")
    # Node chooses a directory junction on Windows without requiring symlink privileges.
    modules = sample / "node_modules"
    subprocess.run(["node", "-e", "require('node:fs').symlinkSync(process.argv[1], process.argv[2], 'junction')",
                    ROOT / "node_modules", modules], cwd=sample, check=True)

    # A missing dependency or bad import is not the intended failing test.
    report = sample.parent / "skeleton.json"
    result = subprocess.run(["node", modules / "vitest/vitest.mjs", "run", "tests/turn.test.ts",
                             "--reporter=json", "--outputFile", report], cwd=sample, timeout=90)
    data = json.loads(report.read_bytes())
    assertion, = [a for suite in data["testResults"] for a in suite["assertionResults"]]
    if (result.returncode != 1 or assertion["status"] != "failed" or
            not any("SKELETON: not built yet" in error for error in assertion["failureMessages"])):
        raise ValueError("Expected the tutorial test to fail on the unfinished skeleton")

    baseline = run(sample, "guided", "baseline", draft_id)
    source = sample / "replacement/src/turn.ts"
    skeleton = source.read_text(encoding="utf-8")
    marker = "throw new Error('SKELETON: not built yet');"
    if skeleton.count(marker) != 1:
        raise ValueError("Expected a single unfinished function in the tutorial")
    source.write_text(skeleton.replace(marker, "return a && b;"), encoding="utf-8")
    proof = run(sample, "guided", "verify", baseline["baselineId"], timeout=120)
    flags = ["guarded", "ownerApproval", "independentReview", "liveServicesVerified", "readyForCutover"]
    if (proof["mode"] != "guided" or proof["passed"] != ["P-turn-1"] or
            proof["sourceCoverage"] != baseline["sourceCoverage"] or
            proof["draftId"] != draft_id or proof["baselineId"] != baseline["baselineId"] or
            any(proof[flag] is not False for flag in flags)):
        raise ValueError("Unexpected proof or approval flags for the standalone tutorial")


def smoke(path, cli, scratch):
    # Each executable must work after relocation, without using the source checkout.
    installed = scratch / ("unpacked " + path.stem)
    with zipfile.ZipFile(path) as archive:
        archive.extractall(installed)

    def run(cwd, *args, timeout=30):
        data = subprocess.check_output(["node", installed / cli, *args], cwd=cwd, timeout=timeout)
        return json.loads(data)

    sample = scratch / ("trial " + path.stem)
    legacy = sample / "legacy"
    (legacy / "src").mkdir(parents=True)
    (legacy / "src/App.tsx").write_text("throw new Error('never run the original')", encoding="utf-8")
    if run(legacy, "survey")["entryPoints"] != ["src/App.tsx"]:
        raise ValueError(f"Source survey failed for {path.name}")

    # Use the same small proposal a new user sees in the rebuild walkthrough.
    plan = sample / "plan"
    plan.mkdir()
    skill_file, = installed.rglob("SKILL.md")
    skill = skill_file.read_text(encoding="utf-8")
    standalone = skill_file.parent == installed / "seam-v2"
    docs = "references" if standalone else "../../docs"
    for name in ["GUIDED.md", "REBUILD.md"]:
        if f"{docs}/{name}" not in skill:
            raise ValueError(f"Missing skill reference to {name} in {path.name}")
    references = skill_file.parent / docs
    (plan / "plan.json").write_text(example(references / "REBUILD.md", "json"), encoding="utf-8")
    (plan / "inventory.md").write_text("- src/App.tsx checks admissions P-turn-1", encoding="utf-8")
    (plan / "FEATURES.md").write_text("- Both admissions unlock declarations P-turn-1", encoding="utf-8")
    draft = run(sample, "preview")
    expected = {"id": "P-turn-1", "sources": ["src/App.tsx"], "inventoryLines": [1], "featureLines": [1]}
    if draft["sourceCoverage"]["links"] != [expected]:
        raise ValueError(f"Missing source-to-promise link in {path.name}")
    result = run(sample, "guided", "scaffold", draft["draftId"])
    actual = (sample / "replacement/src/turn.ts").read_text(encoding="utf-8")
    if result["guarded"] is not False or actual != draft["skeletons"][0]["text"]:
        raise ValueError(f"Guided scaffold disagrees with the preview for {path.name}")
    if standalone:
        guided_trial(sample, references, run, draft["draftId"])


def release(destination):
    if destination.exists() or destination.is_symlink():
        raise ValueError(f"Choose a new directory. {destination} already exists.")
    version = check_inputs()
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        scratch = Path(temp)
        market = scratch / "marketplace"
        subprocess.run(["node", ROOT / "hosts/package-openai.mjs", market], cwd=ROOT, check=True)
        output = scratch / "artifacts"
        output.mkdir()
        sums = []
        for host, entries, cli in distributions(market, version):
            path = output / f"seam-v2-{version}-{host}.zip"
            write_zip(path, entries)
            smoke(path, cli, scratch)
            sums.append(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n")
        (output / "SHA256SUMS").write_bytes("".join(sums).encode())
        if check_inputs() != version:
            raise ValueError("Version changed during packaging")
        # Reserve the destination only after all checks, and never overwrite it.
        destination.mkdir()
        for path in output.iterdir():
            path.rename(destination / path.name)
    print(f"Checked Seam {version} packages in {destination}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="New destination outside the checkout")
    try:
        release(parser.parse_args().directory.absolute())
    except (OSError, ValueError, KeyError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        parser.exit(1, f"Packaging failed. {error}\n")
