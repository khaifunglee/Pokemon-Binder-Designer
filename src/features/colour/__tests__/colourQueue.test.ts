import {
  fillSlot,
  openTestDb,
  seedBinder,
  seedCards,
  type TestDb,
} from '../../../db/__tests__/helpers/nodeSqliteDb';
import { countColourTodos } from '../../../db/colourService';
import { useColourStore } from '../../../state/colourStore';
import { cancelColourWork, requestColourWork, runColourQueue } from '../colourQueue';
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

function seedCollectionCards(count: number, binderId = 'b', prefix = 'c'): string[] {
  const cardIds = Array.from({ length: count }, (_, i) => `${prefix}${String(i).padStart(2, '0')}`);
  seedCards(t.raw, cardIds.map((id) => ({ id, variants: ['normal'] })));
  t.raw.prepare("UPDATE cards SET image_small_uri = 'https://img/' || id").run();
  seedBinder(t.raw, binderId, 2, false);
  cardIds.forEach((id, i) => fillSlot(t.raw, `${binderId}-p${Math.floor(i / 9)}-s${i % 9}`, id, 'normal'));
  return cardIds;
}

const readingRows = () =>
  (t.raw.prepare('SELECT card_id, status FROM card_colours ORDER BY card_id').all() as { card_id: string; status: string }[]).map(
    (r) => ({ ...r }),
  );

beforeEach(() => {
  t = openTestDb();
  useColourStore.setState({ running: false, pending: 0, readingsVersion: 0, targetBinderId: null });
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
    await expect(runColourQueue(t.db, 'b', decode)).resolves.toBeUndefined();
    expect(readingRows()).toHaveLength(11);
    expect(countColourTodos(t.db, 'b')).toBe(1);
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
    await runColourQueue(t.db, 'b', async () => 'no-image');
    expect(readingRows()).toEqual([{ card_id: 'c00', status: 'no-image' }]);
    expect(useColourStore.getState().pending).toBe(0);
  });

  it('saves a card with no image uri without calling decode', async () => {
    seedCollectionCards(1);
    t.raw.prepare('UPDATE cards SET image_small_uri = NULL').run();
    const decode = jest.fn();
    await runColourQueue(t.db, 'b', decode);
    expect(decode).not.toHaveBeenCalled();
    expect(readingRows()).toEqual([{ card_id: 'c00', status: 'no-image' }]);
  });

  it('stops after a batch where every card failed', async () => {
    seedCollectionCards(15);
    const decode = jest.fn(async (): Promise<DecodeResult> => {
      throw new Error('offline');
    });
    await runColourQueue(t.db, 'b', decode);
    expect(decode).toHaveBeenCalledTimes(10);
    expect(countColourTodos(t.db, 'b')).toBe(15);
    expect(useColourStore.getState().readingsVersion).toBe(0);
  });

  it('decodes each card once when called twice at the same time', async () => {
    seedCollectionCards(5);
    const decode = jest.fn(async (): Promise<DecodeResult> => BLUE_PIXELS);
    await Promise.all([runColourQueue(t.db, 'b', decode), runColourQueue(t.db, 'b', decode)]);
    expect(decode).toHaveBeenCalledTimes(5);
    expect(readingRows()).toHaveLength(5);
    expect(useColourStore.getState().pending).toBe(0);
  });

  it('treats a garbage decode like any other failure', async () => {
    seedCollectionCards(1);
    const decode = jest.fn(async (): Promise<DecodeResult> => ({ pixels: new Uint8Array(4), width: 20, height: 20 }));
    await runColourQueue(t.db, 'b', decode);
    expect(readingRows()).toEqual([]);
    expect(countColourTodos(t.db, 'b')).toBe(1);
  });
});

