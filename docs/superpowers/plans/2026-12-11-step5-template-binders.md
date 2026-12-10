# Step 5: Template Binders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add template binders (set complete/master, Pokédex range, artist) whose fixed pockets fill themselves from `collection`, plus an owned-only CSV import.

**Architecture:** Template pockets are ordinary `slots` rows created with the binder (approach A). Migration 0008 adds `binders.kind`, `binders.template_scope`, `slots.dex_number`, `slots.seen_card_id`. All scope, ordering, ownership, pending-list and restore-order logic is pure under `src/lib/template/`; `src/db/templateService.ts` loads data and writes in transactions; screens live in `src/features/template/` and the existing binder screen branches on `kind`.

**Tech Stack:** TypeScript strict, Jest, Drizzle + `node:sqlite` test helper (`src/db/__tests__/helpers/nodeSqliteDb.ts`), React Native 0.81 / Expo SDK 54, expo-image.

**Spec:** `docs/superpowers/specs/2026-12-11-step5-template-binders-design.md`. Read it first; goal numbers below (G1–G12) refer to its Goals list.

## Global Constraints

- `src/lib/` imports nothing from React or `src/db/` (types from `src/db/schema.ts` are already imported by lib today and are fine).
- Ownership lives only in `collection`. Never copy owned state into slots; `seen_card_id` is "what the user acknowledged", not ownership.
- No network calls to open, render, create or sync a template binder (images lazy-load as today).
- `kind`, `template_scope`, `sort_strategy`, `visual_theme` stay independent fields.
- Backup files are untrusted: `template_scope` parsed strictly; no indexing plain objects with file strings except own keys (`Object.hasOwn`).
- Alerts never show raw error text; log `errorSummary(e)` only.
- Subagents never run prettier or any formatter.
- Conventional commits, one logical change each, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Branch: `feat/step5-template-binders`. No push, PR or merge.
- Each task ends green on `npx tsc --noEmit`, `npm test`, `npm run lint` (0 errors). Task 14 also runs `npx expo export --platform ios`.
- Never edit `src/lib/import/__tests__/groundTruth.test.ts`.

## Review Focus

