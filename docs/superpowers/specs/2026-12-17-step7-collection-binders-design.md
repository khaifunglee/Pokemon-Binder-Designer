# Step 7: Collection binders: design

Date: 2026-12-17. Branch: `feat/step7-collection-binders`. Roadmap step 7 in `docs/idea.md`.
Decisions in this design get numbers D34+ when they're recorded in `docs/idea.md`.

## 1. Intent

The reference user keeps a physical personal-collection binder sorted by **colour** and re-sorts
it every few months. The app's "Colour" sort today orders by energy type, so it can't reproduce
that binder. Organize also runs straight away behind a generic shuffle, with no chance to look
first. Step 7 makes collection binders match how the user actually organizes:

- a real colour sort that follows the user's own way of judging a card's colour;
- "Energy type" as its own sort (today's "Colour" behaviour, renamed);
- a re-sort the user can preview, adjust (group order) and then apply in 2 taps;
- page tools (delete, move);
- a fixed rarity order and a warning when a physical move list is out of date.

**Success:** the user's real colour-sorted binder can be reproduced with a handful of per-card
fixes. A 3,000-card binder previews and applies without the app misbehaving (backlog #16).

## 2. Goals, non-goals, anti-goals

**Goals:** see the scope in §5.

**Non-goals (step 7):**
- Template binders: nothing in this step applies to them. Page tools, the preview and the colour
  sort are for collection binders only.
- A "Re-sort my real binder" button in the preview. The physical move list stays where it is
  (binder list menu → "Physical re-sort…").
- A drag-to-reorder page overview. "Move page" is a position picker.
- The shared pager component (backlog #29), unless the preview turns out to need it.
- Image recognition of the Pokémon itself. Colour comes from pixel statistics plus card data.
- A worklet or background-thread colour engine (option B). It's the fallback if step 8 finds
  option A too slow.

**Anti-goals (a failure even if it works):**
- The UI waits on the network. Colour work never blocks a sort. Cards still pending go into a
  visible "Not sorted yet" group.
- A colour sort that is just Energy type again. The spike's first version sampled the whole card
  and repeated the energy-type frame colour. Art cards must be judged by their artwork.
- Card-move animation cost that grows with binder size (at most the visible page's 16 cards).
- Losing user data: page deletion never touches `collection`. Colour fixes and group order are
  backed up.

## 3. Constraints

- Expo Go, SDK 54. No new native dependencies. `@shopify/react-native-skia` 2.2.12 is already
  installed and decodes images.
- The expo-sqlite driver runs **synchronously on the JS thread**. Reanimated animations run on
  the UI thread and keep playing while the JS thread is busy.
- CLAUDE.md rules: offline-first; `sort_strategy`, `visual_theme` and `kind` stay independent;
  every migration gets an `upgrades.ts` entry; new user data goes into the backup export and the
  validator.
- Ask before adding any dependency. None is planned.

## 4. Approaches considered

**Colour detection**
- **A. Skia on the JS thread, in small batches (chosen).** Download the small image, decode it
  with Skia, read the pixels, and classify them with a pure function in `src/lib/`. Runs a few
  cards at a time with yields between batches. Works in Expo Go today. Cost: it shares the JS
  thread, so scrolling may hitch slightly during a batch. Animations are unaffected.
- **B. Skia on a worklet runtime (fallback).** Truly off the JS thread, but whether Skia image
  decoding works on a custom worklet runtime in Expo Go SDK 54 is unproven. The user's call:
  keep B as the alternative if A feels too slow in step 8.
- Rejected: native colour libraries (no Expo Go, new dependency), any server (out of scope), and
  TCGdex (it has no colour data).

**Storage (chosen):** a `card_colours` table for computed readings (not backed up, because it
can be recomputed), `cards.colour_override` for the user's fixes (backed up, following the
`manual_variants` pattern), and `binders.group_order` (backed up). The stored value `colour` is
renamed to `energy-type`, and `colour-gradient` is added. CLAUDE.md already uses those names, and
a label-only rename would leave `colour` meaning energy type next to a real colour sort.

**Running the sort:** the sort is computed while the preview is open (milliseconds for 3,000
cards). Apply writes the previewed plan in one synchronous transaction while the card-move
animation plays on the UI thread. A background worker adds complexity for no gain.

## 5. Scope

1. Sort rename + the new colour-gradient sort (§6, §7).
2. Background colour work with progress (§8).
3. Per-card colour fixes (§9).
4. Preview → Apply with group reordering and the card-move animation (§10).
5. Page tools: delete (D4) and move (§11).
6. Rarity ladder fix (D9) (§12).
7. Stale move-list warning (D10), with Done applying the plan the user followed (§13).
8. Fold-ins (§14): backlog #25 in the services step 7 touches; atomic transactions in
   `src/db/organize.ts` and `src/db/binders.ts`; the backlog #16 re-test.

## 6. Sorts and labels

| Stored value | Label | Behaviour |
|---|---|---|
| `energy-type` (was `colour`) | Energy type | Unchanged from today's "Colour": energy type order, Trainers then Energy last, a page break between groups |
| `colour-gradient` (new) | Colour | §7 |
| `rarity` | Rarity | Buckets, now with the D9 ladder (§12) |
| `pokedex` | Pokédex | Unchanged |
| `master-set` | Master set | Unchanged |
| `custom` | — | Unchanged (never re-sorts) |

Menu order in "Organize by": Energy type, Colour, Rarity, Pokédex, Master set. The physical
re-sort menu uses the same list, from `strategyLabels.ts`.

## 7. Colour-gradient sort

### 7.1 Groups, in default binder order

Red, Brown, Gold, Yellow, Green, Blue, Purple, Pink, Light, White, Grey, Black, Trainer, then
**No image** and **Not sorted yet** last. There is no Orange group (user decision): bright orange
is filed under Red and muted orange under Brown.

Each group starts on a fresh page, like Energy type does today. "No image" and "Not sorted yet"
always stay last and can't be reordered.

### 7.2 Energy type → colour group (user's table)

| Energy | Group | Energy | Group |
|---|---|---|---|
| Grass | Green | Fighting | Brown |
| Fire | Red | Darkness | Black |
| Water | Blue | Metal | Grey |
| Lightning | Yellow | Fairy | Pink |
| Psychic | Purple | Dragon | Gold |
| Colorless | White | | |

A Pokémon's energy type is its first entry in `types`.

### 7.3 Rules, in order (first match wins)

1. **Colour fix:** `cards.colour_override` set → that group.
2. **Trainer:** a Trainer card whose rarity isn't a full-art rarity → Trainer. The full-art
   rarities are Ultra Rare, Illustration Rare, Special Illustration Rare, Hyper Rare, Secret Rare,
   Full Art Trainer and Shiny Ultra Rare, matched case-insensitively. *(My call: Special Energy →
   Trainer.)*
3. **Energy cards:** a basic Energy (`types` non-empty) → its type's group.
4. **Frame cards:** rarity Common, Uncommon, Rare, Holo Rare or Rare Holo (case-insensitive) →
   energy type group. User: "for common/uncommons I'd just look purely at the energy type",
   extended to plain rares, which have the same frame. Other rarities go to the art rules, which
   is what puts the Paldean Fates shiny rares in White.
5. **Gold cards:** rarity Hyper Rare → Gold.
6. **Art cards** (everything else, Promos included), read from the artwork window:
   - no image → **No image**; not measured yet → **Not sorted yet**;
   - mostly colourless (achromatic pixels ≥ 55% of the window):
     - if it's bright (White tone) and a **pastel rainbow** → **Light**;
     - otherwise White / Grey / Black **by mean lightness**;
   - otherwise the strongest colour family, if it holds ≥ 45% of the colourful pixels → that
     group (an Orange winner files as Red);
   - otherwise, if pale (mean lightness ≥ 0.70) → **Light**;
   - otherwise → the energy type group (user: "group it based on the energy type instead").

Rules 1–5 need no image, so those cards get their group instantly. Images are needed only for
art cards and for the order inside each group (§7.5).

### 7.4 The pixel reading (spike-tuned starting values)

Pure function in `src/lib/colour/` (no React or Skia imports). Input: RGBA pixels at the image's
native size plus its width and height. The function box-downscales to 80×112 itself, so results
don't depend on the decoder's scaling.

| Parameter | Value | Meaning |
|---|---|---|
| Artwork window | x 8–92%, y 11–53% | The art box of a standard card. On full-art cards it's still artwork |
| Dark pixel | HSV value < 0.30 | Counts as Black (night skies, shadows) |
| Achromatic pixel | saturation < 0.28, or saturation × value < 0.18 | White if HLS lightness > 0.78, Black if < 0.28, else Grey |
| Hue families (degrees) | Red ≥ 340 or < 15; Orange 15–45; Yellow 45–70; Green 70–165; Blue 165–255; Purple 255–290; Pink 290–340 | Orange is Brown if value < 0.60 or saturation < 0.55 |
| Colourless card | achromatic share ≥ 0.55 | Tone by mean lightness: White ≥ 0.68, Grey ≥ 0.42, else Black |
| Pastel rainbow | among pixels with value ≥ 0.5 and saturation ≥ 0.10: ≥ 3 families each tinting ≥ 6% of the window, and tints covering ≥ 50% of it | Sylveon ex: 64–73% coverage. Shiny-foil sheen: about 35% |
| Dominant colour | top family ≥ 0.45 of colourful pixels | |
| Light | mean lightness ≥ 0.70 | When no colour dominates |

These values came from 140 real cards (spike, §15). The builder may tune them, but the fixture
test (§15) is the gate.

**Worth trying during tuning:** weight the centre of the artwork window more heavily, since the
Pokémon is often there. Keep it only if it improves the fixture set without breaking any
verdict.

### 7.5 Order inside a group (the "gradient")

Order by the reading's hue, then by lightness from light to dark. Cards without a reading (frame
cards not measured yet, or no image) go after measured cards in their group, in master-set order.
Equal readings tie-break with master-set order, so the sort stays deterministic. The physical
move list relies on that.

## 8. Background colour work

- **Which cards:** cards in any collection binder's pockets whose `card_colours` row is missing,
  or whose stored `image_uri` or algorithm version differs from the current one. Never the whole
  catalogue.
- **When:** a few seconds after app start, after an import or a placement adds new cards, and
  when a preview opens with cards pending. One queue runs at a time.
- **How:** about 10 cards per batch, with a yield to the event loop between cards and between
  batches. Per card: fetch the small image (`image_small_uri`), decode with Skia, read the
  pixels, call the pure classifier, then upsert `card_colours`.
- **Offline or errors:** a failed download leaves the card pending and the queue retries on the
  next trigger. It never shows an error alert. A card with no `image_small_uri` is stored as
  no-image. Log `errorSummary(e)` only.
- **Progress:** "Working out colours for N cards…" in the preview (when relevant), and as a slim
  line on the binder screen while the queue runs. No line when nothing is pending.
- **Versioning:** `ALGORITHM_VERSION` is a constant in `src/lib/colour/`. Changing the rules
  bumps it, and readings recompute in the background.

## 9. Per-card colour fixes

- Tap a filled pocket in a collection binder → the existing pocket menu gains "Colour group: Blue
  (auto)…" → pick Auto or any group from §7.1, except No image and Not sorted yet. *(My call,
  from the builder check: long-press already starts drag & drop, so the fix lives in the tap
  menu next to Move / Clear pocket.)*
- Stored in `cards.colour_override` (null = auto). It applies to the card in every binder, across
  all its variants and future re-sorts.
- It doesn't change the binder or its `updated_at`. It takes effect at the next sort.
- Backed up like `manual_variants`. Catalogue re-syncs must never overwrite it.

## 10. Preview → Apply

**Tap 1:** the sort button. Today a tap re-runs the binder's current strategy and a long-press
picks one. In step 7, both open "Organize by" for a strategy, then the **preview screen**.
*(My call: a preview always comes first, so the one-tap re-run goes away. It keeps the 2-tap bar:
pick a sort, then Apply.)*

**The preview screen** (a new route):
- **Header:** Cancel, "Preview: Colour".
- **Group strip:** for grouped sorts only (Colour, Energy type, Rarity). Chips in the current
  group order. Long-press a chip and drag it to reorder, and the overview rebuilds. Saved to
  `binders.group_order[strategy]` **on Apply** (not on Cancel).
- **Overview:** a virtualised grid of small "after" pages under group headings ("Red · 3
  pages"), three pages per row. Tap a page to open it full size, with a **Before / After**
  toggle; moved cards are outlined in After. Swipe for neighbouring pages.
- **Summary line:** "286 cards move · adds 2 pages". Add "Working out colours for 40 cards…"
  when colour work is pending.
- **Snapshot, not live** *(my call, from the builder check)*: the preview sorts once when it
  opens, and again after each group reorder. New colour readings don't move cards while the user
  is looking. When readings arrive, the summary line offers "Colours updated · Refresh". Apply
  always writes exactly the plan on screen.
- **Apply** (tap 2).

**Apply:**
- Writes the previewed plan (pages to add + changed pockets + `sort_strategy` + `group_order` +
  `updated_at`) in **one synchronous transaction**.
- If the binder's pocket contents changed since the preview was built (the §13 fingerprint), it
  rebuilds the preview instead and says so ("This binder changed. Here's the updated preview.").
- The preview closes back to the binder page the user was on. That page's cards (at most 16)
  animate from their old pockets to their new ones. Cards leaving the page slide out, and cards
  arriving fade in. Other pages just update. This replaces `ShuffleOverlay`, which is deleted.
- The page-growth confirmation ("This layout needs N new pages") moves into the preview's
  summary line. Apply is the confirmation.
- **Cancel** changes nothing.

**Physical move list:** `computeMovePlan` uses the same `buildSequence`, including the binder's
saved `group_order`. Pending colour cards land in "Not sorted yet" there too.

## 11. Page tools (collection binders only)

- Tap the "Page 4 / 12" label → a menu with Move page…, Delete page… and Cancel.
- **Move page…** → "Move page 4 to position: [ n ] of 12" (number entry, validated 1…count).
  The page's pockets travel with it. Pages renumber. Touches `updated_at`.
- **Delete page…:**
  - Empty page → deleted straight away.
  - Page with cards → "Page 4 holds 9 cards. They'll be removed from this binder but stay in
    your collection." with Delete / Cancel.
  - The last remaining page can't be deleted (menu item disabled, and the service refuses too).
  - `collection` is never touched. Later pages renumber. Touches `updated_at`.
- No Undo (user agreed: deleting a page with cards already confirms, and a moved page can be
  moved back).
- Pure renumbering logic in `src/lib/binder/`, and services in `src/db/` (atomic, with
  `assertCollectionBinder`).
- The menu isn't shown on template binders.

## 12. Rarity ladder (D9)

- One ordered, case-insensitive ladder built from the rarity strings the catalogue actually
  contains. On the Simulator catalogue (2026-12-17) those are: Common, Uncommon, Rare, Ultra
  Rare, Promo, Holo Rare, Secret Rare, None, Illustration rare, Double rare, Shiny rare, Holo Rare
  V, Special illustration rare, Rare Holo, Holo Rare VMAX, Hyper rare, Rare Holo LV.X, Holo Rare
  VSTAR, ACE SPEC Rare, Pikachu Rare, Rare PRIME, Classic Collection, LEGEND, Radiant Rare, Shiny
  Ultra Rare, Shiny rare V, Mega Hyper Rare, Amazing Rare, Shiny rare VMAX, Mega Attack Rare,
  Full Art Trainer, Black White Rare, RGB Rare, Futuristic Rare.
- Replace both `RARITY_ORDER` and the regex `RARITY_BUCKETS` with this ladder plus a
  rarity → bucket map. Unknown strings sort after known ones, and null after unknown.
- A test asserts that every rarity in a new committed fixture,
  `src/lib/binder/__fixtures__/catalogue-rarities.json`, is on the ladder. The fixture holds the
  distinct rarity strings of the full catalogue. *(My call, from the builder check: the import
  catalogue snapshot has no rarity column and covers only 23 sets.)* It is generated by a small
  script from a copy of the Simulator database (`SELECT DISTINCT rarity FROM cards`). The
  2026-12-17 copy already gives the list above, so the user doesn't need to run anything.
  Rerunning the script after a catalogue sync makes a new TCGdex rarity fail loudly.
- The builder decides where each rarity sits, ordered common → rarest within the existing 8
  buckets, and records any judgment calls.

## 13. Stale move-list warning (D10)

- When `MoveListScreen` builds a plan, it snapshots the plan's target (slot → contents) and a
  **fingerprint of the binder's pocket contents** (page count plus each slot's card, variant and
  condition, in order).
- *(My call, from the builder check:)* compare that fingerprint instead of `binders.updated_at`.
  `updateBinder` touches `updated_at` on rename and theme changes too, which would raise false
  warnings, and an `updated_at` audit across every write path is fragile. The fingerprint
  catches exactly the changes that matter. `updated_at` stays as it is (it orders the binder
  list).
- **Done, binder unchanged:** apply the **snapshot target**, not a fresh recompute. Colour
  readings that arrived while the user was following the list must not change what "Done"
  writes.
- **Done, binder changed:** "This binder changed after the move list was made. Your real binder
  may not match." with **Update anyway** (re-sorts the binder digitally from its current
  contents) or **Cancel**. Nothing is locked.
