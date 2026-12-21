# Step 8c Prices on Collection Binders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (one Sonnet agent runs the whole plan, per the handoff). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A collection binder's owned list shows each pocket's market price, an estimated total with an "as of" date, and the 8b sort control, with prices refreshed in the background on open (D46).

**Architecture:** Reuse the template stats pipeline. `createPriceRefreshRunner` gets the 8a carry-over fixes; the runner + currency wiring moves out of `useTemplateStats` into one generic hook that both stats screens use; `loadOwnedList` reads stored prices; a pure `ownedValue` sums them; `OwnedListScreen` swaps its By set / Newest first toggle for the six-option stats sort.

**Tech Stack:** Expo SDK 54, React Native, TypeScript strict, Drizzle + expo-sqlite (tests on `node:sqlite`), Jest. No new dependencies, no schema change.

**Spec:** `docs/superpowers/specs/2026-12-18-step8c-collection-prices-design.md` (§2 Goals → Tasks 2-4, §2 Docs → Task 5). Project rules: `CLAUDE.md`. Carry-overs: `.superpowers/handoffs/pokebinder-handoff-2026-12-19.md` step 5.

## Global Constraints

- Commits: one logical change each, conventional, ending with a blank line then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push, merge, touch master, or rewrite history. Stay on `feat/step8c-collection-prices`.
- Never edit `src/lib/import/__tests__/groundTruth.test.ts`. No formatters (`prettier`, `eslint --fix`). No new dependencies.
- No schema change, so no migration and no `UPGRADES` entry. Prices are not backed up (unchanged).
- Prices: USD stored, converted once at display with `displayCost(usd, currency, rate)`; 24h TTL via `findStalePriceIds`; batches via `refreshPriceBatch` at `DEFAULT_BATCH_SIZE` (12); every runner passes `inFlight: priceRequestsInFlight`.
- A pocket's value is the market price of its placed variant (`slots.variant ?? 'normal'`), exact variant match only (no cheapest-variant fallback). Stacked "+" badge variants are never added (D23). Duplicates: fetched once (runner de-dupes ids), counted once per pocket.
- Unpriced = no `card_prices` row for that card + variant (covers never-checked and `price_variants = []`). Row shows `—`.
- Header copy exactly: `Estimated value: <total> · TCGplayer market prices, as of <oldest date>`; when some lack a price, `N cards without a price` (`1 card without a price` for one). Date is the oldest `fetchedAt` among the summed prices, `toLocaleDateString()`.
- Progress copy (both stats screens): `Updating prices… N of M`. Failure copy unchanged: `Couldn't update prices. Showing prices from <date>.` / `Couldn't update prices.`
- Sort options are `STATS_SORT_LABELS` unchanged; default `set-number`, rendered grouped by set (the old By set); `print-date` replaces Newest first. Sort choice is screen state only. Sheet title `Sort cards by`.
- No cost-to-complete on collection binders. No prices in checklists, picker, binder pages or home.
- Alerts/UI never show raw error text: log `errorSummary(e)` with a `[owned]` / `[template]` tag.

## Review Focus

- A reload that throws or rejects mid-run (DB busy, binder deleted while open): must go to `onError`, never an unhandled rejection, and the run continues. Test in Task 1.
- Leaving the screen mid-run, then reopening: `state()` reads idle after cancel, the reopened run waits for the in-flight batch instead of refetching it (shared `priceRequestsInFlight`). Test in Task 1.
- The same card in several pockets, one with a variant that has no price: counted per pocket, the unpriced one adds 0 and counts in "without a price". Test in Task 2.
- A pocket with a `null` variant, or a card owned in other variants elsewhere (stacking on): priced as `normal` / only the placed variant. Test in Task 2.
- A binder emptied or deleted while the list is open: reload failure is logged, the screen keeps the last rows; an empty binder shows "No cards in this binder yet." and makes no request (runner `start([])`). Covered by Task 1's reload test and the existing empty-list test in Task 2.

---

### Task 1: Price runner carry-overs and the shared price hook

