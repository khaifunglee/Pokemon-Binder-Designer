# Step 4b: CSV import adapters (design)

Date: 2026-12-08. Roadmap step 4b in `docs/idea.md` (decision D6). Builds on the step 4a
model (owned + `has_spares`, one card per pocket).

## Intent

Collectors keep their collection in other apps. Importing should get those cards into
PokéBinder correctly, so the user isn't re-entering hundreds of cards by hand. Until now the
three adapters were guessed from public descriptions; the user has now supplied real exports.
Checked against those files, the guessed formats are wrong for pkmnbindr (no column is
recognized, so the file imports nothing) and for the TCGplayer export the user has (a
different column set from the one guessed). This step locks each adapter against a real file
and changes where imported cards go in a binder.

## Goals

1. **Block placement, for every format.** An import's new pockets go in as one unbroken run,
   in file order, into the first stretch of free pockets long enough to hold all of them.
   This replaces today's "fill every empty pocket from the front", which scatters a large
   import into every hole.
2. **pkmnbindr adapter**, locked against the user's real binder export.
3. **TCGplayer adapter**, locked against the user's real TCGplayer app CSV export.
4. **Set-name matching** that survives the naming differences between platforms and TCGdex:
   a cleaner plus a small, hand-kept alias list (approach 1 below).
5. **Card-name fallback** when a collector number doesn't match (Classic Collection reprints
   carry their original numbers).
6. **Collectr best-effort**: recognize Collectr's documented column names through the generic
   reader, labelled unverified. No dedicated, file-locked adapter (the export needs Collectr
   Pro, which the user doesn't have).
7. Skip rows that aren't English Pokémon singles (sealed products, Japanese cards, other
   games) with a clear reason instead of a confusing "no match".

## Non-goals

- Pocket-for-pocket rebuild of a pkmnbindr binder (considered and dropped by the user on
  2026-12-08 in favour of the simpler block rule). pkmnbindr's `position` only sets order;
  its gaps are not reproduced.
- A dedicated Collectr adapter (backlog until a real export exists).
- TCGplayer's `.txt` mass-entry format (`2 Arboliva [DLR] 017/103`). Backlog: it carries less
  than the CSV.
- pkmnbindr's "export deck list" (plain text, not CSV).
- Accepting third-party converter output (e.g. CardCurrent) as a named format. Such files
  still need a raw Collectr export as input, so they don't get around the Pro paywall. The
  generic reader happens to read CardCurrent's columns; this isn't advertised.
- Fuzzy set-name matching; matching by TCGplayer product ID (see Approaches).
- Recording condition, grade, prices or notes from the files. Condition is parsed today but
  imported pockets get `condition = null` (4a behaviour); that stays.
- Importing Japanese cards or sealed products (the catalogue has neither).
- Schema changes. No migration, no backup changes.

## Anti-goals (a failure even if it works)

