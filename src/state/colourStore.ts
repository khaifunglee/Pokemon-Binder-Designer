import { create } from 'zustand';

/** Background colour work: for the status line, and so a preview can refresh as readings land. */
interface ColourState {
  running: boolean;
  pending: number;
  /** Bumped after each batch that saved at least one reading. */
  readingsVersion: number;
  /** The binder the queue is working on; `pending` counts only its cards. */
  targetBinderId: string | null;
}

/** Cards still being worked out for this binder; 0 unless the queue is running for it. */
export function pendingForBinder(state: ColourState, binderId: string): number {
  return state.running && state.targetBinderId === binderId ? state.pending : 0;
}

export const useColourStore = create<ColourState>(() => ({
  running: false,
  pending: 0,
  readingsVersion: 0,
  targetBinderId: null,
}));
