import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import migrations from '../../drizzle/migrations';
import { CURRENT_SCHEMA_VERSION, MIN_SCHEMA_VERSION } from '../lib/backup/format';
import { repairMessage } from '../lib/backup/repair';
import { shouldBackUpBeforeMigrate } from '../lib/backup/startup';
import { errorSummary } from '../lib/errorSummary';
import { createBackup, hasUserData, pruneBackups, readAppliedSchemaVersion } from './backupService';
import { requestColourWork } from '../features/colour/colourQueue';
import { isOnboarded, runStartupSync, runVariantTopUp } from './catalogueSync';
import { db } from './client';
import { repairStoredData } from './repairService';

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

/**
 * Startup gate: a pre-update backup (when migrations are pending and there is
 * user data), schema migrations, a repair of binder names saved before name
 * cleaning, then either first-launch onboarding (the catalogue download) or a
 * background refresh. After onboarding the UI never waits on the network.
 */
export function useDbReady(): {
  ready: boolean;
  error: Error | null;
  /** null until known; false shows the onboarding screen. */
  onboarded: boolean | null;
  finishOnboarding: () => void;
  /** Set when the pre-update backup failed; migrations have not run. */
  backupError: Error | null;
  retryBackup: () => void;
  continueWithoutBackup: () => void;
} {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [backupError, setBackupError] = useState<Error | null>(null);
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  // Refs, not state: StrictMode's double effect and fast double taps must see
  // the in-flight run immediately, before any re-render.
  const runningRef = useRef(false);
  const mountedRef = useRef(false);

  const runStartup = useCallback(async (skipBackup: boolean) => {
    if (runningRef.current) return;
    runningRef.current = true;
    setBackupError(null);
    try {
      try {
        // Skipping covers the version read too: if that read is what failed,
        // "Continue without backup" must still reach migrate.
        if (!skipBackup) {
          const applied = readAppliedSchemaVersion();
          // hasUserData reads tables a fresh or too-old schema may not have, so it only runs
          // for a version a backup supports.
          const hasData = applied !== null && applied >= MIN_SCHEMA_VERSION && hasUserData();
          if (
            shouldBackUpBeforeMigrate(applied, CURRENT_SCHEMA_VERSION, MIN_SCHEMA_VERSION, hasData)
          ) {
            await createBackup('pre-update');
          }
        }
      } catch (caught) {
        // Stop before migrating: the old schema is still intact, so the user can retry or opt out.
        console.warn('Pre-update backup failed', errorSummary(caught));
        if (mountedRef.current) setBackupError(toError(caught));
        return;
      }

      try {
        await migrate(db, migrations);
      } catch (caught) {
        // The message can hold SQL; the screen shows fixed text and the log the class only.
        console.warn('Database migration failed', errorSummary(caught));
        if (mountedRef.current) setError(toError(caught));
        return;
      }

      // Binder names from before name cleaning would fail every backup's self-check.
      // Repair runs before onboarding and sync; a failure must not block start.
      let repairNotice: string | null = null;
      try {
        repairNotice = repairMessage(repairStoredData(db));
      } catch (caught) {
        console.warn('Data repair at startup failed', errorSummary(caught));
      }

      // Pruning only removes extra files; a failure must never block startup.
      pruneBackups().catch((caught: unknown) => {
        console.warn('Backup pruning at startup failed', errorSummary(caught));
      });
      if (mountedRef.current) {
        setReady(true);
        if (repairNotice) Alert.alert('Data adjusted', repairNotice);
      }
    } finally {
      runningRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void runStartup(false);
    return () => {
      mountedRef.current = false;
    };
  }, [runStartup]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void isOnboarded(db).then((done) => {
      if (cancelled) return;
      setOnboarded(done);
      if (done) {
        void runStartupSync(db).finally(() => requestColourWork(db));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ready]);

  const finishOnboarding = useCallback(() => {
    setOnboarded(true);
    // Onboarding just synced every set; only the variant top-up remains.
    void runVariantTopUp(db);
    requestColourWork(db);
  }, []);

  const retryBackup = useCallback(() => {
    void runStartup(false);
  }, [runStartup]);

  const continueWithoutBackup = useCallback(() => {
    void runStartup(true);
  }, [runStartup]);

  return {
    ready,
    error,
    onboarded,
    finishOnboarding,
    backupError,
    retryBackup,
    continueWithoutBackup,
  };
}