**Files:**
- Modify: `src/lib/prices/refreshRunner.ts`, `src/lib/prices/__tests__/refreshRunner.test.ts`
- Modify: `src/db/priceService.ts`, `src/db/__tests__/priceService.test.ts`
- Create: `src/features/prices/usePricedData.ts`, `src/features/prices/PriceStatusLines.tsx`
- Modify: `src/features/template/useTemplateStats.ts`, `src/features/template/TemplateStatsScreen.tsx`

**Interfaces:**
- Produces:
  - `usePricedData<T>(binderId: string, load: (db: Db, binderId: string) => Promise<T>, priceTargets: (data: T) => string[], logTag: string): PricedDataView<T>`. `load` and `priceTargets` must be module-level (stable) functions; the effect depends on `[binderId]` only.
  - `interface PricedDataView<T>`: exactly today's `TemplateStatsView` fields with `data: T | null` (`loadFailed, updatingPrices, progress, failed, currency, rate, pickCurrency, currencySheet, closeCurrencySheet`). `PriceProgress` moves here.
  - `PriceStatusLines({ updatingPrices, progress, failed, oldestDate }: { updatingPrices: boolean; progress: PriceProgress | null; failed: boolean; oldestDate: string | null })`: renders the progress line (or spinner while running before the first batch) and the failure line.
  - `useTemplateStats(binderId)` stays, now `usePricedData(binderId, loadTemplateStats, (d) => d.priceTargets, '[template]')`; `TemplateStatsView = PricedDataView<TemplateStatsData>`.

- [ ] **Step 1: Failing runner tests** in `refreshRunner.test.ts`:
  - `a rejecting mid-run reload goes to onError and the run continues`: `reload` rejects on its first call, `onError` is a `jest.fn()`; after all batches finish, `onError` was called with that error, every batch was fetched, and `runner.state().running` is false.
  - `a mid-run reload that throws synchronously goes to onError`: same with `reload: () => { throw err; }` on the first call only.
  - `cancel resets state() to idle`: start 3 ids (batchSize 2), finish one batch, `runner.cancel()`; `expect(runner.state()).toEqual({ running: false, done: 0, total: 0, failed: false })`.
- [ ] **Step 2: Run** `npx jest src/lib/prices/__tests__/refreshRunner.test.ts`; expect the 3 new tests to FAIL.
- [ ] **Step 3: Implement** in `refreshRunner.ts`: the mid-run `if (shouldReload()) void deps.reload();` becomes a call that catches both a synchronous throw and a rejection and passes either to `deps.onError` (wrap in `try` and attach `.catch` to the returned promise when it is one). `cancel()` sets `current = IDLE` as well as `activeRun = null`.
- [ ] **Step 4: Run** the runner tests; expect PASS.
- [ ] **Step 5: Remove `refreshCardPrices`** (and `RefreshPricesOptions`, `PriceRefreshResult`) from `priceService.ts`; it is test-only since 8a and duplicates the runner loop. Port the coverage in `priceService.test.ts` that is not already in the runner tests onto `findStalePriceIds` and `refreshPriceBatch`: de-duplicates ids, skips prices fresher than 24h, drops ids not in SQLite, reads > 500 ids (chunking), a batch stores prices and returns `{ fetched, failed }`. Drop cases that only test the loop (cancel, streak) since `refreshRunner.test.ts` covers them. Update the `priceRequestsInFlight` doc comment ("Template stats only (D19)" goes).
- [ ] **Step 6: Run** `npx jest src/db/__tests__/priceService.test.ts`; expect PASS.
- [ ] **Step 7: Extract `usePricedData`** from `useTemplateStats.ts` (serial-queue reload, coalesced runner with `RELOAD_INTERVAL_MS` 2000, `inFlight: priceRequestsInFlight`, rates refresh, saved currency set with the first data, currency `OptionSheet`). Log lines use `logTag`. Rewrite `useTemplateStats` as the thin wrapper; `TemplateStatsScreen` uses `PriceStatusLines` in `StatsHeader` (progress copy becomes `Updating prices… N of M`; everything else unchanged).
- [ ] **Step 7b:** `grep -rn "useTemplateStats\|TemplateStatsView\|PriceProgress" src` and fix any importer.
- [ ] **Step 8: Verify** `npx tsc --noEmit`, `npm test`, `npm run lint` (0 errors).
- [ ] **Step 9: Commit** in three: `fix: catch mid-run price reload errors and reset runner state on cancel` (runner + test), `refactor: drop test-only refreshCardPrices` (priceService + test), `refactor: share the price refresh hook between stats screens` (hook, status lines, template files).

