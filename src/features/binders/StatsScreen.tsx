import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { StyleSheet, View } from 'react-native';

import { db } from '../../db/client';
import { binders } from '../../db/schema';
import type { RootStackParamList } from '../../navigation/types';
import { TemplateStatsScreen } from '../template/TemplateStatsScreen';
import { OwnedListScreen } from './OwnedListScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'BinderStats'>;

/**
 * The BinderStats route: template binders get completion and cost stats, collection binders
 * get the owned card list (they have no checklist to complete).
 */
export function StatsScreen(props: Props) {
  const { binderId } = props.route.params;
  const { data } = useLiveQuery(
    db.select({ kind: binders.kind }).from(binders).where(eq(binders.id, binderId)),
    [binderId],
  );
  const kind = data?.[0]?.kind;
  if (kind === 'template') return <TemplateStatsScreen {...props} />;
  if (kind === 'collection') return <OwnedListScreen {...props} />;
  return <View style={styles.center} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
});
