# Pre-release review fixes

Branch: `fix/pre-release-review` off `master` (`7ae3127`). Source: whole-codebase review of 2026-12-24
(threat model, security audit, three code reviews). Approved by the user on 2026-12-24.

## Decisions
- iOS first, Android later. First release is iPhone-only.
- After the first import, suggest saving a backup off the phone (once).
- "Mega Hyper Rare" goes in the Gold colour group, as in the rarity sort.
- A card returned without price data keeps its old prices.
- Store name: **Grail Pages**. Tagline: "Build your dream binder, page by page."
  (Replaces "Chase Binder", which was taken.) The tagline goes in the store description.
- App Store subtitle: "Dream binders, page by page" (27 characters; the limit is 30).
- Bundle id: `com.khaifunglee.grailpages`. Permanent after the first upload.
- Applying the name, icon and bundle id is separate release work, not in this branch.

## Rules for every task
- Logic bugs: write the failing test first, see it fail for the right reason, then fix.
- One conventional commit per numbered item. Never push, merge, or commit to `master`.
- No new dependencies, no schema change, no migration, no unrelated refactoring.
- New user-visible text is plain and short. Logs use `errorSummary` only.
- After each part: `npx tsc --noEmit`, `npm run lint` (0 errors, no more than 43 warnings), then `npm test` on its own.
- If the code contradicts this plan, stop and report instead of guessing.

## Part A: data and logic
- **A1 (Critical) Stale pocket move.** `swapSlotContents` and `mergeSlotVariant` in `src/db/slots.ts` write the
  UI's remembered pocket. Inside the transaction, re-read both rows by id. If either is missing, or its `cardId`
  or `variant` differs from what the caller passed, write nothing and throw a `UserFacingError`
  ("This binder changed. Pick the card again."). Swap the re-read values (including `condition`). Also guard with
  `assertCollectionBinder`, after confirming that no template path calls these functions. Tests: a re-sort between
  pick and drop, a deleted source page, a merge with a stale source, and the normal swap. The screen side is B1.
- **A2 Malformed sets.** Add a pure guard for REST set details (object; id equal to the requested id; bounded
  non-empty name; non-negative integer counts; series id; optional text bounded or null). Bad ones are skipped, logged by id and
  counted as not refreshed. Drop malformed set briefs too. Set names must fit the backup validator's 200 limit. Symbol and
  logo URLs must pass `isAllowedImageUrl`, else null. Correct the comment in `ingest.ts`. Tests: null, missing
  `cardCount`, missing `name`, wrong id, bad URL, and one bad set among good ones.
- **A3 Variant top-up stops.** `topUpSetNow` throws `NetworkError` when nothing arrived, whatever the cause. Make
  the settled result say whether a failure was a `NetworkError`, and throw only then. Test: a set whose
  only unchecked card always gives 404, followed by a second due set that must still be topped up.
- **A4 New cards in checked sets.** When a re-sync inserts card ids that were not stored, on a placeholder-flag set, clear
  `variantsCheckedAt` so the top-up runs again. A re-sync without new cards must not clear it.
- **A5 Missing price data.** In `applyRestDetails`, when `pricing.tcgplayer` is absent or null and the card already
  has price rows, keep those rows with their `fetchedAt` and keep `price_variants`. Set `price_checked_at` so the
  card is not requested again on every open; the retry comes after the normal 24h. Cards that never had prices behave as now. A
  `tcgplayer` block that is present still replaces rows wholesale. When the oldest price shown is past the TTL and no
  refresh is running or failed, `PriceStatusLines` says "Some prices are from <date>."
- **A6 Backup pruning.** `selectForDeletion` always keeps the newest manual backup, on top of `keep`, like the newest pre-update one.
- **A7 Crafted old backup.** In `upgradeToSpares`, process each binder id once. Test that repeated ids do not
  repeat the work (count calls or check the result; no timing test).
- **A8 Growth limits.** Rows stay restorable only if the file is under 20 MB, which is reached near 95,000 slots.
  Add a lower growth cap (80,000 slot rows) used by `growthFitsBackup`; the validator keeps 100,000. Call the
  check in every path that adds pages: `createBinder`, `addPages`, `duplicateBinder`, collection sort apply
  (`organize.ts`) and unstacking (`stackingService.ts`). Reuse `assertGrowthFitsSync`; move it if needed to avoid an import cycle.
