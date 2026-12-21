# Step 8e: Onboarding Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A swipe-through onboarding tour, shown on the first-launch download screen and replayable from Settings, plus "Add variant" in the add-card picker.

**Architecture:** Two pure modules live under `src/lib/onboarding/`:
- `tourGate.ts` decides what the download screen renders.
- `tourPages.ts` holds the page copy, with no React.

A shared `TourPager`, a horizontal `FlatList` with `pagingEnabled`, renders those pages. Mock-up visuals reuse `PageGrid` with sample data. `OnboardingScreen` hosts the pager with a download strip, and a new `Tour` stack screen hosts it for replay. A pure `pickerVariantSheet` function plus a shared hook add "Add variant…" to both picker screens.

**Tech Stack:** React Native 0.81 / Expo SDK 54, TypeScript strict, Reanimated 4, Zustand, Drizzle + expo-sqlite, Jest (`jest-expo`).

**Spec:** `docs/superpowers/specs/2026-12-21-step8e-onboarding-tour-design.md`. Read it before any task. Its page table is the source of truth for page order and must-explain points.

**Branch:** `feat/step8e-onboarding-tour` (already created, holds the spec commits).

## Global Constraints

- No new dependency. No DB migration, no backup change, no "tour seen" setting.
- `TourPager` and everything it renders must work **outside** `NavigationContainer` and `GestureHandlerRootView`:
  - no `useNavigation`;
  - no gesture-handler `Gesture` or `GestureDetector`;
  - no `GroupChipStrip`; draw static chips instead.
- Icons are emoji or text glyphs. `@expo/vector-icons` is not used.
- Looping animations use Reanimated, run on the UI thread, and show a still frame when `useReducedMotion()` is true. Only the `stackVariants` and `colourGroups` visuals loop.
- Mock-ups use null image URIs (placeholder faces). There is no network and no DB read.
- Palette: primary `#e3350d`, matching the look of `OnboardingScreen`.
- Strip text, exactly:
  - "Catalogue ready ✓"
  - "Download paused · Fix"
- Settings row text, exactly: "Replay app tour".
- No `any`. Business logic is pure under `src/lib/` with Jest tests.
- Errors are logged with `errorSummary(e)` only, never raw errors (they can carry SQL values).
- Before each task is called done, run `npx tsc --noEmit`, `npm test` and `npm run lint`. Run `npx expo export --platform ios` in Task 5 and Task 6.
- Commits use conventional messages and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **The download succeeds while the tour is open, then the user taps Skip on page 1:** onboarding finishes exactly once, with no double `onFinished` and no flash of the progress view. Task 2 tests `shouldFinishOnboarding`. Task 5 guards it with a ref.
2. **A small screen (iPhone SE, 375×667) on the longest page:** nothing clips, and the body scrolls inside the page. Task 3 sets a copy-length cap. Task 3's page view uses a `ScrollView` per page.
3. **The user taps Retry after a failed download, with the tour already closed:** the tour does not reopen, and the progress view shows. Task 2 covers the closed + running case.
4. **Picker long-press on a card where every known variant is already present:** it shows only the existing-variant choices, or does nothing. "Add variant…" never opens an empty sheet. Task 1 covers it.
5. **Add variant from the picker on a complete-mode template extra:** the variant is added, nothing is placed, and the picker stays open. Task 1 covers it (`placeAfterAdd: false`).

---

### Task 1: Add variant in the add-card picker

**Files:**
- Create: `src/lib/picker/variantSheet.ts`
- Test: `src/lib/picker/__tests__/variantSheet.test.ts`
- Create: `src/features/cards/usePickerVariantMenu.ts`
- Modify: `src/features/cards/PickerSetsScreen.tsx`. Replace `pickVariant` (lines ~80–91) and its long-press.
- Modify: `src/features/cards/PickerCardsScreen.tsx`. Replace the inline `onLongPress` sheet (lines ~115–127).

**Interfaces:**
- Consumes:
  - `addableVariants(current: string[]): string[]` from `src/lib/tcgdex/variants.ts`;
  - `addManualVariant(db, cardId, variant)` from `src/db/variantService.ts`;
  - `SheetSpec` from `src/features/checklist/OptionSheet.tsx`;
  - `variantLabel` from `src/features/cards/variantLabels`.
