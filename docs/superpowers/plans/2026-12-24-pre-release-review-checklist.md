# Pre-release review checklist

Run on the iPhone SE (3rd gen) Simulator, iOS 17.5, on `fix/pre-release-review`. Reply "R1. pass" or with notes. R1–R23 passed (reported 2026-12-27; R14 on an iPhone 17 Simulator). R24 passed on a real phone with TestFlight build 4 (2027-01-01). R25 was confirmed from the build file (`UIDeviceFamily` is iPhone only) on 2027-01-01; it was not checked on an iPad or in App Store Connect.

Tags:
- **[KB]** needs the software keyboard. In the Simulator, press Cmd+K to toggle it.
- **[HI]** needs a phone with a home indicator (not the SE). Use a Simulator model with a home indicator, or a phone.
- **[DEV]** needs a real device, or the first EAS build. Not checkable in the Simulator.

## Moves (A1, B1)

- [x] **R1. Move by tap.** Open a collection binder with a filled pocket. Tap the pocket, then "Move (tap a pocket)". The banner reads "Moving <card> — tap a pocket". Tap an empty pocket. Expect: the card is in the new pocket, the old pocket is empty, and no other pocket changed.
- [x] **R2. Re-sort during a move.** Start a move as in R1. Before tapping a pocket, re-sort the same binder (⇅, pick a sort, Apply). Note the card count on the page first. Then tap a pocket. Expect: the text "This binder changed. Pick the card again." and the move is cancelled. The card count is the same as before, and no card appears twice.
- [x] **R3. Delete the page during a move.** Start a move with a card on page 2 or later. Delete that page (page menu, Delete). Then tap a pocket. Expect: the text "This binder changed. Pick the card again." and the move is cancelled. No other card is lost or doubled.

## Home counts, checklist counts and templates (B2)

- [x] **R4. Import updates home and checklist counts.** Note the owned count on the home list and the owned count on one checklist set. Import a CSV that adds cards to that set (Import CSV… from a binder menu, or Import to collection only… from the home menu). Expect: both counts change after the import, with no restart. No empty-state text ("No binders yet", or an empty checklist) appears at any point during the import.
- [x] **R5. Import updates a template.** Open a template binder with missing cards, then go back to the home list. Import a CSV that holds some of those cards (Import to collection only…). Reopen the template. Expect: the imported cards show in colour at once. No empty state flashes while the import runs. (A template cannot stay open during an import in the current navigation, so this step reopens it.)
- [x] **R6. Quick checklist taps stay put.** Open a checklist set. Tap the owned toggle on five or more cards in a row, quickly. Expect: each card stays in the state you tapped. No card flips back for a moment.

## Template wizard with the keyboard

- [x] **R7. [KB] Pokédex fields above the keyboard.** Start Create template, choose a Pokédex scope. Tap the first number field, then the second. Expect: both fields, Back and Next stay above the keyboard. Drag the list down, or tap outside the fields. Expect: the keyboard closes.
- [x] **R8. [KB] Pickers scroll and Create on the name step.** Still in the wizard, open a picker list (set or Pokémon) with the keyboard open. Expect: the list scrolls. Go to the name step. Expect: Create is visible and tappable, with the keyboard closed and open.

## Binder tools

- [x] **R9. Page and binder tools.** On a collection binder: The Add page control adds a blank page. Clear pocket empties one filled pocket. Duplicate the binder from the home menu. Delete a test binder from the home menu. Expect: each works, and the new or changed binder shows the right pages.
- [x] **R10. One picker for CSV.** On the Import screen, double tap "Choose CSV file" quickly. Expect: one file picker opens. After you cancel it, tap once more and expect the picker to open again.

## Large CSV preview

- [x] **R11. Preview scrolls smoothly.** Import a large CSV (a few thousand rows; the limit is 20,000 rows). Scroll the preview top to bottom. Expect: smooth scrolling, with the sections in this order: problems, variant warnings, will import. No section is missing or repeated.
- [x] **R12. Unclosed quote.** Make a CSV whose last line has an opening quote that is never closed (for example, `"Pikachu,` at the end of the file). Import it. Expect the text exactly: "This file has a quote that is never closed. Fix it and try again."

## Page export

- [x] **R13. Page export.** Open a binder page. Double tap the share control (⇪, "Share this page"). Expect: one share sheet opens. Close the sheet, then export again. Expect: the share sheet opens again.

## Bottom spacing

- [x] **R14. [HI] Bottom controls and tall pages.** On a phone with a home indicator, check the binder pager, the move list and the Import screen. Expect: the bottom controls sit above the home indicator. On a 4x3 binder page and a 4x4 binder page, the bottom pockets are not cut off.

## Move list exit (B11)

- [x] **R15. Leave by button.** Start a move list from a binder. Tick one step. Tap the back button. Expect: "Leave the move list?" with Stay and Leave. Tap Stay. Expect: you stay, and the tick is still there.
- [x] **R16. Leave by swipe.** Tick a step again. Swipe back from the left edge. Expect: the same "Leave the move list?" question. Tap Leave.
- [x] **R17. Done closes without asking.** Open a new move list, tick every step, then tap Done. Expect: the list closes with no question.

## First import and Backups (B12)

- [x] **R18. First import offers Open Backups.** Do this one last: it erases the binders on the Simulator, so export a backup first if you want them. In Expo Go, removing the app means removing Expo Go. Remove the app from the Simulator and install it again, so this is a fresh install. Import one CSV. On the completion message, expect one extra sentence about saving a backup off the phone, with the buttons Later and Open Backups. Tap Open Backups. Expect: the import screen closes and the Backups screen opens. This is the most important check.
- [x] **R19. Second import shows only OK.** Import a second CSV. Expect: the completion message has only an OK button, and no backup sentence.
- [x] **R20. Backups note.** Open Backups from Settings. Read the note. Expect: no mention of Expo Go.

## Stats (A12)

- [x] **R21. Yen and won, no decimals, prices load.** Open a template's stats. Change the display currency to yen, then to won, from the currency control. Expect: amounts show no decimals. Prices load (the "Updating prices" line finishes, and prices appear).

## Colour sort (D59)

- [x] **R22. Mega Hyper Rare is Gold.** Use a collection binder that holds a Mega Hyper Rare card. Tap Organize by, choose the colour gradient sort, and open the preview. Expect: that card is in the Gold group.

## Picker

- [x] **R23. Double tap adds once.** Open the add-card picker for a pocket. Double tap one card quickly. Expect: one copy of the card is placed. Check the pocket and the owned count, which must go up by one only.

## VoiceOver and iPhone-only (DEV)

- [x] **R24. [DEV] VoiceOver labels.** Turn on VoiceOver on a real phone. Swipe over a filled pocket: it reads the card name. Over an empty pocket: "Empty pocket". In a template, each pocket also reads "owned" or "missing". Swipe over the icon buttons (＋, ⇪, ‹, ›, −, +): each has a name.
- [x] **R25. [DEV] iPhone-only.** This needs a native build, so it is checked after the first EAS build. Install that build on an iPad or an iPad Simulator, or check the store listing. Expect: the app is iPhone-only (`ios.supportsTablet` is false), with no iPad install option.
