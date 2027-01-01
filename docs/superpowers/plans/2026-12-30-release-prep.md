# Release Prep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grail Pages on TestFlight for internal testing, built by EAS on Expo SDK 58.

**Architecture:** Identity, config, icon and an About screen change in the repo. The privacy policy lives on a public page outside the app. Signing, uploads and store forms are done by the user, because they need the Apple and Expo logins.

**Tech Stack:** Expo SDK 58 (managed), EAS Build and Submit, `expo-splash-screen` and `expo-dev-client` (both new, see decision 2).

**Spec:** `docs/idea.md` D11, D13–D15, D54–D56; threat T4 in `docs/security/threat-model-whole-app.md`.

Branch: `chore/release-prep` off `master` (`8fd60b9`).

## Decisions (approved 2026-12-30, all as recommended)

| # | Question | Decision |
|---|---|---|
| 1 | Fix the price bug first? An incomplete TCGdex answer can delete a card's stored prices (`applyRestDetails`). | Yes: off `master`, separate from this branch, before the first build. |
| 2 | Add two Expo packages? `expo-splash-screen` is the way SDK 58 configures a splash screen. `expo-dev-client` gives a development build, so an Expo Go update can't lock the phone out (D11). | Yes to both. |
| 3 | Who makes the icon? | Claude draws three simple options (binder page or pocket shapes, no card art). The user picks one. |
| 4 | Where does the privacy policy live, and what contact does it show? The page is public and its address must not change. | A small public repo with GitHub Pages. Contact through GitHub Issues, so no personal email is published. |
| 5 | Rename exported files? Backups are called `pokebinder-backup-…` and CSVs `pokebinder-…`, which won't match the app's name. | Yes, now, while there are no other users. Old backup names stay readable. |
| 6 | Card images (see Risks). | Go ahead with internal TestFlight. Decide before external testers or the App Store. |

## Global Constraints

- App name `Grail Pages`. Subtitle `Dream binders, page by page`. Bundle id `com.khaifunglee.grailpages`, permanent after the first upload.
- "Pokémon" appears only in the store description and the unofficial notice, never in the name, subtitle, icon or keywords.
- iPhone only. Free, no ads, no analytics, no accounts.
- These internal names do not change: database `pokebinder.db`, backup format `pokebinder-backup` (`BACKUP_FORMAT`), the repo and the npm package name.
- No secrets in the repo. Claude never handles the Apple or Expo passwords, or signing keys.
- `npx tsc --noEmit`, `npm test`, `npm run lint` pass before each commit.

## Review Focus

- A backup made before the rename must still be listed, restored, pruned and protected as before (Task 3).
- Old and new backup names in one folder: "newest" goes by date, not by name (Task 3).
- The About links are tapped while offline: a message, not a crash or silence (Task 4).
- The About screen on an iPhone SE with large text: everything can be scrolled to (Task 4).
- A restore into the EAS build brings back every binder, owned card and setting (Task 7).

## Risks

