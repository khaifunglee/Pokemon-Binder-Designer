import { FetchError } from 'expo/src/winter/fetch/FetchErrors';

import { fetchSetBriefs, fetchSetDetail } from '../../lib/tcgdex/api';
import { GRAPHQL_URL, postGraphql } from '../../lib/tcgdex/graphql';
import { isNetworkError, runOnboarding, runVariantTopUp, syncSetCards } from '../catalogueSync';
import { refreshSetRows } from '../ingest';
import { openTestDb, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';

/**
 * Expo's fetch (the global one since SDK 56) rejects with its own FetchError,
 * and a body read rejects with a bare native message, so neither the class nor
 * the text of a lost connection can be relied on.
 */
const offlineFetch = async () => {
  throw new FetchError('The Internet connection appears to be offline.');
};
const droppedDuringBody = async () => ({
  ok: true,
  status: 200,
  text: async () => {
    throw new Error('Software caused connection abort');
  },
});

const realFetch = global.fetch;
const useFetch = (impl: (url: string) => Promise<unknown>) => {
  const mock = jest.fn(impl);
  global.fetch = mock as unknown as typeof fetch;
  return mock;
};
const errorOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => null,
    (e: unknown) => e,
  );

afterEach(() => {
  global.fetch = realFetch;
});

describe('isNetworkError', () => {
  it.each([
    ['the request fails', offlineFetch],
    ['the connection drops during the body', droppedDuringBody],
  ])('recognises REST and GraphQL calls where %s', async (_case, impl) => {
    useFetch(impl);
    expect(isNetworkError(await errorOf(fetchSetDetail('s1')))).toBe(true);
    expect(isNetworkError(await errorOf(postGraphql('{ ok }')))).toBe(true);
  });

  it.each([
    ['a server error', { ok: false, status: 500 }],
    ['malformed JSON', { ok: true, status: 200, text: async () => 'not json' }],
  ])('does not count %s as a lost connection', async (_case, response) => {
    useFetch(async () => response);
    expect(isNetworkError(await errorOf(fetchSetDetail('s1')))).toBe(false);
    expect(isNetworkError(await errorOf(postGraphql('{ ok }')))).toBe(false);
  });
});

describe('runOnboarding', () => {
  let t: TestDb;
  beforeEach(() => {
    t = openTestDb();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
    t.close();
  });

  it('stops early and reports a lost connection when it drops after the set list', async () => {
    const setIds = Array.from({ length: 20 }, (_, i) => `s${i + 1}`);
    const brief = (id: string) => ({ id, name: id, cardCount: { total: 1, official: 1 } });
    const json = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    const fetchMock = useFetch(async (url) => {
      if (url === GRAPHQL_URL) return offlineFetch();
      if (url.includes('/series/')) return json({ id: 'tcgp', name: 'Pocket', sets: [brief('A1')] });
      if (url.endsWith('/sets')) return json(setIds.map(brief));
      const id = url.split('/').pop() as string;
      return json({ ...brief(id), releaseDate: '2026-01-01', serie: { id: 'x', name: 'X' }, cards: [] });
    });

    const result = await runOnboarding(t.db);

    expect(result.connectionLost).toBe(true);
    expect(result.failedSetIds).toHaveLength(setIds.length);
    const cardRequests = fetchMock.mock.calls.filter(([url]) => url === GRAPHQL_URL);
    expect(cardRequests.length).toBeLessThan(setIds.length);
  }, 15_000);
});

