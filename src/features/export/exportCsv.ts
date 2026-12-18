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
    fileUri = `${FileSystem.cacheDirectory ?? ''}${fileStem}.csv`;
    await FileSystem.writeAsStringAsync(fileUri, csv);
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/csv',
      UTI: 'public.comma-separated-values-text',
      dialogTitle: 'Export as CSV',
    });
  } catch (e) {
    console.warn('[export] csv export failed', errorSummary(e));
    Alert.alert("Couldn't export", 'Something went wrong. Nothing was exported.');
  } finally {
    // Only cache copies are deleted; the shared copy lives on wherever the user sent it.
    if (fileUri !== null) await deletePickedFileCopy(fileUri);
  }
}

export function exportCollectionCsv(): Promise<void> {
  return shareEntries(() => exportCollectionEntries(db), 'pokebinder-collection');
}

export function exportBinderCsv(binder: { id: string; name: string }): Promise<void> {
  return shareEntries(() => exportBinderEntries(db, binder.id), `pokebinder-${csvFileStem(binder.name)}`);
}
