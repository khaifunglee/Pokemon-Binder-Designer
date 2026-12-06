import { eq, sql } from 'drizzle-orm';

import { parseBoolSetting } from '../lib/settings';
import type { Db } from './client';
import { appSettings } from './schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Keys for catalogue sync bookkeeping (values are ISO timestamps). */
export const CATALOGUE_ONBOARDED_KEY = 'catalogueOnboardedAt';
export const CATALOGUE_RECHECKED_KEY = 'catalogueRecheckedAt';

export async function getSetting(db: Db, key: string): Promise<string | null> {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, key));
  return row?.value ?? null;
}

export async function setSetting(db: Db, key: string, value: string): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: sql`excluded.value` } });
}

/** Boolean setting; an unsaved key reads as its default (on). */
export async function getBoolSetting(db: Db, key: string): Promise<boolean> {
  return parseBoolSetting(await getSetting(db, key));
}

/** For synchronous `db.transaction((tx) => ...)` bodies, where `await` is not allowed. */
export function getBoolSettingSync(tx: Tx, key: string): boolean {
  const [row] = tx
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, key))
    .all();
  return parseBoolSetting(row?.value ?? null);
}
