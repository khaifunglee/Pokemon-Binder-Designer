# Step 8a: Fixes and Android readiness: design

Date: 2026-12-18. Branch: `chore/step8a-fixes`. Roadmap step 8 in `docs/idea.md` (split into
8a–8e on 2026-12-18). Decisions get numbers D44+ when recorded in `docs/idea.md`.

## 1. Intent

Before adding features and before the device pass, close the known defects that would make the
pass noisy or the app unsafe on Android: menus Android can't reach, binders that silently fail to
duplicate, a data-heavy background download, and non-atomic writes. Then clear the low-risk review
leftovers (Tier C) so TestFlight starts from a clean base. The user approved every item as listed
in the backlog; none needs a product decision.

**Success:** every item below is fixed with a test where the logic is testable; tsc, Jest, lint and
the iOS export are green; a Simulator checklist (8a section) passes.

## 2. Goals, non-goals, anti-goals

**Goals (backlog numbers from `docs/idea.md`):**

1. **#37 Menus → `OptionSheet`.** The binder list's collection actions menu (7), the strategy
   picker (6, "Re-sort your physical binder by") and the template menu (5) in
   `src/features/binders/BinderListScreen.tsx` move to `OptionSheet`
   (`src/features/checklist/OptionSheet.tsx`). Sweep the app for any other `Alert.alert` with more
   than three buttons and convert those too. Alerts with ≤ 3 buttons stay alerts.
2. **#36 Large binders.** `createBinder` and `duplicateBinder` insert pockets per page (like
   `appendPagesForSlotsSync`), inside one synchronous transaction, so no statement exceeds SQLite's
   bound-parameter limit. `BinderListScreen` catches a duplicate failure and shows "Couldn't
   duplicate this binder. Please try again." (log `errorSummary(e)` only). Test: duplicating a
   binder of 5,000 pockets succeeds.
3. **#35 Lazy colour work.** The colour queue no longer runs at app start, after onboarding, after
   a placement or after an import. It starts when a collection binder's Colour preview opens or a Colour physical re-sort opens,
   keeps running after either screen closes, and
   only for that binder's cards (`listColourTodos` gains a binder filter that accepts any binder
kind, so 8d can use it for flexible templates). Restore starts no colour work;
   saved readings stay valid because they're keyed on image URI and algorithm version. Runs on any network; the preview's existing "Working out
   colours…" line is the progress. If expo-image's disk cache already holds the small image, read
   it from there instead of downloading (builder: check `Image.getCachePathAsync`; if it isn't
   usable on SDK 54, keep downloading and note it).
4. **Async transactions** (deferred minor). The remaining `db.transaction(async …)` services
   (`slots`, `collectionService`, `importService`, `stackingService`) become synchronous
   transactions, as step 7 did for `organize` and `binders`. Each converted multi-step write gets
   a test that a mid-way failure rolls back the earlier writes.
5. **Tier C, as written in the backlog:**
   - #21 import hardening: on-disk size check for the 5 MB cap; delete the cached CSV copy after
     import (success or failure); strip U+200B, U+2060, U+FEFF from shown text; a 50 MB byte cap
     on backup restore before parsing.
   - #22 `scripts/import-catalogue-snapshot.sh` takes the DB path as an argument, or fails when
     more than one DB matches.
   - #24 the validator checks `dex_number` / `seen_card_id` against the pocket's binder kind and
     scope (page → binder map in `checkReferences`).
   - #25 `assertCollectionBinder` in `applyImport`, `duplicateBinder`, mirror capture and stacking.
   - #26 template restore order applies the shown plan: pass the shown plan's fingerprint to
     `applyTemplateRestore` and refuse (with the existing stale flow) if it changed.
   - #28 the template setup screen's set sections move to a tested `src/lib/template/` helper.
   - #29 one shared pager component for `BinderScreen` and `TemplateBinderView` (same behaviour,
     page-turn included). Pure refactor; no visual change.
   - #33 unit tests for `useTemplateStats` logic. Extract the cancel / coalesce / final-reload logic
     into a pure helper in `src/lib/prices/`; 8c reuses this helper for the owned list.
   - #34 step 6 leftovers: an exchange-rate response with no rates fails validation and doesn't
     mark the cache fresh; a re-opened stats screen doesn't fetch the same batch twice; a template
     with nothing in scope reads "Nothing in this scope yet"; the Stats route shows "This binder no
     longer exists." for a missing binder.
   - Deferred minors from steps 1–3 in `docs/idea.md` that are still open, where they're a small
     code change: response-size cap before `res.json()` on TCGdex calls (2 MB), truncated
     GraphQL error logs, a failed restore shows the self-check's readable reason, an upper bound on
     the startup repair, restore refuses pages with fewer pockets than their layout. The two
     "variant" deferred minors from step 2 stay deferred (documented, no behaviour bug).
   - #23 is a Simulator retest, folded into the step 8 device pass, not code.

**Non-goals:** any new feature (8b–8e); Tier B items that need a device (#5, #20, #32, #38, the
step 7 unknowns), which are judged in the device pass.

**Anti-goals:** a refactor that changes behaviour (the pager, #29); losing user data on a failed
write; raw error text in an alert.

## 3. Constraints

Expo Go SDK 54, no new dependencies. CLAUDE.md rules apply (offline-first, migrations need
`upgrades.ts` entries; none is expected in 8a). TDD: bug fixes get a reproducing test first.
Never edit `src/lib/import/__tests__/groundTruth.test.ts`.

## 4. Approaches

- **One PR with every fix (chosen)** vs. a PR per item. One PR matches the user's "8a" unit; each
  fix is still its own commit.
- **#35 trigger:** on Colour preview open (chosen, from the handoff) vs. on binder open (downloads
  for users who never use Colour) vs. Wi-Fi only (blocks a user-initiated action for no reason).
- **#29 pager:** extract a shared component (chosen; the user approved the backlog item) vs. leave
  both pagers. Risky only if it changes the gesture; the Simulator checklist covers page turns in
  both binder kinds.

## 5. Left to the builder

Commit order, helper names, how to test the hook logic, and the exact sweep for >3-button alerts.

## 6. Verification

tsc, Jest, lint (0 errors), `npx expo export --platform ios`. A per-task review, a final
whole-branch review, a `security-auditor` pass (input handling, backups and storage are touched),
and a `test-writer` edge-case pass. A Simulator checklist section for 8a in
`docs/superpowers/plans/2026-12-18-step8-simulator-checklist.md`. PR opened, not merged.
