import { createPickGuard } from '../pickGuard';

describe('createPickGuard', () => {
  it('ignores a second pick while the first is still running', async () => {
    const guard = createPickGuard();
    let finish: (added: boolean) => void = () => {};
    const add = jest.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));

    const first = guard(add);
    await guard(add);
    finish(false);
    await first;

    expect(add).toHaveBeenCalledTimes(1);
  });

  it('stays closed after a card was added', async () => {
    const guard = createPickGuard();
    const add = jest.fn(async () => true);

    await guard(add);
    await guard(add);

    expect(add).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the add was refused', async () => false],
    [
      'the add threw',
      async () => {
        throw new Error('no');
      },
    ],
  ])('opens again when %s', async (_, failing) => {
    const guard = createPickGuard();
    await guard(failing).catch(() => {});
    const add = jest.fn(async () => true);

    await guard(add);

    expect(add).toHaveBeenCalledTimes(1);
  });
});
