import { eq } from 'drizzle-orm';

import { isEmptyRepairPlan, planRepair } from '../lib/backup/repair';
import type { RepairCounts } from '../lib/backup/repair';
import type { Db } from './client';
import { binders } from './schema';

const NOTHING_REPAIRED: RepairCounts = { namesCleaned: 0 };

/**
 * Startup repair for binder names written before name cleaning existed: they
 * fail the backup self-check, which blocks backup and restore. One synchronous
 * transaction (drizzle's expo-sqlite transactions do not await), so a repair is
 * all-or-nothing. Updated timestamps are left alone: this is not a user edit.
 */
export function repairStoredData(db: Db): RepairCounts {
  return db.transaction((tx) => {
    const binderNames = tx.select({ id: binders.id, name: binders.name }).from(binders).all();

    const plan = planRepair({ binderNames });
    if (isEmptyRepairPlan(plan)) return NOTHING_REPAIRED;

    for (const rename of plan.renames) {
      tx.update(binders).set({ name: rename.name }).where(eq(binders.id, rename.binderId)).run();
    }

    return { namesCleaned: plan.renames.length };
  });
}
