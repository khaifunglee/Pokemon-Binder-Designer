# PokéBinder — What's Built, What's Next

Two planning interviews shaped this doc:
- **2026-11-17:** the features built so far, the first decisions (D1–D17) and the roadmap.
- **2026-11-22:** a concept review after the first device test pass. It gave every
  feature a verdict (keep / fix / change / leave out) and **replaced the roadmap and
  backlog**. Where the two disagree, the 2026-11-22 review wins.

For how the code works, see [architecture.md](architecture.md). For the detailed build
log, see [../PROGRESS.md](../PROGRESS.md).

## Goal

**A portfolio piece that I also use personally**, with an **iOS App Store
release** planned for the near future (TestFlight first). When the two pull apart,
**"I'd actually use this every week" beats "has an impressive feature list"**.

---

## Concept (2026-11-22)

- **Primary user:** a collector who keeps **physical binders**. For them, "planning" means
  1. **tracking** their collection, and
  2. **organizing binders in different ways** to view the collection differently.
- **Core job:** plan and organize binders, with collection tracking built in.
- **Signature feature:** "replicate my binder", meaning mirror capture plus the physical
  re-sort move list. Later it grows into a digital re-sort with a smooth animation.
- **Foundation:** offline-first. Prices are the only regular network use, and they're
  fetched only where they're shown.
- **Reference user (me):**
  - Two binders: one **master set** binder, and one **personal collection (PC)** binder sorted by **colour gradient**.
  - I re-sort every few months.
  - I track in **Collectr**, whose checklists are weak. Beating that is a real gap to fill.
- **Rule for buggy features:**
  - Buggy and not core: cut from the app and move to the backlog.
  - Core: fix.
  - Right purpose but wrong design: change.

### Two kinds of binder

Every binder is one of two kinds, chosen at creation. **To switch kinds, duplicate the
binder** ("Duplicate as template / as collection binder"). Nothing changes kind in place.

| | **Template binder** | **Collection binder** |
|---|---|---|
| What it holds | Every card in a **scope**, each in a fixed pocket | Only the cards you put in it, packed tight |
| Scopes / sorts | Set (**complete set**: one pocket per card number; **master set**: one pocket per variant), **Pokédex** (generation or number range), **artist** | Energy type, **colour gradient**, rarity, Pokédex (no gaps), master set, custom |
| Filling | **Automatic from `collection`**. Owned cards show in colour, missing ones in **black & white** | Manual (picker, drag & drop, mirror capture, import) |
| Missing pocket shows | Set and artist: the card image in greyscale. Pokédex: a placeholder with dex number and name. With several owned cards of one species, you pick which one shows | — |
| Drag & drop | Off (pockets are fixed) | On |
| Re-sort | Never needed. New cards give a simple list ("Put Pikachu in page 3, pocket 5") | Diff engine move list (shifts, swaps, rings). Auto-organize is **preview → Apply** with a per-page card-move animation |
| Mirror capture, variant stacking, page deletion | Not applicable | Available |
| Prices | Stats: "$X to complete" plus a price on each missing card | None |

The per-set **checklist** screen and a set template binder are two views of the same
`collection` data. Toggling a card in either one updates the other.

### Feature verdicts (2026-11-22)

| Feature | Verdict | Notes |
|---|---|---|
| Binder create / edit / delete, layouts, add page | **Keep** | |
| 3-tap picker, search, variant menu | **Keep** | |
| Drag & drop, edge auto-flip, page-turn | **Keep** | Collection binders only |
| Sleeve slide-in animation, currency display | **Keep** | |
| Binder kinds (template vs collection) | **Change (new)** | The structure described above |
| Template: set (complete / master) | **Change (new)** | Master set depends on the variant fix (see Checklists) |
| Template: Pokédex | **Change (new)** | Generation or range picker. TCGdex gives dex numbers only, so species names are taken from single-Pokémon cards |
| Template: artist | **Change (new)** | Store the TCGdex `illustrator` field (present on ~97% of cards) and merge duplicate name spellings |
| Pokédex "gaps / no gaps" prompt | **Leave out** | Template = gaps, collection binder = no gaps. Remove the prompt and the `pokedexGaps` setting |
| Sorts: master set, Pokédex, rarity, custom | **Keep** | Rarity still needs D9 |
| Sort: colour | **Change** | Rename the current sort to **"Energy type"**, since it orders by energy type, not artwork colour. Add a real **colour gradient**: each card's main colour is computed from its image on-device, cached, and ordered by hue |
| Auto-organize | **Change** | Preview → **Apply**. Apply animates the visible page's cards (at most 16) moving to their new pockets, replacing the generic shuffle. The cost stays fixed, so the 60fps rule holds |
| Checklists | **Fix (pillar)** | (a) Show every variant TCGdex prices, even when its variant flags are wrong. In Delta Reign the flags are placeholder data, so 42% of rows had no price. (b) Placeholder card (name + number) when an image is missing. (c) Rapid-tap lag → backlog. **No prices on the checklist** |
| CSV import | **Change** | One adapter per platform: **Collectr** (first) → TCGplayer → **pkmnbindr** (kept, it's testable). Each is locked against a real export I provide |
| Variant stacking | **Keep** | Collection binders only. D7 matters more once Collectr imports bring in duplicates |
| Stats / cost-to-complete | **Keep + fix** | Template binders only. Labelled "TCGplayer market estimate, updated <date>". Device spot-check: within about ±$5 of tcgplayer.com |
| PNG export | **Fix** | The view being captured is optimised away under SDK 54, so it needs `collapsable={false}`. Also show the real error instead of a generic alert, and check that sharing is available first |
| Mirror capture | **Keep** | Collection binders only. Test on my real binders |
| Physical re-sort | **Keep** | Collection binders. Test on my real binders |
| Merged pockets + custom images | **Leave out** | Serves display looks, not tracking or organizing, and it complicates organize, import and drag. Moved to backlog, and D5 is superseded |
| TCGdex migration (`migrateToTcgdex`) | **Leave out** | I'm starting fresh, and no other users exist. Remove the code. (It could permanently drop cards whose set names didn't match.) |
| TCG Pocket sets | **Fix** | Digital-only, so exclude them everywhere (about 2,480 cards) |
| Catalogue onboarding | **Change (new)** | See D18 |
| Local backup / restore | **Keep (new)** | Export the SQLite file to Files or iCloud Drive through the share sheet, and restore it. No backend |
| Page deletion (D4) | **Fix** | Collection binders only |

---

## Decisions

### Process
- **D1. Verify before building.** Device-test everything before implementing
  anything new. I'll test step by step and report what breaks.
  *2026-11-22: first pass done. See "Device test results" below.*
- **D2. Scope stays hard.** CLAUDE.md's out-of-scope list holds until the goal is
  reached. Phase 2 and 3 are recorded below as a backlog only, with no scaffolding.
- **D3. Fix doc drift first.** *Done.*

