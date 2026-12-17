#!/bin/sh
# Dev tool: dumps the distinct card rarities of a catalogue DB as a sorted JSON
# string array, the fixture for src/lib/binder/__tests__/rarity.test.ts.
# Usage: scripts/export-catalogue-rarities.sh <path-to-pokebinder.db>
set -eu
if [ "$#" -ne 1 ]; then
  echo "usage: $0 <path-to-pokebinder.db>" >&2
  exit 1
fi
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
output="$repo_root/src/lib/binder/__fixtures__/catalogue-rarities.json"
sqlite3 -readonly -json "$1" "SELECT DISTINCT rarity FROM cards WHERE rarity IS NOT NULL ORDER BY 1" \
  | node -e 'const rows = JSON.parse(require("fs").readFileSync(0, "utf8")); process.stdout.write(JSON.stringify(rows.map((r) => r.rarity), null, 2) + "\n")' \
  > "$output"
echo "wrote $output"
