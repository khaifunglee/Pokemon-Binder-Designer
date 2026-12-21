# Step 8e Simulator checklist

iPhone SE (3rd gen) Simulator, iOS 17.5, Expo Go, on `feat/step8e-onboarding-tour`. Use a fresh install
for the download checks (delete the app, or reset the Simulator). Reply "N. pass" or with notes.

## Download screen (Task 4)

- [ ] **E1. Tour during the download.** Fresh install → the first screen is the tour, with the download strip under the pages. The strip shows a progress bar and the sync message.
- [ ] **E2. Finish the tour early.** Swipe to the end (or Skip) before the download ends → the progress view shows → when the download ends, the app opens.
- [ ] **E3. Download ends mid-tour.** Keep swiping while the download finishes → the strip reads "Catalogue ready ✓" → Done opens the app.
- [ ] **E4. Pause mid-download.** Turn on Airplane mode during the download → the strip reads "Download paused · Fix" → tap the strip → the tour closes and the Retry / Continue views show. Turn Airplane mode off, tap Retry → the download finishes and the app opens.

## Replay from Settings (Task 5)

- [ ] **E5. Replay and Done.** Settings → "Replay app tour" (first row of the Backups group) → swipe through → Done returns to Settings.
- [ ] **E6. Replay and Skip.** Settings → Replay app tour → Skip on page 3 → returns to Settings.

## Reduce motion (Accessibility)

Turn on Settings → Accessibility → Motion → Reduce Motion in the Simulator, then relaunch the app.

- [ ] **E7. Looping visuals show a still.** Open the tour (Settings → Replay app tour) and go to "Stack variants" (page 6) and "Sorting and colour groups" (page 8). Each shows its end frame and does not animate. Take a screenshot of each.
- [ ] **E8. Other pages unchanged.** Swipe through pages 1–13. Nothing moves except the page swipe itself.
- [ ] **E9. Turn it off.** Turn Reduce Motion off, relaunch the app, then open the tour → "Stack variants" and "Sorting and colour groups" animate again.

## iPhone SE fit (all 13 pages)

For each page: the title, icon, body and visual fit on screen with no clipping. If the body is longer than the screen, it scrolls and the pager's Next / Done button stays visible. Use Replay app tour (Settings) to reach each page.

- [ ] **E10. Page 1: Welcome to PokéBinder.**
- [ ] **E11. Page 2: Two kinds of binders.** The binder-kinds visual fits. The template grid shows Base Set 1-9 (owned in colour, missing in black and white) and the collection grid shows six real illustration-rare cards plus three empty pockets, all with images, also in Airplane mode. The body reads "Template binders are for master setters…" and "Collection binders mirror your real binder…".
- [ ] **E12. Page 3: Checklists.** Three checklist rows replace the icon: Alakazam not owned (empty circle), Blastoise owned (green row), Charizard owned with the ">1" spares chip on. Each has its card image, also in Airplane mode, and tapping the rows does nothing.
- [ ] **E13. Page 4: Import a collection.**
- [ ] **E14. Page 5: Add a card.** The add-card visual fits and every filled pocket shows a card image (offline too); the middle pocket is empty and highlighted.
- [ ] **E15. Page 6: Stack variants.** The looping visual fits. Both pockets show the Base Set Pikachu image, labelled Normal and 1st Edition, and merge into one pocket with the badge "+1st".
- [ ] **E16. Page 7: Page tools and export.** All nine pockets of the grid show card images (offline too).
- [ ] **E17. Page 8: Sorting and colour groups.** The colour-groups visual fits.
- [ ] **E18. Page 9: Stats and prices.** The stats visual fits.
- [ ] **E19. Page 10: Mirror your real binder.**
- [ ] **E20. Page 11: Re-sort your real binder.** The move-list visual fits.
- [ ] **E21. Page 12: Backups.**
- [ ] **E22. Page 13: Settings, and you're set.** Done is visible.

## Copy accuracy (each gesture works as described)

- [ ] **E23. Checklists (page 3).** Tap the "Checklists" header button on home → tick a card → it shows as owned. Long-press a card row → the "Add variant" choice is in the menu.
- [ ] **E24. Import (page 4).** Import from the Checklists screen marks cards owned. On the home page, long-press a collection binder → "Import CSV…" places the cards into that binder.
- [ ] **E25. Add a card (page 5).** Tap an empty pocket → pick the set → pick the card → it lands in the pocket. Then, on a card with two or more variants, long-press it → the variant choice appears → pick one → the placed card has that variant. A plain tap places the default variant.
- [ ] **E26. Stack variants (page 6).** The "Stack variants" switch is under a binder's pages. Turn it on → a card's variants share one pocket with a "+" badge (for example "+1st"), like the tour mock-up.
- [ ] **E27. Page tools and export (page 7).** Tap the "Page N of M" label → Move page… and Delete page… appear. The ⇪ button beside it exports the page as a PNG share sheet.
- [ ] **E28. Sorting and colour groups (page 8).** In a collection binder, tap ⇅ → sort → preview → Apply. Open a pocket's menu → "Colour group…" appears and lets you pick a group.
- [ ] **E29. Stats (page 9).** Both a collection binder and a template binder show ％ in the header (not the word "Stats"); tap it → the stats screen opens. A template shows owned against missing; a collection binder shows owned cards with prices, an estimated total and a sort.
- [ ] **E30. Mirror capture (page 10).** On the home page, long-press a collection binder → the menu has "Mirror capture…".
- [ ] **E31. Physical re-sort (page 11).** Long-press a collection binder (or an artist or Pokémon template) on the home page → the menu has "Physical re-sort…" and it opens a move list. Set and Pokédex templates show "Restore order" instead.
- [ ] **E32. Backups (page 12).** Settings → Backups → the backup actions are there.
- [ ] **E33. Settings (page 13).** Settings lists the toggles, "Export collection as CSV" and "Replay app tour".

## Known minors (check they are only as described)

- [ ] **E34. Strip tap target.** The download strip only responds to a tap while the download is paused. Tapping it during progress does nothing.
- [ ] **E35. Title flash.** When the tour closes on a finished download, the app should open with no "Card catalogue" title flash (a blank frame is fine). Note it if you see the title.
