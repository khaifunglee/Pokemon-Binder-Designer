import { useCallback, useMemo, useState } from 'react';

import { db } from '../../db/client';
import { setOwnedState } from '../../db/collectionService';
import { collection } from '../../db/schema';
import type { CardRow } from '../../db/schema';
import { useWatchedQuery } from '../../db/useWatchedQuery';
import { variantLabel } from '../cards/variantLabels';
import type { SheetSpec } from '../checklist/OptionSheet';
import { showFailure } from './showFailure';

/** Same fallback the checklist uses for a card with no variant flags. */
export function variantsOf(card: CardRow): string[] {
  return card.variants.length > 0 ? card.variants : ['normal'];
}

/**
 * Owned state and tap handling shared by the setup screens. Ownership is read
 * live from `collection`; nothing is copied into the binder.
 */
export function useOwnedToggle() {
  const ownedRows = useWatchedQuery(
    db.select({ cardId: collection.cardId, variant: collection.variant }).from(collection),
    [collection],
    [],
  );
  const [sheet, setSheet] = useState<SheetSpec | null>(null);

  const { ownedKeys, ownedCardIds } = useMemo(() => {
    const keys = new Set<string>();
    const cardIds = new Set<string>();
    for (const row of ownedRows) {
      keys.add(`${row.cardId}::${row.variant}`);
      cardIds.add(row.cardId);
    }
    return { ownedKeys: keys, ownedCardIds: cardIds };
  }, [ownedRows]);

  const write = useCallback(async (cardId: string, variant: string, owned: boolean) => {
    try {
      await setOwnedState(db, cardId, variant, owned ? { spares: false } : null);
    } catch (e) {
      showFailure(
        'owned write failed',
        'Could not update your collection',
        e,
        'Something went wrong. Please try again.',
      );
    }
  }, []);

  /**
   * variant given (master pocket): toggles that variant. variant null (complete/artist/species
   * rows): toggles the only variant, or opens the variant menu when the card has several.
   */
  const onCardPress = useCallback(
    (card: CardRow, variant: string | null) => {
      if (variant !== null) {
        void write(card.id, variant, !ownedKeys.has(`${card.id}::${variant}`));
        return;
      }
      const variants = variantsOf(card);
      if (variants.length === 1) {
        void write(card.id, variants[0], !ownedKeys.has(`${card.id}::${variants[0]}`));
        return;
      }
      setSheet({
        title: card.name,
        message: 'Tick the versions you own',
        options: variants.map((option) => ({
          label: `${ownedKeys.has(`${card.id}::${option}`) ? '✓ ' : ''}${variantLabel(option)}`,
          onPress: () => void write(card.id, option, !ownedKeys.has(`${card.id}::${option}`)),
        })),
      });
    },
    [ownedKeys, write],
  );

  return { ownedKeys, ownedCardIds, onCardPress, sheet, closeSheet: () => setSheet(null) };
}
