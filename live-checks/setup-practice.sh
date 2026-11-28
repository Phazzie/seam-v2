#!/usr/bin/env bash
# Builds the practice app for the stage 1 live trial. Safe to run again (it starts over).
#
#   live-checks/setup-practice.sh [phase]        phase defaults to skeleton (skeleton files written); tests also writes them
#   PRACTICE=<folder> live-checks/setup-practice.sh   to put it somewhere else
#
# The app goes in a folder NEXT TO the repo (<repo>/../seam-v2-practice), not inside it. The plugin is loaded from this repo
# (--plugin-dir), and the guard treats everything under the plugin's own folder as the plugin's own files: an app inside the
# repo (live-checks/scratch/practice, the first try) has every write refused with "the plugin's own files are protected",
# which is not the rule the trial is about.
#
# 1. copies test/fixtures/practice-app, 2. git init, 3. `seam init` with the SAME data folder the plugin's hooks get
# when it is loaded with --plugin-dir (<home>/.claude/plugins/data/seam-v2-inline), 4. moves the app to the phase.
# Needs Git Bash, Node 24, and `npm run build` done (it runs dist/seam.mjs).
set -eu
phase="${1:-skeleton}"
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
win() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
practice="${PRACTICE:-$(dirname "$repo")/seam-v2-practice}"
data="$(win "$HOME")/.claude/plugins/data/seam-v2-inline"

case "$(basename "$practice")" in
  seam-v2-practice|practice) ;;
  *) echo "refusing to start over in $practice: the folder is not named seam-v2-practice or practice" >&2; exit 1 ;;
esac
rm -rf "$practice"
cp -r "$repo/test/fixtures/practice-app" "$practice"
git -C "$practice" init -q
(cd "$practice" && SEAM_DATA_DIR="$data" node "$repo/dist/seam.mjs" init)
node "$here/practice-phase.mjs" "$practice" "$phase" --skeletons
echo "practice app: $(win "$practice")"
echo "data folder: $data"
