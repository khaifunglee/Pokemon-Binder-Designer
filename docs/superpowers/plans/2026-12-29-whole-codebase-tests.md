# Whole-codebase test pass

Branch: `test/whole-codebase-pass` off `master` (`048bb92`). The last part of the pre-release review (D54).
Status: approved by the user on 2026-12-29, including the C1 rule.

**Goal:** cover the paths where a bug loses or corrupts the user's data and no test runs them today.

**Baseline (2026-12-29, re-run on this branch):** 137 suites, 2524 passed, 1 skipped, 2 todo.

**How the gaps were found:** a coverage run over `src/lib` and `src/db`, then reading the uncovered code and the
existing test names. `src/lib` is close to fully covered. The gaps are in `src/db`:

| File | Statements | Never run by a test |
|---|---|---|
| `src/db/backupService.ts` | 96 | list, delete, share, prune, and any restore that succeeds |
| `src/db/catalogueSync.ts` | 190 | startup sync, daily re-check, checklist re-sync, onboarding retry |
| `src/db/repairService.ts` | 9 | everything |
| `src/db/binders.ts` | 60 | delete and rename |
| `src/db/variantService.ts` | 25 | removing a manual variant |
| `src/db/ratesService.ts` | 24 | reading the rate, reading and saving the currency |

## Rules for every area
- Run by the `test-writer` agent on Sonnet, one fresh agent per area, in the order below.
- Tests check behaviour through public functions, on the real migrations (`openTestDb`). Only the network, the file
  system, sharing and the clock are faked. No UI tests, no new dependencies.
- Read the existing tests for the file first. Do not repeat a case that is already there.
- App code changes only in C1. If a test exposes a bug: keep the failing test, uncommitted, stop that area and report it.
  The user decides before any fix.
- Random tests use a fixed seed and print the seed and case on failure.
- After each area, the session breaks the covered code on purpose in one or two places, checks that the new tests fail,
  and undoes it. A test that cannot fail is rewritten.
- Gate per area: `npx tsc --noEmit`, `npm run lint` (0 errors, no more than 43 warnings), `npm test`. Then one `test:` commit.

## Area A: backup files and restore
New `src/db/__tests__/backupService.test.ts`: the real service on a test database, with an in-memory file system.
Also new `src/db/__tests__/repairService.test.ts`.

- **Undo a restore:** restore file X over data Y. The device holds X, and the pre-restore file restores Y exactly.
- **Nothing half-replaced:** a write that fails mid-restore leaves every user table as it was, and the pre-restore file exists.
- **Disk full:** if the pre-restore file cannot be written, the restore stops and no table changes.
- Restoring onto an empty device writes no pre-restore file.
- A failed clean-up of old files does not report the restore as failed.
- The file being restored survives the clean-up, even as the oldest of seven.
- Cards missing from this catalogue are reported under this device's set name; the other cards are restored.
- `listBackups`: newest first; a damaged file is listed with no summary; other files are ignored; no folder gives an empty list.
- `deleteBackup` and `shareBackup` refuse any name the app did not generate (`../pokebinder.db`).
- `readAppliedSchemaVersion`: no migrations table, an empty one, and a database some migrations behind.
- `hasUserData`: nothing, only a binder, only a collection row.
- `readBackupText`: missing file, and a file that is not text.
- `repairStoredData`: a bad stored name blocks `createBackup` before the repair and not after; `updated_at` does not
  move; clean data is untouched.

## Area B: updating from every old version
New `src/db/__tests__/upgradeFromEveryVersion.test.ts`. `openTestDb` gets an optional "migrate up to" argument.

Today only the 6 → 7 step is compared with its SQL migration. The later steps are tested on hand-written objects, so a
backup transform and its migration could disagree without a failure.

- For **every** version from 6 to the one before current: fill a database at that version (binders with each sort, the old `colour` sort,
  spares, manual variants, stacking, settings), then take both routes:
  1. migrate it in place, as an app update does;
  2. export it, validate the file and restore it into a current database.

  `binders`, `pages`, `slots`, `collection`, manual variants and settings must be identical.
- After route 1, every seeded card and owned print is still there, so the two routes cannot agree on losing data.
- The loop reads the migration journal, so the next version is run automatically, but a new table or column is only checked once the test's sample data and comparison include it.

## Area C: catalogue sync
Extend `src/db/__tests__/catalogueSync.test.ts`; new `src/db/__tests__/startupSync.test.ts`.

**C1. Known fix, test first (its own `fix:` commit).** The top-up asks for every card of every due set even when the server
refuses them all.
- **Change from the suggested fix.** The suggestion was to stop after N sets in a row with no details. The due list is in the same order every
  start, so N sets in a row whose only unchecked card always gives 404 would stop the top-up at the same place every
  time, and later sets would never be checked. That is the bug `67801d3` fixed, needing N such sets instead of one.
- **Proposed rule:** stop after **3** sets in a row where no details arrived **and** the server refused at least one card
  (429 or 5xx). A set with only 404s neither counts nor resets the count. Any set that gets details resets it. 3 matches
  `NETWORK_FAILURE_LIMIT`.
