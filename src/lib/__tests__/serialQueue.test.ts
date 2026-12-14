import { createSerialQueue } from '../serialQueue';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('createSerialQueue', () => {
  it('runs tasks one at a time in the order they were queued', async () => {
    const enqueue = createSerialQueue();
    const log: string[] = [];
    const firstGate = deferred();

    const first = enqueue(async () => {
      log.push('first start');
      await firstGate.promise;
      log.push('first end');
    });
    const second = enqueue(async () => {
      log.push('second');
    });

    await Promise.resolve();
    expect(log).toEqual(['first start']);
    firstGate.resolve();
    await Promise.all([first, second]);
    expect(log).toEqual(['first start', 'first end', 'second']);
  });

  it('keeps going after a task fails, and the failure reaches only its own caller', async () => {
    const enqueue = createSerialQueue();
    const log: string[] = [];

    const failing = enqueue(async () => {
      throw new Error('boom');
    });
    const next = enqueue(async () => {
      log.push('ran');
    });

    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBeUndefined();
    expect(log).toEqual(['ran']);
  });
});
