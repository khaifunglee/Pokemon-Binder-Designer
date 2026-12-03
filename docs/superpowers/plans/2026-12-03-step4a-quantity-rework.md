# Step 4a: Quantity Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace copy counts with owned + a spares flag, redefine variant stacking as variants of one card sharing a pocket, and delete the 999 cap.

**Architecture:** Two migrations keep every commit green:
- **0006** adds `collection.has_spares` and transforms the data (spares from counts, stacking merge, counts set to 1). The code then moves off counts area by area, with the old columns still present but always 1.
- **0007** drops `slots.quantity` and `collection.quantity_owned` once nothing reads them.

Each migration has a matching backup upgrade (`UPGRADES[6]`, `UPGRADES[7]`). A Jest test runs the real migration SQL in `node:sqlite` and checks that it agrees with `UPGRADES[6]` on one fixture. Pure rules (transform, stacking, placement, badges, import planning, repair) live in `src/lib/`; services apply them in synchronous transactions.

**Tech Stack:** Expo SDK 54, TypeScript strict, expo-sqlite + Drizzle ORM 0.45 (drizzle-kit 0.31), Jest (jest-expo), Node 22 `node:sqlite` (tests only, no new dependency).

**Spec:** `docs/superpowers/specs/2026-12-03-step4a-quantity-rework-design.md`

## Global Constraints

- Branch: `feat/step4-import`. Conventional commits, one logical change each, ending with the `Co-Authored-By` line from the session.
- After every task: `npx tsc --noEmit`, `npm test`, `npm run lint` (0 errors) must pass before committing. The Stop hook runs `npm test`, so it fails during a TDD RED step; that is expected.
- New multi-step writes use `db.transaction((tx) => { … })` with `.all()` / `.run()` (synchronous), never `async` callbacks (not atomic on expo-sqlite).
- User-visible errors: throw `UserFacingError` for our own copy; log anything else with `errorSummary(e)`; never show raw messages.
- No React imports under `src/lib/`.
- Setting keys and copy (verbatim):
  - `placeMarksOwned`: switch label "Placing a card marks it owned", default on.
  - `showVariantBadges`: switch label "Show variant badges", default on.
  - Stored values are `'true'` / `'false'`; an absent key means `'true'`.
- Badge labels (verbatim): `normal` → "Normal", `holofoil` → "Holo", `reverseHolofoil` → "RH", `1stEditionNormal` → "1st", `1stEditionHolofoil` → "1st Holo", `unlimited` → "Unl", `unlimitedHolofoil` → "Unl Holo". The base print (`cards.variants[0]`) never gets a badge.
- `MIN_SCHEMA_VERSION` stays 6. After this plan, `CURRENT_SCHEMA_VERSION` is 8.

## Review Focus

1. **First launch over step 3 data holding a 5,000-copy pocket.** The pre-update backup must succeed, because `parseBackup` upgrades v6 data before validating it. Test in Task 2: a v6 file with `quantity: 5000` parses `ok`.
2. **Restoring a v6 backup with a filled pocket whose `variant` is null.** It restores, and the pocket is unchanged with no collection row invented. Test in Task 1 and Task 2's agreement fixture.
3. **Turning stacking off in a full binder.** Fills are bounded by the owned variants per card, and pages are added at the end. Test in Task 6: 3 cards × 3 owned variants gives exactly 6 fills.
4. **Un-owning on the checklist a card that sits in a stacking binder.** The pocket stays and its badges drop. Test in Task 5: `pocketBadges` with no owned variants returns only the placed-variant badge.
5. **Importing the same CSV twice.** The second import places no pockets. Test in Task 8.

---

### Task 1: Pure v6 → v7 data transform (spares, stack merge, counts to 1, names)

**Files:**
- Modify: `src/lib/binder/stacking.ts` (add `planStackOn`; leave existing exports for now)
- Modify: `src/lib/binder/names.ts` (add `repairBinderName`)
- Modify: `src/lib/backup/repair.ts` (use `repairBinderName`; drop its local `FALLBACK_BINDER_NAME`)
- Create: `src/lib/backup/sparesUpgrade.ts`
- Test: `src/lib/binder/__tests__/stacking.test.ts`, `src/lib/binder/__tests__/names.test.ts`, `src/lib/backup/__tests__/sparesUpgrade.test.ts`

