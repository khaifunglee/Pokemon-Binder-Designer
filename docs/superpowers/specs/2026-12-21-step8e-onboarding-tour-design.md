# Step 8e: Onboarding tour (design)

Date: 2026-12-21. Amends D50 (`docs/idea.md`). Branch from `master`.

## Intent

A new collector opens PokéBinder for the first time and has to wait 1–2 minutes while the card
catalogue downloads. Use that wait to teach them the app: what the two binder kinds are, how cards
get in (checklists, import), how to organize, how to keep the real binder in sync, and where the
binder screen's controls are. Anyone can replay the tour later from Settings.

Success: after the tour, a first-time user knows template binders fill themselves, knows how to add
a card, and can find stacking, page tools, sorting, stats, mirror capture, physical re-sort and
backups without hunting.

## Goals

- A swipe-through tour shown on the first-launch download screen while the download runs.
- Replayable from Settings at any time.
- The binder-UI pages show **mock-ups built from the app's real components** with sample data. The
  concept pages show **icon + text**.
- It works fully offline, before any catalogue row exists.

## Non-goals

- No spotlight / coach-mark overlay on the live app. It was considered and dropped (see Approaches).
- The tour is never shown automatically to installs that are already onboarded. They can replay it
  from Settings. *(My call: today the only existing install is the developer's.)*
- No new dependency. No DB migration, no backup change, no "tour seen" flag.
- No feature changes outside the tour. "Add variant" in the add-card picker was considered and moved
  to the backlog (`docs/idea.md` #47, user decision 2026-12-21). The tour describes the picker as it
  works today.
- No real card art in the mock-ups.

## Anti-goals (failure even if it "works")

- The tour blocks or delays the download, or hides a download failure.
- The tour pulls the user out mid-page when the download finishes.
- The copy describes a gesture or menu that doesn't match the real app.
- The animations drop frames or loop on every page (motion only where motion is the point).

## Constraints

- Expo SDK 54 / Expo Go. TypeScript strict, no `any`.
- `OnboardingScreen` renders **outside** `NavigationContainer` and `GestureHandlerRootView`
  (`App.tsx`). The tour component must not depend on navigation context or on gesture-handler
  gestures. Plain RN `FlatList` touch handling is fine there.
- Icons are emoji or text glyphs, as the header already uses (☑ ⚙ ＋). `@expo/vector-icons` is not
  used in the app today, and adding it counts as a new dependency.
- Reanimated loop animations respect the OS reduce-motion setting (`useReducedMotion`): show a still
  frame instead.
- Pure logic goes under `src/lib/` with Jest tests (CLAUDE.md conventions).

## Approaches considered

1. **Horizontal `FlatList` with `pagingEnabled`, mostly still mock-ups.** *Picked by the user.*
   No new library, works in Expo Go, least code. One or two pages get a small looping animation.
2. `react-native-pager-view`. A slightly more native swipe on Android, but a new dependency to
   re-check at the SDK upgrade for a small gain. Rejected.
3. A custom Reanimated pager with every mock-up animated. The most delightful, but the most work, and
   it can't be checked for 60fps until the device pass. Rejected.

Also considered earlier: a spotlight overlay over the live app (welcome screen, then spotlights on
the home page, binder view and settings, with auto-navigation between them). The user dropped it
because it can't run during the download, and first launch has no binder to point at (it would need
an in-memory sample binder fed into the binder screen).

## Design

### Components

- **`TourPager`** (`src/features/onboarding/TourPager.tsx`, a new feature folder). A shared pager:
  - a horizontal `FlatList` with `pagingEnabled`, one page per entry;
  - page dots;
  - a **Skip** button, and **Next** (**Done** on the last page). Next scrolls to the next page.
  - Props: `onClose()`, plus an optional `footer` slot (the download strip).
  - It owns no download logic.
- **Page content** (`src/features/onboarding/pages/`): one small component per page, plus a typed
  page list (`tourPages.ts`) holding the key, icon, title, body and an optional mock-up component.
- **Mock-ups** reuse the real binder components with static sample data:
  - `PageGrid` with hand-built `GridPocket[]`: null image URIs, so `CardFace` / `GreyscaleCardFace`
    show their placeholder faces; `template.filled` true/false shows owned in colour and missing in
    black and white.
  - Static colour-group chips drawn in `GroupChipStrip`'s style. *(My call, after the builder
    check: `GroupChipStrip` uses gesture-handler's `GestureDetector`, which can't render before
    `GestureHandlerRootView` exists on the first-launch path.)*
  - Plain styled rows for the stats/owned list and the move list.
  - `PageGrid` reads `useUiStore` for the last-placed highlight. With no placement in the store that
    is harmless, but the builder confirms it.

### Pages (order and gist; **bold** items are the user's must-explain points (2026-12-21); exact copy is the builder's, kept short: a title + 1–3 sentences)

