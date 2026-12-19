import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Alert } from 'react-native';

import { db } from '../../db/client';
import { deletePickedFileCopy } from '../../db/pickedFileCopy';
import { exportBinderEntries, exportCollectionEntries } from '../../db/exportService';
import { buildCollectionCsv, csvFileStem } from '../../lib/export/collectionCsv';
import type { ExportEntry } from '../../lib/export/collectionCsv';
import { errorSummary } from '../../lib/errorSummary';

/** The user never sees raw error text: the detail is logged and a plain sentence is shown. */
async function shareEntries(load: () => Promise<ExportEntry[]>, fileStem: string): Promise<void> {
  let fileUri: string | null = null;
  try {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Export unavailable', "Sharing isn't available on this device.");
      return;
    }
    const entries = await load();
    if (entries.length === 0) {
      Alert.alert('Nothing to export', 'There are no cards to export yet.');
      return;
    }
    // Builds the whole file first, so a row that can't be written fails the export rather than vanishing.
    const csv = buildCollectionCsv(entries);
    // Unique per export so two exports (or a stale file) can never share or delete each other's copy.
    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    fileUri = `${FileSystem.cacheDirectory ?? ''}${fileStem}-${uniqueSuffix}.csv`;
    await FileSystem.writeAsStringAsync(fileUri, csv);
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/csv',
      UTI: 'public.comma-separated-values-text',
      dialogTitle: 'Export as CSV',
    });
  } catch (e) {
    // Detail stays in the log; the alert never shows ids or raw error text.
    const ownMessage = e instanceof Error && e.message.startsWith('export: ') ? e.message : null;
    console.warn('[export] csv export failed', ownMessage ?? errorSummary(e));
    const detail =
      ownMessage !== null && ownMessage.includes('has unsupported variant')
        ? " A card in this export has a printing the app can't write yet."
        : '';
    Alert.alert("Couldn't export", `Something went wrong. Nothing was exported.${detail}`);
  } finally {
    // Only cache copies are deleted; the shared copy lives on wherever the user sent it.
    if (fileUri !== null) await deletePickedFileCopy(fileUri);
  }
}

let exportRunning = false;

/** True while an export is in progress; callers ignore taps then. */
export function isExportRunning(): boolean {
  return exportRunning;
}

async function guarded(run: () => Promise<void>): Promise<void> {
  if (exportRunning) return;
  exportRunning = true;
  try {
    await run();
  } finally {
    exportRunning = false;
  }
}

export function exportCollectionCsv(): Promise<void> {
  return guarded(() => shareEntries(() => exportCollectionEntries(db), 'pokebinder-collection'));
}

export function exportBinderCsv(binder: { id: string; name: string }): Promise<void> {
  return guarded(() => shareEntries(() => exportBinderEntries(db, binder.id), `pokebinder-${csvFileStem(binder.name)}`));
}
