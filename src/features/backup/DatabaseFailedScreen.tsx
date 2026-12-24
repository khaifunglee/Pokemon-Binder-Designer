import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { listBackups, shareBackup } from '../../db/backupService';
import { latestBackup } from '../../lib/backup/latest';
import { errorSummary } from '../../lib/errorSummary';

/**
 * The migration failed, so no screen that reads the database can open. Backups are plain
 * files, so the user can still get their data off the phone from here.
 */
export function DatabaseFailedScreen() {
  const [fileName, setFileName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listBackups()
      .then((items) => {
        if (!cancelled) setFileName(latestBackup(items)?.fileName ?? null);
      })
      .catch((e: unknown) => console.warn('[backup] list failed', errorSummary(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  const exportLatest = (name: string) => {
    shareBackup(name).catch((e: unknown) => {
      console.warn('[backup] export failed', errorSummary(e));
      Alert.alert('Export failed', 'Please try again.');
    });
  };

  return (
    <View style={styles.screen}>
      <Text style={styles.message}>Database update failed. Please restart the app.</Text>
      {fileName !== null && (
        <Pressable
          style={styles.button}
          onPress={() => exportLatest(fileName)}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>Export latest backup</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 14,
  },
  message: { fontSize: 15, textAlign: 'center', color: '#333' },
  button: {
    backgroundColor: '#e3350d',
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 8,
  },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
