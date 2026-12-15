# Step 6: Template Stats, Prices and Owned List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Template binders get a Stats screen with completion, a priced missing list and cost to complete (prices fetched per card, on demand, 24h TTL); collection binders' Stats screen becomes a price-free owned list.

**Architecture:** Every REST card write stores prices and replaces the card's price rows, so `cards.price_checked_at` means "prices stored". A per-card price service fetches stale missing cards in batches with cancel and a failure stop. Pure stats logic in `src/lib/template/stats.ts` turns template pockets + stored prices into counts, a missing list and a cost. Two screens behind the existing `BinderStats` route, dispatched on `binders.kind`.

**Tech Stack:** React Native + Expo SDK 54, TypeScript strict, Drizzle + expo-sqlite (tests: node:sqlite shim in `src/db/__tests__/helpers/nodeSqliteDb.ts`), Jest.

**Spec:** `docs/superpowers/specs/2026-12-14-step6-template-stats-design.md` (read it first; every "my call" there is settled).

## Global Constraints

- D19: prices only on the template stats screen; checklists and collection binders make **no** price or rate requests.
- Prices only from TCGdex REST `/v2/en/cards/{id}` via `fetchCardDetailsSettled` (`src/lib/tcgdex/api.ts`); never GraphQL.
- Price TTL: `PRICE_TTL_MS = 24 * 60 * 60 * 1000` (`src/db/ingest.ts`). Fresh = `cards.price_checked_at` within the TTL.
- Label copy, verbatim: `TCGplayer market estimate, updated <date>`; coverage `(<N> of <M> missing pockets priced)`; Pokédex hint `Star a card to price this pocket`; no data `No TCGplayer price`; failure line `Couldn't update prices. Showing prices from <date>.`; progress `Updating prices <done> / <total>`.
- No migration is expected. If one becomes necessary, CLAUDE.md's backup rule applies (identity entry in `src/lib/backup/upgrades.ts`).
- Pure logic in `src/lib/` (no React imports), services in `src/db/`, screens in `src/features/`.
- Alerts never show raw error text; log `errorSummary(e)` only. Don't log URLs with card data beyond ids.
- Writes use synchronous `db.transaction((tx) => { … .run() })`, never `transaction(async …)` (it isn't atomic on this driver).
- Never run prettier or other formatters. Never edit `src/lib/import/__tests__/groundTruth.test.ts`.
- Each task: `npx tsc --noEmit`, the task's tests, `npm run lint` (0 errors) before its commit. Conventional commit, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Non-USD currency with no cached rate** (offline first open): the cost must show in USD, not a USD number labelled as the other currency (today's `?? 1` fallback does this). Test: Task 8 `displayCost`.
2. **A missing card whose fetch failed or never ran** must say it isn't loaded yet, not "No TCGplayer price". Test: Task 4 `notLoaded` reason.
3. **Empty or fully out-of-scope binder** (0 counted pockets): 0 / 0, 0%, no cost, no crash. Test: Task 4.
4. **Leaving mid-fetch, then reopening**: cards written before the cancel are not fetched again. Test: Task 2 cancel test.
5. **A response with all-null prices**, or no `tcgplayer` block: the card counts as checked (no refetch on every open), and old rows are cleared. Test: Task 1.

---

### Task 1: Every REST write stores prices, replacing the card's rows

**Files:**
- Modify: `src/db/ingest.ts` (`applyRestDetails`, `refreshSetPrices` caller)
- Modify: `src/db/catalogueSync.ts:231`, `:415` (drop `{ storePrices: false }`)
- Test: `src/db/__tests__/restPrices.test.ts` (new)

**Interfaces:**
- Produces: `applyRestDetails(db: Db, details: DexCardDetail[]): Promise<void>` (the `opts` parameter is removed). Within one sync transaction per call, for each known card: updates variants + `price_checked_at = now` (as today), **deletes** all its `card_prices` rows, inserts `extractPrices(detail)` with `fetchedAt: now`.

- [ ] **Step 1: Write the failing tests** (seed with `seedCatalogue`; build `DexCardDetail` objects per `src/lib/tcgdex/types.ts`)
  - `stores prices and stamps price_checked_at`: detail with `pricing.tcgplayer.normal.marketPrice = 1.5` → one row `(s1-001, normal, 1.5)`, `price_checked_at` not null.
  - `replaces rows: a vanished variant loses its row`: pre-insert rows `normal 1.0` and `reverse 2.0`; apply a detail listing only `normal` (3.0) → rows are exactly `[normal 3.0]`.
  - `no tcgplayer block clears the card's prices and still stamps checked`: pre-insert a row; apply detail with no `pricing` → zero rows, `price_checked_at` set.
  - `all-null price entries store nothing but stamp checked`: `normal: { marketPrice: null, midPrice: null, lowPrice: null }` → zero rows, `price_checked_at` set.
  - `cards not in SQLite are skipped`: detail for unknown id → no rows, no throw.

