import {
  fillSlot,
  openTestDb,
  seedBinder,
  seedCards,
  type TestDb,
} from '../../../db/__tests__/helpers/nodeSqliteDb';
import { countColourTodos } from '../../../db/colourService';
import { useColourStore } from '../../../state/colourStore';
import { requestColourWork, runColourQueue } from '../colourQueue';
import type { DecodeResult } from '../skiaDecode';

// Skia doesn't load in Jest; the queue takes `decode` as a parameter anyway.
jest.mock('../skiaDecode', () => ({ decodeImagePixels: jest.fn() }));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
const BLUE_PIXELS: DecodeResult = {
  pixels: new Uint8Array(20 * 20 * 4).map((_, i) => (i % 4 === 0 ? 62 : i % 4 === 1 ? 123 : i % 4 === 2 ? 250 : 255)),
  width: 20,
  height: 20,
};

function seedCollectionCards(count: number): string[] {
  const cardIds = Array.from({ length: count }, (_, i) => `c${String(i).padStart(2, '0')}`);
  seedCards(t.raw, cardIds.map((id) => ({ id, variants: ['normal'] })));
  t.raw.prepare("UPDATE cards SET image_small_uri = 'https://img/' || id").run();
  seedBinder(t.raw, 'b', 2, false);
  cardIds.forEach((id, i) => fillSlot(t.raw, `b-p${Math.floor(i / 9)}-s${i % 9}`, id, 'normal'));
  return cardIds;
}

const readingRows = () =>
  (t.raw.prepare('SELECT card_id, status FROM card_colours ORDER BY card_id').all() as { card_id: string; status: string }[]).map(
    (r) => ({ ...r }),
  );

beforeEach(() => {
  t = openTestDb();
  useColourStore.setState({ running: false, pending: 0, readingsVersion: 0 });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  t.close();
});

describe('runColourQueue', () => {
  it('saves what it can when one decode rejects, and leaves that card pending', async () => {
    const ids = seedCollectionCards(12);
    const decode = jest.fn(async (uri: string): Promise<DecodeResult> => {
      if (uri.endsWith('c05')) throw new Error('network down');
      return BLUE_PIXELS;
    });
    await expect(runColourQueue(t.db, decode)).resolves.toBeUndefined();
    expect(readingRows()).toHaveLength(11);
    expect(countColourTodos(t.db)).toBe(1);
    // The failed card is not retried within the same run.
    expect(decode.mock.calls.filter(([uri]) => uri.endsWith('c05'))).toHaveLength(1);
    expect(ids).toHaveLength(12);
    const store = useColourStore.getState();
    expect(store.running).toBe(false);
    expect(store.pending).toBe(1);
    expect(store.readingsVersion).toBeGreaterThan(0);
  });

  it('saves a no-image result as no-image', async () => {
    seedCollectionCards(1);
    await runColourQueue(t.db, async () => 'no-image');
    expect(readingRows()).toEqual([{ card_id: 'c00', status: 'no-image' }]);
    expect(useColourStore.getState().pending).toBe(0);
  });

  it('saves a card with no image uri without calling decode', async () => {
    seedCollectionCards(1);
    t.raw.prepare('UPDATE cards SET image_small_uri = NULL').run();
    const decode = jest.fn();
    await runColourQueue(t.db, decode);
    expect(decode).not.toHaveBeenCalled();
    expect(readingRows()).toEqual([{ card_id: 'c00', status: 'no-image' }]);
  });

  it('stops after a batch where every card failed', async () => {
    seedCollectionCards(15);
    const decode = jest.fn(async (): Promise<DecodeResult> => {
      throw new Error('offline');
    });
    await runColourQueue(t.db, decode);
    expect(decode).toHaveBeenCalledTimes(10);
    expect(countColourTodos(t.db)).toBe(15);
    expect(useColourStore.getState().readingsVersion).toBe(0);
  });

  it('decodes each card once when called twice at the same time', async () => {
    seedCollectionCards(5);
    const decode = jest.fn(async (): Promise<DecodeResult> => BLUE_PIXELS);
    await Promise.all([runColourQueue(t.db, decode), runColourQueue(t.db, decode)]);
    expect(decode).toHaveBeenCalledTimes(5);
    expect(readingRows()).toHaveLength(5);
    expect(useColourStore.getState().pending).toBe(0);
  });

  it('treats a garbage decode like any other failure', async () => {
    seedCollectionCards(1);
    const decode = jest.fn(async (): Promise<DecodeResult> => ({ pixels: new Uint8Array(4), width: 20, height: 20 }));
    await runColourQueue(t.db, decode);
    expect(readingRows()).toEqual([]);
    expect(countColourTodos(t.db)).toBe(1);
  });
});

describe('requestColourWork', () => {
  it('waits 3 seconds and restarts the wait on each call', async () => {
    jest.useFakeTimers();
    seedCollectionCards(1);
    requestColourWork(t.db);
    jest.advanceTimersByTime(2000);
    requestColourWork(t.db);
    jest.advanceTimersByTime(2000);
    expect(useColourStore.getState().running).toBe(false);
    jest.advanceTimersByTime(1000);
    expect(useColourStore.getState().running).toBe(true);
    // The mocked default decoder returns undefined, which fails the card and ends the run.
    await jest.runAllTimersAsync();
    expect(useColourStore.getState().running).toBe(false);
  });
});
