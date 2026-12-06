# Step 4a: quantity rework (design)

Date: 2026-12-03. Roadmap step 4a in `docs/idea.md` (decisions D22, D23). Step 4b (CSV
adapters) builds on this model and is out of scope here.

## Intent

PokéBinder is an **organizer and completion tracker**, not an inventory counter (Collectr
already does that). Today the app stores exact copy counts (`collection.quantity_owned`,
`slots.quantity`, capped at 999). Those counts drive the 999 cap, stacking and unstacking,
import merging and the startup repair, and they caused three open bugs from the step 3
Simulator check:

- stacking two pockets past 999 silently does nothing;
- unstacking a large stack adds hundreds of pockets and breaks the app;
- importing with stacking on records different variants under the first row's variant.

The user's real binders hold **one card per pocket**, and duplicates live outside the
binder. So counts don't describe anything physical. This step replaces them with
**owned / not owned plus a "spares" flag**, and redefines stacking as **variants of one card
sharing a pocket**. The three bugs are removed by the redesign, not patched.

## Goals

1. `collection`: a row means owned, plus `has_spares` ("I have more than one").
2. Pockets hold one card. `slots.quantity` and `collection.quantity_owned` are dropped.
3. Variant stacking means one pocket per card holding its variants, with live badges.
4. The 999 cap and everything that exists only because of it is deleted.
5. Placing a card in a collection binder marks it owned (a setting, default on).
6. Variant badges on pockets (a setting to hide them, default on).
7. Existing data and existing backups (schema v6) upgrade without loss of ownership.

## Non-goals

- CSV platform adapters (step 4b).
- Template binders, `kind` / `template_scope` (step 5).
- Per-pocket variant records (rejected: Q17 of the 2026-12-03 grilling; revisit only if
  step 8's mirror test shows a need).
- Exact counts anywhere, including an "optional count".
- Fixing the other deferred minors in `docs/idea.md`, except where a touched service is
  rewritten anyway (see Constraints).

## Anti-goals (a failure even if it works)

- Any pocket or ownership silently disappears during migration or backup upgrade.
- Any operation that can create an unbounded number of pockets (today's unstack bug).
- Pockets changing behind the user's back (e.g. un-owning a card on the checklist clears
  a pocket).
- A pre-update backup that fails on the first launch of this version.

## Constraints

- CLAUDE.md backup rule: the new migration needs an `UPGRADES[6]` entry in
  `src/lib/backup/upgrades.ts` that transforms v6 backups, with a test on a sample v6
  backup. `validate.ts` column lists must match `src/db/schema.ts` (tests enforce it).
- `parseBackup` runs the upgrade chain **before** validating
  (`src/lib/backup/validate.ts:418`). So a pre-update backup of v6 data is checked in its
  upgraded v7 shape.
- Offline-first, no network. Heavy work stays off the UI thread where it already is.
- Services this step rewrites (`collectionService`, `stackingService`, `importService`,
  `slots.swapSlotContents`) move from `db.transaction(async …)` (not atomic on
  expo-sqlite) to synchronous transactions (`.all()` / `.run()`), as `catalogueSync.ts`,
  `backupService.ts` and `repairService.ts` already do.
- User-facing errors follow the `UserFacingError` / `errorSummary` pattern.
- Testing is on the iOS Simulator (no device work before step 8).

## Approaches considered (for storing a stacked pocket)

- **A. The pocket keeps the variant you placed; badges are read live. Chosen.**
  `slots.variant` is unchanged. With stacking on, the pocket also shows badges for the
  card's *other* owned variants, read from `collection`. This is the smallest change to
  working code (sort, diff, move list, mirror capture and PNG export all keep reading one
  variant per pocket), and it keeps what the user actually placed.
- **B. A stacked pocket stores only the card** (`slots.variant` null while stacking is
  on). The meaning is cleaner, but every reader of a filled pocket would have to handle a
  null variant, and turning stacking off would have to invent one. Rejected.
- **C. A table of variants per pocket.** This records exactly what's in each sleeve, but it
  is the per-pocket data the user turned down (Q17). It brings back sync between pockets
  and the checklist. Rejected.

## Design (decided with the user)

### Data model (migration 0006, schema v7)

- `collection(card_id, variant, has_spares)`. `has_spares` is an integer boolean, not null,
  default 0. `quantity_owned` is dropped.
- `slots`: `quantity` is dropped. `variant` stays (approach A).
- `binders.variant_stacking` keeps its name and column; only its meaning changes.
- Two new user settings in `app_settings`, added to `USER_SETTING_KEYS` so they are backed
  up and restored:
  - `placeMarksOwned`: `'true'` | `'false'`, default `'true'` when absent.
  - `showVariantBadges`: `'true'` | `'false'`, default `'true'` when absent.

### Data transform (migration and backup upgrade must give the same result)

1. `collection.has_spares = 1` where `quantity_owned > 1`.
2. Every filled pocket with `quantity > 1`: upsert the collection row for its card +
   variant with `has_spares = 1`. The pocket keeps one card.
3. In binders with `variant_stacking = 1`: for each card, the first pocket in page/slot
   order keeps its variant. Every later pocket holding the **same card with a different
   variant** is cleared, and a collection row for that variant is inserted if missing, so
   it shows as a badge. Freed pockets stay empty (no compaction). Later pockets with the
   **same** variant stay (copies are allowed, see below).
4. Binder names are cleaned with `cleanBinderName` in the backup upgrade (defence in depth;
   the startup repair already cleaned the live database in step 3).

*Builder's-check call:* a filled pocket with a null `variant` (the v6 validator allows it)
is left as is. It gets no collection upsert in steps 2–3, and in step 3 null counts as its
own variant, so it is never merged. Guessing a variant would need card metadata that
backups don't carry (so `UPGRADES[6]` couldn't match the migration), and it could invent
ownership. Leaving it changes nothing the user owns.

