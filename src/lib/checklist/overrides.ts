/** A checklist row's owned state: null = not owned. */
export interface OwnedState {
  spares: boolean;
}

/**
 * Drops the optimistic overrides the database now confirms. A row with writes
 * still pending keeps its override even when the database matches: under
 * rapid taps an older write's echo can match the latest tap while a newer
 * write is still on its way, and dropping then makes the row flicker.
 * Returns `prev` itself when nothing changes.
 */
export function reconcileOverrides(
  prev: ReadonlyMap<string, OwnedState | null>,
  dbState: ReadonlyMap<string, OwnedState>,
  pendingWrites: ReadonlyMap<string, number>,
): Map<string, OwnedState | null> {
  let next: Map<string, OwnedState | null> | null = null;
  for (const [key, value] of prev) {
    if ((pendingWrites.get(key) ?? 0) > 0) continue;
    const dbValue = dbState.get(key);
    const confirmed = value === null ? dbValue === undefined : dbValue?.spares === value.spares;
    if (!confirmed) continue;
    next ??= new Map(prev);
    next.delete(key);
  }
  return next ?? (prev as Map<string, OwnedState | null>);
}