- [ ] **Step 2: Run** `npx jest src/db/__tests__/restPrices.test.ts` — expect FAIL (old signature stores nothing with `storePrices: false`; replace semantics missing).

- [ ] **Step 3: Implement** the new `applyRestDetails` signature and replace semantics in `src/db/ingest.ts`; update the three callers. Update the doc comment (no longer "stats path only").

- [ ] **Step 4: Run** the new tests, then `npm test` (catalogue sync tests must still pass).

- [ ] **Step 5: Commit** `fix: store and replace prices on every REST card write`

---

### Task 2: Per-card price refresh service

**Files:**
- Create: `src/lib/prices/freshness.ts`, test `src/lib/prices/__tests__/freshness.test.ts`
- Create: `src/db/priceService.ts`, test `src/db/__tests__/priceService.test.ts`
- (Deleting `refreshSetPrices` waits for Task 7, which removes its last caller.)

**Interfaces:**
- Consumes: `applyRestDetails(db, details)` (Task 1); `fetchCardDetailsSettled(ids): Promise<SettledDetails<DexCardDetail>>`.
- Produces:
  - `stalePriceIds(cards: readonly { id: string; priceCheckedAt: Date | null }[], now: Date, ttlMs: number): string[]` — keeps input order, drops fresh ones.
  - `refreshCardPrices(db: Db, cardIds: readonly string[], opts?: RefreshPricesOptions): Promise<PriceRefreshResult>`
  - `interface RefreshPricesOptions { fetchDetails?: (ids: string[]) => Promise<SettledDetails<DexCardDetail>>; batchSize?: number /* default 30 */; isCancelled?: () => boolean; onProgress?: (done: number, total: number) => void; onBatchWritten?: () => void; now?: () => Date }`
  - `interface PriceRefreshResult { status: 'done' | 'cancelled' | 'stopped'; total: number; fetched: number; failed: number }`
  - `total` = number of stale ids after dedupe. `isCancelled` is checked before each batch. A batch whose every id failed counts one failure on `createFailureStreak(2)`; any success resets it; tripped → `status: 'stopped'`. Each batch is written (`applyRestDetails`) before the next starts, then `onBatchWritten()`.

- [ ] **Step 1: Write failing freshness tests**: `null checkedAt is stale`; `checked 23h ago is fresh`; `checked 25h ago is stale`; `keeps input order`.
- [ ] **Step 2: Write failing service tests** (inject `fetchDetails`; record calls):
  - `fetches only stale ids, deduped, in the given order, in batches`: ids `[a, b, a, c]`, `b` fresh, `batchSize: 1` → calls `[[a], [c]]`, `total: 2`.
  - `writes each batch before the next, and a cancel stops further batches`: `isCancelled` returns true after the first `onBatchWritten` → status `cancelled`, first card has a row, second was never requested; a second `refreshCardPrices` call requests only the second card.
  - `two all-failed batches in a row stop the run`: fetch returns all ids in `failedIds` → `status: 'stopped'` after 2 batches of 3.
  - `a card the old top-up stamped is now treated as checked`: card with `price_checked_at` = now and no rows → not requested (documents the Task 1 rule).
- [ ] **Step 3: Run** both test files — expect FAIL (modules missing).
- [ ] **Step 4: Implement** `src/lib/prices/freshness.ts` and `src/db/priceService.ts` (read `price_checked_at` for the ids in chunks of 500, as `computeTemplateRestorePlan` does).
- [ ] **Step 5: Run** the tests, then `npm test`.
- [ ] **Step 6: Commit** `feat: add the per-card price refresh service`

---

### Task 3: Validated, atomic exchange-rate refresh

**Files:**
- Modify: `src/lib/currency.ts` (add parser), test `src/lib/__tests__/currency.test.ts` (create or extend)
- Modify: `src/db/ratesService.ts`, test `src/db/__tests__/ratesService.test.ts` (new; mock `global.fetch`)

**Interfaces:**
- Produces: `parseRatesResponse(body: unknown): { currency: string; ratePerUsd: number }[] | null` — null unless `body.rates` is an object whose every key matches `/^[A-Z]{3}$/` and every value is a finite number > 0. `refreshRates` throws `new Error('rates response invalid')` on null and writes nothing; its write becomes a sync transaction.