| # | Page | Visual | Gist |
|---|------|--------|------|
| 1 | Welcome | icon | What PokéBinder is: design digital copies of your binders and track your collection. The catalogue is downloading below. |
| 2 | Two kinds of binders | mock: a template grid (colour + B&W) beside a collection grid | Template binders (a set, Pokédex range, artist or one Pokémon) fill themselves from what you own. Collection binders hold only what you place. |
| 3 | Checklists | icon | ☑ on the home page: tick the cards you own, set by set, and template binders fill in. **Long-press a card row → Add variant** for a variant TCGdex doesn't list (e.g. Unlimited, Unlimited Holo). |
| 4 | Import | icon | Bring an existing collection in from a CSV (TCGplayer, pkmnbindr, Collectr). **Import from the Checklists screen to mark cards owned** (template binders fill in), or by long-pressing a collection binder on the home page and choosing Import CSV…. |
| 5 | Add a card | mock: a grid with one empty pocket highlighted | Tap an empty pocket → pick the set → pick the card. **Long-press a card in the picker to choose its variant** (offered when the card has 2+ variants; adding a missing variant is done on the checklist). |
| 6 | Stack variants | mock + small loop: two variant pockets merge into one with a badge | The stacking switch puts a card's variants in one pocket. |
| 7 | Page tools | mock: a grid with page-tool and export buttons called out | Move or delete a page from the page tools. Export the page as a PNG snapshot. |
| 8 | Sorting & colour groups | mock + small loop: cards settle into colour groups, chip strip | Collection binders sort by energy type, colour, rarity, Pokédex, master set or custom: pick a sort, preview, Apply. Colour groups: full art first, chips reorder groups. **Emphasis: set a card's colour group by hand (pocket menu → Colour group…) so a colour sort files it in the right group.** |
| 9 | Stats | mock rows (owned/total, a price) | **Both binder kinds** have a stats page (header button). Template binders: owned vs missing, with prices. Collection binders: the owned list with per-card prices, an estimated total and a sort. Prices load only while it's open. |
| 10 | Mirror capture | icon | Long-press a collection binder on the home page, choose Mirror capture…: copy your real binder's layout into the app, pocket by pocket. |
| 11 | Physical re-sort | mock: three move-list rows | Long-press a collection binder (or artist/Pokémon template), choose Physical re-sort…: get a step-by-step move list to re-sort the real binder to match. |
| 12 | Backups | icon | The app is offline and on this device only. Make and restore backups in Settings → Backups. |
| 13 | Settings & done | icon | Settings has the toggles, CSV export and "Replay app tour". Done. |

The builder verifies every gesture and label against the code before writing copy. Known facts:
- The home header has ☑ checklists, ⚙ settings and ＋ new binder.
- A binder row's menu (opened by long-pressing the row; there is no ⋯ button on home rows) has Import CSV…, Mirror capture…, Physical re-sort… and Export as CSV
  (template rows: Restore order, no Import / Mirror capture).
- The binder screen's page-tools button opens Move page… / Delete page… (Delete only with 2+ pages).
- The pager has a PNG export button.
- Sort: tap the header sort control (long-press re-picks the strategy).
- Stats sit in the header (`BinderStats`) as ％ on both binder kinds (the template header used to say "Stats").
- Correction: the home row menu opens on long-press, not a ⋯ button. Template rows with a flexible
  scope (artist, Pokémon) get Physical re-sort…; set and Pokédex templates get Restore order.

### First launch: the download screen

`OnboardingScreen` keeps its download logic unchanged and gains a `tourOpen` state, which starts
`true`:

- **Tour open, download running:** `TourPager` fills the screen. Its footer is a thin strip with the
  progress bar and the sync message.
- **Download succeeds while the tour is open:** do **not** call `onFinished` yet. The strip shows
  "Catalogue ready ✓". Done or Skip then calls `onFinished`.
- **Tour closed (Done/Skip) while the download runs:** show today's progress view unchanged. It calls
  `onFinished` on success, as today.
- **Download ends `error` / `partial` while the tour is open:** the strip shows "Download paused ·
  Fix". Tapping it (or Done/Skip) closes the tour and shows today's Retry / Continue view. Retry
  restarts the download with the tour closed.

This decision table is a pure function in `src/lib/onboarding/tourGate.ts`, with Jest tests covering
every (tour open/closed × running/succeeded/error/partial) combination:
- input: `tourOpen` and the download outcome;
- output: what to render, the strip state, and whether to call `onFinished`.

`OnboardingScreen` maps today's `Outcome` plus a new "succeeded" flag onto it.

If the app is killed mid-download, the next launch is still not onboarded, so the tour shows again.
That is acceptable, and it is why no flag is needed.

### Replay from Settings

- A new stack screen, `Tour` (`RootStackParamList.Tour: undefined`), registered in `App.tsx` with
  `presentation: 'fullScreenModal'` and no header.
- It renders `TourPager` with no footer. `onClose` calls `navigation.goBack()`.
- A new Settings row, "Replay app tour ›", matches the Backups / Export rows.

### Testing

- Jest: `tourGate` (all combinations), and a `tourPages` sanity test: unique keys, every page has a
  title and body, and the welcome page comes first.
- Run `npx tsc --noEmit`, `npm test`, `npm run lint` and `npx expo export --platform ios`.
- Simulator checklist (added to the step-8 checklist or a new 8e one):
  - a fresh install shows the tour during the download;
  - each download-state transition above;
  - Skip / Done;
  - the replay from Settings;
  - reduce-motion stills;
  - small screen (iPhone SE): every page fits without clipping, and the body scrolls if needed.
- Device check deferred to the device pass (D52).

## Left to the builder

- The exact copy per page (short; matched to the real UI), and the emoji per page.
- The mock-up sample data and sizing (a 3x3 grid scaled to fit).
- Styling within the existing palette (`#e3350d` primary, the onboarding screen's look).
- Whether the strip's "Fix" is a separate button or the whole strip is tappable.

## Docs to update after the build (Haiku)

- D50 amended in `docs/idea.md` (the mock-up + icon decision, no auto-show for existing installs).
- `docs/architecture.md`: the onboarding feature folder and the `Tour` route.
- `PROGRESS.md`.
