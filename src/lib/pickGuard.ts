/**
 * Runs one card pick at a time, and none after a card was added: the screen is closing by
 * then, and a tap during the animation would add it again. `add` resolves to whether it did.
 */
export function createPickGuard(): (add: () => Promise<boolean>) => Promise<void> {
  let closed = false;
  return async (add) => {
    if (closed) return;
    closed = true;
    let added = false;
    try {
      added = await add();
    } finally {
      closed = added;
    }
  };
}
