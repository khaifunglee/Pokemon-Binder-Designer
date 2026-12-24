/**
 * The backup worth exporting from a newest-first list: the newest that can be read, else the
 * newest file, which may still be recoverable by hand.
 */
export function latestBackup<T extends { summary: unknown }>(newestFirst: readonly T[]): T | null {
  return newestFirst.find((item) => item.summary !== null) ?? newestFirst[0] ?? null;
}
