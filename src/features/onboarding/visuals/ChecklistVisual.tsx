import { StyleSheet, View } from "react-native";

import type { CardRow } from "../../../db/schema";
import { ChecklistRow } from "../../checklist/ChecklistRow";
import { tourCardImageUri, type TourCardId } from "./tourCardImages";

// The mock-up isn't interactive: the rows' handlers do nothing and touches are blocked below.
const noop = () => {};

function baseSetCard(
  id: TourCardId,
  name: string,
  number: string,
  illustrator: string,
): CardRow {
  const imageUri = tourCardImageUri(id);
  return {
    id,
    name,
    setId: "base1",
    number,
    rarity: "Rare",
    supertype: "Pokémon",
    types: [],
    nationalPokedexNumbers: [],
    illustrator,
    imageSmallUri: imageUri,
    imageLargeUri: imageUri,
    // Base Set holos: TCGdex lists a holofoil and a 1st Edition holofoil print; the first is the default.
    variants: ["holofoil", "1stEditionHolofoil"],
    flagVariants: ["holofoil", "1stEditionHolofoil"],
    priceVariants: null,
    priceCheckedAt: null,
    manualVariants: [],
    colourOverride: null,
  };
}

const ROWS = [
  {
    card: baseSetCard("base1-1", "Alakazam", "1", "Ken Sugimori"),
    owned: false,
    spares: false,
  },
  {
    card: baseSetCard("base1-2", "Blastoise", "2", "Ken Sugimori"),
    owned: true,
    spares: false,
  },
  {
    card: baseSetCard("base1-4", "Charizard", "4", "Mitsuhiro Arita"),
    owned: true,
    spares: true,
  },
] as const;

/** Three real checklist rows showing the states: missing, owned, owned with spares. */
export function ChecklistVisual({ width }: { width: number }) {
  return (
    // pointerEvents none: taps must not do anything, and the rows' own pressables stay inert.
    <View style={[styles.list, { width }]} pointerEvents="none">
      {ROWS.map(({ card, owned, spares }) => (
        <ChecklistRow
          key={card.id}
          card={card}
          variant="holofoil"
          owned={owned}
          spares={spares}
          onToggle={noop}
          onToggleSpares={noop}
          onVariantMenu={noop}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#eceff1",
  },
});
