#!/usr/bin/env bash
# Runs the Blood compiler on the database from a copy on the Linux disk, where it is many times
# faster than under /mnt/c. Usage: state/blood.sh test | check | lint | build
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="${STATE_WORK:-$HOME/.cache/blood-state/main}"
export PATH="${BLOOD_BIN:-$HOME/.blood/bin}:$PATH" BLOOD_JOBS="${BLOOD_JOBS:-6}"

command -v blood >/dev/null || { echo "Blood is not installed. See https://blood-lang.org" >&2; exit 1; }
mkdir -p "$work/state" "$work/bin"
rsync -a --delete --exclude .blood --include '*/' --include '*.blood' --include '*.jsonl' --include '*.car' --exclude '*' "$here/" "$work/state/"
cd "$work/state"

case "${1:-test}" in
  build) shift || true; blood build state_app.main -o "$work/bin/blood-state" --release "$@"; echo "$work/bin/blood-state" ;;
  *) blood "$@" ;;
esac
