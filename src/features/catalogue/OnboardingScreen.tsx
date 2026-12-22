import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { countSyncedSets, markOnboarded, runOnboarding } from '../../db/catalogueSync';
import { db } from '../../db/client';
import { shouldFinishOnboarding, tourGateView, type DownloadState } from '../../lib/onboarding/tourGate';
import { useSyncStore } from '../../state/syncStore';
import { DownloadStrip } from '../onboarding/DownloadStrip';
import { TourPager } from '../onboarding/TourPager';

type Outcome = DownloadState;

/**
 * First launch: the one-time catalogue download (D18). Retry resumes
 * from the sets already downloaded. "Continue" lets a bad set or a lost
 * connection never trap the user: the app opens with what's downloaded
 * and the next app start fetches the rest.
 */
export function OnboardingScreen({ onFinished }: { onFinished: () => void }) {
  const message = useSyncStore((s) => s.message);
  const done = useSyncStore((s) => s.done);
  const total = useSyncStore((s) => s.total);
  const failedCount = useSyncStore((s) => s.failedSetIds.length);
  const [outcome, setOutcome] = useState<Outcome>('running');
  const [connectionLost, setConnectionLost] = useState(false);
  /** Sets already on the device, offered as "Continue with N sets". */
  const [downloaded, setDownloaded] = useState(0);
  const [tourOpen, setTourOpen] = useState(true);
  const started = useRef(false);
  const finished = useRef(false);

  const start = useCallback(() => {
    setOutcome('running');
    const settle = (next: Outcome) =>
      void countSyncedSets(db)
        .then(setDownloaded)
        .finally(() => setOutcome(next));
    runOnboarding(db)
      .then(({ failedSetIds, connectionLost: lost }) => {
        if (failedSetIds.length === 0) {
          // Finishing happens in the effect below, once the tour is also closed.
          setOutcome('succeeded');
          return;
        }
        setConnectionLost(lost);
        settle('partial');
      })
      .catch(() => settle('error'));
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start();
  }, [start]);

  // The tour is already closed when Retry is visible; closing it here keeps it from reopening
  // if a retry is ever started while it is open.
  const retry = useCallback(() => {
    setTourOpen(false);
    start();
  }, [start]);

  // One place decides when onboarding ends; the ref keeps it to a single onFinished call.
  useEffect(() => {
    if (finished.current || !shouldFinishOnboarding(tourOpen, outcome)) return;
    finished.current = true;
    onFinished();
  }, [tourOpen, outcome, onFinished]);

  const continueAnyway = useCallback(() => {
    void markOnboarded(db).then(onFinished);
  }, [onFinished]);

  const progress = total > 0 ? Math.min(1, done / total) : 0;
  const gate = tourGateView(tourOpen, outcome);

  if (gate.show === 'tour') {
    return (
      <TourPager
        onClose={() => setTourOpen(false)}
        footer={
          <DownloadStrip
            state={gate.strip}
            progress={progress}
            message={message}
            onFix={() => setTourOpen(false)}
          />
        }
      />
    );
  }

  // The tour has just closed after a successful download: onboarding is about to finish, so
  // render a blank screen rather than flashing the "Card catalogue" title for a frame.
  if (outcome === 'succeeded') return <View style={styles.screen} />;

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Card catalogue</Text>
      {outcome === 'running' && (
        <>
          <ActivityIndicator />
          <Text style={styles.message}>{message ?? 'Downloading one-time card database…'}</Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <Text style={styles.hint}>One-time download, about 7 MB.</Text>
        </>
      )}
      {outcome === 'error' && (
        <>
          <Text style={styles.message}>
            Couldn&apos;t download the card catalogue. Check your connection.
          </Text>
          <Pressable style={styles.button} onPress={retry}>
            <Text style={styles.buttonText}>Retry</Text>
          </Pressable>
          {downloaded > 0 && (
            <>
              <Pressable style={styles.secondary} onPress={continueAnyway}>
                <Text style={styles.secondaryText}>Continue with {downloaded} sets</Text>
              </Pressable>
              <Text style={styles.hint}>The rest download next time the app starts online.</Text>
            </>
          )}
        </>
      )}
      {outcome === 'partial' && (
        <>
          <Text style={styles.message}>
            {connectionLost
              ? `Connection lost. ${failedCount} sets still to download.`
              : `${failedCount} sets couldn't download`}
          </Text>
          <Pressable style={styles.button} onPress={retry}>
            <Text style={styles.buttonText}>Retry</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={continueAnyway}>
            <Text style={styles.secondaryText}>
              {downloaded > 0 ? `Continue with ${downloaded} sets` : 'Continue anyway'}
            </Text>
          </Pressable>
          <Text style={styles.hint}>They&apos;ll retry next time the app starts.</Text>
        </>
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
    gap: 14,
    padding: 32,
  },
  title: { fontSize: 22, fontWeight: '700' },
  message: { fontSize: 15, textAlign: 'center', color: '#333' },
  hint: { fontSize: 13, color: '#999', textAlign: 'center' },
  track: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    backgroundColor: '#eceff1',
    overflow: 'hidden',
  },
  bar: { height: 8, backgroundColor: '#e3350d' },
  button: {
    backgroundColor: '#e3350d',
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 8,
  },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  secondary: { paddingHorizontal: 20, paddingVertical: 10 },
  secondaryText: { color: '#e3350d', fontWeight: '600', fontSize: 15 },
});
