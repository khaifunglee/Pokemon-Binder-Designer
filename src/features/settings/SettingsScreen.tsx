import { useNavigation } from '@react-navigation/native';
import { inArray } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { setSetting } from '../../db/appSettings';
import { db } from '../../db/client';
import { appSettings } from '../../db/schema';
import { errorSummary } from '../../lib/errorSummary';
import { exportCollectionCsv } from '../export/exportCsv';
import {
  PLACE_MARKS_OWNED_KEY,
  SHOW_VARIANT_BADGES_KEY,
  parseBoolSetting,
} from '../../lib/settings';

const TOGGLES = [
  { key: PLACE_MARKS_OWNED_KEY, label: 'Placing a card marks it owned' },
  { key: SHOW_VARIANT_BADGES_KEY, label: 'Show variant badges' },
] as const;

export function SettingsScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  // Live query so the switches follow the database, which is the source of truth.
  const { data } = useLiveQuery(
    db
      .select()
      .from(appSettings)
      .where(inArray(appSettings.key, TOGGLES.map((toggle) => toggle.key))),
  );
  const stored = new Map(data.map((row) => [row.key, row.value]));

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingBottom: 12 + insets.bottom }]}
    >
      <View style={styles.group}>
        {TOGGLES.map(({ key, label }) => (
          <View key={key} style={styles.row}>
            <Text style={styles.rowTitle}>{label}</Text>
            <Switch
              value={parseBoolSetting(stored.get(key) ?? null)}
              onValueChange={(next) => {
                // The switch shows the stored value, so a failed write leaves it where it was.
                setSetting(db, key, next ? 'true' : 'false').catch((e: unknown) => {
                  console.warn('[settings] save failed', errorSummary(e));
                  Alert.alert("Couldn't save this setting. Please try again.");
                });
              }}
              accessibilityLabel={label}
            />
          </View>
        ))}
      </View>
      <View style={styles.group}>
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate('Tour')}
          accessibilityRole="button"
        >
          <Text style={styles.rowTitle}>Replay app tour</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate('Backups')}
          accessibilityRole="button"
        >
          <Text style={styles.rowTitle}>Backups</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable
          style={styles.row}
          onPress={() => void exportCollectionCsv()}
          accessibilityRole="button"
        >
          <Text style={styles.rowTitle}>Export collection as CSV</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate('About')}
          accessibilityRole="button"
        >
          <Text style={styles.rowTitle}>About and privacy</Text>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f6f6' },
  content: { padding: 12, gap: 16 },
  group: { backgroundColor: '#fff', borderRadius: 10, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    gap: 12,
  },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '600' },
  chevron: { fontSize: 22, color: '#888' },
});
