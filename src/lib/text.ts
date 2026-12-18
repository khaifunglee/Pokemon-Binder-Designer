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

/**
 * Also hidden from shown untrusted text, though stored text may keep them
 * (backups must restore names holding them byte-for-byte): C1 controls incl.
 * NEL, the line/paragraph separators U+2028/U+2029 (both break a line, so one
 * row could render as two) and the bidi marks LRM, RLM and ALM.
 */
function isSpoofingOnlyCodeUnit(code: number): boolean {
  return (
    (code >= 0x80 && code <= 0x9f) ||
    code === 0x061c ||
    code === 0x200e ||
    code === 0x200f ||
    code === 0x2028 ||
    code === 0x2029
  );
}

/** For text from a file shown on screen: stricter than stripDeceptiveCharacters. */
export function stripSpoofingCharacters(text: string): string {
  let result = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (!isDeceptiveCodeUnit(code) && !isSpoofingOnlyCodeUnit(code)) result += text[i];
  }
  return result;
}

/**
 * Zero-width characters that hide inside shown text, so "Pi\u200Bkachu" looks
 * like "Pikachu" but isn't: zero-width space, word joiner and the BOM / zero-width
 * no-break space. U+200D stays: emoji sequences need it.
 */
const INVISIBLE_CHARACTERS = /[\u200B\u2060\uFEFF]/g;

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE_CHARACTERS, '');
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
