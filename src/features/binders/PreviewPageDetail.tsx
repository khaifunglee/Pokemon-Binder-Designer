import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { CardFaceInfo } from '../../db/cards';
import type { BinderLayout } from '../../db/schema';
import { GROUP_LABELS } from '../../lib/binder/groupKeys';
import { layoutSpec } from '../../lib/binder/layout';
import type { PocketContents } from '../../lib/binder/organize';
import type { PreviewPage } from '../../lib/binder/preview';
import type { OwnedLookup } from '../../lib/template/ownership';
import { CardFace } from '../cards/CardFace';
import { GreyscaleCardFace } from '../template/GreyscaleCardFace';
import { CARD_ASPECT } from './PageGrid';

const PAGE_PADDING = 16;
const GAP = 6;

type DetailView = 'before' | 'after';

interface Props {
  /** Every preview page, in page order. */
  pages: PreviewPage[];
  /** Index into `pages` to open at. */
  initialIndex: number;
  layout: BinderLayout;
  faces: ReadonlyMap<string, CardFaceInfo>;
  /** Template binders: cards the collection doesn't own show in greyscale. */
  owned: OwnedLookup | null;
  onClose(): void;
}

interface DetailPocketProps {
  contents: PocketContents | null;
  moved: boolean;
  face: CardFaceInfo | undefined;
  owned: OwnedLookup | null;
  width: number;
  height: number;
}

function DetailPocket({ contents, moved, face, owned, width, height }: DetailPocketProps) {
  if (contents === null) return <View style={[styles.pocket, styles.emptyPocket, { width, height }]} />;
  const Face = owned && !owned.owns(contents.cardId, contents.variant) ? GreyscaleCardFace : CardFace;
  return (
    <View style={[styles.pocket, { width, height }, moved && styles.moved]}>
      <Face
        name={face?.name ?? null}
        number={face?.number ?? null}
        imageUri={face?.imageSmallUri ?? null}
        style={styles.face}
        contentFit="cover"
      />
    </View>
  );
}

/**
 * One preview page at full size, swipeable to its neighbours. Before shows today's pockets,
 * After the re-sorted ones with moved cards outlined.
 */
export function PreviewPageDetail({ pages, initialIndex, layout, faces, owned, onClose }: Props) {
  const [view, setView] = useState<DetailView>('after');
  const [index, setIndex] = useState(initialIndex);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const { rows, cols } = layoutSpec(layout);

  const page = pages[index];
  const groupLabel = page?.groupKey ? (GROUP_LABELS[page.groupKey] ?? page.groupKey) : null;

  let pocketWidth = 0;
  if (size) {
    const byWidth = (size.width - PAGE_PADDING * 2 - GAP * (cols - 1)) / cols;
    const byHeight = ((size.height - PAGE_PADDING * 2 - GAP * (rows - 1)) / rows) * CARD_ASPECT;
    pocketWidth = Math.max(0, Math.floor(Math.min(byWidth, byHeight)));
  }
  const pocketHeight = pocketWidth / CARD_ASPECT;

  const renderPage = ({ item }: { item: PreviewPage }) => {
    const pockets =
      view === 'after' ? item.after : item.before.map((contents) => ({ contents, moved: false }));
    return (
      <View style={[styles.page, size && { width: size.width, height: size.height }]}>
        {Array.from({ length: rows }, (_, r) => (
          <View key={r} style={styles.row}>
            {Array.from({ length: cols }, (_, c) => {
              const pocket = pockets[r * cols + c];
              return (
                <DetailPocket
                  key={c}
                  contents={pocket?.contents ?? null}
                  moved={pocket?.moved ?? false}
                  face={pocket?.contents ? faces.get(pocket.contents.cardId) : undefined}
                  owned={owned}
                  width={pocketWidth}
                  height={pocketHeight}
                />
              );
            })}
          </View>
        ))}
      </View>
    );
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {/* Full-screen on Android: keep the bars clear of the status and navigation bars. */}
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
            <Text style={styles.close}>Close</Text>
          </Pressable>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>
              Page {page?.pageNumber ?? index + 1} of {pages.length}
            </Text>
            {groupLabel ? <Text style={styles.subtitle}>{groupLabel}</Text> : null}
          </View>
          {/* Balances the Close button so the title stays centred. */}
          <Text style={[styles.close, styles.hidden]}>Close</Text>
        </View>

        <View style={styles.segments} accessibilityRole="tablist">
          {(['before', 'after'] as const).map((option) => (
            <Pressable
              key={option}
              style={[styles.segment, view === option && styles.segmentOn]}
              onPress={() => setView(option)}
              accessibilityRole="tab"
              accessibilityState={{ selected: view === option }}
            >
              <Text style={[styles.segmentText, view === option && styles.segmentTextOn]}>
                {option === 'before' ? 'Before' : 'After'}
              </Text>
            </Pressable>
          ))}
        </View>

        <View
          style={styles.pager}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setSize((prev) => (prev?.width === width && prev?.height === height ? prev : { width, height }));
          }}
        >
          {size && (
            <FlatList
              data={pages}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(p) => String(p.pageNumber)}
              renderItem={renderPage}
              extraData={view}
              initialScrollIndex={initialIndex}
              getItemLayout={(_, i) => ({ length: size.width, offset: size.width * i, index: i })}
              initialNumToRender={1}
              maxToRenderPerBatch={2}
              windowSize={3}
              onMomentumScrollEnd={(e) => {
                const next = Math.round(e.nativeEvent.contentOffset.x / size.width);
                setIndex(Math.max(0, Math.min(next, pages.length - 1)));
              }}
            />
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#eceff1', paddingBottom: 8 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  close: { color: '#e3350d', fontSize: 16, fontWeight: '600' },
  hidden: { opacity: 0 },
  titleBlock: { alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#263238' },
  subtitle: { fontSize: 12, color: '#78909c', marginTop: 2 },
  segments: {
    flexDirection: 'row',
    alignSelf: 'center',
    backgroundColor: '#cfd8dc',
    borderRadius: 8,
    padding: 2,
    marginVertical: 8,
  },
  segment: { paddingHorizontal: 22, paddingVertical: 6, borderRadius: 6 },
  segmentOn: { backgroundColor: '#fff' },
  segmentText: { fontSize: 14, color: '#546e7a', fontWeight: '600' },
  segmentTextOn: { color: '#263238' },
  pager: { flex: 1 },
  page: { alignItems: 'center', justifyContent: 'center', gap: GAP, padding: PAGE_PADDING },
  row: { flexDirection: 'row', gap: GAP },
  pocket: {
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyPocket: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#bbb', backgroundColor: '#fafafa' },
  moved: { borderWidth: 2, borderColor: '#e3350d' },
  face: { width: '100%', height: '100%' },
});
