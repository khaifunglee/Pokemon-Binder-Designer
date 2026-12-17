import { Alert } from 'react-native';

import type { Db } from '../../db/client';
import { getResolvedColourGroup, setColourOverride } from '../../db/colourService';
import { COLOUR_GROUP_KEYS, GROUP_LABELS } from '../../lib/binder/groupKeys';
import type { ColourGroupKey } from '../../lib/binder/groupKeys';
import type { ResolvedGroup } from '../../lib/colour/resolve';
import { errorSummary } from '../../lib/errorSummary';
import type { SheetSpec } from '../checklist/OptionSheet';

/** "Blue (auto)", "Blue (your choice)" or "not worked out yet". `group` is already the resolved one, override included. */
export function describeColourGroup(group: ResolvedGroup, override: ColourGroupKey | null): string {
  if (group === 'pending') return 'not worked out yet';
  return `${GROUP_LABELS[group]} (${override ? 'your choice' : 'auto'})`;
}

/** Label for the pocket menu's colour entry. Falls back to a plain label if the read fails. */
export function colourGroupEntryLabel(db: Db, cardId: string): string {
  try {
    const { group, override } = getResolvedColourGroup(db, cardId);
    return `Colour group: ${describeColourGroup(group, override)}…`;
  } catch (e) {
    console.warn('[colour] could not read colour group', errorSummary(e));
    return 'Colour group…';
  }
}

/** The second sheet: Auto plus the 13 groups, with the current choice ticked. */
export function buildColourGroupSheet(db: Db, cardId: string): SheetSpec {
  let current: { group: ResolvedGroup; override: ColourGroupKey | null } | null = null;
  try {
    current = getResolvedColourGroup(db, cardId);
  } catch (e) {
    console.warn('[colour] could not read colour group', errorSummary(e));
  }
  const override = current?.override ?? null;

  const choose = (group: ColourGroupKey | null) => () => {
    try {
      setColourOverride(db, cardId, group);
    } catch (e) {
      console.warn('[colour] could not save colour group', errorSummary(e));
      Alert.alert('Colour group not changed');
    }
  };

  return {
    title: 'Colour group',
    message: current ? `Now: ${describeColourGroup(current.group, current.override)}` : undefined,
    options: [
      { label: override === null ? 'Auto ✓' : 'Auto', onPress: choose(null) },
      ...COLOUR_GROUP_KEYS.map((key) => ({
        label: override === key ? `${GROUP_LABELS[key]} ✓` : GROUP_LABELS[key],
        onPress: choose(key),
      })),
    ],
  };
}
