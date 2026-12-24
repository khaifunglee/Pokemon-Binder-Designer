import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { takeBackupSuggestion } from '../../db/backupSuggestion';
import { db } from '../../db/client';
import {
  applyImport,
  applyImportOwnedOnly,
  readImportText,
  resolveImport,
} from '../../db/importService';
import type { ImportResolution } from '../../db/importService';
import { deletePickedFileCopy } from '../../db/pickedFileCopy';
import { bottomSpacing } from '../../lib/bottomSpacing';
import { errorSummary } from '../../lib/errorSummary';
import {
  countText,
  displayCount,
  displayCsvText,
  formatLabel,
  placedPagesText,
  skipBreakdownText,
} from '../../lib/import/display';
import { parseImportCsv } from '../../lib/import/formats';
import { previewSections, type PreviewRow } from '../../lib/import/previewSections';
import type { ImportFormat, ParsedImport } from '../../lib/import/types';
import { variantLabel } from '../cards/variantLabels';
import { isUserFacingError } from '../../lib/userFacingError';
import type { RootStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'Import'>;

/**
 * Only messages we wrote are shown: other errors can carry SQL with bound
 * values (card ids, binder names) or local file paths, so they are logged by
 * class name only.
 */
function importErrorMessage(error: unknown, fallback: string): string {
  if (isUserFacingError(error)) return error.message;
  console.warn('Import failed', errorSummary(error));
  return fallback;
}

function sparesText(sparesMarked: number): string {
  if (sparesMarked === 0) return '';
  return `\n\n${sparesMarked} ${sparesMarked === 1 ? 'card print had' : 'card prints had'} duplicates and ${sparesMarked === 1 ? 'was' : 'were'} marked as spares.`;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'resolving' }
  | { kind: 'preview'; format: ImportFormat; resolution: ImportResolution; skipped: ParsedImport['skipped'] }
  | { kind: 'applying' };

function PreviewRowText({ row }: { row: PreviewRow }) {
  if (row.kind === 'problem') {
    return (
      <Text style={styles.problemRow}>
        line {row.problem.line}: {displayCsvText(row.problem.detail)}
      </Text>
    );
  }
  const m = row.match;
  if (row.kind === 'warning') {
    return (
      <Text style={styles.warningRow}>
        {m.cardName}: imported as {variantLabel(m.variant)}, because &quot;
        {displayCsvText(m.variantWarning?.requested ?? '')}&quot; isn&apos;t listed for this card
      </Text>
    );
  }
  return (
    <Text style={styles.matchRow}>
      {displayCount(m.row.quantity)}× {m.cardName} ({m.setId} · {m.variant})
    </Text>
  );
}

export function ImportScreen({ route, navigation }: Props) {
  // Params are omitted entirely when opened from the Checklists tab.
  const binderId = route.params?.binderId;
  const ownedOnly = binderId === undefined;
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });

  useLayoutEffect(() => {
    if (ownedOnly) navigation.setOptions({ title: 'Import to collection' });
  }, [ownedOnly, navigation]);

  // A second tap while the picker opens would make it throw "picking in progress".
  const pickingRef = useRef(false);

  const pickFile = async () => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    let result: DocumentPicker.DocumentPickerResult;
    try {
      result = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'text/plain'],
        copyToCacheDirectory: true,
      });
    } catch (e) {
      Alert.alert('Import failed', importErrorMessage(e, 'Could not open the file picker.'));
      return;
    } finally {
      pickingRef.current = false;
    }
    if (result.canceled || result.assets.length === 0) return;

    setPhase({ kind: 'resolving' });
    try {
      const asset = result.assets[0];
      let text: string;
      try {
        text = await readImportText(asset.uri);
      } finally {
        // The copy is only needed for the read; delete it whether or not that worked.
        await deletePickedFileCopy(asset.uri);
      }
      const parsed = parseImportCsv(text);
      const resolution = await resolveImport(db, parsed.rows);
      setPhase({
        kind: 'preview',
        format: parsed.format,
        resolution,
        skipped: parsed.skipped,
      });
    } catch (e) {
      setPhase({ kind: 'idle' });
      Alert.alert('Import failed', importErrorMessage(e, 'Could not read or match this file.'));
    }
  };

  /** The completion message; after the first import it also points to Backups. */
  const showComplete = async (message: string) => {
    const close = () => navigation.goBack();
    if (!(await takeBackupSuggestion(db))) {
      Alert.alert('Import complete', message, [{ text: 'OK', onPress: close }]);
      return;
    }
    Alert.alert(
      'Import complete',
      `${message}\n\nSave a backup off the phone so you can't lose your collection with it.`,
      [
        { text: 'Later', style: 'cancel', onPress: close },
        {
          text: 'Open Backups',
          onPress: () => {
            close();
            navigation.navigate('Backups');
          },
        },
      ],
    );
  };

  const apply = async (resolution: ImportResolution) => {
    setPhase({ kind: 'applying' });
    // applyImport blocks the JS thread, so wait one frame for the spinner to paint first.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    try {
      if (binderId === undefined) {
        const marked = applyImportOwnedOnly(db, resolution.matched);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await showComplete(
          `Marked ${countText(marked.cardsMarked, 'card', 'cards')} owned.` +
            sparesText(marked.sparesMarked),
        );
        return;
      }
      const result = applyImport(db, binderId, resolution.matched);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const placed = placedPagesText(result.firstPage, result.lastPage);
      await showComplete(
        `${countText(result.pocketsFilled, 'pocket', 'pockets')} filled` +
          (result.pagesAdded > 0 ? `, ${countText(result.pagesAdded, 'page', 'pages')} added` : '') +
          ', collection updated.' +
          sparesText(result.sparesMarked) +
          (placed ? `\n\n${placed}` : ''),
      );
    } catch (e) {
      setPhase({ kind: 'idle' });
      Alert.alert('Import failed', importErrorMessage(e, 'Something went wrong while filling the binder.'));
    }
  };

  if (phase.kind === 'idle') {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Import a collection CSV</Text>
        <Text style={styles.hint}>
          TCGplayer and pkmnbindr exports are detected automatically; Collectr is
          best-effort (unverified).{' '}
          {ownedOnly
            ? 'Cards are marked as owned in your collection; no binder is changed.'
            : 'Cards go in together, in file order, in the first gap big enough for them, or after your last card, and are added to your collection.'}
        </Text>
        <Pressable style={styles.primaryBtn} onPress={() => void pickFile()}>
          <Text style={styles.primaryBtnText}>Choose CSV file</Text>
        </Pressable>
      </View>
    );
  }

  if (phase.kind === 'resolving' || phase.kind === 'applying') {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.hint}>
          {phase.kind === 'resolving'
            ? 'Matching cards…'
            : ownedOnly
              ? 'Marking cards owned…'
              : 'Filling binder…'}
        </Text>
      </View>
    );
  }

  const { resolution, format, skipped } = phase;
  const skipText = skipBreakdownText(skipped);
  const distinctPrints = new Set(resolution.matched.map((m) => `${m.cardId}::${m.variant}`)).size;
  const totalCards = resolution.matched.reduce((n, m) => n + m.row.quantity, 0);

  return (
    <View style={styles.container}>
      <View style={styles.summary}>
        <Text style={styles.summaryTitle}>
          {countText(resolution.matched.length, 'row', 'rows')} matched (
          {countText(totalCards, 'card', 'cards', displayCount(totalCards))})
        </Text>
        <Text style={styles.summarySub}>
          Format: {formatLabel(format)}
          {skipText ? ` · ${skipText}` : ''}
          {resolution.problems.length > 0
            ? ` · ${resolution.problems.length} unmatched`
            : ''}
        </Text>
      </View>

      {/* Virtualised: a file can have 20,000 rows. */}
      <SectionList
        style={styles.scroll}
        sections={previewSections(resolution)}
        keyExtractor={(row) => row.key}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader}>{section.title}</Text>
        )}
        renderItem={({ item }) => <PreviewRowText row={item} />}
      />

      <View style={[styles.actions, { paddingBottom: bottomSpacing(16, insets.bottom) }]}>
        <Pressable style={styles.secondaryBtn} onPress={() => setPhase({ kind: 'idle' })}>
          <Text style={styles.secondaryBtnText}>Back</Text>
        </Pressable>
        <Pressable
          style={[styles.primaryBtn, resolution.matched.length === 0 && styles.disabled]}
          disabled={resolution.matched.length === 0}
          onPress={() => void apply(resolution)}
        >
          <Text style={styles.primaryBtnText}>
            {ownedOnly
              ? `Mark ${countText(distinctPrints, 'card', 'cards')} owned`
              : `Import ${countText(resolution.matched.length, 'row', 'rows')}`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 28,
  },
  title: { fontSize: 18, fontWeight: '600' },
  hint: { color: '#888', textAlign: 'center', lineHeight: 20 },
  primaryBtn: {
    backgroundColor: '#e3350d',
    borderRadius: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  primaryBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  secondaryBtn: { paddingHorizontal: 16, paddingVertical: 12 },
  secondaryBtnText: { color: '#666', fontSize: 15 },
  disabled: { opacity: 0.4 },
  summary: { padding: 16, gap: 4, borderBottomWidth: 1, borderBottomColor: '#eee' },
  summaryTitle: { fontSize: 16, fontWeight: '600' },
  summarySub: { fontSize: 13, color: '#888' },
  scroll: { flex: 1, paddingHorizontal: 16 },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#546e7a',
    marginTop: 14,
    marginBottom: 6,
  },
  problemRow: { fontSize: 13, color: '#c62828', marginBottom: 3 },
  warningRow: { fontSize: 13, color: '#e65100', marginBottom: 3 },
  matchRow: { fontSize: 13, color: '#333', marginBottom: 3 },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
});
