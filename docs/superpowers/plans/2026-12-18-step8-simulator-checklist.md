# Step 8 Simulator checklist (8a–8d)

iPhone SE (3rd gen) Simulator, iOS 17.5, Expo Go. Reply "N. pass" or with notes. Each section
matches one PR; run it on that PR's branch (or on 8d's branch for everything, since they stack).

## 8a: fixes (`chore/step8a-fixes`)

1. **Binder list menus (bottom sheets).** Tap ⋯ on "4b test". A bottom sheet lists Rename, Import CSV…, Mirror capture…, Physical re-sort…, Duplicate, Delete. Tap Physical re-sort… → a second sheet lists the five strategies; pick Energy type → the move list opens. Go back.
2. **Delete from a sheet.** Create a throwaway collection binder, tap ⋯ → Delete → the "Delete binder?" alert appears (not swallowed) → Delete. It's gone.
3. **Rename from a sheet.** ⋯ on any binder → Rename → the rename dialog opens → Cancel.
4. **Template menu.** ⋯ on "me06 complete" → sheet with Rename, Import to collection only…, Restore order, Delete. Tap Restore order → move list (or "already in order") → if a list shows, tap Done → it applies.
5. **Duplicate a big binder.** ⋯ on "4b test" → Duplicate → "4b test (copy)" appears with the same page count; open it and spot-check page 1 and the last page match the original. Delete the copy.
6. **Variant picker sheet.** Open a collection binder → tap an empty pocket → pick a set → long-press a card with several variants → the variant choice is a bottom sheet → pick one → it's placed.
7. **Currency sheet.** Open "me06 master" → Stats → tap the currency button → a bottom sheet lists currencies → pick one → prices convert.
8. **Lazy colour work.** Fully close Expo Go and reopen the app. Open "4b test": no "Working out colours…" line appears on the binder. Tap ⇅ → Colour: the preview shows "Working out colours…" almost at once. Go back from the Colour preview: "Working out colours…" shows on "4b test"'s binder screen while the work runs (it isn't stopped by leaving the preview), and not on other binders.
9. **Colour physical re-sort.** If practical, fully close Expo Go and reopen first so no colours were measured this session. Binder list → ⋯ on "4b test" → Physical re-sort… → Colour → the move list opens and colours get worked out (open "4b test" afterwards: "Working out colours…" shows while it runs, or the work has already finished).
10. **Pager (collection).** In "4b test": swipe pages both ways, tap the arrows, tap "Page N / M" → page tools open → Cancel. Drag a card to the right edge and hold → the page flips. Drop it. Apply any sort → the page animates and lands on the right page.
11. **Pager (template).** In "Pokédex 906–1025": swipe pages and use the arrows; the page turn plays.
12. **Backups.** Settings → Backups → tap ⋯ on an existing backup → the sheet shows its actions → Restore → confirm → the restore works (this also proves your older backup files still pass the stricter checks). Then make a new backup → it succeeds.
13. **Import still works.** Import your TCGplayer CSV into a throwaway binder → preview → import → cards placed.
14. **Stats edge cases.** Open any template's Stats: unchanged. (The "Nothing in this scope yet" and "This binder no longer exists." texts can't be reached from the UI; skip.)

## 8b: quick improvements (`feat/step8b-qol`)