- Tests, written first:
  - every card answers 429 (and again with 503), six due sets: only three sets are requested, none is marked checked;
  - four sets in a row with a single 404 card, then a good set: the good set is checked;
  - refused, refused, good, refused, refused, good: both good sets are checked;
  - the two existing tests (one 404 set, lost connection) still pass.
- Code: `src/lib/tcgdex/api.ts` keeps the HTTP status on its error (same message) and adds `refused: boolean` to `SettledDetails`;
  `topUpSetNow` returns `{ refused: boolean }`; `runVariantTopUp` counts with the existing `createFailureStreak`.

**C2. Startup and daily re-check.**
- A sync never changes user data: `binders`, `pages`, `slots`, `collection`, manual variants and colour fixes are identical
  before and after a full startup sync that rewrites the same cards. A card TCGdex no longer lists is kept.
- If the set listing fails, the later stages still run, `runStartupSync` does not throw, and the status returns to idle.
- The re-check runs when due and not again within 24 hours. Its time is saved only when every part succeeded.
- It re-downloads recent, incomplete and image-less sets, and leaves complete old sets alone.
- It re-opens a recent set's top-up after a week, and re-asks unpriced cards after a week.
- New sets: Pocket sets are never stored, and a failed Pocket lookup stores nothing.

**C3. Onboarding and checklist re-sync.**
- Onboarding resumes without re-downloading finished sets, retries failed sets once, and is marked done only when none failed.
- `resyncSet` keeps manual and in-use variants, tops up a placeholder set, and does nothing while the set is busy.

**Suspected bugs these tests will check (from reading the code, not confirmed):**
- **S1.** The daily re-check's unpriced-card loop (`catalogueSync.ts:418`) has no stop at all. Offline or refused, it
  still asks for every due card, 60 at a time. Same kind of problem as C1.
- **S2.** One unpriced card that TCGdex later deletes would answer 404 for good. The re-check would then never count as
  complete, so the whole daily re-check would run at every app start.

## Area D: moves, sorts and edits
New `src/lib/binder/__tests__/diffRandom.test.ts`, `src/db/__tests__/moveListMatchesApply.test.ts` and
`src/db/__tests__/userDataEdits.test.ts`.

- **Move engine, 500 random layouts:** carrying out the steps by hand reaches the target, never puts a card in a full pocket and
  touches each card at most once. The same for the batched instructions the user reads; today no test carries those out.
- **The list matches the app:** for each sort, on random binders with gaps, duplicates and extra pages, following the physical move list gives the
  same arrangement as Apply, and every card is still there once.
- **Sorts are stable facts:** each sort gives the same order whatever order distinct cards arrive in, including undated sets and
  numbers such as `TG12`, `25a` and `?`.
- `deleteBinder` removes that binder's pages and pockets, and leaves `collection` and other binders alone.
- `updateBinder` renames without touching layout, sort or theme.
- `removeManualVariant` refuses an owned or placed variant, removes an unused one, and ignores one that was never added by hand.

## Area E: import
New `src/db/__tests__/importEndToEnd.test.ts`; small additions to the `resolve` and `formats` tests.

- **No row disappears:** for each of the four sample files, run parse → resolve → apply on a real database. Matched rows,
  problems and skipped rows add up to the rows in the file, and every matched print is owned afterwards.
- Applying the same file twice changes nothing the second time, with stacking on and off.
- An import never removes ownership, spares or a placed card.
- Two cards sharing a number and a name in one set are reported as ambiguous, not guessed.
- Importing into a binder deleted meanwhile writes nothing, including to `collection`.
- Files with old Mac line endings, and rows with fewer or more cells than the header.

## Area F: prices and currency
Extend the `ratesService`, `priceService`, `refreshRunner` and `statsSort` tests.

- A batch where some cards fail stores the good ones. The failed cards keep their old prices and stay due.
- Leaving a stats screen mid-refresh (while choosing cards, during a batch, while waiting on another run) starts no more requests and
  reports no more progress.
- Currency: the default is USD; a saved choice is read back; an unknown currency gives no rate instead of a wrong one.
- Missing-list sorts: unpriced cards and cards with no Pokédex number come last in both directions.

## Left out on purpose
- **`useDbReady` (the startup gate) and `useWatchedQuery`.** They are React hooks, and testing them needs a new dependency or moving
  startup code. Area A tests the backup, version check and repair they call. The order "backup fails, so do not migrate" stays checked by
  reading only.
- **`getBinderDetail` and `pooledFetch`.** Nothing uses them. Add them to backlog #52 (unused code) instead of testing them.
- **Template pocket sync and backup file validation.** Already covered in depth.
- **Known backlog items** (#50 template drag, #55 old master-set pockets). Recorded already; no tests for them here.

## Finish
1. Gate: `npx tsc --noEmit`, `npm run lint` (0 errors, no more than 43 warnings), `npm test` against the baseline above.
2. Docs by a Haiku subagent: PROGRESS, the test count in `docs/architecture.md`, backlog #52, and any finding the user defers.
3. Stop. No push, no PR and no review: the user clears the conversation first.