**Interfaces:**
- Produces:
  - `interface StackSlot { slotId: string; cardId: string | null; variant: string | null }` (in ordinal order: page, then slot).
  - `planStackOn(slots: readonly StackSlot[]): { clears: string[]; ownVariants: { cardId: string; variant: string }[] }`. Rule: ignore pockets with a null card or null variant. For each card, the first remaining pocket is the keeper; every later pocket of that card with a **different** variant is cleared, and its card + variant goes into `ownVariants` (deduplicated). Same-variant pockets stay.
  - `repairBinderName(name: string): string | null`. Returns null when the name has no deceptive characters, else `cleanBinderName(name)`, or `'Binder'` when cleaning leaves it empty.
  - `upgradeToSpares(data: BackupData): BackupData`. Pure; must not mutate its input.

- [ ] **Step 1: Write failing tests**

`stacking.test.ts`, `describe('planStackOn')`:
```ts
const s = (slotId: string, cardId: string | null, variant: string | null) => ({ slotId, cardId, variant });
it('merges other variants of a card into its first pocket', () => {
  expect(planStackOn([s('a','c1','normal'), s('b','c1','reverseHolofoil'), s('c','c1','normal'), s('d','c2','holofoil')]))
    .toEqual({ clears: ['b'], ownVariants: [{ cardId: 'c1', variant: 'reverseHolofoil' }] });
});
it('never merges a pocket with a null variant and never keys on one', () => {
  expect(planStackOn([s('a','c1',null), s('b','c1','normal'), s('c','c1','holofoil')]))
    .toEqual({ clears: ['c'], ownVariants: [{ cardId: 'c1', variant: 'holofoil' }] });
});
```
`names.test.ts`: `repairBinderName('Kanto')` → `null`; a name with a bidi control (`'Kan‮to'`) → `'Kanto'`; a name made only of controls → `'Binder'`.

`sparesUpgrade.test.ts`: build a v6 `BackupData` fixture with:
- binder `b1` (`variant_stacking: 1`, name `'Ka‮nto'`) and binder `b2` (`variant_stacking: 0`), with pages `p1` (b1, index 0) and `p2` (b2, index 0);
- slots:

  | slot | page | index | card | variant | quantity |
  |---|---|---|---|---|---|
  | s1 | p1 | 0 | `c1` | `normal` | 5000 |
  | s2 | p1 | 1 | `c1` | `reverseHolofoil` | 1 |
  | s3 | p1 | 2 | `c2` | null | 3 |
  | s4 | p2 | 0 | `c1` | `reverseHolofoil` | 2 |

- collection: (`c1`, `normal`, 1) and (`c3`, `holofoil`, 7).

