# Grail Pages (repo: PokéBinder) — Architecture

Snapshot as of 2026-11-17 (commit `d94e6e1`). `CLAUDE.md` holds the product
rules and `PROGRESS.md` holds the detailed build log. This doc is the map
that sits between them.

## 1. What the repo does

Grail Pages is the store name; the repo is still PokéBinder. It is an offline-first **React Native / Expo mobile app** for Pokémon TCG
collectors. It mirrors physical card binders digitally:

- Create binders with a pocket layout (2x2 / 3x3 / 3x4 / 4x3 / 4x4) and pages.
- Fill pockets with cards: search or browse by set, drag & drop, tap-to-place,
  CSV import (TCGplayer / pkmnbindr / Collectr), or **mirror capture**, which
  walks a real binder pocket by pocket.
- **Organize** a collection binder in two taps: pick a sort (Energy type, Colour, Rarity,
  Pokédex, Master set), check the preview, tap Apply. Colour reads the card art in the
  background. The page you were on plays a card-move animation.
- Track the collection: per-set checklists, completion %, missing cards, and
  cost-to-complete from TCGplayer market prices converted to a display currency.
- **Physical re-sort**: diff the current layout against the sorted target and
  output a minimal, human-followable move list ("shift pockets 5–9 right by
  one", swaps, rings), so you can re-sort the real binder.
- Variant stacking and PNG export of a page.

There is no backend, no accounts, and no sync. Everything lives in on-device SQLite.

## 2. Tech stack

| Area | Choice | Notes |
|---|---|---|
| Runtime | Expo SDK **58** (managed), React Native 0.88.2, React 19.3 | Pinned to 58 deliberately to match the user's Expo Go client (see PROGRESS.md "Notable deviations") |
| Language | TypeScript ~6.0, strict | |
| Navigation | React Navigation 7, native stack | Single stack defined in `App.tsx` |
| Animation / gestures | Reanimated **4.7** (+ `react-native-worklets` pinned to exactly **0.13.3**), Gesture Handler 3.3 (still the `Gesture.Pan()` builder) | Worklets must match Expo Go's native build |
| Canvas animation | `@shopify/react-native-skia` 2.14 | Page-turn and shuffle overlays (fixed-cost sprites). The sleeve slide-in is Reanimated-only |
| State | Zustand | Only for transient cross-screen UI signals (`src/state/uiStore.ts`). Persistent state is SQLite |
| Database | `expo-sqlite` + Drizzle ORM 0.45, drizzle-kit for migrations | WAL mode, FK on, change listener drives live queries |
| Card data + prices | **TCGdex**, free, no key | Card metadata over GraphQL (`/v2/graphql`), set list and prices over REST (`/v2/en`). Migrated from pokemontcg.io in M5 |
| FX rates | frankfurter.dev (ECB), no key | 24h TTL cache |
| Other Expo modules | expo-image (disk cache), expo-file-system (legacy API), expo-document-picker, expo-image-picker, expo-haptics, expo-sharing, expo-crypto; react-native-view-shot | |
| Tests | Jest 30 via `jest-expo` preset | Pure-logic tests, plus DB-service tests on an in-memory `node:sqlite` database |
| CI | GitHub Actions (`.github/workflows/checks.yml`), Dependabot (`.github/dependabot.yml`) | On pull requests and `master`: `npm ci`, `tsc`, lint, tests, then `npm audit --omit=dev --audit-level=high`. Read-only token; actions pinned by commit SHA. Dependabot (weekly) skips Expo SDK-tied packages |

## 3. Structure

```
App.tsx                 Root ErrorBoundary + startup gate (useDbReady, backup-failed and migration-failed screens) + navigation stack (11 screens)
index.ts                Expo entry
drizzle/                SQL migrations 0000–0011 + migrations.js (bundled into the app)
drizzle.config.ts       drizzle-kit config (dialect sqlite, driver expo)
babel/metro config      Inline-import .sql files so migrations ship in the bundle
src/
  db/                   SQLite access layer + app services (impure, async, take a Db)
    schema.ts           Drizzle tables (source of truth for the data model)
    client.ts           Opens pokebinder.db, WAL + foreign keys, exports `db`
    hooks.ts            useDbReady: pre-update backup → migrate → binder-name repair → onboarding gate or background sync
    useWatchedQuery.ts  Live query for screens: re-runs when any of its tables changes, bursts of writes coalesced
    ingest.ts           Sets catalog (REST, no TCG Pocket; malformed set answers skipped), REST price/variant writes, stats prices
    catalogueSync.ts    GraphQL per-set card sync, onboarding, startup sync, variant top-up
    variantSources.ts   Loads each card's stored variant sources + in-use variants
    variantService.ts   Add / remove a manual variant
    appSettings.ts      app_settings get/set (catalogue onboarding + re-check timestamps)
    binders.ts cards.ts slots.ts            CRUD for binders/pages, card queries, pocket ops
    organize.ts movePlan.ts                 Organize plans (build / fingerprint-guarded apply) + physical re-sort plan
    binderGuards.ts     assertCollectionBinder
    pageService.ts      Move / delete a page (two-phase renumbering)
    colourService.ts    card_colours readings, colour to-do list, colour overrides
    restoreWrites.ts    The restore's table writes (shared by restore and its tests)
    importService.ts collectionService.ts   CSV import apply, owned-collection writes
    pickedFileCopy.ts   Guarded delete of the document picker's cache copy (import CSV, restored backup)
    stackingService.ts statsService.ts      Variant (un)stacking; statsService.loadOwnedList (collection binder owned list, reads stored prices)
    priceService.ts     Per-card REST price refresh: findStalePriceIds (24h TTL) + refreshPriceBatch, replaces stored prices
    templateStatsService.ts  Loads template stats from pockets + stored prices
    ratesService.ts                         FX rates + display currency (app_settings); validates and writes rates atomically
    backupService.ts    Backup I/O: write/list/share/prune files (newest manual and pre-update kept), atomic restore
    rawExport.ts        Schema-agnostic raw export (SELECT *) behind a narrow reader, so tests can run it
    exportService.ts    CSV export rows: exportCollectionEntries (whole collection), exportBinderEntries (one binder); read-only
    repairService.ts    Startup repair of binder names stored before name cleaning (names only)
    appendPages.ts      Append empty pages inside a transaction (stacking off, import)
    templateService.ts  Template binders: create + pocket sync, owned toggle, acknowledge, restore order;
                        caches natural pocket keys and the species index per catalogue version;
                        syncPocketsTolerant keeps pocket sync going past a bad pocket
    templateOrganize.ts Flexible templates (artist, Pokémon): sort, physical re-sort and pocket swap, `Release order`
    organizeSlots.ts    Slot loading for organize (split out of organize.ts)
    templateSetupService.ts  Loads the data the template create/setup screens need (sets, species, artists)
  lib/                  PURE logic, no React, Jest-tested (the important code)
    binder/             layout, provision, dnd, stacking, sort, organize (sequences + plans), ownedList (by-set grouping, ownedValue, sort item),
                        homeList (home page: filter, sort, name search, "N binders · M cards owned"),
                        completion, diff (move engine), moveText (phrasing),
                        badges (pocket variant badges + labels), groupKeys (group keys,
                        labels, saved group order), rarity (ladder from real TCGdex rarities),
                        fingerprint (pocket fingerprint), preview (preview pages + summary),
                        pageMoves (per-page moves for the Apply animation), pageOps
    colour/             classify (pixel reading of the artwork window), resolve (the user's
                        colour rules → group)
    import/             csv (RFC 4180 parser), formats (header detection + one adapter per
                        platform, skip reasons), resolve (resolveImport loads; pure resolveRows
                        matches set/card/variant), setAliases (hand-kept set-name aliases),
                        block (findImportBlock: where the import lands), display (preview text)
    tcgdex/             api client (pooled REST), graphql client + queries, types, mappers,
                        filter (Pocket exclusion), setGuard (runtime checks for set answers), variants (merge rules), syncPlan (what's due)
    backup/             format (schema version, types), upgrades (one step per migration),
                        validate (parseBackup: the trust boundary for files), build, missing
                        (cards not on this device), files (names + retention; newest manual and pre-update always kept), startup
                        (pre-update decision), repair (binder-name planner),
                        sparesUpgrade (v6 → v7 backup transform: counts → spares),
                        fieldRules (shared string/id checks, used by validate and template scope)
    template/           scope (TemplateScope type + strict parse), artists (name merging),
                        species (species index, dex fallback by name), pockets (canonical
                        order + append plan), ownership (pocket owned state), restoreOrder
                        (re-sort plan for the move list), templateSort (sort for flexible templates),
                        pocketView (shown card + pending list),
                        stats (completion, missing list, cost-to-complete), statsSort (six missing-list
                        sort keys, unpriced last in price sorts; used by template stats and the owned list)
    prices/             freshness (which cards need a price refresh; 24h TTL), refreshRunner (coalesced refresh loop)
    settings.ts         Setting keys + parseBoolSetting (placeMarksOwned, showVariantBadges)
    search.ts           Search parser: number tokens (105, 105/086, TG12) vs words; name, set and number matching
    export/             csv (RFC 4180 escaping, formula-injection guard), collectionCsv (TCGplayer columns,
                        printing names inverse of the import's variant map)
    onboarding/         tourGate (what the first-launch screen shows; finish only after a successful download
                        and a closed tour), tourPages (the 13 tour pages: copy caps, visual mapping; no React)
    currency.ts (convert/format, parseRatesResponse) text.ts errorSummary.ts userFacingError.ts throttle.ts shuffle.ts (random order for sync work) catalogueLog.ts
    serialQueue.ts      Runs async tasks one at a time in queue order (template pocket taps + Undo)
  features/             UI, one folder per feature (screens + co-located helpers)
    binders/            list, binder spread (BinderPager shared with templates, PageGrid, DragOverlay, PageTurnOverlay,
                        CardMoveOverlay, MovePageModal), useBinderDrag and useCardMovePlayback (drag and card-move
                        hooks shared by the binder screens), OrganizePreviewScreen (+ GroupChipStrip,
                        PreviewPageDetail), StatsScreen (dispatches by binder kind), OwnedListScreen
                        (collection binders), mirror capture, move list
    colour/             colourQueue (background batches), skiaDecode + fetchImageBytes,
                        ColourStatusLine, colourGroupMenu (pocket-menu colour fix)
    cards/              card picker (sets → cards), CardFace (image or name/number placeholder),
                        image cache helpers, placement, pickTarget
    catalogue/          OnboardingScreen (first-launch download), SyncStatusLine
    onboarding/         TourPager (swipe pages, clamped index, Skip/Done), TourPageView, visuals/ (mock-ups
                        from sample data, reusing PageGrid; looping ones show their end frame under reduce motion),
                        DownloadStrip (progress / ready / paused under the tour), TourScreen (Settings replay)
    checklist/          per-set checklists with optimistic multi-tap toggles; ChecklistRow (shared row, set name
                        subtitle in search results), useVariantMenu (long-press variant sheet)
    errors/             ErrorBoundary (root catch): fixed text and Try again; logs errorSummary only
    export/             exportCsv.ts: binder and collection CSV share sheet (expo-sharing)
    import/             CSV import flow (also "import to collection only")
    template/           create wizard + set/Pokédex/artist/Pokémon scope pickers (PokemonScopePicker), setup, species
                        cards, TemplateBinderView (greyscale missing pockets), PendingSheet,
                        UndoToast, useTemplateSpread, TemplateStatsScreen + useTemplateStats
    prices/             usePricedData (shared hook: serial reload queue, coalesced runner, rates, currency sheet;
                        used by template stats and the owned list), PriceStatusLines ("Updating prices… N of M", failure line)
    backup/             Backups screen: back up, restore (list or file), export, delete
    settings/           Settings screen (gear in the binder list header): two switches + Backups row + About and privacy row;
                        AboutScreen (unofficial notice, privacy policy and support links)
  navigation/types.ts   RootStackParamList (typed route params; `Tour` is the full-screen replay route)
  state/uiStore.ts      Zustand: "last placed pocket" signal for the sleeve animation
  state/syncStore.ts    Zustand: catalogue sync phase + message for onboarding and the status line
  state/colourStore.ts  Zustand: colour queue running / pending / readingsVersion
```

The layering rule: `features/` calls `db/` services, `db/` services call pure
`lib/` functions, and `lib/` imports nothing from React or the DB.

Backup rule: every Drizzle migration needs a matching entry in
`src/lib/backup/upgrades.ts` (identity if it doesn't touch backed-up tables). If it
changes `binders`, `pages`, `slots`, `collection`, `cards.manual_variants` or a
backed-up setting, the entry must transform old backup data and get a test with a
sample backup. New user data must also be added to the backup
(`src/db/backupService.ts` export, `src/lib/backup/validate.ts`).
`upgrades.test.ts` fails if an entry is missing, and `validate.test.ts` fails if the
validator's column lists drift from `src/db/schema.ts`.

**Growth cap:** all binders together may not grow past 80,000 slot rows (`MAX_GROWN_SLOT_ROWS`, `src/lib/import/limits.ts`), so backups stay under their 20 MB restore limit in normal use. `collection` rows are in the file too and have no cap; if a backup would exceed the limit, `createBackup` refuses to write it. `assertGrowthFitsSync` (`src/db/appendPages.ts`) checks it before binder create, add pages, duplicate and template growth; `appendPagesForSlotsSync` checks it for import, collection sort apply and unstacking.

## 4. Data flow

### Data model (`src/db/schema.ts`)

- **Catalog (from TCGdex):** `sets` (with `cards_ingested_at` = GraphQL-synced,
  `placeholder_flags`, `variants_checked_at`), `cards` (types, dex numbers, illustrator,
  and four variant columns: merged `variants`, `flag_variants`, `price_variants`,
  `manual_variants`, all JSON), `card_prices` (card_id + variant →
  `market_usd`, `fetched_at`; kept separate because prices are volatile).
- **User data:** `binders` (layout, `kind`, `template_scope`, `sort_strategy`, `visual_theme`,
  `group_order` and `variant_stacking`; these are independent fields) → `pages` → `slots`
  (one card per pocket, no quantity; `dex_number` and `seen_card_id` for template pockets).
  An empty pocket is a real row with `card_id = null`. Every pocket is movable.
- **Template scopes (8d):** `template_scope` holds a set (complete or master), a Pokédex range,
  an artist, or a single Pokémon (master set by Pokémon, all forms). Artist and Pokémon scopes are
  the flexible ones: they take sorts, drags and hand-added cards (extras).
- **`collection`** (card_id + variant, `has_spares`; a row means owned) is the source of truth for
  ownership, independent of binder placement.
- **Colour:** `cards.colour_override` (the user's fix, backed up) and `card_colours` (a cache
  of art readings: status, art group, hue, lightness, algorithm version; not backed up).
- **Support:** `exchange_rates` and `app_settings` (display currency).

### Startup

```
App → useDbReady
  0. migrations pending, schema ≥ 6 and user data exists → pre-update backup
     (fails → "Couldn't save a backup…" screen: Retry / Continue without backup)
  1. migrate (drizzle/*.sql)                           — blocks UI until done
     (0004 is the one-time step 1 wipe of user data + catalogue)
     (0005 adds the step 2 columns and marks every set for re-download)
     (0006 turns copy counts into `has_spares`; 0007 drops the count columns)
     (0008 adds binders.kind/template_scope and slots.dex_number/seen_card_id; backup
      schema version 9, UPGRADES[8] = addTemplateColumns)
     (0009 renames sort 'colour' to 'energy-type', adds group_order, colour_override and
      card_colours; backup schema version 10, UPGRADES[9] = addStep7Columns)
     (0010 is a no-op comment-only migration for the 4x3 layout; it moves the backup schema
      version to 11 so older apps refuse a 4x3 backup as "newer version", not "damaged")
     (0011 is a no-op for flexible templates (8d); it moves the backup schema version to 12)
     then repairStoredData(): clean binder names only (no-op on clean data; failure
     never blocks start; one "Data adjusted" alert)
  2. not onboarded → OnboardingScreen: runOnboarding()
       ingestSets() (REST set list, Pocket lookup; fails → Retry screen)
       → syncSetCards() per set over GraphQL, 4 at a time, resumable
       → partial failure: Retry / Continue anyway → then runVariantTopUp() in background
       The tour (tourGate.ts) covers the download: TourPager with DownloadStrip under it.
       Success sets 'succeeded'; a single effect calls onFinished once the tour is closed.
       Paused (error/partial) → the strip's Fix closes the tour and shows Retry / Continue.
  3. onboarded → render navigation; background runStartupSync():
       ingestSets() → sync unsynced sets → daily re-check (recent/image-less sets,
       re-opened top-ups, unpriced cards weekly) → runVariantTopUp()
     (colour work no longer starts here: only a Colour preview starts it, D49)
  Progress: useSyncStore (SyncStatusLine) + `[catalogue]` console lines (dev).
```

Daily re-check: a 404 (card or set deleted by TCGdex) is not a failure, so the re-check can finish. The unpriced check stops after a batch where nothing arrived (connection or refusal). Unpriced cards are asked for in random order.

Variant top-up: due sets are tried in random order. It stops when the connection is lost, or after three sets in a row where nothing arrived and the server refused (403, 429 or 5xx); the next start resumes. Sets that only answer 404 don't count. A set is marked checked when every card arrived, or when the only failures are 404s and at least one card arrived.

ingestSets: look up TCG Pocket set ids (series tcgp), diff the set list without them,
fetch details for new sets only, and keep only details that pass `isValidSetDetail`
(`src/lib/tcgdex/setGuard.ts`) and name a non-Pocket series. A bad answer is logged by id and
retried next sync; it does not stop the other sets.
Lookup fails → skip sync. Card data is only fetched for sets it let in.

### Reads: offline-first and reactive

Screens read through Drizzle `useLiveQuery`, or through `useWatchedQuery` /
`useWatchedQueryState` (`src/db/useWatchedQuery.ts`) where bulk writes land: the home screen
(`BinderListScreen`), the binder spread (`useBinderSpread`), checklists (`ChecklistScreen`,
`ChecklistSetsScreen`) and templates (`useTemplateSpread`, `useOwnedToggle`). A watched query
re-runs when any of its tables changes, not only its FROM table, and a burst of row writes
(import, restore, re-sort) becomes one re-run. `useWatchedQueryState` tells "not read yet" from
"no rows", so a screen does not flash an empty state. The SQLite change listener re-runs
queries after any write, so the UI never waits on the network. It only reflects what is local.

### Card data and variants (step 2)

```
syncSetCards(setId): GraphQL cards(filters: { id: "<setId>-" }) → keep set.id === setId
  → mapGraphqlCard → one transaction: upsert cards with
    variants = mergeVariants(flags, stored price_variants, manual, in-use), set
    placeholder_flags + cards_ingested_at. Never touches price/manual columns.
topUpSet(setId) (placeholder-flag sets): REST per-card details → priceVariants()
  → applyRestDetails → variants_checked_at.
Checklist ↻ → resyncSet (GraphQL + top-up when flagged). Long-press row → manual variant.
Images: URIs stored in SQLite, loaded lazily and disk-cached by expo-image; CardFace
shows name + number when there's no image or it fails to load.
Prices: requested only when a binder's stats screen is open. Template stats fetch for missing cards
(Pokédex pockets: the chase card only); the collection owned list fetches for the placed cards. Both
use priceService, which fetches REST details per card when older than 24h; lib/prices/freshness picks
the cards. A REST card write replaces the stored prices when the answer lists at least one TCGplayer variant. A card answered without one (no block, or an empty one) keeps its stored prices and their dates, and an answer without variant flags keeps the stored flags; `price_checked_at` is still stamped, so it is asked again after 24h (D57). The owned list has a six-option sort and
shows per-row prices plus an estimated value. Checklists, the picker, binder pages and the home page show none.
```

### Writes: user actions

- **Place / move / clear a card:** `features/cards/placement.ts` or the drag
  gesture → `db/slots.ts` (`placeCard`, `swapSlotContents`, …), then `lib/binder/stacking`
  decides stack vs. new pocket. The live query re-renders, and `uiStore.notePlacement`
  triggers the sleeve animation on that pocket only. A drag-and-drop move or stack re-reads both
  pockets inside its transaction; if one is gone or its card or variant differs from pick-up, nothing
  is written and the user sees "This binder changed. Pick the card again." (`readUnchangedPocketSync`,
  `db/slots.ts`).
- **Organize (collection binders):** ⇅ → "Organize by" sheet → `OrganizePreviewScreen`.
  After first paint, `db/organize.buildOrganizePlan` loads pockets, cards and colour readings,
  `lib/colour/resolve` gives each card its colour group, `lib/binder/organize` builds the
  sequence (groups in the saved or chip order, each on a fresh page) and the target →
  `lib/binder/preview` renders it. The plan is a snapshot; "Colours updated · Refresh"
  rebuilds it. Apply → `applyOrganizePlan` re-reads the pockets inside one synchronous
  transaction, refuses with `'stale'` if the fingerprint changed, else writes the changed
  pockets, added pages, `sort_strategy`, `group_order` and `updated_at`. The preview
  `popTo`s the binder with `appliedMoves` (`lib/binder/pageMoves`) and `CardMoveOverlay`
  animates that page (≤ 2 × pockets sprites; destination pockets hidden until it ends).
- **Colour work:** the Colour preview and a colour physical re-sort call `requestColourWork(db, binderId)`
  (starts at once, not cancelled on leave; a request for another binder switches after the
  current batch); `features/colour/colourQueue` (single-flight) takes that binder's
  `colourService.listColourTodos({ binderId })` in batches of 10, reading expo-image's cache first → `fetchImageBytes` (15 s timeout) →
  Skia decode → `lib/colour/classify` → `saveColourReading`. Failures stay pending and are
  logged; a 404 is stored as no-image. `useColourStore` drives the status line and the
  preview's refresh offer.
- **Physical re-sort:** `db/movePlan.computeMovePlan` builds the same plan
  (`prepareOrganizePlan`, saved `group_order` included) → `lib/binder/diff.computeMoves` +
  `batchInstructions` → `moveText` phrasing → `MoveListScreen` checklist → "Done" applies
  that plan with `applyOrganizePlan`. If the binder changed meanwhile it warns, with
  "Update anyway" (`autoOrganize`).
- **Page tools:** tap "Page N / M" → Move page… (`MovePageModal`) or Delete page… →
  `db/pageService` (one transaction, two-phase `page_index` renumbering under the unique
  index; delete never touches `collection`).
- **Colour fix:** pocket menu → "Colour group: …" → `colourService.setColourOverride`.
- **CSV import:** document picker → `lib/import/csv` → `formats` (detect format)
  → `resolve` (`resolveImport` loads the catalogue, pure `resolveRows` matches set via
  cleaning + `setAliases`, card, and variant; a number match must also agree with the row's name via `namesAgree`, else it is a problem; collects skips and variant warnings) → preview
  (skip breakdown, variant warnings) → `importService.applyImport` places all cards as one
  block (`block.findImportBlock`: the first run of free pockets big enough, else right after the
  last card, adding pages; runs cross pages) and upserts `collection`. The import never adds
  variants. Real-export fixtures and a catalogue snapshot
  (`scripts/import-catalogue-snapshot.sh`) back the ground-truth tests.
- **Checklist toggles:** optimistic override map in the screen. Writes are
  serialized through a promise queue, and overrides clear only when the DB echo
  matches.
- **Stats:** StatsScreen dispatches by binder kind. Template binders: `useTemplateStats`
  (refresh loop in `lib/prices/refreshRunner`, shared `priceRequestsInFlight`) →
  `templateStatsService` (pockets + stored prices) → `lib/template/stats`; prices and rates
  refresh on demand. Collection binders: `statsService.loadOwnedList` (rows + stored prices) →
  `lib/binder/ownedList`, with prices fetched on open via `usePricedData` (six-option sort, estimated
  value). Currency conversion happens only at display time (USD is
  canonical).

### Performance notes

- The expo-sqlite driver runs queries **synchronously on the JS thread**.
  The organize preview builds its plan after first paint so the screen appears first;
  colour decoding also runs on the JS thread, 10 cards per batch.
- Bulk writes (import, restore, re-sort) arrive one row at a time. `useWatchedQuery` coalesces each
  burst into one re-run (50 ms quiet wait, 500 ms at most).
- Animations are fixed-cost: the card-move overlay draws at most the returned page's
  cards (≤ 2 × pockets), and the page turn is one sheet, never per card.
- Drag edge-dwell is checked in a `useFrameCallback` worklet, not on finger
  movement.

## 5. How to run and test

```bash
npm ci                    # clean install from the lockfile (don't use `npm audit fix --force`, see below)
npx expo start            # dev server; opens the development build (SDK 58) on device
npx expo start --go       # dev server; opens Expo Go (SDK 58) on device
npm test                  # Jest: 147 suites / 2691 tests (2688 passed, 1 skipped, 2 todo), in src/lib/**/__tests__ and src/db/__tests__
npx tsc --noEmit          # typecheck (also: npm run typecheck)
npx drizzle-kit generate  # after editing src/db/schema.ts → new drizzle/*.sql + migrations.js
npx expo export --platform ios   # bundle smoke test (catches Metro resolution errors)
npx expo install --check         # Expo-SDK version alignment check
```

- **Lint:** `npm run lint` runs ESLint with Expo's flat config (`eslint.config.js`).
  `tsc` remains the type check.
- Tests cover pure logic only: sort, organize, diff, moveText, stacking,
  layout, dnd, provision, completion, CSV/format/resolve, search, currency, and the
  TCGdex mappers, api, graphql, filter, variants and syncPlan, and throttle. DB services
  (step 4a services, template binders, stats, template backup round trip) are tested in
  `src/db/__tests__/` against the real migrations on `node:sqlite`
  (`helpers/nodeSqliteDb.ts`, which runs Drizzle's expo-sqlite session on it). No UI tests.
  Migrations 0004 and 0005 have their own checks:
  `bash scripts/verify-migration-000{4,5}.sh <scratch-dir>`.
- **Dependency pitfalls** (from PROGRESS.md and this session):
  - `npm audit fix --force` jumps Expo SDK majors and breaks Metro, tsc, and Jest at
    once. Plain `npm audit fix` is safe.
  - `react-native-worklets` must stay exactly `0.13.3` for SDK 58. On any SDK change,
    read `node_modules/expo/bundledNativeModules.json`.

## 6. What's unfinished

The MVP (M0–M4) and M5 are code-complete, and roadmap step 1 (cleanup) removed merged
pockets, custom images, the Pokédex gaps option and the TCGdex migration. The roadmap
in `docs/idea.md` lists what's next.

**Needs device testing**
- **Step 1 fresh start.** Migration 0004 wipes binders, collection and the
  catalogue on first launch; the app starts empty and re-downloads the set list
  (no TCG Pocket sets).
- **60fps profiling pass:** not done. It needs a real (ideally low-end
  Android) device. The checklist is in PROGRESS.md under M3.
- **Price accuracy:** not yet spot-checked against tcgplayer.com.

**Known gaps and design cuts**
- pkmnbindr and TCGplayer imports are locked against real exports. The Collectr format is
  **unverified** (built from documented columns; its export needs Collectr Pro).
- Import + stacking only stacks within the import batch, not onto existing pockets.
- Physical re-sort warns, rather than blocks, when the binder is edited mid-checklist.
- Colour groups are judged from pixels; per-card fixes cover the misses (e.g. Toedscool IR).

**Release prep (merged as PR #24, 2027-01-01)**
- Store name Grail Pages, bundle id `com.khaifunglee.grailpages`, iPhone only. Set in `app.json`; `eas.json` has the profiles `development`, `development-simulator` and `production`.
- Icon and splash screen (`expo-splash-screen`). `expo-dev-client` is installed for the development build.
- About screen in Settings: unofficial notice, data credits, privacy policy and support links. The privacy policy and support pages are on GitHub Pages; their source is in `docs/store/site/`.
- Exported files are named `grail-pages-…`; old `pokebinder-…` names still work.
- Done: the App Store Connect app, the first production EAS build (build 4) and TestFlight (plan Task 7). Build 4 is on TestFlight with phone checks passed. Still to settle before external testers or the App Store: card images (D65) and the App Privacy label.
- The SDK 59 bump (January), then moving off `expo-file-system/legacy` before SDK 60.

**Housekeeping and security notes**
- `.gitignore` covers `.env` and `.env.*` (with `.env.example` kept committed).
  Nothing uses secrets today because both APIs are keyless.