- **Data in Expo Go does not move to the new app.** Expo Go keeps it in a folder named after the owner and slug (`@anonymous/pokebinder-…`). Changing the slug or running `eas init` points Expo Go at an empty folder, and an EAS build is a separate app. The user takes a backup first and restores it (Tasks 1 and 7).
- **Card images may be rejected in App Review.** Guideline 5.2.1 forbids copyrighted material used without permission, and 5.2.2 asks for permission under a third-party service's terms. TCGdex's home page and FAQ say nothing about image rights, and the app also ships 16 card images for the tour. TCGdex's database is under the MIT licence, which can't cover artwork it doesn't own. It says apps may load its images and that self-hosting is best (reported by the user, 2026-12-30). We keep loading them from TCGdex: hosting copies ourselves would make us the distributor of the artwork and needs a server. Before external testing or the App Store, we decide whether the tour gets drawn placeholder cards.
- **The "Data Not Collected" label (D14) is not confirmed.** Apple counts data as collected if the developer or a partner can access it for longer than the request needs. Frankfurter says it keeps no request logs, apart from a small error log for malformed requests (https://frankfurter.dev). **TCGdex does keep logs:** a team member wrote on 2026-11-21 that they hold at least the IP address and the requested path, and card ids are in the path (https://github.com/tcgdex/documentation/issues/237). The retention time is unknown, and the owner has not answered. The "no logs" answer reported on 2026-12-30 could not be found again, so it is not used. What Apple counts as a partner ("vendors whose code you've added to your app") may leave TCGdex out, but that is our reading, not confirmed. Decide the label before the App Store. The privacy policy names both services and makes no claim about logs.
- **SDK 59 follows in January**, so this first build is a rehearsal. It gets rebuilt after the upgrade.

---

### Task 1: Before anything is renamed (user)

- [x] **Step 1:** On the phone and the Simulator: Settings → Backups → create a backup, then share it to Files or iCloud Drive. Check that the file is there.
- [x] **Step 2:** Search for "Grail Pages" in the App Store and in the trademark registers of the countries you will release in. Stop here if there is a conflict: the bundle id can't change later.
- [x] **Step 3:** Ask TCGdex about loading card images and about request logs. Answered through similar questions the user found. The logs answer was corrected on 2027-01-01 (see Risks).

### Task 2: App identity and build config

**Files:** Modify `app.json`, `package.json`, `.gitignore`. Create `eas.json`.

- [x] **Step 1:** `app.json`: `name` "Grail Pages", `slug` "grail-pages", `ios.bundleIdentifier` "com.khaifunglee.grailpages", `ios.config.usesNonExemptEncryption` `false`. The app only uses HTTPS through iOS and random ids from `expo-crypto`; it has no encryption of its own. Apple's page on this did not load during planning, so the user confirms the answer in App Store Connect.
- [x] **Step 2:** `ios.privacyManifests`: copy the reasons that apply to this app from the installed packages' `PrivacyInfo.xcprivacy` files, because Expo's docs say Apple does not reliably read those of static libraries. Expected: file timestamps `C617.1` and `3B52.1`, disk space `E174.1`, user defaults `CA92.1`. React Native's timing manifest adds system boot time `35F9.1`. Tracking `false`, no collected data types.
- [x] **Step 3:** `npx expo install expo-dev-client`, then `npx expo install --check`. Expected: no version mismatches, and `react-native-worklets` still 0.13.3.
- [x] **Step 4:** `eas.json`: `cli.appVersionSource` "remote"; profiles `development` (dev client, internal), `development-simulator` (extends it, `ios.simulator: true`) and `production` (`autoIncrement: true`).
- [x] **Step 5:** Add `credentials.json` to `.gitignore`.
- [x] **Step 6:** Run `npx expo prebuild --platform ios --no-install` in a scratch copy. Expected in `Info.plist`: the new name and bundle id, `ITSAppUsesNonExemptEncryption` false, `NSAllowsArbitraryLoads` false (already false today). Expected in the project: iPhone only.
- [x] **Step 7:** Commit `chore: set the store name, bundle id and EAS build profiles`.
- [x] **Step 8 (user):** `npx eas-cli@latest login`, then `init`. This adds the project id and owner to `app.json`: check the diff and commit it as `chore: link the EAS project`. Task 5 needs it for the Simulator build.

With `expo-dev-client` installed, `npx expo start` opens the development build by default. Use `npx expo start --go` for Expo Go.

### Task 3: Exported file names

**Files:** Modify `src/lib/backup/files.ts`, `src/features/export/exportCsv.ts`. Test `src/lib/backup/__tests__/files.test.ts`.

**Interfaces:** `backupFileName(createdAt, reason)` and `parseBackupFileName(name)` keep their signatures. New names start with `grail-pages-backup-`; parsing accepts that and `pokebinder-backup-`.

- [x] **Step 1:** Failing tests:
  - `backupFileName(new Date('2026-11-25T14:03:05.000Z'), 'manual')` is `grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json`;
  - `parseBackupFileName` returns the same date and reason for the old and the new name;
  - every hostile-name case in the file is refused with both prefixes;
  - `selectForDeletion` on a mix of old and new names keeps the newest by date, and still protects the newest manual and pre-update backup when that one has an old name.
- [x] **Step 2:** Run `npx jest src/lib/backup`. Expected: the new cases fail.
- [x] **Step 3:** Implement. The round-trip check must compare using the prefix that was found.
- [x] **Step 4:** CSV names become `grail-pages-collection` and `grail-pages-<binder>`.
- [x] **Step 5:** Full checks, then commit `feat: name exported files after the store name`.

### Task 4: About screen and privacy policy

**Files:** Create `src/features/settings/AboutScreen.tsx`. Modify `SettingsScreen.tsx` and the navigator in `src/navigation/`. Privacy page: the separate repo from decision 4.

- [x] **Step 1:** Write the privacy policy from the code, not from memory. It covers: what stays on the device (database, backups, and the user's own iCloud or device backup); what is sent to TCGdex (card ids when prices load, card images, IP address) and to frankfurter.dev; no accounts, ads, analytics or tracking; how to delete everything; contact; date.
- [x] **Step 2:** The user reads and approves the policy. It is published only after that, with the support link on the same site.
- [x] **Step 3:** `AboutScreen`, a `ScrollView` opened from a new "About" row in Settings, with:
  - "Grail Pages is an unofficial, fan-made app. It is not affiliated with, endorsed by or sponsored by Nintendo, Creatures Inc., GAME FREAK inc. or The Pokémon Company. Pokémon names and card images belong to their owners.";
  - "Card data, images and prices: TCGdex. Exchange rates: frankfurter.dev.";
  - "Privacy policy" and "Support" rows, opened with React Native's `Linking.openURL`. On failure: an alert with the address.
- [x] **Step 4:** Simulator check on the iPhone SE with the largest text size, online and offline.
- [x] **Step 5:** Commit `feat: add an About screen with the unofficial notice and privacy policy`.

### Task 5: Icon and splash screen

**Files:** Replace `assets/icon.png` and `assets/splash-icon.png` (both are still Expo's defaults). Modify `app.json`.

- [x] **Step 1:** Draw three options as SVG and show them at full size and at home-screen size. The user picks one.
- [x] **Step 2:** Export the icon as a 1024×1024 PNG: square, filled to the edges, no transparency. The splash image is the same mark as a 1024×1024 PNG with a transparent background.
- [x] **Step 3:** `npx expo install expo-splash-screen`, then set its plugin: `image` `./assets/splash-icon.png`, `imageWidth` 200, `backgroundColor` `#f6f6f6` (the app's own background).
- [x] **Step 4:** Check in an EAS build made with the `development-simulator` profile (it needs no Apple login). Expo Go shows neither the icon nor the splash screen.
- [x] **Step 5:** Commit `feat: add the app icon and splash screen`.

### Task 6: Review, docs and PR

- [x] **Step 1:** `npx expo export --platform ios`, `npx expo install --check` and `npm audit --omit=dev --audit-level=high`, plus the usual three checks.
- [x] **Step 2:** One code review and one security audit of the branch. Findings go to the user first.
- [x] **Step 3:** Docs: record decisions 1–6 in `docs/idea.md`; update `PROGRESS.md`, "Release prep" in `docs/architecture.md`, threat T4, and the roadmap in `CLAUDE.md`.
- [x] **Step 4:** PR. The user merges after a Simulator check. Merged as PR #24 (2027-01-01, merge commit `182a142`).

The Settings scroll fix (`4a734be`) passed its Simulator check on 2027-01-01.

### Task 7: First build and TestFlight (user, with Claude alongside)

- [x] **Step 1:** Create the app in App Store Connect with the bundle id, name and subtitle. Answer the encryption question.
- [x] **Step 2:** `npx eas-cli@latest build --platform ios --profile production`, signing in to Apple when asked. Check the log for Xcode 26 or later, which Apple requires for uploads.
- [x] **Step 3:** `npx eas-cli@latest submit --platform ios`. Read Apple's email after processing: it names any missing privacy reasons.
- [x] **Step 4:** Install from TestFlight as an internal tester. Restore the backup from Task 1 and compare the binders, owned counts and settings with Expo Go.
- [x] **Step 5:** Finish the open checks: R24 (VoiceOver) and R25 (iPhone only).

Result (2027-01-01): build 4 (commit `93bde1e`, EAS `d8467df8`) is uploaded and the phone checks passed. Build 3 (`8af2e74`, EAS `ff94333e`) was not uploaded: its app file had no Photos add-only text, so iOS could close the app on "Save Image". The crash was not reproduced; the fix is in `93bde1e`.

## Not in this plan

SDK 59, the device pass, external testers, App Store screenshots and description, the README overhaul, Android, iPad, the other four sync follow-ups, and Dependabot PRs #18–#20.
