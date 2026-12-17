/**
 * Turns a burst of requests into one run. SQLite reports one change event per row, so a
 * re-sort that rewrites 3,000 pockets would otherwise re-run a screen's query 3,000 times
 * on the JS thread. Trailing wait: the run happens once requests go quiet for `waitMs`,
 * and no later than `maxWaitMs` after the first request, so a steady stream still
 * refreshes. Pure: no React imports.
 */
export interface CoalescerOptions {
  waitMs: number;
  maxWaitMs: number;
}

export interface Coalescer {
  request(): void;
  cancel(): void;
}

export function createCoalescer(run: () => void, options: CoalescerOptions): Coalescer {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstRequestAt: number | null = null;

  const fire = () => {
    timer = null;
    firstRequestAt = null;
    // Cleared before running, so a request made during the run schedules exactly one more.
    run();
  };

  return {
    request() {
      const now = Date.now();
      if (firstRequestAt === null) firstRequestAt = now;
      if (timer !== null) clearTimeout(timer);
      const untilMax = firstRequestAt + options.maxWaitMs - now;
      timer = setTimeout(fire, Math.max(0, Math.min(options.waitMs, untilMax)));
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      firstRequestAt = null;
    },
  };
}
