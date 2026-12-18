# Step 8a: Fixes and Android readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the known defects and review leftovers (backlog #21, #22, #24–#26, #28, #29, #33–#37, deferred minors) before 8b–8d and the device pass.

**Architecture:** Each fix is a small change in the existing layer it belongs to (`src/lib/` pure logic, `src/db/` services, `src/features/` UI). No schema change, no new dependency.

**Tech Stack:** Expo SDK 54, TypeScript strict, Drizzle + expo-sqlite (sync transactions), Jest (`node:sqlite` helper for DB tests).

**Spec:** `docs/superpowers/specs/2026-12-18-step8a-fixes-design.md`

## Global Constraints

- Expo Go SDK 54; no new dependencies; no migration in 8a.
- Transactions are synchronous callbacks (`db.transaction((tx) => { … })`); nothing inside may await.
- Alerts never show raw error text; log `errorSummary(e)` only.
- Menus with more than three choices use `OptionSheet` (`src/features/checklist/OptionSheet.tsx`).
- Pure logic in `src/lib/` with no React imports; Jest tests next to it in `__tests__/`.
- Never edit `src/lib/import/__tests__/groundTruth.test.ts`. Never run prettier or other formatters.
- Bug fixes get a reproducing test first. Run `npx tsc --noEmit`, `npm test`, `npm run lint` before each commit.
- Conventional commits, one logical change each, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Duplicating a collection binder of 5,000+ pockets must succeed, or show an alert and leave no half-copied binder.
2. Colour work must not start at app start, after onboarding, after a placement, after an import or after a restore; it must start when a Colour preview opens and only cover that binder.
3. A restore of a backup file larger than the cap, or with a page that has fewer pockets than its layout, is refused before anything is written.
4. Template restore Apply after the binder changed (a pocket toggled between preview and Done) must refuse, not apply a different plan.
5. Page turns, drag edge auto-flip and the page-turn animation behave exactly as before in both binder kinds after the pager refactor.

---

### Task 1: Binder list menus → OptionSheet (#37)

**Files:**
- Modify: `src/features/binders/BinderListScreen.tsx` (menus at lines ~33, 88, 102, 115)
- Sweep: every `Alert.alert(` in `src/features/**` with more than three buttons (cancel included)

**Interfaces:**
- Consumes: `OptionSheet({ sheet: SheetSpec | null, onClose })`, `SheetOption`, `SheetSpec` from `src/features/checklist/OptionSheet.tsx`.

- [ ] **Step 1:** Replace the collection actions alert (7 buttons), the "Re-sort your physical binder by" strategy alert (6) and the template actions alert (5) with one `OptionSheet` state on the screen (`const [sheet, setSheet] = useState<SheetSpec | null>(null)`). Same option labels and order; "Delete" stays destructive styling if `SheetOption` supports it; Cancel = close.
- [ ] **Step 2:** `grep -rn "Alert.alert(" src/features` and convert any other alert with > 3 buttons the same way. List what you converted in the commit body.
- [ ] **Step 3:** `npx tsc --noEmit && npm run lint` → clean.
- [ ] **Step 4:** Commit `fix: use bottom sheets for binder list menus with more than three choices`.

### Task 2: Large binder create / duplicate (#36)

**Files:**
- Modify: `src/db/binders.ts` (`createBinder` ~L12, `duplicateBinder` ~L88)
- Modify: `src/features/binders/BinderListScreen.tsx` (Duplicate option)
- Test: `src/db/__tests__/largeBinders.test.ts` (new)

**Interfaces:**
- Produces: `insertInChunks<T>(tx: Tx, table, rows: T[], chunkSize: number): void` in `src/db/binders.ts` (not exported beyond the module unless Task 3 of 8b needs it); chunk size = one page's slots (`layoutSpec(layout).slotsPerPage`) for slots, 500 rows for pages.