1. **Restore of a backup whose template pocket card isn't in this device's catalogue.** `src/lib/backup/missing.ts` nulls `card_id` on unknown cards today. Expected: it also nulls `seen_card_id`; the pocket becomes key-less, renders as an empty pocket, counts as out-of-scope (Restore order moves it to the end), and sync re-adds the card's pocket at the end once the card exists. Tests in Tasks 2 and 5.
2. **A scope that resolves to zero pockets** (set not ingested yet, artist with no cards left). Expected: `createTemplateBinder` throws a `UserFacingError` ("This binder would be empty…") and writes nothing; sync on an existing binder never deletes. Test in Task 8.
3. **Undo after the same card changed elsewhere** (toggle in pocket, tick in Checklists, come back, tap Undo). Expected: Undo writes the absolute previous state captured at toggle time (`setOwnedState`), and `seen_card_id` is recomputed, not restored blindly. Test in Task 9.
4. **Pokédex range edges:** `from > to`, `0`, negative, non-integer, above the validator cap. Expected: `parseTemplateScope` returns null; the picker cannot produce them. Test in Task 1.
5. **A huge artist binder (5ban Graphics, 1,780 cards) or Gens 1–9 at 2×2.** Expected: creation checks `growthFitsBackup` before writing and refuses with a `UserFacingError` past the limit; under it, one transaction. Test in Task 8.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/template/scope.ts` (new) | `TemplateScope` type, `GENERATIONS`, `generationRange`, `parseTemplateScope`, `scopeLabel` |
| `src/lib/template/artists.ts` (new) | Artist credit splitting, merge key, artist index |
| `src/lib/template/species.ts` (new) | Species name cleaning, dex fallback by name, species index |
| `src/lib/template/pockets.ts` (new) | `PocketKey`, natural pocket order per scope, append plan, out-of-scope |
| `src/lib/template/ownership.ts` (new) | Desired (shown) card per pocket, pending list |
| `src/lib/template/restoreOrder.ts` (new) | Restore-order target order + diff inputs |
| `src/db/schema.ts`, `drizzle/0008_*.sql`, `drizzle/migrations.js`, `drizzle/meta/*` | New columns |
| `src/lib/backup/upgrades.ts`, `validate.ts`, `missing.ts` | Backup v8 → v9, new columns |
| `src/db/templateService.ts` (new) | Load scope catalogue, create, sync, state, toggle/undo, acknowledge, chase, restore order |
| `src/features/cards/placement.ts`, `src/db/variantSources.ts` | Ignore template slots (G12) |
| `src/db/importService.ts`, `src/features/import/ImportScreen.tsx` | Owned-only import (G11) |
| `src/features/template/` (new) | Create wizard, setup, species sheet, greyscale face, pending sheet, toast |
| `src/features/binders/*` | Kind choice, template branch on the binder screen, menus, move list mode |
| `src/navigation/types.ts`, `App.tsx` | New routes |

---

### Task 1: Template scope type and validation

**Files:**
- Create: `src/lib/template/scope.ts`, `src/lib/template/__tests__/scope.test.ts`

**Interfaces:**
- Produces:
  - `type TemplateScope = { type: 'set'; setId: string; mode: 'complete' | 'master' } | { type: 'pokedex'; from: number; to: number } | { type: 'artist'; artist: string }`
  - `const GENERATIONS: readonly { gen: number; from: number; to: number }[]` = 1:1–151, 2:152–251, 3:252–386, 4:387–493, 5:494–649, 6:650–721, 7:722–809, 8:810–905, 9:906–1025.
  - `generationRange(firstGen: number, lastGen: number): { from: number; to: number }` (throws on unknown gen or first > last).
  - `const MAX_DEX_NUMBER_ACCEPTED = 9999` (validator cap; the UI uses the catalogue's max).
  - `const MAX_ARTIST_LENGTH = 100`.
  - `parseTemplateScope(value: unknown): TemplateScope | null`, accepting a JSON string or an object; null when invalid. Exact keys only (extra keys → null). `setId` must pass the same id rule as the backup validator (export `isId` from `validate.ts` if not exported, or move it to a small shared module in `src/lib/backup/`).
  - `scopeLabel(scope: TemplateScope, setName?: string): string`, e.g. `"Paldea Evolved · Master set"`, `"Pokédex #1–#386 (Gens 1–3)"` when the range equals whole generations, else `"Pokédex #10–#40"`, `"Artist: Mitsuhiro Arita"`.

- [ ] **Step 1: Write failing tests** — `generationRange(1, 3)` → `{ from: 1, to: 386 }`; `parseTemplateScope` accepts each valid shape (object and JSON string); returns null for: `{type:'pokedex',from:5,to:4}`, `from:0`, `from:-1`, `from:1.5`, `to:10000`, `{type:'set',setId:'x',mode:'full'}`, extra key `{...,'__proto__':1}` via JSON string, artist `''` / 101 chars / containing ` `, non-JSON string, `null`; `scopeLabel` returns the three examples above.
- [ ] **Step 2: Run** `npx jest src/lib/template/__tests__/scope.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `src/lib/template/scope.ts`. Artist text uses the same shown-text rule as binder names in the validator (reuse, don't copy).
- [ ] **Step 4: Run** the test — expect PASS. Then `npx tsc --noEmit && npm run lint`.
- [ ] **Step 5: Commit** `feat: add template scope type and validation`

### Task 2: Migration 0008 and backup v8 → v9

**Files:**
- Modify: `src/db/schema.ts`, `src/lib/backup/upgrades.ts`, `src/lib/backup/validate.ts`, `src/lib/backup/missing.ts`, `src/db/__tests__/helpers/nodeSqliteDb.ts` (`seedBinder` keeps working; add `seedTemplateBinder` only if Task 8 needs it — it doesn't, so don't)
- Create: `drizzle/0008_step5-template-binders.sql` (via `npx drizzle-kit generate`, then rename the file and its journal tag to `0008_step5-template-binders`, as earlier steps did), `drizzle/migrations.js` entry `m0008`
- Test: `src/lib/backup/__tests__/upgrades.test.ts`, `validate.test.ts`, `missing.test.ts`

**Interfaces:**
- Consumes: `TemplateScope`, `parseTemplateScope` (Task 1).
- Produces (schema):
  - `export const BINDER_KINDS = ['template', 'collection'] as const; export type BinderKind`
  - `binders.kind: text('kind', { enum: BINDER_KINDS }).notNull().default('collection')`
  - `binders.templateScope: text('template_scope', { mode: 'json' }).$type<TemplateScope>()` (nullable)
  - `slots.dexNumber: integer('dex_number')` (nullable)
  - `slots.seenCardId: text('seen_card_id').references(() => cards.id)` (nullable)
- Produces (backup): `UPGRADES[8] = addTemplateColumns` (exported from `upgrades.ts`): binders get `kind: 'collection'`, `template_scope: null`; slots get `dex_number: null`, `seen_card_id: null`.

- [ ] **Step 1: Write failing tests**
  - `upgrades.test.ts`: a sample v8 backup (one binder, one page, two slots, one collection row) through `upgradeData(data, 8)` gains exactly those four keys with those values and nothing else changes.
  - `validate.test.ts`: `BINDER_COLUMNS` / `SLOT_COLUMNS` match the schema (the existing drift test should now fail until updated); a template binder with a valid scope parses; rejected: `kind: 'other'`, template with `template_scope: null`, collection with a non-null scope, scope failing `parseTemplateScope`; slot `dex_number` 0 / 1.5 / 10000 rejected; `seen_card_id` non-id rejected; a pocket with `card_id` null may carry `dex_number`, and may carry `seen_card_id` only when `dex_number` is non-null (a Pokédex pocket with no chase card can still be acknowledged as filled).
  - `missing.test.ts`: an unknown `seen_card_id` is nulled; an unknown `card_id` on a pocket nulls `card_id`, `variant`, `condition` **and** `seen_card_id`, and keeps `dex_number`.
- [ ] **Step 2: Run** the three test files — expect FAIL.
- [ ] **Step 3: Implement** schema columns, generate + rename the migration (check the SQL: four `ALTER TABLE … ADD` statements, default `'collection'` on kind), add `m0008` to `drizzle/migrations.js`, then `UPGRADES[8]`, validator columns and rules, and `missing.ts`. Backup export (`src/db/backupService.ts`) is schema-agnostic `SELECT *`; confirm the new columns appear and the restore insert maps them (fix if it lists columns).
- [ ] **Step 4: Run** `npm test` (all, since `upgrades.test.ts` and `validate.test.ts` check the journal) — expect PASS; `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5: Commit** `feat: add binder kind, template scope and template pocket columns`

### Task 3: Artist index

**Files:**
- Create: `src/lib/template/artists.ts`, `src/lib/template/__tests__/artists.test.ts`

**Interfaces:**
- Produces:
  - `splitCredits(illustrator: string | null): string[]` — split on `/`, trim, drop a leading `Direc. ` from each part, drop empty parts; `null`, `''`, and `N/A` (any case) → `[]`.
  - `artistKey(name: string): string` — lower-case, spaces and dots removed.
  - `interface ArtistEntry { key: string; name: string; cardCount: number }`
  - `buildArtistIndex(illustrators: readonly (string | null)[]): ArtistEntry[]` — one per key; `name` = most frequent spelling (ties: alphabetical first); sorted by `name` with `localeCompare`.
  - `cardHasArtist(illustrator: string | null, key: string): boolean`

- [ ] **Step 1: Write failing tests** — `splitCredits('Nobusawa/Mochipuyo')` → `['Nobusawa','Mochipuyo']`; `'Wataru Kawahara/Direc. Shinji Higuchi'` → `['Wataru Kawahara','Shinji Higuchi']`; `'N/A'` → `[]`; `'Illus. & Direc. The Pokémon Company Art Team'` → one entry unchanged; `artistKey('Miki Tanaka') === artistKey('MikiTanaka')`; `artistKey('aky CG Works') === artistKey('akyCG Works')`; index over `['Miki Tanaka','Miki Tanaka','MikiTanaka',null,'Nobusawa/Mochipuyo']` → Miki Tanaka (3), Mochipuyo (1), Nobusawa (1); `cardHasArtist('Nobusawa/Mochipuyo', artistKey('Mochipuyo'))` true.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `feat: add artist name merging for artist templates`

### Task 4: Species index

**Files:**
- Create: `src/lib/template/species.ts`, `src/lib/template/__tests__/species.test.ts`

**Interfaces:**
- Produces:
  - `interface SpeciesCard { id: string; name: string; supertype: string; dexIds: number[]; releaseDate: string; setId: string; number: string }`
  - `cleanSpeciesName(cardName: string): string` — strips owner prefixes (`<Name>'s `), `Mega `, `Dark `, `Light `, `Shining `, regional forms (`Alolan|Galarian|Hisuian|Paldean `), suffix tokens (` ex`, ` EX`, ` GX`, ` V`, ` VMAX`, ` VSTAR`, ` V-UNION`, ` LV.X`, ` BREAK`, ` Prime`, ` δ`, ` ☆`, ` Star`), and a trailing `X`/`Y` of Mega forms; collapses spaces. Anchored regexes, no nested quantifiers.
  - `interface SpeciesIndex { nameByDex: Map<number, string>; cardIdsByDex: Map<number, string[]> }` — `cardIdsByDex` lists ids earliest print first (releaseDate, then setId, then `compareCollectorNumbers` from `src/lib/binder/sort.ts`).
  - `buildSpeciesIndex(cards: readonly SpeciesCard[]): SpeciesIndex` — only `supertype === 'Pokémon'` cards (check the stored spelling: it is `Pokémon`, with the accent); a card counts for every dex id it carries; a card with `dexIds.length === 0` borrows the dex ids of single-dex cards whose `cleanSpeciesName` equals its own (if exactly one dex number matches; otherwise it is left out); `nameByDex` = most common cleaned name among single-dex cards for that number.

- [ ] **Step 1: Write failing tests** — `cleanSpeciesName('Mega Golisopod ex')` → `'Golisopod'`; `'Alolan Vulpix'` → `'Vulpix'`; `"Team Rocket's Mewtwo ex"` → `'Mewtwo'`; `'Charizard VSTAR'` → `'Charizard'`; `'Mr. Mime'` unchanged; `'Mega Charizard X ex'` → `'Charizard'`. Index: a Tag Team card with `[25, 133]` appears under both 25 and 133; a no-dex `Heracross` (set `me06`) borrows 214 from another `Heracross`; earliest print first ordering; a Trainer card is ignored; `nameByDex.get(25)` is `'Pikachu'` when cards are `Pikachu`, `Pikachu ex`, `Detective Pikachu`… (the most common cleaned name wins).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `feat: add species index with dex fallback by name`

### Task 5: Pocket keys, natural order and append plan

**Files:**
- Create: `src/lib/template/pockets.ts`, `src/lib/template/__tests__/pockets.test.ts`

**Interfaces:**
- Consumes: `TemplateScope` (Task 1), `cardHasArtist`, `artistKey` (Task 3), `SpeciesIndex` (Task 4), `compareCollectorNumbers` (`src/lib/binder/sort.ts`).
- Produces:
  - `type PocketKey = { kind: 'card'; cardId: string; variant: string | null } | { kind: 'dex'; dex: number } | { kind: 'none' }` — `variant: null` = any variant (complete set, artist); `none` = a pocket whose card was lost on restore.
  - `pocketKeyId(key: PocketKey): string` — `c:<cardId>:<variant|*>`, `d:<dex>`, `none` (none never matches anything).
  - `slotToPocketKey(slot: { cardId: string | null; variant: string | null; dexNumber: number | null }, scopeType: TemplateScope['type']): PocketKey` — Pokédex scope → `dex` when `dexNumber` set; card scopes → `card` when `cardId` set; else `none`.
  - `interface ScopeCard extends SpeciesCard { variants: string[]; illustrator: string | null }`
  - `naturalPocketKeys(scope: TemplateScope, cards: readonly ScopeCard[], species: SpeciesIndex): PocketKey[]`
    - set complete: that set's cards by `compareCollectorNumbers`, `variant: null`;
    - set master: same order, one key per entry of `card.variants` in stored order; a card with empty `variants` gets one `variant: null` key;
    - pokedex: each dex in `from..to` that has at least one card in `species.cardIdsByDex`, ascending;
    - artist: cards with `cardHasArtist(card.illustrator, artistKey(scope.artist))`, ordered by releaseDate, setId, collector number; `variant: null`.
  - `missingPocketKeys(existing: readonly PocketKey[], natural: readonly PocketKey[]): PocketKey[]` — natural keys with no existing pocket, in natural order.
  - `outOfScopeIndexes(existing: readonly PocketKey[], natural: readonly PocketKey[]): Set<number>` — indexes of existing pockets whose key isn't in `natural` (always includes `none`).

- [ ] **Step 1: Write failing tests** — complete vs master on a 3-card set where one card has `['normal','reverseHolofoil']` (master → 4 keys, order `001 normal, 001 reverse, 002…`); numbers `'1','10','2','TG01'` ordered as `compareCollectorNumbers` does; pokedex `{from:1,to:3}` skips a number with no cards; artist order across two sets with different release dates; merged spelling picks up both `Miki Tanaka` and `MikiTanaka`; `missingPocketKeys` returns only new keys in natural order; `outOfScopeIndexes` flags a removed variant and a `none` key.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `feat: add template pocket order and append plan`

### Task 6: Shown card and pending list

**Files:**
- Create: `src/lib/template/ownership.ts`, `src/lib/template/__tests__/ownership.test.ts`

**Interfaces:**
- Consumes: `PocketKey` (Task 5), `SpeciesIndex` (Task 4), `locate` (`src/lib/binder/moveText.ts`).
- Produces:
  - `interface TemplatePocket { slotId: string; ordinal: number; key: PocketKey; chaseCardId: string | null; seenCardId: string | null }` (`ordinal` = binder-wide page-then-slot index; `chaseCardId` only for dex pockets, from `slots.card_id`).
  - `interface OwnedLookup { owns(cardId: string, variant: string | null): boolean }` — `variant: null` = any variant; plus `ownedLookupFrom(rows: readonly { cardId: string; variant: string }[]): OwnedLookup`.
  - `desiredCardId(pocket: TemplatePocket, owned: OwnedLookup, species: SpeciesIndex): string | null` — card pocket: its card if owned else null. Dex pocket, first match of: chase card if owned (any variant); `seenCardId` if still owned and still in `species.cardIdsByDex.get(dex)`; earliest-printed owned card of the species; null. `none` → null.
  - `type PendingEntry = { kind: 'putIn' | 'takeOut'; slotId: string; ordinal: number; cardId: string } | { kind: 'swap'; slotId: string; ordinal: number; cardId: string; previousCardId: string; isChase: boolean }`
  - `pendingEntries(pockets: readonly TemplatePocket[], owned: OwnedLookup, species: SpeciesIndex): PendingEntry[]` — one entry per pocket whose `desiredCardId` ≠ `seenCardId`: seen null → `putIn`; desired null → `takeOut` (cardId = seen); both set → `swap` (`isChase` when desired is the chase card). Ordered by ordinal.
  - `pendingEntryText(entry: PendingEntry, cardName: (id: string) => string, slotsPerPage: number): string` — exact copy: `Put {name} in {locate}`, `Take {name} out of {locate}`, `Swap in your chase card {name} at {locate}` / `Swap {previous} for {name} at {locate}`.

- [ ] **Step 1: Write failing tests** — master pocket owned in another variant → not filled; complete pocket owned in any variant → filled; dex pocket: chase owned beats seen; seen still owned beats an earlier-printed owned card (the "doesn't silently switch" rule); seen no longer owned → earliest owned; nothing owned → null; pending: new binder (seen = desired) → `[]`; ticked elsewhere → `putIn` with `page 1, pocket 5` text at 3×3 ordinal 4; un-ticked → `takeOut`; chase becomes owned → `swap` with `isChase: true`; a `none` pocket with a seen card → `takeOut`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `feat: add template shown card and pending list logic`

### Task 7: Restore-order plan

**Files:**
- Create: `src/lib/template/restoreOrder.ts`, `src/lib/template/__tests__/restoreOrder.test.ts`

**Interfaces:**
- Consumes: `TemplatePocket`, `PocketKey`, `pocketKeyId` (Tasks 5–6), `DiffPocket`, `computeMoves` (`src/lib/binder/diff.ts`).
- Produces:
  - `interface RestoreOrderPlan { order: TemplatePocket[]; diffPockets: DiffPocket[]; targetSources: Map<number, number> }` — `order[i]` is the pocket whose contents belong at ordinal `i`.
  - `restoreOrderPlan(pockets: readonly TemplatePocket[], natural: readonly PocketKey[]): RestoreOrderPlan` — in-scope pockets sorted by natural index, then out-of-scope pockets (incl. `none`) in their current relative order. `diffPockets[i].occupied = pockets[i].seenCardId !== null` (acknowledged = physically sleeved, spec G8). `targetSources` maps each new ordinal to the old ordinal only for occupied pockets.

- [ ] **Step 1: Write failing tests** — already-ordered binder → `computeMoves(diffPockets, targetSources)` is `[]`; an appended card that belongs at position 2 produces a shift; an out-of-scope pocket at ordinal 1 ends last; unacknowledged pockets (seen null) are not sources; output length equals input length.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `feat: add template restore-order plan`

### Task 8: Template service — load, create, sync, state

**Files:**
- Create: `src/db/templateService.ts`, `src/db/__tests__/templateService.test.ts`
- Modify: `src/db/__tests__/helpers/nodeSqliteDb.ts` — add `seedCatalogue(raw, sets: {id, releaseDate}[], cards: {id, setId, number, name, supertype?, dexIds?, illustrator?, variants}[])`

**Interfaces:**
- Consumes: Tasks 1–6; `layoutSpec` (`src/lib/binder/layout.ts`); `growthFitsBackup` (`src/lib/import/limits.ts`); `UserFacingError`.
- Produces:
  - `loadScopeCatalogue(db: Db, scope: TemplateScope): Promise<{ cards: ScopeCard[]; species: SpeciesIndex }>` — set scope loads one set; artist loads cards with a non-null illustrator; pokedex loads all `Pokémon` cards (the species index needs them all). Cache the species index in module memory keyed on `(card count, max sets.cards_ingested_at)`.
  - `listArtists(db: Db): Promise<ArtistEntry[]>`
  - `createTemplateBinder(db: Db, input: { name: string; layout: BinderLayout; scope: TemplateScope }): Promise<string>` — returns the binder id. One transaction: binder (`kind: 'template'`, `sortStrategy: 'custom'`), `ceil(n / slotsPerPage)` pages, a slot per key (dex pockets: `dexNumber`, `cardId: null`), trailing slots on the last page with no key (`none`), `seenCardId = desiredCardId(...)` per pocket. Throws `UserFacingError('This binder would be empty. Try again after the card download finishes.')` when there are no keys, and the existing "too big to back up" `UserFacingError` when `growthFitsBackup` fails (checked before any write).
  - `loadTemplatePockets(db: Db, binderId: string): Promise<TemplatePocket[]>`
  - `syncTemplatePockets(db: Db, binderId: string): Promise<{ pocketsAdded: number }>` — `missingPocketKeys`; fills trailing `none` slots on the last page first, then appends pages (reuse `appendPagesForSlotsSync`); new pockets get `seenCardId: null` (so owned ones show as "Put in"); never deletes or moves.
  - `interface TemplateState { binder: BinderRow; scope: TemplateScope; pockets: TemplatePocket[]; shownCardId: Map<string, string | null>; pending: PendingEntry[]; outOfScope: Set<string>; speciesNameByDex: Map<number, string> }` (maps keyed by slotId).
  - `getTemplateState(db: Db, binderId: string): Promise<TemplateState>`

- [ ] **Step 1: Write failing tests** — create a complete-set binder of 10 cards at 3×3 → 2 pages, 18 slots (10 keyed, 8 trailing `none`); master set count matches the sum of variants; pokedex binder has `dex_number` set and `card_id` null; a card owned before creation → no pending entries; empty scope throws and writes no binder; growth past the backup limit throws (use a small seeded case with a stubbed limit only if `growthFitsBackup` takes its limits from constants you can't reach — otherwise seed enough rows); sync after adding a new card to the set adds one pocket into the first trailing `none` slot; sync when the last page is full adds a page; an owned newly-added card appears as `putIn`; sync never changes existing slot ids or positions.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `feat: add template binder creation and pocket sync`

### Task 9: Template service — toggle, undo, acknowledge, chase, restore order

**Files:**
- Modify: `src/db/templateService.ts`, `src/db/__tests__/templateService.test.ts`
- Modify: `src/navigation/types.ts` (`ResortMoves` params), `src/features/binders/MoveListScreen.tsx`

**Interfaces:**
- Consumes: Task 8; `setOwnedState` (`src/db/collectionService.ts`); `restoreOrderPlan` (Task 7); `computeMoves`, `batchInstructions`; `MovePlan` (`src/db/movePlan.ts`).
- Produces:
  - `interface PocketToggleUndo { slotId: string; cardId: string; variant: string; previous: { spares: boolean } | null }`
  - `togglePocketOwned(db: Db, slotId: string, cardId: string, variant: string, owned: boolean): Promise<PocketToggleUndo>` — one transaction: `collection` write (owned → insert with `spares: false` if absent, keep spares if present; not owned → delete), then set that pocket's `seenCardId` to its new `desiredCardId`.
  - `undoPocketToggle(db: Db, undo: PocketToggleUndo): Promise<void>` — writes `undo.previous` absolutely, then recomputes that pocket's `seenCardId`.
  - `acknowledgePending(db: Db, binderId: string): Promise<void>` — every pocket's `seenCardId` = current `desiredCardId`.
  - `setChaseCard(db: Db, slotId: string, cardId: string | null): Promise<void>` — dex pockets only (throws otherwise). Doesn't touch `seenCardId`: picking an owned chase card simply produces a `swap` entry the next time the pending list is read.
  - `computeTemplateRestorePlan(db: Db, binderId: string): Promise<MovePlan>` — throws `UserFacingError('Put away your new cards first.')` if `pending` is non-empty (the binder screen shows the pending sheet first, so this is a guard). `pagesToAdd: 0`.
  - `applyTemplateRestore(db: Db, binderId: string): Promise<void>` — one transaction: rewrite each slot's (`cardId`, `variant`, `dexNumber`, `seenCardId`) to `order[i]`'s values; slot ids and positions stay.
  - `ResortMoves` params become `{ binderId: string; strategy: Exclude<SortStrategy, 'custom'> } | { binderId: string; template: true }`. In template mode the screen title is `Restore order`, it uses `computeTemplateRestorePlan`, and its finish action calls `applyTemplateRestore` (collection mode is unchanged and applies nothing, as today).

- [ ] **Step 1: Write failing tests** — toggle owned on a missing pocket → collection row exists, no pending; toggle off → row gone; toggle a card that has spares then off then undo → spares restored; Undo after the card was un-ticked elsewhere → previous state written, `seenCardId` recomputed (Review Focus 3); `acknowledgePending` clears pending; `setChaseCard` on a set pocket throws; restore plan throws while pending exists; after appending an out-of-order card and acknowledging, `computeTemplateRestorePlan` has `movingCount > 0` and `applyTemplateRestore` leaves `naturalPocketKeys` order with the same slot ids.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**, including the MoveList route change. **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `feat: add pocket toggle, acknowledge and restore order for templates`

### Task 10: Template slots don't count as copies (G12)

**Files:**
- Modify: `src/features/cards/placement.ts` (the `elsewhere` query), `src/db/variantSources.ts` (the slots `inUse` query)
- Test: `src/db/__tests__/step4aServices.test.ts` (new `describe('template slots')`)

**Interfaces:**
- Consumes: `binders.kind` (Task 2), `createTemplateBinder` (Task 8).
- Produces: both queries join `pages` → `binders` and add `eq(binders.kind, 'collection')`.

- [ ] **Step 1: Write failing tests** — with the setting on, placing card c1 normal into a collection binder while c1 normal sits in a master-set template pocket → owned, `has_spares` 0; while c1 normal also sits in another collection binder → `has_spares` 1 (unchanged behaviour); a manual variant used only by a template pocket is removable (`loadVariantSources` doesn't list it in `inUse`).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS, tsc, lint.
- [ ] **Step 5: Commit** `fix: ignore template pockets when counting placed copies`

### Task 11: Import to collection only (G11)

**Files:**
- Modify: `src/db/importService.ts`, `src/features/import/ImportScreen.tsx`, `src/navigation/types.ts` (`Import: { binderId?: string }`), `src/features/checklist/ChecklistSetsScreen.tsx` (header entry)
- Test: `src/db/__tests__/step4aServices.test.ts` (`describe('applyImportOwnedOnly')`)

**Interfaces:**
- Consumes: `planImport`, `markOwnedSync` (existing).
- Produces: `applyImportOwnedOnly(db: Db, matched: MatchedImportRow[]): { cardsMarked: number; sparesMarked: number }` — `planImport(rows, false, [])`, write `plan.owned` with `markOwnedSync` in one transaction; no slots, no pages, no binder touched.
- UI: with no `binderId`, the Import screen's title is `Import to collection`, the preview hides page/pocket wording, the button reads `Mark {n} cards owned`, and the result reads `Marked {n} cards owned.` (plus spares wording as today). Entry points: an `Import` header button on the Checklists set list, and the template long-press menu (Task 13).

- [ ] **Step 1: Write failing tests** — a file with c1 twice and c2 once → two collection rows, c1 with spares, `cardsMarked: 2`, `sparesMarked: 1`, slot count unchanged; already-owned card keeps `has_spares` 1 when the file lists it once.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** service + screen mode + checklist entry point. **Step 4: Run** — PASS, tsc, lint. Confirm `groundTruth.test.ts` passes untouched.
- [ ] **Step 5: Commit** `feat: add import to collection only`

### Task 12: Create flow and setup screens (G2, G3)

**Files:**
- Create: `src/features/template/CreateTemplateScreen.tsx` (scope pickers), `src/features/template/TemplateSetupScreen.tsx`, `src/features/template/SpeciesCardsScreen.tsx`
- Modify: `src/features/binders/BinderListScreen.tsx` (create button asks kind first), `src/features/binders/BinderFormModal.tsx` (delete the stray `/* test edit */` line; no other change), `src/navigation/types.ts`, `App.tsx`

**Interfaces:**
- Consumes: `createTemplateBinder`, `listArtists`, `loadScopeCatalogue`, `setChaseCard`, `getTemplateState` (Tasks 8–9); `setOwnedState`; `GENERATIONS`, `generationRange` (Task 1); existing set list query used by `ChecklistSetsScreen`; existing `OptionSheet` for the variant menu.
- Produces routes: `CreateTemplate: undefined`, `TemplateSetup: { binderId: string }`, `SpeciesCards: { binderId: string; slotId: string }`.
- Behaviour:
  - Create binder → `Alert` with `Template` / `Collection` / `Cancel`. Collection opens today's modal unchanged. Template navigates to `CreateTemplate`.
  - `CreateTemplate`: step 1 Set / Pokédex / Artist; step 2 the scope picker (set list with search; Complete / Master toggle; Pokédex: generation chips selecting a contiguous run, or From/To number fields clamped to 1..catalogue max; artist list with search showing card counts); step 3 name (prefilled with `scopeLabel`) and layout (no page count). Create → `createTemplateBinder` → replace with `TemplateSetup`.
  - `TemplateSetup`: header `Skip` and `Done` both go to the binder. Set/artist: section list by set (release order) of the binder's pocket cards with an owned checkbox (writes `setOwnedState`; master pockets per variant, complete/artist pockets open the variant menu when the card has several variants). Pokédex: one row per species (`#025 Pikachu`, owned tick if any owned, star if chase set) → `SpeciesCards`.
  - `SpeciesCards`: the species' cards, earliest print first, each with an owned checkbox (variant menu when several) and a star for chase (`setChaseCard`; tapping the starred card clears it).
  - After setup writes, call `acknowledgePending` when leaving `TemplateSetup`, so ticks made during setup don't show up as a put-in list (the user just did them).