### Task 2: Owned list reads stored prices and sums them

**Files:**
- Modify: `src/lib/binder/ownedList.ts`, `src/lib/binder/__tests__/ownedList.test.ts`
- Modify: `src/db/statsService.ts`, `src/db/__tests__/statsService.test.ts`

**Interfaces:**
- Produces:
  - `OwnedRow` gains `dexNumber: number | null` (lowest of `cards.nationalPokedexNumbers`, null when empty), `priceUsd: number | null`, `priceFetchedAt: Date | null`.
  - `interface OwnedValue { totalUsd: number; pricedCount: number; unpricedCount: number; oldestPriceAt: Date | null }`
  - `ownedValue(rows: readonly OwnedRow[]): OwnedValue` (pure; one row = one pocket).
  - `interface OwnedListData { rows: OwnedRow[]; priceTargets: string[] }`; `loadOwnedList(db: Db, binderId: string): Promise<OwnedListData>` (`priceTargets` = unique card ids of the rows). Still reads SQLite only.
  - `ownedSortItem(row: OwnedRow): StatsSortItem` in `ownedList.ts` (maps `releaseDate` → `setReleaseDate`).
  - `ownedNewestFirst` is deleted (replaced by `print-date`); `ownedBySet` stays.
- Consumes: `StatsSortItem` from `src/lib/template/statsSort.ts`.

- [ ] **Step 1: Failing pure tests** in `ownedList.test.ts` (update the `row()` helper with the new fields; delete the `ownedNewestFirst` cases):
  - `ownedValue sums every priced pocket, duplicates per pocket`: rows priced 2.5, 2.5 (same card), 10, null → `{ totalUsd: 15, pricedCount: 3, unpricedCount: 1 }`.
  - `oldestPriceAt is the oldest fetchedAt among priced rows`: priced rows fetched 2026-12-10 and 2026-12-18 plus an unpriced row → `oldestPriceAt` is 2026-12-10.
  - `empty rows`: `{ totalUsd: 0, pricedCount: 0, unpricedCount: 0, oldestPriceAt: null }`.
  - `ownedSortItem` maps `releaseDate` to `setReleaseDate` and keeps `priceUsd`, `dexNumber`, `name`, `number`, `setId`.
- [ ] **Step 2: Failing db tests** in `statsService.test.ts` (seed `card_prices` rows with raw SQL in the test, as `templateStatsService.test.ts` does):
  - `prices each pocket by its placed variant`: `sv1-1` normal 1.00 and reverse 4.00; pockets normal + reverse → rows priced 1 and 4 with their `fetchedAt`.
  - `a variant with no stored price is unpriced`: pocket `sv1-2` normal with only a holofoil price → `priceUsd: null`.
  - `a null slot variant is priced as normal`.
  - `stacked variants owned elsewhere are not added`: collection also owns `sv1-1` reverse, only a normal pocket → one row, price 1.
  - `priceTargets are the unique card ids`: two pockets of `sv1-1` → `['sv1-1']`.
  - Update existing tests for the `{ rows, priceTargets }` shape; keep `makes no network request` and the empty-binder test (`{ rows: [], priceTargets: [] }`).