- Produces:
  ```ts
  // src/lib/picker/variantSheet.ts
  export interface PickerVariantSheetModel {
    chooseVariants: string[];   // existing variants to place with; [] when not offered
    addable: string[];          // variants Add variant… would list; [] hides the option
    placeAfterAdd: boolean;     // = canChooseVariant
  }
  export function pickerVariantSheet(
    variants: string[], canChooseVariant: boolean,
  ): PickerVariantSheetModel | null; // null = long-press does nothing

  // src/features/cards/usePickerVariantMenu.ts
  export function usePickerVariantMenu(opts: {
    canChooseVariant: boolean;
    pick: (card: CardRow, variant?: string) => Promise<void>;
  }): { sheet: SheetSpec | null; closeSheet: () => void; onLongPress: (card: CardRow) => void };
  ```

- [ ] **Step 1: Write the failing tests** in `variantSheet.test.ts`:
  - `pickerVariantSheet(['normal','holo'], true)` → `chooseVariants: ['normal','holo']`, `addable` = the known variants minus those two, `placeAfterAdd: true`.
  - `pickerVariantSheet(['normal'], true)` → `chooseVariants: []` (one variant gives no choice), `addable` non-empty.
  - `pickerVariantSheet(['normal','holo'], false)` → `chooseVariants: []`, `addable` non-empty, `placeAfterAdd: false`.
  - With **every** known variant, `canChooseVariant: true` → `chooseVariants` = all of them, `addable: []`.
  - With every known variant, `canChooseVariant: false` → `null`.
  - `pickerVariantSheet([], true)` → `chooseVariants: []`, `addable` = every known variant.
  - Build "every known variant" with `addableVariants([])`, not a hard-coded list.
- [ ] **Step 2: Run** `npx jest src/lib/picker`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `pickerVariantSheet`.**
  - `chooseVariants` = `variants` when `canChooseVariant && variants.length >= 2`, else `[]`.
  - `addable` = `addableVariants(variants)`.
  - Return `null` when both lists are empty.
- [ ] **Step 4: Run** `npx jest src/lib/picker`. Expected: PASS.
- [ ] **Step 5: Implement `usePickerVariantMenu`**, modelled on `src/features/checklist/useVariantMenu.ts`.
  - **First sheet:**
    - title `card.name`, message "Choose a variant";
    - one option per `chooseVariants` (label `variantLabel(v)`, calls `pick(card, v)`);
    - then, if `addable` is non-empty, an option "Add variant…" that calls `setSheet(addSheet)`.
  - **Add sheet:**
    - title "Add variant", message "For variants TCGdex doesn't list.";
    - one option per `addable`. Each awaits `addManualVariant(db, card.id, v)`, then calls `pick(card, v)` only when `placeAfterAdd`.
    - Passing the pre-add `CardRow` is safe: `placeIntoSlot` and `pickCard` use the given variant directly.
  - **On a failed add:**
    - `console.warn('[picker] variant add failed', errorSummary(e))`;
    - `Alert.alert('Variant not changed', 'Something went wrong. Please try again.')`;
    - do not pick.
  - A `null` model → no-op.
- [ ] **Step 6: Wire both picker screens to the hook.**
  - Keep each screen's own `pick` (its double-tap guard and its navigation: `goBack` vs `pop(2)`).
  - Pass `pick` and `canChooseVariant` to the hook.
  - Render its `sheet` through the existing `OptionSheet`. Remove the screens' now-unused local sheet state if nothing else uses it.
- [ ] **Step 7: Verify.** Run `npx tsc --noEmit && npm test && npm run lint`. Expected: all clean (2 existing lint warnings).
- [ ] **Step 8: Commit** with `feat: add variant from the add-card picker long-press`.

### Task 2: Download-screen gate

**Files:**
- Create: `src/lib/onboarding/tourGate.ts`
- Test: `src/lib/onboarding/__tests__/tourGate.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type DownloadState = 'running' | 'succeeded' | 'error' | 'partial';
  export type StripState = 'progress' | 'ready' | 'paused';
  export interface TourGateView { show: 'tour' | 'download'; strip: StripState | null }
  export function tourGateView(tourOpen: boolean, download: DownloadState): TourGateView;
  export function shouldFinishOnboarding(tourOpen: boolean, download: DownloadState): boolean;
  ```

