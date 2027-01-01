# PROGRESS

Working agreement: CLAUDE.md is authoritative (product, stack, data model,
milestones M0–M4, scope exclusions). Loop per milestone: plan → approval →
small committed steps → `npx tsc --noEmit` + `npm test` green before each
commit. Pure logic in `src/lib/` first, unit-tested before UI. This file must
always be enough for a fresh session to resume.

## Status (2027-01-01): the pre-release review fixes are merged as PR #16 (2026-12-29, merge commit `048bb92`) after the Simulator pass (R1–R23) and the review of the fix diff; the whole-codebase test pass is merged as PR #22 (2026-12-30, merge commit `8fd60b9`) after its review and Simulator check; release prep is merged as PR #24 (2027-01-01, merge commit `182a142`) after its review, and the first TestFlight build is done (see the section below; plan: `docs/superpowers/plans/2026-12-30-release-prep.md`). Store name Grail Pages (D56). Before that, (2026-12-23): step 7 (collection binders) is merged as PR #8 (2026-12-17); step 8 is split into 8a–8e + the device pass (D44). Steps 8a–8d are merged (PRs #9–#12, 2026-12-21) after the Simulator pass. Step 8e (onboarding tour) is merged as PR #13 (2026-12-22, merge commit `ad0bc7c`). Step 8f is merged as PR #14 (2026-12-22, merge commit `070385b`) after its Simulator check passed (F1–F11 on the iPhone SE Simulator). All implementation planned before the SDK upgrade is done (8f was the last planned step). The Expo SDK 58 upgrade is merged as PR #15 (2026-12-23, merge commit `8bb8379`) after its on-screen checks (C1–C12, Simulator and phone) and review; then the pre-release review and release prep (D54), SDK 59 in January, then the device pass (D53). Step 6 (template stats/prices) is merged as PR #7 (2026-12-15). Step 5 (template binders) is merged as PR #6 (2026-12-14); the pre-step-6 cleanup is done. Steps 1–4b are merged (PR #1–#5; 4a = PR #4, 2026-12-06; 4b = PR #5, 2026-12-10). Verdicts, decisions D1–D65 and roadmap: docs/idea.md. Code map: docs/architecture.md.

## First TestFlight build (2027-01-01) — build 4 is on TestFlight, phone checks passed

- **Builds:** build 3 (`8af2e74`, EAS `ff94333e`) was not uploaded. Checking its app file showed no Photos add-only text (`NSPhotoLibraryAddUsageDescription`). Without it, iOS can close the app on "Save Image" in the share sheet. The crash was not reproduced; this cause is the one developers report. Expo Go has its own text, which hid the gap. Build 4 (`93bde1e`, EAS `d8467df8`, version 1.0.0) is uploaded to TestFlight. Its file matches build 3 except for the build number and the Photos text.
- **Photos fix (`93bde1e`):** the text is "Lets you save a picture of a binder page to your photos." It asks for add-only access; the app does not read the library. The test in `src/lib/__tests__/appConfig.test.ts` failed before the fix.
- **Build 4 file checks:** Xcode 27.1, iOS 16.4 minimum, iPhone only (`UIDeviceFamily`), encryption flag false, arbitrary loads off, App Store profile, no dev launcher, no private notes.
- **Phone checks (user, build 4), all passed:** icon, name, splash, card download; backup from Expo Go restored, with binders, owned counts and settings matching; Save Image; About links; offline start; VoiceOver (R24).
- **Check results on `93bde1e`:** `npx tsc --noEmit` 0 errors. `npm run lint` 0 errors, 43 warnings. `npm test` 148 suites, 2725 passed, 1 skipped, 2 todo (2728 total). No code review was run on this small change.
- **Apple's processing email:** the user has not reported a warning.
- **Next:** the README and doc drift; js-yaml high alerts (development tooling only); SDK 59 in January; the device pass (mirror capture and physical re-sort on real binders, 60fps); App Store submission. External testers need Beta App Review first, and the card images decision (D65) is still open. Which build they get is not decided; inviting them on the SDK 59 build is a suggestion.

## Release prep (2026-12-30 to 2027-01-01) — merged as PR #24 (2027-01-01, merge commit `182a142`)

- **Plan:** `docs/superpowers/plans/2026-12-30-release-prep.md`. Decisions 1–6 are D60–D65 in `docs/idea.md`. Branch off `origin/master` (`331ca0f`).
- **Commits**, oldest first:
  - `aaa8d7b` docs: plan release prep for the first TestFlight build
  - `2621c84` docs: record PR #22 as merged
  - `1a5c24b` chore: set the store name, bundle id and EAS build profiles
  - `52c0850` feat: name exported files after the store name
  - `c887454` docs: record the TCGdex answers and tick off the file names task
  - `d038afc` chore: link the EAS project
  - `e49eef8` fix: show the store name on the home screen, in the tour and in backup messages
  - `5c341a9` feat: add an About screen with the unofficial notice and privacy policy link
  - `07d4ca9` docs: add the privacy policy and support pages
  - `e8201e5` feat: add the app icon and splash screen
  - `6e2c5de` chore: keep private working notes out of EAS uploads
  - `4a734be` fix: let Settings scroll so the privacy link stays reachable with large text
  - `75aa10a` docs: correct the privacy policy and the backup export steps
- **What changed:**
  - `app.json`: name Grail Pages, slug `grail-pages`, bundle id `com.khaifunglee.grailpages`, iPhone only, `ios.config.usesNonExemptEncryption` `false`, a privacy manifest with no tracking and no collected data types, the splash screen plugin and the EAS project link.
  - `eas.json`: profiles `development`, `development-simulator` and `production` (`autoIncrement`).
  - The store name shows on the home screen, in the tour and in backup messages. Kept on purpose: database `pokebinder.db`, backup format `pokebinder-backup`, the repo name and the npm package name.
  - Exported files are named `grail-pages-…` (D64). Old `pokebinder-backup-` names are still listed, restored and pruned.
  - About screen (Settings, "About and privacy"): unofficial notice, data credits, Privacy policy and Support links. An alert shows the address if a link can't open.
  - Icon and splash screen (D62). `expo-splash-screen` and `expo-dev-client` are added (D61).
  - Privacy policy and support page on GitHub Pages, from a separate public repo (D63).
  - `.superpowers/` is in the root `.gitignore` (see the review below).
  - Settings scrolls, so the privacy link stays reachable with large text.
- **Review** (2027-01-01, at `e8201e5`): code-reviewer: 0 Critical, 2 Important, 5 Minor. security-auditor: 0 Critical, 0 High, 2 Medium, 4 Low, plus Info.
  - Fixed:
    - `6e2c5de`: `.superpowers/` (private working notes) went into the EAS source upload of the Simulator build. EAS reads only the root `.gitignore`, and the folder was ignored only by nested ignore files and `.git/info/exclude`. It is now in the root `.gitignore`. `eas build:inspect --stage archive` shows 0 of its files (137 before). A pattern search of those files found no keys or common personal email addresses. The user had Simulator build 3b9fd01b deleted from the Expo project on 2027-01-01; whether Expo also removed its copy of the source is not confirmed.
    - `4a734be`: Settings scrolls, and Settings and About keep clear of the home indicator. Before, the privacy link could be off screen with very large text.
    - `75aa10a`: privacy policy and support page corrected and republished (public repo commit `db9fd39`). Price requests: one per card, and together they can show much of what the user owns or is missing. The developer claim is limited to what the app sends. The export step is "tap ⋯ next to the backup, choose Export…". The CSS works on iOS 16.4.
  - Accepted, not changed:
    - A release build registers the URL schemes `exp+grail-pages` and `com.khaifunglee.grailpages` (seen in a scratch prebuild). The dev launcher is Debug-only and the app has no link handling, so a link can only open the app.
    - `scripts/import-catalogue-snapshot.sh` looks only in Expo Go and may find two databases after the slug change. Passing the database path still works.
- **Check results** (on the code of `75aa10a`; one phrase in `privacy.html` changed after the run): `npx tsc --noEmit` 0 errors. `npm run lint` 0 errors, 43 warnings. `npm test` 147 suites, 2724 passed, 1 skipped, 2 todo (2727 total). `npx expo export --platform ios` OK. On `e8201e5` (dependencies unchanged since): `npx expo install --check` OK; `npm audit --omit=dev --audit-level=high` passes (3 known moderate).
- **Simulator check:** passed on `e8201e5` (plan Task 4 Step 4 and Task 5 Step 4). The Settings scroll change in `4a734be` passed its own check on 2027-01-01. The icon and splash screen were checked in the development build on the Simulator. The development build has not run on a phone: that needs a build with the `development` profile.
- **Not tested:** an iPad. R25 (iPhone only) was confirmed from the build file, not on an iPad or in App Store Connect. The production build, TestFlight, a real phone and VoiceOver (R24) are done on build 4 (see the section above).
- **Data:** Expo Go keeps data per owner and slug, so the new slug makes the old Expo Go data look empty. Restore it from a saved backup (plan Tasks 1 and 7).
- **Next:** see the First TestFlight build section above.

## Whole-codebase test pass (2026-12-29) — merged as PR #22 (2026-12-30, merge commit `8fd60b9`)

- **Plan:** `docs/superpowers/plans/2026-12-29-whole-codebase-tests.md`. Commits, oldest first:
  - `7111842` test: backup files, restore and the name repair (Area A)
  - `23877a4` test: migrating in place compared with restoring an old backup, for every backup version (Area B)
  - `651f553` fix: the variant top-up stops when the server refuses three sets in a row (429 or 5xx). Sets that only answer 404 don't count towards the three. This was the "Left for later" item from the PR #16 review.
  - `42e18b2` test: startup sync, the daily re-check, onboarding and re-sync (Area C)
  - `98e6475` test: move lists, sorts and binder edits on random binders (Area D)
  - `08bed24` test: no import row disappears and nothing is removed (Area E)
  - `622e043` test: leaving a price screen mid-refresh, currency choice, stats sort ties (Area F)
  - `6d715a5` fix: two bugs the new tests found in the daily re-check (`runDailyRecheck`, `src/db/catalogueSync.ts`):
    1. Offline or refused, it asked for every due unpriced card. Now it stops after the first batch (60 cards) where nothing arrived.
    2. A card or a whole set that TCGdex deleted (404) kept the re-check from ever counting as done, so it ran again at every app start. A 404 no longer counts as a failure. The card and set stay on the device.
    No user data was at risk from either bug.
