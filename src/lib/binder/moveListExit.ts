/**
 * Ticks live only on the move-list screen, so leaving loses the user's place at the real
 * binder. The list is finished only when the app binder was updated: with every step ticked
 * but Done not pressed, leaving would still lose it.
 */
export function shouldConfirmLeave(tickedSteps: number, appBinderUpdated: boolean): boolean {
  return tickedSteps > 0 && !appBinderUpdated;
}
