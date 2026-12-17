import type { Db } from '../../db/client';
import { countColourTodos, listColourTodos, saveColourReading } from '../../db/colourService';
import { errorSummary } from '../../lib/errorSummary';
import { readArtwork } from '../../lib/colour/classify';
import { useColourStore } from '../../state/colourStore';
import type { DecodeResult } from './skiaDecode';

export type { DecodeResult } from './skiaDecode';

const BATCH_SIZE = 10;
const BATCH_PAUSE_MS = 50;
const REQUEST_DEBOUNCE_MS = 3000;
// Saved for a card with no image; any later image differs from it, so the card is re-read.
const NO_IMAGE_URI = '';

// Loaded on first use so importing the queue (placement, import, startup) doesn't pull in
// Skia's native module, which Jest can't load.
const decodeWithSkia = async (uri: string): Promise<DecodeResult> =>
  (await import('./skiaDecode')).decodeImagePixels(uri);

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let currentRun: Promise<void> | null = null;
let runAgain = false;
let requestTimer: ReturnType<typeof setTimeout> | null = null;

async function workThroughTodos(db: Db, decode: (uri: string) => Promise<DecodeResult>): Promise<void> {
  // Cards that failed in this run are skipped, so one broken image can't keep every batch busy.
  const failedThisRun = new Set<string>();
  for (;;) {
    const todos = listColourTodos(db, BATCH_SIZE + failedThisRun.size)
      .filter((todo) => !failedThisRun.has(todo.cardId))
      .slice(0, BATCH_SIZE);
    if (todos.length === 0) return;

    let saved = 0;
    for (const todo of todos) {
      try {
        if (todo.imageUri === null) {
          saveColourReading(db, todo.cardId, NO_IMAGE_URI, 'no-image');
        } else {
          const decoded = await decode(todo.imageUri);
          saveColourReading(
            db,
            todo.cardId,
            todo.imageUri,
            decoded === 'no-image' ? 'no-image' : readArtwork(decoded.pixels, decoded.width, decoded.height),
          );
        }
        saved += 1;
      } catch (e) {
        failedThisRun.add(todo.cardId);
        console.warn('[colour] card skipped', errorSummary(e));
      }
      await nextTick(); // let touches and animations through between cards
    }

    useColourStore.setState((s) => ({
      pending: countColourTodos(db),
      readingsVersion: saved > 0 ? s.readingsVersion + 1 : s.readingsVersion,
    }));
    // Every card failed: most likely offline. Stop rather than hammer the network.
    if (saved === 0) return;
    await pause(BATCH_PAUSE_MS);
  }
}

/**
 * Works out colours for cards in collection binders that have no current reading.
 * Single-flight: a call while running asks for another pass and shares the running one.
 * Never throws; colour work is background-only and has no UI for errors.
 */
export function runColourQueue(
  db: Db,
  decode: (uri: string) => Promise<DecodeResult> = decodeWithSkia,
): Promise<void> {
  if (currentRun) {
    runAgain = true;
    return currentRun;
  }
  currentRun = (async () => {
    try {
      useColourStore.setState({ running: true, pending: countColourTodos(db) });
      do {
        runAgain = false;
        await workThroughTodos(db, decode);
      } while (runAgain);
    } catch (e) {
      console.warn('[colour] queue stopped', errorSummary(e));
    } finally {
      let pending = 0;
      try {
        pending = countColourTodos(db);
      } catch (e) {
        console.warn('[colour] count failed', errorSummary(e));
      }
      useColourStore.setState({ running: false, pending });
      currentRun = null;
    }
  })();
  return currentRun;
}

/** Asks for a colour pass soon; repeated calls within 3 s collapse into one. */
export function requestColourWork(db: Db): void {
  if (requestTimer) clearTimeout(requestTimer);
  requestTimer = setTimeout(() => {
    requestTimer = null;
    void runColourQueue(db);
  }, REQUEST_DEBOUNCE_MS);
}