1. **Picker search (cards).** In "4b test" tap an empty pocket → the set list's search box reads "Search name, set or number (e.g. Pikachu 025/165)". Type `seismitoad 105/086` → one row, Seismitoad, subtitle "Black Bolt · #105". Tap it → the binder shows with Seismitoad in that pocket.
2. **Picker search (name only still works).** Empty pocket → type `pikachu` → rows from several sets, each with its set name. Clear the box (the ✕ button) → the set list returns.
3. **Picker search inside a set.** Empty pocket → tap "Black Bolt" → the search box reads "Search this set by name or number" → type `105` → only the Seismitoad row (and any other #105) shows. Type `zzz` → "No matches" text. Go back.
4. **Checklist search.** Home → tap "Checklists" (top right) → type `seismitoad 105/086` in the search box → one row, Seismitoad, subtitle "Black Bolt · #105". Tap the row → the ✓ appears; tap it again → it clears.
5. **Checklist variant menu from search.** In the same search results, long-press Seismitoad → the variant menu opens as a bottom sheet → Cancel.
6. **Checklist search inside a set.** Checklists → tap "Black Bolt" → type `105` → the rows filter to #105. Type `zzz` → "No cards match." Clear → full list back.
7. **Home summary and labels.** Home top line reads "N binders · M cards owned" (M counts each owned card and variant once). Each row's second line starts with "Template" or "Collection", then the layout. Collection rows end with the number of cards placed (e.g. "Collection · 3x3 · 42 cards", "1 card", "0 cards"); template rows end with "pockets/page" (e.g. "Template · 3x3 · 9 pockets/page").
8. **Home filter.** Tap "Template" → only template binders show; "Collection" → only collection binders; "All" → everything. Pick a filter, leave the app (close it fully) and reopen → the same filter is still selected.
9. **Home sort.** Tap "Sort: Last modified ▾" → a bottom sheet lists Last modified, Date created, Name (A–Z) → pick Name (A–Z) → rows alphabetical. Pick Date created → newest-created first.
10. **Home search.** Type `4b` in "Search binders by name" → only "4b test" (and "4b test (copy)" if still there) show. Type `zzzz` → "No binders match" / "Change the filter or the search." Clear.
11. **Last modified is real.** Sort by Last modified. Place one card in "me06 complete" (a template) → the binder does not jump to the top by itself. Place a card in a collection binder (e.g. a lower row) → that binder moves to the top.
12. **New 4x3 binder.** Home ＋ → Collection → name "4x3 test" → the layout chips include 4x3 → pick 4x3 → Create. Open it: 4 columns by 3 rows (12 pockets per page). Drop a card in a pocket and tap "Page 1 / N" → the page tools still open.
13. **4x3 template.** Home ＋ → Template → the layout step lists 4x3 → cancel (or finish with a Pokédex scope and check it shows 4 columns by 3 rows).
14. **Colour sort: full art first.** In a collection binder with mixed rarities, ⇅ → Colour → wait for the preview ("Working out colours…" clears) → within each colour group, Illustration Rare, Special Illustration Rare, and Ultra Rare cards come before common, uncommon and plain rare cards. The group keeps its pages (no new page at the boundary). Apply is optional; cancel if you don't want to change the binder.
15. **Export a binder as CSV.** Home ⋯ on "4b test" → "Export as CSV" → the share sheet opens with a .csv file → Save to Files → cancel the sheet.
16. **Export the collection as CSV.** Settings → "Export collection as CSV" → share sheet → Save to Files. Open the saved file in Files → first line is `Product Line,Set Name,Product Name,Number,Rarity,Condition,Printing,Total Quantity`; a card shows as Pokemon, a set name, Near Mint, Total Quantity 1 (2 when you have spares).
17. **CSV round trip.** Home ⋯ on "4b test" → Import CSV… → pick the file from step 15 → the preview lists every row as matched with no problems → Cancel (or import into a throwaway binder and check the cards are placed).
18. **Stats missing sort (set).** Open "me06 master" → Stats → on Missing, tap "Sort: Set + number ▾" → sheet lists Set + number, Price high to low, Price low to high, Pokédex number, Print date (newest first), Name → pick Price high to low → priced cards first, unpriced cards last. Pick Price low to high → lowest priced first, unpriced still last.
19. **Stats missing sort (Pokédex).** Open "Pokédex 906–1025" → Stats → Sort → Pokédex number → rows in dex order. Pick Name → alphabetical. Leave the sort; go back and reopen Stats → it resets to Set + number (the choice is not saved).
20. **Backup with a 4x3 binder.** Settings → Backups → make a new backup → it succeeds. Restore it → "4x3 test" is still there with 4 columns by 3 rows.
21. **Fresh install.** Delete the app from the Simulator, install this build → onboarding runs and the catalogue syncs → the app opens with no migration error.
22. **Upgrade from the step-8a build.** Install the 8a build (`feat/step8a`), create a binder and own a few cards, then install this build over it → the app opens and the binder and collection are intact. Migration 0010 is comment-only; if the Expo migrator rejects it (startup error), change the file to `SELECT 1;`.
23. **Pokédex template, Set + number sort.** Open "Pokédex 906–1025" → Stats → Missing → sort is "Set + number" → empty pockets (no card chosen yet) show without a crash and sit in a sensible place, not scrambled between real cards.
24. **Search by set code or name.** In the card picker type `Charizard sv3` → Charizard from Obsidian Flames shows (`OBF` and `sv03` work too; or use another set's code); type `151` → cards from the set "151" and card #151 both show.

## 8c: prices on collection binders (`feat/step8c-collection-prices`)

1. **Prices appear.** Use a small collection binder (e.g. "4x3 test"; place 3-4 cards if it is empty). Home ⋯ or the binder's ％ button → the list appears at once, then "Updating prices… N of M", then each row shows a price or `—` and the header reads "Estimated value: $X · TCGplayer market prices, as of <today>".
2. **Price spot-check.** Pick 2-3 rows and compare with tcgplayer.com for that variant → each is within about $5.
3. **Same card in two pockets.** Place the same card (same variant) in two pockets → the list shows two rows with the same price, and the total includes it twice (add the price twice by hand to check).
4. **Stacking on.** With stacking on, a card owned in a second variant shows the "+" badge on the binder page → in the list the badge variant is not a row and the total does not include it.
5. **Cards without a price.** When some rows show `—` (promos often have none) → the header shows "N cards without a price" ("1 card without a price" for one).
6. **Sort.** Tap "Sort: Set + number ▾" → a sheet titled "Sort cards by" lists the six options. Set + number shows set headers. Price high to low puts `—` rows last. Print date (newest first) puts the newest set first. Go back and reopen → it resets to Set + number.
7. **Currency.** Tap the currency in the header → pick EUR → the total and every row convert. Switch back to USD.
8. **Reopen within 24h.** Close the list and reopen it → no "Updating prices…" line (nothing is stale) and prices show at once.
9. **Leave mid-run.** Open ％ on "4b test" (a big binder), go back while "Updating prices…" shows, then reopen → it resumes, no duplicate work is visible, and the list scrolls smoothly while fetching.
10. **Offline.** Turn the Mac's Wi-Fi off, open ％ on a collection binder not opened in the last 24h → stored prices stay and the header shows "Couldn't update prices. Showing prices from <date>." Turn Wi-Fi back on.
11. **Empty binder.** Open ％ on an empty collection binder → "No cards in this binder yet."
12. **Template stats still work.** Open "me06 master" → Stats → the progress reads "Updating prices… N of M" and cost-to-complete is unchanged.
13. **No prices elsewhere.** Checklists, the card picker and binder pages show no prices.

## 8d: flexible templates (`feat/step8d-flexible-templates`)

1. **Pokémon master set.** Home ＋ → Template → `Pokémon` → search `pika` → tap `#025 Pikachu` → `Master set` → Next → the name reads `Pikachu · Master set` → 3x3 → Create → Done. Pockets show earliest print first; owned cards in colour, missing cards in black and white.
2. **Pokémon complete.** Repeat with `Complete` → the name reads `Pikachu · Complete` and the binder has fewer pockets (one per card).
3. **Organize by colour.** On "Pikachu · Master set" tap ⇅ → the sheet `Organize by` lists Energy type, Colour, Rarity, Pokédex, `Release order` → tap Colour → the preview title reads `Preview: Colour`, group chips show, and missing cards are grey in the thumbnails. "Working out colours…" shows while readings arrive. Tap Apply → the card-move animation plays → the order matches the preview. Stats count is the same as before.
4. **Drag to swap.** Long-press a pocket and drag it onto another pocket on the same page → the two swap, with a haptic. Drag to the screen edge → the page flips; drop → the card lands on the other page, swapped.
5. **Release order.** ⇅ → `Release order` → Apply → the natural order is back (earliest print first).
6. **Add a card.** On "Pikachu · Master set" tap `＋ card` → search `charizard` → tap any Charizard card (out of Pikachu's scope, standing in for a cameo) → back on the binder; the last page holds it in black and white (or colour if owned). Tap `＋ card` again and add the same Charizard → alert `Already in this binder.` Add a Pikachu card → same alert.
7. **Variant on an added card.** On "Pikachu · Master set" tap `＋ card` → long-press a card with two variants → pick Reverse Holofoil → the added pocket shows that variant only.
8. **Remove an added card.** Long-press the added card's pocket → sheet → `Remove from this binder` → the pocket is empty. In Checklists, the card's ownership is unchanged. Long-press an in-scope pocket → no menu; it starts a drag instead.
9. **Physical re-sort.** Home → long-press "Pikachu · Master set" → `Physical re-sort…` → `Rarity` → the move list mentions only cards you have sleeved. Done → the binder matches the list.
10. **Pending new cards.** In Checklists, tick one owned Pikachu card first (so it is unacknowledged). Home → long-press "Pikachu · Master set" → `Physical re-sort…` → alert `Put away your new cards first.`
11. **Existing templates.** Open an artist template made before 8d → it opens unchanged, and the header shows ⇅ and `＋ card`. Open "me06 complete" → ⋯ still lists Restore order, and its pockets do not drag.
12. **Backup and restore.** Settings → Backups → Back up now → Restore that backup → "Pikachu · Master set", its added card and its order all come back.
13. **Stats with an added card.** Open "Pikachu · Master set" → Stats → the added card is counted and priced.
