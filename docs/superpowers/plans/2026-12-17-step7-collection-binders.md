# Step 7: Collection Binders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collection binders gain a real colour sort (plus "Energy type" as its own sort), a preview → Apply re-sort with group reordering and a card-move animation, page delete/move, a fixed rarity ladder, and a stale move-list guard.

**Architecture:** Pure logic in `src/lib/` (colour classifier, group keys, sequence building, page renumbering, preview model, fingerprints), synchronous Drizzle services in `src/db/`, and a background colour queue in `src/features/colour/` that decodes images with Skia on the JS thread in small batches. Organize is split into "build a plan" (preview, move list) and "apply exactly this plan" (one sync transaction guarded by a pocket fingerprint).

**Tech Stack:** Expo SDK 54 (Expo Go), TypeScript strict, expo-sqlite + Drizzle, Zustand, Reanimated 4 + gesture-handler, @shopify/react-native-skia 2.2.12, Jest (node:sqlite test DB).

**Spec:** `docs/superpowers/specs/2026-12-17-step7-collection-binders-design.md` (read it with this plan; section numbers below are the spec's).

## Global Constraints

- No new dependencies (npm or native). Expo Go must keep working.
- `sort_strategy`, `visual_theme` and `kind` stay independent fields.
- Multi-step writes use `db.transaction((tx) => { … .run() / .all() })`, never `transaction(async …)`.
- Every migration gets an `UPGRADES` entry; new user data is exported, restored and validated.
- Alerts never show raw error text; log `errorSummary(e)` only.
- Everything in this step applies to collection binders only. Template binders are unchanged.
- Labels: "Energy type", "Colour", "Rarity", "Pokédex", "Master set" (this menu order everywhere).
- Copy, verbatim: "Working out colours for N cards…"; "Page N holds M cards. They'll be removed from this binder but stay in your collection."; "This binder changed after the move list was made. Your real binder may not match."; "This binder changed. Here's the updated preview."; "Colours updated · Refresh".
- Subagents never run prettier or other formatters. Never edit `src/lib/import/__tests__/groundTruth.test.ts`.
- Before each commit: `npx tsc --noEmit`, the touched tests, and `npm run lint` (0 errors).

## Review Focus

1. **Pre-update backup on a v9 database:** `readRawExport` runs before migration 0009, when `cards.colour_override` doesn't exist. Expected: the backup succeeds with an empty override list (Task 2 test).
2. **Page renumbering under the `(binder_id, page_index)` unique index:** moving page 1 to the end, the last page to the front, or deleting page 0 must not hit a UNIQUE error mid-transaction (Task 9 tests).
3. **Colour queue failures:** offline, a 404, a non-image body, or a decode error must leave the card pending (or no-image for 404 / missing URI), keep going, and never alert. A changed `image_small_uri` or `ALGORITHM_VERSION` recomputes (Task 7 tests).
4. **Empty and tiny binders:** a binder with no cards, or a single card, previews "0 cards move", applies as a no-op, and never divides by zero. Colour sort with every card pending puts all art cards in "Not sorted yet" (Tasks 5 and 6 tests).
5. **Stored group orders from older or hand-edited backups:** missing keys go to their default position, unknown keys are dropped when sorting and rejected by the validator, and duplicates are rejected (Tasks 1 and 2 tests).

---

### Task 1: Schema, migration 0009, group keys, and the energy-type rename

**Files:**
- Create: `src/lib/binder/groupKeys.ts`, `src/lib/binder/__tests__/groupKeys.test.ts`
- Modify: `src/db/schema.ts` (SORT_STRATEGIES, `binders.groupOrder`, `cards.colourOverride`, new `cardColours` table), `src/lib/binder/sort.ts` and `src/lib/binder/organize.ts` (`'colour'` → `'energy-type'`), `src/features/binders/strategyLabels.ts`, `src/lib/backup/upgrades.ts`, `src/lib/backup/validate.ts` (BINDER_COLUMNS + parseBinder only), existing tests that use `'colour'`
- Create (generated): `drizzle/0009_step7-collection-binders.sql` + `drizzle/meta/*`, `drizzle/migrations.js` update
- Test: `src/lib/backup/__tests__/upgrades.test.ts` (add the v9 sample case)

**Interfaces:**
- Produces (`src/lib/binder/groupKeys.ts`):
  - `COLOUR_GROUP_KEYS = ['red','brown','gold','yellow','green','blue','purple','pink','light','white','grey','black','trainer'] as const`; `type ColourGroupKey`.
  - `COLOUR_TAIL_KEYS = ['no-image','pending'] as const`.
  - `ENERGY_GROUP_KEYS = ['grass','fire','water','lightning','psychic','fighting','darkness','metal','fairy','dragon','colorless','trainer','energy'] as const`; `ENERGY_TAIL_KEYS = ['other'] as const`.
  - `RARITY_GROUP_KEYS = ['common','rare','ex-v','ultra','illustration','special-illustration','gold','promo-other'] as const` (index = today's bucket number).
  - `GROUPED_STRATEGIES = ['colour-gradient','energy-type','rarity'] as const`; `type GroupedStrategy`.
  - `type GroupOrder = Partial<Record<GroupedStrategy, string[]>>`.
  - `defaultGroupOrder(strategy: GroupedStrategy): string[]` (draggable keys only).
  - `tailKeys(strategy: GroupedStrategy): readonly string[]`.
  - `normaliseGroupOrder(strategy: GroupedStrategy, stored: readonly string[] | undefined): string[]`: drop unknown and repeated keys, insert each missing key at its default position.
  - `GROUP_LABELS: Record<string, string>` (e.g. `'special-illustration': 'Special illustration'`, `'promo-other': 'Promo & other'`, `'no-image': 'No image'`, `pending: 'Not sorted yet'`, `other: 'Other'`; others are title case).
- Produces (schema): `SORT_STRATEGIES = ['master-set','energy-type','colour-gradient','pokedex','rarity','custom']`; `binders.groupOrder: text('group_order', { mode: 'json' }).$type<GroupOrder>()` (nullable); `cards.colourOverride: text('colour_override')` (nullable); `cardColours` table: `card_id` text PK references cards.id, `image_uri` text not null, `algorithm_version` integer not null, `status` text enum `['measured','no-image']` not null, `art_group` text (nullable = no dominant colour, fall back to energy type). It's named `art_group` rather than the spec's `group` because it stores only the art-rule result; §7.3 rules 1–5 are resolved at sort time from card data., `hue` real, `lightness` real, `computed_at` integer timestamp_ms not null. Types `CardColourRow`.
- Produces (backup): `UPGRADES[9] = addStep7Columns`.

- [ ] **Step 1: Write failing tests for `groupKeys`.** `normaliseGroupOrder('colour-gradient', ['pink','red','bogus','red'])` → starts `['pink','red']`, contains every `COLOUR_GROUP_KEYS` entry exactly once, no `'bogus'`, and `'brown'` sits right after `'red'` (its default neighbour). `normaliseGroupOrder('rarity', undefined)` equals `RARITY_GROUP_KEYS`. `tailKeys('colour-gradient')` equals `['no-image','pending']`. `GROUP_LABELS['promo-other'] === 'Promo & other'`.
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/groupKeys.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `src/lib/binder/groupKeys.ts`** (no React imports). Missing-key rule: walk the default order, and place each missing key immediately after the nearest preceding default key already in the result (at the front if none).
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Change the schema** as in Interfaces. Run `npx drizzle-kit generate --name step7-collection-binders`, then append to the generated SQL (after a `--> statement-breakpoint`): `UPDATE binders SET sort_strategy = 'energy-type' WHERE sort_strategy = 'colour';`. Confirm the generated SQL has no CHECK constraint on `sort_strategy` (Drizzle text enums are TS-only on SQLite).
- [ ] **Step 6: Rename in code.** `'colour'` → `'energy-type'` in `sort.ts` (`sortEntries` case, `compareColour` → `compareEnergyType`), `organize.ts` (`buildSequence` branch) and their tests. Replace `STRATEGY_LABELS` with `[['energy-type','Energy type'],['colour-gradient','Colour'],['rarity','Rarity'],['pokedex','Pokédex'],['master-set','Master set']]`. Until Task 5, `buildSequence` and `sortEntries` treat `'colour-gradient'` as `'energy-type'`. Add a `// TODO(step7 task 5)` comment so the type checks pass.
- [ ] **Step 7: Write the failing upgrade test.** In `upgrades.test.ts`, a v9 sample with a binder `{ …, sort_strategy: 'colour' }` and one `'master-set'`. After `upgradeData(sample, 9)`: the first is `'energy-type'`, the second unchanged, both have `group_order: null`, and `data.colourOverrides` equals `[]`. Add `colourOverrides: { card_id: string; colour_override: string }[]` to `BackupData` in `format.ts` now (Task 2 fills it).
- [ ] **Step 8: Implement `addStep7Columns`** in `upgrades.ts` and register `9: addStep7Columns` with a comment naming migration 0009. Add `'group_order'` to `BINDER_COLUMNS`. In `parseBinder`, accept `group_order: null` only for now (Task 2 adds full parsing) and return `groupOrder: null`.
- [ ] **Step 9: Run** `npx tsc --noEmit && npx jest src/lib/backup src/lib/binder`. Expected: PASS, including `upgrades.test.ts` (the entry exists) and `validate.test.ts` (column lists match the schema).
- [ ] **Step 10: Commit** `feat: add step 7 schema, group keys and the energy-type sort rename`.

### Task 2: Back up colour fixes and group order

**Files:**
- Modify: `src/lib/backup/format.ts`, `src/lib/backup/build.ts` (export assembly, `referencedCardIds`), `src/db/rawExport.ts`, `src/lib/backup/validate.ts` (`parseGroupOrder`, `parseColourOverrides`, `RestoreData.colourOverrides`, `UPGRADED_TABLES`), `src/lib/backup/missing.ts` (drop overrides for unknown cards), `src/db/backupService.ts` (`restoreBackup`)
- Test: `src/lib/backup/__tests__/validate.test.ts`, `src/lib/backup/__tests__/build.test.ts`, create `src/db/__tests__/step7Backup.test.ts`

**Interfaces:**
- Consumes: `COLOUR_GROUP_KEYS`, `GROUPED_STRATEGIES`, `normaliseGroupOrder`, `tailKeys` (Task 1).
- Produces: `RestoreData.colourOverrides: { cardId: string; group: ColourGroupKey }[]`; restored binders carry `groupOrder: GroupOrder | null`.

- [ ] **Step 1: Write failing validator tests.**
  - `group_order` of `'{"colour-gradient":["pink","red"]}'` parses to `{ 'colour-gradient': ['pink','red'] }`.
  - These are damaged: `'{"bogus":[]}'` (unknown strategy), `'{"rarity":["common","common"]}'` (duplicate), `'{"rarity":["nope"]}'` (unknown key), `'{"colour-gradient":["pending"]}'` (a tail key), non-JSON text, and a non-string, non-null value.
  - `colourOverrides` rows `{card_id, colour_override}`: `'blue'` ok; `'no-image'`, `'orange'`, a duplicate card_id and extra columns are damaged.
- [ ] **Step 2: Run** `npx jest src/lib/backup/__tests__/validate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `parseGroupOrder(value: unknown): GroupOrder | null` and `parseColourOverrides(value: unknown): RestoreData['colourOverrides']`** in `validate.ts`. Add `'colourOverrides'` to `UPGRADED_TABLES`. Wire both into the parse result. The damage detail strings follow the existing `"table: field rule"` style.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Write the failing export/restore test** in `src/db/__tests__/step7Backup.test.ts` (node:sqlite helpers):
  - (a) Set `colour_override = 'grey'` on a card and `group_order` on a collection binder. Export via `readRawExport`, build, parse, then `restoreBackup` into a cleared DB. The override and group order come back. A card that had an override before restore but isn't in the file has it cleared.
  - (b) **Review Focus 1:** a raw reader over a v9-shaped DB with no `colour_override` column → `readRawExport` returns `colourOverrides: []` without throwing.
  - (c) `partitionForCatalogue` drops overrides for cards missing from the catalogue.
- [ ] **Step 6: Run** it. Expected: FAIL.
- [ ] **Step 7: Implement.**
  - `rawExport.ts`: check `PRAGMA table_info(cards)` for `colour_override`; when present, `SELECT id, colour_override FROM cards WHERE colour_override IS NOT NULL`.
  - `build.ts`: include override card ids in `referencedCardIds`.
  - `missing.ts`: filter overrides by known cards.
  - `restoreBackup`: inside the existing sync transaction, `UPDATE cards SET colour_override = NULL WHERE colour_override IS NOT NULL`, then set each restored override. Binder inserts carry `groupOrder`. Re-check the binders batch size against the variable limit (11 columns → keep 90 rows = 990, or drop to 80).
- [ ] **Step 8: Run** `npx tsc --noEmit && npx jest src/lib/backup src/db/__tests__/step7Backup.test.ts src/db/__tests__/templateBackup.test.ts`. Expected: PASS.
- [ ] **Step 9: Commit** `feat: back up colour fixes and group order`.

### Task 3: Rarity ladder (D9)

**Files:**
- Create: `scripts/export-catalogue-rarities.sh`, `src/lib/binder/__fixtures__/catalogue-rarities.json`, `src/lib/binder/rarity.ts`, `src/lib/binder/__tests__/rarity.test.ts`
- Modify: `src/lib/binder/sort.ts` (remove `RARITY_ORDER` and `RARITY_BUCKETS`; `rarityBucket` and `compareRarity` use the ladder)

**Interfaces:**
- Produces: `RARITY_LADDER: readonly { name: string; bucket: number }[]` (lower-case names, common → rarest); `rarityRank(rarity: string | null): number` (ladder index; unknown = ladder length; null = ladder length + 1); `rarityBucket(rarity: string | null): number` (same 0–7 contract as today; unknown and null → 7). Re-export `rarityBucket` from `sort.ts` so `organize.ts` imports don't change.

- [ ] **Step 1: Create the fixture.** The script takes a DB path argument and writes `SELECT DISTINCT rarity FROM cards WHERE rarity IS NOT NULL ORDER BY 1` as a JSON string array. Run it against the scratch copy `/private/tmp/claude-501/s/220765657546/scratchpad/colourspike/db/pokebinder.db` (if that's gone, copy the Simulator DB as described in the handoff). Expected: 34 strings, matching spec §12.
- [ ] **Step 2: Write failing tests.**
  - Every fixture string has `rarityRank(s) < RARITY_LADDER.length`.
  - Case-insensitive: `rarityRank('illustration rare') === rarityRank('Illustration Rare')`.
  - `rarityRank('Common') < rarityRank('Double rare') < rarityRank('Special illustration rare') < rarityRank('Hyper rare')`.
  - `rarityRank('Made Up') === RARITY_LADDER.length`; `rarityRank(null) === RARITY_LADDER.length + 1`.
  - `rarityBucket` keeps today's results for `'Common'` → 0, `'Rare Holo'` → 1, `'Double rare'` → 2, `'Ultra Rare'` → 3, `'Illustration rare'` → 4, `'Special illustration rare'` → 5, `'Hyper rare'` → 6, `'Promo'` → 7.
- [ ] **Step 3: Run** `npx jest src/lib/binder/__tests__/rarity.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement `rarity.ts`.** Start each string in the bucket today's regex gives it, and order within a bucket by rarity. Record any string you deliberately move to a different bucket in a comment, so it can be listed for the user.
- [ ] **Step 5: Run** `npx jest src/lib/binder`. Expected: PASS (existing sort and organize tests included).
- [ ] **Step 6: Commit** `fix: case-insensitive rarity ladder built from real TCGdex rarities`.

### Task 4: Colour classifier (pure)

**Files:**
- Create: `src/lib/colour/classify.ts`, `src/lib/colour/resolve.ts`, `src/lib/colour/__tests__/classify.test.ts`, `src/lib/colour/__tests__/resolve.test.ts`, `src/lib/colour/__fixtures__/artwork-windows.json`, `scripts/generate-colour-fixtures.py`

**Interfaces:**
- Produces (`classify.ts`):
  - `ALGORITHM_VERSION = 1`.
  - `interface ArtReading { artGroup: ColourGroupKey | null; hue: number | null; lightness: number }`.
  - `readArtwork(rgba: Uint8Array, width: number, height: number): ArtReading`: box-downscale to 80×112, crop the art window, then `classifyArtworkWindow`.
  - `classifyArtworkWindow(rgba: Uint8Array, width: number, height: number): ArtReading`: the §7.4 rules on an already-cropped window. `artGroup` is null when no colour dominates and the window isn't pale; the art rule's energy fallback happens in `resolve`.
  - `hue` = circular mean hue (degrees) of the colourful pixels, null if none. `lightness` = mean HLS lightness.
- Produces (`resolve.ts`):
  - `interface ColourCardMeta { supertype: string; rarity: string | null; types: string[]; hasImage: boolean }`.
  - `type StoredReading = { status: 'measured'; artGroup: ColourGroupKey | null; hue: number | null; lightness: number } | { status: 'no-image' }`.
  - `type ResolvedGroup = ColourGroupKey | 'no-image' | 'pending'`.
  - `resolveColourGroup(meta: ColourCardMeta, reading: StoredReading | null, override: ColourGroupKey | null): ResolvedGroup`: the §7.3 rules 1–6 in order, using the §7.2 table.
  - `ENERGY_COLOUR: Record<string, ColourGroupKey>`.

- [ ] **Step 1: Generate the fixtures.**
  - Write `scripts/generate-colour-fixtures.py`, a dev-only script. Its header says it needs Pillow in a throwaway venv, and that it never runs in tests or CI.
  - For each card in spec §15's verdict table and the two known misses: download the small image (curl), box-resize to 80×112, crop to `(round(80*0.08), round(112*0.11), round(80*0.92), round(112*0.53))`, and emit `{ id, supertype, rarity, types, expected: string[], knownMiss?: string, width, height, rgb: <base64 RGB> }`.
  - Reference implementation: `.superpowers/sdd/2026-12-17-step7-collection-binders/colour-spike-final.py`. Card metadata: `colour-spike-sample.txt` there.
  - The venv at `/private/tmp/claude-501/s/220765657546/scratchpad/colourspike/venv` already has Pillow; recreate it if it's gone.
  - Expected: one JSON file, under 300 KB.
- [ ] **Step 2: Write failing `classify` tests.**
  - Synthetic windows:
    - all pure white → `artGroup 'white'`;
    - all `#1a1a1a` → `'black'`;
    - 60% `#3e7bfa` and 40% white → `'blue'`;
    - bright orange `#ff8c1a` dominant → `'red'` (no Orange group);
    - muted orange `#a0703a` dominant → `'brown'`;
    - a dark navy (HSV value < 0.30) window → `'black'`;
    - a window evenly split across 4 saturated hues with mean lightness < 0.70 → `artGroup null`.
  - `readArtwork` on a 160×224 image made of two 80×112 quadrant colours gives the same result as cropping by hand.
- [ ] **Step 3: Write failing `resolve` tests.**
  - An override wins over everything.
  - A Trainer with rarity `'Common'` → `'trainer'`; a Trainer with `'Ultra Rare'` → its art reading.
  - Special Energy (supertype Energy, no types) → `'trainer'`; basic Water Energy → `'blue'`.
  - Pokémon `'Common'`, types `['Fighting']` → `'brown'` even with no reading.
  - `'Hyper rare'` → `'gold'`.
  - Art card: with no image → `'no-image'`; reading null → `'pending'`; `artGroup null` with `['Darkness']` → `'black'`.
  - Every §7.2 row maps correctly.
- [ ] **Step 4: Write the failing fixture test.** For each fixture: `resolveColourGroup(meta, { status: 'measured', ...classifyArtworkWindow(decoded rgb → rgba, w, h) }, null)` is in `expected`. Known misses use `it.todo` with the `knownMiss` text.
- [ ] **Step 5: Run** `npx jest src/lib/colour`. Expected: FAIL.
- [ ] **Step 6: Implement** `classify.ts` and `resolve.ts` with the §7.4 values as named constants. Optional: try centre weighting (spec §7.4). Keep it only if every fixture still passes and at least one known miss is fixed.
- [ ] **Step 7: Run** `npx jest src/lib/colour`. Expected: PASS (todos reported).
- [ ] **Step 8: Commit** `feat: add the colour classifier and the user's colour rules`.

### Task 5: Grouped sequences with group order, and the colour-gradient sort

**Files:**
- Modify: `src/lib/binder/sort.ts` (`SortableEntry.colour`, `energyGroupKey`, colour comparator), `src/lib/binder/organize.ts` (`buildSequence` returns groups and takes `groupOrder`), `src/lib/binder/__tests__/organize.test.ts`, `src/lib/binder/__tests__/sort.test.ts`

**Interfaces:**
- Consumes: Task 1 keys and `normaliseGroupOrder`/`tailKeys`; Task 3 `rarityBucket`; Task 4 `ResolvedGroup`.
- Produces:
  - `SortableEntry.colour?: { group: ResolvedGroup; hue: number | null; lightness: number | null }`. The DB layer fills it, and it's only needed for `'colour-gradient'`.
  - `energyGroupKey(e: SortableEntry): string` (an `ENERGY_GROUP_KEYS` key or `'other'`).
  - `interface GroupSpan { key: string; start: number; end: number }` (sequence indexes, end exclusive).
  - `interface SequenceResult { sequence: (SortableEntry | null)[]; groups: GroupSpan[] }`.
  - `buildSequence(entries, strategy, ctx: SequenceContext & { groupOrder?: readonly string[] }): SequenceResult`. `groups` is empty for master-set and pokedex.

- [ ] **Step 1: Update existing `organize.test.ts` calls** to read `.sequence`, and add failing tests:
  - energy-type with `groupOrder ['fire','grass', …rest]` puts Fire before Grass, each on a fresh page;
  - rarity honours order by bucket key;
  - colour-gradient: groups in normalised order, then `'no-image'`, then `'pending'` last regardless of `groupOrder`;
  - inside a group, measured cards order by `(hue + 20) % 360` ascending, then lightness descending; unmeasured cards (`hue` and `lightness` null) come after measured ones in master-set order; equal readings tie-break by master-set order;
  - an empty group produces no span and no padding;
  - `groups` spans cover exactly the filled positions;
  - **Review Focus 4:** zero entries → `{ sequence: [], groups: [] }`.
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/organize.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `groupedSequence` takes a `keyOf(e) => string`, an ordered key list (`[...normaliseGroupOrder(strategy, ctx.groupOrder), ...tailKeys(strategy)]`) and a within-group comparator, and records spans. Energy-type keeps today's within-group comparator. Remove the Task 1 TODO.
- [ ] **Step 4: Run** `npx jest src/lib/binder`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: colour-gradient sort and saved group order in grouped sorts`.

### Task 6: Organize plans: build, fingerprint, apply (atomic) and collection-only guard

**Files:**
- Create: `src/lib/binder/fingerprint.ts`, `src/lib/binder/__tests__/fingerprint.test.ts`, `src/db/binderGuards.ts`, `src/db/__tests__/organizePlan.test.ts`
- Modify: `src/db/organize.ts` (rewrite around plans; sync transactions), `src/db/binders.ts` (sync transactions in `createBinder`, `addPages`, `duplicateBinder`; guard in `addPages`), `src/db/movePlan.ts` (consume the plan)

**Interfaces:**
- Consumes: `buildSequence` / `SequenceResult` (Task 5), `resolveColourGroup` (Task 4), `cardColours` and `colourOverride` (Task 1).
- Produces:
  - `pocketFingerprint(pockets: readonly ({ cardId: string; variant: string | null; condition: string | null } | null)[]): string` (pure; FNV-1a 32-bit over a canonical join, prefixed with the pocket count).
  - `assertCollectionBinder(binder: BinderRow): void` (throws `Error('collection binders only')` for templates).
  - `interface OrganizePlan { binderId: string; strategy: Exclude<SortStrategy,'custom'>; groupOrder: string[] | null; fingerprint: string; slotsPerPage: number; pagesToAdd: number; current: (PocketContents | null)[]; target: (PocketContents | null)[]; groups: GroupSpan[]; movedCount: number; pendingColourCount: number }`. `current` and `target` are per ordinal, and `target` includes added pockets.
  - `buildOrganizePlan(db: Db, binderId: string, strategy: Exclude<SortStrategy,'custom'>, groupOrder?: readonly string[]): OrganizePlan` (sync; for grouped strategies the order defaults to `binder.groupOrder?.[strategy]` normalised).
  - `type ApplyResult = { status: 'applied'; changed: number } | { status: 'stale' }`.
  - `applyOrganizePlan(db: Db, plan: OrganizePlan): ApplyResult`: one sync transaction. Re-read the pockets; if the fingerprint differs, return `'stale'` and write nothing. Otherwise insert the pages inside the same transaction (use `buildPages` from `src/lib/binder/provision.ts`, not the async `addPages`), write changed pockets, then set `sortStrategy`, `groupOrder` (merge `{ [strategy]: plan.groupOrder }` into the stored object for grouped strategies) and `updatedAt`.
  - `autoOrganize(db, binderId, strategy): number`: build + apply. Used by "Update anyway"; it can't be stale.
  - `organizePageGrowth` is deleted (the preview shows growth).

- [ ] **Step 1: Write failing tests.**
  - `fingerprint.test.ts`: the same pockets give the same value; swapping two cards, a variant change, or an extra empty pocket each change it; `[]` is stable.
  - `organizePlan.test.ts` (node:sqlite):
    - a master-set plan on a 2-page 3×3 binder gives the expected `target` and `movedCount`;
    - apply writes it, and `sort_strategy` is stored;
    - a plan needing 1 page → `pagesToAdd 1`, and apply creates the page and fills it;
    - changing one pocket after building → apply returns `'stale'` and the DB is unchanged;
    - a colour-gradient plan with a `card_colours` row and a `colour_override` uses them, and cards without readings show up in `pendingColourCount`;
    - `applyOrganizePlan` with a custom `groupOrder` stores `{ 'colour-gradient': [...] }` and keeps another strategy's stored order;
    - building or applying on a template binder throws;
    - `addPages` on a template binder throws;
    - **Review Focus 4:** an empty binder → `movedCount 0`, apply `{ status: 'applied', changed: 0 }`.
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/fingerprint.test.ts src/db/__tests__/organizePlan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `loadOrganizeSlots` becomes sync (`.all()`) and left-joins `card_colours`, selecting `cards.colour_override`, `image_small_uri`, `rarity` and `supertype`, so `resolveColourGroup` can fill `SortableEntry.colour`. Convert the `binders.ts` transactions to sync callbacks, keeping their `async` signatures for callers. `computeMovePlan` builds from `buildOrganizePlan` and additionally returns `plan: OrganizePlan` (used by Task 12).
- [ ] **Step 4: Run** `npx tsc --noEmit && npx jest src/db src/lib/binder`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: organize plans with fingerprint-guarded atomic apply`.

### Task 7: Colour readings storage and the background queue

**Files:**
- Create: `src/db/colourService.ts`, `src/db/__tests__/colourService.test.ts`, `src/state/colourStore.ts`, `src/features/colour/colourQueue.ts`, `src/features/colour/skiaDecode.ts`, `src/features/colour/__tests__/colourQueue.test.ts`, `src/features/colour/ColourStatusLine.tsx`
- Modify: `src/db/hooks.ts` (start after `runStartupSync`), `src/features/cards/placement.ts` and the import apply call site (request work), `src/features/binders/BinderScreen.tsx` (render `ColourStatusLine`)

**Interfaces:**
- Consumes: `ALGORITHM_VERSION`, `readArtwork` (Task 4).
- Produces:
  - `interface ColourTodo { cardId: string; imageUri: string | null }`.
  - `listColourTodos(db: Db, limit?: number): ColourTodo[]`: distinct cards in collection binders' pockets with no `card_colours` row, or whose stored `image_uri` ≠ `cards.image_small_uri`, or whose `algorithm_version` ≠ `ALGORITHM_VERSION`.
  - `countColourTodos(db: Db): number`.
  - `saveColourReading(db: Db, cardId: string, imageUri: string, reading: ArtReading | 'no-image', now?: Date): void` (upsert).
  - `getColourOverride(db: Db, cardId: string): ColourGroupKey | null`; `setColourOverride(db: Db, cardId: string, group: ColourGroupKey | null): void`.
  - `type DecodeResult = { pixels: Uint8Array; width: number; height: number } | 'no-image'`.
  - `decodeImagePixels(uri: string): Promise<DecodeResult>` (`skiaDecode.ts`). Fetch the URI: a 404 → `'no-image'`; other failures throw. The bytes go through `Skia.Data.fromBytes` → `Skia.Image.MakeImageFromEncoded` → `readPixels` (RGBA_8888, unpremultiplied); a null image throws.
  - `runColourQueue(db: Db, decode?: (uri: string) => Promise<DecodeResult>): Promise<void>`: single-flight (a second call while running just marks "run again"). Batches of 10, with `await new Promise(r => setTimeout(r, 0))` between cards and about 50 ms between batches.
    - A todo with a null `imageUri` → saved as `'no-image'` with no network.
    - A throw → logged with `errorSummary`, left pending, and the run continues.
    - It stops after a batch where every card failed (offline), so it doesn't hammer the network.
  - `requestColourWork(db: Db): void` (debounced 3 s → `runColourQueue`).
  - `useColourStore`: `{ running: boolean; pending: number; readingsVersion: number }`. `readingsVersion` increments after each saved batch; the preview listens to it.
  - `ColourStatusLine`: renders "Working out colours for N cards…" while `running && pending > 0`, styled like `SyncStatusLine`.

- [ ] **Step 1: Write failing `colourService` tests (node:sqlite).**
  - Todos include only cards in collection-binder pockets, not template pockets or catalogue-only cards.
  - A saved reading removes the card from todos; changing `cards.image_small_uri` brings it back.
  - A reading saved with `algorithm_version` 0 is a todo.
  - The override round-trips, and `null` clears it.
- [ ] **Step 2: Write failing queue tests** (fake decode, jest fake timers or real timers with small batches).
  - **Review Focus 3:**
    - 12 todos with one decode rejecting → 11 saved, 1 still a todo, no throw;
    - a `'no-image'` result is saved as no-image;
    - a null-URI todo is saved without calling `decode`;
    - an all-failing batch stops the run;
    - two concurrent `runColourQueue` calls decode each card once.
  - The store's `pending` reaches 0 at the end.
- [ ] **Step 3: Run** `npx jest src/db/__tests__/colourService.test.ts src/features/colour`. Expected: FAIL.
- [ ] **Step 4: Implement**, with a `jest.mock` of `skiaDecode` in the queue test.
- [ ] **Step 5: Wire the triggers:**
  - `hooks.ts` → `requestColourWork(db)` after `runStartupSync` resolves, and after `finishOnboarding`;
  - `placement.ts` after a successful place;
  - `src/features/import/` after `applyImport` succeeds (not `applyImportOwnedOnly`, which places nothing);
  - render `<ColourStatusLine />` under the BinderScreen page footer.
- [ ] **Step 6: Run** `npx tsc --noEmit && npx jest src/db src/features/colour && npm run lint`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: work out card colours in the background`.

### Task 8: Per-card colour fix in the pocket menu

**Files:**
- Modify: `src/features/binders/BinderScreen.tsx` (`pocketMenu`)
- Create: `src/features/colour/colourGroupMenu.ts`

**Interfaces:**
- Consumes: `getColourOverride` / `setColourOverride` (Task 7), `resolveColourGroup` (Task 4), `GROUP_LABELS` (Task 1).
- Produces: `openColourGroupMenu(db: Db, cardId: string): void`. It shows `Alert.alert('Colour group', 'Now: Blue (auto)', [Auto, …13 groups, Cancel])` and saves the choice. On a failure it logs with `errorSummary` and shows "Colour group not changed".

- [ ] **Step 1:** Add a "Colour group…" button to the filled-pocket menu, between "Move (tap a pocket)" and "Clear pocket". Load the current group via a small sync read (`cards` + `card_colours` row → `resolveColourGroup`). The suffix is "(auto)" when no override is set, "(your choice)" otherwise, and "(not worked out yet)" for `'pending'`.
- [ ] **Step 2: Run** `npx tsc --noEmit && npm run lint`. Expected: PASS. There's no unit test (UI glue); Simulator check S5 covers it.
- [ ] **Step 3: Commit** `feat: fix a card's colour group from the pocket menu`.

### Task 9: Page tools: delete and move

**Files:**
- Create: `src/lib/binder/pageOps.ts`, `src/lib/binder/__tests__/pageOps.test.ts`, `src/db/pageService.ts`, `src/db/__tests__/pageService.test.ts`, `src/features/binders/MovePageModal.tsx`
- Modify: `src/features/binders/BinderScreen.tsx` (page label opens the menu)

**Interfaces:**
- Consumes: `assertCollectionBinder` (Task 6).
- Produces:
  - `movedPageOrder<T>(pages: readonly T[], from: number, to: number): T[]` (0-based, pure; `from`/`to` out of range throws).
  - `pageCardCount(db: Db, pageId: string): number`.
  - `deletePage(db: Db, binderId: string, pageId: string): void`: refuses the last page with `UserFacingError("A binder needs at least one page.")`. Never touches `collection`. The page's slots go through the FK cascade.
  - `movePage(db: Db, binderId: string, fromIndex: number, toIndex: number): void`.
  - Both run one sync transaction that renumbers in **two phases** (first set every affected `page_index` to `-(index + 1)`, then to its final value), so the unique index never collides, and both touch `updated_at`.
  - `MovePageModal` props: `{ visible: boolean; pageNumber: number; pageCount: number; onMove(toNumber: number): void; onCancel(): void }`. A TextInput with a number pad; Move is disabled unless the number is an integer in 1…pageCount and differs from `pageNumber`.

- [ ] **Step 1: Write failing tests.**
  - `pageOps`: move 0→2 of `[a,b,c]` → `[b,c,a]`; 2→0 → `[c,a,b]`; out of range throws.
  - `pageService` (node:sqlite), **Review Focus 2:**
    - move page 1 to the end and the last page to the front on a 4-page binder (cards travel with their pages, and indexes are 0…3 with no gaps);
    - delete page 0 of 3 → the remaining pages are reindexed 0…1 and their cards are intact;
    - deleting a page with cards leaves `collection` rows identical;
    - deleting the only page throws `UserFacingError`;
    - a template binder throws;
    - `updated_at` advances.
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/pageOps.test.ts src/db/__tests__/pageService.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `pageOps.ts` and `pageService.ts`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Wire the UI.** The "Page N / M" text becomes a `Pressable` that opens `Alert.alert('Page N', undefined, [Move page…, Delete page…, Cancel])`.
  - Delete page… is omitted when M = 1.
  - Delete of an empty page (`pageCardCount` 0) runs straight away. Otherwise it confirms with the Global Constraints copy, then Delete (destructive) / Cancel.
  - After a delete or move, keep the user on a valid page (clamp `currentPage`).
  - Failures: `UserFacingError` text, or "Page not changed".
- [ ] **Step 6: Run** `npx tsc --noEmit && npm run lint`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: delete and move pages in collection binders`.

### Task 10: Preview model (pure)

**Files:**
- Create: `src/lib/binder/preview.ts`, `src/lib/binder/__tests__/preview.test.ts`

**Interfaces:**
- Consumes: `OrganizePlan` (Task 6), `GROUP_LABELS` (Task 1).
- Produces:
  - `interface PreviewPocket { contents: PocketContents | null; moved: boolean }`.
  - `interface PreviewPage { pageNumber: number; groupKey: string | null; after: PreviewPocket[]; before: (PocketContents | null)[] }`.
  - `interface PreviewSection { key: string | null; label: string; pages: PreviewPage[] }`.
  - `buildPreview(plan: OrganizePlan): { sections: PreviewSection[]; summary: string }`.
  - The summary reads e.g. `"286 cards move · adds 2 pages"`, `"1 card moves"`, `"Nothing moves"`. `moved` is true when `target[i]` differs from `current[i]` and is non-null.
  - Page group = the group whose span covers the page's first filled pocket. Sections merge consecutive pages with the same group, labelled `"Red · 3 pages"`. Ungrouped sorts give one section with `key: null` and `label: ''`.

- [ ] **Step 1: Write failing tests** for the summary wording (0 / 1 / many moves, with and without added pages), section grouping across a page break, `moved` flags, `before` taken from `current` (empty for added pages), and an empty plan (one empty section and `"Nothing moves"`).
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/preview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `preview.ts`.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `feat: preview model for organize plans`.

### Task 11: Preview screen, sort button flow, and the Apply animation

**Files:**
- Create: `src/features/binders/OrganizePreviewScreen.tsx`, `src/features/binders/GroupChipStrip.tsx`, `src/features/binders/PreviewPageDetail.tsx`, `src/features/binders/CardMoveOverlay.tsx`
- Modify: `src/navigation/types.ts` (`OrganizePreview` route; `Binder` gains `appliedMoves?`), the navigator registration, `src/features/binders/BinderScreen.tsx` (sort button → "Organize by" → preview; remove `runOrganize`, the shuffle state and `organizePageGrowth`; play `CardMoveOverlay` on return)
- Delete: `src/features/binders/ShuffleOverlay.tsx`

**Interfaces:**
- Consumes: `buildOrganizePlan`, `applyOrganizePlan` (Task 6), `buildPreview` (Task 10), `useColourStore`, `requestColourWork` (Task 7), `GROUPED_STRATEGIES`, `normaliseGroupOrder`, `GROUP_LABELS` (Task 1).
- Produces:
  - Route `OrganizePreview: { binderId: string; strategy: Exclude<SortStrategy,'custom'>; returnPage: number }`.
  - `Binder` params gain `appliedMoves?: { page: number; moves: { from: number | null; to: number | null; cardId: string }[] }`: slot indexes on `returnPage`, where `null` means the card entered from or left for another page, capped at the page's pockets (≤ 16).
  - `GroupChipStrip` props: `{ keys: string[]; onReorder(keys: string[]): void }`. Long-press a chip and drag it horizontally (gesture-handler Pan after long-press, Reanimated shared values on the UI thread); drop commits the new order. Tail keys aren't passed in.
  - `type AppliedMove = { from: number | null; to: number | null; cardId: string }`, exported from `CardMoveOverlay.tsx` (the element type of `appliedMoves.moves`). `CardMoveOverlay` props: `{ moves: AppliedMove[]; geometry: GridGeometry` (from `src/lib/binder/dnd.ts`)`; imageFor(cardId: string): string | null; onDone(): void }`. Each move animates over about 450 ms: in-page moves slide from the old pocket to the new one, leaving cards slide out and fade, arriving cards fade in. The cost is fixed at ≤ 16 sprites.

- [ ] **Step 1: Preview screen.**
  - On mount: `requestColourWork(db)`, then `buildOrganizePlan` → `buildPreview`, held in state as a snapshot.
  - Header: Cancel, `Preview: ${label}`.
  - `GroupChipStrip` only for grouped strategies. A reorder rebuilds the plan with the new order.
  - A virtualised `FlatList` of sections, 3 mini pages per row. Mini pockets use `expo-image` with `imageSmallUri`, at a small fixed size.
  - The summary line, plus "Working out colours for N cards…" when `pendingColourCount > 0`. When `readingsVersion` changes while the screen is open, show "Colours updated · Refresh", which rebuilds.
  - An Apply button.
- [ ] **Step 2: Page detail.** `PreviewPageDetail` is a modal pager over all preview pages, starting at the tapped one. It has a Before / After segmented toggle, and in After the moved pockets get a 2 px outline.
- [ ] **Step 3: Apply.**
  - `applyOrganizePlan(db, plan)`. On `'stale'`, rebuild the plan and show the Global Constraints copy "This binder changed. Here's the updated preview." Otherwise navigate back to `Binder` with `appliedMoves` computed for `returnPage` from `plan.current` / `plan.target`.
  - Errors: log with `errorSummary`, then `Alert.alert('Sort not applied', 'Something went wrong. Your binder was not changed.')`.
- [ ] **Step 4: BinderScreen.**
  - The ⇅ button (tap and long-press) opens "Organize by" with `STRATEGY_LABELS`, then navigates to `OrganizePreview` with `returnPage: currentPage`.
  - When `route.params.appliedMoves` is present, scroll to that page, mount `CardMoveOverlay`, and clear the param in `onDone`.
  - Delete `ShuffleOverlay.tsx` and its state.
- [ ] **Step 5: Run** `npx tsc --noEmit && npm test && npm run lint && npx expo export --platform ios`. Expected: all pass, and the bundle exports.
- [ ] **Step 6: Commit** `feat: preview and apply re-sorts with a card-move animation`.

### Task 12: Move list: saved group order, snapshot target, stale warning

**Files:**
- Modify: `src/features/binders/MoveListScreen.tsx`, `src/db/movePlan.ts` (returns `plan`, done in Task 6), `src/db/__tests__/organizePlan.test.ts` (add the Done-path cases)

**Interfaces:**
- Consumes: `computeMovePlan(...).plan`, `applyOrganizePlan`, `autoOrganize` (Task 6).
- Produces: no new exports.

- [ ] **Step 1: Write failing tests** in `organizePlan.test.ts`:
  - the move plan for colour-gradient uses the binder's saved `group_order`;
  - applying the move list's `plan` after a colour reading arrived (insert a `card_colours` row between building and applying) writes the snapshot target, not a recompute;
  - applying after a pocket changed returns `'stale'`.
- [ ] **Step 2: Run** `npx jest src/db/__tests__/organizePlan.test.ts`. Expected: FAIL on the new cases (if the Task 6 code already passes them, prove each one can fail with a temporary mutation, then revert).
- [ ] **Step 3: Implement** in `MoveListScreen`.
  - "Done" calls `applyOrganizePlan(db, plan.plan)` for strategies (template restore is unchanged).
  - On `'stale'`: `Alert.alert('Binder changed', 'This binder changed after the move list was made. Your real binder may not match.', [Update anyway → autoOrganize then goBack, Cancel])`.
  - When `plan.plan.pendingColourCount > 0` for colour-gradient, show a header note: "N cards are still having their colour worked out and are at the end, under Not sorted yet."
- [ ] **Step 4: Run** `npx tsc --noEmit && npx jest src/db && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: move list applies the plan you followed and warns when the binder changed`.

### Task 13: Docs, verification and Simulator checklist

**Files:**
- Modify: `docs/idea.md` (record D34+ for the spec's decisions and calls, mark backlog #16 and the touched part of #25 and the organize/binders deferred minors), `docs/architecture.md` (organize plan flow, colour queue, page tools, the `card_colours` table), `PROGRESS.md` (step 7 section), `CLAUDE.md` (status line for step 7, data model additions: `group_order`, `colour_override`, `card_colours`, migration 0009)
- Create: `.superpowers/sdd/2026-12-17-step7-collection-binders/simulator-checklist.md` (gitignored)

- [ ] **Step 1: Run the full verification.** `npx tsc --noEmit`, `npm test`, `npm run lint`, `npx expo export --platform ios`. Record the counts (suites, tests, lint warnings).
- [ ] **Step 2: Update the docs** listed above, keeping their existing style.
- [ ] **Step 3: Write the Simulator checklist**, each item with exact taps:
  - S1: each sort on a real binder;
  - S2: Colour on "4b test" while colours are pending ("Not sorted yet" + status line), then again after the queue finishes;
  - S3: a group reorder persists to the next preview;
  - S4: Apply in 2 taps with the card-move animation;
  - S5: a colour fix via the pocket menu moves the card at the next sort;
  - S6: delete an empty page / a page with cards / the last-page guard; move a page;
  - S7: the stale move-list warning (follow a list, drag one card, tap Done);
  - S8: the 3,000-card preview + Apply (#16);
  - S9: backup → restore keeps colour fixes and group order;
  - S10: offline launch: no colour alerts, cards stay "Not sorted yet".
- [ ] **Step 4: Commit** `docs: record step 7 decisions, architecture and progress`.