describe('requestColourWork', () => {
  it('starts at once, because opening a Colour preview is a user action', async () => {
    jest.useFakeTimers();
    seedCollectionCards(1);
    const decode = jest.fn(async (_uri: string): Promise<DecodeResult> => BLUE_PIXELS);
    requestColourWork(t.db, 'b', decode);
    expect(useColourStore.getState()).toMatchObject({ running: true, targetBinderId: 'b' });
    await jest.runAllTimersAsync();
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it("requestColourWork(db, 'b1') processes only b1's todos", async () => {
    jest.useFakeTimers();
    seedCollectionCards(3, 'b1', 'x');
    seedCollectionCards(2, 'b2', 'y');
    const decode = jest.fn(async (_uri: string): Promise<DecodeResult> => BLUE_PIXELS);
    requestColourWork(t.db, 'b1', decode);
    await jest.runAllTimersAsync();
    expect(decode.mock.calls.map(([uri]) => uri)).toEqual([
      'https://img/x00',
      'https://img/x01',
      'https://img/x02',
    ]);
    expect(readingRows().map((r) => r.card_id)).toEqual(['x00', 'x01', 'x02']);
    expect(countColourTodos(t.db, 'b2')).toBe(2);
  });
});

describe('switching binders', () => {
  it('a second request for b2 switches target after the current batch', async () => {
    seedCollectionCards(15, 'b1', 'x');
    seedCollectionCards(2, 'b2', 'y');
    let second: Promise<void> | null = null;
    const decode = jest.fn(async (_uri: string): Promise<DecodeResult> => {
      await Promise.resolve(); // a real decode is async; never re-enter the queue synchronously
      // The user opens another binder's Colour preview while b1's first batch is running.
      if (second === null) second = runColourQueue(t.db, 'b2', decode);
      return BLUE_PIXELS;
    });
    const first = runColourQueue(t.db, 'b1', decode);
    await first;
    await second;
    const uris = decode.mock.calls.map(([uri]) => uri);
    // b1's first batch of 10 finishes, then the queue moves to b2 and leaves b1's other 5.
    expect(uris.slice(0, 10).every((uri) => uri.includes('/x'))).toBe(true);
    expect(uris.slice(10)).toEqual(['https://img/y00', 'https://img/y01']);
    expect(countColourTodos(t.db, 'b1')).toBe(5);
    expect(countColourTodos(t.db, 'b2')).toBe(0);
    expect(useColourStore.getState().pending).toBe(0);
  });
});

describe('cancelColourWork', () => {
  it('drops a request queued behind another binder before it starts; the current batch finishes', async () => {
    seedCollectionCards(15, 'b1', 'x');
    seedCollectionCards(2, 'b2', 'y');
    let switched = false;
    const decode = jest.fn(async (_uri: string): Promise<DecodeResult> => {
      await Promise.resolve();
      if (!switched) {
        switched = true;
        // b2's preview opens and closes again while b1's first batch is still running.
        requestColourWork(t.db, 'b2', decode);
        cancelColourWork('b2');
      }
      return BLUE_PIXELS;
    });
    await runColourQueue(t.db, 'b1', decode);
    const uris = decode.mock.calls.map(([uri]) => uri);
    expect(uris).toHaveLength(10);
    expect(uris.every((uri) => uri.includes('/x'))).toBe(true);
    expect(countColourTodos(t.db, 'b2')).toBe(2);
    expect(useColourStore.getState()).toMatchObject({ running: false, targetBinderId: null });
  });

  it('leaves the queue alone when another binder is the target', async () => {
    seedCollectionCards(15, 'b1', 'x');
    const decode = jest.fn(async (_uri: string): Promise<DecodeResult> => {
      await Promise.resolve();
      cancelColourWork('b2');
      return BLUE_PIXELS;
    });
    await runColourQueue(t.db, 'b1', decode);
    // More than one batch, so a wrongly stopped queue would leave cards behind.
    expect(decode).toHaveBeenCalledTimes(15);
    expect(countColourTodos(t.db, 'b1')).toBe(0);
  });
});
