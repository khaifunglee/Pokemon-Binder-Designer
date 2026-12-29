import { usePreventRemove } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { eq } from 'drizzle-orm';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isFlexibleTemplateBinder } from '../../db/binderGuards';
import { db } from '../../db/client';
import { binders } from '../../db/schema';
import { computeMovePlan } from '../../db/movePlan';
import type { OrganizeMovePlan, TemplateMovePlan } from '../../db/movePlan';
import { applyOrganizePlan, autoOrganize } from '../../db/organize';
import { applyTemplateRestore, computeTemplateRestorePlan } from '../../db/templateService';
import { bottomSpacing } from '../../lib/bottomSpacing';
import { errorSummary } from '../../lib/errorSummary';
import { failureMessage } from '../../lib/failureMessage';
import { shouldConfirmLeave } from '../../lib/binder/moveListExit';
import { describeInstruction } from '../../lib/binder/moveText';
import type { InstructionText } from '../../lib/binder/moveText';
import type { RootStackParamList } from '../../navigation/types';
import { requestColourWork } from '../colour/colourQueue';
import { strategyLabel } from './strategyLabels';

type Props = NativeStackScreenProps<RootStackParamList, 'ResortMoves'>;

const COMMIT_MARGIN = 14;

interface StepVM extends InstructionText {
  key: string;
}

/**
 * The physical re-sort checklist: follow the steps at your real binder,
 * tick them off, then commit so the app matches what you just did.
 */
