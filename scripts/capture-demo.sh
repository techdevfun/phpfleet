#!/usr/bin/env bash
# Capture the demo transcript from the REAL CLI (no hand-edited output).
# Runs from inside a scratch dir with relative paths, so the transcript
# never contains the builder's absolute paths. Fixtures are local files.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRATCH=/tmp/phpfleet-demo
BIN="$SCRATCH/bin"
rm -rf "$SCRATCH"
mkdir -p "$BIN" "$ROOT/demo"
ln -sf "$ROOT/dist/cli.js" "$BIN/phpfleet"
chmod +x "$ROOT/dist/cli.js"
export PATH="$BIN:$PATH"

OUT="$ROOT/demo/transcript.txt"
cd "$ROOT"
{
  echo "# phpfleet demo - real CLI output"
  echo "# (fixtures are synthetic fleet manifests in examples/;"
  echo "#  fleet-mixed mixes four verdicts; the audit is run"
  echo "#  with --as-of 2026-11-30, the date the EOL calendar was verified.)"
  echo ""
  echo "$ phpfleet init demo-fleet"
  (cd "$SCRATCH" && phpfleet init demo-fleet)
  echo ""
  echo "$ phpfleet audit examples/fleet-mixed/manifest.json --as-of 2026-11-30"
  phpfleet audit examples/fleet-mixed/manifest.json --as-of 2026-11-30 || echo "exit: $?"
  echo ""
  echo "$ phpfleet audit examples/fleet-plugin-blocked/manifest.json --as-of 2026-11-30"
  phpfleet audit examples/fleet-plugin-blocked/manifest.json --as-of 2026-11-30 || echo "exit: $?"
  echo ""
  echo "$ phpfleet check examples/fleet-mixed/manifest.json --as-of 2026-11-30"
  phpfleet check examples/fleet-mixed/manifest.json --as-of 2026-11-30 || echo "exit: $?"
  echo ""
  echo "$ phpfleet explain backports"
  phpfleet explain backports || echo "exit: $?"
} > "$OUT" 2>&1

echo "transcript written: $OUT ($(wc -l < "$OUT") lines)"
