import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { db } from '../../db/client';
import type { CardRow } from '../../db/schema';
import { addManualVariant, removeManualVariant, VariantInUseError } from '../../db/variantService';
import { errorSummary } from '../../lib/errorSummary';
import { addableVariants } from '../../lib/tcgdex/variants';
import { variantLabel } from '../cards/variantLabels';
import type { SheetSpec } from './OptionSheet';

/**
 * The long-press menu on a checklist row: add a variant TCGdex doesn't list, or remove one you
 * added. Shared by a set's checklist and the checklist search results.
 * Three steps to add: long-press, Add variant, pick.
 */
export function useVariantMenu() {
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const onVariantMenu = useCallback((card: CardRow) => {
    const fail = (e: unknown) => {
      if (e instanceof VariantInUseError) {
        Alert.alert(
          "Can't remove variant",
          'You own or have placed this variant. Remove it from your collection and binders first.',
        );
        return;
      }
      // Other errors can carry SQL with bound values; show fixed text, log the class only.
      console.warn('[checklist] variant change failed', errorSummary(e));
      Alert.alert('Variant not changed', 'Something went wrong. Please try again.');
    };
    const addSheet: SheetSpec = {
      title: 'Add variant',
      message: "For variants TCGdex doesn't list.",
      options: addableVariants(card.variants).map((variant) => ({
        label: variantLabel(variant),
        onPress: () => void addManualVariant(db, card.id, variant).catch(fail),
      })),
    };
    setSheet({
      title: `#${card.number} ${card.name}`,
      options: [
        // OptionSheet runs this after the first sheet has closed, so the next one opens cleanly.
        { label: 'Add variant', onPress: () => setSheet(addSheet) },
        ...card.manualVariants.map((variant) => ({
          label: `Remove ${variantLabel(variant)}`,
          destructive: true,
          onPress: () => void removeManualVariant(db, card.id, variant).catch(fail),
        })),
      ],
    });
  }, []);
  return { sheet, closeSheet, onVariantMenu };
}
