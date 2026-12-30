import type { SortStrategy } from '../db/schema';
import type { AppliedMove } from '../lib/binder/pageMoves';

/** Card moves to animate on one page after a re-sort; `page` is the 0-based page index. */
export type AppliedMoves = { page: number; moves: AppliedMove[] };

export type RootStackParamList = {
  BinderList: undefined;
  /**
   * restoreOrder (template binders): show the put-in list, then go on to Restore order.
   * appliedMoves (collection binders and flexible templates): set by an applied re-sort; played once, then cleared.
   */
  Binder: { binderId: string; restoreOrder?: true; appliedMoves?: AppliedMoves };
  /** Card picker step 1: choose a set (or search by name). */
  PickerSets: { binderId: string; slotId: string } | { binderId: string; addExtra: true };
  /** Card picker step 2: choose a card from the set. */
  PickerCards:
    | { binderId: string; slotId: string; setId: string }
    | { binderId: string; addExtra: true; setId: string };
  /** App preferences, with a link to Backups. */
  Settings: undefined;
  /** Local backups: back up, export, restore. */
  Backups: undefined;
  /** Unofficial notice, data credits, privacy policy and support links. */
  About: undefined;
  /** The onboarding tour, replayed from Settings. */
  Tour: undefined;
  /** Collection checklists: pick a set, then tick owned cards. */
  ChecklistSets: undefined;
  Checklist: { setId: string };
  /** CSV import targeting a binder; without a binderId it only marks cards owned. */
  Import: { binderId?: string } | undefined;
  /** Template binders: completion, missing list, cost-to-complete. Collection binders: owned card list. */
  BinderStats: { binderId: string };
  /** Template binder creation: kind of scope, scope picker, name and layout. */
  CreateTemplate: undefined;
  /** Optional setup after creation: tick cards already owned. */
  TemplateSetup: { binderId: string };
  /** Pokédex template: one species' cards, owned ticks and the chase-card star. */
  SpeciesCards: { binderId: string; slotId: string };
  /** Mirror mode: pocket-by-pocket capture of a physical binder. */
  MirrorCapture: { binderId: string };
  /** Re-sort preview for a collection binder; Apply returns to the binder at returnPage (0-based). */
  OrganizePreview: { binderId: string; strategy: Exclude<SortStrategy, 'custom'>; returnPage: number };
  /** Physical re-sort: checkable move list for a strategy. */
  ResortMoves:
    | { binderId: string; strategy: Exclude<SortStrategy, 'custom'> }
    | { binderId: string; template: true };
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
