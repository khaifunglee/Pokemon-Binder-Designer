#!/usr/bin/env bash
# Renders the App Store screenshots (1320x2868, no alpha) from raw phone captures.
# The captures are private and gitignored, so they are read from .superpowers/.
#   bash docs/store/screenshots/render.sh
# Needs ffmpeg and a Chromium headless shell (set CHROME to override the path).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
captures="$here/../../../.superpowers/store-captures"
chrome="${CHROME:-$(ls -d "$HOME"/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1)}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
encode() { node -p 'encodeURIComponent(process.argv[1])' "$1"; }

render() { # output name, capture, title, subtitle
  # A missing image would otherwise render as an empty phone.
  if [ ! -f "$captures/$2" ]; then echo "missing capture: $captures/$2" >&2; return 1; fi
  local url="file://$(node -p 'encodeURI(process.argv[1])' "$here/frame.html")?img=$(encode "file://$captures/$2")&title=$(encode "$3")&sub=$(encode "$4")"
  "$chrome" --headless --disable-gpu --hide-scrollbars --allow-file-access-from-files --user-data-dir="$work/$1" \
    --window-size=1320,2868 --virtual-time-budget=4000 --screenshot="$work/$1.png" "$url" 2>/dev/null
  ffmpeg -v error -y -i "$work/$1.png" -map_metadata -1 -vf format=rgb24 -frames:v 1 "$here/$1.png"
}

render 1-missing   template-binder.png "See what’s missing at a glance" "Owned cards in colour, missing cards in grey" &
render 2-colour    colour-sort.png "Sort your binder by colour"     "Preview every page before you apply" &
render 3-drag      drag.png "Drag cards into place"          "Hold a card at the edge to turn the page" &
render 4-move-list move-list.png "Then re-sort the real one"      "Step-by-step moves for your physical binder" &
for job in $(jobs -p); do wait "$job"; done
render 5-sorts     pokedex-sort.png "Pick a sort, tap Apply"         "Energy type, colour, rarity, number or set" &
render 6-checklist checklist.png "Check off every version"        "Normal, holo and reverse holo, set by set" &
render 7-home      home.png "All your binders in one place"  "No account, no ads" &
for job in $(jobs -p); do wait "$job"; done
