import { create } from 'zustand';

/** Background colour work: for the status line, and so a preview can refresh as readings land. */
interface ColourState {
  running: boolean;
  pending: number;
  /** Bumped after each batch that saved at least one reading. */
  readingsVersion: number;
}

export const useColourStore = create<ColourState>(() => ({
  running: false,
  pending: 0,
  readingsVersion: 0,
}));
