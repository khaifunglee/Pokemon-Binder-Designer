import type { Db } from '../../db/client';
import { countColourTodos, listColourTodos, saveColourReading } from '../../db/colourService';
import { errorSummary } from '../../lib/errorSummary';
import { readArtwork } from '../../lib/colour/classify';
import { useColourStore } from '../../state/colourStore';
import type { DecodeResult } from './skiaDecode';

export type { DecodeResult } from './skiaDecode';

const BATCH_SIZE = 10;
const BATCH_PAUSE_MS = 50;
// Saved for a card with no image; any later image differs from it, so the card is re-read.
const NO_IMAGE_URI = '';

// Loaded on first use so importing the queue (the organize preview) doesn't pull in
// Skia's native module, which Jest can't load. `require`, not `import()`: in development
// `import()` downloads a separate bundle, and Expo restarts the whole app when that happens
// after the dev server connection has dropped (e.g. the phone was locked).
const decodeWithSkia = async (uri: string): Promise<DecodeResult> => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see above
  const { decodeImagePixels } = require('./skiaDecode') as typeof import('./skiaDecode');
  return decodeImagePixels(uri);
};

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let currentRun: Promise<void> | null = null;
let runAgain = false;
// The binder whose cards are being worked on; a request for another binder replaces it.
let targetBinderId: string | null = null;

async function workThroughTodos(db: Db, decode: (uri: string) => Promise<DecodeResult>): Promise<void> {
  // Cards that failed in this run are skipped, so one broken image can't keep every batch busy.
  const failedThisRun = new Set<string>();
  let binderId: string | null = null;
  for (;;) {
    // Checked between batches, so a request for another binder takes over after the current one.
    if (targetBinderId !== binderId) {
      binderId = targetBinderId;
      failedThisRun.clear();
      useColourStore.setState({ targetBinderId: binderId, pending: binderId === null ? 0 : countColourTodos(db, binderId) });
    }
    if (binderId === null) return;
    const todos = listColourTodos(db, { binderId, limit: BATCH_SIZE + failedThisRun.size })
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

    const pending = countColourTodos(db, binderId);
    useColourStore.setState((s) => ({
      pending,
      readingsVersion: saved > 0 ? s.readingsVersion + 1 : s.readingsVersion,
    }));
    // Every card failed: most likely offline. Stop rather than hammer the network.
    if (saved === 0) return;
    await pause(BATCH_PAUSE_MS);
  }
}

function countTargetTodos(db: Db): number {
  return targetBinderId === null ? 0 : countColourTodos(db, targetBinderId);
}

/**
 * Works out colours for one binder's cards that have no current reading.
 * Single-flight: a call while running switches the target binder (after the current batch),
 * asks for another pass and shares the running one.
 * Never throws; colour work is background-only and has no UI for errors.
 */
export function runColourQueue(
  db: Db,
  binderId: string,
  decode: (uri: string) => Promise<DecodeResult> = decodeWithSkia,
): Promise<void> {
  targetBinderId = binderId;
  if (currentRun) {
    runAgain = true;
    return currentRun;
  }
  currentRun = (async () => {
    try {
      useColourStore.setState({ running: true, targetBinderId, pending: countTargetTodos(db) });
      do {
        runAgain = false;
        await workThroughTodos(db, decode);
      } while (runAgain);
    } catch (e) {
      console.warn('[colour] queue stopped', errorSummary(e));
    } finally {
      let pending = 0;
      try {
        pending = countTargetTodos(db);
      } catch (e) {
        console.warn('[colour] count failed', errorSummary(e));
      }
      useColourStore.setState({ running: false, targetBinderId, pending });
      currentRun = null;
    }
  })();
  return currentRun;
}

/**
 * Starts a colour pass over one binder's cards now: opening a Colour preview or a colour
 * re-sort is a user action, so there is no delay. The pass runs until that binder's cards are
 * done (or another binder is requested); leaving the screen doesn't stop it.
 */
export function requestColourWork(
  db: Db,
  binderId: string,
  decode: (uri: string) => Promise<DecodeResult> = decodeWithSkia,
): void {
  void runColourQueue(db, binderId, decode);
}