Ownership is never removed by the transform. Counts are lost by design. One known
limitation: stacked pockets created by the old import bug (different variants merged
under one) can't be told apart, so only the recorded variant survives.

### Ownership and placement

- **"Placing a card marks it owned" (default on).** Any placement in a collection binder
  (tap-to-place, picker, drag in from the picker) upserts the card + variant into
  `collection`. Off: placing only fills the pocket.
- **Duplicates are allowed silently.** The same card + variant may sit in several pockets
  of one binder. With the setting on, placing a second copy of a card + variant that is
  already in **any** binder also sets `has_spares`.
- **Mirror capture records the physical pocket as it is** *(builder's-check call)*. It
  never merges into an earlier pocket, even with stacking on, because the capture pointer
  must stay in step with the real binder. It follows "Placing a card marks it owned" like
  any other placement.
- **Removing a card from a pocket never un-owns it** (consistent with D4).
- **Un-owning on the checklist never changes pockets.** The pocket keeps the card; it just
  loses its badges.
- An unowned card in a collection binder is shown normally (black and white stays the
  template binders' "missing" signal in step 5).

### Variant stacking (collection binders)

- **On:** variants share a pocket, copies don't.
  - Placing a card whose **other variant** is already in the binder doesn't fill the
    tapped pocket. It marks the new variant owned (regardless of the setting, since the
    user is explicitly adding it to that pocket) and flashes the existing pocket
    (`notePlacement`), as stacking does today. The badge appears via the live read.
  - Placing a card + variant that is **already** in the binder fills the tapped pocket
    (a second copy).
  - Badges show the card's other owned variants.
- **Off:** one pocket per placed card + variant. Badges show only the pocket's own
  variant, when it isn't the card's base print.
- **Turning stacking on:** run transform step 3 on that binder (merge other-variant
  pockets of the same card into the first one; freed pockets stay empty). Merged variants
  are marked owned **whatever "Placing a card marks it owned" says** (user decision,
  2026-12-03). Merging is a deliberate "these share a sleeve" action, and an unowned
  merged variant would otherwise vanish, since badges come from `collection`. The confirm
  dialog says so. Drag-merge (below) follows the same rule.
- **Turning stacking off:** for each pocket, every other **owned** variant of its card that
  has no pocket of its own in this binder gets one. *Changed by the user on 2026-12-06:* it
  goes into the next empty pocket **after** the card's pocket (never an earlier one), adding
  pages at the end if none follows. Stacking on keeps the card's front-most pocket, so the
  card stays in the same pocket however often stacking is toggled. This is bounded by the variant count
  (at most 6 extra per card), so it can't explode. The existing confirm dialog stays, with
  new wording ("N variants will get their own pockets"). Owned variants that sit in
  another binder also get a pocket here; that follows from live badges (Q17).
- **Drag and drop, stacking on:** dropping a card onto a pocket holding the same card with
  a different variant merges them. The target keeps its variant, the source pocket
  empties, and the source variant is marked owned. Same card + same variant swaps, as any
  drop does.

### Badges

- **Base print:** the card's first variant (`cards.variants[0]`), which is also today's
  default variant on placement. When it is in the pocket it is the main card and gets no
  badge.
- **Short labels:** `holofoil` → Holo, `reverseHolofoil` → RH, `1stEditionNormal` → 1st,
  `1stEditionHolofoil` → 1st Holo, `unlimited` → Unl, `unlimitedHolofoil` → Unl Holo,
  `normal` → Normal (only when it isn't the base print).
- **What a pocket shows** (changed by the user on 2026-12-06, after final review; it
  replaces "the base print never gets a badge"). The pocket holds its placed variant plus,
  with stacking on, the card's owned variants. Display only; `slots.variant` is unchanged.
  - **Base print in the pocket:** no badge for it; every other variant there gets a "+"
    badge, in card order. Placed RH with the base owned shows "+RH": the "+" says the pocket
    holds more than one variant.
  - **No base print in the pocket:** the placed variant gets a plain badge first, then the
    other owned variants get "+" badges (e.g. "RH", "+Holo").
  - **Stacking off:** only the placed variant counts (an RH pocket shows "RH"; a base
    pocket shows nothing).
- **Copies** (*changed by the user on 2026-12-06*): with stacking on, only the card's stack
  pocket (its first pocket in the binder, the one stacking keeps) gets "+" badges. Further
  copies of the card show only their own variant's badge, as with stacking off.
  A variant that has its own pocket in this binder (e.g. from mirror capture) is not repeated
  as a "+" badge on the stack pocket.
- **Live:** badges re-read when `collection` changes (the binder screen already reacts to
  live queries).
- **"Show variant badges" off** hides all of them. Nothing else changes.
- The ×N quantity badge in `PageGrid` and "(stack of N)" in the move list are removed.

### Checklist

- A tap toggles owned and a long-press opens the variant menu, both unchanged.
- The −/+ stepper on owned rows becomes a **">1" chip** that toggles `has_spares`.
- Un-owning a card deletes its row, so spares clear with it.
- `planOwnedAdjust` and the 999 alert go away.

### Import (with today's generic parser; the 4b adapters plug into this)

- A row with quantity > 1 sets `has_spares`. Quantity 1 just marks owned. Rows with
  quantity < 1 are skipped as today. No upper cap.
- Import always marks cards owned, whatever the setting (an import is a statement of
  ownership).
- **Placement:** one pocket per distinct card + variant in the file (stacking off) or per
  card (stacking on, where other variants become badges). Prints already in the binder are
  not placed again, so re-importing the same file adds no pockets. (This replaces D7.)
- **Summary:** "N pockets filled, M pages added, collection updated", plus "K cards had
  duplicates and were marked as spares" when K > 0. The "capped at 999" line goes.

### Settings screen

- A new **Settings** screen, reached from the binder list header, replaces the direct
  Backups button. It holds:
  - the two switches;
  - a "Backups" row that opens the existing Backups screen.
- The currency picker stays where it is (Stats).

### Startup repair and backups

- The roadmap task "run the repair before the pre-update backup" is **dropped**. Because
  the upgrade runs before validation, a v6 pre-update backup no longer fails on counts.
  Running the repair before `migrate` would also run new-schema code on the old schema.
- `repairStoredData` keeps only binder-name cleaning. The pocket-split and owned-cap
  passes, and their message parts, are deleted.
- `MAX_COPIES` (`src/lib/binder/limits.ts`), `src/lib/ownedQuantity.ts`,
  `planConsolidate` / `planUnstack` in their current form, and the import's 999 split are
  deleted or replaced.
- Validator: slot rows lose `quantity`. Collection rows have `has_spares` (0 or 1 only).
  The two new settings accept only `'true'` / `'false'`.

### Docs

- Update CLAUDE.md's data model (slots, collection) and `docs/architecture.md`.
- Update `docs/idea.md`:
  - D23: duplicates allowed, approach A, both settings, the badge vocabulary; drop the
    wrong "unlimited is `normal`" line.
  - Roadmap 4a: drop the repair-order task.
  - Add a `PROGRESS.md` section.

## Testing

- **Pure functions (Jest, TDD), the priority:**
  - the v6 → v7 data transform (shared by the migration logic and `UPGRADES[6]`),
    including a sample v6 backup with stacked, over-cap and mixed-variant pockets;
  - stacking on / off planning, including the bounded unstack;
  - placement resolution (stacking on / off, duplicate copies, setting on / off, spares on
    a second copy);
  - badge computation;
  - import planning (spares, no re-placement, stacking);
  - validator column and value checks.
- `upgrades.test.ts` and `validate.test.ts` must pass with the new entry and columns.
- `tsc`, the full Jest suite, lint, and the iOS `expo export` smoke test.
- **Simulator check by the user:**
  - first launch over existing step 3 data (pre-update backup succeeds; stacks become
    spares; stacking binders merge);
  - restore of a step 3 backup;
  - checklist ">1";
  - placing with the setting on and off;
  - stacking on / off;
  - badges hidden and shown.
- Reviews: `code-reviewer`, then `security-auditor` (data storage, backup validation,
  file import), with findings shown to the user before any fixes.

## Left to the builder

- Whether the migration's data transform is pure SQL in `0006` or SQL plus a one-off
  post-migrate step, as long as it matches `UPGRADES[6]` exactly. The tests must prove
  they agree on the same fixture.
- Badge visuals (position, colour, size) within the existing pocket style.
- Module layout (e.g. `src/lib/binder/badges.ts`, `src/lib/binder/stacking.ts` rewritten
  in place).
- The exact wording of the confirm dialog and the import summary, within the meanings
  above.
- Task order in the plan, provided the schema, transform and backup upgrade come first and
  each commit leaves tests green.