### Gaps to close
- **D4. Page deletion.** *2026-11-22: collection binders only. A template's pages come from its scope.*
  - An **empty** page deletes straight away.
  - A page **with cards** shows an "are you sure?" alert first, e.g. "Page 4 holds 9 cards. They'll be removed from this binder but stay in your collection."
  - `collection` (ownership) is never touched.
  - Later pages renumber.
  - The binder's last page can't be deleted.
- **D5. ~~Merging over filled pockets is blocked.~~** *Superseded 2026-11-22: merged pockets were cut to the backlog.*
- **D6. CSV formats.** *Updated 2026-11-22:* each platform gets its own adapter, built
  against real exports I provide from **Collectr, TCGplayer and pkmnbindr**. Collectr comes
  first, because it's where my collection lives. My own export is also the realistic
  dataset for the 60fps pass.
  *Updated 2026-12-08 (step 4b):* the **pkmnbindr and TCGplayer** adapters are locked against
  my real exports (fixtures `pkmnbindr.csv`, `tcgplayer.csv`). Collectr's export needs
  Collectr Pro, which I don't have, so Collectr is **best-effort**, built from CardCurrent's
  documented columns and labelled "Collectr (unverified)". Rules for every format:
  - **Placement:** one block. The first run of free pockets big enough for the whole import,
    else right after the last card, adding pages. A run can cross pages.
  - **Set matching:** name cleaning plus a hand-kept alias list (`src/lib/import/setAliases.ts`).
    Fuzzy matching and TCGplayer product IDs were rejected. Falling back to the card name is
    allowed only in the reprint sets `30th-c` and `cel25cc`.
  - **Variants:** "1st Edition" follows the card's finish. Any other variant the card doesn't
    have still imports, with a warning in the preview. The import never adds variants itself.
  - Japanese, sealed, non-Pokémon and unreadable rows are skipped, with the reason shown.
  - pkmnbindr's pocket-for-pocket rebuild was considered and dropped.
- **D7. ~~Import stacks onto existing pockets.~~** *Superseded 2026-12-03 by D22: pockets no
  longer hold counts. An imported card that is already in the binder is not placed again.*
- **D8. ~~Pokédex gaps.~~** *Superseded 2026-11-22: binder kinds replace the gaps option.
  Template = gaps, collection binder = no gaps.*
- **D9. Rarity ordering.** Make the ladder case-insensitive and add the rarity strings
  TCGdex actually uses (pulled from the API, not guessed), with a unit test.
- **D10. Stale re-sort plans.** Snapshot the plan, and on "Done" warn if the binder changed
  since it was made (`binders.updated_at`). No hard lock. Applies to collection binders only.

### Release (iOS first), unchanged on 2026-11-22
- **D11. EAS development build** replaces Expo Go. It builds in Expo's cloud, so the outdated
  local Xcode doesn't matter. An Apple Developer account is already in place.
- **D12. Upgrade the SDK** to the latest Expo on its own branch, *after* device testing passes on
  54. Re-check the `react-native-worklets` pin (via `bundledNativeModules.json`)
  and the expo-image plugin note, then re-run tests, `tsc`, and the bundle smoke test.
- **D13. Rename for the store.** Use a neutral name without "Pokémon" or "Poké" (Apple guideline 5.2)
  and an icon without card art. Mention "Pokémon TCG" only in the description, and add an "unofficial,
  not affiliated with Nintendo / The Pokémon Company" disclaimer in the app and listing.
  The repo and code can stay "pokebinder". **The name is not chosen yet.**
- **D14. Free**, with no in-app purchases, ads, or analytics. Privacy label: **Data Not Collected**.
- **D15. TestFlight first**, then a public App Store submission once the beta is stable and
  the name is settled.
- **D16. Portfolio assets.** A portfolio-style README (done 2026-11-18, but the demo and
  "what I learned" sections are still TODO), screenshots, a ~60s demo video (drag & drop,
  one-tap organize, physical re-sort), and the TestFlight link.

### Constraints
- **D17. No Android device.** Run the 60fps pass on the iPhone plus an Android emulator. The
  **low-end Android profiling required by CLAUDE.md stays outstanding** until a device
  is available. An Android release is deferred.
  *2026-11-22: the 60fps pass was blocked on test data. My Collectr import (D6) unblocks it.*
  *Updated 2026-12-08: I can't export from Collectr (needs Pro), so the pass uses a synthetic
  file of 3,000 rows or more instead.*

### Concept review (2026-11-22)
- **D18. Catalogue onboarding.**
  - **First launch:** a one-time screen ("Downloading card catalogue…") with progress. It bulk-downloads card metadata from TCGdex's **GraphQL** endpoint (`api.tcgdex.net/v2/graphql`), one query per set.
  - **Data:** name, number, rarity, types, dexId, illustrator, variants and image URL.
  - **Cost, measured 2026-11-22:** about 40 s and about 7 MB for about 21,400 physical cards, roughly 8 MB once stored in SQLite.
  - **Offline at first launch:** show a retry screen.
  - **New sets** are picked up by the same sync at app start.
  - **Images** stay lazy (expo-image disk cache).
  - **Why not the current approach:** fetching card details one at a time over REST would take about 67 minutes for the whole catalogue.
  - **Variants (2026-11-23, built in step 2):** 44 sets (4,396 cards, every main XY and most Sun & Moon sets) have normal-only placeholder flags, but REST TCGplayer price keys list the real variants. **User choice B:** a one-time background top-up reads them after onboarding. About 24% of flagged-set cards have no TCGplayer prices at all (promos like `xyp`, `mfb`, plus ~6% scattered in main sets). **User choice 1 + 3:** keep the flags and re-check those cards weekly (nothing is inferred), and let the user add a missing variant by hand from the checklist.
  - **Freshness:** a daily background re-check re-syncs sets released in the last 90 days or still missing images, since new sets (e.g. Delta Reign) arrive half-finished.
- **D19. Prices only where they're shown.**
  - GraphQL has no pricing, so prices still use REST per card with the 24h TTL.
  - Fetch them **only when a binder's stats screen is opened** (template stats or a collection binder's owned list), for that binder's cards (amended by D46).
  - Checklists, the picker, binder pages and the home page show no prices and make no price requests.
- **D20. Delete cut code from `master`.** This covers merged pockets and custom images, the gaps
  prompt and the `pokedexGaps` setting, and the TCGdex migration. Record in the backlog the last
  commit that still has each one, so it can be restored. No long-lived branches.
  - **Restore point:** all three are intact at `189daaa` (the last `master` commit before
    roadmap step 1).
- **D21. CLAUDE.md follows this doc.** Its MVP scope, data model and out-of-scope list are
  updated to match these verdicts, so future sessions don't build against the old scope.

