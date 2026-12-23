# Expo SDK 58 upgrade (design)

Date: 2026-12-22. Approved by the user 2026-12-22. Amends D12, D44 and D52 (`docs/idea.md`). Branch: `chore/expo-sdk-58`, from `master`.

## Intent

The phone's Expo Go no longer runs SDK 54, so PokéBinder can't be opened on a real device. That
blocks the device pass (mirror capture and re-sorting real binders, 60fps). Upgrading to SDK 58,
the current stable release, opens the app on the phone again.

Success: on SDK 58 the app opens on the phone and the Simulator, existing data survives, and
everything behaves as it did on SDK 54.

## Goals

- Move from SDK 54 to 58, with every native library at the version SDK 58 bundles.
- Keep all existing user data: the SQLite database, backups and settings.
- Keep each SDK step in its own commit, so a regression can be traced to one step.
- Leave the code ready for a small bump to SDK 59 in January.

## Non-goals

- SDK 59. Expo plans its stable release, and the App Store's Expo Go move to it, for early January.
  That bump is a separate branch and PR, and the device pass follows it.
- No feature, UI or schema change. No DB migration, no backup format change.
- No move off `expo-file-system/legacy`. It still ships in SDK 58, is deprecated in 59 and is due for
  removal in 60. It gets its own task after the SDK 59 bump.
- No rewrite to newer APIs where the current one still works (gesture-handler hooks, `runOnJS`).
- No React Navigation 8 (alpha), no EAS dev build, no macOS or Xcode update.

## Anti-goals (failure even if it "works")

- Type errors or tests silenced to get a step green (`any`, `@ts-ignore`, skipped tests).
- An existing install losing data or being sent back through onboarding.
- Animations or drag that still run but are visibly worse than on SDK 54.

## Constraints

- **Expo Go only.** macOS 15.5 and Xcode 16.4 can't build SDK 56 or later natively (56 needs Xcode
  26.4), so every native library must be exactly the version Expo Go contains.
- **Expo Go runs one SDK.** Once the store version moves to SDK 59, the phone can't open this build.
  Phone checks for 58 must finish before then.
- Node 22.14 meets SDK 58's minimum (22.13).
- `npm audit fix --force` stays banned.

## Already checked

- An SDK 58 app opens in Expo Go on both the phone and the Simulator (tested by the user, 2026-12-22).
- `expo-file-system/legacy` is still exported by `expo-file-system` 58.
- `runOnJS` is still exported by Reanimated 4.7.1 (deprecated).
- The `Gesture` builder is still exported by gesture-handler 3.3.0.
- The React Native APIs that SDK 58's upgrade guide lists as removed (`InteractionManager`, deep
  `react-native/Libraries` imports) aren't used in `src/` or `App.tsx`.

## Versions

| Package | 54 (now) | 55 | 56 | 57 | 58 |
|---|---|---|---|---|---|
| react-native | 0.81.5 | 0.83.10 | 0.85.3 | 0.86.3 | 0.88.2 |
| react | 19.1.0 | 19.2.0 | 19.2.3 | 19.2.3 | 19.3.0 |
| reanimated | 4.1 | 4.2.1 | 4.3.1 | 4.5.1 | 4.7.1 |
| worklets | 0.5.1 | 0.7.4 | 0.8.3 | 0.10.1 | 0.13.3 |
| gesture-handler | 2.28 | 2.30 | 2.31 | 2.32 | 3.3 |
| Skia | 2.2.12 | 2.4.18 | 2.6.2 | 2.6.2 | 2.14.0 |
| view-shot | 4.0.3 | 4.0.3 | 5.1.0 | 5.1.0 | 6.1.1 |
| screens | 4.16 | 4.23 | 4.26 | 4.26 | 4.31 |

Source: `bundledNativeModules.json` in `expo` 55.0.32, 56.0.24, 57.0.34 and 58.1.4.

## Approaches

**Which SDK to target** (picked by the user, 2026-12-22)

1. **58 now, 59 in January (picked).** The large jump happens now, and the January bump is small. It
   costs two rounds of checks.
2. Wait for 59 stable. One round of checks, but no progress until January.
3. 59 beta now. The App Store's Expo Go can't open it yet.

**How to get there** (my pick)

1. **One SDK at a time, one commit each (picked).** Automated checks run at every step, so a failure
   points at one release. It needs four rounds of installs.
2. Jump straight from 54 to 58. Fewer installs, but four releases of breaking changes arrive at once.
3. Create a new SDK 58 project and copy `src/` in. Clean config, but it loses the lockfile history and
   risks dropping project settings.