- [ ] **Step 1:** Implement the routes and screens. Keep logic in the services; screens hold UI state only.
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test && npm run lint` — PASS.
- [ ] **Step 3: Commit** `feat: add template binder create flow and setup screens`

### Task 13: Template binder screen (G4–G6, G8, G9)

**Files:**
- Create: `src/features/template/GreyscaleCardFace.tsx`, `src/features/template/PendingSheet.tsx`, `src/features/template/UndoToast.tsx`, `src/features/template/useTemplateSpread.ts`
- Modify: `src/features/binders/BinderScreen.tsx`, `src/features/binders/PageGrid.tsx`, `src/features/binders/BinderListScreen.tsx`

**Interfaces:**
- Consumes: `getTemplateState`, `syncTemplatePockets`, `togglePocketOwned`, `undoPocketToggle`, `acknowledgePending` (Tasks 8–9); `CardFace`; `pendingEntryText` (Task 6).
- Produces:
  - `GreyscaleCardFace` — same props as `CardFace`. **Spike in this task:** first try an overlay `View` (`StyleSheet.absoluteFill`, `backgroundColor: '#808080'`, `mixBlendMode: 'saturation'`) inside a wrapper with `isolation: 'isolate'`; if it doesn't render grey on the iOS Simulator, use a Skia `Image` with a greyscale `ColorMatrix` fed from the expo-image cache path. Record which worked and why in the commit body. The user confirms 60fps on a 4×4 page during the Simulator check.
  - `useTemplateSpread(binderId)` → `PageVM` pages like `useBinderSpread`, with per pocket: `filled: boolean`, `outOfScope: boolean`, the image of the shown card (filled) or of the pocket's card / chase card (missing), and the Pokédex placeholder text `#025 Pikachu` when a dex pocket has no chase card.
