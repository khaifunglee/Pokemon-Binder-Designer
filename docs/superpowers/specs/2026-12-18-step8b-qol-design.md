# Step 8b: Quality-of-life improvements: design

Date: 2026-12-18. Branch: `feat/step8b-qol` (stacked on `chore/step8a-fixes`). Roadmap step 8b.

## 1. Intent

Small changes the user hits every day while collecting: finding a card fast, seeing binders at a
glance, a colour sort that keeps the chase cards together, a popular binder layout, getting data
out as a file, and ordering stats lists. The user decided each item on 2026-12-18.

**Success:** "seismitoad 105/086" finds Seismitoad from Black Bolt in the add-card picker and the
checklist; the home page shows kind labels, counts, filters, sorts and a search; a Colour sort
puts full-art cards on pages ahead of framed cards; a 4x3 binder works everywhere a 3x4 does;
a binder or the whole collection exports as a CSV that re-imports into the app.

## 2. Goals

### 2.1 Search (Q3)
- One search parser in `src/lib/search.ts` (pure, tested) splits a query into:
  - a **number** token: `105`, `105/086`, `TG12`, `SWSH050`, `GG01` (digits, optionally with a
    letter prefix, optionally `/total`);
  - **words**: everything else.
- A card matches when every word appears in the card name **or** the set name **or** the set's
  `ptcgoCode` (case- and accent-insensitive, as `likePattern` normalises today), and, if a number
  was given, the card number equals it (leading zeros ignored: `5` = `005`; prefix must match), and
  if `/total` was given, the set's `printedTotal` equals the total.
- A `/total` filters on `printedTotal` only when given; prefixed numbers (TG12, GG01, SWSH050)
  match without a total. `ptcgoCode` is nullable and simply doesn't match when null.
- A bare number-like token with no `/total` (`151`, `sv3`) is also tried as a word: it matches the set
  code, the set id and whole words in set and card names, as well as the collector number.
  Words are space-delimited, so `151` does not match "Scarlet & Violet—151" or "(151)".
- Ordering: cards whose name contains all the words rank above cards matched only through the set
  name/code; then newest set first, then collector number. Limit 50 as now. *My call.*
- Where it appears:
  - **Add-card picker** sets screen (`PickerSetsScreen`): replaces today's name-only search; the
    placeholder reads "Search name, set or number (e.g. Pikachu 025/165)".
  - **Checklists** sets screen (`ChecklistSetsScreen`): new search bar with the same parser;
    results show as checklist-style rows (tap toggles owned, long-press opens the variant menu,
    as in a set checklist) with the set name on each row. *My call:* toggling in place is faster
    than opening the set.
  - **Inside one set** — the checklist set screen (`ChecklistScreen`, user request) and the picker's
    cards screen (`PickerCardsScreen`, my call for consistency): a search bar that filters that
    set's rows by name or number, in memory (no SQL; the set is already loaded).
- Searches only the downloaded catalogue (offline-first), as today.

### 2.2 Colour sort: full art before framed (user decision)
- Inside each colour group, cards split into two tiers by rarity bucket (`src/lib/binder/rarity.ts`):
  - **Full art:** buckets 3–6 (Ultra Rare / full art trainer, Illustration Rare, Special
    Illustration Rare, Hyper / Secret / Gold).
  - **Framed:** buckets 0–2 and 7 (common … ex/V, promos, unknown, no rarity).
- Full-art tier first, then framed. Each tier keeps today's order (hue, light → dark, release
  order). Both tiers stay inside the group's pages; the tier boundary does **not** start a new page.
- Known gap, accepted: a full-art promo (rarity "Promo") lands in the framed tier. Per-card colour
  fixes don't change tiers.
- Energy type, Pokédex and Rarity sorts are unchanged (user: "fine").
- This is a sort-order change only: no migration, no backup change. Saved plans built before the
  update are refused by the fingerprint check, as today.

### 2.3 4x3 layout (user decision: 4 columns × 3 rows)
- Add `'4x3': { rows: 3, cols: 4, slotsPerPage: 12 }` to `src/lib/binder/layout.ts` and
  `BINDER_LAYOUTS` in `src/db/schema.ts`. Layout names are columns × rows, as the existing `3x4`.
- Every layout picker lists it (new binder, template create). Page grid, drag & drop, mirror
  capture, the move list, export and the card-move animation must handle 4 columns × 3 rows
  (pocket size follows the narrower dimension).
