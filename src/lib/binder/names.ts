import { hasDeceptiveCharacters, stripDeceptiveCharacters, truncateText } from '../text';

/** Longest binder name the app itself writes (the backup validator accepts older, longer ones). */
export const MAX_BINDER_NAME_LENGTH = 200;

const COPY_SUFFIX = ' (copy)';

/**
 * Name for a duplicated binder. Truncating the base keeps repeated copies from
 * growing the name without bound.
 */
export function copyName(name: string): string {
  return truncateText(name, MAX_BINDER_NAME_LENGTH - COPY_SUFFIX.length) + COPY_SUFFIX;
}

/**
 * A typed binder name as saved: no control or bidi characters (a pasted name
 * could carry them, and a later restore would reject them), trimmed.
 */
export function cleanBinderName(name: string): string {
  return stripDeceptiveCharacters(name).trim();
}

const FALLBACK_BINDER_NAME = 'Binder';

/**
 * The cleaned name for a stored binder name that needs repair, or null when
 * it is fine. A name made only of hidden characters becomes "Binder".
 */
export function repairBinderName(name: string): string | null {
  if (!hasDeceptiveCharacters(name)) return null;
  const cleaned = cleanBinderName(name);
  return cleaned.length > 0 ? cleaned : FALLBACK_BINDER_NAME;
}