- **A9 Import matching.** `cleanSetName` folds accents (NFD, strip combining marks) before dropping characters. Rows
  without a number compare with `normalizeCardName` on both sides; ambiguous matches are still reported.
- **A10 CSV parsing.** An unclosed quote at the end of the file throws a `UserFacingError`. `parseCsv` takes an
  optional row limit and stops once it is passed, so an oversized file is refused before it is all built. The existing message is kept.
- **A11 Exchange rates.** Use the same timeout and capped read as TCGdex. Reuse the helpers; do not copy them.
- **A12 Small logic fixes, one commit each:** yen and won show no decimals; `buildSpeciesIndex` ignores repeated dex
  numbers; "mega hyper rare" is full art and Gold in `colour/resolve.ts`; a price run that waited on another run's
  failed batch reports failure.
- **A13 Misleading comment** at `catalogueSync.ts:208` ("Prices are discarded").

## Part B: screens
- **B1 Move banner.** Store the source slot id. At tap time look it up in `pagesRef`; if it is missing or its card or variant
  changed, cancel the move and say so. Show A1's `UserFacingError` message.
- **B2 Bulk-write re-renders.** Replace `useLiveQuery` with `useWatchedQuery` on the home screen (binders, owned
  count, placed counts watching `slots` and `pages`), `ChecklistScreen`, `ChecklistSetsScreen`,
  `useTemplateSpread` and `useOwnedToggle`, where the watched table can get bulk writes. Keep each loading state as it is:
  `useWatchedQuery` starts as `[]`, so check that no screen flashes an empty state it did not flash before.
- **B3 Number pad.** The Create template steps scroll, stay above the keyboard, and dismiss it by a tap outside or a drag.
- **B4 iPhone only.** `ios.supportsTablet: false`.
- **B5 Error boundary** at the root: fixed text, "Try again", logs `errorSummary` only. No new dependency.
- **B6 Silent failures.** Catch and show the failures listed here: add page, clear pocket, delete and duplicate binder, mirror
  capture's page adding, the card picker's load (error text with Retry), and the import file picker (including a double tap).
- **B7 Import preview** uses a virtualised list. Same content and order.
- **B8 Page PNG** is deleted after sharing, on success and failure. A second tap during an export is ignored.
- **B9 Accessibility.** Labels and roles for icon-only controls (＋, ⇪, ‹, ›, − and +), checkbox state on move-list steps, and
  pocket labels: card name, or "Empty pocket"; in templates also "owned" or "missing". An accessibility action removes a hand-added card.
- **B10 Bottom spacing.** Bottom controls on the binder pager, move list and import screens respect the safe-area inset.
- **B11 Move list exit.** Ask before leaving once a step is ticked and the list is not finished.
- **B12 Backup suggestion.** After the first successful import only, the completion message adds one sentence and an
  "Open Backups" button beside "Later". Remember it in `app_settings` (not backed up). In the Backups note, drop "(or with Expo Go)".
- **B13 Database update failed screen** offers "Export latest backup" when one exists.
- **B14 Picker hint** no longer says to browse a set to download it.
- **B15 Double-tap guard** in the card pickers stays set after a successful add until the screen closes.

## Part C: repository and docs
- **C1** GitHub Actions on pull requests and `master`: `npm ci`, `tsc`, lint, tests. Read-only token. Actions pinned by commit SHA.
- **C2** Dependabot for npm and GitHub Actions, weekly; Expo SDK-tied packages are not bumped outside an SDK upgrade.
- **C3** README privacy wording, threat model statuses, architecture notes, PROGRESS, `idea.md` (name, iPhone-only, price rule), `CLAUDE.md` price rule and roadmap order, and the Simulator checklist.

## Left out (backlog)
Unused code, duplicated date helpers, synchronous catalogue reads, whole-binder reads on each pocket tick, master-set pockets made before a set's top-up,
mirror capture on small phones, and Android-only items.