- [ ] **Step 1: Write failing tests**: parser accepts `{ rates: { EUR: 0.9 } }`; rejects a negative rate, `NaN`/string rate, key `eur`, missing `rates`, non-object body. Service: `invalid response writes nothing and throws` (pre-existing rows unchanged); `valid response writes USD=1 plus the rates`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** the parser and use it in `refreshRates`; convert the `db.transaction(async …)` to sync `.run()` calls.
- [ ] **Step 4: Run** the tests, then `npm test`.
- [ ] **Step 5: Commit** `fix: validate exchange rates and write them atomically`

---

### Task 4: Pure template stats

**Files:**
- Create: `src/lib/template/stats.ts`, test `src/lib/template/__tests__/stats.test.ts`

**Interfaces:**
- Consumes: `TemplatePocket`, `OwnedLookup` (`src/lib/template/ownership.ts`), `PocketKey` (`pockets.ts`), `completionPercent` (`src/lib/binder/completion.ts`).
- Produces:
```ts
export interface StoredPrice { variant: string; usd: number; fetchedAt: Date }
export interface TemplateStatsInput {
  pockets: readonly TemplatePocket[];
  outOfScope: ReadonlySet<string>;          // slot ids
  shownCardId: ReadonlyMap<string, string | null>;
  owned: OwnedLookup;
  pricesByCard: ReadonlyMap<string, readonly StoredPrice[]>;
  checkedAtByCard: ReadonlyMap<string, Date | null>; // cards.price_checked_at
}
export type UnpricedReason = 'noChase' | 'notLoaded' | 'noPrice';
export interface MissingPocket {
  slotId: string; ordinal: number; key: PocketKey;
  priceCardId: string | null;   // card whose price applies (pocket card, or chase card)
  priceVariant: string | null;  // variant priced (cheapest for null-variant pockets)
  priceUsd: number | null;
  unpricedReason: UnpricedReason | null; // null when priced
}
export interface TemplateStats {
  countedPockets: number; ownedPockets: number; percent: number;
  missing: MissingPocket[];      // binder order
  costUsd: number; pricedMissing: number;
  oldestPriceAt: Date | null;    // oldest fetchedAt among prices in costUsd
}
export function computeTemplateStats(input: TemplateStatsInput): TemplateStats;
export function priceTargetIds(stats: TemplateStats): string[]; // priceCardId of missing pockets, deduped, binder order
```
- Rules (spec "What counts"): skip `kind: 'none'` and `outOfScope`. Card pocket owned = `owned.owns(cardId, variant)`; dex pocket owned = `shownCardId.get(slotId) != null`. Master pocket prices its variant; null-variant pocket takes the cheapest stored variant; dex pocket uses `chaseCardId` (none → `noChase`). No matching price: `notLoaded` if `checkedAtByCard.get(id)` is null/undefined, else `noPrice`.

- [ ] **Step 1: Write failing tests** (one each):
  - `master pocket prices its own variant` (`reverse` 2.0 while `normal` 1.0 → 2.0).
  - `complete-set pocket prices the cheapest variant` (`normal` 1.0, `holofoil` 4.0 → 1.0, `priceVariant: 'normal'`).
  - `owned pockets are counted but not in missing`; `percent` uses `completionPercent`.
  - `dex pocket without a chase card is noChase`; `with a chase card uses its cheapest price`; `owned species is not missing`.
  - `never-checked card is notLoaded; checked with no price is noPrice`.
  - `out-of-scope and none pockets are not counted`.
  - `empty binder gives 0 / 0, 0%, cost 0, no date`.
  - `cost sums priced missing only; pricedMissing counts them; oldestPriceAt is the oldest used`.
  - `priceTargetIds dedupes and keeps binder order, and skips noChase pockets`.
- [ ] **Step 2: Run** `npx jest src/lib/template/__tests__/stats.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `computeTemplateStats` and `priceTargetIds`.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: compute template completion, missing list and cost`

---

### Task 5: Template stats data service

**Files:**
- Modify: `src/db/templateService.ts` (extract the tolerant sync from `readRestorePlan`)
- Create: `src/db/templateStatsService.ts`, test `src/db/__tests__/templateStatsService.test.ts`

