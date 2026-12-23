# Expo SDK 58 Upgrade Implementation Plan

> **For agentic workers:** Execute with superpowers:executing-plans, one Sonnet agent for Tasks 2–6. No per-task reviews (`CLAUDE.md`). Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Approved by the user 2026-12-22, including the lint rules as warnings and one Sonnet agent for Tasks 2–6. Tasks 1–7 are done. Task 8 Step 2 (review) is done, with its fixes applied on 2026-12-23. C3 passed again after the fixes. What remains: the PR.

**Goal:** Move PokéBinder from Expo SDK 54 to 58 so it opens in the phone's Expo Go, with behaviour and data unchanged.

**Architecture:** One SDK per task (55, 56, 57, 58), each with its own commit and the same automated gate. All SDK-tied versions change together in `package.json`. On-screen checks happen once, on 58.

**Tech Stack:** Expo SDK 58, React Native 0.88, React 19.3, Reanimated 4.7, gesture-handler 3.3, Skia 2.14, TypeScript 6, Jest 30.

**Spec:** `docs/superpowers/specs/2026-12-22-expo-sdk-58-upgrade-design.md`

**Dry run:** All four steps were run in a throwaway copy on 2026-12-22. The versions, errors and fixes below come from it. At 58 with the fixes: tsc clean, 2414 tests passed, `expo-doctor` 20/20, iOS export OK. Nothing has been checked on screen.

## Global Constraints