## Design

### Each SDK step (55, 56, 57, 58)

1. Install the SDK, then align the Expo packages with `npx expo install --fix`. Skia, worklets and
   view-shot are pinned to the exact versions in the table.
2. Fix what the step breaks, and nothing else.
3. Pass `npx expo-doctor`, `npx tsc --noEmit`, `npm test`, `npm run lint` and
   `npx expo export --platform ios`.
4. Commit as `chore: upgrade to Expo SDK <n>`. A sizeable fix gets its own commit.

On-screen checks happen only at 58, so a runtime-only fault from 55–57 shows up late. The commits let
us go back to the step that caused it.

### Known risks, by step

| Step | Risk | Where | Handling |
|---|---|---|---|
| 56 | Global `fetch` becomes Expo's version | `lib/tcgdex/api.ts`, `lib/tcgdex/graphql.ts`, `db/ratesService.ts`, `features/colour/fetchImageBytes.ts` | Check abort and timeout, the `content-length` limit, `arrayBuffer()` and offline errors on screen. `EXPO_PUBLIC_USE_RN_FETCH=1` is a fallback, used only for a confirmed fault and recorded |
| 56 | Metro's file watching changes | `metro.config.js` (`.sql` files), `inline-import` in `babel.config.js` | The export must still bundle every migration |
| 56 | TypeScript 6 | whole project, `eslint-config-expo` | Fix the types; no suppressions |
| 56 | Hermes v1 memory regression with Reanimated | animations | Fixed in 57, so 56 is never shipped |
| 58 | Stricter React Native types | whole project | Fix the types |
| 58 | gesture-handler 3 | `useBinderDrag.ts`, `GroupChipStrip.tsx`, `BinderPager.tsx` | Keep the `Gesture.Pan()` builder, which 3.3 still exports. The builder's composed type is now `LegacyComposedGesture`, so expect a type change in `BinderPager.tsx`. If the builder misbehaves on screen, move these two gestures to the new API |
| 58 | view-shot 6 | `exportPage.ts` | Check the PNG matches the page, at full resolution |
| 58 | Skia 2.14 | `PageTurnOverlay.tsx`, `skiaDecode.ts` | Check page turns, and that the same card gives the same colour |
| Any | Drizzle with newer `expo-sqlite` | `db/client.ts`, `db/hooks.ts`, live queries | Check migrations and live updates. Update Drizzle only if something fails |

### New dev dependency

`jest-expo` 58 needs `@react-native/jest-preset` as a peer. It is React Native's own package, used
only for tests. **Approving this doc approves adding it.** Any other new dependency is a separate
question.

### Protecting existing data

- Before SDK 58 first runs on the Simulator, export an in-app backup and copy it to the Mac, then
  clone the Simulator device. The clone keeps a working SDK 54 install to go back to.
- Open SDK 58 over the existing data, not only on a fresh install.
- Restore the SDK 54 backup on SDK 58, on both the Simulator and the phone.

## Verification

**Automated:** the five commands above, with at least the baseline's 2,415 passing tests at every step.

**On screen**, as a numbered checklist (`docs/superpowers/plans/`), on the Simulator and the phone:

1. Existing data opens intact, with no onboarding (Simulator).
2. Fresh install: the tour, the catalogue download, and resuming an interrupted download.
3. Offline launch and browsing.
4. Drag and drop in a collection binder and a flexible template; group chip reordering.
5. Page turn, shuffle and card-move animations, including black-and-white missing cards.
6. Colour gradient sort, including cards that haven't been analysed yet.
7. PNG and CSV export, CSV import, backup and restore.
8. Prices and exchange rates on a stats screen.
9. Search, checklists, mirror capture and physical re-sort open and work.
10. Layout: safe areas, headers and keyboard on the iPhone SE and the phone.

The 60fps profiling and real-binder tests stay in the device pass, after SDK 59.

**Review:** one code review plus `security-auditor` (dependencies, network and storage are affected),
after the build and a conversation clear. Then the PR; the user merges.

## Docs to update

`CLAUDE.md` (stack, worklets version, SDK 54 gotchas, roadmap), `AGENTS.md` (points at the v54 docs),
`README.md`, `docs/architecture.md`, `docs/idea.md` (new decision D53; backlog item for the
`expo-file-system` move) and `PROGRESS.md`.

## Rollback

Before the merge: return to `master`, run `npm ci` and use the cloned Simulator. After the merge:
revert the merge commit. No schema or backup format changes, so there is no data to convert back.

## Left to the plan

Exact commands and task order, how each type error is fixed, and the final checklist wording.
