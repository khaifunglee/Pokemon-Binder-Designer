# Step 8d: Flexible templates: design

Date: 2026-12-18. Branch: `feat/step8d-flexible-templates` (stacked on `feat/step8c-collection-prices`).
Roadmap step 8d. Settles backlog #2 ("master set by Pokémon") and amends D24–D29 and CLAUDE.md
("no drag & drop in templates") for two scope types.

## 1. Intent

Set and Pokédex-range templates have one right order. Artist templates and a new "master set by
Pokémon" template don't: collectors arrange those the way they like (by colour, rarity, release),
the same way they arrange collection binders. These templates should still fill themselves from the
collection and show missing cards in black and white, but let the user sort and drag them, and add
cards the data can't find (cameos: a Pokémon appearing on another card's art).

**Success:** the user can create "Pikachu · Master set", sort it by Colour with preview → Apply,
drag pockets, add a cameo card by hand, get a physical move list for a sort, and new Pikachu
releases appear at the end without disturbing their layout.

## 2. Goals

### 2.1 New scope: master set by Pokémon (Q10: one species, all forms)
- Scope `{ type: 'pokemon', dex: number, mode: 'complete' | 'master', extras: Extra[] }`.
- In scope: every card whose `dex_ids` include `dex` (so TAG TEAMs, regional forms and other
  multi-Pokémon cards count). Complete = one pocket per card (any variant fills it); master = one
  pocket per card + variant, as set templates do.
- Natural order: earliest print first (`compareEarliestPrintFirst`), as artist templates.
- Create flow: the create-template screen gets a fourth type, "Pokémon", with a species picker
  (reuse the species index and `PokedexScopePicker`'s search), then complete / master, then layout.
  Label: "Pikachu · Master set" / "Pikachu · Complete".
- Cameo trainers aren't in the data; extras (§2.3) cover them.

### 2.2 Sort and drag & drop for artist and Pokémon templates (Q9, Q11, Q12, Q13)
Applies to scopes `artist` and `pokemon` only ("flexible templates"). Set and Pokédex-range
templates are unchanged.
- **Sort:** the template's ⇅ opens the same "Organize by" sheet and preview → Apply screen as
  collection binders (Energy type, Colour, Rarity, Pokédex, Master set, with group chips), over
  **every pocket**, owned and missing (Q11). Missing pockets move with the sort; they're sorted by
  their card's data and colour reading like owned ones.
  - Colour needs readings for missing cards: opening a flexible template's Colour preview queues
    colour work for all its cards (8a's lazy trigger, extended to template binders).
  - "Master set" in the menu = the template's natural order (replaces "Restore order" for flexible
    templates).
  - Apply: fingerprint-guarded single transaction (D38), then the card-move animation, as collection
    binders. `binders.sort_strategy` and `group_order` are now used by flexible templates too.
  - Pockets move as whole rows (`card_id`, `variant`, `seen_card_id`; `dex_number` is null for
    these scopes). Ownership never changes.
- **Drag & drop:** the same drag gesture, edge auto-flip and haptics as collection binders, moving
  or swapping whole pockets. A drag sets `sort_strategy` to `custom`.
  Tap-to-place and the add-card picker don't apply (pockets aren't filled by placing).
- **New cards in scope** (Q12 a): appended at the end, as D24, whatever the sort. The next sort
  places them; nothing reflows by itself.
- **Physical move list** (Q13): the binder list's "Physical re-sort…" menu item is offered for
  flexible templates, with the same strategy choices and `MoveListScreen`. The diff moves only
  **sleeved** pockets (`seen_card_id` not null), as template restore order does today; "Done"
  applies the plan. *My call:* a drag doesn't produce a move list: the user moves the real card
  themselves while dragging.