- A card silently marked owned under the **wrong** set or print. A reported miss ("set not
  recognized") is always better than a confident wrong match.
- An import that moves or overwrites cards already in the binder.
- An import that can grow the binder past the backup limits (`src/lib/import/limits.ts`
  still refuses it).
- A parser that can be made slow or unsafe by a crafted file (this is untrusted input).

## Constraints

- No schema or backup changes, so no `upgrades.ts` entry is needed (CLAUDE.md backup rule).
- Offline-first: matching uses only the local catalogue in SQLite. No network calls.
- Logic in pure functions under `src/lib/import/` with Jest tests; no React there.
- Untrusted input: keep the existing safeguards (`displayCsvText`, `displayCount`, the
  backup-size check, `errorSummary(e)` logging, no raw error text in alerts). New regexes
  must be anchored and linear (no nested quantifiers).
- `src/lib/import/__fixtures__/` holds the real files. Neither contains personal data
  (checked 2026-12-08), so they're committed as they are.
- 4a rules for what gets a pocket stay unchanged (see "Block placement").

## Approaches (set-name matching)

The user picked **approach 1** on 2026-12-08.

1. **Clean the name, then a hand-kept alias list (chosen).** Strip a platform code prefix,
   normalize case and punctuation, then look up a small list of known name differences
   (e.g. "Scarlet & Violet Base Set" → `sv01`). Predictable and testable; a wrong match can't
   happen silently. Cost: a new naming mismatch needs one line added, and the import summary's
   "set not recognized" makes that visible.
2. **Fuzzy matching.** No list to maintain, but it can confidently pick the wrong set:
   "30th Celebration Classic Collection" is close to both "30th Celebration" (`30th`) and
   "30th Classic Collection" (`30th-c`), which even share the code `30C`. Violates the main
   anti-goal.
3. **TCGplayer product IDs via TCGdex price data.** Only TCGplayer files carry them, and it
   needs a REST call per card. Breaks offline-first and the "prices only in template stats"
   rule.

Placement had its own choice. **Block rule for every format** was chosen over "block rule for
pkmnbindr only, fill every hole for the others". Speed doesn't separate them (both are one
pass over the binder's pockets; matching and writes cost the same), and one rule means one
code path.

## The real files

Stored in `.superpowers/real-exports/` (gitignored) and copied into
`src/lib/import/__fixtures__/` by this step.

### pkmnbindr: `pokemon-binder-import-pkmn-bindr-test-2026-12-08.csv`

```
position,card.id,card.name,card.set.id,card.set.name,card.set.series,card.number,card.artist,card.rarity,card.types,card.subtypes,card.nationalPokedexNumbers,card.reverseHolo
0,me6-017/103,Arboliva,me6,Delta Reign,Mega Evolution,017/103,Aliya Chen,Uncommon,Grass,Stage 2,930,false
```

- One row per filled pocket of one binder; `position` is the 0-based pocket index (position 2
  is absent: an empty pocket). No quantity column: two copies are two rows.
- The only variant data is `card.reverseHolo` (true/false).
- `card.set.id` is pokemontcg.io-style for older sets (`base1`, `sv4pt5`, `swsh10tg`) and
  pkmnbindr's own for newer ones (`me6`, `me55c`, `mcd26`). Japanese sets end in `_ja`
  (`m7_ja`).
- Some fields are empty (rarity on the McDonald's card; types on Trainers and Energy).

### TCGplayer: `Tcgplayer import test_120826_191043.csv`

```
Product ID,TCGplayer Id,Product Line,Set Name,Product Name,Title,Number,Rarity,Condition,Printing,TCG Market Price,TCG Direct Low,TCG Low Price With Shipping,TCG Low Price,Total Quantity,Add to Quantity,TCG Marketplace Price,Photo URL
727573,9618251,Pokemon,ME06: Delta Reign,Arboliva,,017/103,Uncommon,Near Mint,Normal,0.15,,,,,2,,https://…
```

- LF line endings, no trailing newline, no BOM.
- The count is in `Add to Quantity`; `Total Quantity` is empty in this export.
- `Set Name` often has a code prefix: `SWSH08: Fusion Strike`, `SV: Black Bolt`,
  `ME06: Delta Reign`, `ME: Mega Evolution Promo`. Some have none: `Base Set`, `Aquapolis`.
- Sealed product: `Condition = Unopened`, empty `Number` and `Rarity`.
- Japanese cards: `Product Line = Pokemon Japan`, `Condition = Near Mint - Japanese`.
- `Printing` values seen: `Normal`, `Holofoil`, `1st Edition`.
- The TCGplayer app allows only one variant per card in a collection; that's the app's limit,
  not the file's.

The `.txt` export of the same collection and CardCurrent's sample files
(`*-converted.csv`) are in the same folder for reference only.

### Ground truth (expected results, from the user's lists checked against the catalogue)

**pkmnbindr** (22 rows) → 16 pockets, 2 prints marked spares, 1 problem, 1 skip:

| Rows | Expected |
|---|---|
| Arboliva `me6` 017 ×2 (reverseHolo false) | `me06` 017 normal, **spares** (one pocket) |
| Arboliva `me6` 017 (reverseHolo true) | `me06` 017 reverseHolofoil |
| Arboliva `sv4pt5` 104 | `sv04.5` 104 holofoil |
| Arboliva `sv1` 23 | `sv01` 023 holofoil |
| Alakazam `base1` 1 ×4 | `base1` 1 holofoil, **spares** (one pocket). The user owns four different prints (1st Ed shadowless, shadowless, unlimited, 4th print); neither the file nor the catalogue can tell them apart. |
| Electivire `me6` 108/103 | `me06` 108 holofoil |
| Kingdra `swsh10tg` TG03 | `swsh10tg` TG03 holofoil |
| Pikachu & Zekrom-GX, "30th Celebration: Classic Collection" 33/181 | `30th-c` 008 (alias + name fallback) |
| Meganium `mep` 001 | `mep` 001 holofoil |
| Pikachu `mcd26` 004/015, "McDonald's Collection 2026" | problem: set not recognized (not in TCGdex yet) |
| Farfetch'd `sv6` 132 | `sv06` 132 normal |
| Professor's Research `sv9` 155 | `sv09` 155 normal |
| Nidoran♀ `me6` 055/103 | `me06` 055 normal |
| Nidoran ♂ `sv3pt5` 32 | `sv03.5` 032 normal |
| Excadrill ex `zsv10pt5` 46 | `sv10.5b` 046 holofoil |
| Mew VMAX, Classic Collection 114/264 | `30th-c` 026 (alias + name fallback) |
| Basic Grass Energy `mee` 001 | `mee` 001 normal |
| Treecko `m7_ja` 6 | skipped: Japanese card |

**TCGplayer** (19 rows) → 16 pockets, 1 print marked spares, 3 skips:

| Row | Expected |
|---|---|
| 30th Celebration Ultra-Premium Collection [Night] | skipped: sealed product |
| Treecko, Pokemon Japan | skipped: Japanese card |
| Pikachu - 020/M-P (McDonald's), Pokemon Japan | skipped: Japanese card |
| Mew VMAX, SWSH08: Fusion Strike 114/264 | `swsh8` 114 holofoil |
| Excadrill ex, SV: Black Bolt 046/086 | `sv10.5b` 046 holofoil |
| Nidoran M, Aquapolis 096/147 | `ecard2` 96 normal |
| Nidoran F, Rising Rivals 71/111 | `pl2` 71 normal |
| Professor's Research [Professor Juniper], Shining Fates 060/072 | `swsh4.5` 60 normal |
| Farfetch'd, SWSH09: Brilliant Stars 115/172 | `swsh9` 115 normal |
| Meganium - 001, ME: Mega Evolution Promo | `mep` 001 holofoil (alias) |
| Pikachu & Zekrom GX, ME: 30th Celebration Classic Collection 33/181 | `30th-c` 008 holofoil (alias + name fallback) |
| Kingdra, SWSH10: Astral Radiance Trainer Gallery TG03/TG30 | `swsh10tg` TG03 holofoil |
| Electivire, ME06: Delta Reign 108/103 | `me06` 108 holofoil |
| Alakazam, Base Set 001/102 | `base1` 1 holofoil |
| Alakazam, Legendary Collection 001/110 | `lc` 1 holofoil |
| Alakazam, Base Set 2 001/130 | `base4` 1 holofoil |
| Arboliva, SV01: Scarlet & Violet Base Set 023/198 | `sv01` 023 holofoil (alias) |
| Arboliva, SV: Paldean Fates 104/091 | `sv04.5` 104 holofoil |
| Arboliva, ME06: Delta Reign 017/103, quantity 2 | `me06` 017 normal, **spares** |

These tables become the adapters' tests: each row must resolve to exactly that card and
variant (or that skip/problem reason), not just "parse without error".

## Design

### 1. Format detection (`src/lib/import/formats.ts`)

Header signatures, checked in this order:

| Format | Signature (lowercased headers) |
|---|---|
| `pkmnbindr` | has `position` and `card.id` |
| `tcgplayer` | has `product line`, `set name`, `product name` and `printing` (the real app export) |
| `tcgplayer` | has `simple name`, `set code` and `printing` (the older layout CardCurrent documents; kept, unverified) |
| `collectr` | has `product name` and (`variance` or `card condition`), unverified |
| `generic` | anything else, mapped by header synonyms |

The old pkmnbindr guess (`variant` + `number`) is removed. Today it wrongly claims
CardCurrent-style files; they fall through to `generic` instead.

### 2. Column mapping

The existing `HEADER_SYNONYMS` mechanism stays; new synonyms are added. Where a format needs
more than a synonym (pkmnbindr's boolean variant, TCGplayer's two quantity columns), the
parser has a small format-specific step.

- **pkmnbindr:** `card.name` → name, `card.set.id` → setCode, `card.set.name` → setName,
  `card.number` → number, `card.reverseHolo` `true` → variant hint `reverseHolofoil`, else no
  hint (the card's default variant). Quantity is 1 per row. `position` sets row order.
- **TCGplayer (app export):** `Product Name` → name, `Set Name` → setName, `Number` → number,
  `Printing` → variant, `Condition` → condition. Quantity: `Total Quantity` when it holds a
  number, else `Add to Quantity`. *(My call: in a seller-style export `Total Quantity` is
  the stock on hand and `Add to Quantity` a delta; in this collection export only `Add to
  Quantity` is filled.)*
- **Collectr (unverified):** `Product Name` → name, `Set` → setName, `Card Number` → number,
  `Variance` → variant, `Card Condition` → condition, `Quantity` → quantity, `Category` used
  only for the skip rule. Column names come from CardCurrent's guide
  (https://cardcurrent.app/collectr-csv-export/, read 2026-12-08); no real file exists.
- **Generic:** today's synonyms plus `card condition`, `variance`, and `game`/`category`/
  `product line` for the skip rule.

### 3. Rows that aren't English Pokémon singles

Skipped at parse time, each with its own reason in `ParsedImport.skipped`:

| Rule | Reason shown |
|---|---|
| `Product Line`, `Category` or `Game` present and not Pokémon (case-insensitive `pokemon`/`pokémon`, optional trailing ` TCG`) | "not a Pokémon card" |
| `Product Line`/`Category` contains `Japan`, or `Condition` ends with `- Japanese`, or pkmnbindr set id ends with `_ja` | "Japanese card" |
| `Condition` is `Unopened`, or a TCGplayer row has neither a number nor a rarity | "sealed product" |
| quantity below 1 (Collectr's sold cards have 0) | existing "bad quantity" reason |

The preview shows skips as a count today. *My call:* show the per-reason breakdown
("3 skipped: 2 Japanese, 1 sealed") so the user isn't left guessing.

### 4. Set resolution (`resolveSetRef`, `src/lib/import/resolve.ts`)

For each candidate value (set code first, then set name), in order:

1. Exact match on TCGdex set id, ptcgo code or name (case-insensitive), as today.
2. Cleaned set name: drop a leading platform code prefix matching
   `^[A-Z0-9]{1,8}:\s+` (uppercase only, so `SWSH08: Fusion Strike` → `Fusion Strike` but
   pkmnbindr's `30th Celebration: Classic Collection` is untouched), lowercase, `&` → `and`,
   remove punctuation, collapse spaces. Compare to cleaned TCGdex names.
3. Alias list: a new `src/lib/import/setAliases.ts`, a plain map from cleaned platform name
   to TCGdex set id. Initial entries, all from the real files:

| Platform name (cleaned) | TCGdex set |
|---|---|
| `scarlet and violet base set` | `sv01` |
| `mega evolution promo` | `mep` |
| `mega evolution black star promos` | `mep` |
| `30th celebration classic collection` (both platforms, after cleaning) | `30th-c` |
| `mega evolution energies` | `mee` |

An alias that points at a set id missing from the catalogue resolves to nothing (and a test
checks every alias target against a catalogue snapshot so a typo fails CI, not the user).

A ptcgo code shared by two sets (`30C` is both `30th` and `30th-c`) must not resolve by code:
an ambiguous code match is treated as no match, and resolution continues with the name.

### 5. Card matching (`matchCardInSet`)

Unchanged first step: collector number match (leading zeros ignored), name as tie-breaker.

**Name fallback, reprint sets only** (user decision 2026-12-08). When the number finds no
card **and** the set is on a short "reprints with original numbers" list, match on a
normalized name, unique within the set. The list lives next to the set aliases
(`setAliases.ts`) and starts with:

| Set | Why |
|---|---|
| `30th-c` 30th Classic Collection | catalogue numbers 001–030; platforms print the originals (`33/181`, `114/264`) |
| `cel25cc` Celebrations Classic Collection | catalogue numbers `CC001`–`CC025`; the cards print their originals (e.g. `2/102`) |

In every other set, a number that finds nothing stays a problem ("no card"). *Why:* a
catalogue can be missing a card (e.g. a secret rare TCGdex hasn't added yet); a global name
fallback would then pick a same-named regular print and mark the wrong card owned with no
warning.

Name normalization: lowercase; `-GX`/`-EX` style hyphens → space; `♂`/` M` suffix and
`♀`/` F` suffix unified; bracketed or parenthesized suffixes compared without brackets
(`[Professor Juniper]` = `(Professor Juniper)`); collapse spaces. If the name matches zero
or several cards, it stays a problem ("no card" / "ambiguous").

The fallback only runs when the number found nothing, so it can't override a number match.
*Known limit:* if an original number happens to collide with a different card's number in
a reprint set, the number match wins and the wrong card is chosen. The 30th Classic
Collection has 30 cards and the two real cases use 33 and 114, so this doesn't occur in the
real files; the builder may add a name-agreement check for reprint sets if cheap (see "Left
to the builder").

**Variant choice** (user decision 2026-12-08):

1. The row's hint, if the card has that variant.
2. *1st Edition follows the card's finish:* a `1stEditionNormal` hint on a card that has
   `1stEditionHolofoil` but not `1stEditionNormal` uses `1stEditionHolofoil` (and the
   reverse). TCGplayer's `Printing = 1st Edition` means "the 1st Edition of this card", not
   "non-holo". So a 1st Edition Base Set Alakazam (`base1-1`: `holofoil`,
   `1stEditionHolofoil`) imports as `1stEditionHolofoil`, not unlimited holo.
3. Otherwise the card's first variant, **with a warning**. Applies when the row names a
   variant the card doesn't have, or a value the parser doesn't recognize (e.g. Collectr's
   `Alternate Art`). The row still imports. The preview lists it: "imported as Holo,
   because 1st Edition isn't listed for this card". The user can add the variant by hand
   from the checklist (existing feature). No hint at all (e.g. pkmnbindr
   `reverseHolo = false`) is not a mismatch and gives no warning.

The import never adds a variant to a card by itself (`manual_variants` is only written by
the user; CLAUDE.md "never infer variants").

`CardMatch`'s matched result gains an optional variant warning. The preview shows the warning
rows in their own section, next to the problems.

### 6. Block placement (`src/lib/import/` + `applyImport`)

What needs a pocket is unchanged from 4a (`planImport`): one pocket per print, duplicates
in the file mark spares instead of taking pockets, prints already in the binder are left
out, and with variant stacking on a card's variants share one pocket. Call the resulting
count **N**.

New pure function (e.g. `findImportBlock`) in `src/lib/import/`:

- Input: the binder's pockets in page-then-slot order (empty or not), and N.
- Pockets are treated as one sequence across pages, so a run may cross a page boundary
  *(my call: a physical binder's pockets are read in that order, and requiring a run to fit
  on one page would push most imports to the end)*.
- Output: the first run of ≥ N consecutive empty pockets. If there is none: the run that
  starts right after the binder's last filled pocket (pocket 0 for an empty binder) plus the
  number of pocket slots to append, which become new pages at the end.
- N = 0: nothing placed, no pages added.

`applyImport` uses that run instead of "every empty pocket from the front". The backup-limit
check runs before any write, exactly as today. Everything stays one synchronous
transaction.

Rows keep file order for placement. For pkmnbindr, rows are first sorted by `position`
(numeric, stable; rows with a missing or non-numeric position keep their file order after
the rest).

### 7. Import screen (`src/features/import/ImportScreen.tsx`)

- Idle hint text: describe the block rule ("Cards go in together, in file order, in the
  first gap big enough for them, or after your last card") and that Collectr is best-effort.
- Format label in the preview: `pkmnbindr`, `TCGplayer`, `Collectr (unverified)`, `Other CSV`.
- Completion alert adds where the cards went: "Placed on pages X–Y".
- Skipped-row breakdown by reason (section 3).
- The "(downloading sets as needed)" spinner text and the "Downloads referenced sets on
  demand" comment in `resolveImport` are stale since step 2's catalogue sync; fix the
  wording while touching these files.

### 8. Fixtures and tests

- Replace `__fixtures__/pkmnbindr.csv` and `__fixtures__/tcgplayer.csv` with the real files
  (renamed to those names). Keep the old reconstructed TCGplayer file as
  `tcgplayer-legacy-reconstructed.csv` for the older layout.
- Replace `__fixtures__/collectr.csv` with `collectr-reconstructed.csv` built from
  CardCurrent's documented column names, including a sold row (quantity 0), a non-Pokémon
  row and a graded row.
- Ground-truth tests from the tables above. They need catalogue rows: use a small checked-in
  catalogue snapshot (the sets and cards the fixtures reference, pulled from the local
  catalogue), not the network.
- Unit tests for `findImportBlock` (first fitting gap, gap too small is skipped, run across a
  page boundary, no gap → after the last card with appended pockets, empty binder, N = 0,
  the "card on page 10, pages 2–9 empty" case the user raised).
- Unit tests for set-name cleaning, the alias list, ambiguous ptcgo codes, and name
  normalization.
- Unit tests for the reprint-only name fallback (fires in `30th-c`/`cel25cc`; a missing
  number in any other set stays a problem even when a same-named card exists) and for
  variant choice (exact hint, 1st Edition finish rule both ways, unknown hint → default +
  warning, no hint → default without warning).
- The ground-truth pocket counts (16 for each file) assume variant stacking **off**; with
  it on, pkmnbindr gives 15 (the two Arboliva `me06` 017 variants share a pocket). Test both.
- Skip-rule order: the Japanese check runs before the "not a Pokémon card" check, so
  `Product Line = Pokemon Japan` gets the Japanese reason.
- Existing import tests updated where the placement rule changes their expectations.

### 9. Docs

- `docs/idea.md`: D6 updated (pkmnbindr + TCGplayer locked; Collectr best-effort; block
  rule). D17 and roadmap step 8: the 60fps pass uses the synthetic 3,000-row file (or a
  bigger one) instead of imported Collectr data. Backlog: dedicated Collectr adapter (needs a
  real export), TCGplayer `.txt` mass-entry format.
- `PROGRESS.md` and `docs/architecture.md` updated as usual.

## Left to the builder

- Exact function names and file split inside `src/lib/import/`.
- Whether the format-specific steps live in `formats.ts` or one small file per format.
- How the catalogue snapshot for tests is stored (JSON fixture or SQL seed), as long as it's
  generated from the real catalogue and small.
- Whether to add a name-agreement check to number matches in reprint sets (section 5), if it
  doesn't break a ground-truth row.
- The test catalogue snapshot may be generated from the Simulator's `pokebinder.db` (read a
  copy, never the live file).
- Wording of skip reasons and alerts, within the rule that raw error text is never shown.

## Process

Spec → plan (`docs/superpowers/plans/`) → user approval → execution (subagent-driven, as in
4a) → whole-branch review with the user's `code-reviewer` + `security-auditor` (import is
untrusted input) → Simulator check with a checklist page → PR on approval.
