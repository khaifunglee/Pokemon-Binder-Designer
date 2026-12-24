import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { eq } from 'drizzle-orm';
import * as Haptics from 'expo-haptics';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { readCardFacesSync } from '../../db/cards';
import type { CardFaceInfo } from '../../db/cards';
import { db } from '../../db/client';
import { applyOrganizePlan, planOrganize } from '../../db/organize';
import { isFlexibleTemplateBinder } from '../../db/binderGuards';
import type { OrganizePlan } from '../../db/organize';
import { binders, collection } from '../../db/schema';
import type { BinderLayout, SortStrategy } from '../../db/schema';
import { GROUPED_STRATEGIES, tailKeys } from '../../lib/binder/groupKeys';
import type { GroupedStrategy } from '../../lib/binder/groupKeys';
import { layoutSpec } from '../../lib/binder/layout';
import { pageMoves } from '../../lib/binder/pageMoves';
import { buildPreview, pendingColourNote } from '../../lib/binder/preview';
import type { PreviewPage, PreviewPocket, PreviewSection } from '../../lib/binder/preview';
import { errorSummary } from '../../lib/errorSummary';
import { failureMessage } from '../../lib/failureMessage';
import { ownedLookupFrom } from '../../lib/template/ownership';
import type { OwnedLookup } from '../../lib/template/ownership';
import type { RootStackParamList } from '../../navigation/types';
import { useColourStore } from '../../state/colourStore';
import { CardFace } from '../cards/CardFace';
import { requestColourWork } from '../colour/colourQueue';
import { GroupChipStrip } from './GroupChipStrip';
import { CARD_ASPECT } from './PageGrid';
import { PreviewPageDetail } from './PreviewPageDetail';
import { GreyscaleCardFace } from '../template/GreyscaleCardFace';
import { strategyLabel } from './strategyLabels';

type Props = NativeStackScreenProps<RootStackParamList, 'OrganizePreview'>;
type OrganizeStrategy = Exclude<SortStrategy, 'custom'>;

const PAGES_PER_ROW = 3;
const LIST_PADDING = 12;
const PAGE_GAP = 10;
const MINI_PADDING = 4;
const MINI_GAP = 2;

const SORT_FAILED_TITLE = 'Sort not applied';
const SORT_FAILED_MESSAGE = 'Something went wrong. Your binder was not changed.';

type OverviewRow =
  | { kind: 'header'; key: string; label: string }
  | { kind: 'pages'; key: string; pages: PreviewPage[] };

/** One built plan and everything drawn from it; the screen shows it until the next build. */
interface Snapshot {
  plan: OrganizePlan;
  summary: string;
  /** Every page in page order, for the full-size pager. */
  pages: PreviewPage[];
  rows: OverviewRow[];
  faces: Map<string, CardFaceInfo>;
  layout: BinderLayout;
  /** Template binders only: what the collection owns, so missing cards draw in greyscale. */
  owned: OwnedLookup | null;
  /** Colour store version the plan was built against; a newer one offers Refresh. */
  readingsVersion: number;
}

function isGroupedStrategy(strategy: OrganizeStrategy): strategy is GroupedStrategy {
  return GROUPED_STRATEGIES.some((grouped) => grouped === strategy);
}

/** Section headings, then that section's pages three to a row. */
function overviewRows(sections: PreviewSection[]): OverviewRow[] {
  const rows: OverviewRow[] = [];
  sections.forEach((section, sectionIndex) => {
    if (section.label) rows.push({ kind: 'header', key: `h${sectionIndex}`, label: section.label });
    for (let i = 0; i < section.pages.length; i += PAGES_PER_ROW) {
      const pages = section.pages.slice(i, i + PAGES_PER_ROW);
      rows.push({ kind: 'pages', key: `p${pages[0].pageNumber}`, pages });
    }
  });
  return rows;
}

async function buildSnapshot(
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder: readonly string[] | undefined,
): Promise<Snapshot> {
  const readingsVersion = useColourStore.getState().readingsVersion;
  const plan = await planOrganize(db, binderId, strategy, groupOrder);
  const { sections, summary } = buildPreview(plan);
  const [binder] = db
    .select({ layout: binders.layout, kind: binders.kind })
    .from(binders)
    .where(eq(binders.id, binderId))
    .all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  // Template pockets hold every card in scope, owned or not; the preview greys the missing ones.
  const owned =
    binder.kind === 'template'
      ? ownedLookupFrom(await db.select({ cardId: collection.cardId, variant: collection.variant }).from(collection))
      : null;
  const cardIds = plan.target.flatMap((contents) => (contents === null ? [] : [contents.cardId]));
  return {
    plan,
    summary,
    pages: sections.flatMap((section) => section.pages),
    rows: overviewRows(sections),
    faces: readCardFacesSync(db, cardIds),
    layout: binder.layout,
    owned,
    readingsVersion,
  };
}

