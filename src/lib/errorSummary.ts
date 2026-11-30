function kind(value: unknown): string {
  return value instanceof Error ? value.name : typeof value;
}

/**
 * Log-safe description of a caught value: class names only. Messages are left
 * out because Drizzle puts the SQL and its bound parameters (binder names,
 * card ids) in them, and file errors carry local paths.
 */
export function errorSummary(error: unknown): string {
  if (error instanceof Error && error.cause !== undefined) {
    return `${error.name} (cause: ${kind(error.cause)})`;
  }
  return kind(error);
}