**Interfaces:**
- Consumes: `computeTemplateStats`, `priceTargetIds` (Task 4); `getTemplateState`, `loadBinderCatalogue`, `ownedLookupFrom`.
- Produces:
  - In `templateService.ts`: `export async function syncPocketsTolerant(db: Db, binderId: string, catalogue: ScopeCatalogue): Promise<void>` — the existing try/catch that ignores only the `TOO_BIG_MESSAGE` `UserFacingError`; `readRestorePlan` calls it.
  - `export interface TemplateStatsData { binderName: string; scopeType: TemplateScope['type']; stats: TemplateStats; cardInfo: Map<string, { name: string; number: string; setName: string }>; speciesNameByDex: Map<number, string>; priceTargets: string[] }`
  - `export async function loadTemplateStats(db: Db, binderId: string): Promise<TemplateStatsData>` — syncs pockets, reads state, loads prices and `price_checked_at` only for card ids the missing pockets need (pocket cards + chase cards), loads `cardInfo` for those ids (chunks of 500), returns `priceTargets = priceTargetIds(stats)`.

- [ ] **Step 1: Write failing tests** (seed with `seedCatalogue`, `createTemplateBinder`, insert `card_prices` rows raw):
  - `set binder: cost of missing cards from stored prices, owned card excluded`.
  - `pokedex binder: starred pocket priced, unstarred pocket is noChase`.
  - `syncs pockets first: a variant added to the catalogue appears as a missing master pocket`.
  - `priceTargets lists the missing cards' ids in binder order`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** `syncPocketsTolerant` (refactor `readRestorePlan` to use it) and `loadTemplateStats`.
- [ ] **Step 4: Run** the new tests plus `src/db/__tests__/template*` (restore tests must still pass).
- [ ] **Step 5: Commit** `feat: load template stats from pockets and stored prices`

---

### Task 6: Owned list data (collection binders), old stats removed

**Files:**
- Create: `src/lib/binder/ownedList.ts`, test `src/lib/binder/__tests__/ownedList.test.ts`
- Modify: `src/db/statsService.ts` (add `loadOwnedList` next to `computeBinderStats`; the old function is deleted in Task 7), test `src/db/__tests__/statsService.test.ts` (add tests)

**Interfaces:**
- Produces:
  - `export interface OwnedRow { slotId: string; cardId: string; variant: string; name: string; number: string; setId: string; setName: string; releaseDate: string }`
  - `export function ownedBySet(rows: readonly OwnedRow[]): { setId: string; setName: string; data: OwnedRow[] }[]` — sets by `releaseDate` ascending, `''` (undated) last; within a set `compareCollectorNumbers` (`src/lib/binder/sort.ts`), then variant.
  - `export function ownedNewestFirst(rows: readonly OwnedRow[]): OwnedRow[]` — `releaseDate` descending, undated last, then set id, then collector number.
  - `export async function loadOwnedList(db: Db, binderId: string): Promise<OwnedRow[]>` — one row per slot with a `card_id` (badge-only stacked variants are not rows).

- [ ] **Step 1: Write failing tests**: `ownedBySet orders sets oldest first, undated last, cards by collector number` (include `'2'` vs `'10'` and `'TG05'`); `ownedNewestFirst orders newest set first, undated last`; `loadOwnedList returns one row per filled pocket`; **D19 guard** `loadOwnedList makes no network request` (`global.fetch = jest.fn()`, assert not called).
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** `ownedList.ts` and `loadOwnedList`.
- [ ] **Step 4: Run** the tests and `npm test`.
- [ ] **Step 5: Commit** `feat: load the collection binder owned list`

---

### Task 7: Owned list screen and the kind dispatch

**Files:**
- Create: `src/features/binders/OwnedListScreen.tsx`
- Modify: `src/features/binders/StatsScreen.tsx` → becomes the `BinderStats` route dispatcher: reads `binders.kind` (as `BinderScreen.tsx:138-143` does) and renders `TemplateStatsScreen` (Task 8; until then a placeholder `Text`) or `OwnedListScreen`
- Modify: `src/navigation/types.ts` comment for `BinderStats`
- Delete dead code once the old screen body is gone: `computeBinderStats` and its tests (`src/db/statsService.ts`, `src/db/__tests__/statsService.test.ts`), `refreshSetPrices` and `fetchSetCardDetails` (`src/db/ingest.ts`) if unused, and `computeCompletion`/`entryKey` plus their types and tests (`src/lib/binder/completion.ts`); keep `completionPercent`

**Interfaces:**
- Consumes: `loadOwnedList`, `ownedBySet`, `ownedNewestFirst` (Task 6); `variantLabel` (`src/features/cards/variantLabels`).

