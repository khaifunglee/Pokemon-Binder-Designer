# Step 6: template stats and prices, collection owned list (design)

Date: 2026-12-14. Branch: `feat/step6-template-stats`. Roadmap step 6 in `docs/idea.md`; rules D19
(prices only where shown) and D24–D26 (template pockets). "My call" marks a decision the user did
not make explicitly; the user can overturn any of them.

## Why

A collector with a template binder wants to know how close it is to complete and what finishing it
would cost, so they can decide what to buy. The figure has to be honest: labelled as a TCGplayer
estimate with its date, and never claiming to cover pockets it can't price. Collection binders are
not trying to complete anything; their Stats screen today compares them against whole-set
checklists and downloads prices, which breaks D19 and measures nothing useful.

## Goals

1. **Template stats screen** (set complete/master, Pokédex, artist): completion, the missing pockets
   with a price each, and cost to complete, labelled "TCGplayer market estimate, updated <date>".
2. **Prices on demand, per card:** fetched only while a template's stats screen is open, only for
   that binder's missing cards, with a 24h TTL. Never blocks the UI.
3. **Collection binder owned list:** replaces today's checklist-style Stats screen. Lists the cards
   in the binder, no prices, no network.
4. **Accuracy:** a device spot-check of a few cards within about ±$5 of tcgplayer.com.

## Non-goals