### Quantity rework (2026-12-03, settles backlog #12)
- **D22. Owned / not owned, not copy counts.** The app is an organizer and completion
  tracker, not an inventory counter (Collectr does that). Built as roadmap step 4a.
  - **Collection:** a row means owned, plus a `has_spares` flag ("I have more than one").
    `quantity_owned` is dropped; the migration sets spares where the old count was > 1.
  - **Pockets:** `slots.quantity` is dropped, so one card per pocket. An old pocket with
    quantity > 1 keeps one card and sets spares on that card + variant.
  - **The 999 cap goes away:** `MAX_COPIES`, owned-count capping, the import split into
    pockets of ≤ 999, and the repair's split and cap passes. Only name cleaning stays.
  - **Backups:** an `UPGRADES` entry transforms old backups the same way, tested against a
    sample backup; the validator's column lists follow the schema.
  - **Checklist:** tap toggles owned and long-press opens the variant menu, as before. The
    −/+ stepper becomes a ">1" spares chip. Un-owning a card clears its spares.
  - **Import:** a "4×" row imports as owned + spares, with a summary line. Counts aren't stored.
- **D23. Variant stacking, redefined.** Collection binders only.
  - **On:** a card's variants share its pocket, each owned variant at most once. Its
    badges are read live from `collection` (so they show a variant owned anywhere, even if
    it sits in another binder; per-pocket overrides only if step 8 shows a need).
  - **Off:** each placed card + variant gets its own pocket.
  - **The switch confirms first** (user, 2026-12-06): when pockets would move, the setting
    changes only on "Stack them" / "Split", in one write with the pockets; Cancel changes nothing.
  - **Copies with stacking on** (user, 2026-12-06): only the card's stack pocket (its first
    pocket in the binder) shows "+" badges for other variants; extra copies show only their own.
    A variant with its own pocket in the binder (e.g. from mirror capture) isn't repeated as "+".
  - **Toggling keeps cards put** (user, 2026-12-06): turning stacking on keeps the card's
    front-most pocket; turning it off puts each other variant in the next empty pocket after
    that pocket (pages added at the end if none follows), never in an earlier one. Interim
    rule; see backlog #13.
  - **Either way:** duplicates are allowed silently (the same print in several pockets, no
    "Already in this binder" refusal). Placing a second copy sets spares when "Placing a card
    marks it owned" is on. The pocket keeps the variant it was placed with (approach A).
  - **Settings** (gear in the binder list header, both default on, both backed up):
    "Placing a card marks it owned" (`placeMarksOwned`) and "Show variant badges"
    (`showVariantBadges`).
  - **Badges:** TCGdex has one image per card, so variants are told apart by badges:
    Normal, Holo, RH, 1st, 1st Holo, Unl, Unl Holo. `unlimited` is its own variant key in
    this app. *Changed by the user on 2026-12-06, after final review:* the base print
    (`cards.variants[0]`) is the pocket's main card. If it is in the pocket (placed, or owned
    with stacking on) it gets no badge and every other variant there gets "+" (base + RH →
    "+RH"). Without it, the placed variant gets a plain badge and other owned variants "+"
    ("RH", "+Holo"). Display only; the pocket keeps its placed variant.
  - **Migration:** in a binder with stacking on, variant pockets of the same card merge into
    the first one. Freed pockets stay empty until the next re-sort (no surprise reshuffle).

### Template binders (2026-12-11, roadmap step 5)
- **D24. New cards go at the end; existing pockets never move.** When a set gains cards or a
  Pokédex species gains a card, the new in-scope pockets are appended. The digital binder
  must keep matching the physical one, so nothing shifts on its own.
  *Amended by D47 (8d): extras and new cards append; a sort places them.*
- **D25. Restore order on request.** A button re-sorts a template into canonical order and
  produces a physical move list (same diff engine as collection binders). Never automatic.
  *Amended by D47 (8d): flexible templates use sort + `Release order` instead of Restore order.*
- **D26. Pokédex templates, option A.** Any card of the species fills the pocket. The shown
  card is the chase card if owned, else the acknowledged card (`slots.seen_card_id`) if still
  owned, else the earliest-printed owned card. So a newly owned card appears in the "put new
  card here" list instead of replacing the acknowledged one. `slots.card_id` holds the chase
  card (the one the user wants), only for Pokédex pockets.
- **D27. Import to collection only.** A CSV import can add to `collection` without placing
  cards in a binder (Checklists header and template long-press), because template binders
  fill from `collection`.
- **D28. Template pockets don't count as copies.** Spares logic ignores template pockets:
  they show ownership, they don't hold a physical copy.
- **D29. Duplicate is deprioritised** for template binders.