- [ ] **Step 1: Build `OwnedListScreen`**: header "N cards" and a two-option toggle `By set` / `Newest first` (default By set); By set = `SectionList` with set headers; Newest first = `FlatList`, each row showing set name and number; row text `<number> <name>` + variant label. Empty: `No cards in this binder yet.` Title `Cards`. No currency button, no price or rate imports.
- [ ] **Step 2: Delete the dead code** listed above.
- [ ] **Step 3: Verify** `npx tsc --noEmit`, `npm run lint`, `npm test`; `grep -n "ratesService\|priceService\|refresh" src/features/binders/OwnedListScreen.tsx` returns nothing.
- [ ] **Step 4: Commit** `feat: add the collection binder owned list screen`

---

### Task 8: Template stats screen with live price refresh

**Files:**
- Create: `src/features/template/TemplateStatsScreen.tsx`, `src/features/template/useTemplateStats.ts`
- Modify: `src/lib/currency.ts` (+ test) — `displayCost`
- Modify: `src/features/binders/StatsScreen.tsx` (render `TemplateStatsScreen` for templates)
- Modify: `src/features/template/TemplateBinderView.tsx:179-185` (add a Stats button before Restore order, navigating to `BinderStats`)

**Interfaces:**
- Consumes: `loadTemplateStats` (Task 5), `refreshCardPrices` (Task 2), `refreshRates`/`getRate`/`getDisplayCurrency`/`setDisplayCurrency` (Task 3 / existing), `createThrottle` (`src/lib/throttle.ts`).
- Produces: `displayCost(usd: number, currency: string, ratePerUsd: number | null): string` — `formatCurrency(convertUsd(usd, rate), currency)` when a rate exists, else `formatCurrency(usd, 'USD')`.

- [ ] **Step 1: Write failing test** in the currency test file: `displayCost falls back to USD when the rate is missing` (`displayCost(10, 'EUR', null)` equals `formatCurrency(10, 'USD')`) and `converts with a rate`.
- [ ] **Step 2: Run** — FAIL; implement `displayCost`; run — PASS.
- [ ] **Step 3: Build `useTemplateStats(binderId)`**: loads `loadTemplateStats` at once; then (not awaited by render) `refreshRates` (errors ignored, logged with `errorSummary`), then `refreshCardPrices(db, data.priceTargets, { isCancelled, onProgress, onBatchWritten })`. `isCancelled` flips on unmount. `onBatchWritten` reloads `loadTemplateStats`, throttled with `createThrottle(2000)`, plus one forced reload at the end. Exposes `{ data, progress: { done, total } | null, failed: boolean, currency, rate, pickCurrency }`. `failed` = result status `stopped`.
- [ ] **Step 4: Build `TemplateStatsScreen`** per the spec sketch: header `<owned> / <counted> pockets · <percent>%`; cost line `<displayCost> to complete`, plus `(<N> of <M> missing pockets priced)` when N < M; date line `TCGplayer market estimate, updated <oldestPriceAt, locale date>`; no prices used → `No prices yet` and no date; progress line while running; `failed` → `Couldn't update prices. Showing prices from <date>.`; complete binder → `Complete! <n> / <n> pockets`, no cost line. Missing list in a `FlatList`: set rows `#<number> <name>` (+ variant label for master, + set name for artist) and price; dex rows `#<dex> <species>` + chase card name and set, or `Star a card to price this pocket`; `notLoaded` → `Price not loaded yet`; `noPrice` → `No TCGplayer price`. Currency picker in the header as the old StatsScreen did. Title `Completion`.
- [ ] **Step 5: Add the Stats button** in `TemplateBinderView` header (text `Stats`), navigating to `BinderStats` with `{ binderId }`.
- [ ] **Step 6: Verify** `npx tsc --noEmit`, `npm run lint`, `npm test`, `npx expo export --platform ios`.
- [ ] **Step 7: Commit** `feat: add the template stats screen with on-demand prices`

---

### Task 9: Docs

**Files:**
- Modify: `CLAUDE.md` (step 6 status; remove the "Prices are fetched only when…" ambiguity if needed; Architecture rules line on prices stays), `docs/architecture.md` (new files: `priceService`, `templateStatsService`, `stats.ts`, `ownedList.ts`, `OwnedListScreen`, `TemplateStatsScreen`), `docs/idea.md` (roadmap step 6 status; strike the non-atomic `ratesService` from the deferred minors list), `PROGRESS.md` (step 6 section + status line).

- [ ] **Step 1: Update the four docs** as listed.
- [ ] **Step 2: Commit** `docs: record step 6 template stats`

---

## After the tasks

Whole-branch `code-reviewer`, then `security-auditor` (network fetches, response parsing, storage). `test-writer` edge-case pass before finishing. Simulator checklist (written by the controller) including a 3–5 card spot-check against tcgplayer.com within ±$5, an artist binder's progress line, leaving mid-fetch and reopening, airplane mode, and the owned list's two orders.