- [ ] **Step 1: Write the failing tests.** Use a `test.each` table covering all 8 combinations:

  | tourOpen | download | show | strip | finish |
  |---|---|---|---|---|
  | true | running | tour | progress | false |
  | true | succeeded | tour | ready | false |
  | true | error | tour | paused | false |
  | true | partial | tour | paused | false |
  | false | running | download | null | false |
  | false | succeeded | download | null | true |
  | false | error | download | null | false |
  | false | partial | download | null | false |

- [ ] **Step 2: Run** `npx jest src/lib/onboarding/__tests__/tourGate`. Expected: FAIL.
- [ ] **Step 3: Implement both functions** to match the table.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat: add onboarding tour gate logic`.

### Task 3: Tour copy and the shared pager (concept pages)

**Files:**
- Create: `src/lib/onboarding/tourPages.ts`
- Test: `src/lib/onboarding/__tests__/tourPages.test.ts`
- Create: `src/features/onboarding/TourPager.tsx`
- Create: `src/features/onboarding/TourPageView.tsx`
- Create: `src/features/onboarding/visuals/index.tsx`. Map `TourVisual` → component. In this task every visual renders the page's icon large; Task 4 replaces them.

**Interfaces:**
- Produces:
  ```ts
  // src/lib/onboarding/tourPages.ts (no React imports)
  export type TourVisual = 'none' | 'binderKinds' | 'addCard' | 'stackVariants'
    | 'pageTools' | 'colourGroups' | 'stats' | 'moveList';
  export interface TourPageCopy { key: string; icon: string; title: string; body: string; visual: TourVisual }
  export const TOUR_PAGES: readonly TourPageCopy[];
  export const MAX_TITLE_LENGTH = 28;
  export const MAX_BODY_LENGTH = 300;

  // src/features/onboarding/TourPager.tsx
  export function TourPager(props: { onClose: () => void; footer?: React.ReactNode }): JSX.Element;
  ```

- [ ] **Step 1: Write the failing tests** in `tourPages.test.ts`:
  - 13 pages, keys unique, `TOUR_PAGES[0].key === 'welcome'` and the last key is `'settings'`.
  - Every title is non-empty and ≤ `MAX_TITLE_LENGTH`. Every body is non-empty and ≤ `MAX_BODY_LENGTH`.
  - Must-explain points (lowercase `includes` checks):
    - the `checklists` body mentions "long-press" and "add variant";
    - the `import` body mentions "checklist" and "owned";
    - the `addCard` body mentions "long-press" and "add variant";
    - the `colourGroups` body mentions "colour group";
    - the `stats` body mentions "template" and "collection";
    - keys `mirrorCapture` and `physicalResort` exist.
  - Visuals by key:
    - `binderKinds` → `binderKinds`
    - `addCard` → `addCard`
    - `stackVariants` → `stackVariants`
    - `pageTools` → `pageTools`
    - `colourGroups` → `colourGroups`
    - `stats` → `stats`
    - `physicalResort` → `moveList`
    - all others → `none`
- [ ] **Step 2: Run** `npx jest src/lib/onboarding/__tests__/tourPages`. Expected: FAIL.
- [ ] **Step 3: Write `TOUR_PAGES`.**
  - Use the spec's page table order, with keys `welcome, binderKinds, checklists, import, addCard, stackVariants, pageTools, colourGroups, stats, mirrorCapture, physicalResort, backups, settings`.
  - Write each body from the spec's gist, including every **bold** must-explain point.
  - Check every gesture and label against the code before writing it:
    - ☑ / ⚙ / ＋ in the `BinderListScreen` header;
    - the ⋯ row menus (`BinderListScreen.tsx:170-226`);
    - the page tools (`BinderScreen.tsx:336`);
    - PNG export (`BinderPager.tsx:228`);
    - the Import button in the `ChecklistSetsScreen` header;
    - the pocket menu's "Colour group…" (`colourGroupMenu.ts`);
    - the stats header button.
  - Variant examples: "Unlimited", "Unlimited Holo".
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Build the components.**
  - **`TourPageView`:** icon, visual, title, body. The body area is a `ScrollView`, so long copy scrolls on small screens.
  - **`TourPager`** owns layout and buttons only, never download logic:
    - a horizontal `FlatList` over `TOUR_PAGES`, with `pagingEnabled`, page width = window width, and the page index tracked from `onMomentumScrollEnd`;
    - a step counter "Step N of 13";
    - dots;
    - **Skip** (calls `onClose`) on every page but the last;
    - **Next** (scrolls to index + 1), or **Done** on the last page (calls `onClose`);
    - `footer` rendered below the buttons;
    - safe-area padding via `useSafeAreaInsets` from `react-native-safe-area-context` (already installed, ~5.6.0). On the first-launch path there is no `SafeAreaProvider` above it, so wrap `TourPager`'s content in its own `SafeAreaProvider` (or confirm one exists).
- [ ] **Step 6: Verify.** Run `npx tsc --noEmit && npm test && npm run lint`. Expected: clean.
- [ ] **Step 7: Commit** with `feat: add onboarding tour pager and copy`.

### Task 4: Mock-up visuals

**Files:**
- Create: `src/features/onboarding/visuals/sampleData.ts`. Typed `GridPocket[]` builders: placeholder faces, `imageSmallUri: null`.
- Create one file each under `src/features/onboarding/visuals/`:
  - `BinderKindsVisual.tsx`
  - `AddCardVisual.tsx`
  - `StackVariantsVisual.tsx`
  - `PageToolsVisual.tsx`
  - `ColourGroupsVisual.tsx`
  - `StatsVisual.tsx`
  - `MoveListVisual.tsx`
- Modify: `src/features/onboarding/visuals/index.tsx`. Map each `TourVisual` to its component.

**Interfaces:**
- Consumes:
  - `PageGrid` and `GridPocket` (`src/features/binders/PageGrid.tsx`; props `layout`, `pockets`, `pocketWidth`, optional `highlightSlotId`; no handlers passed);
  - `TourVisual` from Task 3.
- Produces: each visual is `(props: { width: number }) => JSX.Element`. `width` is the content width the visual must fit.

- [ ] **Step 1: Build `sampleData.ts`**, with typed builders for:
  - a collection page;
  - a template page (mixed `template.filled` true/false);
  - an empty-pocket page.
  - Pocket width derives from `width` and the 3x3 layout.
- [ ] **Step 2: Build the still visuals**, as the spec's page table describes:
  - **`BinderKindsVisual`:** two small `PageGrid`s, template beside collection.
  - **`AddCardVisual`:** a grid with `highlightSlotId` on the empty pocket.
  - **`PageToolsVisual`:** a grid plus callout labels for the page-tools and export buttons.
  - **`StatsVisual`:** an "Owned 45 / 120" row and two card rows with prices.
  - **`MoveListVisual`:** three rows like "Page 1, pocket 3 → Page 2, pocket 1".
- [ ] **Step 3: Build the two looping visuals.**
  - **`StackVariantsVisual`:** two pockets slide together into one with a variant badge, hold, reset. The loop is about 3s, using `withRepeat`/`withSequence`.
  - **`ColourGroupsVisual`:** static colour chips in `GroupChipStrip`'s style (do NOT import it), plus a row of coloured blocks that settle into groups, on a loop of about 3s.
  - Both render the end frame still when `useReducedMotion()` is true.
- [ ] **Step 4: Check rendering in the Simulator** on iPhone SE, from a temporary Settings route or Task 6 if it is done first. Every page must fit, with no clipping or overlap.
- [ ] **Step 5: Verify.** Run `npx tsc --noEmit && npm test && npm run lint`. Expected: clean.
- [ ] **Step 6: Commit** with `feat: add onboarding tour mock-up visuals`.

### Task 5: Tour on the first-launch download screen

**Files:**
- Modify: `src/features/catalogue/OnboardingScreen.tsx`
- Create: `src/features/onboarding/DownloadStrip.tsx`

**Interfaces:**
- Consumes:
  - `tourGateView` and `shouldFinishOnboarding` (Task 2);
  - `TourPager` (Task 3);
  - `useSyncStore` (`message`, `done`, `total`), as today.
- Produces:
  ```ts
  export function DownloadStrip(props: {
    state: StripState; progress: number; message: string | null; onFix: () => void;
  }): JSX.Element;
  ```

- [ ] **Step 1: Widen the screen's state.**
  - Make `Outcome` = `DownloadState`.
  - On success, `start()` sets `'succeeded'` instead of calling `onFinished` directly.
  - Add `tourOpen` state (initially `true`). Retry sets `tourOpen` to `false`.
- [ ] **Step 2: Finish onboarding from one place.** Add an effect: when `shouldFinishOnboarding(tourOpen, outcome)` is true, call `onFinished()`. Guard it with a `useRef` so it runs once.
  - Keep `continueAnyway` as is (it is user-initiated from the download view).
- [ ] **Step 3: Render from `tourGateView`.**
  - `show === 'tour'` → `<TourPager onClose={() => setTourOpen(false)} footer={<DownloadStrip …/>} />`.
  - Otherwise → today's views:
    - running → the progress view;
    - error/partial → the Retry/Continue views;
    - succeeded → nothing extra (the effect finishes).
  - **`DownloadStrip`:**
    - `progress`: a thin bar plus the sync message;
    - `ready`: "Catalogue ready ✓";
    - `paused`: "Download paused · Fix". The whole strip is tappable and calls `onFix`, which closes the tour.
- [ ] **Step 4: Verify.** Run `npx tsc --noEmit && npm test && npm run lint && npx expo export --platform ios`. Expected: clean, and the export bundles.
- [ ] **Step 5: Check in the Simulator.** Use a fresh install (delete Expo Go's app data or reset the Simulator):
  - The tour shows during the download.
  - Finishing the tour before the download ends → the progress view, then the app.
  - Letting the download finish mid-tour → "Catalogue ready ✓", and Done opens the app.
  - Airplane mode mid-download → "Download paused · Fix" → Retry/Continue.
- [ ] **Step 6: Commit** with `feat: show the onboarding tour during the catalogue download`.

### Task 6: Replay from Settings

**Files:**
- Create: `src/features/onboarding/TourScreen.tsx`
- Modify: `src/navigation/types.ts`. Add `Tour: undefined;`.
- Modify: `App.tsx`. Register `<Stack.Screen name="Tour" component={TourScreen} options={{ presentation: 'fullScreenModal', headerShown: false }} />`.
- Modify: `src/features/settings/SettingsScreen.tsx`. Add a row "Replay app tour" with the chevron, first in the Backups/Export group, styled like those rows.

**Interfaces:**
- Consumes: `TourPager` (Task 3).
- Produces: route `Tour`. `TourScreen` renders `<TourPager onClose={navigation.goBack} />` with no footer.

- [ ] **Step 1: Implement the four changes above.**
- [ ] **Step 2: Verify.** Run `npx tsc --noEmit && npm test && npm run lint && npx expo export --platform ios`. Expected: clean.
- [ ] **Step 3: Check in the Simulator.**
  - Settings → Replay app tour → swipe through → Done returns to Settings.
  - Skip on page 3 returns too.
- [ ] **Step 4: Commit** with `feat: replay the onboarding tour from Settings`.

### Task 7: Docs and Simulator checklist (Haiku subagent, handed facts as files)

**Files:**
- Create: `docs/superpowers/plans/2026-12-21-step8e-simulator-checklist.md`
- Modify: `docs/idea.md` (amend D50), `docs/architecture.md` (the `src/features/onboarding/` folder, `src/lib/onboarding/`, `src/lib/picker/`, the `Tour` route, the onboarding flow in step 2 of the startup section), `PROGRESS.md`.

- [ ] **Step 1: Hand the Haiku subagent the facts as files:**
  - the spec;
  - `git log --oneline master..HEAD`;
  - the test-run summary.
- [ ] **Step 2: The checklist covers:**
  - every Task 5 and Task 6 Simulator check;
  - reduce-motion stills (Settings → Accessibility → Reduce Motion);
  - iPhone SE fit for all 13 pages;
  - copy accuracy (each gesture named on a page works as described);
  - picker Add variant on a collection binder (lands with the right badge);
  - picker Add variant on a master-mode template extra;
  - picker Add variant on a complete-mode extra (variant added, nothing placed, picker stays);
  - the checklist's Add variant still works.
- [ ] **Step 3: Update the docs.**
  - D50 amendment: mock-ups + icon pages; no auto-show for existing installs; picker Add variant added at the user's request on 2026-12-21.
- [ ] **Step 4: Commit** with `docs: record step 8e onboarding tour`.

---

After Task 7, per CLAUDE.md:
1. **Stop** and ask the user to clear the conversation.
2. Run one code review, plus `security-auditor`, because Task 1 writes user data (manual variants).
3. Show the findings with a recommendation each.
4. `pr-writeup` after another clear. The user merges after the Simulator check.
