import { createCoalescer } from '../coalesce';

describe('createCoalescer', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('runs once after a single request, once the wait has passed', () => {
    const run = jest.fn();
    const coalescer = createCoalescer(run, { waitMs: 50, maxWaitMs: 500 });
    coalescer.request();
    jest.advanceTimersByTime(49);
    expect(run).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('turns a burst of 3,000 requests into one run', () => {
    // One sorted binder fires one change event per pocket it rewrites.
    const run = jest.fn();
    const coalescer = createCoalescer(run, { waitMs: 50, maxWaitMs: 500 });
    for (let i = 0; i < 3000; i++) coalescer.request();
    jest.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('waits for a trickling burst to go quiet', () => {
    const run = jest.fn();
    const coalescer = createCoalescer(run, { waitMs: 50, maxWaitMs: 500 });
    for (let i = 0; i < 5; i++) {
      coalescer.request();
      jest.advanceTimersByTime(40);
    }
    expect(run).not.toHaveBeenCalled();
    jest.advanceTimersByTime(50);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('still runs by maxWaitMs when requests never stop', () => {
    const run = jest.fn();
    const coalescer = createCoalescer(run, { waitMs: 50, maxWaitMs: 200 });
    for (let elapsed = 0; elapsed < 200; elapsed += 20) {
      coalescer.request();
      jest.advanceTimersByTime(20);
    }
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs exactly once more for a request made during a run', () => {
    const run = jest.fn();
    const coalescer = createCoalescer(
      () => {
        run();
        if (run.mock.calls.length === 1) coalescer.request();
      },
      { waitMs: 50, maxWaitMs: 500 },
    );
    coalescer.request();
    jest.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('never runs after cancel', () => {
    const run = jest.fn();
    const coalescer = createCoalescer(run, { waitMs: 50, maxWaitMs: 500 });
    coalescer.request();
    coalescer.cancel();
    jest.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});
