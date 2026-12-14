/**
 * Runs async tasks strictly one after another, in the order they were queued. Used for
 * ownership writes from quick taps: dropping a tap while a write is in flight loses it, and
 * running writes in parallel could apply them out of order.
 */
export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    // A failed task must not stop the ones queued behind it; its caller still sees the error.
    tail = run.catch(() => undefined);
    return run;
  };
}