### Template stats (2026-12-14, roadmap step 6)
- **D30. Per-card prices for missing cards only,** 24h TTL, no cap on the number fetched
  (user's option A).
- **D31. Pokédex pockets are priced by the chase card only** (user's option B).
- **D32. Collection binders show an owned list** (By set / Newest first), with no prices. Prices added by D46 (8c); the two orders became sort choices.
- **D33. Every REST card write stores and replaces prices,** so `price_checked_at` means
  prices were stored.

### Collection binders (2026-12-17, roadmap step 7)
- **D34. Colour splits in two.** "Energy type" is the old Colour sort (stored as
  `energy-type`). "Colour" is a new colour-gradient sort from the card art
  (`colour-gradient`). The menu order everywhere: Energy type, Colour, Rarity, Pokédex, Master set.
- **D35. Colour follows my rules, not an average.** 13 groups (Red, Brown, Gold, Yellow, Green,
  Blue, Purple, Pink, Light, White, Grey, Black, Trainer), then No image and Not sorted yet.
  There is no Orange group. Commons, uncommons, plain rares and regular Trainers go by energy
  type or the Trainer group. Art rules (dark/white/grey, one dominant colour, pastel rainbow →
  Light) apply to art cards, with energy type as the fallback. Spec §7 has the exact values.
- **D36. Colours are worked out in the background.** Small images are decoded with Skia in
  batches of 10, cached in `card_colours` (not backed up), with a 15 s download timeout. Sorting
  never waits: unmeasured cards go to "Not sorted yet". No alerts for colour work.
- **D37. Per-card colour fixes** in the pocket menu ("Colour group: Blue (auto)…"), stored in
  `cards.colour_override`, backed up. They apply in every binder at the next sort.
- **D38. Preview → Apply replaces the one-tap re-run.** The preview is a snapshot. Group order
  is reordered with chips and saved on Apply only. Apply writes exactly the plan on screen in one
  transaction and refuses (rebuilding the preview) if the pockets changed (fingerprint).
- **D39. Page tools** (collection binders): move a page with its pockets, delete a page (cards
  stay in the collection; the last page can't be deleted). No Undo.
- **D40. The move list applies the plan you followed,** and warns "This binder changed after the
  move list was made…" with Update anyway.
- **D41. Menus with more than three choices use a bottom sheet,** because Android shows at most
  three alert buttons.
- **D42. Apply writes first, then animates.** The stale check must pass before anything moves, so
  the preview writes the plan ("Applying…") and the binder page animates on return. The animation
  is no longer the loading state; S8 times the 3,000-card Apply.
- **D43. Colour hardening and fixes from the final review:** card images are fetched only from
  `https://assets.tcgdex.net` (≤ 512 KB, ≤ 1 megapixel decoded); typeless basic Energy cards take
  their colour from the name; the preview says "Working out colours…" only while the queue runs,
  else "N cards not sorted yet"; colour work restarts after a restore.

### Step 8 shape and backlog verdicts (2026-12-18)
- **D44. Step 8 splits into 8a–8e plus the device pass.** 8a fixes (Tier A fixes + Tier C
  hardening), 8b quick improvements, 8c collection-binder prices, 8d flexible templates, then the
  device pass (iPhone 17 + Android emulator in Expo Go; no low-end Android, D17 still open), then
  8e onboarding tour. Each is its own spec, plan and PR, stacked; the user merges after a Simulator
  checklist (`docs/superpowers/plans/2026-12-18-step8-simulator-checklist.md`).
- **D45. Colour sort: full art before framed.** Inside each colour group, rarity buckets 3–6
  (Ultra / IR / SIR / Hyper-Secret) come first, then everything else (a full-art promo lands with
  the framed cards; accepted). Energy type, Pokédex and Rarity orders stay as they are.
  *Built 2026-12-19 on `feat/step8b-qol` (8b); merged as PR #10 (2026-12-21).*
- **D46. Prices on collection binders (amends D19, D32).** The owned list shows per-card prices,
  an estimated total and a sort; same fetch rules as template stats (24h, on open). Built in 8c.
  *Built 2026-12-19 on `feat/step8c-collection-prices` (8c); merged as PR #11 (2026-12-21).*
- **D47. Flexible templates.** Artist and a new "master set by Pokémon" template (one species,
  all forms, complete/master) can be sorted (preview → Apply), dragged, and given hand-added
  cards (cameos). Set and Pokédex-range templates stay fixed. Built in 8d; amends D24/D25.
  *Built 2026-12-19 on `feat/step8d-flexible-templates` (8d); merged as PR #12 (2026-12-21).*
- **D48. Search** matches name, set name/code and number ("seismitoad 105/086") in the picker
  and checklists (8b). **Home page** gets kind labels, counts, filter, sort and search (8b).
  **4x3 layout** (4 columns × 3 rows) and **CSV export** (TCGplayer columns; PNG export kept) in 8b.
  Stats sort (six keys on the missing list) also in 8b. *Built 2026-12-19 on `feat/step8b-qol`; merged as PR #10 (2026-12-21).*
- **D49. Lazy colour work (8a, #35).** Colour work starts when a binder's Colour preview opens,
  for that binder only, straight away; nothing runs at app start, after placement, import or
  restore. Small images are read from expo-image's cache first.
- **D50. Onboarding tour (8e).** A swipe-through tour on first launch while the catalogue
  downloads, replayable from Settings. 13 pages: welcome, template vs collection binders, checklists,
  import, add a card, stack variants, page tools and export, sorting and colour groups, stats and
  prices, mirror capture, physical re-sort, backups, settings. Binder pages (add card, stack variants,
  page tools, colour groups, stats, re-sort) use mock-ups built from sample data, not screenshots; the
  other pages are icon and text only. No auto-show for existing installs: the tour runs only on first
  launch (the download screen) and from Settings. The add-card page describes the existing long-press
  variant choice only. Picker "Add variant" was considered and deferred to backlog #47 (2026-12-21).
  *Built 2026-12-21 on `feat/step8e-onboarding-tour` (8e); merged as PR #13 (2026-12-22). Simulator checklist
  `docs/superpowers/plans/2026-12-21-step8e-simulator-checklist.md`.*
- **D51. Flexible template rulings (8d, 2026-12-19).** Builder decisions taken while building D47.
  - Natural order puts extras last. `Release order` is the label for the template's canonical order.
  - Pocket sync is unchanged. `seen_card_id` moves with its pocket.
  - Complete-mode extras are stored with `variant: null`. Master-mode extras take the card's variant (`null` only for a card with no variants).
  - A drag gives no move list. Removing an extra leaves an empty pocket until the next sort.
  - Pockets in the scope can't be removed. There is a 500 cap.
  - The Pokémon scope uses the species index. It reads `dex_ids` first and borrows a dex number from the cleaned card name only when `dex_ids` is empty. On the 2026-12-19 catalogue, 114 of 17,970 Pokémon cards had empty `dex_ids`, all in `me06`, and the fallback placed all 114.
- **Pushed to Phase 2+:** foreign-language cards (TCGdex on 2026-12-18: Japanese 13,361 cards /
  204 sets, Chinese (Trad.) 7,436, Thai 2,921, Indonesian 2,788, Chinese (Simpl.) 877, Korean 239,
  vs 21,804 English non-Pocket), landscape orientation, #6–#9.
- **Physical re-sort:** whether it's practical is judged in the device pass on the user's real binders.
- **D52. Device pass waits for the Expo SDK upgrade (2026-12-21, amends D44).** The user's phone runs the current Expo Go, which no longer runs SDK 54, so the app can't open on the phone until the SDK is upgraded. Order: 8e (onboarding tour) → any remaining implementation → Expo SDK upgrade → device pass. Until then, testing stays on the iOS Simulator with SDK 54.
- **D53. Upgrade to SDK 58 now, 59 in January, then the device pass (2026-12-22, amends D12, D44 and D52).** 58 is the current stable release and opens in the phone's Expo Go again, so it goes before device testing, not after it. 59 is a separate small branch once it is stable in early January; the device pass follows it. One SDK per commit, with no feature, schema or backup format change. *Merged 2026-12-23 as PR #15 (merge commit `8bb8379`); SDK 59 is next, then the device pass.*

### Pre-release review and store name (2026-12-24)
- **D54. Review and store release prep before SDK 59 and the device pass (2026-12-24, amends the order in D53).** The final whole-codebase review and store release prep move ahead of SDK 59 and the device pass. Both wait for SDK 59, which is due in January. Later SDK 59 and device-pass fixes get their own diff review. The device pass still happens before store submission. An EAS build replaces Expo Go (D11), so an Expo Go update no longer locks the phone out once that build is installed.
- **D55. iOS first, iPhone only (2026-12-24).** Android comes later. The first release is iPhone-only (`ios.supportsTablet: false`). iPad comes later, once layouts are designed for landscape and resizing.
- **D56. Store name Grail Pages (2026-12-24, settles the name part of D13).** Store description tagline: "Build your dream binder, page by page". App Store subtitle: "Dream binders, page by page". Bundle id `com.khaifunglee.grailpages`, permanent after the first upload. The icon is chosen (D62). Applied to `app.json` in PR #24 (merged 2027-01-01). The user checked the name in the App Store and the trademark registers (plan Task 1 Step 2); this is not a legal clearance.
- **D57. Missing price data keeps stored prices (2026-12-24).** A card answered with no TCGplayer block keeps its stored prices and their dates. `price_checked_at` is still stamped, so the card is asked again after 24h. The stats screen dates old prices.
- **D58. Growth limit and backup pruning (2026-12-24).** All binders together may not grow past 80,000 pockets, so backups stay under 20 MB in normal use. Owned cards also count towards the file and have no cap, so an extreme collection could still exceed it; the app then refuses to write the backup and no data is lost. The newest manual backup is never pruned. After the first import, the app suggests keeping a backup off the phone, once.
- **D59. Mega Hyper Rare is full art and Gold (2026-12-24).** It sorts into the Gold colour group, as in the rarity sort.
- **D60. Incomplete TCGdex answers keep stored prices and flags (2026-12-30).** Fixed off `master` as PR #23 (merge `331ca0f`), before the first build.
- **D61. Two Expo packages (2026-12-30).** `expo-splash-screen` is how SDK 58 sets the splash screen. `expo-dev-client` gives a development build, so an Expo Go update can't lock the phone out (D11).
- **D62. App icon: "grail pocket" (2026-12-30).** Claude drew three options without card art, and the user chose the "grail pocket" one. Sources are in `docs/store/icon/`.
- **D63. Privacy policy and support on GitHub Pages (2026-12-30).** A small public repo, `khaifunglee/grail-pages`. The site is at https://khaifunglee.github.io/grail-pages/ and the privacy policy at https://khaifunglee.github.io/grail-pages/privacy.html. Contact is through GitHub Issues, so no personal email is published. Edit `docs/store/site/` first, then copy to the public repo. The username and repo name must not change, because installed apps link to them.
- **D64. Exported files carry the store name (2026-12-30).** Backups are named `grail-pages-backup-…` and CSVs `grail-pages-…`. Old `pokebinder-backup-` names are still listed, restored and pruned.
- **D65. Card images for internal TestFlight (2026-12-30).** Go ahead with internal TestFlight. Images still load from TCGdex. Before external testers or the App Store, decide whether the tour gets drawn placeholder cards. Decided 2027-01-02: see D66.
- **D66. Keep card art for the first App Store submission (2027-01-02, settles D65).** The app, the tour and the store screenshots keep real card images, shown in a phone frame. Known risk: TCGdex's terms say the images are licensed by The Pokémon Company and give app developers no permission (guidelines 5.2.1, 5.2.2 and 2.3.9), so Apple may reject the app, and a rights holder could have it removed later. Other apps doing the same is not permission. Fallback if rejected: drawn placeholder cards in the tour and less card art in the screenshots.
- **D67. Privacy label stays "Data Not Collected" (2027-01-02, confirms D14).** Apple counts data as collected when the developer or a "third-party partner" can read it for longer than the request needs, and defines partners as vendors "whose code you've added to your app" (https://developer.apple.com/app-store/app-privacy-details/, read 2027-01-02). The developer receives nothing, no installed package declares collected data, and the app uses no TCGdex or Frankfurter code. This is our reading, not Apple's ruling. The privacy policy now says that TCGdex keeps request logs. The label can be changed in App Store Connect without a new build.
- **D68. App Store release before SDK 59 (2027-01-02, amends D53 and D54).** The first release ships on SDK 58. Apple's minimum is Xcode 26 and the iOS 26 SDK (checked 2027-01-02), and build 4 was made with Xcode 27.1. Mirror capture and physical re-sort are tested on real binders with build 4, before submission. SDK 59 follows the release.

### Device test results (2026-11-22, iOS Simulator)
- **Checklist download:** about 1–2 minutes the first time, as expected. **Some prices are missing,** caused by wrong variant flags upstream plus our code trusting them (→ checklist fix (a)).
- **Images:** missing for Delta Reign (`me06`) and 30th Classic Collection (`30th-c`), because TCGdex has no image field for them yet; `30th-c` has no images on its server either (→ placeholder).
- **Binders and collection "didn't survive":** expected. The Simulator has its own separate storage. No data was lost.
- **Checklist rapid taps:** slightly laggy but correct (→ backlog).
- **Pokédex gaps prompt:** works, but is now cut.
- **Merge in four directions, retroactive stacking, picker variant menu:** all work.
- **PNG export:** broken (→ fix).
- **CSV import:** untested, because there were no sample files (→ D6). *Step 4b (2026-12-08)
  tested pkmnbindr and TCGplayer against my real exports.*
- **60fps pass:** blocked on test data (→ D17).
- **Prices:** within about ±$5 of tcgplayer.com.
- **Mirror capture and physical re-sort:** not tested this round.

---

## Roadmap (in order, 2026-11-22; steps 8 to 10 updated 2026-12-24)

Each step gets its own plan → approval → tested commits.

1. **Cleanup + quick fixes** (D20): remove merged pockets and custom images, the gaps prompt, and
   the TCGdex migration. Exclude TCG Pocket sets. Fix PNG export.
2. **Catalogue onboarding** (D18): GraphQL bulk sync with progress and offline retry, an
   `illustrator` column, the variant fix (checklist fix (a)), and missing-image placeholders.
3. **Local backup / restore.**
4. Split into two PRs on 2026-12-03:
   1. **4a. Quantity rework** (D22, D23). Its own spec, plan and PR; merged as PR #4 (2026-12-06). The planned first task
      "run the startup data repair before the pre-update backup" was dropped (2026-12-04):
      `parseBackup` upgrades old data before validating it, so a v6 backup can't fail on counts.
   2. **4b. CSV import adapters** (D6): Collectr → TCGplayer → pkmnbindr, against my real
      exports, built on the 4a model. **I need to provide the three export files by then.**
      *2026-12-10: implemented, pending review (whole-branch review, security audit,
      Simulator check, PR). pkmnbindr and TCGplayer are locked against my real exports;
      Collectr is best-effort (D6).*

   Logged 2026-11-30 from the step 3 Simulator check, now removed by 4a's redesign rather
   than patched: stacking past 999 does nothing; unstacking a large stack adds hundreds of
   pockets; import with stacking on records different variants under the first row's
   variant.
5. **Template binders:** binder kind plus scope in the data model. Set (complete / master) →
   Pokédex → artist. Black-and-white missing pockets, auto-fill from `collection`,
   and the "put new card here" list. *Built 2026-12-11 on `feat/step5-template-binders`
   (D24–D29); merged as PR #6 (2026-12-14).*
6. **Stats / prices for templates** (D19), labelled as estimates. *Built 2026-12-15 on
   `feat/step6-template-stats` (D30–D33); merged as PR #7 (2026-12-15).*
7. **Collection binders:** split colour into energy type and colour gradient, then preview → Apply
   with the per-page card-move animation. Also page deletion (D4), rarity (D9) and stale plans (D10).
   *Built 2026-12-17 on `feat/step7-collection-binders` (D34–D43); merged as PR #8 (2026-12-17).*
8. **Backlog sweep + device test pass** (D44): 8a fixes (*merged as PR #9*), 8b quick improvements (*merged as PR #10*), 8c
   collection-binder prices (*PR #11*), 8d flexible templates (*PR #12*; all merged 2026-12-21), 8e onboarding tour (D50; *merged as PR #13, 2026-12-22*), 8f search fixes and template move animation (*merged as PR #14, 2026-12-22*), the SDK 58 upgrade (D53; *merged as PR #15, 2026-12-23*). The device pass moved to step 10 (D54).
9. **Pre-release review and store release prep** (D54, 2026-12-24). The whole-codebase review (threat
   model, security audit, three code reviews) found 1 Critical and 9 Important findings. Fixes *merged as PR #16 (2026-12-29)* after the Simulator pass and fix-diff review (2026-12-27).
   The whole-codebase test pass is *merged as PR #22 (2026-12-30)*.
   Release prep is merged as PR #24 (2027-01-01; plan [`docs/superpowers/plans/2026-12-30-release-prep.md`]; D56, D60–D65). Build 4 is on TestFlight with phone checks passed. Both were decided on 2027-01-02: card art stays (D66) and the App Privacy label stays "Data Not Collected" (D67). The README and screenshots are done (2027-01-02, commit `6949da5`). Doc drift is still to do.
10. **Store listing, real-binder checks, App Store submission, then SDK 59** (D68, D53, D54). Next: the store listing, and mirror capture and physical re-sort on my two real binders with build 4 (D1). Then the App Store submission. SDK 59 follows the release. Still to do: the 60fps pass using a synthetic 3,000-row import (D17) and portfolio assets (D16).

## Open items
- Store name is settled as Grail Pages (D56). The icon is chosen (D62). The user checked the name in the App Store and the trademark registers (D56); this is not a legal clearance.
- ~~Real export files from Collectr, TCGplayer and pkmnbindr (D6)~~ *TCGplayer and pkmnbindr received 2026-12-08. Collectr needs Pro, so it stays unverified (backlog #17).*
- A low-end Android device for profiling (D17).

## Backlog (ranked, not to be built yet)
1. **Camera card scanner.** Read the printed set number (e.g. "075/139") with on-device text
   recognition, not full image recognition. Needs the EAS dev build (D11). Phase 3 in CLAUDE.md.
2. ~~**"Master set by Pokémon" template scope**, e.g. all Pikachu cards. Built on TCGdex `dexId`,
   which already lists every Pokémon on multi-Pokémon cards such as TAG TEAMs.
   *2026-12-17: re-raised as a step 5 follow-up, to revisit after step 7. It's for master
   setters of one Pokémon, and a filter on `dex_ids` should cover it.*~~
   *Done 2026-12-19, 8d (D47, D51).*
3. **Want list for collection binders, with prices.** Cards I'm hunting, shown as a priced
   list and as black-and-white placeholders where they'd sort into the binder. Reuses the
   template greyscale pockets and the price fetch.
4. **Merged pockets + custom images** (cut 2026-11-22; restore from the commit recorded under D20).
5. **Checklist rapid-tap lag**, a small fix. *2026-12-06: the step 4a flicker fix (overrides clear
   only with no write pending) may cover it; confirm in the step 8 device pass.*
6. Shareable web links. The most demo-able, but they need a backend (Phase 2).
7. Cloud sync and accounts. The prerequisite for anything multi-device (Phase 2).
8. AI binder and theme recommendations (Phase 2).
9. *Food for thought:* **cameo cards** (a Pokémon appearing on a card labelled as another).
   No data source has this, so it would need a hand-curated list.
10. **A source for missing card images** (added 2026-11-23). About 8% of cards (1,763) have
    no TCGdex image and show the name/number placeholder. Checked 2026-11-23: the
    pokemontcg.io image CDN still serves older sets TCGdex lacks (e.g. `sm35` Shining
    Legends, `sm75` Dragon Majesty, `swsh45sv` Shiny Vault, `swsh12pt5gg`, `ecard2`) but
    returns 404 for the Mega era (`me2pt5`, `me3`, `me6` Delta Reign), and its API returned
    502. A fallback would need a TCGdex → pokemontcg.io set/number map
    (`sm3.5` → `sm35`, `swsh4.5sv` → `swsh45sv`, …). Recent sets still need another source.
11. **Variant menu: show in-use manual variants as greyed, not removable** (alternative to
    today's "Remove" that explains it's in use). E.g. "Reverse Holo (added by you, in use)".
12. ~~**Is quantity worth recording as data?**~~ *Settled 2026-12-03: no. See D22 and D23,
    built as roadmap step 4a.*
13. **Revisit where unstacked variants go** (added 2026-12-06). Today (D23): stacking on keeps
    the card's front-most pocket, and stacking off puts the other variants in the next empty
    pockets after it, which can scatter them across later pages or add pages at the end. The
    user expects to change this to something more logical later (e.g. keep variants
    adjacent, or shift later cards along).
14. **Per-pocket stacked variants** (added 2026-12-06). Today a stack pocket's "+" badges show
    every variant you own of the card, even one never placed in this binder (Q17). Alternative:
    the pocket remembers which variants were stacked into it, like a real sleeve. Needs a new
    table, a migration, a backup entry and tests.
15. **"Unlimited" naming in WotC-era sets** (added 2026-12-06). TCGdex calls the unlimited print
    "normal"/"holofoil", so in sets with 1st editions the base print shows no "Unlimited" label.
    Label the base print "Unlimited" where the card also has a 1st edition variant.
16. **Sorting huge collection binders** (added 2026-12-06). After importing 3,000 cards into one
    binder, choosing a sort made the app misbehave, probably from the sort taking too long. Step 7
    (preview → Apply, re-sort computed off-thread) should cover it; test with the 3,000-card
    fixture, and step 8's 60fps pass with the synthetic import.
    *2026-12-17: step 7 builds the plan after the preview's first paint (still on the JS thread)
    and applies it in one synchronous transaction. Re-test is Simulator check S8.*
    *2026-12-17, Simulator: the freeze after Apply was the binder screen's live query re-running
    once per changed pocket (SQLite sends one change event per row). Fixed with `useWatchedQuery`
    (bursts become one re-run); re-check S8.*
17. **A dedicated Collectr adapter** (added 2026-12-08). The current one is a best-effort guess
    from documented columns. It needs a real Collectr export (Collectr Pro) to lock it.
18. **TCGplayer `.txt` mass-entry format** (added 2026-12-08). Only the app's CSV export is
    read today; the plain-text list format is not.
19. ~~**Name check for number matches in every set** (added 2026-12-10). Import checks that the
    card name agrees only in the reprint sets (`30th-c`, `cel25cc`). Elsewhere a wrong number
    in the file imports the wrong card silently; make a name mismatch a preview warning.~~
    Done in step 4b, 2026-12-10: a number match whose name disagrees (lenient `namesAgree`)
    becomes a "Won't be imported" problem.
20. **Import off the JS thread, with a virtualised preview** (added 2026-12-10). Parsing and
    matching run on the JS thread, the 20,000-row cap is checked only after a full parse, and
    the preview renders every row without a FlatList. Step 8's 60fps pass should cover these.
21. ~~**Import hardening leftovers** (added 2026-12-10, step 4b security review, all Low):
    trust the on-disk size over the picker's reported size for the 5 MB cap; delete the
    cached CSV copy after import; strip zero-width characters (U+200B, U+2060, U+FEFF) from
    shown text; add a byte-size limit to backup restore.~~
    *Done 2026-12-18, 8a (on-disk size, cached copy deleted, zero-width stripped, restore cap kept at 20 MB).*
22. ~~**Snapshot script picks the first DB it finds** (added 2026-12-10).
    `scripts/import-catalogue-snapshot.sh` uses `find | head`; pass the Simulator path
    explicitly or fail when more than one DB matches.~~
    *Done 2026-12-18, 8a.*
23. **Retest the post-Simulator import fixes** (added 2026-12-10). The name check and the
    "with 0 copies" skip label landed after the step 4b Simulator check. Rerun checks 3–7 on the
    Simulator with the corrected files in `.superpowers/sim-fixtures-2026-12-10/` (gitignored):
    Toedscool replaces the wrong "Pikachu", Charizard/Gym Heroes #2 should be in "Won't be
    imported", and the quantity-0 rows should read "with 0 copies".
24. ~~**Validator ties template columns to template binders** (added 2026-12-13, step 5 final
    review L2/M2-2). `dex_number` and `seen_card_id` are checked per slot but not against the
    binder's kind and scope. Inert today; build a page → binder kind/scope map in
    `checkReferences`.~~
    *Done 2026-12-18, 8a.*
25. ~~**`assertCollectionBinder` in collection-only services** (added 2026-12-13, L3). Binder kind
    is enforced only by UI routing; `applyImport`, `autoOrganize`, `computeMovePlan`,
    `duplicateBinder`, `addPages`, mirror and stacking accept template ids.
    *2026-12-17: step 7 added `assertCollectionBinder` (`src/db/binderGuards.ts`) to organize
    plans and apply (so `autoOrganize` and `computeMovePlan`), `addPages` and the page tools.
    The rest stays open.*~~
    *Done 2026-12-18, 8a (import, duplicate, mirror placement, stacking).*
26. ~~**Restore order applies the shown plan** (added 2026-12-13, L4/M9-2). Apply recomputes the
    plan; pass a fingerprint of the shown plan and refuse if it changed.~~
    *Done 2026-12-18, 8a (fingerprint-guarded `applyTemplateRestore`).*
27. ~~**Validate chase and toggle targets** (added 2026-12-13, L5/M9-3). `setChaseCard` and the
    pocket toggle don't check that the card belongs to the pocket or its species.~~
    Done 2026-12-14 on `chore/pre-step6-cleanup`.
28. ~~**Setup section grouping into a tested lib helper** (added 2026-12-13, M12-2). The set
    sections on the template setup screen are built inline in the screen.~~
    *Done 2026-12-18, 8a (`buildSetupSections`).*
29. ~~**Shared pager component for the two binder screens** (added 2026-12-13, M13-7).
    `BinderScreen` and `TemplateBinderView` each carry their own pager and page-turn code.~~
    *Done 2026-12-18, 8a (`BinderPager`).*
30. ~~**MoveList shows `UserFacingError` text** (added 2026-12-13, M9-1). It shows the generic
    message where the service's readable reason (e.g. "Put away your new cards first.") fits.~~
    Done 2026-12-14 on `chore/pre-step6-cleanup`.
31. ~~**Test that template restore apply refuses while cards are pending** (added 2026-12-13,
    M9-4). Only the plan read is tested today.~~
    Done 2026-12-14 on `chore/pre-step6-cleanup`.
32. **Longer price cache for big template binders** (added 2026-12-15, step 6). The first stats
    open of a ~1,700-card artist binder downloads for about 1–2 minutes (D30). If the step 8 device
    pass finds it too slow, keep prices 7 days for binders with more than ~300 missing cards.
33. ~~**Tests for the template stats hook** (added 2026-12-15, step 6 reviews). `useTemplateStats`
    (cancel, coalesced reloads, the final reload, the failure line) has no unit tests; the
    Simulator check covers it today.~~
    *Done 2026-12-18, 8a (`createPriceRefreshRunner` tests).*
34. ~~**Step 6 low-risk leftovers** (added 2026-12-15, reviews): an exchange-rate response with no
    rates passes validation and marks the cache fresh for a day; leaving and reopening stats
    mid-download can fetch one batch (≤ 12 cards) twice; a template with nothing in scope reads
    "0 / 0 pockets"; the Stats route shows a blank view for a missing binder.~~
    *Done 2026-12-18, 8a.*
35. ~~**Start colour work lazily** (added 2026-12-17, step 7 review). The queue downloads a small
    image for every collection-binder card at app start (about 3,000 for "4b test", 60–120 MB),
    even on cellular and even if Colour is never used. Start a binder's colour work when its Colour
    preview first opens, and consider reusing expo-image's disk cache. Step 8.~~
    *Done 2026-12-18, 8a (D49).*
36. ~~**Duplicate very large binders** (added 2026-12-17, pre-existing). `createBinder` and
    `duplicateBinder` insert every pocket in one statement, so a binder above about 4,095 pockets
    hits SQLite's bound-parameter limit; `BinderListScreen` calls `duplicateBinder` with no catch,
    so the failure is silent. Insert per page (like `appendPagesForSlotsSync`) and show an alert.~~
    *Done 2026-12-18, 8a.*
37. ~~**Binder list menus → bottom sheet** (added 2026-12-17, pre-existing). The collection actions
    menu (7 buttons), the strategy picker (6) and the template menu (5) are Alerts, so Android
    can't reach the later options. Convert all three to `OptionSheet` before the Android pass.~~
    *Done 2026-12-18, 8a (all >3-button alerts).*
38. **Card-move animation on huge binders** (added 2026-12-17, step 7 Simulator). After applying a
    sort to the 3,000-card binder the slide-out and fade-in are laggy and hard to see, likely because
    the binder's re-render lands during the animation. Profile in step 8's 60fps pass; options: start
    the animation after the refreshed page renders, or defer the re-render until `onDone`.
39. **Star / wishlist in the catalogue** (added 2026-12-18; replaces #3's want list for now). A
    star on cards in the picker and checklists, shown as a wishlist.
40. **Catalogue image speed and missing set images** (added 2026-12-18). Images can load slowly in
    the picker and checklists, and some sets show no images (e.g. Pitch Black, MEP promos). Revisit
    the image source with #10 and #15.
41. **Cameo cards data** stays backlog (#9); 8d's hand-added cards cover it manually.
42. ~~**Apostrophe-insensitive search** (added 2026-12-19). A typed straight apostrophe doesn't match
    the curly ’ in about 63 catalogue names (e.g. "Bill’s Analysis"); fold ’ to ' in both the JS
    and SQL folds.~~ *Done 2026-12-22, 8f (`fce0441`). Mirror capture search also folds now (`19e973a`).*
43. ~~**Card-move animation after a template sort** (added 2026-12-19, 8d). The animation shows missing
    cards in colour, not greyscale.~~ *Done 2026-12-22, 8f (`3ff1f8f`).*
44. **Template owned/total on home rows** (added 2026-12-21). Show "45 / 120 cards" on
    template rows. Deferred because it needs the same per-template work as opening Stats: out-of-scope
    and hand-added exclusion, and the Pokédex species index matching cards by name. If picked up,
    compute it in the background after the list shows and cache it, invalidated on collection or
    catalogue change.
45. ~~**Dotted set ids in search** (added 2026-12-21). `sv3.5` doesn't find `sv03.5`,
    because `parseSearchQuery`'s NUMBER_TOKEN has no `.`, so dotted set ids aren't matched as ids.
    Needs a small parser change.~~ *Done 2026-12-22, 8f (`ad7819b`).*
46. **8c owned list redraws every row on each price tick** (added 2026-12-21). Each
    progress tick (~2s) redraws all rows. It wasn't noticeable on the Simulator. Fix with `React.memo`
    on `OwnedRowView` only if the device pass shows it.
47. **Add variant from the add-card picker** (added 2026-12-21, from 8e brainstorming). Today the
    picker's long-press only chooses between a card's existing variants (2+ needed); adding a variant
    TCGdex doesn't list (e.g. Unlimited, Unlimited Holo) is only on the checklist row's long-press.
    Idea: add "Add variant…" to the picker's sheet, reusing `useVariantMenu`'s add sheet, then place
    the card with the new variant where the binder stores variants. Considered for 8e and deferred.
48. **Move off `expo-file-system/legacy` before SDK 60** (added 2026-12-22, SDK 58 upgrade). It
    still ships in SDK 58, is deprecated in 59 and is due for removal in 60. Do it after the SDK 59
    bump.
49. **Fix the 41 React Compiler lint warnings** (added 2026-12-22). `eslint-config-expo` 56 added
    `react-hooks` `immutability`, `purity`, `refs` and `set-state-in-effect`, which report 41
    problems in working code. They are set to `warn` in `eslint.config.js`; fix them, then restore
    the default severity.
50. **Template drag swaps by slot id only** (added 2026-12-24, review). `swapTemplatePockets` finds the
    two pockets by slot id, so a binder that changes mid-drag can move the wrong card. No card is lost.
    Re-check the card and variant at drop, as `swapSlotContents` now does.
51. **"Try again" reruns startup** (added 2026-12-24, review). The error screen's Try again reruns
    startup, so a background sync could run twice at once. Untested.
52. **Unused code** (added 2026-12-24, review): `planFromSequence`, unused helpers in `binder/layout.ts`,
    `RARITY_BUCKET_COUNT`, `getBinderDetail` (`src/db/binders.ts`) and `pooledFetch` (`src/lib/tcgdex/api.ts`; the last two added 2026-12-29). Remove them.
53. **Duplicated helpers** (added 2026-12-24, review). Merge the five "undated sets last" comparisons and
    the `sameContents` copies into one helper each.
54. **Synchronous catalogue reads** (added 2026-12-24, review). `listArtists` and `loadSpeciesIndex` are
    synchronous, and each pocket tick reads the whole binder. Measure on the device pass before changing.
55. **Master-set pockets from before a top-up** (added 2026-12-24, review). A master set template made
    before its set's variant top-up keeps dead "normal" pockets.
56. **Mirror capture on small phones** (added 2026-12-24, review). The keyboard hides the results on
    small phones.
57. **iPad layouts** (added 2026-12-24, D55). Layouts for landscape and resizing. Until then the app is
    iPhone-only.
58. **Android-only items** (added 2026-12-24, review): hardware back leaves the whole template wizard;
    a greyscale layer below Android 10; `allowBackup`; `SYSTEM_ALERT_WINDOW`.
59. **Restore keeps settings the file doesn't have** (added 2026-12-29, test pass). Restoring a backup never resets a setting that is missing from the file, so the device's current value stays. Decide whether that is wanted.

### Deferred minors (low risk, from reviews)

From roadmap step 1 (both settled 2026-11-23: undated sets now sort **last** in
master-set; `planFromSequence` can't run out of room because callers always add pages
first, so no guard):
- ~~Older services use `db.transaction(async …)`, which drizzle's expo-sqlite driver commits
  before the awaited queries run, so their multi-step writes aren't atomic: `binders`,
  `organize`, `slots`, `collectionService`, `importService`, `stackingService`
  (`ratesService` writes rates in one atomic transaction, fixed in step 6). Found in the step 2 review; step 2's own write paths are fixed.
  *Step 7 made `organize` and `binders` synchronous.*~~ *Closed 2026-12-18 (8a): none left;
  rollback tests in `atomicWrites.test.ts`.*

From roadmap step 2 (2026-11-23):
- "Price keys beat bare-normal flags" applies to any card, not only placeholder-flag sets.
- Cards cached before migration 0005 whose set never re-synced lose REST-derived
  variants on a manual add (moot once onboarding has run).
- No named `me06-001` test in `mergeVariants`.
- ~~No response-size cap before `res.json()`~~ *Done 2026-12-18 (8a): 2 MB cap.*
- ~~Upstream GraphQL error text is logged untruncated.~~ *Done 2026-12-18 (8a): 200 chars.*
- In-use variants read/write can still race against the older async services above.

From roadmap step 3 (2026-11-26 to 2026-11-30):
- ~~Repair message plurals read "1 pockets … were split".~~ Fixed 2026-12-02.
- ~~A failed restore shows the generic text even when the pre-restore backup's self-check
  gave a readable reason.~~ *Done 2026-12-18 (8a).*
- ~~Raw error text still reaches the screen in the checklist (variant and re-sync errors)
  and the PNG export.~~ *Checked 2026-12-14: already fixed; both show fixed text and log only
  the error class (the checklist shows `UserFacingError` text only).*
- ~~The startup repair has no upper bound for absurd pre-cap quantities (about 1e8 copies
  would build that many pockets in one transaction).
- ~~Pages with fewer pockets than their layout are accepted on restore.~~ *Done 2026-12-18 (8a).*
- Restore and parsing run on the JS thread (a few seconds near the 20 MB cap).
- Set names shown after a restore come from the file when the set isn't on the device
  (cleaned and cut to 40 characters).
- Hermes deep-nesting behaviour of `JSON.parse` not yet checked on a device.

---

## Features built (M0–M5, before the 2026-11-22 review)

Kept for reference. The verdicts above decide what survives.

| Area | Feature |
|---|---|
| Binders | Create, rename, duplicate, delete. Layouts 2x2 / 3x3 / 3x4 / 4x4. Add pages |
| Adding cards | 3-tap picker (pocket → set → card), name search, long-press variant menu |
| Moving cards | Long-press drag & drop with haptics and edge auto-flip, tap-to-place fallback, Skia page-turn |
| Variant stacking | Per-binder toggle. Retroactively stacks or unstacks existing duplicates |
| Auto-organize | One tap. Master-set / colour / Pokédex (gaps or no gaps) / rarity / custom. Shuffle animation acts as the loading state |
| Checklists | Per-set, variant-level rows, rapid multi-tap toggles, quantity steppers (a spares chip since step 4a), prices |
| CSV import | TCGplayer, pkmnbindr, Collectr (the last two are unverified), preview with per-line problems |
| Merged pockets | Rectangular merges in four directions, custom pocket images |
| Stats | Completion %, missing cards, cost-to-complete in a chosen currency (24h price + FX refresh) |
| Polish | Sleeve slide-in on placement, PNG export of a page |
| Mirror mode | Pocket-by-pocket capture of a physical binder, with skip and clear |
| Physical re-sort | Minimal human-followable move list (shifts, swaps, rings). "Done" updates the app binder |
| Data source | TCGdex (keyless). One-time migration from pokemontcg.io |
