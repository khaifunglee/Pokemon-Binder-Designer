import { TapBursts, nextOwnedState, nextSparesState } from '../tapBursts';

type State = { spares: boolean } | null;

/** A write the test resolves or rejects by hand, to hold it "in flight". */
function deferredWrites() {
  const calls: { key: string; state: State; resolve: () => void; reject: (e: Error) => void }[] = [];
  const write = (key: string, state: State) =>
    new Promise<void>((resolve, reject) => {
      calls.push({ key, state, resolve, reject });
    });
  return { calls, write };
}

function setup(write: (key: string, state: State) => Promise<void>) {
  const failed: string[] = [];
  const settled: string[] = [];
  const bursts = new TapBursts<State>({
    settleMs: 300,
    onWriteFailed: (key) => failed.push(key),
    onWriteSettled: (key) => settled.push(key),
  });
  const tap = (key: string, state: State) => bursts.tap(key, state, (s) => write(key, s));
  return { bursts, tap, failed, settled };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('TapBursts', () => {
  it('writes a burst once, with its final state, after the row goes quiet', async () => {
    const writes: [string, State][] = [];
    const { bursts, tap, settled } = setup(async (key, state) => {
      writes.push([key, state]);
    });
    tap('k', { spares: true });
    tap('k', { spares: false });
    tap('k', { spares: true });
    expect(bursts.latest('k')).toEqual({ spares: true });
    expect(bursts.pending.get('k')).toBe(1);

    await jest.advanceTimersByTimeAsync(299);
    expect(writes).toEqual([]);
    await jest.advanceTimersByTimeAsync(1);
    expect(writes).toEqual([['k', { spares: true }]]);
    expect(bursts.pending.has('k')).toBe(false);
    expect(bursts.latest('k')).toBeUndefined();
    expect(settled).toEqual(['k']);
  });

  it('each tap restarts the quiet period', async () => {
    const writes: State[] = [];
    const { tap } = setup(async (_key, state) => {
      writes.push(state);
    });
    tap('k', null);
    await jest.advanceTimersByTimeAsync(200);
    tap('k', { spares: false });
    await jest.advanceTimersByTimeAsync(200);
    expect(writes).toEqual([]);
    await jest.advanceTimersByTimeAsync(100);
    expect(writes).toEqual([{ spares: false }]);
  });

  it('keeps the row pending while a new burst starts during the previous write', async () => {
    const { calls, write } = deferredWrites();
    const { bursts, tap, failed } = setup(write);
    tap('k', { spares: true });
    await jest.advanceTimersByTimeAsync(300);
    expect(calls).toHaveLength(1); // first write in flight
    tap('k', null);
    expect(bursts.pending.get('k')).toBe(2);

    // The first write fails while the second burst waits: the row must not
    // be reset, because the newer burst will settle it.
    calls[0].reject(new Error('boom'));
    await jest.advanceTimersByTimeAsync(0);
    expect(failed).toEqual([]);
    expect(bursts.pending.get('k')).toBe(1);

    await jest.advanceTimersByTimeAsync(300);
    expect(calls[1].state).toBeNull();
    calls[1].resolve();
    await jest.advanceTimersByTimeAsync(0);
    expect(bursts.pending.has('k')).toBe(false);
  });

  it('reports a failed write when nothing newer is pending for the row', async () => {
    const { calls, write } = deferredWrites();
    const { bursts, tap, failed, settled } = setup(write);
    tap('k', { spares: false });
    await jest.advanceTimersByTimeAsync(300);
    calls[0].reject(new Error('boom'));
    await jest.advanceTimersByTimeAsync(0);
    expect(failed).toEqual(['k']);
    expect(settled).toEqual(['k']);
    expect(bursts.pending.has('k')).toBe(false);
  });

  it('runs writes one at a time across rows', async () => {
    const { calls, write } = deferredWrites();
    const { tap } = setup(write);
    tap('a', { spares: false });
    tap('b', { spares: false });
    await jest.advanceTimersByTimeAsync(300);
    expect(calls.map((c) => c.key)).toEqual(['a']);
    calls[0].resolve();
    await jest.advanceTimersByTimeAsync(0);
    expect(calls.map((c) => c.key)).toEqual(['a', 'b']);
  });

  it('flushAll writes every waiting row at once (leaving the screen)', async () => {
    const writes: [string, State][] = [];
    const { bursts, tap } = setup(async (key, state) => {
      writes.push([key, state]);
    });
    tap('a', { spares: true });
    tap('b', null);
    bursts.flushAll();
    await jest.advanceTimersByTimeAsync(0);
    expect(writes).toEqual([
      ['a', { spares: true }],
      ['b', null],
    ]);
    // The cancelled timers must not write again.
    await jest.advanceTimersByTimeAsync(1000);
    expect(writes).toHaveLength(2);
  });
});

describe('next state rules', () => {
  it('a row tap owns an unowned print without spares, and un-owns an owned one', () => {
    expect(nextOwnedState(null)).toEqual({ spares: false });
    expect(nextOwnedState({ spares: true })).toBeNull();
  });

  it('un-own then re-own in one burst ends with spares off', () => {
    expect(nextOwnedState(nextOwnedState({ spares: true }))).toEqual({ spares: false });
  });

  it('the spares chip flips spares, and does nothing for an unowned print', () => {
    expect(nextSparesState({ spares: false })).toEqual({ spares: true });
    expect(nextSparesState({ spares: true })).toEqual({ spares: false });
    expect(nextSparesState(null)).toBeUndefined();
  });
});