- The same fingerprint guards preview Apply (§10).

## 14. Fold-ins

- **Backlog #25:** create `assertCollectionBinder` (it doesn't exist yet) and call it in the
  services step 7 touches: `autoOrganize`, the
  new apply-plan service, `computeMovePlan`, `addPages`, and the page tools. The rest of #25
  stays in the backlog.
- **Atomic transactions:** convert the `db.transaction(async …)` sites in `src/db/organize.ts`
  and `src/db/binders.ts` to synchronous `db.transaction((tx) => { … .run() })`. The other
  services stay in deferred minors.
- **Backlog #16:** Simulator re-test with the 3,000-card "4b test" binder (preview, group reorder,
  Apply).

## 15. Colour spike and the fixture test

- **Spike (2026-12-16/17, throwaway):** 140 cards (110 random from the "4b test" binder plus
  edge cases). Six rounds with the user's verdicts. The final script and sample are kept in
  `.superpowers/sdd/2026-12-17-step7-collection-binders/` (gitignored) for reference.
- **The user's verdicts (expected groups):**

  | Card | Expected |
  |---|---|
  | sv07-175 Bravery Charm | Gold |
  | sv08-247 Pikachu ex (Hyper rare) | Gold |
  | sv03-203 Larvitar (IR) | Brown |
  | sv08-205 Phanpy (IR) | Brown |
  | sv08-194 Shiinotic (IR) | Black |
  | sv10.5w-173 Reshiram ex | White |
  | sv10.5b-172 Zekrom ex | Black |
  | sv04.5-151 Natu, sv04.5-181 Murkrow, sv04.5-160 Mimikyu (shiny) | White |
  | sv08.5-041, sv08.5-156 Sylveon ex | Light |
  | sv04-207 Brute Bonnet | Black (energy fallback) |
  | sv06-047 Corphish (Common) | Blue |
  | swsh7-215 Umbreon VMAX | Blue (the user accepts this) |
  | sv01-224 Arcanine ex | Red or White (either passes) |
  | sv06-191 Magcargo ex | Red or White (either passes) |