- The `layout` column has no CHECK constraint, so no schema change is needed. But the backup
  schema version is `journal.entries.length` (`src/lib/backup/format.ts`), so to make an older app
  refuse a backup containing `4x3` with its "made by a newer version" message (instead of
  "damaged"), add a **no-op custom Drizzle migration** (`npx drizzle-kit generate --custom`, a
  comment-only SQL file) with an identity `UPGRADES` entry, and a validator test with a `4x3`
  binder. *My call* (builder check).
- 4x3 works in every binder kind, including 8d's flexible templates (drag, move list).

### 2.4 Home page (Q4: counts from the collection)
- Each binder row shows a small **Template** or **Collection** label.
- A summary line at the top: "N binders · M cards owned", where M = rows in `collection`
  (each card + variant once).
- A filter control: **All / Template / Collection**.
- A sort control: **Last modified** (default), **Date created**, **Name (A–Z)**.
- A search field filtering by binder name (in memory).
- Filter and sort choices persist in `app_settings` (not backed up: UI preference). *My call.*
- **"Last modified" must mean it:** today only some writes bump `binders.updated_at`; placing,
  moving, swapping and clearing cards and mirror capture bump it only from the UI layer
  (`touchBinder`, outside the write). Move the bump into the db services, inside the write's
  transaction (8a has made those transactions synchronous), and drop the UI calls. User actions
  bump it; automatic template pocket sync (new cards appended, auto-fill from the collection) does
  **not**, so the home list doesn't reorder by itself. *My call* (builder check).

### 2.5 CSV export (Q5)
- **Per binder:** binder menu → "Export as CSV" (collection and template binders). Collection
  binder: one row per placed card + variant (duplicates as Total Quantity > 1). Template binder:
  one row per owned pocket.
- **Whole collection:** Settings → "Export collection as CSV": one row per `collection` row.
- **Format:** TCGplayer-app columns that our TCGplayer adapter detects:
  `Product Line, Set Name, Product Name, Number, Rarity, Condition, Printing, Total Quantity`.
  - Product Line `Pokemon`; Set Name = TCGdex set name; Number = `NNN/TTT` using `printedTotal`
    (raw number if there's no printed total or the number has a letter prefix); Condition `Near
    Mint`; Printing from the variant (Normal, Holofoil, Reverse Holofoil, 1st Edition…, mapped by
    the inverse of the import's variant mapping); Total Quantity 1, or 2 when `has_spares`
    (collection export only; a binder export counts its pockets).
- **Round-trip test:** an exported file re-imported through `resolveImport` matches every row
  with no problems.
- Shared via the share sheet (`expo-sharing`), as backup export does. Field values are CSV-escaped
  (RFC 4180) and values starting with `=`, `+`, `-`, `@` are prefixed with `'` (spreadsheet formula
  injection).
- PNG page export stays.

### 2.6 Stats sort (Q6)
- Template stats' missing list gets a sort control: **Set + number** (default), **Price high → low**,
  **Price low → high**, **Pokédex number**, **Print date (newest first)**, **Name**.
- Unpriced cards go last in both price sorts. Ties fall back to set + number.
- The pure comparator lives in `src/lib/` and is reused by 8c's owned list.

## 3. Non-goals
Prices on collection binders (8c). Searching cards not yet downloaded. A wishlist / star (backlog).
Set images missing in checklists (backlog, with #10). Landscape.

## 4. Anti-goals
A search that hits the network. A home page that slows down with many binders (counts come from
one query each). A CSV that silently drops cards (every row exported or the export fails with an
alert).

## 5. Approaches
- **Search:** one SQL query built from the parsed tokens with parameterised LIKE clauses
  (chosen) vs. loading the catalogue into memory (20k+ rows on the JS thread) vs. SQLite FTS5
  (needs a new virtual table and migration for little gain at this size).
- **Colour tiers:** by rarity bucket (chosen; no new data) vs. a "full art" flag from image
  analysis (no reliable signal) vs. a hand list.
- **CSV format:** TCGplayer columns (chosen by the user) vs. an app-specific format (re-imports but
  no other app reads it).

## 6. Left to the builder
Control styling (segmented control vs. OptionSheet for sort/filter; >3 choices must use
OptionSheet), helper names, the exact printing-name map (must invert the import's mapping).

## 7. Verification
As 8a (tests, tsc, lint, export, reviews; `security-auditor` because CSV export and search take
input). Simulator checklist section 8b. PR opened against `chore/step8a-fixes`, not merged.