- Prices anywhere else (checklists, collection binders, pockets, picker). D19.
- Price history, alerts, per-condition prices, sold listings, other markets (Cardmarket).
- Stats for collection binders beyond the owned list (no completion %, no cost).
- Pricing owned cards (they don't change the cost to complete).

## Anti-goals (would be a failure even if it works)

- A total that silently excludes unpriced pockets and reads as complete.
- Any price or rate request from a checklist or a collection binder.
- The stats screen waiting on the network before showing anything, or a stalled UI while
  hundreds of requests run.
- A first open of a big artist or Pokédex binder that keeps firing requests into a dead connection.

## Constraints

- Offline-first: every read from SQLite; the network only refreshes it (CLAUDE.md).
- TCGdex REST `/v2/en/cards/{id}` is the only price source; GraphQL has no pricing.
- Existing fetch layer: `fetchCardDetailsSettled` (`src/lib/tcgdex/api.ts`), 6 concurrent, 15s
  timeout, per-id failure reporting; `createFailureStreak` (`src/lib/throttle.ts`).
- Prices are stored in `card_prices` (card_id, variant, market_usd, fetched_at); `extractPrices`
  takes market → mid → low per variant. `applyRestDetails(db, details, { storePrices: true })`
  writes prices and also refreshes the card's variants (`mergeVariants`).
- `card_prices` and `exchange_rates` are not in backups, so no backup upgrade entry is needed unless
  the build adds a migration (then CLAUDE.md's backup rule applies: identity entry).
- Pure logic in `src/lib/` with Jest tests; services in `src/db/`; screens in `src/features/`.
- Alerts never show raw error text; log `errorSummary(e)` only.

## Scale (from the user's Simulator catalogue, 21,439 cards)

| Binder | Cards in scope |
|---|---|
| Set binder | ~100–250 |
| Busiest artist (5ban Graphics) | 1,780 |
| Gen 1 Pokédex (any card of the species) | 4,840 (151 pockets) |

## Approaches considered

1. **One per-card price path (chosen by the user).** A new service prices a list of card ids,
   skipping fresh ones. All three template kinds call it with their missing cards. The per-set
   download (`refreshSetPrices`) is removed. One path, one freshness rule, fewest requests.
2. **Keep per-set downloads for set binders**, per-card for Pokédex/artist. Rejected: two paths with
   different freshness rules, and a set binder re-prices every owned card.
3. Ruled out: GraphQL (no prices); fetching on binder open (D19).

Pokédex pocket pricing (user's choice, option B of three): **the chase card only.** Rejected: chase
else cheapest of the species (up to 4,840 requests for Gen 1, minutes on first open); chase else
earliest print (cheap but usually the most expensive print, misleading).

## Design

### What counts (pure, `src/lib/template/stats.ts` or similar)

Input: the template pockets (`TemplateState.pockets`, `outOfScope`, `shownCardId`, scope type),
ownership, the binder's card variants, and stored prices keyed `cardId::variant`.
Output: completion counts, the missing list, cost, and coverage.

- **Pockets counted:** every pocket with a key, excluding `outOfScope` pockets and `kind: 'none'`.
  (My call: out-of-scope pockets are leftovers no longer in the scope, so they aren't part of
  completing it.)
- **Owned:** same rule as the binder screen. Card pocket: `owns(cardId, variant)` (null variant =
  any). Dex pocket: any card of the species owned (i.e. `shownCardId` not null).
- **Completion:** owned pockets / counted pockets, as "142 / 180 pockets" and a percentage
  (`completionPercent`).
- **Price of a missing pocket:**
  - Master-set pocket (variant set): that card+variant's price.
  - Complete-set and artist pocket (variant null): the **cheapest** priced variant of the card.
    (My call: any variant fills the pocket, so the cheapest is the cost to fill it.)
  - Pokédex pocket: the chase card's cheapest priced variant. No chase card → **not priced**.
    (User's call.)
  - A card with no stored price → not priced.
- **Cost:** sum of priced missing pockets, in USD; converted for display with the existing rates.
- **Coverage:** "N of M missing pockets priced". The total always shows coverage when N < M, e.g.
  "$412.50 to complete (140 of 151 missing pockets priced)". Unpriced Pokédex pockets say "Star a
  card to price this pocket"; other unpriced pockets say "No TCGplayer price".
- **Date label:** "TCGplayer market estimate, updated <date>", using the **oldest** `fetched_at`
  among the prices used in the total. (My call: the label promises the whole figure is at least
  that fresh.) No prices used → no date, and the cost line reads "No prices yet".

### Fetching prices (`src/db/` service, replaces `refreshSetPrices`)

- **What to fetch:** the card ids whose prices the total needs: the card of each missing set/artist
  pocket, and the chase card of each missing Pokédex pocket. Deduplicated.
- **Every REST write stores prices.** `applyRestDetails` always writes prices; the
  `storePrices: false` option and its two callers in `catalogueSync.ts` (variant top-up, unpriced
  re-check) go away. Those paths already download the price block, so storing it makes no extra
  request (D19 is about requests and display, not about discarding data already fetched). Then
  `cards.price_checked_at` always means "prices stored at this time". (My call; settles the builder
  check's question about cards with price keys but no usable price, which would otherwise be
  re-fetched on every open, without a new column or migration.)
- **Fresh (skip) when** `cards.price_checked_at` is within 24h. That covers priced cards, cards
  TCGdex has no TCGplayer data for, and cards whose keys carry no usable price.
- **Order:** the page the user is likely to look at first: missing pockets in binder order. (My
  call.)
- **Volume (user's call, option A):** every stale missing card is priced on each open, with no cap
  and the standard 24h TTL. A big artist binder (~1,700 missing) takes roughly 1–2 minutes on the
  first open, and again on an open more than a day later, only while the screen is open. Rejected:
  a per-open cap (several opens to price a big binder) and a 7-day TTL for big binders (stale
  prices). If a device run proves too slow, the longer TTL is the fallback to add later.
- **How:** batches through `fetchCardDetailsSettled` (6 concurrent), each batch written with
  `applyRestDetails(..., { storePrices: true })`, so progress survives leaving the screen. Batch size
  is the builder's choice (small enough that a batch lands within a few seconds).
- **Replace, don't upsert:** each write deletes the card's `card_prices` rows and inserts what
  `extractPrices` returns now, in one transaction. A variant whose price vanished (no key, or no
  usable market/mid/low) loses its row; a response with no `tcgplayer` block clears the card's
  prices. (My call; today rows are only upserted, so a vanished price lingers forever.)
- **Cancellation:** leaving the screen stops further batches (an abort flag checked between
  batches; in-flight requests may finish and their results are still written). Reopening resumes
  from the TTL check, so nothing is fetched twice.
- **Offline / failures:** a failure streak (`createFailureStreak`) stops the run; the screen keeps
  the stored prices and shows "Couldn't update prices. Showing prices from <date>." No alert.
  Individual failed cards stay unpriced until the next open.
- **Exchange rates:** refreshed once per open on the template stats screen only (existing
  `refreshRates`, 24h TTL). Two fixes on this path (my call, since step 6 makes it live again): validate
  the response (every rate a finite positive number, currency codes 3 uppercase letters) and make
  its write a synchronous transaction (it is one of the non-atomic `transaction(async …)` sites
  listed in idea.md's deferred minors).
- **Side effect:** a price fetch also refreshes the card's variants, as the catalogue sync does. A
  master-set binder can gain a pocket at the end (D24) when TCGplayer lists a new variant. Expected.

### Template stats screen (new, `src/features/template/`)

- Reached from a **Stats** button in the template binder header (`TemplateBinderView`, hidden since
  step 5). The binder list's long-press menu has no Stats entry for either kind; none is added.
- Reuses the `BinderStats` route and dispatches on `binders.kind`, as `BinderScreen` does.
- Opens immediately from SQLite with stored prices, then starts the fetch.
- **Pocket sync on open:** runs `syncTemplatePockets` first, as the Restore order path does, so
  stats and the binder agree on the pocket count (a refused "too big" sync is not fatal, same
  handling as `readRestorePlan`). After each price batch lands, the stats are recomputed, including
  a sync, since a price fetch can add a variant and therefore a master-set pocket. (My call.)
- Layout (sketch):

```
 Completion                         USD ▾
 ───────────────────────────────────────
 142 / 180 pockets · 79%
 $412.50 to complete
 (140 of 151 missing pockets priced)
 TCGplayer market estimate, updated 14 Dec 2026
 Updating prices 120 / 151 …
 ───────────────────────────────────────
 Missing
  #004 Charmander          Base Set 46     $3.10
  #025 Pikachu ★           Promo SVP 160  $12.40
  #039 Jigglypuff          Star a card to price this pocket
  Reverse Holo · Ivysaur   ME06 2/180      $0.35
 ...
```

- Missing rows in binder order. Set rows: number, name, variant label (master), price. Artist rows
  add the set name. Pokédex rows: dex number, species name, chase card name + set if starred, else
  the hint. (Thumbnails optional, builder's call, using the existing image component.)
- Currency picker in the header, as today.
- Complete binder: "Complete! 180 / 180 pockets" and no cost line.
- Large lists use a virtualised list (FlatList/SectionList), not a ScrollView.

### Collection binder owned list (rewrite of `src/features/binders/StatsScreen.tsx`)

- Lists the cards in the binder: one row per filled pocket (card + variant). With variant stacking
  on, badge-only variants aren't extra rows (the pocket holds one card). (My call.)
- Header: "N cards" (filled pockets). No completion %, no cost, **no price or rate requests**.
- Toggle (user's choice B): **By set** — sections per set, oldest release first, cards in collector
  number order; **Newest first** — a flat list by set release date, newest first, then set, then
  number; each row shows set name and number. (Newest-first direction is my call.)
- Empty binder: "No cards in this binder yet."
- Title "Cards" or "Owned" (builder's call; "Completion" no longer fits).
- `computeBinderStats`, `computeCompletion`'s set checklist use, and `refreshSetPrices` go away if
  nothing else uses them; `completionPercent` stays.

## Testing

- Pure stats logic: each pocket kind, null-variant cheapest choice, Pokédex with/without chase,
  out-of-scope and `none` pockets excluded, coverage counts, oldest-date rule, complete binder,
  no prices at all.
- Freshness rule: priced-fresh, priced-stale, no-TCGplayer-data fresh, and a stamp within 24h is
  fresh whichever path set it (cards stamped by the pre-step-6 background check without prices show
  "No TCGplayer price" until the stamp ages out, at most 24h).
- Fetch service with a mocked fetch layer: only missing ids requested, dedupe, batch writes
  survive an abort, failure streak stops the run, stale variant rows deleted.
- Rates validation: bad values rejected, nothing written.
- Owned-list ordering for both modes (pure helper).
- D19 guard: a test that the owned list's data function makes no fetch (fetch layer mocked and
  asserted not called).
- Device spot-check (step 6 Simulator checklist): 3–5 cards against tcgplayer.com, within ±$5.

## Left to the builder

Batch size; file and component names; thumbnails on missing rows; owned-list screen title; whether
the stats logic extends `completion.ts` or lives in a new `src/lib/template/stats.ts`; the binder
list menu wiring.
