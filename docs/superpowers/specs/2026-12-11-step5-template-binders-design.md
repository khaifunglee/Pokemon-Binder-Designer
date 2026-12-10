# Step 5: Template binders (design)

Date: 2026-12-11. Roadmap step 5 in `docs/idea.md` ("Two kinds of binder", feature verdicts for
the three template scopes). Builds on the step 4a model (owned + `has_spares`, one card per
pocket) and the step 4b import.

## Intent

The user keeps a physical master-set binder and tracks ownership in Collectr, whose checklists
are weak. A template binder is a digital replica of a binder whose pockets are fixed by a scope
(a set, a Pokédex range, or an artist). It fills itself from `collection`: owned cards in
colour, missing ones in black and white. It answers "what am I missing, and where does my new
card go in the real binder?" without the user arranging anything.

Success: the user creates a set, Pokédex or artist binder in a few taps, ticks what they own
once during setup, and from then on every card ticked anywhere (pocket, Checklists tab,
import) shows up in the right pocket. Opening the binder lists where newly owned cards go.

## Goals

1. **Binder kinds.** `binders.kind` is `template` or `collection`. Every existing binder
   becomes `collection`. A binder's kind never changes.
2. **Create flow.** "Create binder" first asks Template or Collection. Template then asks for a
   scope:
   - **Set:** pick a set, then **Complete** (one pocket per card) or **Master** (one pocket per
     card + variant).
   - **Pokédex:** a contiguous run of generations (e.g. Gens 1–3) or a number range
     (#1–#151).
   - **Artist:** a searchable list of artists, with duplicate spellings merged.
   Then name and layout. The page count follows from the pocket count.
3. **Optional setup step** after creation, to tick cards already owned:
   - Set and artist: a checklist of the binder's cards, grouped by set.
   - Pokédex: one row per species. Tapping a species opens its cards. There the user ticks
     owned cards and may star one as the **chase card**. One screen covers both "tick what I
     own" and "pick a chase card pocket by pocket". The whole step can be skipped.
   Ticking writes `collection`, exactly as the Checklists tab does.
4. **Pocket display.**
   - Set and artist: owned → the card image in colour; missing → the card image in greyscale.
     Master-set pockets show their variant (existing badge label).
   - Pokédex (user's option A, 2026-12-11): the pocket is **filled when any card of that
     species is owned**, in any variant. The card shown in a filled pocket stays put once the
     user has seen it, so the digital pocket keeps matching the sleeved card. Order of choice:
     the acknowledged card (`seen_card_id`) if still owned; else the chase card if owned; else
     the earliest-printed owned card of the species. Missing shows the chase card in greyscale,
     or a placeholder with dex number and species name when there is no chase card.
5. **Toggle owned from a pocket.** Tapping a pocket toggles owned and shows a small message at
   the bottom of the screen (e.g. "Pikachu marked owned", or "… removed") with **Undo**.
   - Master-set pocket: toggles that card + variant.
   - Complete-set and artist pocket for a card with one variant: toggles it. With several
     variants: opens the existing variant menu to pick which one is owned (or none).
   - Pokédex pocket: opens the species sheet from goal 3.
6. **"Put in / take out" list.** When ownership changed elsewhere (Checklists tab, a CSV import
   into a collection binder, another template) since the user last saw this binder, opening the
   binder shows a list: "Put Pikachu in page 3, pocket 5", "Take out …" for cards no longer
   owned, and, on Pokédex pockets, "Swap in your chase card …" when the chase card becomes owned
   while a different card is acknowledged there. Dismissing it clears it until something changes
   again. Changes made by tapping a pocket in this binder never appear in its list (the user
   already sees them).
7. **Fixed pockets, new cards at the end** (user, 2026-12-11). A pocket's position is set when
   the binder is created. In-scope cards that appear later (a new set for an artist, a late
   TCGdex data fix, a new variant from the price top-up, a variant the user adds by hand) get
   new pockets after the last one, adding pages as needed. Existing pockets never move on their
   own. **Pockets that leave the scope** (an illustrator correction, a variant that disappears
   from `cards.variants`, a card removed from a set) are never deleted automatically: they stay
   in place with a small "no longer in this binder" mark, still show owned/missing, and Restore
   order moves them to the end in their previous relative order. Out-of-scope is computed on
   open (pocket key not in the current scope list); no column stores it.
8. **Restore order** (user asked for "sort by print date"). An explicit action on a template
   binder reorders all its pockets into the scope's natural order and gives the physical move
   list from the existing diff engine (`computeMoves` / `batchInstructions`). If the put-in
   list has entries, it is shown first and must be dismissed, so that "occupied" in the diff
   means the acknowledged state (`seen_card_id` not null), i.e. what is really sleeved.
   Natural order:
   - set: collector number (existing `compareCollectorNumbers`), then variant order;
   - Pokédex: dex number;
   - artist: print date (set release date), then set, then collector number.
9. **Template binders are not editable by hand.** No drag & drop, tap-to-place, picker, Move /
   Clear pocket, add page, page delete, auto-organize, variant stacking, mirror capture,
   collection-strategy physical re-sort, placing-import into the binder, or Duplicate. Each entry
   point is hidden or guarded for `kind = 'template'`.
10. **Backups carry the new data**, and old backups restore as collection binders.
11. **Import to collection only** (user, 2026-12-11). A CSV import that marks cards owned and
    places nothing. Entry points: the Checklists tab and a template binder's long-press menu.
    It reuses step 4b's parsing, matching and preview unchanged; only the apply step differs
    (write `collection`, no slots, no block placement). Template binders then pick the cards up
    through the put-in list. Import into a collection binder is unchanged.
12. **Template pockets never count as a copy for spares** (user, 2026-12-11). Placing a card in
    a collection binder still marks it owned (when the existing "placing marks owned" setting is
    on, as today). But the "same print placed elsewhere → has spares" check ignores slots in
    template binders. Template slots also don't count as a variant "in use"
    (`src/db/variantSources.ts`), so a manual variant can still be removed.

## Non-goals

- Duplicate, and "duplicate as the other kind" (user, 2026-12-11: no clear use case). The
  long-press Duplicate stays for collection binders only.
- Prices and cost-to-complete (step 6). The existing Stats button is left as it is.
- Editing a template's scope or range after creation. Make a new binder instead.
- "Master set by Pokémon" scope, want lists, cameo cards (backlog).
- Splitting the colour sort, preview → Apply (step 7).
- Changing how CSV import places cards into collection binders.
- Prefetching card images. Images load as they do today (network on first view, then the
  expo-image disk cache); offline, an unseen card shows the existing name + number placeholder.
  The "no network" anti-goal covers API and price calls, not images.

## Anti-goals (would be a failure even if it works)

- A pocket the user already sleeved moves without the user asking (Restore order).
- Any network request to open or render a template binder.
- Template ownership stored anywhere but `collection` (two sources of truth would drift from
  the Checklists tab).
- Per-card animation or per-pocket queries on a 1,780-pocket artist binder.

## Constraints

- CLAUDE.md: offline-first; heavy work off the UI thread; `kind`, `template_scope`,
  `sort_strategy` and `visual_theme` are independent fields; business logic in pure,
  Jest-tested functions under `src/lib/`; TDD.
- Backup rule: the migration needs an `UPGRADES` entry that transforms old backup data, a
  sample-backup test, and validator column lists that match `schema.ts`.
- Backup files are untrusted input: the validator must parse `template_scope` strictly (known
  shape, bounded strings and numbers) and reject a template binder without a valid scope.
- Catalogue facts (measured 2026-12-11 on the user's device, 21,439 cards):
  - 114 Pokémon cards have no dex numbers, all from Delta Reign (`me06`). TCGdex hasn't filled
    them in yet; the 90-day re-check should pick them up.
  - 129 Pokémon cards carry 2–5 dex numbers (Tag Teams etc.).
  - Every species #1–#1025 has at least one card.
  - Cards per generation: Gen 1 4,863; Gen 2 2,247; Gen 3 2,678 (Gens 1–3 ≈ 9,800).
  - 709 cards have no illustrator (393 Energy, 120 SWSH promos, the rest trainer kits).
  - Duplicate artist spellings: "Miki Tanaka"/"MikiTanaka", "aky CG Works"/"akyCG Works", two
    case-only pairs. About 25 cards credit two artists with "/".
  - The largest artist (5ban Graphics) has 1,780 cards (≈198 pages at 3×3).

## Approaches (pocket storage)

- **A. Template pockets are real `slots` rows (chosen by the user, 2026-12-11).** Each pocket
  is a slot created with the binder. Owned/missing is read live from `collection`, never copied
  into the slot. Reuses the binder screen, page grid, page-turn, PNG export, backup, and the
  diff engine for Restore order. Cost: every hand-editing path needs a template guard.
- B. A separate `template_pockets` table. Cleaner separation, but a second path through the
  binder screen, export, backup, validator and upgrades, and an adapter for the diff engine.
  Roughly double the work for the same result.
- C. Compute pockets from the scope on every open. Rejected: fixed positions and
  new-cards-at-the-end need a stored order anyway, so it becomes A with extra work.

## Design

### Data model (one migration, 0008)

- `binders.kind`: text enum `template | collection`, not null, default `collection`.
- `binders.template_scope`: JSON, nullable; non-null exactly when `kind = 'template'`:
  - `{ type: 'set', setId, mode: 'complete' | 'master' }`
  - `{ type: 'pokedex', from, to }` (inclusive dex numbers; a generation pick is stored as its
    range, so "Gens 1–3" is `{ from: 1, to: 386 }`)
  - `{ type: 'artist', artist }` (the merged artist key's display name)
- `slots.dex_number`: integer, nullable. Set on Pokédex pockets only. On those, `card_id` is the
  chase card (nullable) and `variant` is null.
- `slots.seen_card_id`: text, nullable, references `cards.id`. The card the user last
  acknowledged as sitting in this pocket; null = acknowledged empty. Always null on collection
  binder slots. Drives the put-in / take-out / swap list and Restore order's occupied pockets.
  A card id rather than a boolean because a Pokédex pocket can be filled by different cards.
- Complete-set and artist pockets: `card_id` set, `variant` null (any owned variant fills the
  pocket). Master-set pockets: `card_id` and `variant` set.
- `sort_strategy` stays as it is on template binders (unused); it is not repurposed.

### Pure logic (`src/lib/template/`, all Jest-tested)

- **Scope → pocket list in natural order.** Input: the scope plus the catalogue rows it needs.
  Output: an ordered list of pocket keys (card + variant, card only, or dex number).
- **Append plan.** Given existing pockets and the current scope pocket list: the keys that have
  no pocket yet, in natural order, to add at the end.
- **Owned state per pocket.** Input: pockets, `collection` rows, and for Pokédex the species →
  cards index. Output: filled or missing, and which card to show.
- **Pending list.** Pockets whose currently shown card differs from `seen_card_id` → "Put in",
  "Take out" or "Swap in your chase card" entries with page and pocket numbers (existing move phrasing helpers where they
  fit).
- **Restore-order plan.** Current pocket order vs natural order → `DiffPocket` targets for the
  existing `computeMoves`.
- **Artist names.** Merge key: lower-case, spaces and dots removed. A credit with "/" counts for
  each listed name. Display name: the most common spelling. Cards with no illustrator are in no
  artist binder.
- **Species index.** Every Pokémon card counts toward every dex number on it. Species names come
  from single-dex cards: strip known prefixes and suffixes (Mega, Alolan / Galarian / Hisuian /
  Paldean, Dark, Light, owner prefixes, ex / EX / GX / V / VMAX / VSTAR, δ), then take the most
  common result. A Pokémon card with no dex numbers borrows them from another card whose cleaned
  name matches (covers Delta Reign until TCGdex fills it). This is computed, not written to
  `cards`, so the catalogue stays exactly what TCGdex sent.
- **Scope validation** for the backup validator.

### Services (`src/db/`)

- `createTemplateBinder(scope, name, layout)`: builds the pocket list, inserts binder, pages and
  slots in one transaction, `seen_card_id` = the card each pocket currently shows (so a new
  binder shows no list).
- `syncTemplatePockets(binderId)`: runs the append plan on binder open; adds pockets and pages
  at the end in one transaction. New pockets get `seen_card_id` = null, so a newly
  appended pocket whose card is already owned appears in the "Put in" list.
- `togglePocketOwned(...)`: writes `collection` (existing `setOwnedState`) and the pocket's
  `seen_card_id` in one transaction. Undo is the inverse call.
- `acknowledgePending(binderId)`: sets `seen_card_id` to the currently shown card (or null)
  for every pocket.
- `restoreTemplateOrder(binderId)`: rewrites slot contents into natural order and returns the
  move plan for the move-list screen.
- Chase card: set or clear `card_id` on a Pokédex pocket.

### Screens (`src/features/binders/`, `src/features/template/`)

- Create flow: kind choice → scope pickers → name/layout (existing `BinderFormModal` fields) →
  optional setup → binder.
- Binder screen for templates: same spread, page-turn and export. Pocket tap = goal 5. Pending
  list sheet on open = goal 6. Header: Restore order. Hand-editing entry points hidden.
- Greyscale rendering of missing pockets. **Spike first:** React Native 0.81's `filter` style
  does not do greyscale on iOS. Candidates: a Skia `ColorMatrix` image (Skia is already a
  dependency), or an overlay view with `mixBlendMode: 'saturation'`. Pick the one that holds
  60fps on a 4×4 page in the Simulator and still uses the expo-image disk cache.
- Pokédex placeholder: the existing `CardFace` placeholder, showing `#025 Pikachu`.
- Long-press menu for templates: Rename, Import to collection only, Restore order, Delete.
- Checklists tab: an "Import to collection only" entry (goal 11).
- Spares guard (goal 12): `src/features/cards/placement.ts`'s "placed elsewhere" query and
  `src/db/variantSources.ts`'s in-use query both skip slots of template binders.

### Backup

- `UPGRADES[8]`: old backups get `kind: 'collection'`, `template_scope: null` on binders, and
  `dex_number: null`, `seen_card_id: null` on slots. Test with a sample v8 backup.
- Validator: new columns in its lists; `kind` must be one of two values; `template_scope`
  parsed strictly and required for templates, null for collections; `dex_number` a bounded
  positive integer or null; `seen_card_id` an id-shaped string or null (a card missing from
  this device is handled like `slots.card_id` today).

## Decided by the user (2026-12-11)

- All three scopes in step 5. Existing binders become collection binders.
- Create binder asks Template or Collection.
- Duplicate deprioritised; no "duplicate as the other kind".
- Setup includes a checklist of what's already owned; Pokédex setup offers an optional
  chase-card pick per pocket.
- Pokédex: option A (any card of the species fills the pocket).
- New in-scope cards go at the end; existing pockets never move unless the user runs a
  re-sort ("sort by print date", here Restore order).
- Tapping a pocket toggles owned with a small bottom message. The put-in list shows on opening
  the template binder, for changes made elsewhere.
- Approach A: template pockets are `slots` rows.
- Import to collection only (marks owned, places nothing).
- Template pockets don't count as a copy for spares; placing a card in a collection binder
  still marks it owned (with the existing setting on).

## Calls made in this design (not yet confirmed by the user)

| Call | Cost if wrong |
|---|---|
| Undo on the pocket toggle message | Small: drop the button |
| Put-in list also lists "Take out" for un-owned cards | Small: filter them out |
| Pokédex filled pocket shows chase card if owned, else earliest-printed owned card | Small: change the pick rule |
| Restore order applies to all three scopes, each with its natural order | Small: hide it for set/Pokédex |
| Scope can't be edited after creation | Medium: editing would need a re-plan of pockets |
| Template long-press menu: Rename, Import to collection only, Restore order, Delete | Small |
| Images lazy-load as today; no prefetch on create | Medium: a prefetch step with progress for big binders |
| Out-of-scope pockets stay with a mark; Restore order moves them to the end | Small |
| Pokédex shown card stays fixed once acknowledged; chase card owned → "swap" entry | Small |
| Restore order requires the put-in list to be dismissed first | Small |
| Dex fallback by name is computed, not written to `cards` | Small |
| Artist merge rule (case, spaces, dots) and "/" credits count for each artist | Small |
| Gen picker stores a contiguous range only (no "Gens 1 and 4") | Medium: would need a list of ranges |
| `seen_card_id` per slot drives the put-in list | Medium: a different model if the list needs history |

## Left to the builder

- Screen layout and wording of the create flow, scope pickers and setup screens.
- Whether setup reuses `ChecklistScreen` pieces or new components.
- How the species index is cached (in memory per session is fine).
- Variant order within a master-set card (follow the existing variant badge order).
- Greyscale technique, after the spike above.
- Where the `/* test edit */` stray comment in `BinderFormModal.tsx` goes: delete it.

## Testing

- TDD for every pure function in `src/lib/template/` (pocket lists per scope, append plan,
  owned state incl. multi-dex cards and the chase rule, pending list, restore-order targets,
  artist merging, species names and the dex fallback, scope validation).
- Backup: upgrade test with a sample v8 backup; validator tests for good and bad
  `template_scope` values and the kind/scope pairing.
- Spares guard: placing a print that only sits in a template pocket does not set spares;
  placing one that sits in another collection binder still does. Same for variant "in use".
- Import to collection only: marks owned, creates no slots, and the 4b ground-truth test is
  untouched.
- Service tests where the repo already tests services.
- `npx tsc --noEmit`, `npm test`, `npm run lint`, `npx expo export --platform ios`.
- Simulator check page for the user: create one binder of each scope, setup, pocket toggle +
  Undo, put-in list after ticking in Checklists, append after a simulated new card, Restore
  order move list, greyscale on a 4×4 page, backup round trip.
