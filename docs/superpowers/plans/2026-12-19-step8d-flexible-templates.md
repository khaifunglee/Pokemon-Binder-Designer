# Step 8d Flexible Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Approved by the user 2026-12-19** with all ten builder rulings as written (subagent-driven execution).
>
> **Workflow for this step (CLAUDE.md, handoff 2026-12-19):** subagent-driven. Each task is marked **[Sonnet]** or **[Opus]**: Sonnet implements by default, Opus only where the task needs design judgment. **No per-task reviews.** After Task 12, stop and ask the user to clear the conversation, then run one whole-branch review on Opus plus `security-auditor` (scope parsing, backup and user-added data changed). Show findings with a recommendation per item and wait for the user's decision. Doc tasks (11, 12 docs) go to a Haiku subagent, handed the facts as a file.

**Goal:** Artist templates and a new "master set by Pokémon" template can be sorted (preview → Apply), dragged, given hand-added cards (extras), and re-sorted physically, while still filling themselves from the collection.

**Architecture:** The scope JSON gains a `pokemon` type and an `extras` list (no SQL change; a no-op migration bumps the backup version). Natural pocket keys append extras, so pocket sync treats them as in scope. Sorting reuses the collection organize code: a pure `templateSortSequence` feeds the same `buildSequence` / `targetsFromSequence` / `OrganizePlan`, and `organize.ts` dispatches template binders to a `templateOrganize.ts` branch that moves whole slot rows (card, variant, seen card) under a `slotFingerprint` guard. The UI reuses the Organize sheet, preview, move list and a drag hook extracted from the collection binder screen.