- **Break check:** tests were checked by breaking the code on purpose in scratch copies. 63 of 64 breaks were caught. The one not caught removed a check in `refreshRunner.ts` that later checks repeat, so behaviour did not change.
- **Review** (2026-12-29, at `47cad1d`):
  - code-reviewer: 0 Critical, 3 Important, 5 Minor. security-auditor: 0 Critical, High or Medium, 6 Low.
  - Fixed afterwards, oldest first:
    - `4633f48` fix: the variant top-up tries due sets in random order. In a fixed order, three sets refused every time stopped it at the same place at every start.
    - `76ec9b6` fix: the unpriced card re-check also uses a random order, for the same reason (a full batch of 60 that fails every time).
    - `28b53a7` fix: a set's top-up is finished when its only failures are deleted cards (404) and at least one card arrived. Before, the whole set could be downloaded at every start.
    - `ec798b4` fix: a 403 counts as a refusal, like 429 and 5xx.
    - `6493201` test: a re-check cut short (offline or refused) is not recorded as done.
    - `158cb5f` test: the random-binder coverage check runs on its own.
  - Left for later (all on master before this branch):
    - a card answer without a variants block resets the card's flag variants, and an empty TCGplayer price block deletes its stored prices (`applyRestDetails`, `src/db/ingest.ts`) (merged as PR #23, merge commit `331ca0f`);
    - an empty card list marks a set as synced and takes it out of the variant top-up (`syncSetCardsNow`);
    - a card id in a set download is not checked against the requested set's prefix (`fetchSetCards`);
    - a refused GraphQL set download does not stop the sync early (`syncSets`);
    - an unpriced card that answers 404 is asked for daily, not weekly.
- **Check results** at `158cb5f`: `npx tsc --noEmit` clean; `npm run lint` 0 errors, 43 warnings; `npm test` 147 suites, 2688 passed, 1 skipped, 2 todo (2691 total). Before the pass: 137 suites, 2524 passed, 1 skipped, 2 todo.
- **Checks:** the Simulator check passed (2026-12-30: background sync online, user data unchanged, offline start); `npm audit` passed in CI; `npx expo export` was not run.
- **Dependabot / CI:** PR #21 (`fix/node-forge-audit`) updates node-forge to 1.6.0 and stops Dependabot from proposing ESLint major updates. Its CI passed. It is merged (2026-12-29, merge commit `df522f4`). CI passed on PR #22 and on `master` after the merge. Dependabot PRs #18–#20 are open.

## Pre-release review and fixes (2026-12-24) — merged as PR #16 (2026-12-29, merge commit `048bb92`)

- **Review** of `7ae3127`: the threat model (`docs/security/threat-model-whole-app.md`), one security audit and three code reviews (`src/lib`, `src/db`, `src/features`). Result: 1 Critical, 9 Important and smaller findings. No Critical or High security finding. Plan: `docs/superpowers/plans/2026-12-24-pre-release-review-fixes.md`. Decisions D54–D59 in `docs/idea.md`. Backlog #50–#58 holds the items left out.
- **Fixes**, oldest first (`git log --oneline 048bb92^1..048bb92^2`):
  - `cfa83bc` refuse a pocket move when the binder changed since pick-up (the Critical finding)
  - `828bb68` skip malformed set answers instead of failing the whole listing
  - `67801d3` keep the variant top-up going when a card only ever fails to answer
  - `a888232` top up variants again when a checked set gains cards
  - `36eabe2` keep stored prices when a card answers without price data
  - `0bd6f93` never prune the newest manual backup
  - `acd9633` stack each binder once when upgrading an old backup
  - `b8b3072` stop binders growing past what a backup can restore
  - `99685d0` match accented set names and unnumbered card names on import
  - `4705ecf` refuse a CSV with an unclosed quote and stop reading oversized ones early
  - `a16ff45` give the exchange rate request a timeout and a size cap
  - `559439f` show yen and won without decimals
  - `6a19c69` list a card once when it repeats a dex number
  - `cab3f28` treat Mega Hyper Rare as full art and Gold
  - `05046fd` report a price run as failed when the batch it waited on failed
  - `fa5bd0a` correct the variant top-up comment about prices
  - `59518f8` check the move source again when the target is tapped
  - `0583914` normalise each card name once per import
  - `29baf79` coalesce live queries on tables that get bulk writes
  - `11a4c43` keep the template steps usable with the keyboard open
  - `7169a91` build for iPhone only
  - `7763b39` show a retry screen instead of closing on a render crash
  - `7d4a5e7` report the actions that failed silently
  - `53d1a99` say why a change was refused
  - `dea7e73` virtualise the import preview
  - `2d7366e` delete the page PNG after sharing and ignore double taps
  - `1921d0c` label pockets and icon buttons for VoiceOver
  - `b8a338a` keep the bottom controls clear of the home indicator
  - `d74611a` ask before leaving a part-done move list
  - `6997b87` suggest a backup after the first import
  - `c13aedf` export the latest backup when the database update fails
  - `d9ea122` drop the picker hint about browsing a set to download it
  - `e236c5d` keep the pickers closed after a card is added
  - `c3e8a0c` ci: run type check, lint, tests and audit on pull requests
  - `f44847b` let Dependabot update packages not tied to the Expo SDK
  - `7064b2b` record the store name, subtitle and bundle id (docs only)
  - `6699448` show the date and reason of the latest backup on the failed-update screen
  - `287d2ab` correct the privacy, audit coverage and backup limit wording (docs, plus comments in three code files)
- **Review of the fix diff** (2026-12-27, at `e872279`): code-reviewer found 0 Critical, 0 Important, 6 Minor. security-auditor found 0 Critical, High or Medium, 6 Low, and no secrets. Fixed afterwards in `6699448` and `287d2ab`. Left for later: the variant top-up keeps requesting when the server refuses every card (`src/db/catalogueSync.ts`) (fixed later in `651f553`); decide whether the App Privacy "Data Not Collected" label holds; VoiceOver labels omit the variant and mirror capture pockets are announced as buttons that do nothing (device pass); a second drag right after a template swap can act on a stale view (pre-existing, no cards lost); the failed-update screen reads every backup at once, and failed starts keep adding pre-update backups.
- **Check results** at `287d2ab` (nothing after it changes app code): `npx tsc --noEmit` clean; `npm run lint` 0 errors, 43 warnings; `npm test` 137 suites, 2524 passed, 1 skipped, 2 todo (2527 total); `npm audit --omit=dev --audit-level=high` passes (3 moderate, build tooling); `npx expo export --platform ios` OK; `npx expo install --check` up to date.
- **CI:** the workflow passed on PR #16 (2026-12-27). The run on `master` after the merge failed only at the audit step, because of new `node-forge` advisories (build tooling, through `@expo/cli`). The fix is PR #21 (merged 2026-12-29, merge commit `df522f4`).
- **Not verified yet:**
  - The Simulator pass is done for R1–R23 (reported 2026-12-27; R14 on an iPhone 17 Simulator). R24 (VoiceOver) passed on a real phone with TestFlight build 4, and R25 (iPhone-only) was confirmed from the build file (2027-01-01). Both `[DEV]` items are closed.
  - The backup date and reason line on the failed-update screen (`6699448`) was not separately confirmed on screen.
  - Android has not been tested.
  - Done in PR #24 (2027-01-01): the store icon, the bundle id and name in `app.json`, the privacy policy, the encryption declaration and `eas.json`. Still open: the App Privacy label (to decide before the App Store).

## Expo SDK 58 upgrade (2026-12-22) — merged as PR #15 (2026-12-23, merge commit `8bb8379`)

Spec: docs/superpowers/specs/2026-12-22-expo-sdk-58-upgrade-design.md. Plan: docs/superpowers/plans/2026-12-22-expo-sdk-58-upgrade.md. On-screen checks: docs/superpowers/plans/2026-12-22-expo-sdk-58-checklist.md (C1–C12). Decision: docs/idea.md D53.

| Commit | SDK | Code changes besides versions | Gate |
|---|---|---|---|
| `e855cb7` | 55 | comment on the Hermes speed test | lint 0 errors, 2 warnings; doctor 19/20 (Xcode version only) |
| `34f6208` | 56 | `absoluteFillObject` → `absoluteFill` (2 files); 4 lint rules to `warn` | lint 0 errors, 43 warnings; doctor 21/22 (Hermes V1 memory regression, fixed in 57) |
| `2fdfe5d` | 57 | none | lint 0 errors, 43 warnings; doctor 20/21 (Xcode version only) |
| `a8dae66` | 58 | view ref types (`HostInstance`), pager gesture type, one `null` → `undefined` | lint 0 errors, 43 warnings; doctor 20/20; `expo install --check` up to date |