- Branch `chore/expo-sdk-58`. Never commit to `master`.
- Expo Go only: every native library is exactly the version in the table (from that SDK's `bundledNativeModules.json`).
- No feature, UI, schema or backup format change. No SDK 59, EAS build, or macOS/Xcode update.
- Keep `expo-file-system/legacy`, `Gesture.Pan()` and `runOnJS`.
- No `any`, `@ts-ignore` or newly skipped tests, apart from the Hermes case in Task 2.
- The only new package is `@react-native/jest-preset`. Never run `npm audit fix --force`.
- Leave `app.json` as it is. `expo install --fix` adds plugins to it, which is one reason this plan doesn't use that command.

## Findings that change the spec

| Finding | Decision |
|---|---|
| From SDK 55, React Native ships only the Hermes compiler, not a Hermes VM | The Hermes speed test in `resolve.test.ts` can't run and skips itself. The same check moves on screen (C11). Expected count is 2414 passed, 1 skipped, 2 todo |
| `eslint-config-expo` 56 adds React Compiler rules that report 41 errors in working code | Set the four rules to `warn` and add a backlog item. Rewriting drag and animation code during an upgrade is the larger risk |
| `@react-native/jest-preset` is needed from 56, not 58 | Add it in Task 3 |
| SDK 58 expects Jest 30 | Upgrade the existing `jest` and `@types/jest` in Task 5 |

## Versions

Rows not listed stay as they are.

| Package | 55 | 56 | 57 | 58 |
|---|---|---|---|---|
| expo | ~55.0.32 | ~56.0.24 | ~57.0.34 | ~58.1.4 |
| @shopify/react-native-skia | 2.4.18 | 2.6.2 | 2.6.2 | 2.14.0 |
| expo-crypto | ~55.0.19 | ~56.0.5 | ~57.0.4 | ~58.0.9 |
| expo-document-picker | ~55.0.17 | ~56.0.4 | ~57.0.3 | ~58.0.5 |
| expo-file-system | ~55.0.26 | ~56.0.11 | ~57.0.7 | ~58.0.18 |
| expo-haptics | ~55.0.18 | ~56.0.3 | ~57.0.3 | ~58.0.8 |
| expo-image | ~55.0.11 | ~56.0.13 | ~57.0.5 | ~58.0.19 |
| expo-sharing | ~55.0.25 | ~56.0.27 | ~57.0.27 | ~58.0.24 |
| expo-sqlite | ~55.0.20 | ~56.0.6 | ~57.0.6 | ~58.0.19 |
| expo-status-bar | ~55.0.6 | ~56.0.4 | ~57.0.1 | ~58.0.6 |
| react | 19.2.0 | 19.2.3 | 19.2.3 | 19.3.0 |
| react-native | 0.83.10 | 0.85.3 | 0.86.3 | 0.88.2 |
| react-native-gesture-handler | ~2.30.0 | ~2.31.1 | ~2.32.0 | ~3.3.0 |
| react-native-reanimated | 4.2.1 | 4.3.1 | 4.5.1 | 4.7.1 |
| react-native-safe-area-context | ~5.6.2 | ~5.7.0 | ~5.7.0 | ~5.11.1 |
| react-native-screens | ~4.23.0 | ~4.26.0 | ~4.26.0 | ~4.31.0 |
| react-native-view-shot | 4.0.3 | 5.1.0 | 5.1.0 | 6.1.1 |
| react-native-worklets | 0.7.4 | 0.8.3 | 0.10.1 | 0.13.3 |
| *dev:* @react-native/jest-preset | none | 0.85.3 | 0.86.3 | 0.88.2 |
| *dev:* @types/react | ~19.2.2 | ~19.2.2 | ~19.2.2 | ~19.3.0 |
| *dev:* babel-preset-expo | ~55.0.0 | ~56.0.0 | ~57.0.0 | ~58.0.0 |
| *dev:* eslint-config-expo | ~55.0.1 | ~56.0.4 | ~57.0.2 | ~58.0.4 |
| *dev:* jest-expo | ~55.0.22 | ~56.0.6 | ~57.0.6 | ~58.0.17 |
| *dev:* typescript | ~5.9.2 | ~6.0.3 | ~6.0.3 | ~6.0.3 |
| *dev:* jest | ^29.7.0 | ^29.7.0 | ^29.7.0 | ~30.5.2 |
| *dev:* @types/jest | 29.5.14 | 29.5.14 | 29.5.14 | 30.0.0 |

## Install and gate (used by Tasks 2–5)

**Install:** edit every version for that SDK in `package.json` in one go, then:

```bash
rm -rf node_modules && npm install
```

Keep `package-lock.json`. Installing the packages in stages fails with `ERESOLVE`, or leaves Jest unable to find `expo-modules-core`.

**Gate:** the checks don't depend on each other, so run them together:

```bash
mkdir -p .expo/gate
(npx tsc --noEmit > .expo/gate/tsc.log 2>&1; echo "tsc $?") &
(npm test > .expo/gate/test.log 2>&1; echo "test $?"; grep -E '^(Tests|Test Suites):' .expo/gate/test.log) &
(npm run lint > .expo/gate/lint.log 2>&1; echo "lint $?"; grep '✖' .expo/gate/lint.log) &
(npx expo export --platform ios --output-dir .expo/gate/export > .expo/gate/export.log 2>&1; echo "export $?"
 strings "$(find .expo/gate/export -name '*.hbc')" | grep -c 'CREATE TABLE') &
(npx expo-doctor > .expo/gate/doctor.log 2>&1; echo "doctor $?"; grep 'checks passed' .expo/gate/doctor.log) &
wait; rm -rf .expo/gate/export
```

**Pass:** tsc, test, lint and export exit 0; 123 suites and 2414 tests pass with 1 skipped and 2 todo; the `CREATE TABLE` count is 11, so the migrations are bundled. The doctor result expected for each step is given in its task. For anything else, stop and find the cause.

## Review Focus

These need the native runtime, so Jest can't prove them. Each is pinned to a checklist item in Task 6.

- An SDK 54 database opened by SDK 58: all binders present, no onboarding (C1).
- The network drops, or a request times out, under Expo's new `fetch`: the app stays usable and Retry works (C3, C4).
- A long-press drag, including across a page edge: the card lands in the pocket under the finger (C5).
- A backup made on SDK 54 restored on SDK 58: everything comes back (C10).
- PNG export: the whole page at full resolution, no blank image (C9).

---

### Task 1: Protect the SDK 54 data (user and main session)

**Files:** none.

- [ ] **Step 1 (user):** On the iPhone SE Simulator, still on SDK 54, open Settings → Backups, make a backup and share it to the Mac. Confirm the file isn't empty. Write down the number of binders and owned cards.
- [ ] **Step 2 (user):** On the phone, turn off automatic updates for Expo Go so it stays on SDK 58.
- [ ] **Step 3:** Clone the Simulator:

```bash
xcrun simctl shutdown 1AB06428-A31E-4D6A-9090-EB38E4E533BC 2>/dev/null
xcrun simctl clone 1AB06428-A31E-4D6A-9090-EB38E4E533BC "iPhone SE SDK54 backup"
xcrun simctl list devices available | grep SDK54
```

Expected: the clone is listed. Don't open the SDK 58 app on it.

- [ ] **Step 4:** Run the gate on SDK 54 as the baseline. Expected: 2415 passed, 2 todo; 0 lint errors. Doctor's result is only recorded.

### Task 2: SDK 55

**Files:** Modify `package.json`, `package-lock.json`, `src/lib/import/__tests__/resolve.test.ts` (comment above `hermesBin`).

- [ ] **Step 1:** Set the 55 column and install.
- [ ] **Step 2:** Update the comment above `hermesBin`: from SDK 55 React Native ships only the compiler (`hermes-compiler`), so this check skips itself, and the on-screen import check covers it. Leave the test's code alone.
- [ ] **Step 3:** Run the gate. Doctor: 19/20, failing only on the Xcode version (we don't build natively).
- [ ] **Step 4:** Commit: `chore: upgrade to Expo SDK 55`.

### Task 3: SDK 56

**Files:** Modify `package.json`, `package-lock.json`, `eslint.config.js`, `src/features/binders/PageGrid.tsx:251`, `src/features/template/GreyscaleCardFace.tsx:32`.

- [ ] **Step 1:** Set the 56 column, including the new `@react-native/jest-preset`, and install.
- [ ] **Step 2:** Run `npx tsc --noEmit`. Expected: 2 errors, both `absoluteFillObject` does not exist.
- [ ] **Step 3:** Replace `StyleSheet.absoluteFillObject` with `StyleSheet.absoluteFill` in both files, keeping the spread.
- [ ] **Step 4:** In `eslint.config.js`, add this after `expoConfig`, with a comment saying why (new React Compiler rules in SDK 56, the app doesn't use the compiler, tracked in the backlog):

```js
{
  files: ['**/*.ts', '**/*.tsx'],
  rules: {
    'react-hooks/immutability': 'warn',
    'react-hooks/purity': 'warn',
    'react-hooks/refs': 'warn',
    'react-hooks/set-state-in-effect': 'warn',
  },
},
```

- [ ] **Step 5:** Run the gate. Lint: 0 errors, 43 warnings. Doctor: 21/22, failing only on the Hermes memory regression, which 57 fixes.
- [ ] **Step 6:** Commit: `chore: upgrade to Expo SDK 56`.

### Task 4: SDK 57

**Files:** Modify `package.json`, `package-lock.json`.

- [ ] **Step 1:** Set the 57 column and install.
- [ ] **Step 2:** Run the gate. Lint: 0 errors, 43 warnings. Doctor: 20/21, failing only on the Xcode version.
- [ ] **Step 3:** Commit: `chore: upgrade to Expo SDK 57`.

### Task 5: SDK 58

**Files:** Modify `package.json`, `package-lock.json`, `src/features/binders/BinderPager.tsx`, `src/features/binders/exportPage.ts`, `src/features/binders/MirrorCaptureScreen.tsx`.

**Interfaces:**
- Produces: `BinderPagerController.pagerRef: RefObject<HostInstance | null>`, `exportPageAsPng(pagerRef: RefObject<HostInstance | null>): Promise<void>`, and the `BinderPager` prop `gesture?: ReturnType<typeof Gesture.Pan>`. `HostInstance` is a type exported by `react-native`.

- [ ] **Step 1:** Set the 58 column, including Jest 30, and install.
- [ ] **Step 2:** Run `npx tsc --noEmit`. Expected: 9 errors, in `BinderPager.tsx`, `exportPage.ts`, `MirrorCaptureScreen.tsx` and `useBinderDrag.ts`.
- [ ] **Step 3:** Apply the three types above. In `BinderPager.tsx` the ref becomes `useRef<HostInstance>(null)`, and the `ComposedGesture` / `GestureType` import goes. This also clears the errors in `useBinderDrag.ts`, which needs no edit.
- [ ] **Step 4:** In `MirrorCaptureScreen.tsx`, end the `ListEmptyComponent` conditional with `undefined` instead of `null`.
- [ ] **Step 5:** Run the gate, plus `npx expo install --check`. Lint: 0 errors, 43 warnings. Doctor: 20/20. Check: up to date.
- [ ] **Step 6:** Commit: `chore: upgrade to Expo SDK 58`.

### Task 6: Checklist and docs (Haiku subagent, given this plan and the gate results)

**Files:**
- Create: `docs/superpowers/plans/2026-12-22-expo-sdk-58-checklist.md`
- Modify: `CLAUDE.md`, `AGENTS.md`, `README.md`, `docs/architecture.md`, `docs/idea.md`, `PROGRESS.md`

- [ ] **Step 1:** Write the checklist in the style of `2026-12-22-step8f-simulator-checklist.md`. Each item says what to do, what to expect, and which device it applies to (**S** = Simulator, **P** = phone):

| # | Device | Check |
|---|---|---|
| C1 | S | Open SDK 58 over the SDK 54 data: no onboarding; binder and owned-card counts match Task 1; a change on one screen updates the others live |
| C2 | P | Fresh install: the tour, then the catalogue download finishes |
| C3 | P | Airplane mode during the download: it pauses; Retry finishes it |
| C4 | S, P | Launch offline: binders, checklists and cached images work; opening stats shows no crash or endless spinner. Online again: prices and the currency conversion load |
| C5 | S, P | Drag in a collection binder and in an artist or Pokémon template, including across a page edge: the card lands where dropped. Reorder group chips |
| C6 | S, P | Page turn, shuffle and card-move animations are smooth; missing template cards stay black and white |
| C7 | S, P | Colour gradient sort on a binder with cards not yet analysed. On S, already analysed cards keep their order from SDK 54 |
| C8 | S, P | Search, checklists, mirror capture and physical re-sort open and work |
| C9 | S, P | PNG export: the whole page, sharp, with images. CSV export opens in the share sheet |
| C10 | S, P | Make and restore a new backup. On P, restore the SDK 54 backup from Task 1; counts match |
| C11 | S, P | Import a CSV of real cards, then one with a card name padded by thousands of spaces: no freeze (replaces the Hermes test) |
| C12 | S, P | Headers, safe areas, modals and keyboard look right |

- [ ] **Step 2:** Update the docs:
  - `CLAUDE.md`: stack says SDK 58; the roadmap has 58 built, 59 next in January, then the device pass; gotchas say worklets is exactly 0.13.3 and SDK 58 is pinned to Expo Go; remove the SDK 54 `expo-image` gotcha and the `expo-file-system` note under Commands.
  - `AGENTS.md`: `https://docs.expo.dev/versions/v58.0.0/`.
  - `README.md` lines 37, 74 and 143, and `docs/architecture.md` lines 32, 35, 316, 334–340 and 366: the new versions.
  - `docs/idea.md`: D53 (58 now, 59 in January, then the device pass; amends D12, D44 and D52); backlog 48 (move off `expo-file-system/legacy` before SDK 60) and 49 (fix the 41 React Compiler lint warnings).
  - `PROGRESS.md`: status, an SDK 58 section with commits, gate results and the four findings, and the "Notable deviations" SDK entries.
- [ ] **Step 3:** Check for leftovers: `grep -nE 'SDK \**54|0\.5\.1|v54' CLAUDE.md AGENTS.md README.md docs/architecture.md`. Only statements about history may remain.
- [ ] **Step 4:** Commit: `docs: record the Expo SDK 58 upgrade and its checklist`.

### Task 7: On-screen checks (user, with the main session)

- [ ] **Step 1:** Run `npx expo start --clear`. Open the app on the iPhone SE Simulator (not the clone), letting the CLI replace Expo Go with the SDK 58 version, then on the phone.
- [ ] **Step 2 (user):** Work through C1–C12. Do the phone checks before Expo Go moves to SDK 59 in early January.
- [ ] **Step 3:** For each failure, use superpowers:systematic-debugging, going back to the 55–57 commits if it helps find the cause. Each fix is its own commit, with a test where Jest can reproduce it. If drag fails, move the two `Gesture.Pan()` uses to the gesture-handler 3 API. If `fetch` is confirmed as the cause, set `EXPO_PUBLIC_USE_RN_FETCH=1` and record it.
- [ ] **Step 4:** Re-run the gate if any code changed, and record the results in `PROGRESS.md`.

### Task 8: Review and PR

- [ ] **Step 1:** Stop and ask the user to clear the conversation.
- [ ] **Step 2:** Run one `code-reviewer` and one `security-auditor` over the branch. Include `npm audit --omit=dev`: the dry run still showed a critical `cross-spawn` advisory, so check whether it can be reached from the app. Show findings with recommendations and wait for decisions.
- [ ] **Step 3:** After another clear, use `pr-writeup`. The user merges.
- [ ] **Step 4:** Keep the cloned Simulator until the SDK 59 bump is merged, then ask before deleting it.