**Tech Stack:** Expo SDK 54, React Native, TypeScript strict, Reanimated 4 + gesture-handler, Drizzle + expo-sqlite (tests on `node:sqlite`), Jest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-18-step8d-flexible-templates-design.md` (§2.1 → Tasks 1, 2, 10; §2.2 → Tasks 5-9; §2.3 → Tasks 1, 4, 9, 10; §2.4 → Tasks 3, 12). Project rules: `CLAUDE.md`. Carry-over: handoff step 6 (template fingerprint misses a catalogue-order change) → Task 5.

## Global Constraints

- Branch `feat/step8d-flexible-templates` from `feat/step8c-collection-prices` (create it first). Commits: one logical change each, conventional, ending with a blank line then `Co-Authored-By: Claude <Model> 5.5 <noreply@anthropic.com>` naming the model that wrote the commit (Sonnet, Opus or Haiku). Never push, merge, touch master or rewrite history.
- Never edit `src/lib/import/__tests__/groundTruth.test.ts`. No formatters (`prettier`, `eslint --fix`). No new dependencies. No `any` without a justifying comment.
- `src/lib/**` stays pure (no React, no DB). `db.transaction` callbacks are synchronous; never `await` inside. SQL parameterised only; `inArray` chunked at 500.
- "Flexible template" = `kind === 'template'` and scope type `artist` or `pokemon`. Set and Pokédex-range templates behave exactly as today (Restore order, no drag, no sort, no extras).
- Scope shapes exactly: `{ type: 'pokemon', dex: number, mode: 'complete' | 'master', extras: TemplateExtra[] }`, `{ type: 'artist', artist: string, extras: TemplateExtra[] }`, `TemplateExtra = { cardId: string; variant: string | null }`. Old artist scopes without `extras` parse as `extras: []`. Max 500 extras (`MAX_TEMPLATE_EXTRAS`). Extras in artist and Pokémon-complete scopes have `variant: null`.
- Natural order = in-scope cards earliest print first (`compareEarliestPrintFirst`), then extras in the order added, skipping any extra whose pocket key is already present.
- Copy exactly: type choice `Pokémon` (blurb `Every card of one Pokémon, all forms.`); labels `Pikachu · Master set` / `Pikachu · Complete`; menu label `Release order` replaces `Master set` for flexible templates (sheet, preview title, move list title); `Add a card…` (header button text `＋ card`); `Already in this binder.`; `Remove from this binder`; cap message `This binder already has 500 added cards.`; pending refusal reuses `Put away your new cards first.`
- Sort over every pocket (owned and missing); ownership never changes; `seen_card_id` moves with its pocket; out-of-scope pockets go last in current order; empty filler pockets are packed out. Apply is one fingerprint-guarded transaction (D38) and writes `sort_strategy`, `group_order`, `updated_at`. A drag sets `sort_strategy = 'custom'`.
- Physical move list for flexible templates moves only sleeved pockets (`seen_card_id` not null); "Done" applies the plan shown. A drag produces no move list.
- Pocket sync stays append-only: new keys (including extras) go at the end; nothing reflows by itself.
- Alerts never show raw error text: log `errorSummary(e)` with a tag, show a plain sentence or a `UserFacingError` message.
- Verification per task: `npx tsc --noEmit`, the task's jest paths, `npm run lint` (0 errors). Full `npm test` and `npx expo export --platform ios --output-dir <scratchpad>/export8d` in Task 12.

## Review Focus

- A crafted backup or DB row with bad extras (duplicates, 501 entries, a variant on a complete scope, unknown variant key, extra keys or `__proto__`, non-array): refused as damaged, never restored. Tests in Tasks 1 and 3.
- An extra whose card is not in this device's catalogue (restore on a device missing that set): the restore succeeds, no foreign-key error, the binder opens, and the pocket appears once the card downloads. Tests in Tasks 2 and 3.
- A sort over pockets that are out of scope, duplicated, or gaps left by a removed extra: out-of-scope last, gaps packed, every card pocket present exactly once with its seen card. Tests in Task 6.
- The binder changing between preview and Apply (an ownership tick, a sync appending a new card, a drag, an extra added): Apply writes nothing and reports stale. Test in Task 6.
- Adding an extra twice quickly, an extra already in scope, a variant the card lacks, or at the 500 cap: refused with the copy above, no duplicate pocket. Tests in Task 4.

---

### Task 1: Scope type, parser and label [Sonnet]

**Files:**
- Modify: `src/lib/template/scope.ts`
- Test: `src/lib/template/__tests__/scope.test.ts`

**Interfaces:**
- Produces:
  - `interface TemplateExtra { cardId: string; variant: string | null }`
  - `TemplateScope` gains `{ type: 'pokemon'; dex: number; mode: 'complete' | 'master'; extras: TemplateExtra[] }`; the artist member becomes `{ type: 'artist'; artist: string; extras: TemplateExtra[] }`.
  - `type FlexibleScope = Extract<TemplateScope, { type: 'artist' | 'pokemon' }>`; `isFlexibleScope(scope: TemplateScope | null): scope is FlexibleScope`
  - `extrasUseVariants(scope: FlexibleScope): boolean` (true only for Pokémon master)
  - `MAX_TEMPLATE_EXTRAS = 500`
  - `scopeLabel(scope: TemplateScope, displayName?: string)` (parameter renamed from `setName`; for `pokemon` it is the species name, falling back to `#<dex>`)

- [ ] **Step 1: Failing tests** in `scope.test.ts`:
  - `parses an old artist scope without extras as extras: []`: `parseTemplateScope('{"type":"artist","artist":"Ken Sugimori"}')` equals `{ type: 'artist', artist: 'Ken Sugimori', extras: [] }`.
  - `parses a pokemon scope`: `{ type: 'pokemon', dex: 25, mode: 'master', extras: [{ cardId: 'sv1-1', variant: 'holofoil' }] }` round-trips through `JSON.stringify` → parse unchanged; without `extras` it parses with `extras: []`.
  - `rejects bad pokemon scopes`: dex 0, 10000, 2.5; mode `'x'`; an extra key `foo`.
  - `rejects bad extras` (each returns null): extras not an array; 501 entries; an entry with keys other than exactly `cardId`, `variant`; `cardId` `''` or 201 chars; variant `'shiny'` (not in `KNOWN_VARIANTS`); variant `'normal'` on an artist scope or a Pokémon complete scope; the same `cardId` + `variant` twice; an entry carrying `__proto__` (parsed from a JSON string).
  - `accepts 500 extras` on a Pokémon master scope.
  - `scopeLabel`: `('pokemon' master, 'Pikachu')` → `Pikachu · Master set`; complete → `Pikachu · Complete`; no name → `#25 · Complete`.
  - `isFlexibleScope` true for artist and pokemon, false for set, pokedex and null; `extrasUseVariants` true only for Pokémon master.
- [ ] **Step 2: Run** `npx jest src/lib/template/__tests__/scope.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** in `scope.ts`. Artist accepts exact keys `['type','artist']` or `['type','artist','extras']`; Pokémon accepts `['type','dex','mode']` or with `'extras'`. A private `parseExtras(value: unknown, variantsAllowed: boolean): TemplateExtra[] | null` uses `hasExactKeys`, `isId`, `KNOWN_VARIANTS` (from `../tcgdex/mappers`) and a `Set` of `cardId + variant` for duplicates. `isDexNumber` is reused for `dex`. Fix every exhaustiveness error `tsc` reports (`scopeLabel` switch, `CreateTemplateScreen` call site's argument name).
- [ ] **Step 4: Run** the jest file and `npx tsc --noEmit`; expect PASS. (Other modules that build artist scopes, e.g. `ArtistScopePicker`, now need `extras: []`; add it.)
- [ ] **Step 5: Commit** `feat: add the pokemon template scope and template extras`.

### Task 2: Natural keys and catalogue for Pokémon scopes and extras [Sonnet]

**Files:**
- Modify: `src/lib/template/pockets.ts`, `src/db/templateService.ts`
- Test: `src/lib/template/__tests__/pockets.test.ts`, `src/db/__tests__/templateService.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
  - `naturalPocketKeys(scope, cards, species)` handles `pokemon`: card ids from `species.cardIdsByDex.get(scope.dex)` (already earliest print first), complete → one `{ kind: 'card', cardId, variant: null }` per card, master → one per variant (a card with no variants gets `variant: null`, as set master does). Extras are **not** added here.
  - `withExtras(natural: readonly PocketKey[], extras: readonly TemplateExtra[]): PocketKey[]` in `pockets.ts`: appends each extra's card key unless its `pocketKeyId` is already present.
  - `ScopeCatalogue` gains `inScope: readonly PocketKey[]` (natural keys without extras) and `extraIds: ReadonlySet<string>` (`pocketKeyId`s of extras that are appended, i.e. not already in scope). `natural` is now `withExtras(inScope, knownExtras)`.
  - `TemplateState` gains `removableSlotIds: Set<string>` (pockets whose key id is in `extraIds`).
  - `loadScopeCatalogue` for `pokemon`: builds or reuses `speciesCache` (same query as Pokédex), then reads `variants` for that dex's card ids (chunked `inArray`) for master mode. Pokémon and artist in-scope keys are cached under the scope's id **without** `extras`, so adding an extra never rescans the catalogue. Extras are filtered to card ids present in `cards` before `withExtras` (one chunked `inArray` query), so an unknown card never gets a pocket.

- [ ] **Step 1: Failing pure tests** in `pockets.test.ts`: Pokémon complete over a species index with cards A (2020), B (2018, TAG TEAM with dexIds [25, 133]) gives keys B, A with `variant: null`; master gives one key per variant and `variant: null` for a no-variant card; `withExtras` appends `[{c, null}]` after natural, skips an extra already present, keeps added order.
- [ ] **Step 2: Failing db tests** in `templateService.test.ts` (seed with `seedCatalogue`, `clearCatalogueCache()` in `beforeEach`):
  - `creates a pokemon master template with one pocket per card and variant, earliest print first`.
  - `a TAG TEAM card counts for each of its Pokémon`.
  - `extras get pockets after the in-scope cards`: artist scope with one extra from another artist → last pocket is the extra; `getTemplateState(...).removableSlotIds` holds exactly that slot.
  - `an extra already in scope adds no pocket and is not removable`.
  - `an extra whose card is not in the catalogue gets no pocket` and `getTemplateState` does not throw; seeding the card later then `syncTemplatePockets` appends it at the end.
  - `a new in-scope card is appended at the end after the extras` (D24): seed a new Pikachu card, sync → it is the last pocket; earlier pockets unchanged.
- [ ] **Step 3: Run** `npx jest src/lib/template/__tests__/pockets.test.ts src/db/__tests__/templateService.test.ts`; expect FAIL.
- [ ] **Step 4: Implement** as in Interfaces. `createTemplateBinder` needs no change beyond accepting the new scope (it already stores the parsed scope).
- [ ] **Step 5: Run** the same command plus `npx jest src/db`; expect PASS.
- [ ] **Step 6: Commit** `feat: build pockets for pokemon templates and extras`.

### Task 3: Backup version bump and scope backup tests [Sonnet]

**Files:**
- Create: `drizzle/0011_step8d-flexible-templates.sql` via `npx drizzle-kit generate --custom --name=step8d-flexible-templates` (contents: a SQL comment only), plus the generated `drizzle/meta/*` and `drizzle/migrations.js` changes
- Modify: `src/lib/backup/upgrades.ts`, `src/lib/backup/validate.ts` (doc comment on `checkTemplateColumns` only)
- Test: `src/lib/backup/__tests__/upgrades.test.ts`, `src/lib/backup/__tests__/templateScopeBackup.test.ts`, `src/db/__tests__/templateBackup.test.ts`

**Interfaces:**
- Produces: `UPGRADES[11]` identity; `CURRENT_SCHEMA_VERSION` becomes 12.

- [ ] **Step 1: Failing tests:**
  - `upgrades.test.ts`: `UPGRADES[11]: flexible templates` leaves data untouched; the chain test passes with the new entry.
  - `templateScopeBackup.test.ts`: a v11 file whose artist binder's `template_scope` is `{"type":"artist","artist":"Ken Sugimori"}` parses and the restored scope has `extras: []`; a current-version file with a bad extras scope (duplicate entry, a variant on an artist extra, 501 entries) is refused with the damaged reason.
  - `templateBackup.test.ts` (node:sqlite, `buildBackup` → `parseBackup` → `applyRestoreWrites`, as the existing tests there): `a pokemon master template with extras round-trips` (scope equal including extras order; pockets, `seen_card_id` and order equal); `an old backup with an artist template restores and opens` (`getTemplateState` succeeds, `extras: []`); `an extra whose card is missing on this device restores without error` (`partitionForCatalogue` empties its pocket; the scope keeps the extra; the binder opens).
- [ ] **Step 2: Run** `npx jest src/lib/backup src/db/__tests__/templateBackup.test.ts`; expect FAIL (no entry 11, version mismatch).
- [ ] **Step 3: Implement:** generate the custom migration; write only a comment explaining why (backup schema version must move so an older app refuses backups with Pokémon scopes or extras as "newer"); add `11: (data) => data` with a comment (old artist scopes parse with `extras: []`); confirm `migrations.js` lists `m0011`. Update the `checkTemplateColumns` comment to say artist and Pokémon pockets are checked alike (no rule change: `dex_number` only on Pokédex templates).
- [ ] **Step 4: Run** `npx jest src/lib/backup src/db`; expect PASS.
- [ ] **Step 5: Commit** `feat: bump the backup version for flexible template scopes`.

### Task 4: Add and remove extras [Sonnet]

**Files:**
- Modify: `src/db/templateService.ts`
- Test: `src/db/__tests__/templateExtras.test.ts` (create)

**Interfaces:**
- Consumes: Tasks 1-2 (`withExtras`, `extraIds`, `isFlexibleScope`, `extrasUseVariants`, `MAX_TEMPLATE_EXTRAS`).
- Produces:
  - `appendMissingPocketsSync(tx: Tx, binderId: string, natural: readonly PocketKey[]): number` (private): the body of today's `syncTemplatePockets` transaction (reuse trailing `none` slots, `assertGrowthFits`, append pages, `seenCardId: null`, no `updated_at` bump). `syncTemplatePockets` calls it.
  - `addTemplateExtra(db: Db, binderId: string, cardId: string, variant: string | null): Promise<void>`
  - `removeTemplateExtra(db: Db, binderId: string, slotId: string): Promise<void>`
  - `ALREADY_IN_BINDER_MESSAGE = 'Already in this binder.'` (exported for the picker)

- [ ] **Step 1: Failing tests** in `templateExtras.test.ts`:
  - `adds an extra as a new pocket at the end` (artist scope, `variant: null`); `updated_at` advances; the stored scope lists it.
  - `master mode adds one pocket per chosen variant`; `complete mode refuses a non-null variant` and `master mode refuses a variant the card lacks` (plain `Error`, nothing written).
  - `refuses a card already in scope` and `refuses the same extra twice` with `UserFacingError` `Already in this binder.`; two `addTemplateExtra` calls started together leave exactly one pocket.
  - `refuses at 500 extras` with `This binder already has 500 added cards.`
  - `refuses set and Pokédex templates and collection binders`.
  - `removes an extra`: the slot becomes empty (`card_id`, `variant`, `seen_card_id` null), the extra leaves the scope, later pockets keep their positions, the collection is unchanged, `updated_at` advances.
  - `refuses to remove an in-scope pocket` (and an extra that has since entered scope).
- [ ] **Step 2: Run** `npx jest src/db/__tests__/templateExtras.test.ts`; expect FAIL.
- [ ] **Step 3: Implement.** `addTemplateExtra`: read binder + scope (`isFlexibleScope` or throw), card row (`variants`), validate the variant (`extrasUseVariants` → must be in `card.variants`, or null when it has none; else must be null), `await loadScopeCatalogue` for the scope; then one transaction that re-reads the scope (a concurrent add may have landed), re-checks duplicate (pocket key id in the existing pockets or in `withExtras(natural, scopeExtras)`) and the cap, writes the new scope (`parseTemplateScope` must accept it), calls `appendMissingPocketsSync` with `withExtras(inScopeNatural, newExtras)` and bumps `updated_at`. Use `catalogue.inScope` (Task 2) for the in-scope keys. `removeTemplateExtra`: catalogue load, then a transaction checking the slot belongs to the binder and its key id is in `extraIds`, filtering the extra out of the scope, blanking the slot and bumping `updated_at`.
- [ ] **Step 4: Run** the jest file and `npx jest src/db`; expect PASS.
- [ ] **Step 5: Commit** `feat: add and remove hand-added cards on flexible templates`.

### Task 5: Restore fingerprint covers catalogue order (8a carry-over) [Sonnet]

**Files:**
- Modify: `src/lib/template/restoreOrder.ts`, `src/db/templateService.ts` (`readRestorePlan`)
- Test: `src/lib/template/__tests__/restoreOrder.test.ts`, `src/db/__tests__/templateEdgeCases.test.ts`

**Interfaces:**
- Produces: `naturalOrderFingerprint(natural: readonly PocketKey[]): string` (`fnv1a32` over the JSON of `pocketKeyId`s, hex). `readRestorePlan`'s fingerprint becomes `` `${slotFingerprint(slotRows)}|${naturalOrderFingerprint(catalogue.natural)}` ``; `applyTemplateRestore`'s in-transaction re-check compares the same composite (recompute the natural part from the plan's catalogue).

- [ ] **Step 1: Failing tests:** pure: two natural orders with the same keys in a different order give different fingerprints, the same order gives the same. db: compute a restore plan on an artist template, change a set's `release_date` so the natural order changes (`clearCatalogueCache()`), then `applyTemplateRestore` with the old fingerprint returns `'stale'` and writes nothing.
- [ ] **Step 2: Run** `npx jest src/lib/template/__tests__/restoreOrder.test.ts src/db/__tests__/templateEdgeCases.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** the same command; expect PASS.
- [ ] **Step 5: Commit** `fix: make template restore stale when the catalogue order changes`.

### Task 6: Sort engine for flexible templates [Opus]

Design judgment: reuse the collection organize pipeline without a fourth copy, keep `seen_card_id` with its pocket, choose the fingerprint, and keep the collection path byte-for-byte unchanged.

**Files:**
- Create: `src/lib/template/templateSort.ts`, `src/lib/template/__tests__/templateSort.test.ts`
- Create: `src/db/organizeSlots.ts` (move `loadOrganizeSlotsSync`, `asColourGroupKey`, `toContents`, `ApplyResult` out of `organize.ts`; `organize.ts` re-exports `asColourGroupKey`, `ApplyResult` and `OrganizePlan` so `colourService.ts` and tests keep compiling)
- Create: `src/db/templateOrganize.ts`, `src/db/__tests__/templateOrganize.test.ts`
- Modify: `src/db/organize.ts`, `src/db/binderGuards.ts`, `src/db/templateService.ts` (export `readTemplateSlotRowsSync` = today's `readSlotRowsSync`, `assertGrowthFitsSync` = today's `assertGrowthFits`), `src/db/__tests__/binderGuards.test.ts`, `src/db/__tests__/colourService.test.ts`

**Interfaces:**
- Consumes: `buildSequence`, `targetsFromSequence`, `assertPlanKeepsEveryCard`, `OrganizeSlot`, `SequenceResult`, `SequenceContext` (`src/lib/binder/organize.ts`); `slotFingerprint` (`src/lib/binder/fingerprint.ts`); `slotToPocketKey`, `pocketKeyId` (`pockets.ts`); `ScopeCatalogue`, `loadBinderCatalogue`, `syncPocketsTolerant` (`templateService.ts`); `appendPagesForSlotsSync`.
- Produces:
  - `templateSortSequence(slots: readonly OrganizeSlot[], natural: readonly PocketKey[], strategy: Exclude<SortStrategy, 'custom'>, ctx: SequenceContext & { groupOrder?: readonly string[] }): SequenceResult` (pure). Each filled slot's key is `{ kind: 'card', cardId, variant }`; the first slot per natural key id is in scope, the rest (unknown key, duplicates) are out of scope. `master-set` → in-scope entries in natural order, no page breaks, `groups: []`; other strategies → `buildSequence(inScopeEntries, strategy, ctx)`. Out-of-scope entries are appended right after the (trimmed) sequence in current order. Empty slots contribute nothing.
  - `isFlexibleTemplateBinder(binder: Pick<BinderRow, 'kind' | 'templateScope'>): boolean` and `assertSortableBinder(binder: Pick<BinderRow, 'kind' | 'templateScope'>): void` (throws `Error('collection binders or flexible templates only')`) in `binderGuards.ts`; both run `parseTemplateScope` on the stored value.
  - `interface PreparedOrganizePlan { plan: OrganizePlan; organizeSlots: OrganizeSlot[]; sleeved: boolean[] | null }` (`sleeved[i]` = pocket i holds a physical card; null for collection binders, where every filled pocket does).
  - `prepareTemplateOrganizePlan(db: Db, binderId: string, strategy, groupOrder: readonly string[] | undefined, natural: readonly PocketKey[]): PreparedOrganizePlan` (sync, `templateOrganize.ts`). `plan.fingerprint = slotFingerprint(readTemplateSlotRowsSync(db, binderId))`; `groupOrder` defaults to `binder.groupOrder?.[strategy]` as collection binders do; `sleeved` from `seenCardId !== null`.
  - `applyTemplateOrganizeSync(tx: Tx, binder: BinderRow, plan: OrganizePlan): ApplyResult`: re-reads slot rows; `slotFingerprint` mismatch → `{ status: 'stale' }`; `assertPlanKeepsEveryCard`; `assertGrowthFitsSync` before appending `plan.pagesToAdd` pages; writes each changed target ordinal as the source row's `cardId`, `variant`, `seenCardId` (`condition` and `dexNumber` null), or all null for an empty target; then `sortStrategy`, merged `groupOrder` (grouped sorts), `updatedAt`.
  - In `organize.ts`: `prepareBinderOrganizePlan(db: Db, binderId: string, strategy, groupOrder?: readonly string[]): Promise<PreparedOrganizePlan>` (collection → today's `prepareOrganizePlan` with `sleeved: null`; flexible template → `loadBinderCatalogue`, `syncPocketsTolerant`, then `prepareTemplateOrganizePlan`; anything else → `assertSortableBinder` throws) and `planOrganize(db, binderId, strategy, groupOrder?): Promise<OrganizePlan>`. `applyOrganizePlan` reads the binder in its transaction and dispatches template binders to `applyTemplateOrganizeSync` (collection branch unchanged). `autoOrganize` uses `prepareBinderOrganizePlan` then `applyOrganizePlan`. The sync `buildOrganizePlan` / `prepareOrganizePlan` stay collection-only (existing tests unchanged).

- [ ] **Step 1: Failing pure tests** in `templateSort.test.ts`:
  - `master-set is the natural order with extras last`: slots in shuffled order, natural `[a, b, extra]` → sequence slot ids in that order, no nulls.
  - `out-of-scope and duplicate pockets go last in current order`.
  - `empty slots are packed out` (a gap mid-binder disappears from the sequence).
  - `grouped sorts cover owned and missing alike with page padding`: `rarity` over 4 cards in two buckets, `slotsPerPage` 3 → second group starts at index 3.
  - `every filled slot appears exactly once` for each strategy on a mixed fixture.
- [ ] **Step 2: Failing db tests** in `templateOrganize.test.ts` (node:sqlite, artist template with one owned+sleeved card, one missing card, one extra; Pokémon template):
  - `plans and applies a colour sort over every pocket`: after `applyOrganizePlan`, pocket order matches `plan.target`, each card's `seen_card_id` moved with it, `collection` unchanged, `sort_strategy` is `colour-gradient`, `updated_at` advanced.
  - `Release order (master-set) restores natural order after a drag`.
  - `grouped sort adds pages when padding needs them and saves the group order`.
  - `refuses when the binder changed since the plan`: build plan, then each of: `flipPocketOwned` on a pocket, `addTemplateExtra`, a swapped pocket → `{ status: 'stale' }`, nothing written.
  - `a new card after a sort is appended at the end` (`syncTemplatePockets`), sorted positions unchanged.
  - `refuses a sort that would outgrow the backup limits` (mock `growthFitsBackup` to return false; `UserFacingError`, nothing written).
  - `set and Pokédex templates are refused` by `prepareBinderOrganizePlan`.
  - `colourService.test.ts`: `listColourTodos` on a flexible template lists its missing cards' pockets too.
  - `binderGuards.test.ts`: `isFlexibleTemplateBinder` / `assertSortableBinder` for collection, artist, Pokémon, set, Pokédex and a template with an unparsable scope.
- [ ] **Step 3: Run** `npx jest src/lib/template/__tests__/templateSort.test.ts src/db/__tests__/templateOrganize.test.ts src/db/__tests__/binderGuards.test.ts src/db/__tests__/colourService.test.ts`; expect FAIL.
- [ ] **Step 4: Implement** as in Interfaces. Move code into `organizeSlots.ts` first, run `npx jest src/db/__tests__/organizePlan.test.ts src/db/__tests__/step7EdgeCases.test.ts` (must stay green untouched), then add the template branch.
- [ ] **Step 5: Run** the Step 3 command plus `npx jest src/db src/lib/binder`; expect PASS.
- [ ] **Step 6: Commit** in two: `refactor: move organize slot loading into its own module` and `feat: sort flexible templates with the collection organize engine`.

### Task 7: Physical move list and drag swap for flexible templates [Sonnet]

**Files:**
- Modify: `src/db/movePlan.ts`, `src/db/templateService.ts`
- Test: `src/db/__tests__/templateOrganize.test.ts` (extend)

**Interfaces:**
- Consumes: Task 6 `prepareBinderOrganizePlan`, `PreparedOrganizePlan.sleeved`.
- Produces:
  - `computeMovePlan(db, binderId, strategy)` (signature unchanged) works for flexible templates: uses `prepareBinderOrganizePlan`; when `sleeved` is non-null, `DiffPocket.occupied = sleeved[ordinal]` (ordinals past `current` unoccupied) and `targetSources` only holds sleeved sources; for templates it first refuses with `UserFacingError('Put away your new cards first.')` when `getTemplateState(...).pending.length > 0`.
  - `swapTemplatePockets(db: Db, binderId: string, slotIdA: string, slotIdB: string): void` in `templateService.ts`: one sync transaction; refuses unless the binder is a flexible template and both slots are on its pages; swaps `cardId`, `variant`, `seenCardId`; sets `sortStrategy: 'custom'` and `updatedAt`. Same slot → no-op.

- [ ] **Step 1: Failing tests:** `the move list moves only sleeved pockets` (two owned+acknowledged, one missing; the missing pocket never appears in an instruction; `movingCount` counts sleeved only); `the move list refuses with pending cards`; `Done applies the plan shown` (`applyOrganizePlan(movePlan.plan)` → applied); `swapTemplatePockets swaps whole pockets and sets custom`; `swap into an empty filler pocket moves the card`; `swap refuses a set template and a slot from another binder`.
- [ ] **Step 2: Run** `npx jest src/db/__tests__/templateOrganize.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** the jest file and `npx jest src/db`; expect PASS.
- [ ] **Step 5: Commit** `feat: physical re-sort and pocket swap for flexible templates`.

### Task 8: Extract the drag and card-move hooks [Opus]

Design judgment: a behaviour-preserving refactor of gesture code on the UI thread, shared by two screens. No visible change to collection binders.

**Files:**
- Create: `src/features/binders/useBinderDrag.ts`, `src/features/binders/useCardMovePlayback.ts`
- Modify: `src/features/binders/BinderScreen.tsx` (`CollectionBinderScreen` uses both hooks)

**Interfaces:**
- Produces:
  - `useBinderDrag<P extends GridPocket>(options: { pagesRef: RefObject<readonly { pockets: P[] }[]>; currentPageRef: RefObject<number>; pagerRef: ReturnType<typeof useBinderPager>['pagerRef']; flipPage(dir: number): void; layoutGrid: { rows: number; cols: number; pocketWidth: number; pocketHeight: number }; canDrag(pocket: P): boolean; onDrop(source: P, target: P): void }): { panGesture; dragging: P | null; dragX; dragY; dragActive; measureGeometry(): void }`. Holds today's `LONG_PRESS_MS`, `EDGE_WIDTH`, `EDGE_DWELL_MS`, `EDGE_COOLDOWN_MS`, the edge-dwell `useFrameCallback`, `pocketAt` hit-testing and the Medium haptic on pick-up.
  - `useCardMovePlayback(options: { appliedMoves: AppliedMoves | undefined; pagesRef; jumpTo(index: number): void; navigation; slotIdAt(page: number, index: number): string | undefined }): { cardMove; cardMoveShown(pagerHeight: number): boolean; hiddenSlotIds: ReadonlySet<string>; imageFor(cardId: string): string | null; finish(): void }`. Holds the consume-once, `transitionEnd` + `CARD_MOVE_START_FALLBACK_MS` logic now in `CollectionBinderScreen`.
  - Exact hook signatures may be tightened by the implementer; `CollectionBinderScreen` behaviour must not change.

- [ ] **Step 1: Extract** both hooks from `CollectionBinderScreen` without changing behaviour; `finishSwap`, stacking and tap-to-move stay in the screen and are passed as `onDrop`.
- [ ] **Step 2: Verify** `npx tsc --noEmit`, `npm run lint` (0 errors, no new `exhaustive-deps` suppressions beyond the existing edge-watcher one), `npx jest src/lib/binder`.
- [ ] **Step 3: Commit** `refactor: share the binder drag and card-move hooks`.

### Task 9: Flexible template screens: sort, drag, extras, menus [Sonnet]

**Files:**
- Modify: `src/features/binders/strategyLabels.ts`, `src/features/binders/OrganizePreviewScreen.tsx`, `src/features/binders/PreviewPageDetail.tsx`, `src/features/binders/MoveListScreen.tsx`, `src/features/binders/BinderListScreen.tsx`, `src/features/template/TemplateBinderView.tsx`, `src/navigation/types.ts`

**Interfaces:**
- Consumes: Task 4 `addTemplateExtra`/`removeTemplateExtra`, `TemplateState.removableSlotIds`; Task 6 `planOrganize`, `applyOrganizePlan`, `isFlexibleTemplateBinder`; Task 7 `swapTemplatePockets`, `computeMovePlan`; Task 8 hooks; `ownedLookupFrom`, `GreyscaleCardFace`.
- Produces:
  - `strategyLabelsFor(flexibleTemplate: boolean): [Exclude<SortStrategy, 'custom'>, string][]` and `strategyLabel(strategy, flexibleTemplate: boolean): string` in `strategyLabels.ts` (`master-set` → `Release order` when flexible). `STRATEGY_LABELS` stays for collection binders.
  - Navigation: `PickerSets: { binderId: string; slotId: string } | { binderId: string; addExtra: true }`, same union for `PickerCards` (plus `setId`). (Consumed by Task 10.)

- [ ] **Step 1: Preview.** `buildSnapshot` becomes async via `planOrganize` (keep the build token so only the newest build lands). For template binders the snapshot carries `owned: OwnedLookup` read from `collection`; `MiniPocket` and `PreviewPageDetail`'s `DetailPocket` render `GreyscaleCardFace` when `!owned.owns(contents.cardId, contents.variant)`. Title uses `strategyLabel`. Apply unchanged (`applyOrganizePlan` dispatches); `popTo('Binder', { binderId, appliedMoves })` works for both kinds.
- [ ] **Step 2: Move list.** Title uses `strategyLabel` with the binder's flexibility (read once with `isFlexibleTemplateBinder`). The strategy path already calls `computeMovePlan`, `applyOrganizePlan`, `autoOrganize`; the pending refusal arrives as a `UserFacingError` and shows through `failureMessage`.
- [ ] **Step 3: Binder list.** For flexible templates the template sheet's `Restore order` becomes `Physical re-sort…`, opening the strategy sheet from `strategyLabelsFor(true)` → `ResortMoves { binderId, strategy }`. Set and Pokédex templates keep `Restore order`.
- [ ] **Step 4: Template view** (flexible scopes only, decided once from `state.scope` with `isFlexibleScope`; set/Pokédex render exactly as today):
  - Header: `Stats` · `⇅` (opens `OptionSheet` titled `Organize by` with `strategyLabelsFor(true)` → `OrganizePreview { binderId, strategy, returnPage }`) · `＋ card` (→ `PickerSets { binderId, addExtra: true }`). The `Restore order` header button stays for set/Pokédex.
  - Drag: `useBinderDrag` with `canDrag = pocket.key.kind === 'card'`, `onDrop` → `swapTemplatePockets` then `reload()`, Light haptic; failure alert `Card not moved` / `Something went wrong. Your pockets were not changed.` Pass `gesture` and `scrollEnabled` to `BinderPager` and `hiddenSlotIds` to `PageGrid` as the collection screen does.
  - Card-move animation: `useCardMovePlayback` with `route.params.appliedMoves`, `CardMoveOverlay` as `pagerOverlay`; reload state before playing.
  - Long-press a pocket in `removableSlotIds` → `OptionSheet` with `Remove from this binder` (destructive) → `removeTemplateExtra` then `reload()`; other pockets have no long-press menu. Tap behaviour (toggle owned / variant menu) unchanged.
  - Update the component doc comment (drag & drop now exists for flexible templates).
- [ ] **Step 5: Verify** `npx tsc --noEmit`, `npm run lint` (0 errors), `npx jest src/lib src/db`.
- [ ] **Step 6: Commit** `feat: sort, drag and edit flexible templates from the binder screen`.

### Task 10: Picker add-to-template mode and the Pokémon create flow [Sonnet]

**Files:**
- Create: `src/features/cards/pickTarget.ts`, `src/features/template/PokemonScopePicker.tsx`
- Modify: `src/features/cards/PickerSetsScreen.tsx`, `src/features/cards/PickerCardsScreen.tsx`, `src/features/template/CreateTemplateScreen.tsx`

**Interfaces:**
- Consumes: Task 9 navigation union; Task 4 `addTemplateExtra`, `ALREADY_IN_BINDER_MESSAGE`; Task 1 `extrasUseVariants`, `scopeLabel`; `loadScopeCatalogue` (species index), `foldText` (`src/lib/search.ts`).
- Produces:
  - `pickCard(db: Db, params: RootStackParamList['PickerSets'], card: CardRow, variant?: string): Promise<boolean>` in `pickTarget.ts`: `slotId` → `placeIntoSlot` (unchanged); `addExtra` → `addTemplateExtra(db, binderId, card.id, chosen)` where `chosen` is null unless the binder's scope `extrasUseVariants`, then `variant ?? card.variants[0] ?? null`. A `UserFacingError` shows `Alert.alert(e.message)` and returns false (picker stays open); other errors log `[picker]` + `errorSummary` and show `Card not added` / `Something went wrong. Your binder was not changed.`
  - `PokemonScopePicker({ onChange }: { onChange(scope: TemplateScope | null, displayName?: string): void })`: a search field over the species index (`nameByDex`, matched by folded name or dex number), a list of `#025 Pikachu` rows, then a `Complete` / `Master set` segment (default `Master set`); reports `{ type: 'pokemon', dex, mode, extras: [] }` and the species name.

- [ ] **Step 1: Picker.** Both screens call `pickCard` and only navigate back when it returns true. In add-extra mode the long-press variant menu shows only when `extrasUseVariants` (complete-mode extras take any variant).
- [ ] **Step 2: Create flow.** `TYPE_CHOICES` gains `{ type: 'pokemon', title: 'Pokémon', blurb: 'Every card of one Pokémon, all forms.' }` after Artist; the scope step renders `PokemonScopePicker`; `handleScopeChange` passes the species name as `displayName` so Next fills `Pikachu · Master set`.
- [ ] **Step 3: Verify** `npx tsc --noEmit`, `npm run lint` (0 errors), `npx jest src/lib src/db`, `npx expo export --platform ios --output-dir <scratchpad>/export8d`.
- [ ] **Step 4: Commit** `feat: add cards by hand to flexible templates` (picker) and `feat: create master set by Pokémon templates` (create flow). Two commits.

### Task 11: Simulator checklist section 8d [Haiku, controller writes the facts file]

**Files:**
- Modify: `docs/superpowers/plans/2026-12-18-step8-simulator-checklist.md` (replace `(added by 8d)` under `## 8d: flexible templates`; heading gains `` (`feat/step8d-flexible-templates`) ``)

- [ ] **Step 1: Hand Haiku a facts file** (`<scratchpad>/8d-checklist-facts.md`: the copy strings from Global Constraints, the header buttons, menu paths) and have it write numbered checks in the 8a-8c style, exact taps and expected text, only what the Simulator reaches:
  1. Home → New binder → Template → `Pokémon` → search `pika` → tap `#025 Pikachu` → `Master set` → Next → name reads `Pikachu · Master set` → 3x3 → Create → setup → Done → pockets show earliest print first; owned in colour, missing in black and white.
  2. Repeat with `Complete` → name `Pikachu · Complete`; fewer pockets (one per card).
  3. `⇅` → sheet `Organize by` lists Energy type, Colour, Rarity, Pokédex, `Release order` → Colour → preview title `Preview: Colour`, group chips shown, missing cards grey in the thumbnails, "Working out colours…" while readings arrive → Apply → card-move animation → order matches the preview; ownership unchanged (Stats count same as before).
  4. Drag: long-press a pocket, drag to another pocket on the same page → they swap with a haptic; drag to the screen edge → page flips; drop → swapped across pages.
  5. `⇅` → `Release order` → Apply → natural order is back.
  6. `＋ card` → search `charizard` → tap any Charizard card (out of Pikachu's scope, standing in for a cameo) → back on the binder, the last page holds it in black and white (or colour if owned). Repeat with the same card → alert `Already in this binder.`; repeat with a Pikachu card → same alert.
  7. Master template: `＋ card` → long-press a card with two variants → pick Reverse Holofoil → one pocket for that variant.
  8. Long-press the added card's pocket → `Remove from this binder` → the pocket is empty; the card's ownership in Checklists is unchanged. Long-press an in-scope pocket → no menu.
  9. Home → long-press the Pikachu binder → `Physical re-sort…` → `Rarity` → move list mentions only cards you have sleeved; Done → binder matches.
  10. With an unacknowledged owned card (tick one in Checklists first): `Physical re-sort…` → alert `Put away your new cards first.`
  11. An existing artist template from before 8d opens unchanged; `⇅` and `＋ card` appear; a set template still shows `Restore order` and no drag.
  12. Settings → Backups → Back up now → Restore that backup → the Pikachu binder, its added card and its order come back.
  13. Stats on the Pikachu binder counts the added card and prices it.
- [ ] **Step 2: Commit** `docs: add the 8d simulator checklist`.

### Task 12: Docs and final verification [Haiku for docs, controller verifies]

**Files:**
- Modify: `CLAUDE.md`, `docs/idea.md`, `docs/architecture.md`, `PROGRESS.md`

Hand Haiku `<scratchpad>/8d-docs-facts.md` (commit list from `git log feat/step8c-collection-prices..HEAD --oneline`, test/lint/tsc numbers, the edits below).

- [ ] **Step 1: Docs edits** (Haiku):
  - `CLAUDE.md`: "What this app is" template bullet: scope is a set, Pokédex range, artist, or one Pokémon (master set by Pokémon); artist and Pokémon templates can be sorted, dragged and given hand-added cards. Add the rule "Drag & drop: collection binders and flexible (artist, Pokémon) templates only; set and Pokédex templates have none." Roadmap 8d line: `Status: built on feat/step8d-flexible-templates (<date>), PR pending`. Out-of-scope "cameo cards" becomes "cameo card data (hand-added cameos exist since 8d)". Check `grep -n -i "drag\|artist\|scope" CLAUDE.md` for any other template-only wording.
  - `docs/idea.md`: D24 amendment (extras and new cards append; a sort places them), D25 amendment (flexible templates use sort + `Release order` instead of Restore order); D47 gets `*Built <date> on feat/step8d-flexible-templates (8d); PR pending.*`; new D51 recording the builder rulings (natural order with extras last; `Release order` label; pocket sync unchanged; `seen_card_id` moves with its pocket; complete-mode extras `variant: null`; drag gives no move list; removing an extra leaves an empty pocket until the next sort; in-scope pockets can't be removed; 500 cap; Pokémon scope uses the species index, which takes `dex_ids` first and borrows a dex number from the cleaned card name only when `dex_ids` is empty: on the 2026-12-19 catalogue, 114 of 17,970 Pokémon cards had empty `dex_ids`, all in me06, and the fallback placed all 114). Add backlog item: "The card-move animation after a template sort shows missing cards in colour, not greyscale." Strike backlog #2 as done.
  - `docs/architecture.md`: `templateSort.ts`, `organizeSlots.ts`, `templateOrganize.ts`, `useBinderDrag.ts`, `useCardMovePlayback.ts`, `pickTarget.ts`, `PokemonScopePicker.tsx`; scope shapes and extras; migration 0011 (schema version 12).
  - `PROGRESS.md`: status line and a step 8d section in the 8c style (what was built, the carry-over, verification numbers).
- [ ] **Step 2: Verify** (controller): `npx tsc --noEmit`; `npm test`; `npm run lint` (0 errors); `npx expo export --platform ios --output-dir <scratchpad>/export8d`. Fix every failure and re-run.
- [ ] **Step 3: Commit** `docs: record step 8d flexible templates (D47)`.
- [ ] **Step 4: Stop.** Update `.superpowers/handoffs/pokebinder-handoff-2026-12-19.md` (8d built, HEAD, verification numbers; next: in a cleared conversation, one Opus whole-branch review plus `security-auditor` over `feat/step8c-collection-prices..feat/step8d-flexible-templates`, audit focus: scope parsing and extras validation, backup restore with unknown extras, transaction guards on sort/swap/extras). Do not push or open the PR.