- At every step: `tsc` clean; `npm test` 123 suites, 2414 passed, 1 skipped, 2 todo; iOS export OK with 11 `CREATE TABLE` statements (migrations bundled).
- SDK 54 baseline: 123 suites, 2415 passed, 2 todo; lint 0 errors, 2 warnings; doctor 16/18.
- No schema, migration or backup format change. `app.json` unchanged. New dev dependency: `@react-native/jest-preset`.
- Findings:
  - From SDK 55, React Native ships only the Hermes compiler, so the Hermes speed test in `resolve.test.ts` skips itself (the 1 skipped). The check moves on screen (C11).
  - `eslint-config-expo` 56 adds React Compiler rules that report 41 problems in working code; they are warnings for now (backlog #49).
  - `@react-native/jest-preset` is needed from SDK 56.
  - SDK 58 expects Jest 30, so `jest` and `@types/jest` were upgraded.
- Also moved, inside unchanged `package.json` ranges (at the SDK 57 install): `@react-navigation/native` 7.3.8 → 7.5.5, `core` 7.25.0 → 7.25.3, `elements` 2.9.30 → 2.9.49.
- `npm audit` after the 58 install reports 42 findings (24 moderate, 17 high, 1 critical), assessed on 2026-12-23, see below.
- On-screen results: C1–C12 all passed on the iPhone SE (3rd gen) Simulator, iOS 17.5, and on the phone, both in Expo Go SDK 58. C10 on the phone used the SDK 54 backup of 2026-12-21. C11 used the git-ignored fixture `.superpowers/sim-fixtures-2026-12-23/c11-padded-names.csv` (names padded with 400 spaces reach card matching; names over 500 characters are skipped as "cell too long").
- C5 on the phone found two problems, both fixed. The re-checks (C3, C5, colour sort, C11) were done after the fixes, at `b42d3b6`.
  - `b3887a6` fix: the dragged card sat 20–30 px below the finger, though it dropped in the right pocket. `DragOverlay` drew it with window coordinates inside a container that starts below the header. It is now centred on the finger, using the measured container origin and `floatingCardOrigin` in `src/lib/binder/dnd.ts` (2 new tests). The placement code did not change; the bug was there before the upgrade.
  - `b42d3b6` fix: the first Colour sort in a big binder could restart the app and return to the home page (development only). `colourQueue.ts` loaded `skiaDecode` with `import()`, which downloads a separate bundle in development; Expo reloads the app if the dev server connection has dropped by then (inferred from Expo's code). It now uses `require`. No automated test: Jest can't reproduce it.
- React Navigation stays at 7.5.5 (user decision, 2026-12-23).
- Gate after the C5 fixes: `tsc` clean; `npm test` 123 suites, 2416 passed, 1 skipped, 2 todo; lint 0 errors, 43 warnings; iOS export OK with 11 `CREATE TABLE`; doctor 20/20.
- Timing note: `colourQueue.test.ts` and `resolve.test.ts` can fail when the whole gate runs in parallel on a busy Mac (seen once, 2026-12-22). They pass on their own, so run `npm test` separately from the other checks.
- Review on 2026-12-23: one code-reviewer and one security-auditor over `master..chore/expo-sdk-58`, with `npm audit --omit=dev` and the cross-spawn advisory checked.
  - Fixed: lost connections were not recognised. Since SDK 56 the global `fetch` is Expo's, whose errors did not match `isNetworkError`, so the download did not stop after 3 failures and did not say "Connection lost". `getJson`, `postGraphql` and `readCappedJson` (`src/lib/tcgdex/api.ts`, `graphql.ts`) now tag a failed request or body read as `NetworkError`, and `isNetworkError` in `src/db/catalogueSync.ts` checks that class. 5 new tests in `src/db/__tests__/catalogueSync.test.ts` (3 failed before the fix). C3 repeated on screen after the fix: passed (2026-12-23).
  - Fixed: out-of-date fetch comments.
  - Fixed: `expo` 58.1.5, `expo-sharing` 58.0.25, `expo-sqlite` 58.0.20, `jest-expo` 58.0.18; `expo install --check` up to date. `app.json` unchanged.
  - Fixed: plain `npm audit fix` (cross-spawn 7.1.2, semver 6.3.2 and 7.8.6, ws 7.5.16). `npm audit --omit=dev` went from 17 to 14 findings (0 critical, 12 high, 2 moderate), all from `plist` and `minimatch` in build tooling. The critical cross-spawn advisory is not in the production iOS or Android bundles; the vulnerable code runs only on Windows, and the repo has no CI.
  - Accepted: the `plist` and `minimatch` advisories (only `npm audit fix --force` offers them; wait for Expo). The 4 lint rules stay warnings (backlog #49).
  - Deferred: a CSV import with a long run of spaces in the device pass (the Hermes speed test is skipped); Android `allowBackup` and `SYSTEM_ALERT_WINDOW` before a store release; ~~the old test count in `docs/architecture.md`~~ *Done 2026-12-23 (124 suites / 2424 tests).*
  - Gate after the fixes: `tsc` clean; `npm test` 124 suites, 2421 passed, 1 skipped, 2 todo; lint 0 errors, 43 warnings; iOS export OK; `expo install --check` up to date. `expo-doctor` not run.
- Merged as PR #15 (2026-12-23, merge commit `8bb8379`). Next: SDK 59 in January, then the device pass (D53).

## Roadmap step 8f: search fixes and template move animation (2026-12-22) — merged as PR #14 (2026-12-22, merge commit `070385b`)

Backlog items #42 (apostrophe search), #45 (dotted set ids) and #43 (template move animation). Simulator checks: docs/superpowers/plans/2026-12-22-step8f-simulator-checklist.md (F1–F11).

- Commits (oldest first): `fce0441` apostrophes (#42); `ad7819b` dotted set ids (#45); `3ff1f8f` greyscale missing cards in the template move animation (#43); `19e973a` mirror capture search folds accents and apostrophes (added at the user's request).
- Search: a straight apostrophe matches the curly ’ and ‘ in the picker, the checklist and mirror capture. `sv3.5` and `sv03.5` find set sv03.5 (151). A dotted word alone keeps every card inside an open set. `sv3` behaves as before.
- Move animation: on an artist or Pokémon template, missing cards stay black and white while they slide and fade. Collection binders are unchanged.
- No schema change, no migration, no backup change.
- Verification (on `19e973a`, re-run in the main session): `npx tsc --noEmit` clean; `npm test` 123 suites, 2408 passed, 2 todo (baseline 2380 passed); `npm run lint` 0 errors, 2 existing warnings (`src/navigation/types.ts`); `npx expo export --platform ios` OK (implementer's run).
- Status: built, code-reviewed, security-audited and checked on the iPhone SE Simulator (2026-12-22, F1–F11 all passed). Merged as PR #14 (2026-12-22, merge commit `070385b`).
- The greyscale move animation (F9) has been seen on the Simulator only, not on a physical device.

## Roadmap step 8e: onboarding tour (2026-12-21) — merged as PR #13 (2026-12-22, merge commit `ad0bc7c`)

Spec: docs/superpowers/specs/2026-12-21-step8e-onboarding-tour-design.md. Plan: docs/superpowers/plans/2026-12-21-step8e-onboarding-tour.md. Decisions: docs/idea.md D50 (backlog #47 deferred). Simulator checks: docs/superpowers/plans/2026-12-21-step8e-simulator-checklist.md (E1–E35).

- Commits: `39b031d` gate logic; `e729fa8` pager and copy; `b20681c` mock-up visuals; `5a364cf` tour on the first-launch download screen; `db3466b` replay from Settings.
- Scope: 13 pages (`src/lib/onboarding/tourPages.ts`, copy capped at 28 / 300 characters, each gesture checked against the app). Binder pages use mock-ups from sample data; looping mock-ups show their end frame under reduce motion. No auto-show for existing installs.
- Gate: `tourGate.ts` decides what the download screen shows. Onboarding finishes only when the download succeeded and the tour is closed. Retry closes the tour.
- Replay: a `Tour` full-screen route from Settings ("Replay app tour"). Done or Skip returns to Settings.
- Tour images: 16 TCGdex card images (about 380 KB) are bundled in `assets/tour-cards/` (credits in its `SOURCES.md`) so the mock-ups show real cards offline; the checklist page shows three real `ChecklistRow`s.
- No schema change, no migration, no backup change.
- Verification (implementer's Task 5 run): `tsc` clean; `npm test` 123 suites, 2380 passed, 2 todo (baseline 121 suites / 2368 passed); lint 0 errors, 2 warnings (pre-existing); `npx expo export --platform ios` OK. Not run again in the docs commit.
- Simulator checklist E1–E35 passed before the merge (PR #13). It covered: tour during the download, finishing early, download finishing mid-tour, Airplane mode pause and Retry, Settings replay and Skip, reduce-motion stills, iPhone SE fit of all 13 pages, copy accuracy (including the add-card long-press on a card with 2+ variants). Also unchecked: PageGrid and GreyscaleCardFace with null image URIs.
- Known minors: the download strip only responds to a tap while paused; after the tour closes on success, one frame may show only the "Card catalogue" title before the app opens.

## Simulator pass and merge (2026-12-21): steps 8a–8d merged

- Simulator pass on iPhone SE (3rd gen), iOS 17.5, Expo Go, on `feat/step8d-flexible-templates`:
  - 8a: all 14 checks pass.
  - 8b: all 24 checks pass, including 21 (fresh install; the backup restored onto it) and 22 (upgrade from 8a: migrations 0010 and 0011 applied, and the app made 2 pre-update backups).
  - 8c: all 13 checks pass.
  - 8d: all 13 checks pass, plus R1 (picker double-tap adds the card once) and R2 (collection drag, edge flip and the card-move animation still work).
  - The Expo Go launch crash fix (`SELECT 1;` in migrations 0010 and 0011) is confirmed on the Simulator.
- Two follow-up commits, made on 8b and merged up to 8c and 8d (no force-push):
  - `291e462` fix: search matches zero-padded set ids (`sv3` finds `sv03`; `swsh1` doesn't match `swsh10`). Pure helper `setIdForms` in `src/lib/search.ts`.
  - `766b2d8` feat: collection rows on the home list show "N cards" in place of "N pockets/page". Template rows keep "pockets/page".
- Merged into master with merge commits, in order: #9 → `e41de3d`, #10 → `9762650`, #11 → `6cfccc9`, #12 → `0954d3c`.
- Verified on master `0954d3c`: master's files match the 8d branch; tsc clean; Jest 121 suites, 2368 passed, 2 todo; lint 0 errors (2 existing warnings); `npx expo export --platform ios` OK.
- Device pass deferred until after the Expo SDK upgrade (`docs/idea.md` D52).
- New backlog items: #44 (template owned/total on home rows), #45 (dotted set ids in search), #46 (8c owned list redraws on each price tick).

## Roadmap step 8d: flexible templates (2026-12-19) — built on `feat/step8d-flexible-templates`, merged as PR #12 (2026-12-21)

Plan: docs/superpowers/plans/2026-12-19-step8d-flexible-templates.md (commit 8db9239). Decisions: docs/idea.md D47 (amends D24, D25), D51. Simulator checks: section 8d of docs/superpowers/plans/2026-12-18-step8-simulator-checklist.md.

- Scope: a "master set by Pokémon" template (one species, all forms, complete or master) joins artist. Artist and Pokémon templates can be sorted (preview → Apply, `src/db/templateOrganize.ts`, slot loading in `src/db/organizeSlots.ts`), dragged and given hand-added cards. Set and Pokédex templates stay fixed.
- Sort: `src/lib/template/templateSort.ts` (natural order with extras last). The sort uses the collection organize engine. Physical re-sort and pocket swap work for flexible templates; the label is `Release order`.
- Drag: `useBinderDrag` and `useCardMovePlayback` are shared with the collection binder (refactor 8ce7bae). Drag gives no move list. `seen_card_id` moves with its pocket (D51).
- Hand-added cards: `src/features/cards/pickTarget.ts` routes a picked card to a flexible template and adds it with `addTemplateExtra` (`src/db/templateService.ts`); complete-mode extras are stored with `variant: null`, master-mode extras take the card's variant (`null` only for a card with no variants).
- Pokémon scope: `src/features/template/PokemonScopePicker.tsx`; pockets come from the species index. It reads `dex_ids` first and borrows a dex number from the cleaned card name only when `dex_ids` is empty (114 of 17,970 Pokémon cards on the 2026-12-19 catalogue, all in `me06`, placed by the fallback; D51).
- Migration 0011 (`drizzle/0011_step8d-flexible-templates.sql`) is a no-op; the backup schema moves to version 12. The `UPGRADES` entry is an identity (no backed-up table changed shape).
- Carry-over from 8c fixed (Task 5, c718679): the template Restore order plan goes stale when the catalogue's natural order changes (fingerprint = slot fingerprint | natural-order fingerprint).
- Pokémon master in-scope keys are not cached, because card variants change without a `catalogueVersion` bump; complete and artist keys are cached.
- `pagerGridGeometry` moved from `BinderScreen.tsx` to `src/lib/binder/spreadLayout.ts`.
- Not yet checked on the Simulator: drag, card-move animation, picker add-card, create flow. Simulator pass after review.
- Verification (2026-12-19, at aa49a59, before the docs commit): `tsc` clean; `npm test` 119 suites, 2342 passed, 2 todo; lint 0 errors, 2 warnings (pre-existing, `src/navigation/types.ts`); `expo export --platform ios` OK. Review pending.

## Roadmap step 8c: prices on collection binders (2026-12-19) — built on `feat/step8c-collection-prices`, merged as PR #11 (2026-12-21)

Spec: docs/superpowers/specs/2026-12-18-step8c-collection-prices-design.md. Plan: docs/superpowers/plans/2026-12-19-step8c-collection-prices.md. Decisions: docs/idea.md D46 (amends D19, D32). Simulator checks: section 8c of docs/superpowers/plans/2026-12-18-step8-simulator-checklist.md.

- Carry-overs from 8b: `refreshRunner` catches a mid-run reload that throws or rejects (it goes to `onError` and the run continues); `cancel()` resets `state()` to idle. Removed the test-only `refreshCardPrices` from `priceService` (kept `findStalePriceIds` and `refreshPriceBatch`; tests ported).
- Shared hook (`src/features/prices/usePricedData.ts`): serial-queue reload, coalesced runner, rates and the currency sheet. Used by template stats (`useTemplateStats` is now a thin wrapper) and the owned list. `PriceStatusLines.tsx` renders "Updating prices… N of M" and the failure line.
- `statsService.loadOwnedList` returns `{ rows, priceTargets }`. Rows carry `dexNumber`, `priceUsd` and `priceFetchedAt`: the stored price of the placed variant (`slots.variant ?? 'normal'`, exact match). `lib/binder/ownedList` gains `ownedValue` and `ownedSortItem`; `ownedNewestFirst` is deleted.
- `OwnedListScreen`: per-row price or a dash; "Estimated value: <total> · TCGplayer market prices, as of <oldest date>"; "N cards without a price"; currency button; six-option stats sort (default Set + number, grouped by set; Print date replaces Newest first); price refresh on open.
- No schema change, no migration, no `UPGRADES` entry. Prices are not backed up.
- Not in 8c: cost-to-complete on collection binders; prices in checklists, the picker, binder pages or the home page.
- Verification (2026-12-19): `tsc` clean; `npm test` 116 suites, 2219 passed, 2 todo; lint 0 errors, 2 warnings (pre-existing, `src/navigation/types.ts`); `expo export --platform ios` OK. Security review pending.

## Roadmap step 8b: quick improvements (2026-12-18 – 2026-12-19) — built on `feat/step8b-qol`, merged as PR #10 (2026-12-21)

Spec: docs/superpowers/specs/2026-12-18-step8b-qol-design.md. Plan: docs/superpowers/plans/2026-12-18-step8b-qol.md. Decisions: docs/idea.md D45, D48. Simulator checks: section 8b of the step 8 checklist.

- Search (`src/lib/search.ts`): `parseSearchQuery` splits number tokens (`105`, `105/086`, `TG12`, `SWSH050`) from words; `searchCardsByQuery` in `src/db/cards.ts` matches name, set name or `ptcgoCode`, with the number and `printedTotal` checks. Used by the picker set list, the checklist set list, and the in-set filters (`PickerCardsScreen`, `ChecklistScreen`, in memory). Rows rank name matches first, then newest set, then number. Limit 50.
- Checklist search rows (`ChecklistRow`, `useVariantMenu`, `src/features/checklist/`): tap toggles owned, long-press opens the variant menu, subtitle shows the set name.
- Colour sort (D45): inside a colour group, rarity buckets 3–6 (full art) come before the framed buckets 0–2 and 7 (`src/lib/binder/sort.ts`, `rarity.ts`). Same pages, no migration.
- 4x3 layout (`src/lib/binder/layout.ts`, `BINDER_LAYOUTS`): 4 columns × 3 rows, 12 pockets. Migration 0010 (`drizzle/0010_step8b-4x3-layout.sql`) is a no-op that moves the backup schema version to 11 (journal entries), so an older app says "made by a newer version" instead of "damaged". Identity `UPGRADES` entry; validator test with a 4x3 binder.
- Home page (`src/lib/binder/homeList.ts`, `BinderListScreen`): kind labels, "N binders · M cards owned" (one query for the count), All / Template / Collection filter, Last modified / Date created / Name sort, search by name. Filter and sort persist in `app_settings` (not backed up).
- "Last modified" (`30a1465`): the bump moved into the db write (`binders`, `slots`, mirror capture), not the UI layer. Automatic template pocket sync does not bump it. Test: `src/db/__tests__/lastModified.test.ts`.
- CSV export (`src/lib/export/` `csv.ts` RFC 4180 escaping with formula-injection guard, `collectionCsv.ts` TCGplayer columns; `src/db/exportService.ts`; `src/features/export/exportCsv.ts`): binder menu → "Export as CSV" (both kinds), Settings → "Export collection as CSV". Round-trip test: an exported file re-imports through `resolveImport` with no problems (`exportRoundTrip.test.ts`).
- Stats sort (`src/lib/template/statsSort.ts`): six keys for the template missing list; unpriced last in both price sorts; pure and reusable by 8c. Screen state only.
- Not in 8b: prices on collection binders (8c), wishlist and missing set images (backlog #39, #40).
- Verification (2026-12-19): `tsc` clean; `npm test` 116 suites, 2201 passed, 2 todo; lint 0 errors, 2 warnings; `expo export --platform ios` OK. Security review pending.

## Roadmap step 8a: fixes and hardening (2026-12-18) — built on `chore/step8a-fixes`, merged as PR #9 (2026-12-21)

Spec: docs/superpowers/specs/2026-12-18-step8a-fixes-design.md. Plan: docs/superpowers/plans/2026-12-18-step8a-fixes.md. Decisions: D44–D50.

- #37: every alert with more than three buttons is an `OptionSheet` (binder list menus, Backups row menu, currency picker, variant pickers).
- #36: `createBinder`/`duplicateBinder` insert per page in one transaction; duplicate failure alerts.
- #35 (D49): `requestColourWork(db, binderId)` only from the Colour preview, no delay, cancelled on leave; `listColourTodos` filters by binder (any kind); cache-first image read via `Image.getCachePathAsync`; status lines show only the binder being worked on.
- Atomic writes: none non-atomic left; `atomicWrites.test.ts` proves rollback.
- Hardening: import uses on-disk size and deletes the cached copy; `stripInvisible`; TCGdex responses capped at 2 MB; GraphQL errors truncated; restore refuses short pages and misplaced template columns, keeps the 20 MB cap, shows the self-check's readable reason.
- #25/#26: `assertCollectionBinder` in import, duplicate, placement, stacking; `applyTemplateRestore(db, id, fingerprint)` returns 'applied' | 'stale' (`slotFingerprint`).
- #33/#34: `createPriceRefreshRunner` (`src/lib/prices/refreshRunner.ts`) drives template stats (8c reuses it with `priceRequestsInFlight`); empty rates refused; "Nothing in this scope yet"; "This binder no longer exists."
- #28 `buildSetupSections`; #22 snapshot script needs exactly one DB; #29 `BinderPager` (`useBinderPager` + `<BinderPager>`) shared by both binder screens.

## Roadmap step 7: collection binders (2026-12-17) — merged as PR #8

Spec: docs/superpowers/specs/2026-12-17-step7-collection-binders-design.md. Plan: docs/superpowers/plans/2026-12-17-step7-collection-binders.md. Decisions: docs/idea.md D34–D41.

- Migration 0009: `sort_strategy` 'colour' → 'energy-type', new 'colour-gradient', `binders.group_order`, `cards.colour_override`, `card_colours`. Backup schema version 10, `UPGRADES[9] = addStep7Columns`; overrides and group order are backed up, validated and restored (`src/db/restoreWrites.ts`).
- Rarity ladder from the 34 real TCGdex rarity strings (`src/lib/binder/rarity.ts`, fixture from `scripts/export-catalogue-rarities.sh`).
- Colour: `src/lib/colour/classify.ts` (artwork-window pixel reading, `ALGORITHM_VERSION = 1`) and `resolve.ts` (the user's rules), locked by a 19-card fixture from the colour spike (`scripts/generate-colour-fixtures.py`). Background queue in `src/features/colour/` with a 15 s download timeout; status line "Working out colours for N cards…".
- Organize plans: `buildOrganizePlan` / `applyOrganizePlan` (sync, fingerprint-guarded, data-loss guard), group order per strategy, colour-gradient order inside groups. `organize` and `binders` transactions are now synchronous.
- UI: "Organize by" sheet → `OrganizePreviewScreen` (group chips, mini pages, Before/After detail, Apply) → `CardMoveOverlay` on return; `ShuffleOverlay` and `organizePageGrowth` removed. Page tools (move / delete). Colour fix in the pocket menu. Move list applies the followed plan and warns when the binder changed.
- Menus with more than three choices use `OptionSheet` (Android shows three alert buttons at most).
- Each of the 12 code tasks had its own review; minors are listed for the final review.
- Verification (2026-12-17): tsc clean, 91 suites / 1792 tests (+2 todo), lint 0 errors / 2 pre-existing warnings, iOS export OK.
- Final review (2026-12-17): code review (opus) found no Critical or Important issues (9 Minor); security audit found 0 Critical/High, 2 Medium (image download size, URL allowlist). Fix wave: card-move overlay always finishes, cancelled chip drags don't reorder, 512 KB / 1 MP image caps, `https://assets.tcgdex.net` allowlist (fetch and mapper), colour work after restore, preview pending wording, typeless basic energies by name (D42, D43). Backlog #35–#37 added. 94 suites / 1814 tests.
- Simulator check (2026-12-17): S1–S5, S9, S10 pass. S6 move page saved but the view didn't refresh, and S8 froze after Apply on the 3,000-card binder: both from drizzle's useLiveQuery (watches only the FROM table; re-runs once per changed row). Fixed with `src/db/useWatchedQuery.ts` + `src/lib/coalesce.ts` in `useBinderSpread`; S6 and S8 to re-check. S7's step couldn't trigger the warning (the list rebuilds on return); covered by unit tests.
- Simulator re-check (2026-12-17): S6 and S8 pass. The 3,000-card Apply takes about 1–2 s; the card-move animation is laggy there (slides and fades hard to see), accepted for now and left to step 8's 60fps pass (backlog #38).

## Roadmap step 6: template stats (2026-12-15) — merged as PR #7 (2026-12-15)

Spec: docs/superpowers/specs/2026-12-14-step6-template-stats-design.md. Plan: docs/superpowers/plans/2026-12-15-step6-template-stats.md. Decisions: docs/idea.md D30–D33.

- Every REST card write now stores and replaces prices (tolerates aliased price keys).
- `src/db/priceService.ts` + `src/lib/prices/freshness.ts`: per-card price refresh, missing cards only, 24h TTL.
- Exchange rates are validated (`parseRatesResponse`) and written atomically (`ratesService` writes rates in one atomic transaction).
- `src/lib/template/stats.ts`: completion, missing list and cost-to-complete.
- `src/db/templateStatsService.ts`: loads template stats from pockets and stored prices; `syncPocketsTolerant` in templateService.
- `src/lib/binder/ownedList.ts` + `loadOwnedList` in `statsService`: the collection binder owned list.
- `OwnedListScreen`; `StatsScreen` is now a kind dispatcher.
- `TemplateStatsScreen` + `useTemplateStats`: on-demand prices, rates refreshed alongside.
- Final review (2026-12-15): code review (8 Minor) and security review (4 Low) found nothing blocking; fixed R1–R9: owned list load-failure text, price values validated (number, finite, 0 < v < 1,000,000), the run stops when half a batch fails, batches of 12, coalesced stats reloads, saved currency loaded with the first data, dead `fetchCardDetails` removed, doc fixes. Left by design: a response with no prices clears them for 24h.
- Edge-case pass (`test-writer`, 60 tests) found 2 bugs, fixed with tests: an offline single-batch run reported "done" (now "stopped" when the last batch fails); a card repeated in one write merged rows (last response now wins). Completion % now rounds down, so only a complete binder shows 100%.
- Verification: tsc clean, 74 suites / 1570 tests, lint 0 errors / 2 pre-existing warnings, iOS export OK.
- Simulator check (2026-12-15): all 10 pass: set, master and Pokédex stats; a 3–5 card price spot-check within ±$5 of tcgplayer.com; smooth scrolling and resume on the AKIRA EGAWA artist binder; offline failure line; currency switch without a USD flash; owned list in both orders and empty; no prices on Checklists; Restore order unchanged.

## Pre-step-6 cleanup (2026-12-14), on `chore/pre-step6-cleanup`

- Backlog #27: `flipPocketOwned` refuses a card or variant that isn't the pocket's (it reads the one slot), and `setChaseCard` refuses a card of another species. #31: a test that restore apply refuses while cards are pending. #30: MoveList alerts show `UserFacingError` text.
- 4a minors: the binder form stays open until create or rename succeeds (Cancel is blocked while saving), and the stacking count-failure alert has its own text.
- Raw-error-text deferred note (checklist, PNG export) checked: already fixed.
- Code review: no Critical or Important; Minor 1, 3 and 5 fixed. Verification: tsc clean, 67 suites / 1456 tests, lint 0 errors, iOS export OK.
- Simulator check (2026-12-14): all 6 pass (create, rename and cancel in the binder form; Restore order; pocket toggles in complete-set and artist templates, including a non-first variant; chase star set and cleared). The new failure alerts can't be triggered on the Simulator.

## Roadmap step 5: template binders (2026-12-11) — merged as PR #6 (2026-12-14)

Spec: docs/superpowers/specs/2026-12-11-step5-template-binders-design.md. Decisions: docs/idea.md D24–D29.

- Migration 0008_step5-template-binders: `binders.kind` (default 'collection'), `binders.template_scope`, `slots.dex_number`, `slots.seen_card_id`. Backup schema version 9, `UPGRADES[8] = addTemplateColumns`.
- Pure logic in `src/lib/template/` (scope, artists, species, pockets, ownership, restoreOrder, pocketView) and `src/lib/backup/fieldRules.ts`; services `src/db/templateService.ts` and `templateSetupService.ts`; UI in `src/features/template/`.
- Import to collection only (`applyImportOwnedOnly`; Checklists header + template long-press).
- **Final review (2026-12-13):** code review (2 Important: Stats on templates fetched whole-set prices → hidden until step 6; artist binders reloaded the catalogue per tap → species index only for Pokédex, artist pocket keys cached, taps queued) and security review (1 Medium: artist scope not validated on create → validated, unsafe artist names filtered; 5 Low, 4 to backlog #24–#31) fixed with tests, plus a follow-up so master-set binders pick up new variants without a restart.
- Verification (2026-12-13): `npx tsc --noEmit` clean; `npm test` 64 suites / 1412 tests passed; `npm run lint` 0 errors, 2 pre-existing warnings (src/navigation/types.ts); `npx expo export --platform ios` OK.
- **Simulator check (2026-12-13): all 10 pass** — create each scope (setup skippable); greyscale missing pockets, smooth 4x4 scrolling, PNG export keeps greyscale; pocket toggle + Undo, quick taps all register; put-in list after Checklist ticks (Done dismisses it); no list after ticking from a species screen; a manual variant adds a pocket at the end of a master-set binder; Restore order from the header and the long-press menu; import to collection only; no Stats/drag on templates, 4-item long-press menu; backup + restore keeps template binders. The mixBlendMode overlay is the greyscale method. Low-end Android profiling is still outstanding (D17).

## Roadmap step 4b: CSV import adapters (2026-12-08 – 2026-12-10) — merged as PR #5 (2026-12-10)

Spec: docs/superpowers/specs/2026-12-08-step4b-import-adapters-design.md. Decisions: D6 in docs/idea.md.
- **Adapters:** pkmnbindr and TCGplayer are locked against my real exports (fixtures
  `src/lib/import/__fixtures__/pkmnbindr.csv`, `tcgplayer.csv`). Collectr needs Collectr Pro, so
  it is best-effort from CardCurrent's documented columns, labelled "Collectr (unverified)".
- **Placement:** one block for every format (`src/lib/import/block.ts`, `findImportBlock`): the
  first run of free pockets big enough, else right after the last card, adding pages; runs
  cross pages. pkmnbindr's pocket-for-pocket rebuild was considered and dropped.
- **Matching:** set names go through cleaning plus a hand-kept alias list
  (`src/lib/import/setAliases.ts`); fuzzy matching and TCGplayer product IDs were rejected. Name
  fallback only in reprint sets `30th-c` and `cel25cc`. "1st Edition" follows the card's finish;
  other variant mismatches import with a warning in the preview; the import never adds variants.
  Pure `resolveRows` was extracted from `resolveImport` (`resolve.ts`).
- **Skips:** Japanese, sealed, not Pokémon and unreadable rows, each with a reason. The
  "set not downloaded yet" problem now reads "set has no cards in the catalogue yet".
- **ImportScreen:** shows the skip breakdown, a variant-warning section and "Placed on pages X–Y"
  (`display.ts` helpers).
- **Test data:** `src/lib/import/__fixtures__/catalogue-snapshot.json` (~273 KB: 206 sets, 3,036
  cards from 22 sets), made by `scripts/import-catalogue-snapshot.sh`, which copies the Simulator
  DB and never reads the live file.
- **Ground truth:** both real files import as expected. pkmnbindr: 16 pockets (15 with
  stacking), spares on Arboliva me06-017 normal and Base Set Alakazam; McDonald's 2026 is
  reported as set not recognized (not in TCGdex yet); the Japanese Treecko is skipped.
  TCGplayer: 16 pockets, spares on Arboliva, sealed product and 2 Japanese cards skipped.
- **Verified:** 1,218 Jest tests in 53 suites pass (`npm test`).
- **Reviews:** a whole-branch review and a security audit found nine issues, all fixed and
  re-reviewed. Fixes cover position order, set-code conflicts, reprint name checks, shown-text
  stripping, a Hermes-linear name regex, and 5 MB / 20,000-row / 500-char limits.
- **Simulator fixes (2026-12-10):** a number match whose name disagrees (e.g. "Pikachu" at SVI
  025, which is Toedscool) is now a "Won't be imported" problem in every set (`namesAgree`, lenient
  on accents, brackets, suffixes and extra words), and a Quantity 0 row is skipped as "with 0 copies"
  instead of "unreadable".
- **Not yet done:** a Simulator retest of the name check and the "with 0 copies" label (backlog #23).
- **Backlog added:** #17 a dedicated Collectr adapter (needs a real export), #18 TCGplayer `.txt`
  mass-entry format, #20–#22 review leftovers (off-thread import, Low hardening items,
  snapshot script); #19 (name check in every set) was added and then done in this step after the
  Simulator check. The step 8 60fps pass now uses a synthetic 3,000-row file (D17).

## Roadmap step 4a: quantity rework (2026-12-03 – 2026-12-06) — merged as PR #4 (2026-12-06)

Spec: docs/superpowers/specs/2026-12-03-step4a-quantity-rework-design.md. Plan:
docs/superpowers/plans/2026-12-03-step4a-quantity-rework.md. Decisions: D22, D23 in docs/idea.md.
- **Model:** `collection` rows mean owned, with `has_spares`; `slots.quantity` and
  `collection.quantity_owned` are gone. The 999 cap is gone: `MAX_COPIES` (was in
  `src/lib/binder/limits.ts`) and the owned-count helpers (`src/lib/ownedQuantity.ts`) are deleted.
- **Migrations:** 0006 adds `has_spares` and transforms data (spares from counts, variants
  merged in stacking binders, counts set to 1); 0007 drops the count columns. UPGRADES[6]
  (`upgradeToSpares`, `src/lib/backup/sparesUpgrade.ts`) does the same to old backups and
  UPGRADES[7] (`dropCopyCounts`, `src/lib/backup/upgrades.ts`) drops the count keys. `CURRENT_SCHEMA_VERSION` 8, `MIN` 6. A Jest test runs the real
  0006 SQL on Node's `node:sqlite` and checks it agrees with UPGRADES[6] (needs Node >= 22.13;
  prints an ExperimentalWarning).
- **Plan-time decisions (user-approved):** two migrations instead of one, so every commit
  stays green; two CSV rows of the same print also count as spares.
- **Settings screen** (gear in the binder list header): "Placing a card marks it owned" and
  "Show variant badges", both default on and backed up; a Backups row opens Backups.
- **Checklist:** the -/+ stepper is now a ">1" spares chip; un-owning clears spares.
- **Badges:** pockets show Normal / Holo / RH / 1st / 1st Holo / Unl / Unl Holo
  (`src/lib/binder/badges.ts`); with stacking on, other owned variants show as "+" badges
  read live from `collection`. When the base print is in the pocket it is the main card with
  no badge and every other variant gets "+" (base + RH → "+RH"; user change, 2026-12-06).
- **Stacking:** on merges a card's other-variant pockets into its first pocket (marks the
  merged variants owned); off gives each other owned variant its own pocket, bounded, with
  pages appended (`src/db/appendPages.ts`). Duplicates are allowed silently; a second copy
  sets spares when the setting is on. Mirror capture never merges.
- **Import:** quantity > 1 or the same print on several rows gives spares; quantity < 1 is
  skipped; no cap; prints already in the binder are not placed again, so re-importing adds no
  pockets; always marks owned.
- **Startup repair** now only cleans binder names. The roadmap task "run the repair before
  the pre-update backup" was dropped: `parseBackup` upgrades before validating, so a v6
  backup can't fail on counts, and running the repair before migrating would run new-schema
  code on the old schema.
- **Changes from review and the Simulator check (2026-12-06, user-decided):**
  - Stacking: the switch moves only when the user confirms; Stack them / Split write the
    setting and the pockets in one transaction, Cancel changes nothing. Unstacking fills the
    next empty pocket after the card (never earlier), so cards stay put (backlog #13 to revisit).
    Only a card's stack pocket shows "+" badges, and not for variants that have their own pocket
    in the binder (`binderBadges`).
  - Checklist: taps change only the screen; each row writes its final state once, 300 ms after
    its last tap (`src/lib/checklist/tapBursts.ts`, `setOwnedState`), which fixed rapid-tap flicker.
  - Backups: pruning always keeps the newest pre-update backup on top of the 5; the v6 upgrade
    no longer invents spares from an unreadable count; row limits are checked before upgrading.
  - Import: refuses an import that would exceed the backup limits; the spinner paints before the
    write; the summary says "card prints had duplicates"; odd quantities and hidden characters
    are cleaned for display.
  - Errors: no alert shows raw error text, and logs keep only the error class (`errorSummary`).
  - Tests: 1,002 Jest tests, including DB-service tests on `node:sqlite`
    (`src/db/__tests__/helpers/nodeSqliteDb.ts`) against the real migrations.
- **Verified:** `tsc` clean, 1,002 Jest tests pass, lint 0 errors (2 old warnings), iOS
  `expo export` builds; whole-branch review + security audit, then scoped reviews of every
  later fix; Simulator rounds 1–3 pass (migration over step 3 data, backups, stacking,
  drag-merge, mirror capture, badges, import with the fixture CSVs, checklist taps).
- **Backlog added:** #13 unstack placement, #14 per-pocket stacked variants, #15 "Unlimited"
  naming in WotC sets, #16 sorting huge binders.

## Roadmap step 3: local backup / restore (2026-11-25 – 2026-11-30) — merged as PR #3

Spec: docs/superpowers/specs/2026-11-25-step3-backup-restore-design.md. Plan:
docs/superpowers/plans/2026-11-25-step3-backup-restore.md (subagent-driven).
- **What it does:** a Backups screen (binder list header) with Back up now, Restore from
  a listed backup or a file picked in Files, Export through the share sheet, Delete.
  Backups are versioned JSON of user data only (binders, pages, slots, collection,
  `cards.manual_variants`, `displayCurrency`); the catalogue is re-downloaded instead.
  Automatic backups before every restore (if there is data) and before a database
  update. 5 newest kept in total, plus the newest pre-update backup always (2026-12-06); the restore source is never deleted.
- **Trust boundary:** `parseBackup` (`src/lib/backup/validate.ts`) checks a file fully
  before anything is written: exact columns (own keys), enums, `KNOWN_VARIANTS`,
  quantities 1–999, strict ISO `createdAt`, supported currencies (others dropped),
  hex accent colour (cover image dropped), no control/bidi characters in names and
  conditions, references and layout bounds, 20 MB and 100k-row caps. Restore is one
  synchronous transaction; cards not on the device restore as empty pockets and are
  named in a message. `createBackup` validates its own output before writing.
- **Upgrade rule:** every migration needs an `UPGRADES` entry (CLAUDE.md); tests fail
  if an entry is missing or the validator's column lists drift from the schema.
- **999-copy cap (user decision):** in the file check, CSV import (over 999 skipped and
  reported; merged totals split into pockets of ≤ 999), stacking, collection writes and
  the checklist ("Limit reached"). A one-time startup repair splits older pockets over
  999, caps owned counts and cleans binder names, with one "Data adjusted" message.
  *Superseded by step 4a:* the cap and the split/cap repair passes are gone; only name cleaning stays.
- **Reviews:** 8 task reviews, a final whole-branch review, two security audits (no
  Critical/High; injection paths SQL, prototype pollution, paths, URIs verified safe),
  a test-writer pass (321 hostile/malformed-input tests). 784 Jest tests.
- **Simulator check (2026-11-30):** all pass — back up, restore + undo, export and restore
  from file, retention, refused files (newer version, renamed PNG, bad `createdAt`,
  quantity 1000, RTL binder name), currency `XYZ` dropped / `AUD` restored, CSV cap and
  split, pre-update backup via a throwaway no-op migration (not committed), startup
  repair (message once, not on relaunch). The renamed-PNG case first showed the generic
  error (iOS throws decoding binary as UTF-8); fixed in `5033926`, re-test pending.
- Follow-ups: docs/idea.md roadmap step 4 "fix before or during" list, Backlog item 12,
  and Deferred minors "From roadmap step 3".
- NEEDS: phone check (with the EAS dev build), Hermes deep-nesting check.

## Roadmap step 2: catalogue onboarding (2026-11-23) — DONE, merged 2026-11-25 (PR #2)

Spec: docs/superpowers/specs/2026-11-23-step2-catalogue-onboarding-design.md. Plan:
docs/superpowers/plans/2026-11-23-step2-catalogue-onboarding.md.
- **Onboarding:** first launch shows a one-time "Downloading card database…" screen.
  `ingestSets` (REST set list + Pocket lookup, unchanged guarantees) then one GraphQL
  query per set, 4 at a time. Resumes after a kill; offline → Retry; some sets failed
  → Retry / Continue anyway (they retry next start).
- **Startup sync** (background): new/unsynced sets, a daily re-check (released in the
  last 90 days or missing images; recent placeholder sets re-topped-up weekly; unpriced
  cards re-checked weekly), then the variant top-up.
- **Variants:** `cards.variants` = `mergeVariants(flags, price keys, manual, in-use)`.
  The top-up reads REST TCGplayer price keys (incl. legacy `reverse`/`holo`) for the
  44 placeholder-flag sets and discards prices (D19). Owned/placed variants are never
  dropped. Long-press a checklist row → Add variant (stored in `manual_variants`, no
  sync touches it); Remove is refused while owned or placed.
- **Removed:** per-card REST from checklist, picker and import (`ensureSetCards`),
  checklist prices, `mapCardDetail` / `mapCardBrief`. Stats keep REST prices via
  `applyRestDetails(storePrices: true)`, which never rewrites card metadata.
- **Placeholder:** `CardFace` shows name + #number when an image is missing or fails.
- **Progress:** `useSyncStore` + `SyncStatusLine` (binder list, checklist sets,
  checklist) and `[catalogue]` lines in the Metro log (dev; failures always warn).
- **Migration 0005:** adds `illustrator`, `flag_variants`, `price_variants`,
  `price_checked_at`, `manual_variants`, `placeholder_flags`, `variants_checked_at`;
  clears every set's `cards_ingested_at` (re-download). No user data touched. Check:
  `bash scripts/verify-migration-0005.sh <scratch-dir>`.
- **Decisions taken in the plan:** set rows stay on REST (GraphQL sets have no
  `abbreviation`, needed for CSV set codes); `cards_ingested_at` reused as the sync
  marker; raw flags stored; recent placeholder sets re-topped-up weekly, not daily; no
  monthly back-off for never-priced sets; GraphQL filter variable is `ID!`.
- **Review fixes (2026-11-23):** real transactions (drizzle's expo-sqlite
  `transaction` is sync: writes now use `.all()`/`.run()` in sync callbacks),
  15 s REST timeout, settled set/card fetches, hostile-key and field
  sanitising, Android-safe variant sheet.
- **Simulator check (2026-11-23):** items 2–10 pass; item 1 (offline first
  launch) not tested yet, re-test before merge. Images take a few seconds on
  first view (lazy). Onboarding showed "30+ sets couldn't download": the
  Simulator lost its connection for ~1 min mid-download (log: 4 timeouts then
  "Network request failed"), plus 4 sets TCGdex lists but has no cards for
  (`jumbo`, `rc`, `sp`, `wp`). All others synced on the next start.
- **Follow-ups from that check:** incomplete sets (local cards < cardCount.total)
  are stored as synced, noted in the checklist and re-checked daily; empty
  synced sets are hidden from set lists; 3 network failures in a row skip the
  rest ("Connection lost") and other failures get one automatic retry;
  "Continue with N sets" when some are downloaded; checklist ↻ greys out with
  "Syncing this set in the background…" while the set is busy; onboarding
  sets the re-check timestamp; dead code removed.
- Remaining low-risk items: docs/idea.md Backlog → "Deferred minors".
- **Re-test (2026-11-25):** offline first launch and a mid-download drop both
  show the expected errors and recover on retry; the `mfb` "34 of 48" note
  shows. The 4 empty sets are hidden as intended (Radiant Collection's cards
  live in `bw11` and `g1`).
- NEEDS: phone check (starts onboarding there), in the step 8 device pass.

## Roadmap step 1: cleanup + quick fixes (2026-11-22) — DONE, merged 2026-11-23 (PR #1)

Spec: docs/superpowers/specs/2026-11-22-step1-cleanup-design.md. Plan:
docs/superpowers/plans/2026-11-22-step1-cleanup.md. Cut code is
restorable from `189daaa` (D20).
- **Removed:** merged pockets + custom pocket images (the whole "pinned
  pocket" idea, `merge.ts`, `customImage.ts`, `expo-image-picker`), the
  Pokédex gaps prompt and `pokedexGaps` setting, and the one-time TCGdex
  migration (`migrateToTcgdex.ts`, startup status text).
- **Packed sorts:** Pokédex and master set leave no pockets for missing
  cards. Colour/rarity categories and master-set sets still start on a
  fresh page.
- **Migration 0004:** one-time wipe of binders, pages, slots, collection,
  prices, cards and sets on every device; keeps exchange rates and the
  display currency; drops the two slot columns and the obsolete
  settings. Check: `bash scripts/verify-migration-0004.sh <scratch-dir>`.
- **TCG Pocket excluded:** `ingestSets` looks up series `tcgp` first and
  never fetches its sets; a failed lookup skips the sync.
- **Export fixed:** the captured pager View was layout-only, so the New
  Architecture flattened it and view-shot failed with "No view found
  with reactTag" (measureInWindow still worked through the shadow tree).
  `collapsable={false}` keeps the native view. Failures now alert with
  the stage (capture / share) and the error. Verified on the Simulator:
  the share sheet opens with a PNG of the visible page (page 2).
- **Review follow-ups:** an empty Pocket lookup counts as an error (no
  sync); the Pocket series and set list are fetched in parallel; set
  details that don't name a non-Pocket series are skipped (fail closed);
  edge-case tests for packed sorts, variant stacking and the lookup.
- **Verified:** 156 Jest tests, `tsc`, lint, iOS bundle export and
  `verify-migration-0004.sh` pass. Full Simulator check passed before
  merge: app starts empty, no Pocket sets, packed Pokédex/master-set
  organize with no prompt, no merge or custom-image menu items, PNG
  export. Not yet opened on the phone (it will start empty; intended).

## M4 test feedback round (2026-07-13) — all addressed

Device results: organize animates instantly ✓; mirror capture ✓ (only
gap: no way to clear a pocket — fixed with an "Empty it" action);
physical re-sort move list correct and commit matches ✓. Fixes:
1. **Checklist flicker (1→0→1)**: previous fix cleared optimistic
   overrides when the WRITE finished, but the live-query re-read lags
   the write → rows flashed back. Overrides now clear per-key only when
   the DB echo matches them, and collection writes are serialized
   through a promise queue (rapid toggles can't interleave their
   read-then-write). Failed writes drop their override (revert to
   truth). NEEDS DEVICE RE-TEST.
2. **Rarity buckets** now 8, ordered (sort.ts RARITY_BUCKETS, matchers
   most-specific-first): commons/uncommons | rares | regular
   ex/V/GX/VMAX (incl. Double Rare) | full arts/Ultra Rare |
   Illustration Rare | Special Illustration Rare |
   hyper/rainbow/secret/gold | promos+unknown.
3. **Pokédex gaps option**: picking Pokédex (both the digital organize
   picker and physical re-sort) asks "With gaps / No gaps"; persisted in
   app_settings ('pokedexGaps'), reused by 1-tap ⇅ and move plans.
   No-gaps = fully packed (SequenceContext.pokedexGaps=false), avoiding
   blank-page blowup for sparse collections.

## M4 — code complete (approved; variant stacks move as single units)

- **Diff engine** `src/lib/binder/diff.ts` (tested with a step simulator):
  `computeMoves(pockets, targetSources)` — targetOrdinal → sourceOrdinal
  over binder-wide ordinals; phase 1 chains cards into pockets freed
  just in time (worklist over empty pockets), phase 2 emits `swapCycle`
  rings for mutual displacement (physically: one card in hand). Every
  card touched exactly once. `batchInstructions` collapses chained
  ±1 runs that stay on one page into `shift` instructions and 2-rings
  into `swap`s; cross-page portions fall back to singles.
- **Phrasing** `src/lib/binder/moveText.ts` (tested): 1-based
  page/pocket wording; shifts name the safe starting end; rings become
  step-by-step "take/put, taking out X" lists.
- **Plan service** `src/db/movePlan.ts`: reuses `prepareOrganize` (now
  exported) so the physical target equals the digital auto-organize
  target (same buildSequence gaps/page groups); pinned pockets excluded;
  new-page pockets appended as free targets; names carry stack size
  ("Pikachu (stack of 3)").
- **Mirror capture** (`MirrorCaptureScreen`, binder menu → "Mirror
  capture…"): compact page preview with the current pocket highlighted,
  name search fills + auto-advances, Skip pocket = skip-slot, Back,
  pages auto-append when walking off the end, Done in header. Places
  overwrite (re-capture friendly) and bypass variant stacking — mirror
  captures physical layout verbatim. Long-press result = variant menu.
- **Physical re-sort** (`MoveListScreen`, binder menu → "Physical
  re-sort…" → strategy): checkable steps (add-pages step first when the
  layout grows), progress in the footer button, and "Done — update the
  app binder" commits via autoOrganize (deterministic same target).
  Caveat: the binder shouldn't be edited digitally mid-checklist; the
  commit recomputes rather than replays.

## Perf + feature feedback round (2026-07-13) — all addressed

User profiled on device (dev-mode Expo Go; note dev builds exaggerate JS
costs). Four perf findings + two feature asks, all fixed:
1. **Edge auto-flip up to 1s late** → dwell was only evaluated in the pan
   onUpdate worklet, which fires on finger *movement*; a still finger
   waited for the next micro-move. Now a `useFrameCallback` (active only
   while dragging) checks dwell every UI frame.
2. **Rapid chevron taps bounced back** (6 taps → 3 pages) →
   `onMomentumScrollEnd` of interrupted programmatic scrolls reported
   intermediate offsets and rewound `currentPageRef`. Fixed with
   `pendingTargetRef`: momentum-ends are ignored until the target index
   is reached; finger swipes (`onScrollBeginDrag`) clear the guard.
   (Swipes intentionally use native scroll physics, no page-turn overlay
   — user OK with it.)
3. **Organize lagged before the shuffle** → planning/growth-check ran
   before showing the overlay. Overlay now starts on tap; the >3-page
   growth confirm fades it out and back in around the dialog.
4. **Checklist taps ~500ms** → whole-list re-render + DB round-trip per
   toggle. Rows are now `React.memo` and toggles flip an optimistic
   `overrides` map synchronously (cleared when the live-query echo
   lands), so feedback is immediate.
Features: completion sections now render each set's FULL checklist in
collector order — owned rows green with ✓ — with converted prices on
every row (— when unpriced); checklist rows show prices too (loaded per
visit with display currency + rate). statsService returns `entriesBySet`
and `pricesUsd` for this.
**Untested: price accuracy** (user hasn't compared against TCGplayer).

Second pass (2026-07-13): two stragglers fixed in a42ccad —
(3b) organize without the confirm dialog hung before animating: the
expo-sqlite driver runs queries synchronously on the JS thread, so the
plan+organize microtask chain finished before React could mount the
overlay (the Alert was an accidental async boundary). runOrganize now
yields ~80ms after starting the shuffle. (4b) rapid checklist taps
looked dropped: the first DB echo cleared ALL optimistic overrides,
reverting rows with writes still in flight. Overrides now clear only
when a pending-write counter hits zero. **M4 plan approved to write;
present for approval before implementing.**

## M3 — code complete (approved plan incl. currency-converter tweak)

- **Prices**: `card_prices` (card_id, variant) PK, `market_usd`,
  `fetched_at` — separate from the catalog on purpose (volatile data,
  narrow updates, TTL refresh). Prices upsert on every set fetch (same
  payload); `refreshSetPrices(db, setId)` re-fetches when older than 24h
  (`PRICE_TTL_MS`). `extractPrices` maps tcgplayer entries with
  market → mid → low fallback (tested). Migration 0003.
- **Currency**: `exchange_rates` cached from frankfurter.dev (ECB, no
  key) with 24h TTL; `app_settings` stores `displayCurrency`;
  `src/lib/currency.ts` pure convert/format (Intl with fallback,
  tested); `SUPPORTED_CURRENCIES` list in `ratesService.ts`. USD is
  canonical — conversion happens at display time only.
- **Completion**: `src/lib/binder/completion.ts` (pure, tested) —
  per-set owned/missing vs full variant-level checklists +
  cost-to-complete (unpriced entries counted separately).
  `statsService.computeBinderStats` joins it all from SQLite.
- **Stats UI**: ％ button in binder header → `StatsScreen`: overall %,
  per-set sections with missing rows (number/name/variant), cost in the
  chosen currency (header currency picker, persisted), "prices as of"
  label, background TTL refresh of rates + per-set prices.
- **Sleeve animation**: just-placed pocket (zustand `uiStore`
  lastPlaced signal) plays a worklet entering animation — spring slide
  into the clipped pocket + gloss sweep. Only that pocket animates.
  (Note: Reanimated-only; CLAUDE.md named Skia for sleeve — a per-pocket
  Skia canvas wasn't justified for a 500ms one-off. Flagged.)
- **PNG export**: ⇪ in the binder footer captures the visible page
  (react-native-view-shot on the pager view) → expo-sharing share sheet.
  New deps (user-approved): react-native-view-shot 4.0.3, expo-sharing.
- **60fps profiling pass: NOT DONE — needs user + device.** Checklist:
  create a 4x4 binder, import a large CSV (several hundred rows) →
  (1) drag & drop with edge auto-flip held down, (2) fast page swipes and
  chevron page-turns, (3) one-tap organize (shuffle overlay) on the full
  binder, (4) checklist rapid-tapping, (5) sleeve placement. Watch the
  Expo perf monitor (shake → Show Perf Monitor): UI thread should hold
  ~60, JS dips acceptable during organize commit only. Profile on a
  low-end Android if available, per CLAUDE.md.

## Smoke-test feedback round (2026-07-12) — all addressed

User tested M1+M2 on device and reported five issues; fixes are in:
1. **Variants invisible** → checklist now renders one row per (card,
   variant) against collection's (card_id, variant) key; picker places
   default variant on tap, long-press opens a variant menu
   (`variantLabels.ts` for display names).
2. **Stacking not retroactive** → toggling ON offers "stack existing
   duplicates" (planConsolidate), OFF offers "unstack into separate
   pockets" (planUnstack, grows binder; `src/db/stackingService.ts`);
   dragging a card onto the same card stacks instead of swapping while
   stacking is on.
3. **Merge gaps** → all four directions (left/up added); menus evaluate
   from every edge of the source group (groupMergeUnion) since region
   taps land on the anchor; phantom same-group merges rejected;
   mergeUnion now absorbs loose cells to complete the rectangle
   (2x1 ↓ → 2x2) and rejects rectangles cutting other groups.
4. **Sort UX** → organize jumps back to page 1 (scroll under the shuffle
   overlay); confirm dialog before growing the binder by >3 pages.
5. **Sort semantics** → buildSequence replaces compaction: master-set
   lays out every card of each represented set in collector order (fresh
   page per set, gaps = missing cards); pokédex leaves one gap per
   missing dex number in the owned range (non-Pokémon on a fresh page
   after); colour/rarity start each category on a new page (rarity uses
   coarse keyword buckets: common/uncommon | rare | ultra (ex/V/GX/double
   rare) | illustration/full-art/secret | promo/other — rarityBucket in
   sort.ts). SortableEntry gained `cardId`.

## Approved decisions (user-confirmed)

- **Schema additions**: `sets` table and `cards.national_pokedex_numbers`.
- **Ingestion**: per-set on demand. Sets catalog (~173 rows) refreshes in
  background at launch; a set's cards fetched once when first browsed
  (`sets.cards_ingested_at` marks done), offline afterwards.
- **Navigation**: React Navigation (native stack), per user choice.
- **M1 plan approved** (2026-07-07): logic-first order, then binder list,
  picker, spread view, dnd, stacking, page-turn.
- **M1 smoke-tested on user's iPhone (2026-07-10): all flows pass.**
- **M2 plan approved** (2026-07-10), including the two new Expo deps
  (expo-document-picker for CSV, expo-image-picker for custom images).

## Notable deviations / environment facts

- **On Expo SDK 58 (2026-12-22, D53; SDK 54 from 2026-07-10 until then).**
  Expo Go runs one SDK, and the user's Xcode (16.4, iOS 17.5 sim runtime
  only) can't build SDK 56 or later natively, so every native library must be
  exactly the version Expo Go contains. **When the store's Expo Go moves to
  59, the phone stops opening this build** (auto-updates for it are meant to
  be off). Upgrade by editing all SDK-tied versions in `package.json` at once,
  then `rm -rf node_modules && npm install`; `expo install --fix` adds
  plugins to `app.json`, so it isn't used.
- **`app.json` plugins:** `expo-image` isn't in the array. It had no config
  plugin on SDK 54; 58 ships one, but the upgrade left `app.json` unchanged
  and Expo Go doesn't need it. Revisit with an EAS build.
- **Reanimated 4.x, not 3**: SDK 54+ requires v4; worklets API unchanged.
  (CLAUDE.md updated to say 4 on 2026-11-17.)
- Expo SDK 58 (~58.1.5), RN 0.88.2, React 19.3, TS ~6.0.3, drizzle-orm
  0.45, jest-expo ~58.0.18, Jest ~30.5.2, reanimated 4.7.1, gesture-handler
  ~3.3.0, Skia 2.14.0.
- **`react-native-worklets` MUST be pinned to the exact version in
  `node_modules/expo/bundledNativeModules.json` (0.13.3 on SDK 58), not left
  to npm's peer-range resolution.** On SDK 54 npm picked a newer version
  inside Reanimated's range, which crashed instantly in Expo Go with
  "Exception in HostFunction" (a JS↔native mismatch). Re-check on every SDK
  change.
- TS 6 needs explicit `"types": ["jest", "node"]` in tsconfig.
- Drizzle `.sql` migrations bundle via `babel-plugin-inline-import` +
  metro sourceExts + `babel-preset-expo` as direct devDependency.
- Project dir name has spaces → scaffold was created in temp dir and moved;
  scaffold's initial commit has a clobbered CLAUDE.md (restored in 7dab45c).
- `npx expo export --platform ios` used as bundle smoke test throughout.

## M0 — done

> Superseded in M5: `src/lib/tcg/`, its fixtures, `scripts/fetch-fixtures.mjs`
> and `src/db/devSeed.ts` were removed; ingestion now lives in `src/lib/tcgdex/`.

- Schema `src/db/schema.ts` (binders/pages/slots/cards/collection/sets),
  migration `drizzle/0000_*.sql` applied at startup (`useMigrations`),
  client with WAL + foreign_keys + change listener (`src/db/client.ts`).
- Ingestion: `src/lib/tcg/` (types, pure mappers with `deriveVariants`
  from tcgplayer price keys, paginated API client), `src/db/ingest.ts`
  (chunked `excluded.*` upserts, `ingestSets`, `ensureSetCards`).
- Fixtures `src/lib/tcg/__fixtures__/` (173 sets + cel25's 25 cards) via
  `scripts/fetch-fixtures.mjs`; `src/db/devSeed.ts` seeds them in `__DEV__`.
- Image caching helpers `src/features/cards/images.ts` (expo-image).

## M1 — code complete

Pure logic (all Jest-tested, 39 tests total):
- `src/lib/binder/layout.ts` — layoutSpec, slot position↔index,
  ordinal↔(page,slot), pagesNeeded.
- `src/lib/binder/provision.ts` — pure row builders (binder/pages/slots,
  injectable id fn); empty pockets are concrete slot rows.
- `src/lib/binder/dnd.ts` — pocketAt (gap-snapping drop target),
  edgeDirection; worklet-safe.
- `src/lib/binder/stacking.ts` — resolvePlacement (stack vs place).
- `src/lib/search.ts` — LIKE escaping/normalization.

DB services: `src/db/binders.ts` (create/list/update/touch/delete/
duplicate — merged groups re-keyed on copy, addPages, getBinderDetail),
`src/db/cards.ts` (listSets, listSetCards with CAST(number) ordering,
searchCards ESCAPE'd LIKE), `src/db/slots.ts` (placeCard, setSlotQuantity,
clearSlot, swapSlotContents).

UI (`src/features/`, React Navigation stack in App.tsx):
- `binders/BinderListScreen` — live-query list; create (name + layout +
  page-count stepper in `BinderFormModal`), rename, duplicate, delete
  (long-press menu).
- `binders/BinderScreen` — spread view: horizontal paging FlatList, one
  page per screen; ＋page in header; footer chevrons + indicator;
  variant-stacking Switch; tap empty pocket → picker; tap filled pocket →
  menu (Move via tap-to-place with banner, Clear).
- Drag & drop: single Pan gesture per pager with
  `activateAfterLongPress(350)`; source pocket resolved by geometry
  (`measureInWindow` + arithmetic origin); `DragOverlay` floating card on
  shared values; haptics on pickup/drop; dwell ~450ms at screen edge
  auto-flips page (cooldown 650ms); drop swaps pocket contents
  (swap-with-empty = move). Scroll disabled during drag.
- `binders/PageTurnOverlay` — Skia fixed-cost sheet flip (cos scaleX
  around spine, gradient sheen, fade shadow) on programmatic flips
  (chevrons, edge auto-flip); finger swipes stay native.
- `cards/PickerSetsScreen` — debounced name search over ingested cards,
  else sets list (downloaded badge); `cards/PickerCardsScreen` — downloads
  set on demand, 3-col grid, offline error state; `cards/placement.ts` —
  placeIntoSlot honoring variant stacking. Add-a-card = 3 taps:
  empty pocket → set → card.

## M2 — code complete

Pure logic (Jest-tested; suite now 87 tests):
- `src/lib/import/csv.ts` — RFC 4180 parser (quotes, CRLF, embedded
  commas/newlines), no deps.
- `src/lib/import/formats.ts` — header-synonym mapping + format detection.
  TCGplayer signature is real (Simple Name + Set Code + Printing);
  **pkmnbindr and Collectr signatures are reconstructions** (no official
  spec found) — unknown headers fall back to 'generic' synonym mapping,
  so mismatches degrade instead of failing. Fixture CSVs in
  `src/lib/import/__fixtures__/`; replace with real exports when the user
  provides samples.
- `src/lib/import/resolve.ts` — set resolution (ptcgoCode/id/name, code
  beats name), card matching (zero-stripped number key, name tie-break,
  ambiguity detection), variant-hint application, placement planning
  (same card+variant rows merge; stacking merges per card).
- `src/lib/binder/sort.ts` — comparators: master-set (release date → set →
  numeric-aware collector number; alpha-prefixed ranges like TG12 after
  plain numbers), colour (canonical energy-type order, Trainer/Energy
  last), pokedex (min dex, non-Pokémon last), rarity (ladder, unknown
  after known), custom = no-op.
- `src/lib/binder/organize.ts` — planOrganize: cards flow into unpinned
  pockets in sorted order, rest empty; **pinned = mergedGroupId or
  customImageUri set** — pinned pockets are never sources or targets.
  Emits only actual changes.
- `src/lib/binder/merge.ts` — merged-slot rectangle validation
  (isSolidRectangle, mergeUnion of whole groups, groupRegions for
  rendering, top-left anchor holds region content).

DB/services: `src/db/organize.ts` (autoOrganize: join + plan + one
transaction + records sortStrategy), `src/db/collectionService.ts`
(toggleOwned — row existence = owned, zero deletes; adjustOwnedQuantity;
addOwned bulk upsert adding quantities), `src/db/importService.ts`
(resolveImport downloads referenced sets once, per-line problems;
applyImport fills empty unpinned pockets in page order, grows binder,
then addOwned + touch), slots.ts gains setMergedGroup/unmergeGroup/
setCustomImage.

UI:
- **1-tap organize**: ⇅ in binder header re-runs binder.sortStrategy
  (picker on long-press, or on tap while strategy is 'custom').
  `ShuffleOverlay` = 16-sprite fixed-cost Skia card-tumble, min 1200ms,
  is the loading state (`SHUFFLE_MIN_MS`).
- **Checklists**: BinderList header → ChecklistSets (per-set owned
  progress bars, live) → Checklist (ensureSetCards on open; tap row
  toggles owned instantly, +/- quantity steppers on owned rows; header
  shows owned/total). `src/features/checklist/`.
- **CSV import**: binder long-press → Import CSV… → document picker →
  parse/resolve with spinner → preview (format, matched count, per-line
  problems) → apply (pockets filled, pages added, collection updated).
  `src/features/import/ImportScreen.tsx`. Uses
  `expo-file-system/legacy` readAsStringAsync (SDK 54 has both APIs).
- **Merged slots + custom images**: pocket menu (tap filled / long-press
  any) offers merge right/below (only when the union stays a solid
  rectangle), unmerge, custom image (copied into
  documentDirectory/custom-images/ — picker URIs are temporary), remove
  custom image. Merged regions render as one absolute-positioned
  pressable spanning the bounding box, anchored at the top-left slot.
  Merged/custom pockets are excluded from drag & drop (source and
  target), consistent with organize/import pinning.

## Next

> Superseded 2026-11-17: the current ordered roadmap is in docs/idea.md.

MVP (M0–M4) is feature-complete. Remaining before calling it done:
- Device test of M4: mirror-capture a few pages (incl. skips + variant
  long-press), run a physical re-sort by master-set and by colour,
  verify the move list is followable and the commit matches.
- Price-accuracy spot-check vs tcgplayer.com (still pending from M3).
- Then: release prep (icons/splash, app.json metadata, EAS build) and
  any polish backlog — all Phase-2/OUT-of-scope features stay out.

## Variant-visibility follow-up (2026-07-12)

User reported variants still not visible after the fix. Two causes
identified: (a) cel25 — the dev-seeded set — is genuinely all
single-variant holofoil, so its checklist looks unchanged by design;
(b) pokemontcg.io intermittently omits the tcgplayer block, so sets
ingested during a hiccup stored single fallback variants and never
refetched. Migration 0002 nulls all `cards_ingested_at` (one-time
re-download per set on next open; offline keeps local rows), and the
checklist header has a ↻ force-refresh (`ensureSetCards(force)`).
Verify with SV base (sv1): Pineco #1 should show Normal + Reverse Holo
rows. Awaiting user confirmation.

## M5 — TCGdex migration (2026-07-19, user-approved "full migration") — code complete, NEEDS DEVICE TEST

pokemontcg.io stalled (team moved to paid Scrydex, $29/mo minimum, no
free tier). User chose full migration to TCGdex (free, keyless, open
source; verified live per-variant TCGplayer prices for Mega-era sets
that pokemontcg.io lacks; card counts match ptcgio for shared sets).

- `src/lib/tcgdex/` — types (pinned against live payloads 2026-07-19),
  mappers (variants from explicit flags: normal/holo/reverse/
  firstEdition; category 'Pokemon'→'Pokémon'; images = asset base +
  '/low.webp'|'/high.webp', set assets + '.webp'; prices from hyphenated
  tcgplayer keys, market→mid→low; abbreviation.official → ptcgo_code),
  api client with 6-wide pooled fetches. TCGdex quirks: set briefs have
  NO releaseDate (details do, 'YYYY-MM-DD'); card data is per-card
  detail requests (~N per set ingest, progress callback supported);
  rarity strings differ in case ('Double rare') — rarityBucket
  lowercases so buckets work; RARITY_ORDER exact-match ladder may miss
  (cosmetic within-bucket ordering only).
- Ingestion: ingestSets = brief diff + details for new ids only;
  ensureSetCards = set detail + pooled card details → atomic upsert of
  cards+prices+set (cardsIngestedAt); refreshSetPrices = TTL + force
  ensure (prices ride in card details).
- **One-time migration** `src/db/migrateToTcgdex.ts`, gated by
  app_settings 'catalogSource'='tcgdex' in useDbReady: fetches all ~218
  set details, maps old sets by lowercase name, remaps referenced card
  ids by numberKey(collector number), inserts placeholder card rows
  (variants=[] until set re-ingested), rewrites slots/collection in one
  transaction, drops old cards/cardPrices/sets. Unmappable references
  cleared (count returned). Offline → deferred to next launch (gate
  shows 'Upgrading card database…'; ingestSets skipped while
  unmigrated to avoid a mixed catalog). devSeed + src/lib/tcg retired.
- **Device test needed**: first launch runs the migration (needs
  network, ~1-2 min for 218 set details); verify binders/collection
  survived, open a checklist (re-downloads full set per-card — slower
  than before, spinner shows), check Mega-era prices now appear, CSV
  import still matches TCGplayer set codes.

## Known upstream data limitation (verified 2026-07-13) — SUPERSEDED by M5

> pokemontcg.io is no longer used. Kept for history; TCGdex has its own
> quirks (see M5 section).

All card/set/price data comes from pokemontcg.io (CLAUDE.md-mandated);
prices are the `tcgplayer.prices` block embedded in card payloads —
synced by THAT api from TCGplayer, not fetched from TCGplayer by us.
Verified live: Mega-era sets lag upstream — Ascended Heroes (me2pt5)
has only 295 cards in the API (its own set record says 295, so no
refetch can find more; the app has all of them — the "439" a checklist
shows is card×variant entries), and me2pt5/me4 (Chaos Rising)/me5
(Pitch Black) have ZERO tcgplayer AND zero cardmarket price blocks even
though tcgplayer.com shows prices. Self-heals: checklist ↻ and the 24h
price TTL re-pull full payloads once upstream syncs. Alternatives
(official TCGplayer API = partner approval; third-party price APIs =
paid) deliberately not pursued in MVP; user informed.

## Open items / blockers (refreshed 2026-11-23 against docs/idea.md)

- Low-risk deferred review items from steps 1 and 2: docs/idea.md Backlog →
  "Deferred minors".

- Real CSV exports from Collectr, TCGplayer and pkmnbindr are needed by
  roadmap step 4 (D6).
- Import + variant stacking stacks only within the import batch, not onto
  pockets already in the binder; D7 fixes this in step 4.
- Settled 2026-11-23: sets with no release date sort last in master-set;
  `planFromSequence` needs no guard (callers always add pages first).
- `pagesRef`/`currentPageRef` assume the page list doesn't shrink
  mid-drag; revisit when page deletion (D4) lands in step 7.
- README Demo / "What I learned" TODOs (D16): the user fills these in after the roadmap
  is complete. Licence settled 2026-11-25: none (all rights reserved); Expo's template
  LICENSE removed.
- No API keys needed: TCGdex and frankfurter.dev are both keyless.
- (Merge-pocket and Pokédex-gaps items removed: both features were cut in
  step 1, D20.)
