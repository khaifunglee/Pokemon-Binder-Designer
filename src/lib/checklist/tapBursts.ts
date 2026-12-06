import type { OwnedState } from './overrides';

/** A row tap: own an unowned print (without spares), un-own an owned one. */
export function nextOwnedState(current: OwnedState | null): OwnedState | null {
  return current ? null : { spares: false };
}

/** The ">1" chip: flip spares; nothing to flag on an unowned print (undefined). */
export function nextSparesState(current: OwnedState | null): OwnedState | undefined {
  return current ? { spares: !current.spares } : undefined;
}

interface Waiting<S> {
  state: S;
  write: (state: S) => Promise<void>;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Collapses rapid taps on a row into one write of its final state, made
 * `settleMs` after the row's last tap. One write per burst means one database
 * echo, so a stream of intermediate echoes can't flash an old value.
 *
 * `pending` counts, per row, the bursts waiting or being written. A row's
 * optimistic value must stay until that count is 0. Writes run one at a time.
 */
export class TapBursts<S> {
  private readonly waiting = new Map<string, Waiting<S>>();
  private readonly pendingCounts = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly options: {
      settleMs: number;
      /** A write failed and nothing newer is pending for the row: show the database value. */
      onWriteFailed: (key: string, error: unknown) => void;
      /** A row's write finished (or failed); re-check its optimistic value. */
      onWriteSettled: (key: string) => void;
    },
  ) {}

  get pending(): ReadonlyMap<string, number> {
    return this.pendingCounts;
  }

  /** The latest tapped state of a row whose burst hasn't been written yet. */
  latest(key: string): S | undefined {
    return this.waiting.get(key)?.state;
  }

  /** Records a tap's resulting state and (re)starts the row's quiet period. */
  tap(key: string, state: S, write: (state: S) => Promise<void>): void {
    const existing = this.waiting.get(key);
    if (existing) {
      clearTimeout(existing.timer);
    } else {
      this.pendingCounts.set(key, (this.pendingCounts.get(key) ?? 0) + 1);
    }
    const timer = setTimeout(() => this.flush(key), this.options.settleMs);
    this.waiting.set(key, { state, write, timer });
  }

  /** Writes every waiting row now, e.g. when the screen closes. */
  flushAll(): void {
    for (const key of [...this.waiting.keys()]) this.flush(key);
  }

  private flush(key: string): void {
    const entry = this.waiting.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.waiting.delete(key);
    this.queue = this.queue
      .then(() => entry.write(entry.state))
      .catch((error: unknown) => {
        // A newer burst for this row is pending: it will settle the row, and
        // resetting now would flash the database value. The count still
        // includes this write until the `finally` below runs.
        if ((this.pendingCounts.get(key) ?? 0) > 1) return;
        this.options.onWriteFailed(key, error);
      })
      .finally(() => {
        const left = (this.pendingCounts.get(key) ?? 1) - 1;
        if (left > 0) this.pendingCounts.set(key, left);
        else this.pendingCounts.delete(key);
        this.options.onWriteSettled(key);
      });
  }
}
