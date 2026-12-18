# Step 8 Simulator checklist (8a–8d)

iPhone SE (3rd gen) Simulator, iOS 17.5, Expo Go. Reply "N. pass" or with notes. Each section
matches one PR; run it on that PR's branch (or on 8d's branch for everything, since they stack).

## 8a: fixes (`chore/step8a-fixes`)

1. **Binder list menus (bottom sheets).** Tap ⋯ on "4b test". A bottom sheet lists Rename, Import CSV…, Mirror capture…, Physical re-sort…, Duplicate, Delete. Tap Physical re-sort… → a second sheet lists the six strategies; pick Energy type → the move list opens. Go back.
2. **Delete from a sheet.** Create a throwaway collection binder, tap ⋯ → Delete → the "Delete binder?" alert appears (not swallowed) → Delete. It's gone.
3. **Rename from a sheet.** ⋯ on any binder → Rename → the rename dialog opens → Cancel.
4. **Template menu.** ⋯ on "me06 complete" → sheet with Rename, Import to collection only…, Restore order, Delete. Tap Restore order → move list (or "already in order") → if a list shows, tap Done → it applies.
5. **Duplicate a big binder.** ⋯ on "4b test" → Duplicate → "4b test (copy)" appears with the same page count; open it and spot-check page 1 and the last page match the original. Delete the copy.
6. **Variant picker sheet.** Open a collection binder → tap an empty pocket → pick a set → long-press a card with several variants → the variant choice is a bottom sheet → pick one → it's placed.
7. **Currency sheet.** Open "me06 master" → Stats → tap the currency button → a bottom sheet lists currencies → pick one → prices convert.
8. **Lazy colour work.** Fully close Expo Go and reopen the app. Open "4b test": no "Working out colours…" line appears on the binder. Tap ⇅ → Colour: the preview shows "Working out colours…" almost at once. Go back to the binder: the line shows only on "4b test", not on other binders.
9. **Pager (collection).** In "4b test": swipe pages both ways, tap the arrows, tap "Page N / M" → page tools open → Cancel. Drag a card to the right edge and hold → the page flips. Drop it. Apply any sort → the page animates and lands on the right page.
10. **Pager (template).** In "Pokédex 906–1025": swipe pages and use the arrows; the page turn plays.
11. **Backups.** Settings → Backups → tap ⋯ on an existing backup → the sheet shows its actions → Restore → confirm → the restore works (this also proves your older backup files still pass the stricter checks). Then make a new backup → it succeeds.
12. **Import still works.** Import your TCGplayer CSV into a throwaway binder → preview → import → cards placed.
13. **Stats edge cases.** Open any template's Stats: unchanged. (The "Nothing in this scope yet" and "This binder no longer exists." texts can't be reached from the UI; skip.)

## 8b: quick improvements
(added by 8b)

## 8c: prices on collection binders
(added by 8c)

## 8d: flexible templates
(added by 8d)
