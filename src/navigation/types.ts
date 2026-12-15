import type { SortStrategy } from '../db/schema';

export type RootStackParamList = {
  BinderList: undefined;
  /** restoreOrder (template binders): show the put-in list, then go on to Restore order. */
  Binder: { binderId: string; restoreOrder?: true };
  /** Card picker step 1: choose a set (or search by name). */
  PickerSets: { binderId: string; slotId: string };
  /** Card picker step 2: choose a card from the set. */
  PickerCards: { binderId: string; slotId: string; setId: string };
  /** App preferences, with a link to Backups. */
  Settings: undefined;
  /** Local backups: back up, export, restore. */
  Backups: undefined;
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