describe('malformed set answers', () => {
  let t: TestDb;
  beforeEach(() => {
    t = openTestDb();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
    t.close();
  });

  const json = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  const good = (id: string) => ({
    id,
    name: `Set ${id}`,
    cardCount: { total: 1, official: 1 },
    releaseDate: '2026-01-01',
    serie: { id: 'x', name: 'X' },
    cards: [],
  });

  it.each([
    ['null', null],
    ['no cardCount', { ...good('bad'), cardCount: undefined }],
    ['no name', { ...good('bad'), name: undefined }],
    ['the wrong id', good('other')],
  ])('skips a set that answers with %s and keeps the good ones', async (_case, bad) => {
    useFetch(async (url) => {
      const id = url.split('/').pop() as string;
      return json(id === 'bad' ? bad : good(id));
    });

    await expect(refreshSetRows(t.db, ['a', 'bad', 'b'])).resolves.toEqual({ stored: 2, missing: 0 });

    const stored = t.raw.prepare('SELECT id FROM sets ORDER BY id').all() as { id: string }[];
    expect(stored.map((row) => row.id)).toEqual(['a', 'b']);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('bad'));
  });

  it('drops malformed set briefs', async () => {
    useFetch(async () => json([null, { name: 'no id' }, { id: 'a', name: 'A' }, 'nope']));
    await expect(fetchSetBriefs()).resolves.toEqual([{ id: 'a', name: 'A' }]);
  });
});

describe('runVariantTopUp', () => {
  let t: TestDb;
  beforeEach(() => {
    t = openTestDb();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    seedCatalogue(
      t.raw,
      [
        { id: 's1', releaseDate: '2026-01-01' },
        { id: 's2', releaseDate: '2026-01-01' },
      ],
      [
        { id: 's1-001', setId: 's1', number: '001', name: 'Gone', variants: ['normal'] },
        { id: 's2-001', setId: 's2', number: '001', name: 'Here', variants: ['normal'] },
      ],
    );
    t.raw.exec('UPDATE sets SET placeholder_flags = 1');
    keepDueOrder();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    t.close();
  });

  /** The due sets are shuffled at each start; the highest random value leaves every one in place. */
  const keepDueOrder = () => jest.spyOn(Math, 'random').mockReturnValue(1 - Number.EPSILON);

  const checkedSetIds = () =>
    (t.raw.prepare('SELECT id FROM sets WHERE variants_checked_at IS NOT NULL ORDER BY id').all() as {
      id: string;
    }[]).map((row) => row.id);

  const cardJson = (id: string) => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ id, set: { id: id.split('-')[0] } }),
  });

  it('carries on to the next set when a set only unchecked card always gives 404', async () => {
    useFetch(async (url) =>
      url.endsWith('s1-001') ? { ok: false, status: 404 } : cardJson(url.split('/').pop() as string),
    );

    await runVariantTopUp(t.db);

    expect(checkedSetIds()).toEqual(['s2']);
  });

  it('is done with a set whose other cards arrived when one card is gone (404)', async () => {
    seedCatalogue(t.raw, [], [{ id: 's1-002', setId: 's1', number: '002', name: 'Here', variants: ['normal'] }]);
    // Re-opened: every card was priced before, so the whole set is asked for.
    t.raw.exec(`UPDATE cards SET price_variants = '["normal"]'`);
    const fetchMock = useStatusBySet({}, { 's1-001': 404 });

    await runVariantTopUp(t.db);
    expect(checkedSetIds()).toEqual(['s1', 's2']);

    fetchMock.mockClear();
    await runVariantTopUp(t.db);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not done with a set when another card was refused', async () => {
    seedCatalogue(t.raw, [], [
      { id: 's1-002', setId: 's1', number: '002', name: 'Busy', variants: ['normal'] },
      { id: 's1-003', setId: 's1', number: '003', name: 'Here', variants: ['normal'] },
    ]);
    useStatusBySet({}, { 's1-001': 404, 's1-002': 503 });

    await runVariantTopUp(t.db);

    expect(checkedSetIds()).toEqual(['s2']);
  });

  it('still stops at the first set when the connection is lost', async () => {
    const fetchMock = useFetch(offlineFetch);

    await runVariantTopUp(t.db);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(checkedSetIds()).toEqual([]);
  });

  /** Adds due sets s3..sN after the seeded two, each with one card; due order is table order (see keepDueOrder). */
  const seedDueSets = (total: number) => {
    const ids = Array.from({ length: total - 2 }, (_, i) => `s${i + 3}`);
    seedCatalogue(
      t.raw,
      ids.map((id) => ({ id, releaseDate: '2026-01-01' })),
      ids.map((id) => ({ id: `${id}-001`, setId: id, number: '001', name: id, variants: ['normal'] })),
    );
    t.raw.exec('UPDATE sets SET placeholder_flags = 1');
  };
  const cardIdOf = (url: string) => url.split('/').pop() as string;
  /** Answers each card with the error status given for it or its set, or with details when there is none. */
  const useStatusBySet = (statusBySet: Record<string, number>, statusByCard: Record<string, number> = {}) =>
    useFetch(async (url) => {
      const id = cardIdOf(url);
      const status = statusByCard[id] ?? statusBySet[id.split('-')[0]];
      return status == null ? cardJson(id) : { ok: false, status };
    });

  it.each([429, 503])('stops after three sets in a row where every card is refused with %i', async (status) => {
    seedDueSets(6);
    const fetchMock = useStatusBySet({ s1: status, s2: status, s3: status, s4: status, s5: status, s6: status });

    await runVariantTopUp(t.db);

    expect(fetchMock.mock.calls.map(([url]) => cardIdOf(url))).toEqual(['s1-001', 's2-001', 's3-001']);
    expect(checkedSetIds()).toEqual([]);
  });

  it('does not count sets whose only card gives 404 towards stopping', async () => {
    seedDueSets(5);
    useStatusBySet({ s1: 404, s2: 404, s3: 404, s4: 404 });

    await runVariantTopUp(t.db);

    expect(checkedSetIds()).toEqual(['s5']);
  });

  it('keeps counting refused sets across a set whose only card gives 404', async () => {
    seedDueSets(6);
    const fetchMock = useStatusBySet({ s1: 429, s2: 429, s3: 404, s4: 429, s5: 429, s6: 429 });

    await runVariantTopUp(t.db);

    expect(fetchMock.mock.calls.map(([url]) => cardIdOf(url))).toEqual(['s1-001', 's2-001', 's3-001', 's4-001']);
  });

  it('starts counting refused sets again after a set that gets details', async () => {
    seedDueSets(6);
    useStatusBySet({ s1: 429, s2: 429, s4: 429, s5: 429 });

    await runVariantTopUp(t.db);

    expect(checkedSetIds()).toEqual(['s3', 's6']);
  });

  it('gets to every healthy set over several starts when three sets are refused every time', async () => {
    seedDueSets(6);
    useStatusBySet({ s1: 500, s2: 500, s3: 500 });
    // A fixed sequence, so the test always sees the same orders.
    let state = 1;
    jest.spyOn(Math, 'random').mockImplementation(() => {
      state = (state * 48271) % 2147483647;
      return state / 2147483647;
    });

    for (let start = 0; start < 10; start++) await runVariantTopUp(t.db);

    expect(checkedSetIds()).toEqual(['s4', 's5', 's6']);
  });
});

