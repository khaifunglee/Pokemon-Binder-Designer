import { batchInstructions, computeMoves } from '../lib/binder/diff';
import type { DiffPocket, Instruction } from '../lib/binder/diff';
import type { Db } from './client';
import { prepareOrganizePlan } from './organize';
import type { OrganizePlan } from './organize';
import type { SortStrategy } from './schema';

export interface MovePlan {
  instructions: Instruction[];
  slotsPerPage: number;
  /** Physical pages the user must add before starting. */
  pagesToAdd: number;
  /** Card name (with stack size) at each pocket's ORIGINAL position. */
  nameByOrdinal: Map<number, string>;
  /** Total pockets that end up moving. */
  movingCount: number;
}

/** Restore order's move list, with the fingerprint "Done" hands back so only this plan is applied. */
export interface TemplateMovePlan extends MovePlan {
  fingerprint: string;
}

/** A collection re-sort's move list, with the plan it follows so "Done" can apply exactly that. */
export interface OrganizeMovePlan extends MovePlan {
  plan: OrganizePlan;
}

/**
 * The physical re-sort plan for a binder: the same organize plan the preview
 * applies, diffed against the current arrangement into batched,
 * human-followable instructions.
 */
export async function computeMovePlan(
  db: Db,
  binderId: string,
  strategy: Exclude<SortStrategy, 'custom'>,
): Promise<OrganizeMovePlan> {
  const { plan, organizeSlots } = prepareOrganizePlan(db, binderId, strategy);

  // Every target ordinal is a usable pocket; ordinals past `current` are on pages the user will add.
  const pockets: DiffPocket[] = plan.target.map((_, ordinal) => ({
    ordinal,
    occupied: ordinal < plan.current.length && plan.current[ordinal] !== null,
  }));

  const targetSources = new Map<number, number>();
  plan.targetSource.forEach((source, ordinal) => {
    if (source !== null) targetSources.set(ordinal, source);
  });

  const nameByOrdinal = new Map<number, string>();
  organizeSlots.forEach((s, ordinal) => {
    if (s.contents === null || s.sortable === null) return;
    nameByOrdinal.set(ordinal, s.sortable.cardName);
  });

  const steps = computeMoves(pockets, targetSources);
  const movingCount = steps.reduce(
    (n, s) => n + (s.kind === 'place' ? 1 : s.ring.length),
    0,
  );

  return {
    instructions: batchInstructions(steps, plan.slotsPerPage),
    slotsPerPage: plan.slotsPerPage,
    pagesToAdd: plan.pagesToAdd,
    nameByOrdinal,
    movingCount,
    plan,
  };
}
