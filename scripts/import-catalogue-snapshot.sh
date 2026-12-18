#!/usr/bin/env bash
# Regenerates src/lib/import/__fixtures__/catalogue-snapshot.json from the
# app's SQLite catalogue (iOS Simulator). The live database is never opened:
# it is copied (with its -wal and -shm) to a temp dir and only the copy is read.
#
#   bash scripts/import-catalogue-snapshot.sh [path/to/pokebinder.db]
#
# Without an argument the booted Simulator's Expo Go container is searched, and the
# script stops unless exactly one pokebinder.db is found (pass the path to pick one).
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
output="$repo_root/src/lib/import/__fixtures__/catalogue-snapshot.json"
card_sets="me06 sv04.5 sv01 base1 swsh10tg 30th 30th-c cel25 cel25cc mep sv06 sv09 sv03.5 sv10.5b mee swsh8 ecard2 pl2 swsh4.5 swsh9 lc base4"

if [ $# -ge 1 ]; then
  source_db="$1"
else
  container="$(xcrun simctl get_app_container booted host.exp.Exponent data)"
  matches="$(find "$container/Documents/ExponentExperienceData" -name pokebinder.db -path '*SQLite*')"
  match_count="$(printf '%s' "$matches" | grep -c . || true)"
  if [ "$match_count" -ne 1 ]; then
    echo "expected exactly one pokebinder.db in the Simulator, found $match_count; pass the path as the first argument" >&2
    if [ "$match_count" -gt 1 ]; then printf '%s\n' "$matches" >&2; fi
    exit 1
  fi
  source_db="$matches"
fi
if [ ! -f "$source_db" ]; then
  echo "database not found: $source_db" >&2
  exit 1
fi

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

cp "$source_db" "$work_dir/pokebinder.db"
for suffix in -wal -shm; do
  if [ -f "$source_db$suffix" ]; then
    cp "$source_db$suffix" "$work_dir/pokebinder.db$suffix"
  fi
done

in_list=""
for set_id in $card_sets; do
  in_list="$in_list${in_list:+,}'$set_id'"
done

sqlite3 -json "$work_dir/pokebinder.db" \
  "SELECT id, name, ptcgo_code AS ptcgoCode FROM sets ORDER BY id" > "$work_dir/sets.json"
sqlite3 -json "$work_dir/pokebinder.db" \
  "SELECT set_id AS setId, id, name, number, variants FROM cards WHERE set_id IN ($in_list) ORDER BY set_id, id" > "$work_dir/cards.json"

node -e '
const fs = require("fs");
const [setsPath, cardsPath, outPath] = process.argv.slice(1);
const sets = JSON.parse(fs.readFileSync(setsPath, "utf8"));
const rows = JSON.parse(fs.readFileSync(cardsPath, "utf8"));
const cards = {};
for (const row of rows) {
  (cards[row.setId] ??= []).push({
    id: row.id,
    name: row.name,
    number: row.number,
    variants: JSON.parse(row.variants),
  });
}
fs.writeFileSync(outPath, JSON.stringify({ sets, cards }));
console.log(sets.length + " sets, " + rows.length + " cards in " + Object.keys(cards).length + " card sets");
' "$work_dir/sets.json" "$work_dir/cards.json" "$output"
