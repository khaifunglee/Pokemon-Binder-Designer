# Step 4b: CSV Import Adapters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lock the pkmnbindr and TCGplayer importers against the user's real exports, add a best-effort Collectr path, and place every import as one unbroken block of pockets.

**Architecture:** Parsing (`formats.ts`), set/card matching (`resolve.ts` + new `setAliases.ts`) and block placement (new `block.ts`) are pure functions under `src/lib/import/`. A new pure `resolveRows` does all matching from in-memory catalogue data, so the ground-truth tests run against a checked-in catalogue snapshot with no database. `src/db/importService.ts` loads the catalogue and calls these. No schema or backup changes.

**Tech Stack:** TypeScript strict, Jest, drizzle + `node:sqlite` test helper (`src/db/__tests__/helpers/nodeSqliteDb.ts`), React Native (one screen).

**Spec:** `docs/superpowers/specs/2026-12-08-step4b-import-adapters-design.md` (read it; its "Ground truth" tables are the acceptance tests).

## Global Constraints

- No schema change, no migration, no `src/lib/backup/upgrades.ts` entry.
- `src/lib/` imports nothing from React or `src/db/`.
- No network calls anywhere in import.
- Untrusted input: never index a plain object with a file-supplied string unless it's an own key (`Object.hasOwn`); new regexes anchored, no nested quantifiers; on-screen file text goes through `displayCsvText`, counts through `displayCount`; alerts never show raw error text (log `errorSummary(e)` only).
- The import never writes `cards.manual_variants`.
- Pocket rules from 4a are unchanged (`planImport`): one pocket per print, duplicates mark spares, prints already in the binder are skipped, stacking shares a pocket per card.
- Conventional commits, one logical change each, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Branch: `feat/step4b-import-adapters`.
- Each task ends green on: `npx tsc --noEmit`, `npm test`, `npm run lint` (0 errors).

## Review Focus

