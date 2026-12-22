# Step 8f Simulator checklist

iPhone SE (3rd gen) Simulator, iOS 17.5, Expo Go SDK 54, on `feat/step8f-search-and-animation`. Reply "N. pass" or with notes.

Typing a curly apostrophe (’) on the iOS keyboard needs a long-press on the apostrophe key. If you can't type it, use the straight one and say so; F1 then covers the straight form only.

## Search in the picker and checklists (backlog #42)

- [ ] **F1. Apostrophe search.** Open the add-card picker, search `bill's` → "Bill’s Analysis" is listed. Clear it, search `bill’s` (curly) → the same card is listed. Then open a checklist and search `bill's` → "Bill’s Analysis" is listed.

## Dotted set ids (backlog #45)

- [ ] **F2. Dotted set id.** In the picker, search `sv3.5` → the cards from set sv03.5 (151) are listed.
- [ ] **F3. Zero-padded dotted id.** Search `sv03.5` → the same 151 cards are listed.
- [ ] **F4. Plain set id unchanged.** Search `sv3` → the results are the same as before this step (it still finds the zero-padded `sv03` sets, as in 8b).
- [ ] **F5. Name ranks first.** Search `mew sv3.5` → Mew cards from 151 are listed first.
- [ ] **F6. Inside an open set.** Open set 151 in the picker, then type `sv3.5` → all cards in the set are still listed (the dotted word doesn't filter them out).

## Mirror capture search (fold added in 19e973a)

- [ ] **F7. Accent fold.** On a collection binder, long-press it on the home page → Mirror capture… → search `pokemon` → cards with "Pokémon" in the name are listed.
- [ ] **F8. Apostrophe fold.** In the same search, type `bill's` → "Bill’s Analysis" is listed.

## Template move animation (backlog #43, highest priority)

This is the first time the greyscale move animation is seen on a device. Check it closely.

- [ ] **F9. Missing cards stay black and white.** Open an artist or Pokémon template that has some missing cards. Apply a sort (the ⇅ sort, then Apply). While the cards slide and fade: owned cards are in colour, missing cards are black and white. At the end, the page shows the same colours with no flicker (no missing card briefly turns to colour). Take a screenshot mid-animation if you can.

## Regression

- [ ] **F10. Collection binder animation unchanged.** Apply a sort on a collection binder. The cards that move are still in colour during the slide and fade.
- [ ] **F11. Number search unchanged.** In the picker, search `105/086` and then `TG12`. Both give the same results as before this step.