- [ ] **Step 3: Run** `npx jest src/lib/binder src/db/__tests__/statsService.test.ts`; expect FAIL.
- [ ] **Step 4: Implement** `ownedValue`, `ownedSortItem`, and the `loadOwnedList` changes: read `card_prices` for the binder's card ids in chunks of 500 (`inArray`), key by `cardId + variant`; add `nationalPokedexNumbers` to the pocket select. Update the doc comment (prices are read here; requests come from the screen's runner).
- [ ] **Step 5: Keep `OwnedListScreen` compiling** with the smallest change: use `loaded.rows`, and replace the `ownedNewestFirst` call with `sortStatsItems(rows, 'print-date', ownedSortItem)`. Task 3 rewrites the screen.
- [ ] **Step 6: Run** the same jest command, `npx tsc --noEmit` and `npm run lint`; expect PASS.
- [ ] **Step 7: Commit** `feat: read stored prices into the collection binder owned list`.

### Task 3: Owned list screen with prices, total, progress and sort

**Files:**
- Modify: `src/features/binders/OwnedListScreen.tsx`

**Interfaces:**
- Consumes: `usePricedData`, `PriceStatusLines` (Task 1); `loadOwnedList`, `OwnedListData`, `ownedValue`, `ownedSortItem`, `ownedBySet` (Task 2); `sortStatsItems`, `STATS_SORT_LABELS`, `StatsSortKey`; `displayCost`; `OptionSheet`.

