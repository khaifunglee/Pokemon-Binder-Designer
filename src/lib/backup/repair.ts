import { repairBinderName } from '../binder/names';

/**
 * One-off repair of binder names written before name cleaning existed. Such
 * names fail the backup self-check, which would block every backup and restore.
 */

export interface RepairInput {
  binderNames: { id: string; name: string }[];
}

export interface RepairPlan {
  renames: { binderId: string; name: string }[];
}

export interface RepairCounts {
  namesCleaned: number;
}

export function planRepair(input: RepairInput): RepairPlan {
  const plan: RepairPlan = { renames: [] };
  for (const binder of input.binderNames) {
    const repaired = repairBinderName(binder.name);
    if (repaired !== null) plan.renames.push({ binderId: binder.id, name: repaired });
  }
  return plan;
}

export function isEmptyRepairPlan(plan: RepairPlan): boolean {
  return plan.renames.length === 0;
}

/** Alert text after a startup repair, or null when nothing changed. */
export function repairMessage(counts: RepairCounts): string | null {
  const { namesCleaned } = counts;
  if (namesCleaned === 0) return null;
  const part =
    namesCleaned === 1
      ? '1 binder name had hidden characters removed'
      : `${namesCleaned} binder names had hidden characters removed`;
  return `Some data was adjusted to fit the app's limits: ${part}.`;
}