- [ ] **Step 1: Failing tests** in `largeBinders.test.ts` with the node:sqlite helper:
  - `duplicateBinder copies a 5,000-pocket collection binder` → copy has the same page count and 5,000 slots with the same `card_id`/`variant` per (page_index, slot_index).
  - `createBinder creates a binder of 5,000 pockets` (pages = ceil(5000 / slotsPerPage) for `3x3`).
  - `duplicateBinder leaves nothing behind when an insert fails` → force a failure (e.g. a slot row with a duplicate id injected via a spy on `randomUUID` returning a repeat) and assert no binder/page/slot rows for the copy exist.
- [ ] **Step 2:** `npx jest src/db/__tests__/largeBinders.test.ts` → the 5,000-pocket tests FAIL (too many SQL variables).
- [ ] **Step 3:** Insert pages and slots per chunk inside the existing single synchronous transaction in both functions.
- [ ] **Step 4:** In `BinderListScreen`, Duplicate calls `duplicateBinder` in a try/catch: on failure `console.warn('duplicate failed', errorSummary(e))` and `Alert.alert("Couldn't duplicate this binder. Please try again.")`.
- [ ] **Step 5:** Tests pass; tsc, lint clean. Commit `fix: create and duplicate very large binders one page at a time`.

### Task 3: Lazy colour work (#35)

**Files:**
- Modify: `src/features/colour/colourQueue.ts` (`requestColourWork` ~L106)
- Modify: `src/db/colourService.ts` (`listColourTodos`)
- Modify: `src/db/hooks.ts` (L118, L130), `src/features/cards/placement.ts` (L102), `src/features/import/ImportScreen.tsx` (L110), `src/features/backup/BackupsScreen.tsx` (L140), `src/features/binders/OrganizePreviewScreen.tsx` (L246)
- Test: `src/db/__tests__/colourService.test.ts`, `src/features/colour/__tests__/colourQueue.test.ts`

**Interfaces:**
- Produces: `listColourTodos(db: Db, opts: { binderId: string; limit: number }): Promise<ColourTodo[]>` (binder filter required; works for any binder kind: it joins `slots → pages` on `binder_id` and takes distinct non-null `card_id`s). `requestColourWork(db: Db, binderId: string): void`: the queue drains only that binder's todos; a call for another binder switches the target after the current batch.

- [ ] **Step 1: Failing tests:**
  - colourService: `listColourTodos only returns cards in the given binder` (two binders, cards in each; template binder cards are returned too when its id is passed).
  - colourQueue: `requestColourWork(db, 'b1') processes only b1's todos`; `a second request for b2 switches target after the current batch`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Remove the calls in `hooks.ts`, `placement.ts`, `ImportScreen.tsx`, `BackupsScreen.tsx` (restore still clears the cache per D43, but starts nothing). `OrganizePreviewScreen` calls `requestColourWork(db, binderId)` only when the chosen strategy is `colour-gradient`.
- [ ] **Step 4:** expo-image cache: check whether `Image.getCachePathAsync(url)` exists in the installed `expo-image` (`node_modules/expo-image/build/Image.d.ts`). If it does, `fetchImageBytes` first tries reading the cached file (`FileSystem.readAsStringAsync(path, { encoding: 'base64' })`) and falls back to the download; keep the 512 KB / 1 MP limits (D43) on both paths. If it doesn't exist, skip and say so in the commit body.
- [ ] **Step 5:** Tests pass; tsc, lint. Commit `perf: start colour work when a Colour preview opens, for that binder only`.

### Task 4: Atomic writes audit (deferred minor: async transactions)