- Behaviour:
  - On focus: `syncTemplatePockets`, then `getTemplateState`; if `pending` is non-empty, show `PendingSheet` listing `pendingEntryText` lines with a `Done` button → `acknowledgePending`.
  - Pocket tap: master pocket toggles; complete/artist pocket toggles when the card has one variant, else opens the variant menu (owned variants ticked, choosing toggles); dex pocket → `SpeciesCards`. After a toggle, `UndoToast` at the bottom for 4 s: `{name} marked owned` / `{name} removed`, with `Undo`. A newer toast replaces an older one (Undo only for the latest).
  - Master-set pockets show their variant with the existing badge label (`VARIANT_BADGE_LABELS`, respecting the `showVariantBadges` setting).
  - Out-of-scope pockets show a small `Not in this binder` tag.
  - Hidden for templates: pan/drag gesture, tap-to-place picker, Move / Clear pocket menu, add page, auto-organize, stacking switch. Kept: page-turn, PNG export, Stats button.
  - Header action `Restore order` → if pending, show the sheet first; else navigate `ResortMoves { binderId, template: true }`.
  - Long-press menu for templates: `Rename`, `Import to collection only…` (→ `Import` with no `binderId`), `Restore order`, `Delete`. Collection binders' menu is unchanged.

- [ ] **Step 1:** Implement, gating every editing path on `binder.kind === 'collection'` (grep `BinderScreen.tsx` for `PickerSets`, `setMoveSource`, `clearSlot`, `panGesture`, `addPages`, `requestStackingChange`, `autoOrganize`).
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test && npm run lint` — PASS.
- [ ] **Step 3: Commit** `feat: render template binders with owned toggles and pending list`

### Task 14: Docs and final checks

**Files:**
- Modify: `CLAUDE.md` (data model: `kind`, `template_scope`, `dex_number`, `seen_card_id` landed in migration 0008; MVP step 5 status), `docs/architecture.md` (template lib/service/feature folders, migration 0008), `docs/idea.md` (step 5 done notes; D-entry for "new cards at the end, Restore order" and "import to collection only"), `PROGRESS.md` (step 5 section with test count)

- [ ] **Step 1:** Update the docs.
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test && npm run lint && npx expo export --platform ios` — all PASS; record the Jest suite/test counts in `PROGRESS.md`.
- [ ] **Step 3: Commit** `docs: record step 5 template binders`
