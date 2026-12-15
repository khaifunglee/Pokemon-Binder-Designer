/** Completion percentage, rounded; 0 for an empty total. */
export function completionPercent(owned: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((owned / total) * 100);
}