/** Runs `work` after the next frame has painted, so a spinner shows before a long sync task. */
function afterNextPaint(work: () => void): void {
  requestAnimationFrame(() => setTimeout(work, 0));
}

interface MiniPageProps {
  page: PreviewPage;
  cols: number;
  pocketWidth: number;
  pocketHeight: number;
  faces: ReadonlyMap<string, CardFaceInfo>;
  owned: OwnedLookup | null;
  onOpen(pageNumber: number): void;
}

function MiniPocket({
  pocket,
  face,
  owned,
  width,
  height,
}: {
  pocket: PreviewPocket;
  face: CardFaceInfo | undefined;
  owned: OwnedLookup | null;
  width: number;
  height: number;
}) {
  if (pocket.contents === null) return <View style={[styles.miniPocket, styles.miniEmpty, { width, height }]} />;
  const Face = owned && !owned.owns(pocket.contents.cardId, pocket.contents.variant) ? GreyscaleCardFace : CardFace;
  return (
    <Face
      name={face?.name ?? null}
      number={null}
      imageUri={face?.imageSmallUri ?? null}
      style={[styles.miniPocket, { width, height }]}
      contentFit="cover"
    />
  );
}

const MiniPage = memo(function MiniPage({ page, cols, pocketWidth, pocketHeight, faces, owned, onOpen }: MiniPageProps) {
  const gridWidth = cols * pocketWidth + (cols - 1) * MINI_GAP;
  return (
    <Pressable
      onPress={() => onOpen(page.pageNumber)}
      accessibilityRole="button"
      accessibilityLabel={`Page ${page.pageNumber}`}
    >
      <View style={[styles.miniPage, { width: gridWidth + MINI_PADDING * 2 }]}>
        <View style={[styles.miniGrid, { width: gridWidth }]}>
          {page.after.map((pocket, slot) => (
            <MiniPocket
              key={slot}
              pocket={pocket}
              face={pocket.contents ? faces.get(pocket.contents.cardId) : undefined}
              owned={owned}
              width={pocketWidth}
              height={pocketHeight}
            />
          ))}
        </View>
      </View>
      <Text style={styles.miniNumber}>{page.pageNumber}</Text>
    </Pressable>
  );
});

/**
 * Re-sort preview: a snapshot of the plan, grouped "after" pages, the summary line and Apply.
 * Apply writes exactly the plan on screen, or rebuilds it if the binder changed meanwhile.
 */
