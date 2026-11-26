/** Longest binder name the app itself writes (the backup validator accepts older, longer ones). */
export const MAX_BINDER_NAME_LENGTH = 200;

const COPY_SUFFIX = ' (copy)';

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/** Cuts to at most `maxLength` UTF-16 units without leaving half an emoji behind. */
function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  return isHighSurrogate(cut.charCodeAt(cut.length - 1)) ? cut.slice(0, -1) : cut;
}

/**
 * Name for a duplicated binder. Truncating the base keeps repeated copies from
 * growing the name without bound.
 */
export function copyName(name: string): string {
  return truncate(name, MAX_BINDER_NAME_LENGTH - COPY_SUFFIX.length) + COPY_SUFFIX;
}
