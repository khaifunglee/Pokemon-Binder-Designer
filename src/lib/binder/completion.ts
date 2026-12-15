/** Completion percentage, rounded down so only owned === total reads 100; 0 for an empty total. */
export function completionPercent(owned: number, total: number): number {
  if (total === 0) return 0;
  // Multiply before dividing: (29 / 100) * 100 is 28.999… in floating point and would floor to 28.
  return Math.floor((owned * 100) / total);
}