export function OrganizePreviewScreen({ route, navigation }: Props) {
  const { binderId, strategy, returnPage } = route.params;
  const { width: windowWidth } = useWindowDimensions();
  // Read once: a binder's kind and scope never change while its preview is open.
  const [flexibleTemplate] = useState(() => {
    const [binder] = db
      .select({ kind: binders.kind, templateScope: binders.templateScope })
      .from(binders)
      .where(eq(binders.id, binderId))
      .all();
    return binder ? isFlexibleTemplateBinder(binder) : false;
  });
  const label = strategyLabel(strategy, flexibleTemplate);
  const grouped = isGroupedStrategy(strategy);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [building, setBuilding] = useState(true);
  const [applying, setApplying] = useState(false);
  /** Chip order (tail keys excluded); null until the first plan gives the saved order. */
  const [groupOrder, setGroupOrder] = useState<string[] | null>(null);
  /** Index into snapshot.pages of the page open full size; null = closed. */
  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const readingsVersion = useColourStore((s) => s.readingsVersion);
  // "Working out colours…" only while the queue is working on this binder.
  const colourRunning = useColourStore((s) => s.running && s.targetBinderId === binderId);

  const mountedRef = useRef(false);
  const applyingRef = useRef(false);
  const groupOrderRef = useRef<string[] | null>(null);
  /** Only the newest requested build may land; older ones are dropped. */
  const buildTokenRef = useRef(0);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: `Preview: ${label}`,
      headerBackVisible: false,
      headerLeft: () => (
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} accessibilityRole="button">
          <Text style={styles.headerBtn}>Cancel</Text>
        </Pressable>
      ),
    });
  }, [navigation, label]);

  const failAndLeave = useCallback(
    (e: unknown) => {
      console.warn('[organize] preview failed', errorSummary(e));
      Alert.alert(SORT_FAILED_TITLE, SORT_FAILED_MESSAGE);
      navigation.goBack();
    },
    [navigation],
  );

  const scheduleBuild = useCallback(
    (order: readonly string[] | undefined) => {
      const token = ++buildTokenRef.current;
      setBuilding(true);
      // A 3,000-card binder takes a moment to plan; let "Sorting…" paint first.
      afterNextPaint(() => {
        if (!mountedRef.current || token !== buildTokenRef.current) return;
        buildSnapshot(binderId, strategy, order).then(
          (next) => {
            // The plan is async now, so re-check: a newer build or a closed screen wins.
            if (!mountedRef.current || token !== buildTokenRef.current) return;
            if (groupOrderRef.current === null && isGroupedStrategy(strategy)) {
              const tail = tailKeys(strategy);
              const keys = (next.plan.groupOrder ?? []).filter((key) => !tail.includes(key));
              groupOrderRef.current = keys;
              setGroupOrder(keys);
            }
            setSnapshot(next);
            setBuilding(false);
          },
          (e: unknown) => {
            if (!mountedRef.current || token !== buildTokenRef.current) return;
            failAndLeave(e);
          },
        );
      });
    },
    [binderId, strategy, failAndLeave],
  );

  useEffect(() => {
    mountedRef.current = true;
    // Colour work (small image downloads) starts only from a colour sort, for this binder, so
    // users who never sort by colour download nothing. It isn't cancelled on close: it runs to
    // completion so the binder screen's status line can show it finishing.
    if (strategy === 'colour-gradient') requestColourWork(db, binderId);
    scheduleBuild(undefined);
    return () => {
      mountedRef.current = false;
    };
  }, [scheduleBuild, strategy, binderId]);

  const rebuild = useCallback(() => scheduleBuild(groupOrderRef.current ?? undefined), [scheduleBuild]);

  const reorder = useCallback(
    (keys: string[]) => {
      groupOrderRef.current = keys;
      setGroupOrder(keys);
      scheduleBuild(keys);
    },
    [scheduleBuild],
  );

  const apply = () => {
    if (!snapshot || building || applyingRef.current) return;
    applyingRef.current = true;
    setApplying(true);
    const { plan } = snapshot;
    // Worked out before the write, so nothing after a successful write can throw.
    const moves = pageMoves(plan, returnPage);
    afterNextPaint(() => {
      if (!mountedRef.current) return;
      try {
        const result = applyOrganizePlan(db, plan);
        if (result.status === 'stale') {
          applyingRef.current = false;
          setApplying(false);
          rebuild();
          Alert.alert("This binder changed. Here's the updated preview.");
          return;
        }
      } catch (e) {
        console.warn('[organize] apply failed', errorSummary(e));
        applyingRef.current = false;
        setApplying(false);
        Alert.alert(SORT_FAILED_TITLE, failureMessage(e, SORT_FAILED_MESSAGE));
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // React Navigation 7's navigate() no longer pops back to an existing route; popTo does.
      navigation.popTo('Binder', { binderId, appliedMoves: { page: returnPage, moves } });
    });
  };

  const openPage = useCallback(
    (pageNumber: number) => {
      const index = snapshot?.pages.findIndex((p) => p.pageNumber === pageNumber) ?? -1;
      if (index >= 0) setDetailIndex(index);
    },
    [snapshot],
  );

  // Thumbnails are a fixed size per layout: a third of the row, wrapped at the layout's columns.
  const { cols } = layoutSpec(snapshot?.layout ?? '3x3');
  const pendingNote = snapshot ? pendingColourNote(snapshot.plan.pendingColourCount, colourRunning) : null;
  const miniWidth = Math.floor((windowWidth - LIST_PADDING * 2 - PAGE_GAP * (PAGES_PER_ROW - 1)) / PAGES_PER_ROW);
  const pocketWidth = Math.max(4, Math.floor((miniWidth - MINI_PADDING * 2 - MINI_GAP * (cols - 1)) / cols));
  const pocketHeight = Math.round(pocketWidth / CARD_ASPECT);

  const showRefresh =
    strategy === 'colour-gradient' && snapshot !== null && !building && readingsVersion !== snapshot.readingsVersion;

  const renderRow = ({ item }: { item: OverviewRow }) => {
    if (item.kind === 'header') return <Text style={styles.sectionHeader}>{item.label}</Text>;
    return (
      <View style={styles.pageRow}>
        {item.pages.map((page) => (
          <MiniPage
            key={page.pageNumber}
            page={page}
            cols={cols}
            pocketWidth={pocketWidth}
            pocketHeight={pocketHeight}
            faces={snapshot?.faces ?? EMPTY_FACES}
            owned={snapshot?.owned ?? null}
            onOpen={openPage}
          />
        ))}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {grouped && groupOrder && (
        // No reordering once Apply is under way: the plan being written is the one on screen.
        <View pointerEvents={applying ? 'none' : 'auto'} style={styles.strip}>
          <Text style={styles.hint}>Group order · long-press a group and drag it</Text>
          <GroupChipStrip keys={groupOrder} onReorder={reorder} />
        </View>
      )}

      {building || !snapshot ? (
        <View style={styles.loading}>
          <ActivityIndicator />
          <Text style={styles.loadingText}>Sorting…</Text>
        </View>
      ) : (
        <>
          <View style={styles.summaryBlock}>
            <Text style={styles.summary}>{snapshot.summary}</Text>
            {pendingNote !== null && <Text style={styles.note}>{pendingNote}</Text>}
            {showRefresh && (
              <Pressable onPress={rebuild} hitSlop={8} accessibilityRole="button">
                <Text style={styles.refresh}>Colours updated · Refresh</Text>
              </Pressable>
            )}
          </View>
          <FlatList
            data={snapshot.rows}
            keyExtractor={(row) => row.key}
            renderItem={renderRow}
            contentContainerStyle={styles.list}
            initialNumToRender={8}
            windowSize={7}
          />
        </>
      )}

      <View style={styles.footer}>
        <Pressable
          style={[styles.applyBtn, (building || applying || !snapshot) && styles.applyBtnOff]}
          onPress={apply}
          disabled={building || applying || !snapshot}
          accessibilityRole="button"
        >
          <Text style={styles.applyText}>{applying ? 'Applying…' : 'Apply'}</Text>
        </Pressable>
      </View>

      {snapshot && detailIndex !== null && (
        <PreviewPageDetail
          pages={snapshot.pages}
          initialIndex={detailIndex}
          layout={snapshot.layout}
          faces={snapshot.faces}
          owned={snapshot.owned}
          onClose={() => setDetailIndex(null)}
        />
      )}
    </View>
  );
}

const EMPTY_FACES: ReadonlyMap<string, CardFaceInfo> = new Map();

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#eceff1' },
  headerBtn: { color: '#e3350d', fontSize: 16, fontWeight: '600' },
  strip: { backgroundColor: '#fff', paddingTop: 8 },
  hint: { fontSize: 12, color: '#78909c', paddingHorizontal: 12 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: '#546e7a', fontSize: 14 },
  summaryBlock: { paddingHorizontal: LIST_PADDING, paddingTop: 12, paddingBottom: 4, gap: 4 },
  summary: { fontSize: 15, fontWeight: '600', color: '#263238' },
  note: { fontSize: 13, color: '#78909c' },
  refresh: { fontSize: 13, color: '#1565c0', fontWeight: '600' },
  list: { padding: LIST_PADDING, paddingTop: 4 },
  sectionHeader: { fontSize: 13, fontWeight: '700', color: '#455a64', marginTop: 12, marginBottom: 6 },
  pageRow: { flexDirection: 'row', gap: PAGE_GAP, marginBottom: PAGE_GAP },
  miniPage: {
    padding: MINI_PADDING,
    backgroundColor: '#fff',
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#cfd8dc',
  },
  miniGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: MINI_GAP },
  miniPocket: { borderRadius: 2 },
  miniEmpty: { backgroundColor: '#f1f3f4' },
  miniNumber: { fontSize: 11, color: '#78909c', textAlign: 'center', marginTop: 2 },
  footer: { padding: 12, paddingBottom: 28, backgroundColor: '#fff' },
  applyBtn: { backgroundColor: '#e3350d', borderRadius: 8, paddingVertical: 14, alignItems: 'center' },
  applyBtnOff: { backgroundColor: '#ef9a9a' },
  applyText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