- [ ] **Step 1: Wire data**: `const view = usePricedData(binderId, loadOwnedList, (d) => d.priceTargets, '[owned]')` with `(d) => d.priceTargets` as a module-level function. Keep the existing load-failed, spinner and empty states and their copy.
- [ ] **Step 2: Header**: title stays `Cards`; `headerRight` is the currency button exactly as `TemplateStatsScreen`. List header shows the card count, then when `pricedCount > 0` the `Estimated value…` line (`displayCost(totalUsd, currency, rate)`) and the `N cards without a price` line when `unpricedCount > 0`; with no priced rows and not updating, `No prices yet`. Then `PriceStatusLines` with `oldestDate` from `oldestPriceAt`.
- [ ] **Step 3: Sort control**: replace the By set / Newest first toggle (delete `ToggleOption` and its styles) with `Sort: <label> ▾` opening an `OptionSheet` titled `Sort cards by` over `STATS_SORT_LABELS`. `set-number` renders the existing `SectionList` from `ownedBySet(rows)`; every other key renders a `FlatList` of `sortStatsItems(rows, key, ownedSortItem)` with the set name on each row. Memoise on `[data, sortKey]`.
- [ ] **Step 4: Rows**: right side shows the variant label and, below or beside it, `displayCost(priceUsd, currency, rate)` or `—` (tabular numbers, as `rowPrice` in the template screen). Rows update as reloads land (the hook's coalesced reload replaces `data`).
- [ ] **Step 5: Verify** `npx tsc --noEmit`, `npm test`, `npm run lint` (0 errors), `npx expo export --platform ios --output-dir /private/tmp/claude-501/s/083490922319/scratchpad/export8c`.
- [ ] **Step 6: Commit** `feat: show prices, an estimated value and the stats sort on the owned list`.

### Task 4: Simulator checklist section 8c

**Files:**
- Modify: `docs/superpowers/plans/2026-12-18-step8-simulator-checklist.md` (replace `(added by 8c)` under `## 8c: prices on collection binders`; heading gains `` (`feat/step8c-collection-prices`) ``)

- [ ] **Step 1: Write numbered checks** in the 8a/8b style (exact taps, expected text, only what the Simulator can reach). Cover at least:
  1. Small collection binder (e.g. "4x3 test" with a few cards; place 3-4 if empty) → tap ％ → the list appears at once, then `Updating prices… N of M`, then rows show prices or `—` and `Estimated value: $X · TCGplayer market prices, as of <today>`.
  2. Price spot-check: 2-3 rows within ±$5 of tcgplayer.com for that variant.
  3. Same card in two pockets → the total includes it twice (add the price twice by hand).
  4. Stacking on: a card owned in a second variant shows the "+" badge; the total does not include the badge variant.
  5. `N cards without a price` appears when some rows show `—` (promos often have none).
  6. Sort: `Sort: Set + number ▾` → sheet with the six options; Set + number shows set headers; Price high to low puts `—` rows last; Print date (newest first) puts the newest set first. Reopen → resets to Set + number.
  7. Currency: tap the header currency → pick EUR → the total and rows convert; back to USD.
  8. Reopen within 24h → no progress line (nothing stale), prices shown at once.
  9. Leave mid-run on "4b test" (big binder): open ％, go back while `Updating prices…` shows, reopen → it resumes, no duplicate work visible, list scrolls smoothly while fetching.
  10. Offline: Mac Wi-Fi off, open ％ on a collection binder not opened in the last 24h → stored prices stay with `Couldn't update prices…`. Wi-Fi back on.
  11. Empty collection binder → `No cards in this binder yet.`
  12. Template stats still work: "me06 master" → ％ → progress reads `Updating prices… N of M`, cost-to-complete unchanged.
  13. No prices in Checklists, the picker or binder pages.
- [ ] **Step 2: Commit** `docs: add the 8c simulator checklist`.

### Task 5: Price scope docs, then final verification

**Files:**
- Modify: `docs/idea.md` (D19, D32), `CLAUDE.md`, `docs/architecture.md`, `PROGRESS.md`

Per `CLAUDE.md` Workflow, doc writing goes to a Haiku subagent: write the facts (commit list from `git log feat/step8b-qol..HEAD --oneline`, test/lint/tsc output, the edits below) to `/private/tmp/claude-501/s/083490922319/scratchpad/8c-docs-facts.md` and hand it that file.

- [ ] **Step 1: Docs edits** (the Haiku subagent makes them):
  - `docs/idea.md` D19: the "only when a template binder's stats are opened" bullet becomes "only when a binder's stats screen is opened (template stats or a collection binder's owned list), for that binder's cards (amended by D46)"; the "Checklists and collection binders show no prices" bullet becomes "Checklists, the picker, binder pages and the home page show no prices and make no price requests." D32: append "Prices added by D46 (8c); the two orders became sort choices." D46: add `*Built 2026-12-19 on feat/step8c-collection-prices (8c); PR pending.*`
  - `CLAUDE.md`: the Prices rule becomes "Prices: 24h TTL; every REST card write stores prices and `price_checked_at` means prices were stored. Requested only when a binder's stats screen is open (template stats, collection owned list; D46). Checklists make no price requests." Roadmap 8c line: `Status: built on feat/step8c-collection-prices (<date>), PR pending`. (The handoff's quoted lines "Prices are fetched only when a template binder's stats are opened" and "Out of scope: prices anywhere except template binder stats" no longer exist verbatim after the 8b CLAUDE.md slim; check with `grep -n -i price CLAUDE.md` and fix any remaining template-only wording.)
  - `docs/architecture.md`: `priceService.ts` line drops "missing cards only" and mentions `findStalePriceIds` + `refreshPriceBatch`; `statsService.ts` notes stored prices; `statsSort` "reused by 8c" → "used by template stats and the owned list"; add `features/prices/` (usePricedData, PriceStatusLines); `prices/` lists `refreshRunner`.
  - `PROGRESS.md`: status line plus a step 8c section in the 8b style (what was built, the carry-overs done, verification numbers).
- [ ] **Step 2: Verify** `npx tsc --noEmit`; `npm test`; `npm run lint` (0 errors); `npx expo export --platform ios --output-dir /private/tmp/claude-501/s/083490922319/scratchpad/export8c`. Fix every failure and re-run.
- [ ] **Step 3: Commit** `docs: record step 8c and widen the price scope (D46)`.
- [ ] **Step 4: Stop.** Update `.superpowers/handoffs/pokebinder-handoff-2026-12-19.md` (8c built, HEAD, verification numbers; next: one code review + `security-auditor` on `feat/step8b-qol..feat/step8c-collection-prices` in a cleared conversation, audit focus: new network use on collection binders, request volume on big binders). Do not push or open the PR.