export function MoveListScreen({ route, navigation }: Props) {
  const { binderId } = route.params;
  const insets = useSafeAreaInsets();
  const strategy = 'strategy' in route.params ? route.params.strategy : null;
  // Each plan carries what Done needs to apply exactly it: the organize plan snapshot for a
  // strategy, the pockets' fingerprint for template restore.
  const [plan, setPlan] = useState<TemplateMovePlan | OrganizeMovePlan | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [committing, setCommitting] = useState(false);
  // Read once: a binder's kind and scope never change while its move list is open.
  const [flexibleTemplate] = useState(() => {
    const [binder] = db
      .select({ kind: binders.kind, templateScope: binders.templateScope })
      .from(binders)
      .where(eq(binders.id, binderId))
      .all();
    return binder ? isFlexibleTemplateBinder(binder) : false;
  });

  // A ref, not state: it must be seen by the goBack that follows in the same tick.
  const updatedRef = useRef(false);
  // Covers the header button and the iOS back swipe.
  usePreventRemove(checked.size > 0, ({ data }) => {
    const leave = () => navigation.dispatch(data.action);
    if (!shouldConfirmLeave(checked.size, updatedRef.current)) {
      leave();
      return;
    }
    Alert.alert(
      'Leave the move list?',
      'Your ticked steps will be lost and the app binder will not be updated.',
      [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ],
    );
  });

  /** The app binder now matches the real one, so nothing is lost by closing. */
  const closeAfterUpdate = () => {
    updatedRef.current = true;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    navigation.goBack();
  };

  useEffect(() => {
    // Cards without a colour reading go under "Not sorted yet"; start working them out so the
    // note below is true. Not cancelled on leave, like the Colour preview.
    if (strategy === 'colour-gradient') requestColourWork(db, binderId);
  }, [binderId, strategy]);

  useEffect(() => {
    navigation.setOptions({
      title:
        strategy === null
          ? 'Restore order'
          : `Re-sort: ${strategyLabel(strategy, flexibleTemplate)}`,
    });
    const planPromise =
      strategy === null
        ? computeTemplateRestorePlan(db, binderId)
        : computeMovePlan(db, binderId, strategy);
    planPromise.then(setPlan).catch((e) => {
      console.warn('[moves] plan failed', errorSummary(e));
      Alert.alert('Could not work out the moves', failureMessage(e, 'Please try again.'), [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    });
  }, [binderId, strategy, navigation, flexibleTemplate]);

  const steps = useMemo<StepVM[]>(() => {
    if (!plan) return [];
    const out: StepVM[] = [];
    if (plan.pagesToAdd > 0) {
      out.push({
        key: 'add-pages',
        title: `Add ${plan.pagesToAdd} empty page${plan.pagesToAdd === 1 ? '' : 's'} to the back of your binder`,
      });
    }
    plan.instructions.forEach((instruction, i) => {
      out.push({
        key: `step-${i}`,
        ...describeInstruction(instruction, plan.slotsPerPage, (ordinal) =>
          plan.nameByOrdinal.get(ordinal) ?? `the card in ${ordinal + 1}`,
        ),
      });
    });
    return out;
  }, [plan]);

  const finishCommit = (finish: Promise<unknown>, failureTitle: string, failureFallback: string) => {
    void finish
      .then(closeAfterUpdate)
      .catch((e) => {
        console.warn('[movelist] update failed', errorSummary(e));
        setCommitting(false);
        Alert.alert(failureTitle, failureMessage(e, failureFallback));
      });
  };

  /** The binder changed since the list was made; let the user update to a fresh plan or back out. */
  const confirmStale = (updateAnyway: () => Promise<unknown>) => {
    Alert.alert(
      'Binder changed',
      'This binder changed after the move list was made. Your real binder may not match.',
      [
        {
          text: 'Update anyway',
          onPress: () => finishCommit(updateAnyway(), 'Update failed', 'The app binder could not be updated.'),
        },
        { text: 'Cancel', style: 'cancel', onPress: () => setCommitting(false) },
      ],
      { cancelable: true, onDismiss: () => setCommitting(false) },
    );
  };

  const commit = () => {
    if (committing || !plan) return;
    setCommitting(true);
    if (strategy === null) {
      if (!('fingerprint' in plan)) return;
      // Apply the restore the user followed: refused if any pocket changed since it was planned.
      void applyTemplateRestore(db, binderId, plan.fingerprint)
        .then((result) => {
          if (result === 'applied') {
            closeAfterUpdate();
            return;
          }
          confirmStale(async () => {
            const fresh = await computeTemplateRestorePlan(db, binderId);
            // A second change in this short window is reported as a failure rather than re-asked.
            if ((await applyTemplateRestore(db, binderId, fresh.fingerprint)) === 'stale') {
              throw new Error('restore plan went stale while applying');
            }
          });
        })
        .catch((e) => {
          console.warn('[movelist] restore failed', errorSummary(e));
          setCommitting(false);
          Alert.alert('Update failed', failureMessage(e, 'The app binder could not be updated.'));
        });
      return;
    }
    if (!('plan' in plan)) return;
    // Apply the plan the user followed, not a fresh sort: colour readings that arrived meanwhile must not change it.
    let result: ReturnType<typeof applyOrganizePlan>;
    try {
      result = applyOrganizePlan(db, plan.plan);
    } catch (e) {
      console.warn('[movelist] apply failed', errorSummary(e));
      setCommitting(false);
      Alert.alert('Update failed', failureMessage(e, 'The app binder could not be updated.'));
      return;
    }
    if (result.status === 'applied') {
      closeAfterUpdate();
      return;
    }
    confirmStale(() => autoOrganize(db, binderId, strategy));
  };

  if (!plan) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.hint}>Working out the moves…</Text>
      </View>
    );
  }

  if (steps.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.bigCheck}>✓</Text>
        <Text style={styles.hint}>Your binder is already in this order.</Text>
      </View>
    );
  }

  const allDone = checked.size === steps.length;
  const pendingColourCount =
    strategy === 'colour-gradient' && 'plan' in plan ? plan.plan.pendingColourCount : 0;

  return (
    <View style={styles.container}>
      <Text style={styles.summary}>
        {plan.movingCount} card{plan.movingCount === 1 ? '' : 's'} move in{' '}
        {steps.length} step{steps.length === 1 ? '' : 's'} — work top to bottom.
      </Text>
      {pendingColourCount > 0 && (
        <Text style={styles.pendingNote}>
          {pendingColourCount === 1
            ? '1 card is still having its colour worked out and is at the end, under Not sorted yet.'
            : `${pendingColourCount} cards are still having their colour worked out and are at the end, under Not sorted yet.`}
        </Text>
      )}
      <FlatList
        data={steps}
        keyExtractor={(s) => s.key}
        renderItem={({ item, index }) => {
          const done = checked.has(item.key);
          return (
            <Pressable
              style={[styles.step, done && styles.stepDone]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done }}
              onPress={() => {
                setChecked((prev) => {
                  const next = new Set(prev);
                  if (done) next.delete(item.key);
                  else next.add(item.key);
                  return next;
                });
                void Haptics.selectionAsync();
              }}
            >
              <View style={[styles.checkbox, done && styles.checkboxDone]}>
                {done && <Text style={styles.checkmark}>✓</Text>}
              </View>
              <View style={styles.stepText}>
                <Text style={[styles.stepTitle, done && styles.stepTitleDone]}>
                  {index + 1}. {item.title}
                </Text>
                {item.details?.map((line, i) => (
                  <Text key={i} style={[styles.stepDetail, done && styles.stepTitleDone]}>
                    {line}
                  </Text>
                ))}
              </View>
            </Pressable>
          );
        }}
      />
      <Pressable
        style={[
          styles.commitBtn,
          { marginBottom: bottomSpacing(COMMIT_MARGIN, insets.bottom) },
          (!allDone || committing) && styles.commitBtnOff,
        ]}
        disabled={!allDone || committing}
        onPress={commit}
      >
        <Text style={styles.commitText}>
          {allDone ? 'Done — update the app binder' : `${checked.size}/${steps.length} steps done`}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  hint: { color: '#999', textAlign: 'center' },
  bigCheck: { fontSize: 44, color: '#66bb6a' },
  summary: {
    padding: 14,
    fontSize: 13,
    color: '#78909c',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  pendingNote: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13,
    color: '#8a6d00',
    backgroundColor: '#fff8e1',
  },
  step: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f4f4f4',
  },
  stepDone: { backgroundColor: '#f1f8e9' },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#cfd8dc',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxDone: { borderColor: '#66bb6a', backgroundColor: '#66bb6a' },
  checkmark: { color: '#fff', fontSize: 13, fontWeight: '700' },
  stepText: { flex: 1, gap: 3 },
  stepTitle: { fontSize: 14, fontWeight: '500', color: '#333' },
  stepTitleDone: { color: '#9ccc9c' },
  stepDetail: { fontSize: 12.5, color: '#888', lineHeight: 17 },
  commitBtn: {
    marginTop: COMMIT_MARGIN,
    marginHorizontal: COMMIT_MARGIN,
    backgroundColor: '#e3350d',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  commitBtnOff: { backgroundColor: '#cfd8dc' },
  commitText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