1. **Header or variant cell named `constructor` / `__proto__`.** Today `HEADER_SYNONYMS[key]` and `VARIANT_SYNONYMS[raw]` are plain-object lookups, so such a cell returns a prototype member. Expected: treated as unknown. Test in Task 2.
2. **A pkmnbindr file whose `position` values are out of order, duplicated, or non-numeric.** Expected: stable sort by numeric position; bad positions keep file order after the rest; no row is dropped. Test in Task 3.
3. **A block that exactly fills the binder's tail, or a binder whose only free pockets are a too-short tail.** Expected: exact fit adds no pages; a short tail is used and topped up with new pages, never skipped past. Test in Task 1.
4. **A TCGplayer row with a blank `Add to Quantity` and blank `Total Quantity`.** Expected: one copy (same as today's empty quantity cell), not a skip. Test in Task 4.
5. **A file mixing CRLF line endings and a UTF-8 BOM in front of `position`.** Expected: still detected as pkmnbindr. Test in Task 3 (check whether `parseCsv` already strips the BOM; if not, strip it in `parseImportCsv`).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/import/block.ts` (new) | `findImportBlock`: where the import's pockets go |
| `src/lib/import/formats.ts` | Header detection, per-format column mapping, skip rules |
| `src/lib/import/types.ts` | `ImportRow` (+ `variantRaw`), `SkipKind`, `ParsedImport.skipped` kinds, `ImportResolution` types moved here |
| `src/lib/import/setAliases.ts` (new) | `SET_ALIASES`, `ORIGINAL_NUMBER_REPRINT_SETS`, `cleanSetName` |
| `src/lib/import/resolve.ts` | `resolveSetRef`, `normalizeCardName`, `matchCardInSet`, `chooseVariant`, new pure `resolveRows`, `planImport` (unchanged) |
| `src/lib/import/display.ts` | `formatLabel`, `skipBreakdownText`, `variantWarningText` |
| `src/db/importService.ts` | Loads catalogue, calls `resolveRows`; `applyImport` uses `findImportBlock` |
| `src/features/import/ImportScreen.tsx` | Copy, skip breakdown, warnings section, page range |
| `src/lib/import/__fixtures__/` | Real files, reconstructed Collectr + legacy TCGplayer, `catalogue-snapshot.json` |

---

### Task 1: Block placement

**Files:**
- Create: `src/lib/import/block.ts`, `src/lib/import/__tests__/block.test.ts`
- Modify: `src/db/importService.ts` (`applyImport`, `ImportApplyResult`)
- Test: `src/db/__tests__/step4aServices.test.ts` (`describe('applyImport')`), or a new `src/db/__tests__/importBlock.test.ts` reusing the same helpers

**Interfaces:**
- Produces: `findImportBlock(pockets: readonly { cardId: string | null }[], blockSize: number): ImportBlock | null` with `interface ImportBlock { startIndex: number; pocketsToAppend: number }`. `startIndex` is an ordinal into `pockets` (page-then-slot order) and may equal `pockets.length`. Returns `null` when `blockSize <= 0`.
- Produces: `ImportApplyResult` gains `firstPage: number | null; lastPage: number | null` (1-based page ordinals within the binder; `null` when nothing was placed).

- [ ] **Step 1: Write failing unit tests** in `block.test.ts`. Use `const p = (s: string) => [...s].map((c) => ({ cardId: c === 'x' ? 'c' : null }))`, where `x` = filled and `.` = empty:
  - `findImportBlock(p('x..x...x'), 3)` → `{ startIndex: 4, pocketsToAppend: 0 }` (first gap too small, second fits)
  - `findImportBlock(p('x..x..'), 2)` → `{ startIndex: 1, pocketsToAppend: 0 }` (first fitting gap wins)
  - `findImportBlock(p('xx.x..'), 3)` → `{ startIndex: 4, pocketsToAppend: 1 }` (short tail is used and topped up)
  - `findImportBlock(p('x...'), 3)` → `{ startIndex: 1, pocketsToAppend: 0 }` (exact tail fit)
  - `findImportBlock(p(''), 4)` → `{ startIndex: 0, pocketsToAppend: 4 }` (empty binder, no pockets)
  - `findImportBlock(p('....'), 2)` → `{ startIndex: 0, pocketsToAppend: 0 }`
  - User's case: 9 pockets per page, card only on page 10 (`'x' + '.'.repeat(8)` + `'.'.repeat(72)` + `'x' + '.'.repeat(8)`), size 20 → `{ startIndex: 1, pocketsToAppend: 0 }` (runs cross page boundaries)
  - Same layout, size 100 → starts right after the page-10 card: `{ startIndex: 82, pocketsToAppend: 92 }`
  - `findImportBlock(p('x.'), 0)` → `null`

- [ ] **Step 2: Run** `npx jest src/lib/import/__tests__/block.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `findImportBlock`** in `block.ts`: one pass tracking the current empty run; the first run reaching `blockSize` wins. Otherwise start = index after the last filled pocket (0 if none), append = `max(0, blockSize - (pockets.length - start))`. Doc comment says why runs cross pages (the spec's section 6).

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Write failing DB tests** for `applyImport` (seed a `'3x3'` binder with `seedBinder`, then `fillSlot`):
  - 2 pages, filled pockets at ordinals 0 and 3, importing 3 new prints → they land at ordinals 4, 5, 6; ordinals 1 and 2 stay empty; `pagesAdded` 0; `firstPage` 1, `lastPage` 1.
  - 1 page with every pocket (ordinals 0–8) filled, importing 3 prints → ordinals 9–11 on a new page 2; `pagesAdded` 1; `firstPage` 2, `lastPage` 2.
  - Import where every print is already in the binder → nothing placed, `firstPage`/`lastPage` null, owned still marked.
  - The existing backup-limit refusal test still passes, with the limit now computed from `pocketsToAppend`.
  - Update existing `applyImport` tests whose expectations assumed "fill every empty pocket from the front"; change each expected ordinal to the block position and say so in the commit body.

- [ ] **Step 6: Run** `npx jest src/db/__tests__`. Expected: the new tests FAIL.

- [ ] **Step 7: Change `applyImport`.** Call `findImportBlock(pockets, plan.placements.length)`. Targets = `pockets.slice(start, start + N)` plus `appendPagesForSlotsSync(tx, binderId, pocketsToAppend)` when `pocketsToAppend > 0`. Compute `pagesAdded` as `Math.ceil(pocketsToAppend / slotsPerPage)`. Keep the `growthFitsBackup` check before any write. Page ordinals: `Math.floor(start / slotsPerPage) + 1` and `Math.floor((start + N - 1) / slotsPerPage) + 1`. Update the function's doc comment.

- [ ] **Step 8: Run** `npx jest src/db src/lib/import`, then `npx tsc --noEmit`. Expected: PASS.

- [ ] **Step 9: Commit:** `feat: place imported cards as one block of consecutive pockets`

---

### Task 2: Parser foundations — safe lookups, skip kinds, format detection, Collectr and generic

**Files:**
- Modify: `src/lib/import/formats.ts`, `src/lib/import/types.ts`
- Create: `src/lib/import/__fixtures__/collectr-reconstructed.csv`; rename `__fixtures__/tcgplayer.csv` → `__fixtures__/tcgplayer-legacy-reconstructed.csv` (`git mv`); delete `__fixtures__/collectr.csv`
- Test: `src/lib/import/__tests__/formats.test.ts`

**Interfaces:**
- Produces in `types.ts`:
  - `ImportRow` gains `variantRaw: string | null`: the file's variant text, trimmed, `null` when the cell is empty.
  - `type SkipKind = 'bad-quantity' | 'no-identity' | 'japanese' | 'sealed' | 'not-pokemon'`
  - `ParsedImport.skipped: { line: number; kind: SkipKind; reason: string }[]`
- Produces in `formats.ts`:
  - `detectFormat(headerKeys: string[]): ImportFormat` (exported for tests)
  - `skipKindFor(fields: SkipFields): SkipKind | null`, where `interface SkipFields { productLine: string | null; condition: string | null; number: string | null; rarity: string | null; setCode: string | null; format: ImportFormat }`

- [ ] **Step 1: Write `collectr-reconstructed.csv`** using CardCurrent's documented columns in this order: `Portfolio Name,Category,Set,Product Name,Card Number,Rarity,Variance,Grade,Card Condition,Average Cost Paid,Quantity,Market Price (As of date),Price Override,Watchlist,Date Added,Notes`. Add 5 rows:
  1. Pokemon, Delta Reign, Arboliva, `017/103`, Normal, qty 2
  2. Pokemon, Evolving Skies, Umbreon VMAX, `215/203`, `Alternate Art`, Grade `PSA 9`, qty 1
  3. Pokemon, Base Set, Alakazam, `1/102`, Holofoil, qty 0 (sold)
  4. `Magic: The Gathering`, Modern Horizons 2, `"Ragavan, Nimble Pilferer"` (quoted: the name has a comma), `138`, Foil, qty 1
  5. Pokemon, Crown Zenith, Pikachu, `160/159`, Holofoil, qty 1

  Header comment in the test explains it's reconstructed from https://cardcurrent.app/collectr-csv-export/ (2026-12-08).

- [ ] **Step 2: Write failing tests** in `formats.test.ts`:
  - `detectFormat` returns:
    - `'pkmnbindr'` for `['position','card.id', …]`
    - `'tcgplayer'` for `['product line','set name','product name','printing']`
    - `'tcgplayer'` for `['simple name','set code','printing']`
    - `'collectr'` for `['product name','variance']` and for `['product name','card condition']`
    - `'generic'` for `['card name','set','card number','variant','quantity']` (CardCurrent output: no longer claimed by pkmnbindr)
  - `normalizeVariant('constructor')` and `normalizeVariant('__proto__')` → `null`. A CSV whose header row is `constructor,name` maps only `name`.
  - Collectr reconstructed file:
    - format `'collectr'`, 3 rows
    - Arboliva row: `{ name: 'Arboliva', setName: 'Delta Reign', number: '017', quantity: 2, variantHint: 'normal', variantRaw: 'Normal' }`
    - Umbreon: `variantHint: null, variantRaw: 'Alternate Art'`
    - Pikachu row present
    - skipped: line 4 `kind: 'bad-quantity'`, line 5 `kind: 'not-pokemon'`
  - `skipKindFor`:
    - `productLine 'Pokemon Japan'` → `'japanese'` (Japanese rule runs before not-Pokémon)
    - `condition 'Near Mint - Japanese'` → `'japanese'`
    - pkmnbindr `setCode 'm7_ja'` → `'japanese'`
    - `condition 'Unopened'` → `'sealed'`
    - tcgplayer with `number` and `rarity` both null → `'sealed'`
    - `productLine 'Magic'` → `'not-pokemon'`
    - `'Pokémon TCG'`, `'pokemon'` and `'Pokemon'` → `null`
  - The legacy TCGplayer tests keep passing against the renamed fixture (update the fixture name only).

- [ ] **Step 3: Run** `npx jest src/lib/import/__tests__/formats.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement.**
  - Replace the bracket lookups with an own-key helper (`Object.hasOwn`).
  - Detection order and signatures exactly as spec section 1.
  - Add synonyms: `card condition`→condition, `variance`→variant (already there), and a new `productLine` raw field from `product line`, `category` and `game`. Also add `rarity`, used only by the sealed rule.
  - Each row: compute `skipKindFor`, push `{ line, kind, reason }` with reasons `'Japanese card'`, `'sealed product'`, `'not a Pokémon card'`, keeping today's text for bad quantity / no name or number.
  - Set `variantRaw`.
  - Strip a leading `﻿` from the first header cell if `parseCsv` doesn't already.

- [ ] **Step 5: Run** `npx jest src/lib/import`. Expected: PASS (fix call sites of `skipped` in `resolve`/tests for the new `kind` field).

- [ ] **Step 6: Commit:** `feat: add skip reasons and Collectr best-effort format detection`

---

### Task 3: pkmnbindr adapter

**Files:**
- Modify: `src/lib/import/formats.ts`
- Replace: `src/lib/import/__fixtures__/pkmnbindr.csv`, with `.superpowers/real-exports/pokemon-binder-import-pkmn-bindr-test-2026-12-08.csv` byte-for-byte (`cp`)
- Test: `src/lib/import/__tests__/formats.test.ts`

**Interfaces:**
- Consumes: Task 2's `ImportRow.variantRaw`, `SkipKind`, `detectFormat`.

- [ ] **Step 1: Copy the real file** over the fixture. Check `cmp` reports no difference against the source.

- [ ] **Step 2: Write failing tests** against the fixture:
  - format `'pkmnbindr'`; 21 rows; 1 skipped `{ line: 23, kind: 'japanese' }` (Treecko `m7_ja`)
  - row for line 2: `{ name: 'Arboliva', setCode: 'me6', setName: 'Delta Reign', number: '017', quantity: 1, variantHint: null, variantRaw: null }`
  - line 4 (reverseHolo true): `variantHint: 'reverseHolofoil'`, `variantRaw: 'Reverse Holo'`
  - line 13: `name: 'Pikachu & Zekrom-GX'`, `setName: '30th Celebration: Classic Collection'`, `number: '33'`
  - rows come out in `position` order
  - Synthetic test: positions `5, 1, x, 3` (x non-numeric) and a duplicate `1` come out as lines with positions `1, 1, 3, 5`, then the `x` row. No row dropped.
  - Synthetic test: the same header with a BOM and CRLF line endings is still `'pkmnbindr'`.

- [ ] **Step 3: Run** `npx jest src/lib/import/__tests__/formats.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement** the pkmnbindr mapping in `formats.ts`:
  - `card.name`→name, `card.set.id`→setCode, `card.set.name`→setName, `card.number`→number
  - `card.reverseHolo` exactly `true` (case-insensitive) → hint `'reverseHolofoil'` and `variantRaw` `'Reverse Holo'`; else both `null`
  - quantity 1
  - then a stable sort by numeric `position`; non-numeric or missing positions go last in file order
  - `line` keeps the original file line number

- [ ] **Step 5: Run** `npx jest src/lib/import`. Expected: PASS.

- [ ] **Step 6: Commit:** `feat: read pkmnbindr binder exports`

---

### Task 4: TCGplayer app adapter

**Files:**
- Modify: `src/lib/import/formats.ts`
- Create: `src/lib/import/__fixtures__/tcgplayer.csv`, a byte-for-byte copy of `.superpowers/real-exports/Tcgplayer import test_120826_191043.csv`
- Test: `src/lib/import/__tests__/formats.test.ts`

- [ ] **Step 1: Copy the real file** to `__fixtures__/tcgplayer.csv`; check with `cmp`.

- [ ] **Step 2: Write failing tests:**
  - format `'tcgplayer'`; 16 rows; skipped `[{line 2, 'sealed'}, {line 3, 'japanese'}, {line 10, 'japanese'}]`
  - Arboliva Delta Reign row (line 20): `{ name: 'Arboliva', setName: 'ME06: Delta Reign', number: '017', quantity: 2, variantHint: 'normal', variantRaw: 'Normal', condition: 'Near Mint' }`
  - Kingdra: `number: 'TG03'`
  - Prof Research: `name: "Professor's Research [Professor Juniper]"`
  - Synthetic rows with the same header:
    - `Total Quantity 3, Add to Quantity 1` → quantity 3
    - both blank → quantity 1
    - `Add to Quantity 0` with blank Total → skipped `'bad-quantity'`
    - `Printing '1st Edition'` → hint `'1stEditionNormal'`, raw `'1st Edition'`

- [ ] **Step 3: Run** the formats tests. Expected: FAIL.

- [ ] **Step 4: Implement** the TCGplayer app mapping:
  - `Product Name`→name, `Set Name`→setName, `Number`→number, `Printing`→variant, `Condition`, `Product Line`, `Rarity`
  - quantity = `Total Quantity` if it holds a number, else `Add to Quantity`, else 1
  - leave the set-name prefix in place (Task 5 cleans it)

- [ ] **Step 5: Run** `npx jest src/lib/import`. Expected: PASS.

- [ ] **Step 6: Commit:** `feat: read TCGplayer app collection exports`

---

### Task 5: Set resolution — cleaning, aliases, ambiguous codes

**Files:**
- Create: `src/lib/import/setAliases.ts`, `src/lib/import/__tests__/setAliases.test.ts`
- Create: `src/lib/import/__fixtures__/catalogue-snapshot.json` (and `scripts/import-catalogue-snapshot.sh`, which generates it)
- Modify: `src/lib/import/resolve.ts` (`resolveSetRef`)
- Test: `src/lib/import/__tests__/resolve.test.ts`

**Interfaces:**
- Produces in `setAliases.ts`:
  - `cleanSetName(raw: string): string`
  - `SET_ALIASES: ReadonlyMap<string, string>` (cleaned name → TCGdex set id)
  - `ORIGINAL_NUMBER_REPRINT_SETS: ReadonlySet<string>` = `{'30th-c', 'cel25cc'}`
- Produces: `catalogue-snapshot.json` shaped `{ sets: SetRef[]; cards: Record<string, CardRef[]> }`. It holds every set (id, name, ptcgoCode), plus the full card lists of these sets: `me06, sv04.5, sv01, base1, swsh10tg, 30th, 30th-c, cel25, cel25cc, mep, sv06, sv09, sv03.5, sv10.5b, mee, swsh8, ecard2, pl2, swsh4.5, swsh9, lc, base4`. Expect about 3,000 cards and about 220 KB, written as minified JSON.
- `resolveSetRef` keeps its signature.

- [ ] **Step 1: Write the snapshot script.**
  - It copies `pokebinder.db` (+ `-wal`, `-shm`) from the Simulator container to a temp dir, never reading the live file in place. Find the container with `xcrun simctl get_app_container booted host.exp.Exponent data`, or take a path argument.
  - It runs `sqlite3 -json` for `SELECT id, name, ptcgo_code AS ptcgoCode FROM sets` and `SELECT set_id, id, name, number, variants FROM cards WHERE set_id IN (…)`, then shapes the output with `node -e` (variants parsed from JSON text).
  - Run it, and commit the JSON and the script.

- [ ] **Step 2: Write failing tests:**
  - `cleanSetName`:
    - `'SWSH08: Fusion Strike'`→`'fusion strike'`
    - `'SV: Black Bolt'`→`'black bolt'`
    - `'30th Celebration: Classic Collection'`→`'30th celebration classic collection'` (no prefix strip; lowercase before the colon)
    - `'ME: 30th Celebration Classic Collection'`→`'30th celebration classic collection'`
    - `'Scarlet & Violet'`→`'scarlet and violet'`
    - `"McDonald's Collection 2026"`→`'mcdonalds collection 2026'`
  - Every `SET_ALIASES` target and every `ORIGINAL_NUMBER_REPRINT_SETS` member exists in the snapshot's `sets`.
  - `resolveSetRef` against the snapshot's `sets`:
    - `{setName:'SV01: Scarlet & Violet Base Set'}`→`sv01`
    - `{setName:'ME: Mega Evolution Promo'}`→`mep`
    - `{setCode:'me55c', setName:'30th Celebration: Classic Collection'}`→`30th-c`
    - `{setCode:'sv4pt5', setName:'Paldean Fates'}`→`sv04.5`
    - `{setCode:'base1', setName:'Base'}`→`base1`
    - `{setCode:'mee', setName:'Mega Evolution Energies'}`→`mee`
    - `{setCode:'30C', setName:null}`→`null` (code shared by `30th` and `30th-c`)
    - `{setCode:'mcd26', setName:"McDonald's Collection 2026"}`→`null`
    - `{setName:'Aquapolis'}`→`ecard2`

- [ ] **Step 3: Run** `npx jest src/lib/import/__tests__/setAliases.test.ts src/lib/import/__tests__/resolve.test.ts`. Expected: FAIL.

- [ ] **Step 4: Implement.**
  - `cleanSetName`: strip `^[A-Z0-9]{1,8}:\s+` from the original-case text, then lowercase, `&`→`and`, delete `[^a-z0-9 ]`, collapse spaces, trim.
  - `SET_ALIASES` gets the five entries from the spec's section 4.
  - `resolveSetRef`: for each value (code, then name), try in order:
    - an exact id/name match (case-insensitive)
    - a ptcgo code match only when exactly one set has that code
    - a cleaned-name match
    - an alias

    Add a doc comment on why a shared code is ignored.

- [ ] **Step 5: Run** `npx jest src/lib/import`. Expected: PASS.

- [ ] **Step 6: Commit:** `feat: match platform set names through cleaning and an alias list`

---

### Task 6: Card matching — reprint name fallback and variant choice

**Files:**
- Modify: `src/lib/import/resolve.ts`
- Test: `src/lib/import/__tests__/resolve.test.ts`

**Interfaces:**
- Consumes: `ORIGINAL_NUMBER_REPRINT_SETS` (Task 5), `ImportRow.variantRaw` (Task 2).
- Produces:
  - `normalizeCardName(raw: string): string`
  - `chooseVariant(hint: string | null, variantRaw: string | null, available: readonly string[]): { variant: string; warning: VariantWarning | null }`
  - `interface VariantWarning { requested: string }` (the file's raw variant text)
  - `matchCardInSet(row: Pick<ImportRow, 'name' | 'number' | 'variantHint' | 'variantRaw'>, cards: CardRef[], setId: string): CardMatch`. The new `setId` parameter decides whether the name fallback is allowed.
  - `CardMatch` matched case becomes `{ status: 'matched'; card: CardRef; variant: string; variantWarning: VariantWarning | null }`

- [ ] **Step 1: Write failing tests:**
  - `normalizeCardName`:
    - `'Pikachu & Zekrom-GX'` and `'Pikachu & Zekrom GX'` are equal
    - `'Nidoran M'` = `'Nidoran ♂'` = `'Nidoran♂'`
    - `'Nidoran F'` = `'Nidoran ♀'`
    - `"Professor's Research [Professor Juniper]"` = `"Professor's Research (Professor Juniper)"`
  - Name fallback:
    - In `30th-c` (snapshot cards), row `{name:'Pikachu & Zekrom-GX', number:'33'}` → `30th-c-008`.
    - In `me06`, row `{name:'Arboliva', number:'999'}` → `{status:'no-card'}`, even though Arboliva exists there (not a reprint set).
    - In `30th-c`, a name that matches nothing → `'no-card'`.
  - `chooseVariant`:
    - `('holofoil','Holofoil',['normal','holofoil'])` → `{variant:'holofoil', warning:null}`
    - `('1stEditionNormal','1st Edition',['holofoil','1stEditionHolofoil'])` → `{variant:'1stEditionHolofoil', warning:null}`
    - `('1stEditionHolofoil','1st Edition Holofoil',['normal','1stEditionNormal'])` → `{variant:'1stEditionNormal', warning:null}`
    - `('reverseHolofoil','Reverse Holo',['holofoil'])` → `{variant:'holofoil', warning:{requested:'Reverse Holo'}}`
    - `(null,'Alternate Art',['holofoil'])` → `{variant:'holofoil', warning:{requested:'Alternate Art'}}`
    - `(null,null,['normal','reverseHolofoil'])` → `{variant:'normal', warning:null}`
    - `(null,null,[])` → `{variant:'normal', warning:null}` (today's fallback)

- [ ] **Step 2: Run** the resolve tests. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `normalizeCardName`:
    - lowercase
    - `[`/`]` → `(`/`)`
    - `-(gx|ex|v|vmax|vstar)\b` → ` $1`
    - `♂` → ` m` and `♀` → ` f` (only those word-final forms)
    - collapse spaces
  - `matchCardInSet` runs the existing number logic first. The name fallback runs only when no number matched and `ORIGINAL_NUMBER_REPRINT_SETS.has(setId)`.
  - `chooseVariant` follows spec section 5, steps 1–3.
  - Update existing call sites and tests for the new parameter and field.

- [ ] **Step 4: Run** `npx jest src/lib/import && npx tsc --noEmit`. Expected: PASS.

- [ ] **Step 5: Commit:** `feat: fall back to card names in reprint sets and warn on missing variants`

---

### Task 7: Pure `resolveRows` + ground-truth tests

**Files:**
- Modify: `src/lib/import/resolve.ts` (add `resolveRows`), `src/lib/import/types.ts` (move `MatchedImportRow`, `ImportProblem`, `ImportResolution` here from `importService.ts`; re-export from `importService.ts` so callers keep compiling)
- Modify: `src/db/importService.ts` (`resolveImport` loads sets and per-set cards, then calls `resolveRows`; fix the stale "downloads sets on demand" comment)
- Create: `src/lib/import/__tests__/groundTruth.test.ts`

**Interfaces:**
- Consumes: Tasks 2–6.
- Produces:
  - `resolveRows(rows: ImportRow[], sets: SetRef[], cardsForSet: (setId: string) => CardRef[]): ImportResolution`
  - `MatchedImportRow` gains `variantWarning: VariantWarning | null`

- [ ] **Step 1: Write failing ground-truth tests.** Pipeline: `parseImportCsv(fixture)` → `resolveRows(rows, snapshot.sets, id => snapshot.cards[id] ?? [])` → `planImport(matched, stacking, [])`.
  - pkmnbindr, expected matched `cardId:variant` set (order-insensitive): `me06-017:normal` (×2 rows), `me06-017:reverseHolofoil`, `sv04.5-104:holofoil`, `sv01-023:holofoil`, `base1-1:holofoil` (×4 rows), `me06-108:holofoil`, `swsh10tg-TG03:holofoil`, `30th-c-008:holofoil`, `mep-001:holofoil`, `sv06-132:normal`, `sv09-155:normal`, `me06-055:normal`, `sv03.5-032:normal`, `sv10.5b-046:holofoil`, `30th-c-026:holofoil`, `mee-001:normal`
    - problems: exactly one, for line 15 (McDonald's 2026, set not recognized)
    - skipped: one Japanese
    - no variant warnings
    - plan with stacking off: 16 placements, `sparesCount` 2 (`me06-017:normal`, `base1-1:holofoil`); with stacking on: 15 placements
  - TCGplayer, expected: `swsh8-114:holofoil`, `sv10.5b-046:holofoil`, `ecard2-96:normal`, `pl2-71:normal`, `swsh4.5-60:normal`, `swsh9-115:normal`, `mep-001:holofoil`, `30th-c-008:holofoil`, `swsh10tg-TG03:holofoil`, `me06-108:holofoil`, `base1-1:holofoil`, `lc-1:holofoil`, `base4-1:holofoil`, `sv01-023:holofoil`, `sv04.5-104:holofoil`, `me06-017:normal`
    - no problems; 3 skips; no variant warnings
    - plan with stacking off: 16 placements, `sparesCount` 1
  - If any expected id or card number differs from the snapshot's real spelling (e.g. `ecard2-96` vs `ecard2-096`), the snapshot is the truth: fix the expectation and note it in the commit body.

- [ ] **Step 2: Run** `npx jest src/lib/import/__tests__/groundTruth.test.ts`. Expected: FAIL (`resolveRows` missing).

- [ ] **Step 3: Implement `resolveRows`** by moving `resolveImport`'s loop into it unchanged in behaviour, plus `variantWarning` on matched rows. The problem texts stay the same. `resolveImport` becomes: load sets, preload `listSetCards` for each set any row resolves to, then call `resolveRows`. "Set not downloaded yet" becomes "set has no cards in the catalogue yet".

- [ ] **Step 4: Run** `npm test`. Expected: PASS.

- [ ] **Step 5: Commit:** `test: lock pkmnbindr and TCGplayer imports against the real exports`

---

### Task 8: Import screen

**Files:**
- Modify: `src/lib/import/display.ts`, `src/lib/import/__tests__/display.test.ts`, `src/features/import/ImportScreen.tsx`

**Interfaces:**
- Produces in `display.ts`:
  - `formatLabel(format: ImportFormat): string`
  - `skipBreakdownText(skipped: ParsedImport['skipped']): string | null`
  - `placedPagesText(firstPage: number | null, lastPage: number | null): string | null`
- Consumes: `ImportApplyResult.firstPage/lastPage` (Task 1), `MatchedImportRow.variantWarning` (Task 7), `variantLabel` from `src/features/cards/variantLabels.ts` (screen only).

- [ ] **Step 1: Write failing tests:**
  - `formatLabel`: `'pkmnbindr'`→`'pkmnbindr'`, `'tcgplayer'`→`'TCGplayer'`, `'collectr'`→`'Collectr (unverified)'`, `'generic'`→`'Other CSV'`
  - `skipBreakdownText`:
    - `[]`→`null`
    - two Japanese and one sealed → `'3 skipped: 2 Japanese, 1 sealed'`
    - kinds `bad-quantity` and `no-identity` read `unreadable`
    - `not-pokemon` reads `not Pokémon`
    - order: Japanese, sealed, not Pokémon, unreadable
    - a count above 999 uses `displayCount`
  - `placedPagesText`: `(2,2)`→`'Placed on page 2.'`, `(2,4)`→`'Placed on pages 2–4.'`, `(null,null)`→`null`

- [ ] **Step 2: Run** `npx jest src/lib/import/__tests__/display.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the three functions.

- [ ] **Step 4: Update `ImportScreen.tsx`.**
  - The phase keeps `skipped` as the array (not a count).
  - Summary line uses `formatLabel` and `skipBreakdownText`.
  - New section "Imported with a different variant", listing each warned row: `{cardName}: imported as {variantLabel(variant)}, because "{displayCsvText(requested)}" isn't listed for this card`. It sits between "Won't be imported" and "Will be imported".
  - Completion alert appends `placedPagesText`.
  - Idle hint: "TCGplayer and pkmnbindr exports are detected automatically; Collectr is best-effort (unverified). Cards go in together, in file order, in the first gap big enough for them, or after your last card, and are added to your collection."
  - Resolving text: "Matching cards…"

- [ ] **Step 5: Run** `npx tsc --noEmit && npm test && npm run lint`. Expected: PASS, 0 lint errors.

- [ ] **Step 6: Bundle smoke test:** `npx expo export --platform ios`. Expected: bundles without errors.

- [ ] **Step 7: Commit:** `feat: show skip reasons, variant warnings and placed pages on import`

---

### Task 9: Docs

**Files:**
- Modify: `docs/idea.md`, `docs/architecture.md`, `PROGRESS.md`

- [ ] **Step 1: Update `docs/idea.md`.**
  - D6: pkmnbindr and TCGplayer locked against real exports (2026-12-08); Collectr best-effort, because its export needs Collectr Pro; block rule for every format; approach 1 set matching; reprint-only name fallback; 1st Edition finish rule and variant warnings.
  - D17 and roadmap step 8: the 60fps pass uses the synthetic 3,000-row file (or larger) instead of imported Collectr data.
  - Roadmap 4b marked done (pending review).
  - Backlog: a dedicated Collectr adapter (needs a real export); TCGplayer `.txt` mass-entry format.

- [ ] **Step 2: Update `docs/architecture.md`.** In the CSV import flow paragraph, replace "fills empty unpinned pockets" with the block rule, and add `setAliases.ts`, `block.ts` and `resolveRows` to the code map.

- [ ] **Step 3: Update `PROGRESS.md`.** Add a step 4b section at the top (what changed, test counts from the final `npm test` run) and update the Status line.

- [ ] **Step 4: Commit:** `docs: record step 4b import adapters`
