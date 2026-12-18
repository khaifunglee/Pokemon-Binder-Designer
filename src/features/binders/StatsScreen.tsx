import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { StyleSheet, Text, View } from 'react-native';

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
  const { data, updatedAt } = useLiveQuery(
    db.select({ kind: binders.kind }).from(binders).where(eq(binders.id, binderId)),
    [binderId],
  );
  const kind = data?.[0]?.kind;
  if (kind === 'template') return <TemplateStatsScreen {...props} />;
  if (kind === 'collection') return <OwnedListScreen {...props} />;
  // updatedAt is set once the query has run, so an empty result then means the binder is gone
  // (e.g. deleted from another screen), not still loading.
  if (updatedAt !== undefined && data.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.hint}>This binder no longer exists.</Text>
      </View>
    );
  }
  return <View style={styles.center} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  hint: { color: '#999', textAlign: 'center', lineHeight: 20 },
});
