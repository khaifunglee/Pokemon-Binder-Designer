/**
 * Characters that can make shown text lie about itself: C0 controls (line
 * breaks, escapes), DEL, and the bidi embedding/override/isolate controls that
 * reorder what follows ("abc‮gpj.exe" displays as "abcexe.jpg").
 * Zero-width joiners stay allowed: emoji sequences need U+200D.
 */
function isDeceptiveCodeUnit(code: number): boolean {
  return (
    code <= 0x1f ||
    code === 0x7f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

export function hasDeceptiveCharacters(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (isDeceptiveCodeUnit(text.charCodeAt(i))) return true;
  }
  return false;
}

export function stripDeceptiveCharacters(text: string): string {
  let result = '';
  for (let i = 0; i < text.length; i++) {
    if (!isDeceptiveCodeUnit(text.charCodeAt(i))) result += text[i];
  }
  return result;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

/** Cuts to at most `maxLength` UTF-16 units without leaving half an emoji behind. */
export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  return isHighSurrogate(cut.charCodeAt(cut.length - 1)) ? cut.slice(0, -1) : cut;
}
