# Step 8c: Prices on collection binders: design

Date: 2026-12-18. Branch: `feat/step8c-collection-prices` (stacked on `feat/step8b-qol`).
Roadmap step 8c. **Scope change approved by the user on 2026-12-18:** prices were template-stats
only (D19, D32, CLAUDE.md "Prices anywhere except template binder stats" out of scope).

## 1. Intent

The user wants to know what a collection binder is worth and to order its owned list by value,
the same way template stats show what's missing and what it costs.

**Success:** opening a collection binder's owned list shows each card's estimated price for the
variant owned, a binder total labelled as a TCGplayer estimate with a date, and the 8b sort
control; prices load in the background without blocking the list.

## 2. Goals

- **Owned list** (`OwnedListScreen`, `statsService.loadOwnedList`, `src/lib/binder/ownedList.ts`):
  - each row shows the market price for the row's card + variant (converted to the display
    currency at display time, as template stats do), or "—" when there's no price;
  - a header: "Estimated value: $X · TCGplayer market prices, as of <oldest fetched date>",
    plus "N cards without a price" when some lack one;
  - the 8b sort control (same options and comparator). The existing By set / Newest first views
    become two of the sort choices (By set = Set + number grouped by set; Newest first stays),
    so there's one control, not two. *My call:* two separate controls would be confusing.
- **Fetching:** same rules as template stats (D30, D33):
  - when the owned list opens, the binder's cards whose prices are older than 24h are fetched over
    REST per card (`priceService.refreshCardPrices`), in the existing pooled batches;
  - stored prices show immediately; rows update as batches land (coalesced reloads, as
    `useTemplateStats`); a progress line "Updating prices… N of M"; leaving the screen cancels;
  - offline or failed: stored prices stay, with the existing failure line.
  - Duplicates (the same card in several pockets) are fetched once and counted once per pocket in
    the total.
- **Value rules:** a pocket's value is its placed variant's market price. With variant stacking on,
  the "+" badge variants are **not** added (they're owned anywhere, not necessarily in this binder;
  D23). *My call;* it keeps the total to cards physically in this binder.
- **No cost-to-complete** for collection binders (nothing is missing).
- **Docs:** update D19 and D32 in `docs/idea.md`, CLAUDE.md (architecture rule on prices, the
  out-of-scope line), and `docs/architecture.md`.

## 3. Non-goals
Prices in checklists, the picker, binder pages or the home page. A longer cache for big binders
(#32, judged in the device pass with Q8's choice: 24h for now). Price history.

## 4. Anti-goals
The list waits for prices. Requests for binders the user never opens stats for. A total that
mixes currencies (USD is stored; convert once at display).

## 5. Approaches
- **Reuse the template stats pipeline (chosen):** same `priceService`, freshness and the
  coalesced-reload pattern, generalised so both screens share one hook.
- A separate price cache for collection binders: duplicates `card_prices` for nothing.
- Fetch on binder open: requests the user didn't ask for.

- A card checked with no TCGplayer data (`price_variants = []`) counts as "without a price".
  The "as of" date is the oldest `fetched_at` among the binder's priced cards.
- The price refresh logic is 8a's extracted helper (#33), shared with template stats.

## 6. Left to the builder
Whether to generalise `useTemplateStats` or extract a shared price-refresh hook; row layout.

## 7. Verification
As 8a; `security-auditor` (new network use). Note: the first open of the 3,000-card binder takes
an estimated 3–4 minutes of background fetching; the device pass judges it (#32). Simulator
checklist section 8c. PR opened against `feat/step8b-qol`, not merged.
