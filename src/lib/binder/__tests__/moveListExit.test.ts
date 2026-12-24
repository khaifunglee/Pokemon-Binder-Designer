import { shouldConfirmLeave } from '../moveListExit';

describe('shouldConfirmLeave', () => {
  it('lets an untouched list close', () => {
    expect(shouldConfirmLeave(0, false)).toBe(false);
  });

  it('asks once a step is ticked and the app binder is not updated', () => {
    expect(shouldConfirmLeave(1, false)).toBe(true);
  });

  it('does not ask after the app binder was updated', () => {
    expect(shouldConfirmLeave(5, true)).toBe(false);
  });
});
