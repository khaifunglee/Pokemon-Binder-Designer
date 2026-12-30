import {
  createPriceRefreshRunner,
  type InFlightPriceIds,
  type PriceBatchResult,
  type PriceRefreshRunnerDeps,
} from '../refreshRunner';

/** A refresh whose batches resolve only when the test says so. */
function controlledRefresh() {
  const calls: string[][] = [];
  const pending: {
    ids: string[];
    resolve: (r: PriceBatchResult) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const refresh = (ids: string[]) =>
    new Promise<PriceBatchResult>((resolve, reject) => {
      calls.push(ids);
      pending.push({ ids, resolve, reject });
    });
  /** Settle the oldest unsettled batch as fully fetched. */
  const finishNext = (result?: PriceBatchResult) => {
    const next = pending.shift();
    if (!next) throw new Error('no batch in flight');
    next.resolve(result ?? { fetched: next.ids.length, failed: 0 });
  };
  const failNext = (e: unknown = new Error('boom')) => {
    const next = pending.shift();
    if (!next) throw new Error('no batch in flight');
    next.reject(e);
  };
  return { calls, refresh, finishNext, failNext };
}

const IDLE_STATE = { running: false, done: 0, total: 0, failed: false };

/** A selectStale that resolves only when the test says so. */
function controlledSelect() {
  let resolve: (ids: string[]) => void = () => {};
  let reject: (e: unknown) => void = () => {};
  const selectStale = () =>
    new Promise<string[]>((res, rej) => {
      resolve = res;
      reject = rej;
    });
  return {
    selectStale,
    resolve: (ids: string[]) => resolve(ids),
    reject: (e: unknown) => reject(e),
  };
}

/** Let queued promise callbacks run. */
async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function makeRunner(overrides: Partial<PriceRefreshRunnerDeps> = {}) {
  let now = 0;
  const reload = jest.fn();
  const fake = controlledRefresh();
  const runner = createPriceRefreshRunner({
    refresh: fake.refresh,
    reload,
    batchSize: 2,
    coalesceMs: 2000,
    clock: () => now,
    ...overrides,
  });
  return { runner, reload, fake, advance: (ms: number) => (now += ms) };
}

describe('createPriceRefreshRunner', () => {
  it('fetches ids in batches of batchSize, one batch at a time', async () => {
    const { runner, fake } = makeRunner();
    const done = runner.start(['a', 'b', 'c', 'd', 'e']);
    await flush();
    expect(fake.calls).toEqual([['a', 'b']]);
    fake.finishNext();
    await flush();
    fake.finishNext();
    await flush();
    fake.finishNext();
    await done;
    expect(fake.calls).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    expect(runner.state()).toEqual({ running: false, done: 5, total: 5, failed: false });
  });

  it('cancel then start again does not fetch an in-flight batch twice', async () => {
    const { runner, fake } = makeRunner();
    void runner.start(['a', 'b', 'c']);
    await flush();
    expect(fake.calls).toEqual([['a', 'b']]);
    runner.cancel();
    const second = runner.start(['a', 'b', 'c']);
    await flush();
    // a and b are still being fetched by the cancelled run: only c is requested again.
    expect(fake.calls).toEqual([['a', 'b'], ['c']]);
    fake.finishNext();
    fake.finishNext();
    await second;
    expect(fake.calls).toEqual([['a', 'b'], ['c']]);
    expect(runner.state()).toEqual({ running: false, done: 3, total: 3, failed: false });
  });

  it('shares in-flight ids between runners given the same registry', async () => {
    const inFlight: InFlightPriceIds = new Map();
    const fake = controlledRefresh();
    const first = createPriceRefreshRunner({
      refresh: fake.refresh,
      reload: jest.fn(),
      batchSize: 2,
      coalesceMs: 2000,
      inFlight,
    });
    const secondReload = jest.fn();
    const second = createPriceRefreshRunner({
      refresh: fake.refresh,
      reload: secondReload,
      batchSize: 2,
      coalesceMs: 2000,
      inFlight,
    });
    void first.start(['a', 'b']);
    await flush();
    first.cancel();
    const run = second.start(['a', 'b']);
    await flush();
    expect(fake.calls).toEqual([['a', 'b']]);
    // The second screen reloads only after the shared batch has been written.
    expect(secondReload).not.toHaveBeenCalled();
    fake.finishNext();
    await run;
    expect(secondReload).toHaveBeenCalledTimes(1);
    expect(inFlight.size).toBe(0);
  });

  it.each([
    ['mostly failed', (fake: ReturnType<typeof controlledRefresh>) => fake.finishNext({ fetched: 0, failed: 2 })],
    ['threw', (fake: ReturnType<typeof controlledRefresh>) => fake.failNext()],
  ])('reports failure when the batch it waited on for another run %s', async (_case, settle) => {
    const { runner, fake } = makeRunner();
    void runner.start(['a', 'b']);
    await flush();
    runner.cancel();
    const second = runner.start(['a', 'b']);
    await flush();
    settle(fake);
    await second;
    expect(runner.state()).toEqual({ running: false, done: 2, total: 2, failed: true });
  });

  it('reloads are coalesced to at most one per coalesceMs', async () => {
    const { runner, reload, fake, advance } = makeRunner();
    const done = runner.start(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    await flush();
    fake.finishNext();
    await flush();
    expect(reload).toHaveBeenCalledTimes(1); // leading edge
    advance(500);
    fake.finishNext();
    await flush();
    advance(500);
    fake.finishNext();
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
    advance(1000);
    fake.finishNext();
    await done;
    // The 2s window passed (one reload), then the final reload.
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it('reloads once more after the last batch even inside the coalesce window', async () => {
    const { runner, reload, fake } = makeRunner();
    const done = runner.start(['a', 'b', 'c']);
    await flush();
    fake.finishNext();
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
    fake.finishNext();
    await done;
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('waits for the final reload before reporting the run as finished', async () => {
    let releaseReload = () => {};
    const reload = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseReload = resolve;
        }),
    );
    const { runner, fake } = makeRunner({ reload, coalesceMs: 60_000 });
    const done = runner.start(['a']);
    await flush();
    fake.finishNext();
    await flush();
    expect(runner.state().running).toBe(true);
    releaseReload();
    await flush();
    releaseReload();
    await done;
    expect(runner.state().running).toBe(false);
  });

  it('a throwing batch sets failed, stops the run and still reloads', async () => {
    const onError = jest.fn();
    const { runner, reload, fake } = makeRunner({ onError });
    const done = runner.start(['a', 'b', 'c']);
    await flush();
    fake.failNext();
    await done;
    expect(fake.calls).toEqual([['a', 'b']]);
    expect(runner.state()).toMatchObject({ running: false, failed: true });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('stops after two batches in a row with at least half their ids failed', async () => {
    const { runner, fake } = makeRunner();
    const done = runner.start(['a', 'b', 'c', 'd', 'e', 'f']);
    await flush();
    fake.finishNext({ fetched: 1, failed: 1 });
    await flush();
    fake.finishNext({ fetched: 0, failed: 2 });
    await done;
    expect(fake.calls).toHaveLength(2);
    expect(runner.state().failed).toBe(true);
  });

  it('a single failed batch in the middle does not set failed', async () => {
    const { runner, fake } = makeRunner();
    const done = runner.start(['a', 'b', 'c', 'd']);
    await flush();
    fake.finishNext({ fetched: 0, failed: 2 });
    await flush();
    fake.finishNext();
    await done;
    expect(runner.state().failed).toBe(false);
  });

  it('a failed last batch sets failed (offline single-batch run)', async () => {
    const { runner, fake } = makeRunner();
    const done = runner.start(['a']);
    await flush();
    fake.finishNext({ fetched: 0, failed: 1 });
    await done;
    expect(runner.state().failed).toBe(true);
  });

  it('cancel stops further batches, reloads and state updates', async () => {
    const onChange = jest.fn();
    const onError = jest.fn();
    const { runner, reload, fake } = makeRunner({ onChange, onError });
    const done = runner.start(['a', 'b', 'c']);
    await flush();
    onChange.mockClear();
    runner.cancel();
    fake.finishNext();
    await done;
    expect(fake.calls).toEqual([['a', 'b']]);
    expect(reload).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(runner.state()).toEqual(IDLE_STATE);
  });

  it('a rejecting mid-run reload goes to onError and the run continues', async () => {
    const err = new Error('db busy');
    const onError = jest.fn();
    const reload = jest.fn().mockRejectedValueOnce(err).mockResolvedValue(undefined);
    const { runner, fake } = makeRunner({ reload, onError });
    const done = runner.start(['a', 'b', 'c']);
    await flush();
    fake.finishNext();
    await flush();
    fake.finishNext();
    await done;
    expect(onError).toHaveBeenCalledWith(err);
    expect(fake.calls).toEqual([['a', 'b'], ['c']]);
    expect(runner.state().running).toBe(false);
  });

  it('a mid-run reload that throws synchronously goes to onError', async () => {
    const err = new Error('sync');
    const onError = jest.fn();
    const reload = jest
      .fn()
      .mockImplementationOnce(() => {
        throw err;
      })
      .mockResolvedValue(undefined);
    const { runner, fake } = makeRunner({ reload, onError });
    const done = runner.start(['a', 'b', 'c']);
    await flush();
    fake.finishNext();
    await flush();
    fake.finishNext();
    await done;
    expect(onError).toHaveBeenCalledWith(err);
    expect(fake.calls).toEqual([['a', 'b'], ['c']]);
    expect(runner.state().running).toBe(false);
  });

  it('cancel resets state() to idle', async () => {
    const { runner, fake } = makeRunner();
    void runner.start(['a', 'b', 'c']);
    await flush();
    fake.finishNext();
    await flush();
    runner.cancel();
    expect(runner.state()).toEqual({ running: false, done: 0, total: 0, failed: false });
  });

  it('fetches only the ids selectStale returns and skips the final reload when none are stale', async () => {
    const { runner, reload, fake } = makeRunner({ selectStale: async () => [] });
    await runner.start(['a', 'b']);
    expect(fake.calls).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(runner.state()).toEqual({ running: false, done: 0, total: 0, failed: false });
  });

  it('a throwing selectStale sets failed and still reloads', async () => {
    const { runner, reload } = makeRunner({
      selectStale: async () => {
        throw new Error('db');
      },
      onError: jest.fn(),
    });
    await runner.start(['a']);
    expect(runner.state().failed).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing for an empty id list', async () => {
    const onChange = jest.fn();
    const { runner, reload } = makeRunner({ onChange });
    await runner.start([]);
    expect(onChange).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reports progress after each batch', async () => {
    const onChange = jest.fn();
    const { runner, fake } = makeRunner({ onChange });
    const done = runner.start(['a', 'b', 'c']);
    await flush();
    expect(onChange).toHaveBeenLastCalledWith({ running: true, done: 0, total: 3, failed: false });
    fake.finishNext();
    await flush();
    expect(onChange).toHaveBeenLastCalledWith({ running: true, done: 2, total: 3, failed: false });
    fake.finishNext();
    await done;
    expect(onChange).toHaveBeenLastCalledWith({ running: false, done: 3, total: 3, failed: false });
  });
});

describe('leaving the screen mid-refresh', () => {
  it.each([
    ['answers', (select: ReturnType<typeof controlledSelect>) => select.resolve(['a', 'b'])],
    ['fails', (select: ReturnType<typeof controlledSelect>) => select.reject(new Error('db'))],
  ])('cancel while cards are being chosen, then selectStale %s: nothing follows', async (_case, settle) => {
    const select = controlledSelect();
    const onChange = jest.fn();
    const onError = jest.fn();
    const { runner, reload, fake } = makeRunner({ selectStale: select.selectStale, onChange, onError });
    const done = runner.start(['a', 'b']);
    await flush();
    onChange.mockClear();

    runner.cancel();
    settle(select);
    await done;

    expect(fake.calls).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(runner.state()).toEqual(IDLE_STATE);
  });

  it.each([
    ['throws', (fake: ReturnType<typeof controlledRefresh>) => fake.failNext()],
    ['mostly fails', (fake: ReturnType<typeof controlledRefresh>) => fake.finishNext({ fetched: 0, failed: 2 })],
  ])('a batch that %s after cancel is not reported', async (_case, settle) => {
    const onChange = jest.fn();
    const onError = jest.fn();
    const { runner, reload, fake } = makeRunner({ onChange, onError });
    const done = runner.start(['a', 'b', 'c']);
    await flush();
    onChange.mockClear();

    runner.cancel();
    settle(fake);
    await done;

    expect(fake.calls).toEqual([['a', 'b']]);
    expect(reload).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(runner.state()).toEqual(IDLE_STATE);
  });

  it.each([
    ['succeeds', (fake: ReturnType<typeof controlledRefresh>) => fake.finishNext()],
    ['fails', (fake: ReturnType<typeof controlledRefresh>) => fake.failNext()],
  ])('cancel while waiting on another run, which then %s: nothing follows', async (_case, settle) => {
    const inFlight: InFlightPriceIds = new Map();
    const other = makeRunner({ inFlight });
    const onChange = jest.fn();
    const onError = jest.fn();
    const waiting = makeRunner({ inFlight, onChange, onError });
    const otherDone = other.runner.start(['a', 'b']);
    await flush();
    const done = waiting.runner.start(['a', 'b']);
    await flush();
    onChange.mockClear();

    waiting.runner.cancel();
    settle(other.fake);
    await Promise.all([otherDone, done]);

    expect(waiting.fake.calls).toEqual([]);
    expect(waiting.reload).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(waiting.runner.state()).toEqual(IDLE_STATE);
  });

  it.each([
    ['succeeds', (fake: ReturnType<typeof controlledRefresh>) => fake.finishNext()],
    ['fails', (fake: ReturnType<typeof controlledRefresh>) => fake.failNext()],
  ])('ids of a cancelled batch that %s can be fetched by a new runner', async (_case, settle) => {
    const inFlight: InFlightPriceIds = new Map();
    const left = makeRunner({ inFlight });
    const leftDone = left.runner.start(['a', 'b']);
    await flush();
    left.runner.cancel();
    settle(left.fake);
    await leftDone;

    const reopened = makeRunner({ inFlight });
    const done = reopened.runner.start(['a', 'b']);
    await flush();
    expect(reopened.fake.calls).toEqual([['a', 'b']]);
    reopened.fake.finishNext();
    await done;
  });

  it('a new start() replaces the old run, even when the old batch then fails', async () => {
    const onChange = jest.fn();
    const onError = jest.fn();
    const { runner, fake } = makeRunner({ onChange, onError });
    const first = runner.start(['a', 'b', 'c', 'd']);
    await flush();
    const second = runner.start(['x', 'y']);
    await flush();
    onChange.mockClear();

    fake.failNext();
    await first;
    expect(onChange).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(runner.state()).toEqual({ running: true, done: 0, total: 2, failed: false });

    fake.finishNext();
    await second;
    expect(fake.calls).toEqual([['a', 'b'], ['x', 'y']]);
    expect(runner.state()).toEqual({ running: false, done: 2, total: 2, failed: false });
  });

  it('a new start() while the old run is still choosing cards means the old cards are never fetched', async () => {
    const selects: ReturnType<typeof controlledSelect>[] = [];
    const { runner, fake } = makeRunner({
      selectStale: () => {
        const select = controlledSelect();
        const chosen = select.selectStale();
        selects.push(select);
        return chosen;
      },
    });
    const first = runner.start(['a']);
    const second = runner.start(['x']);
    selects[1]!.resolve(['x']);
    selects[0]!.resolve(['a']);
    await flush();
    expect(fake.calls).toEqual([['x']]);
    fake.finishNext();
    await Promise.all([first, second]);
  });
});
