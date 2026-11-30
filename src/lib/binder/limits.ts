/**
 * Most copies of one card the app stores in a single pocket or collection row.
 * Unstacking creates one pocket per copy, so an unbounded quantity (from a
 * crafted backup or CSV) could make the app loop until it crashes.
 */
export const MAX_COPIES = 999;
