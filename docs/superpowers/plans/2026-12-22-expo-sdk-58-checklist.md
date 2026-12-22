# Expo SDK 58 upgrade checklist

iPhone SE (3rd gen) Simulator, iOS 17.5, and the phone, both on Expo Go SDK 58, on `chore/expo-sdk-58`. Start with `npx expo start --clear` and let the CLI replace Expo Go on the Simulator. Reply "N. pass" or with notes.

**S** = Simulator (the original one, not the "iPhone SE SDK54 backup" clone), **P** = phone. For items marked **S, P**, do both.

Don't open the SDK 58 app on the clone. Do the phone checks before Expo Go moves to SDK 59 (early January).

## Data

- [ ] **C1 (S). Existing data opens intact.** Open SDK 58 over the SDK 54 data → no onboarding. The home page reads "16 binders · 3079 cards owned". Change something (mark a card owned on a checklist) → the other screens show it without a restart; undo it afterwards.

  The counts were read from the SDK 54 database (not noted by eye): 16 binders (8 collection, 8 template); 3079 owned card+variant entries across 3061 distinct cards. The app shows both numbers as "cards owned": the home page counts card+variant entries (3079), while the Backups list and the Restore dialog count distinct cards (3061).

## Download and offline

- [ ] **C2 (P). Fresh install.** Open the app with no data → the tour shows, and the catalogue download finishes.
- [ ] **C3 (P). Interrupted download.** During a fresh download, turn on Airplane mode → it pauses. Turn it off and tap Retry → it finishes. (In the tour, tap "Download paused · Fix" to reach Retry.)
- [ ] **C4 (S, P). Offline launch.** Launch offline → binders, checklists and cached images work; opening a stats screen shows no crash or endless spinner. Go online again → prices and the currency conversion load.

## Drag, animation and colour

- [ ] **C5 (S, P). Drag and drop.** Drag in a collection binder and in an artist or Pokémon template, including across a page edge → the card lands in the pocket under your finger. Reorder the group chips.
- [ ] **C6 (S, P). Animations.** Page turn, shuffle and card move are smooth. Missing template cards stay black and white throughout.
- [ ] **C7 (S, P). Colour sort.** Sort by Colour on a binder with cards not yet analysed → analysis runs and the order looks right. On S, on a binder already sorted by Colour on SDK 54, open the Colour preview again → already analysed cards keep their places.

## Screens and files

- [ ] **C8 (S, P). Core screens.** Search, checklists, mirror capture and physical re-sort open and work.
- [ ] **C9 (S, P). Export.** PNG export (⇪ in a binder) → the whole page, sharp, with images, not blank. CSV export (Settings → Export collection as CSV) opens in the share sheet.
- [ ] **C10 (S, P). Backup and restore.** Make a new backup and restore it. On P, restore the SDK 54 backup from before the upgrade → the Restore dialog says "16 binders, 3061 cards owned", and the home page then reads "16 binders · 3079 cards owned". These are the database counts from C1; if the backup was made at a different time from that reading, compare with the backup's own figures.
- [ ] **C11 (S, P). CSV import.** Import a CSV of real cards → preview and import work. Then import one with a card name padded by thousands of spaces → no freeze. (This replaces the Hermes speed test, which can't run from SDK 55.)
- [ ] **C12 (S, P). Layout.** Headers, safe areas, modals and the keyboard look right. React Navigation also moved during the upgrade (7.3.8 → 7.5.5), so check back navigation and header buttons on each screen.