Assert:
- **Collection:** exactly (`c1`, `normal`, spares 1), (`c1`, `reverseHolofoil`, spares 1, from s4's quantity 2), and (`c3`, `holofoil`, spares 1). Every row has `quantity_owned: 1`. No row for `c2`.
- **Slots:** `s2` is cleared (`card_id`, `variant`, `condition` all null); `s1`, `s3`, `s4` keep their card and variant; every slot has `quantity: 1`.
- **Names:** b1's name is `'Kanto'`.
- **Purity:** the input fixture is deep-equal to a copy taken before the call.

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/lib/binder/__tests__/stacking.test.ts src/lib/binder/__tests__/names.test.ts src/lib/backup/__tests__/sparesUpgrade.test.ts`
Expected: FAIL (functions not exported).

- [ ] **Step 3: Implement**

`upgradeToSpares` runs, in this order:
1. `has_spares = quantity_owned > 1 ? 1 : 0` on every collection row.
2. For every filled slot with a non-null variant and `quantity > 1`, upsert (card, variant) with `has_spares: 1`.
3. For binders whose `variant_stacking` is truthy (`1` or `true`), order their slots by the page's `page_index`, then `slot_index`, and apply `planStackOn`: clear the `clears`, and insert any missing `ownVariants` rows with `has_spares: 0`.
4. Set `quantity = 1` on all slots and `quantity_owned = 1` on all collection rows.
5. Replace each binder name where `repairBinderName` returns non-null.

Inserted collection rows have the keys `card_id`, `variant`, `quantity_owned`, `has_spares`.

- [ ] **Step 4: Run to verify they pass**, plus `npx jest src/lib/backup` (the repair tests still pass).

- [ ] **Step 5: Commit** `feat: add the v6 to v7 spares transform for backups`

---

### Task 2: Migration 0006 (has_spares + data transform), UPGRADES[6], validator

**Files:**
- Modify: `src/db/schema.ts` (`collection.hasSpares: integer('has_spares', { mode: 'boolean' }).notNull().default(false)`)
- Generate: `drizzle/0006_step4a-spares.sql`, `drizzle/meta/*`, `drizzle/migrations.js` via `npx drizzle-kit generate --name step4a-spares`, then append the data SQL below
- Modify: `src/lib/backup/upgrades.ts` (`UPGRADES[6] = upgradeToSpares`), `src/lib/backup/validate.ts`
- Test: `src/lib/backup/__tests__/sparesMigration.test.ts` (new), `validate.test.ts`, `upgrades.test.ts`

**Interfaces:**
- Consumes: `upgradeToSpares`, `planStackOn` rule (Task 1).
- Produces:
  - `COLLECTION_COLUMNS = ['card_id', 'variant', 'quantity_owned', 'has_spares']`;
  - `parseCollectionRow` returns `{ cardId, variant, quantityOwned, hasSpares: boolean }`;
  - `has_spares` accepts only `0` or `1`.

- [ ] **Step 1: Write failing tests**

`sparesMigration.test.ts`:
1. Open `new DatabaseSync(':memory:')` from `node:sqlite` (if its types are missing, declare a minimal local interface; add no dependency).
2. Run `drizzle/0000`…`0005` (read with `fs`, split on `--> statement-breakpoint`).
3. Insert minimal `sets` / `cards` rows plus Task 1's fixture.
4. Snapshot `SELECT *` of `binders`, `pages`, `slots`, `collection` as a `BackupData`.
5. Run `0006`.
6. Assert:
   - `slots` and `collection` (sorted by id / card_id + variant) deep-equal `upgradeToSpares(snapshot)`, with `has_spares` compared as numbers;
   - the binder name is not compared, because the SQL leaves names to the startup repair.

`validate.test.ts`:
- a v6 file whose slot has `quantity: 5000` and whose collection row has `quantity_owned: 2000` parses `ok`, with the collection row's `hasSpares === true`;
- a current-version file with `has_spares: 2` is rejected as damaged;
- a v6 file with a filled slot whose `variant` is null parses `ok` and keeps the slot.

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/lib/backup`
Expected: FAIL (no 0006 file, no `has_spares` column, `upgrades.test.ts` fails once the journal grows).

- [ ] **Step 3: Implement**

1. Change the schema and run `npx drizzle-kit generate --name step4a-spares`. Check that the generated SQL is a single `ALTER TABLE \`collection\` ADD \`has_spares\` integer DEFAULT false NOT NULL;`.
2. Append the data SQL. It must match `upgradeToSpares` steps 1–4:

```sql
--> statement-breakpoint
UPDATE `collection` SET `has_spares` = 1 WHERE `quantity_owned` > 1;--> statement-breakpoint
INSERT INTO `collection` (`card_id`, `variant`, `quantity_owned`, `has_spares`)
  SELECT DISTINCT `card_id`, `variant`, 1, 1 FROM `slots`
  WHERE `card_id` IS NOT NULL AND `variant` IS NOT NULL AND `quantity` > 1
  ON CONFLICT (`card_id`, `variant`) DO UPDATE SET `has_spares` = 1;--> statement-breakpoint
CREATE TEMP TABLE `stack_clears` AS
  WITH `ordered` AS (
    SELECT s.`id`, s.`card_id`, s.`variant`,
      FIRST_VALUE(s.`variant`) OVER (
        PARTITION BY p.`binder_id`, s.`card_id` ORDER BY p.`page_index`, s.`slot_index`
      ) AS `keeper_variant`
    FROM `slots` s
    JOIN `pages` p ON p.`id` = s.`page_id`
    JOIN `binders` b ON b.`id` = p.`binder_id`
    WHERE b.`variant_stacking` = 1 AND s.`card_id` IS NOT NULL AND s.`variant` IS NOT NULL
  )
  SELECT `id`, `card_id`, `variant` FROM `ordered` WHERE `variant` <> `keeper_variant`;--> statement-breakpoint
INSERT INTO `collection` (`card_id`, `variant`, `quantity_owned`, `has_spares`)
  SELECT DISTINCT `card_id`, `variant`, 1, 0 FROM `stack_clears` WHERE true
  ON CONFLICT (`card_id`, `variant`) DO NOTHING;--> statement-breakpoint
UPDATE `slots` SET `card_id` = NULL, `variant` = NULL, `condition` = NULL
  WHERE `id` IN (SELECT `id` FROM `stack_clears`);--> statement-breakpoint
DROP TABLE `stack_clears`;--> statement-breakpoint
UPDATE `slots` SET `quantity` = 1;--> statement-breakpoint
UPDATE `collection` SET `quantity_owned` = 1;
```

3. Register `UPGRADES[6]` and update the validator columns and `parseCollectionRow`.
4. Make the restore insert carry `hasSpares`.
5. Every existing insert into `collection` keeps compiling (the column has a default).

- [ ] **Step 4: Run** `npx jest src/lib/backup` and the full suite. Expected: PASS.
- [ ] **Step 5: Smoke test** `npx expo export --platform ios`. Expected: the bundle builds (the new `.sql` file resolves).
- [ ] **Step 6: Commit** `feat: add has_spares and migrate copy counts to spares`

---

### Task 3: The two settings, backup allowlist, Settings screen

**Files:**
- Modify: `src/lib/backup/format.ts`:
  - `export const BOOLEAN_SETTING_KEYS = ['placeMarksOwned', 'showVariantBadges'] as const`;
  - `USER_SETTING_KEYS = ['displayCurrency', ...BOOLEAN_SETTING_KEYS] as const`.
- Modify: `src/lib/backup/validate.ts` (the boolean keys accept only `'true'` / `'false'`)
- Create: `src/lib/settings.ts`:
  - `parseBoolSetting(value: string | null): boolean` (null → true);
  - `PLACE_MARKS_OWNED_KEY`, `SHOW_VARIANT_BADGES_KEY`.
- Modify: `src/db/appSettings.ts`:
  - `getBoolSetting(db, key): Promise<boolean>`;
  - `getBoolSettingSync(tx, key): boolean`, for use inside sync transactions.
- Create: `src/features/settings/SettingsScreen.tsx`
- Modify: `src/navigation/types.ts` (`Settings: undefined`), the navigator registration, `src/features/binders/BinderListScreen.tsx` (the header button opens Settings, not Backups)
- Test: `src/lib/__tests__/settings.test.ts`, `src/lib/backup/__tests__/validate.test.ts`

**Interfaces:**
- Produces: `parseBoolSetting`, the two key constants, `getBoolSetting`, `getBoolSettingSync`.

- [ ] **Step 1: Write failing tests**
  - `parseBoolSetting(null) === true`, `('false') === false`, `('true') === true`.
  - In the validator: `settings: { placeMarksOwned: 'false' }` restores; `settings: { showVariantBadges: 'yes' }` is damaged.
- [ ] **Step 2: Run** `npx jest src/lib/__tests__/settings.test.ts src/lib/backup`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - The Settings screen shows two `Switch` rows with the verbatim labels, read with `useLiveQuery` on `appSettings` and written with `setSetting`.
  - Below them, a "Backups" row navigates to `Backups`.
  - The binder list header icon becomes a gear with `accessibilityLabel="Settings"`.
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add placement-ownership and badge settings`

---

### Task 4: Collection service and the checklist ">1" spares chip

**Files:**
- Modify: `src/db/collectionService.ts`:
  - delete `adjustOwnedQuantity`;
  - `toggleOwned` inserts `hasSpares: false`;
  - add `setSpares(db, cardId, variant, spares: boolean): Promise<void>` (no-op when the row is missing);
  - add `markOwnedSync(tx, entries: readonly { cardId: string; variant: string; spares: boolean }[]): void`, which upserts and only ever sets spares to true, never clears it.
- Modify: `src/lib/ownedQuantity.ts` (delete `planOwnedAdjust`; `planOwnedAdds` stays until Task 8) and its test
- Modify: `src/features/checklist/ChecklistScreen.tsx`
- Test: none new (UI and thin DB wrappers; the project doesn't chase UI coverage). Remove the `planOwnedAdjust` tests.

**Interfaces:**
- Produces: `setSpares`, `markOwnedSync` (used by Tasks 6–8).

- [ ] **Step 1: Implement the service changes above.**
- [ ] **Step 2: Rework the checklist**
  - `RowProps` carries `owned: boolean`, `spares: boolean` and `onToggleSpares(cardId, variant)` in place of `quantity` and `onAdjust`.
  - Optimistic overrides become `Map<string, { spares: boolean } | null>` (null = not owned).
  - Owned rows show a `Pressable` chip reading `>1`, highlighted when spares is on, with `accessibilityLabel="Has spares"` and `accessibilityState={{ selected: spares }}`.
  - Tapping the chip enqueues `setSpares`.
  - The 999 alert is removed.
  - Tap and long-press are unchanged.
- [ ] **Step 3: Run** `npx tsc --noEmit`, `npm test`, `npm run lint`. Expected: PASS.
- [ ] **Step 4: Commit** `feat: replace checklist copy counts with a spares chip`

---

### Task 5: Variant badges on pockets

**Files:**
- Create: `src/lib/binder/badges.ts`
- Modify: `src/features/binders/useBinderSpread.ts`:
  - `PocketVM.badges: string[]`;
  - select `cards.variants`;
  - add a live query of owned variants for this binder's cards: `collection` joined to `slots` joined to `pages` on `binderId`;
  - add a live read of `showVariantBadges`.
- Modify: `src/features/binders/PageGrid.tsx` (remove the ×N badge; render `pocket.badges` as small chips in a corner)
- Test: `src/lib/binder/__tests__/badges.test.ts`

**Interfaces:**
- Produces:
  - `VARIANT_BADGE_LABELS: Readonly<Record<string, string>>` (Global Constraints);
  - `pocketBadges(input: { placedVariant: string | null; baseVariant: string | null; ownedVariants: readonly string[]; stacking: boolean }): string[]`.

- [ ] **Step 1: Write failing tests**
```ts
it('badges the placed variant unless it is the base print', () => {
  expect(pocketBadges({ placedVariant: '1stEditionNormal', baseVariant: 'normal', ownedVariants: [], stacking: false })).toEqual(['1st']);
  expect(pocketBadges({ placedVariant: 'normal', baseVariant: 'normal', ownedVariants: ['reverseHolofoil'], stacking: false })).toEqual([]);
});
it('with stacking, adds + badges for other owned variants, never the base or placed one', () => {
  expect(pocketBadges({ placedVariant: '1stEditionNormal', baseVariant: 'normal',
    ownedVariants: ['normal', '1stEditionNormal', 'reverseHolofoil'], stacking: true })).toEqual(['1st', '+RH']);
});
it('drops + badges when nothing else is owned (checklist un-own)', () => {
  expect(pocketBadges({ placedVariant: 'reverseHolofoil', baseVariant: 'normal', ownedVariants: [], stacking: true })).toEqual(['RH']);
});
```
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/badges.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `pocketBadges`.**
  - "+" badges follow the order of `ownedVariants`.
  - Unknown variant keys use the key itself.
  - Wire it into `useBinderSpread`. When `showVariantBadges` is false, every pocket gets `[]`.
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat: show variant badges on binder pockets`

---

### Task 6: Stacking toggle (on = merge variants, off = bounded split)

**Files:**
- Modify: `src/lib/binder/stacking.ts`:
  - delete `planConsolidate` and `planUnstack`;
  - add `planStackOff`.
- Modify: `src/db/stackingService.ts`:
  - replace both functions with `stackVariants(db, binderId): number` and `unstackVariants(db, binderId): number`, each synchronous inside one transaction;
  - add `countStackOff(db, binderId): number`.
- Modify: `src/features/binders/BinderScreen.tsx` (the toggle label and dialogs)
- Test: `src/lib/binder/__tests__/stacking.test.ts`

**Interfaces:**
- Consumes: `planStackOn`, `StackSlot` (Task 1); `markOwnedSync` (Task 4).
- Produces:
  - `planStackOff(slots: readonly StackSlot[], ownedVariantsByCard: ReadonlyMap<string, readonly string[]>): { fills: { cardId: string; variant: string }[] }`.
  - Rule: for each card in order of first appearance, each owned variant (in map order) that no pocket in `slots` holds becomes one fill.

- [ ] **Step 1: Write failing tests**
  - `planStackOff` on 3 cards, each with one pocket and 3 owned variants (including the placed one), returns exactly 6 fills, in card order.
  - A variant already in its own pocket gets no fill.
  - Null-variant pockets count as "card present" but hold no variant.
  - Delete the `planConsolidate` / `planUnstack` tests.
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/stacking.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - `stackVariants` applies `planStackOn` (clear pockets; `markOwnedSync` the `ownVariants` with `spares: false`, whatever the setting, per the spec).
  - `unstackVariants` fills the first empty pockets in ordinal order, adding pages at the end inside the same transaction (build the rows with `buildPages`, as `repairService` does).
  - Both touch `binders.updated_at`.
  - **UI:** the label becomes "Stack variants". Turning it on with `clears.length > 0` shows:
    - title "Stack variants?";
    - message "`N` pockets hold another variant of a card already in this binder. They'll move into that card's first pocket and show as badges. Those variants are marked as owned.";
    - buttons "Not now" / "Stack them".
  - Turning it off with `countStackOff > 0` shows:
    - title "Give variants their own pockets?";
    - message "`N` variants will get their own pockets (pages are added if needed).";
    - buttons "Keep stacked" / "Split".
  - Use singular wording when `N === 1`.
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat: redefine variant stacking as variants sharing a pocket`

---

### Task 7: Placement, drag-merge and mirror capture

**Files:**
- Modify: `src/lib/binder/stacking.ts`:
  - replace `resolvePlacement` and its types;
  - add `resolveDrop`.
- Modify: `src/features/cards/placement.ts` (`placeIntoSlot` gains `options?: { neverStack?: boolean }` and writes in one synchronous transaction)
- Modify: `src/features/binders/BinderScreen.tsx` (`finishSwap`), `src/features/binders/MirrorCaptureScreen.tsx` (`pick` calls `placeIntoSlot(…, { neverStack: true })`)
- Modify: `src/db/slots.ts` (delete `setSlotQuantity`; `swapSlotContents` becomes a sync transaction)
- Test: `src/lib/binder/__tests__/stacking.test.ts`

**Interfaces:**
- Consumes: `markOwnedSync` (Task 4), `getBoolSettingSync` (Task 3).
- Produces:
  - `resolvePlacement(input: { stacking: boolean; placeMarksOwned: boolean; targetSlotId: string; cardId: string; variant: string; binderPockets: readonly StackSlot[]; printPlacedElsewhere: boolean })`.
    - Return type: `{ action: 'stack'; slotId: string } | { action: 'place'; slotId: string; markOwned: boolean; markSpares: boolean }`.
    - `printPlacedElsewhere` means any pocket in any binder, other than the target, holds this card + variant.
  - `resolveDrop(input: { stacking: boolean; source: { cardId: string | null; variant: string | null }; target: { cardId: string | null; variant: string | null } }): 'merge' | 'swap'`.

- [ ] **Step 1: Write failing tests** for `resolvePlacement`:
  - **Stacking on, another variant of the card in the binder, this print not in it:** `{ action: 'stack', slotId: <first such pocket> }`.
  - **Stacking on, same print already in the binder:** `place` (a second copy), with `markSpares: true` when `placeMarksOwned`.
  - **Stacking off:** always `place`.
  - **`placeMarksOwned: false`:** `markOwned: false` and `markSpares: false`.
  - **`printPlacedElsewhere: false`:** `markSpares: false`.
  - **Target pocket already holds the same print** (so `printPlacedElsewhere` excludes it): `markSpares: false`.

  For `resolveDrop`:
  - `merge` only when stacking is on and the cards are the same with different non-null variants;
  - same card and same variant gives `swap`;
  - stacking off gives `swap`.
- [ ] **Step 2: Run** `npx jest src/lib/binder/__tests__/stacking.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - **`placeIntoSlot`:** inside one sync transaction, read the setting, the binder's pockets and `printPlacedElsewhere`, then resolve.
    - `stack` → `markOwnedSync` that print (`spares: false`, regardless of the setting) and `notePlacement(existing slotId)`.
    - `place` → set the pocket, then `markOwnedSync` when `markOwned` (spares from `markSpares`), and `notePlacement(target)`.
    - `neverStack` passes `stacking: false`.
  - **`finishSwap`:** `merge` → in one sync transaction, clear the source pocket and `markOwnedSync` the source print (`spares: false`, regardless of the setting). `swap` → `swapSlotContents`. Remove the `MAX_COPIES` import.
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat: mark placed cards owned and merge variants on drop`

---

### Task 8: Import marks spares, never re-places a print, no cap

**Files:**
- Modify: `src/lib/import/resolve.ts` (replace `planPlacements` with `planImport`)
- Modify: `src/lib/import/formats.ts` (remove the over-`MAX_COPIES` skip; quantity < 1 is still skipped)
- Modify: `src/db/importService.ts` (`applyImport` becomes one sync transaction; it uses `markOwnedSync`, not `addOwned`)
- Modify: `src/db/collectionService.ts` (delete `addOwned`)
- Delete: `src/lib/ownedQuantity.ts`, `src/lib/__tests__/ownedQuantity.test.ts`
- Modify: `src/features/import/ImportScreen.tsx` (summary copy)
- Test: `src/lib/import/__tests__/resolve.test.ts`, `src/lib/import/__tests__/formats.test.ts`

**Interfaces:**
- Consumes: `markOwnedSync` (Task 4), `StackSlot` (Task 1).
- Produces:
  - `planImport(matched: readonly { cardId: string; variant: string; quantity: number }[], stacking: boolean, binderPockets: readonly StackSlot[]): ImportPlan`.
  - `ImportPlan = { placements: { cardId: string; variant: string }[]; owned: { cardId: string; variant: string; spares: boolean }[]; sparesCount: number }`.
  - `ImportApplyResult = { pocketsFilled: number; pagesAdded: number; sparesMarked: number }`.

- [ ] **Step 1: Write failing tests** for `planImport`:
  - **Owned:** one `owned` entry per distinct card + variant. `spares` is true when the summed quantity across rows is > 1, so two rows of the same print count. `sparesCount` counts them.
  - **Stacking off:** one placement per distinct print not already in `binderPockets`.
  - **Stacking on:** one placement per distinct card not already in the binder, with the first row's variant; the other variants appear only in `owned`.
  - **Review Focus 5:** with `binderPockets` already holding every print from the file, `placements` is `[]`.
  - **No cap:** a row with quantity 5000 → one placement, spares true.

  In `formats.test.ts`, replace the "over 999 is skipped" test with: quantity 5000 is kept.
- [ ] **Step 2: Run** `npx jest src/lib/import`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - `applyImport` reads the binder's pockets inside the transaction, plans, fills empty pockets in ordinal order, adds pages with `buildPages` when needed, and calls `markOwnedSync(plan.owned)`. Import always marks owned, whatever the setting.
  - **ImportScreen completion message:**
    - start with `` `${pocketsFilled} pockets filled` `` (singular "pocket" for 1);
    - then `` `, ${pagesAdded} pages added` `` when > 0;
    - then `', collection updated.'`;
    - then, when `sparesMarked > 0`, `` `\n\n${sparesMarked} cards had duplicates and were marked as spares.` `` (singular: "1 card had duplicates and was marked as spares.").
  - Remove the capped line.
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat: import marks spares and skips prints already placed`

---

### Task 9: Startup repair keeps only name cleaning

**Files:**
- Modify: `src/lib/backup/repair.ts`:
  - `RepairInput = { binderNames: { id: string; name: string }[] }`;
  - `RepairPlan = { renames: { binderId: string; name: string }[] }`;
  - `RepairCounts = { namesCleaned: number }`;
  - `repairMessage` keeps only the names part, singular-aware ("1 binder name had hidden characters removed").
- Modify: `src/db/repairService.ts` (remove the oversized-slot and owned-cap passes, `applyNewPages`, and the `MAX_COPIES` import), `src/db/hooks.ts` if types require it
- Test: `src/lib/backup/__tests__/repair.test.ts`

- [ ] **Step 1: Update the tests first.** Remove the split and cap cases. Keep the rename cases. `repairMessage({ namesCleaned: 0 })` is null; with 1, it is `"Some data was adjusted to fit the app's limits: 1 binder name had hidden characters removed."`.
- [ ] **Step 2: Run** `npx jest src/lib/backup/__tests__/repair.test.ts`. Expected: FAIL (type errors in `ts-jest`, or wrong messages).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `refactor: limit the startup repair to binder names`

---

### Task 10: Migration 0007 drops the count columns; remove the cap

**Files:**
- Modify: `src/db/schema.ts` (remove `slots.quantity` and `collection.quantityOwned`)
- Generate: `drizzle/0007_step4a-drop-counts.sql` via `npx drizzle-kit generate --name step4a-drop-counts`
- Modify:
  - `src/lib/backup/upgrades.ts`: add `UPGRADES[7]`, which removes `quantity` from slot rows and `quantity_owned` from collection rows;
  - `src/lib/backup/validate.ts`: column lists; delete `requireQuantity`;
  - `src/lib/binder/organize.ts`: `PocketContents` loses `quantity`;
  - `src/db/organize.ts`, `src/db/slots.ts`, `src/lib/binder/provision.ts`;
  - `src/db/movePlan.ts`: remove "(stack of N)";
  - `src/lib/import/resolve.ts`, any remaining reader.
- Delete: `src/lib/binder/limits.ts`
- Test: `upgrades.test.ts`, `validate.test.ts` (column drift), `organize.test.ts`, `provision.test.ts`, `build.test.ts`, `missing.test.ts`, `sparesMigration.test.ts`

- [ ] **Step 1: Write failing tests**
  - In `upgrades.test.ts`: `UPGRADES[7]` on a v7 row set removes exactly those two keys, keeps everything else, and doesn't mutate its input.
  - Extend `sparesMigration.test.ts`: after running `0007` as well, `PRAGMA table_info(slots)` has no `quantity` and `PRAGMA table_info(collection)` has no `quantity_owned`.
- [ ] **Step 2: Run** `npx jest src/lib/backup`. Expected: FAIL.
- [ ] **Step 3: Implement**
  - Change the schema and generate the migration. Check that the SQL only drops the two columns, either with `ALTER TABLE … DROP COLUMN` or with drizzle's table rebuild, which must copy every other column.
  - Remove every remaining reference. When done, `grep -rn "quantity\b\|quantityOwned\|MAX_COPIES" src --include=*.ts --include=*.tsx` must show only import-parsing `quantity` (CSV rows, `ImportRow`, `planImport`).
- [ ] **Step 4: Run** the full checks plus `npx expo export --platform ios`. Expected: PASS and the bundle builds.
- [ ] **Step 5: Commit** `feat: drop copy count columns`

---

### Task 11: Docs

**Files:** `CLAUDE.md` (data model: `slots` without quantity, `collection(card_id, variant, has_spares)`; stacking meaning), `docs/architecture.md`, `docs/idea.md`, `PROGRESS.md`

- [ ] **Step 1: Update `docs/idea.md`**
  - **D23:** duplicates allowed silently (no "Already in this binder" refusal); approach A (the pocket keeps its placed variant); both settings; the badge vocabulary from Global Constraints. Remove the "WotC unlimited is the `normal` variant" line: `unlimited` is its own key in this app.
  - **Roadmap 4a:** remove the "run the startup data repair before the pre-update backup" task, with a one-line reason (the upgrade runs before validation).
- [ ] **Step 2: Update `PROGRESS.md`:** a "Roadmap step 4a" section (what changed, both migrations, verification) and the status line.
- [ ] **Step 3: Update `CLAUDE.md` and `docs/architecture.md`.**
- [ ] **Step 4: Commit** `docs: record step 4a quantity rework`

After Task 11:
- run `code-reviewer` on the branch diff, then `security-auditor` (data storage, backup validation, file import);
- show the findings to the user before fixing anything;
- then the user runs the Simulator check listed in the spec's Testing section.