- Set and Pokédex-range templates keep "Restore order" exactly as today.
- **Rules settled in the builder check (my calls):**
  - Natural order = in-scope cards by earliest print, then extras in the order they were added.
  - In flexible templates the menu's "Master set" choice is labelled **"Release order"** (it is the
    natural order, which would read oddly on a "complete" template).
  - Pocket sync is unchanged: it only appends keys that have no pocket. A pocket whose card leaves
    scope (catalogue change) stays where it is; a sort puts out-of-scope pockets last, as
    `restoreOrderPlan` does today.
  - `seen_card_id` moves with its pocket (it marks the physical sleeve).
  - Extras in complete mode have `variant: null`. If a card that was added as an extra later enters
    scope, it isn't duplicated (same pocket key); the extra entry stays harmlessly.
  - The plan fingerprint covers every pocket, extras included (8a #26 and sort Apply share it).

### 2.3 Add cards by hand (user request: cameo cards)
- Flexible templates get "Add a card…" in the binder menu: the add-card picker (with 8b's search)
  in a mode that adds the chosen card as a new pocket at the end of the binder.
  - Complete mode: the pocket accepts any variant. Master mode: the user picks the variant in the
    picker's variant menu, one pocket per chosen variant.
  - A card already in the template (in scope or extra, same key) is refused: "Already in this
    binder."
- Extras are stored in the scope (`extras: [{ cardId, variant | null }]`), so pocket sync treats
  them as in scope and never drops them; they survive a sync, a backup and a restore.
  - Artist scope gains the same `extras` field. Old artist scopes without it parse as
    `extras: []`.
- Extras behave like any pocket: fill from the collection, greyscale when missing, sortable,
  draggable, counted in stats and priced.
- Pocket menu on an extra: "Remove from this binder" (removes the pocket and the extra; the card
  stays in the collection). In-scope pockets can't be removed (*my call*: removing those would need
  an exclusion list, which wasn't asked for).
- Limit: 500 extras per template (validator cap; a crafted backup can't grow it).

### 2.4 Data, backups and docs
- `template_scope` is JSON: **no SQL migration**. `parseTemplateScope` accepts the new type and the
  optional `extras` (strict keys otherwise; extras validated with `isId` and the variant rules).
- Backup: a no-op custom Drizzle migration to bump the backup schema version (as 8b's 4x3),
  so an older app refuses these backups with its "newer version" message; an identity `UPGRADES`
  entry (old artist scopes parse with `extras: []`), and tests: an old backup with an artist template restores; a new backup with a
  Pokémon template + extras round-trips; a crafted backup with bad extras is refused.
- Validator (8a #24) checks flexible-template pockets the same way as artist pockets.
- Update CLAUDE.md (template scope list; "no drag & drop in templates" → except artist/Pokémon),
  `docs/idea.md` (D24, D25 amendments; new decisions), `docs/architecture.md`.

## 3. Non-goals
Sorting or dragging set and Pokédex-range templates. Multi-species Pokémon templates (Q10 b).
Removing in-scope cards. Mirror capture for templates. Wishlist / star (backlog). Cameo data.

## 4. Anti-goals
- A sort that changes ownership or loses an extra.
- The digital binder drifting from the physical one silently: nothing moves without the user's
  Apply, drag or "Done" on a move list.
- A fourth copy of the organize logic: flexible templates reuse the collection-binder organize,
  preview, colour and diff code, with the template-specific parts (sleeved pockets, missing
  cards, extras) passed in.

## 5. Approaches
- **Reuse collection organize over template pockets (chosen):** template pockets for these scopes
  already hold `card_id`, so the organize sequencing works on them; the differences are the
  ownership view and that the diff moves only sleeved pockets.
- **A separate template sort path** (extend `restoreOrderPlan` with strategies): duplicates
  grouping, chips, colour and preview.
- **Extras in a new table** (`template_extras`): cleaner queries but a migration, a backup table
  and validator work for a short list the scope can hold.

## 6. Left to the builder
How `assertCollectionBinder` call sites become "collection or flexible template" guards; the
picker's add-to-template mode; how the preview hides collection-only parts.

## 7. Verification
As 8a; `security-auditor` (backup and scope parsing change). Simulator checklist section 8d.
PR opened against `feat/step8c-collection-prices`, not merged.