- **Known misses the user accepted, to be fixed per card:** Toedscool IR (user: Blue; rules:
  Green), Grafaiai IR (user: Grey; rules: Blue).
- **Fixture test:** commit the downscaled artwork-window pixels (80×112 box-scaled, cropped) of
  these cards as JSON under `src/lib/colour/__fixtures__/`, generated once by a script (no network
  in tests). The test asserts each expected group. The two known misses are recorded as
  `it.todo`-style notes, not assertions.

## 16. Data and backup

**One migration (0009):**
- `binders.sort_strategy`: `'colour'` → `'energy-type'`; add `'colour-gradient'` to
  `SORT_STRATEGIES`.
- `binders.group_order`: JSON text, nullable (`{ [strategy]: string[] }`).
- `cards.colour_override`: text, nullable.
- New table `card_colours`: card_id (PK, FK cards), image_uri, algorithm_version, group (nullable
  = no reading), hue (real, nullable), lightness (real, nullable), status
  (`measured | no-image`), computed_at.

**Group names** *(my call, from the builder check)*: `group_order` stores stable string keys,
because they become part of the backup format.

| Sort | Keys, default order | Fixed at the end |
|---|---|---|
| `colour-gradient` | `red brown gold yellow green blue purple pink light white grey black trainer` | `no-image`, `pending` |
| `energy-type` | `grass fire water lightning psychic fighting darkness metal fairy dragon colorless trainer energy` | `other` (unknown type) |
| `rarity` | `common rare ex-v ultra illustration special-illustration gold promo-other` (today's 8 buckets, in order) | — |

- Chip labels are display text mapped from the keys ("Special illustration", "Promo & other").
- All non-fixed groups can be dragged, Trainer and Energy included.
- A stored order that lacks a key (e.g. a group added later) puts the missing key at its
  default position. Unknown keys are ignored when sorting and rejected by the validator.

**Backup (schema version 10):**
- `UPGRADES[9]`: maps `sort_strategy` `'colour'` → `'energy-type'`, adds `group_order: null`,
  and adds an empty colour-override list. Test it with a sample v9 backup.
- Export and restore `colour_override` like `manual_variants`, and `group_order` with binders.
  Update `validate.ts`: column lists, `group_order` shape (known strategies, known group names,
  no duplicates), and override values limited to the §7.1 groups.
- `card_colours` is **not** backed up. After a restore, the background queue recomputes it.

## 17. Left to the builder

- Skia call sequence for fetch → decode → read pixels (e.g. `Skia.Data.fromURI` →
  `MakeImageFromEncoded` → `readPixels`), and checking WebP decode on iOS.
- Batch size, yield timing and queue trigger plumbing, within §8.
- The preview's thumbnail rendering (expo-image small URIs at mini size is the expected route)
  and the chip drag gesture.
- The Apply animation's sprite mechanics, within the fixed cost of at most 16 cards.
- Rarity ladder positions (§12).
- Threshold tuning against the fixture test (§7.4, §15).

## 18. Simulator checks (to draft in the plan)

Each sort on a real binder; Colour on the 4b binder with pending colours, then again after the
queue finishes; preview group reorder that persists to the next re-sort; Apply in 2 taps with the
animation; a per-card colour fix; page delete (empty / with cards / last page) and move; the
stale move-list warning; the 3,000-card re-test (#16); backup → restore keeps colour fixes and
group order.
