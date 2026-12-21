import { eq } from 'drizzle-orm';
import { Alert } from 'react-native';

import type { Db } from '../../db/client';
import { binders } from '../../db/schema';
import type { CardRow } from '../../db/schema';
import { addTemplateExtra } from '../../db/templateService';
import { errorSummary } from '../../lib/errorSummary';
import { extrasUseVariants, isFlexibleScope, parseTemplateScope } from '../../lib/template/scope';
import { isUserFacingError } from '../../lib/userFacingError';
import type { RootStackParamList } from '../../navigation/types';
import { placeIntoSlot } from './placement';

export type PickTarget = RootStackParamList['PickerSets'];

/** True when the picker is adding to a flexible template whose extras carry a variant (Pokémon master). */
export function addExtraUsesVariants(db: Db, binderId: string): boolean {
  const [binder] = db
    .select({ templateScope: binders.templateScope })
    .from(binders)
    .where(eq(binders.id, binderId))
    .all();
  const scope = binder ? parseTemplateScope(binder.templateScope) : null;
  return isFlexibleScope(scope) && extrasUseVariants(scope);
}

/**
 * Puts the picked card into the slot (collection binders) or adds it as a hand-added card
 * (flexible templates). Failures are reported here; the result says whether the picker can close.
 * Navigation stays with the screens.
 */
export async function pickCard(
  db: Db,
  params: PickTarget,
  card: CardRow,
  variant?: string,
): Promise<boolean> {
  if ('slotId' in params) {
    return placeIntoSlot(db, params.binderId, params.slotId, card, variant);
  }
  try {
    // Complete-mode and artist extras carry no variant; master-mode extras need one that exists.
    const chosen = addExtraUsesVariants(db, params.binderId)
      ? (variant ?? card.variants[0] ?? null)
      : null;
    await addTemplateExtra(db, params.binderId, card.id, chosen);
    return true;
  } catch (e) {
    if (isUserFacingError(e)) {
      Alert.alert(e.message);
    } else {
      console.warn('[picker] add card failed', errorSummary(e));
      Alert.alert('Card not added', 'Something went wrong. Your binder was not changed.');
    }
    return false;
  }
}