describe('re-syncing a set whose variants were already checked', () => {
  let t: TestDb;
  beforeEach(() => {
    t = openTestDb();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    seedCatalogue(
      t.raw,
      [{ id: 's1', releaseDate: '2026-01-01' }],
      [{ id: 's1-001', setId: 's1', number: '001', name: 'Old', variants: ['normal'] }],
    );
    t.raw.exec('UPDATE sets SET placeholder_flags = 1, variants_checked_at = 1000');
  });
  afterEach(() => {
    jest.restoreAllMocks();
    t.close();
  });

  // Every card flagged normal only: the placeholder pattern.
  const gqlCard = (localId: string) => ({
    id: `s1-${localId}`,
    localId,
    name: `Card ${localId}`,
    category: 'Pokemon',
    set: { id: 's1' },
    variants: { normal: true },
  });
  const useCardsAnswer = (localIds: string[]) =>
    useFetch(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: { cards: localIds.map(gqlCard) } }),
    }));
  const variantsCheckedAt = () =>
    (t.raw.prepare("SELECT variants_checked_at AS at FROM sets WHERE id = 's1'").get() as {
      at: number | null;
    }).at;

  it('re-opens the variant top-up when new cards arrive', async () => {
    useCardsAnswer(['001', '002']);
    await syncSetCards(t.db, 's1');
    expect(variantsCheckedAt()).toBeNull();
  });

  it('leaves the set checked when no card is new', async () => {
    useCardsAnswer(['001']);
    await syncSetCards(t.db, 's1');
    expect(variantsCheckedAt()).toBe(1000);
  });
});
