import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useCallback, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  backupUri,
  createBackup,
  deleteBackup,
  hasUserData,
  listBackups,
  pruneBackups,
  readBackupText,
  restoreBackup,
  shareBackup,
} from '../../db/backupService';
import { db } from '../../db/client';
import type { BackupListItem, RestoreOutcome } from '../../db/backupService';
import { summarize } from '../../lib/backup/build';
import type { BackupReason } from '../../lib/backup/format';
import { missingCardsMessage } from '../../lib/backup/missing';
import { parseBackup } from '../../lib/backup/validate';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { requestColourWork } from '../colour/colourQueue';
import { errorSummary } from '../../lib/errorSummary';
import { isUserFacingError } from '../../lib/userFacingError';
import type { RootStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'Backups'>;

const REASON_LABELS: Record<BackupReason, string> = {
  manual: 'Manual',
  'pre-restore': 'Before restore',
  'pre-update': 'Before app update',
};

/** "25 Nov 2026, 14:03" */
function formatDate(date: Date): string {
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const time = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${day}, ${time}`;
}

/**
 * Only messages we wrote are shown: any other error's message can hold SQL,
 * bound values (user data) or file paths, so it is logged by class name only.
 */
function errorMessage(error: unknown): string {
  if (isUserFacingError(error)) return error.message;
  console.warn('Backups action failed', errorSummary(error));
  return 'Something went wrong. Nothing was changed.';
}

export function BackupsScreen({ navigation }: Props) {
  const [items, setItems] = useState<BackupListItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  // State updates are async, so a second tap on an Alert button could slip in before
  // `busy` re-renders; the ref is set synchronously and blocks overlapping actions.
  const busyRef = useRef(false);

  const reload = useCallback(async () => {
    try {
      setItems(await listBackups());
    } catch (e) {
      Alert.alert('Could not load backups', errorMessage(e));
    }
  }, []);

  // A restore adds a "Before restore" row, so reload whenever the screen regains focus.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  /** Runs one action with the busy flag set; failures are shown, never thrown. */
  const run = async (title: string, action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert(title, errorMessage(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const backUpNow = () =>
    run('Backup failed', async () => {
      await createBackup('manual');
      await pruneBackups();
      await reload();
    });

  /** Validates, confirms with counts from the parsed data, then restores. */
  const restoreFromText = async (text: string, sourceFileName?: string) => {
    const parsed = parseBackup(text);
    if (!parsed.ok) {
      Alert.alert("Can't restore this file", parsed.reason);
      return;
    }
    // Counts come from the parsed data, not the file's stored summary, which is not trusted.
    const counts = summarize(parsed.backup.data);
    const created = new Date(parsed.backup.createdAt);
    const when = Number.isNaN(created.getTime()) ? 'unknown date' : formatDate(created);
    // restoreBackup only saves a pre-restore backup when there is data to save.
    const savedFirst = hasUserData() ? ' A backup of your current data is saved first.' : '';
    Alert.alert(
      'Restore backup?',
      `Replace your current binders and collection with this backup? ` +
        `(${counts.binders} binders, ${counts.cards} cards owned, from ${when}).` +
        savedFirst,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Replace',
          style: 'destructive',
          onPress: () =>
            void run('Restore failed', async () => {
              let outcome: RestoreOutcome;
              try {
                outcome = await restoreBackup(parsed.restore, { sourceFileName });
              } catch (e) {
                // The pre-restore backup runs first and the writes are one transaction,
                // so a throw leaves the data as it was. The raw error holds the SQL and its
                // bound values (user data), so only its class name is logged.
                console.warn('Restore failed', errorSummary(e));
                Alert.alert('Restore failed. Nothing was changed.');
                return;
              }
              // Restored cards may have no colour readings; spec 16 has the queue recompute them.
              requestColourWork(db);
              const extra = missingCardsMessage(outcome.missing);
              navigation.popToTop();
              Alert.alert('Backup restored.', extra ?? undefined);
            }),
        },
      ],
    );
  };

  const restoreFromList = (item: BackupListItem) =>
    run('Restore failed', async () => {
      const text = await readBackupText(backupUri(item.fileName));
      await restoreFromText(text, item.fileName);
    });

  const restoreFromFile = () =>
    run('Restore failed', async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'public.json', 'text/plain'],
        copyToCacheDirectory: true,
      });
      if (result.canceled || result.assets.length === 0) return;
      const pickedUri = result.assets[0].uri;
      let text: string;
      try {
        text = await readBackupText(pickedUri);
      } finally {
        // The picker copied the file into our cache; don't leave a copy of the backup behind.
        // A failed cleanup must not hide the read's own result or error.
        await FileSystem.deleteAsync(pickedUri, { idempotent: true }).catch((caught: unknown) => {
          console.warn('Could not delete the picked backup copy', errorSummary(caught));
        });
      }
      await restoreFromText(text);
    });

  const exportBackup = (item: BackupListItem) =>
    run('Export failed', () => shareBackup(item.fileName));

  const confirmDelete = (item: BackupListItem) => {
    Alert.alert('Delete this backup?', formatDate(item.createdAt), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void run('Delete failed', async () => {
            await deleteBackup(item.fileName);
            await reload();
          }),
      },
    ]);
  };

  const showRowMenu = (item: BackupListItem) => {
    // OptionSheet, not Alert: Android drops alert buttons past the third.
    setSheet({
      title: formatDate(item.createdAt),
      message: REASON_LABELS[item.reason],
      options: [
        { label: 'Restore…', onPress: () => void restoreFromList(item) },
        { label: 'Export…', onPress: () => void exportBackup(item) },
        { label: 'Delete', destructive: true, onPress: () => confirmDelete(item) },
      ],
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.actions}>
        <Pressable
          style={[styles.primaryBtn, busy && styles.disabled]}
          disabled={busy}
          onPress={() => void backUpNow()}
        >
          <Text style={styles.primaryBtnText}>Back up now</Text>
        </Pressable>
        <Pressable
          style={[styles.secondaryBtn, busy && styles.disabled]}
          disabled={busy}
          onPress={() => void restoreFromFile()}
        >
          <Text style={styles.secondaryBtnText}>Restore from file…</Text>
        </Pressable>
        <Text style={styles.note}>
          Backups here are deleted with the app (or with Expo Go). Export to Files to keep a copy.
        </Text>
        <Text style={styles.note}>
          Backups are plain text: anyone you share one with can read your binders and collection.
        </Text>
      </View>
      <FlatList
        data={items}
        keyExtractor={(item) => item.fileName}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>
                {formatDate(item.createdAt)} · {REASON_LABELS[item.reason]}
              </Text>
              <Text style={styles.rowSub}>
                {item.summary
                  ? `${item.summary.binders} binders · ${item.summary.cards} cards owned`
                  : "Can't read this backup"}
              </Text>
            </View>
            <Pressable
              disabled={busy}
              onPress={() => showRowMenu(item)}
              hitSlop={12}
              accessibilityLabel="Backup options"
            >
              <Text style={[styles.menu, busy && styles.disabled]}>⋯</Text>
            </Pressable>
          </View>
        )}
      />
      <OptionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f6f6' },
  actions: { padding: 16, gap: 10, alignItems: 'center' },
  primaryBtn: {
    backgroundColor: '#e3350d',
    borderRadius: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  secondaryBtn: { paddingHorizontal: 16, paddingVertical: 10 },
  secondaryBtnText: { color: '#e3350d', fontWeight: '600', fontSize: 15 },
  disabled: { opacity: 0.4 },
  note: { color: '#888', textAlign: 'center', fontSize: 13, lineHeight: 18 },
  list: { padding: 12, gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 16,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 13, color: '#888' },
  menu: { fontSize: 24, color: '#666', paddingHorizontal: 8 },
});
