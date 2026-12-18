import { pendingForBinder } from '../colourStore';

describe('pendingForBinder', () => {
  const running = { running: true, pending: 4, readingsVersion: 0, targetBinderId: 'b1' };

  it("shows the count on the queue's target binder", () => {
    expect(pendingForBinder(running, 'b1')).toBe(4);
  });

  it('shows nothing on any other binder', () => {
    expect(pendingForBinder(running, 'b2')).toBe(0);
  });

  it('shows nothing when the queue is idle', () => {
    expect(pendingForBinder({ ...running, running: false }, 'b1')).toBe(0);
  });
});