The 2026-12-18 recon found no `transaction(async` left in `src/db` (slots, importService, stackingService use sync callbacks; collectionService works inside the caller's tx). This task proves it and closes the item.

**Files:**
- Test: `src/db/__tests__/atomicWrites.test.ts` (new)

- [ ] **Step 1:** `grep -rn "transaction(async" src` → no hits outside tests. Also grep for service functions that run two or more writes with `await db.` outside a transaction (in `slots.ts`, `collectionService.ts`, `importService.ts`, `stackingService.ts`, `templateService.ts`, `variantService.ts`); list any found.
- [ ] **Step 2:** Write rollback tests for the multi-step writes: `applyImport rolls back pockets when the collection write fails`, `swapSlotContents leaves both pockets unchanged when the second update fails`, `setStacking(on) rolls back pocket merges when the setting write fails` (force failure with a `jest.spyOn` on the tx or a constraint violation).
- [ ] **Step 3:** If a test fails or Step 1 found a non-atomic path, convert it to one synchronous transaction; re-run.
- [ ] **Step 4:** Commit `test: prove multi-step writes roll back on failure` (or `fix: …` if code changed).

### Task 5: Import and network hardening (#21 part, deferred minors)

**Files:**
- Modify: `src/features/import/ImportScreen.tsx` (~L71–78), `src/lib/import/limits.ts`, `src/lib/import/display.ts` (or wherever shown text is built), `src/lib/tcgdex/api.ts`, `src/lib/tcgdex/graphql.ts`
- Test: `src/lib/import/__tests__/limits.test.ts`, `src/lib/import/__tests__/display.test.ts`, `src/lib/tcgdex/__tests__/api.test.ts`, `graphql.test.ts`

**Interfaces:**
- Produces: `stripInvisible(text: string): string` in `src/lib/text.ts` (removes U+200B, U+2060, U+FEFF); `MAX_TCGDEX_RESPONSE_BYTES = 2 * 1024 * 1024` in `src/lib/tcgdex/api.ts`.

- [ ] **Step 1: Failing tests:** `stripInvisible removes zero-width characters` (`'Pi​ka⁠chu﻿'` → `'Pikachu'`); import display text of a row name containing them shows without them; `api rejects a response body larger than 2 MB` (mock fetch with a large `content-length` and with a large body and no header); `graphql error logs are truncated to 200 characters`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Size check reads the body as text first (`res.text()`, check `length`, then `JSON.parse`).
- [ ] **Step 4:** ImportScreen: get the on-disk size with `FileSystem.getInfoAsync(asset.uri)` and use it (not `asset.size`) for the 5 MB check; delete the cached copy (`FileSystem.deleteAsync(asset.uri, { idempotent: true })`) in a `finally` after reading.
- [ ] **Step 5:** Tests, tsc, lint. Commit `fix: harden import file handling and TCGdex responses`.

### Task 6: Backup and restore hardening (#21 part, #24, deferred minors)

**Files:**
- Modify: `src/lib/backup/validate.ts` (`checkReferences` ~L452, layout/pocket checks ~L478), `src/db/backupService.ts` (restore read ~L155, `restoreBackup` ~L195), `src/lib/backup/repair.ts`, `src/features/backup/BackupsScreen.tsx`
- Test: `src/lib/backup/__tests__/validate.test.ts`, `src/lib/backup/__tests__/repair.test.ts`, `src/db/__tests__/backupRestore*.test.ts` (existing file that covers restore)

- [ ] **Step 1: Failing tests:**
  - `parseBackup refuses a file over 50 MB` (check first whether a size check already exists in `parseBackup`; if it does with another limit, set it to 50 MB and keep its wording; the file read in `backupService` checks `getInfoAsync(uri).size` before reading).
  - `parseBackup refuses a page with fewer pockets than its layout` (a `3x3` page with 8 slots).
  - `checkReferences refuses dex_number on a collection binder's pocket`, `… seen_card_id on a collection binder's pocket`, `… dex_number on a set or artist template's pocket` (only `pokedex` templates may have `dex_number`).
  - `the startup repair refuses (skips with a log) a stored value above its bound` — read `repair.ts` to find the unbounded quantity; bound = `MAX_ROWS` from validate.
  - `a failed restore shows the pre-restore backup's readable reason` — when the self-check throws a `UserFacingError`, `BackupsScreen` shows its message instead of the generic text (test at the service level: `restoreBackup` rethrows the `UserFacingError` unchanged).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Tests, tsc, lint.
- [ ] **Step 5:** Commit `fix: tighten backup validation and restore errors`.

### Task 7: Collection-binder guards and template restore fingerprint (#25, #26)

**Files:**
- Modify: `src/db/importService.ts` (`applyImport`), `src/db/binders.ts` (`duplicateBinder`), mirror capture service (find via `MirrorCaptureScreen` imports), `src/db/stackingService.ts`, `src/db/templateService.ts` (`computeTemplateRestorePlan` ~L569, `applyTemplateRestore` ~L602), `src/features/binders/MoveListScreen.tsx`
- Test: `src/db/__tests__/templateRestore*.test.ts` (existing), `src/db/__tests__/binderGuards.test.ts` (new or existing)

**Interfaces:**
- Consumes: `assertCollectionBinder(binder)` from `src/db/binderGuards.ts`; `pocketFingerprint` from `src/lib/binder/fingerprint.ts`.
- Produces: `computeTemplateRestorePlan(db, binderId): Promise<MovePlan & { fingerprint: string }>`; `applyTemplateRestore(db, binderId, expectedFingerprint: string): Promise<'applied' | 'stale'>`. The guard goes into `applyImport`, `duplicateBinder` (templates have no Duplicate option, D29), mirror capture and stacking.

- [ ] **Step 1: Failing tests:** `applyImport refuses a template binder`, `duplicateBinder refuses a template binder`, `mirror capture write refuses a template binder`, `setStacking refuses a template binder`; `applyTemplateRestore returns 'stale' when a pocket changed after the plan was computed` and writes nothing; `returns 'applied' with the matching fingerprint`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; the fingerprint is computed from the pockets the plan was built from and re-read inside the apply transaction.
- [ ] **Step 4:** `MoveListScreen` passes the fingerprint; on `'stale'` it shows the existing stale warning flow ("This binder changed after the move list was made…").
- [ ] **Step 5:** Tests, tsc, lint. Commit `fix: guard collection-only writes and apply the shown template restore plan`.

### Task 8: Shared price-refresh helper and step 6 leftovers (#33, #34)

**Files:**
- Create: `src/lib/prices/refreshRunner.ts`; Test: `src/lib/prices/__tests__/refreshRunner.test.ts`
- Modify: `src/features/template/useTemplateStats.ts`, `src/lib/currency.ts` (`parseRatesResponse` L59), `src/features/template/TemplateStatsScreen.tsx`, `src/features/binders/StatsScreen.tsx`

**Interfaces:**
- Produces (8c reuses it): `createPriceRefreshRunner(deps: { refresh: (ids: string[], signal: AbortSignal) => Promise<void>; reload: () => void; batchSize: number; coalesceMs: number }): { start(ids: string[]): void; cancel(): void; state(): { done: number; total: number; failed: boolean } }`. Behaviour: batches ids (no id fetched twice across a cancel + restart while a batch is in flight), coalesces reloads to at most one per `coalesceMs`, always reloads once at the end, `failed` set when any batch throws, `cancel` aborts and stops reloads.

- [ ] **Step 1: Failing tests** (fake timers): batches of `batchSize`; `cancel then start again does not fetch an in-flight batch twice`; `reloads are coalesced`; `final reload after the last batch`; `failure sets failed and still reloads`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement and make `useTemplateStats` use it (behaviour unchanged otherwise).
- [ ] **Step 4:** #34: test `parseRatesResponse returns null for an empty rates object` → make it so (`parsed.length === 0` → null). Template stats for a scope with no pockets reads "Nothing in this scope yet" instead of "0 / 0 pockets". `StatsScreen` with a binder id that doesn't exist renders "This binder no longer exists." (centered text).
- [ ] **Step 5:** Tests, tsc, lint. Commit `refactor: extract the price refresh runner and fix step 6 leftovers`.

### Task 9: Template setup sections helper and snapshot script (#28, #22)

**Files:**
- Create: `src/lib/template/setupSections.ts`; Test: `src/lib/template/__tests__/setupSections.test.ts`
- Modify: `src/features/template/TemplateSetupScreen.tsx` (and/or `SetScopePicker.tsx`, wherever the set sections are built inline), `scripts/import-catalogue-snapshot.sh`

- [ ] **Step 1:** Move the inline section-building code into `buildSetupSections(...)` with the same input/output types the screen uses today; write tests pinning current behaviour (series grouping, order, Pocket sets absent, empty input → []).
- [ ] **Step 2:** Tests pass against the moved code; screen imports the helper. tsc, lint.
- [ ] **Step 3:** Script: accept the DB path as `$1`; without it, `find` and fail with a message if 0 or >1 DBs match.
- [ ] **Step 4:** Commit `refactor: move template setup sections into a tested helper` and `chore: make the snapshot script pick an explicit database`.

### Task 10: Shared pager for both binder screens (#29)

**Files:**
- Create: `src/features/binders/BinderPager.tsx`
- Modify: `src/features/binders/BinderScreen.tsx`, `src/features/template/TemplateBinderView.tsx` (and `useBinderSpread.ts` / `useTemplateSpread.ts` only if the pager state lives there)

**Interfaces:**
- Produces: `BinderPager` owning the page index, swipe/page-turn gesture, `PageTurnOverlay` and the "Page N / M" control; screens pass `pageCount`, `renderSpread(index)`, `onPageLabelPress?`, and the drag edge-flip hook BinderScreen needs (expose `flipTo(index)` via ref or prop). Exact props are the implementer's call; behaviour must be identical.

- [ ] **Step 1:** Read both pagers, list every behaviour (swipe threshold, page-turn overlay, edge auto-flip during drag, page label tap opening page tools, jump after Apply animation, initial page) in the commit body.
- [ ] **Step 2:** Extract; both screens use it. No visual change.
- [ ] **Step 3:** tsc, lint, `npm test`, `npx expo export --platform ios` → bundles.
- [ ] **Step 4:** Commit `refactor: share one pager between collection and template binders`.

### Task 11 (inline, docs): Decisions, docs and Simulator checklist

**Files:** `docs/idea.md`, `CLAUDE.md`, `PROGRESS.md`, `docs/architecture.md`, `docs/superpowers/plans/2026-12-18-step8-simulator-checklist.md` (new)

- [ ] **Step 1:** `docs/idea.md`: record D44+ (step 8 split into 8a–8e and device pass; the user's 2026-12-18 backlog verdicts: Tier A–D, colour full-art tier, search, home page, 4x3, CSV export, stats sort, collection-binder prices scope change, flexible templates + master set by Pokémon + hand-added cards, onboarding tour, star/wishlist idea and a "catalogue/image speed and missing set images (Pitch Black, MEP promos)" item added to the backlog next to #10/#15, foreign cards and landscape Phase 2+, physical re-sort practicality judged in the device pass). Mark #21, #22, #24–#26, #28, #29, #33–#37 and the fixed deferred minors done (struck through, dated).
- [ ] **Step 2:** CLAUDE.md roadmap item 8 → 8a–8e + device pass with statuses; PROGRESS.md top section for 8a; architecture.md notes (lazy colour trigger, pager, refresh runner).
- [ ] **Step 3:** Simulator checklist section "8a" with exact taps: bottom sheets on the binder list (collection menu, physical re-sort picker, template menu); duplicate "4b test" (same page count and cards); relaunch the app and confirm no colour status line appears until a Colour preview is opened, then it appears; template "Restore order" still opens its move list and "Done" applies it; page turns and drag edge auto-flip in a collection binder, swiping in a template binder; a CSV import and a backup restore still work. Only checks the app can actually reach.
- [ ] **Step 4:** Commit `docs: record step 8 decisions and the 8a checklist`.

### Finish

- [ ] Whole-branch review (superpowers code-reviewer template), `security-auditor` on the branch diff, `test-writer` edge-case pass. Fix Critical/Important; list the rest in the PR body.
- [ ] tsc, `npm test`, lint, `npx expo export --platform ios` green.
- [ ] Push `chore/step8a-fixes`, open the PR against `master` with `/pr-writeup:pr-writeup` conventions. Do not merge.
