/** Padding under a bottom control: the design's own, or the safe-area inset when that is larger. */
export function bottomSpacing(designSpacing: number, safeAreaBottom: number): number {
  return Math.max(designSpacing, safeAreaBottom);
}

/** The height the inset takes beyond the design spacing, which the content above must give up. */
export function extraBottomSpacing(designSpacing: number, safeAreaBottom: number): number {
  return bottomSpacing(designSpacing, safeAreaBottom) - designSpacing;
}
