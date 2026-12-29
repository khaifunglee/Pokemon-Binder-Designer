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

    await expect(refreshSetRows(t.db, ['a', 'bad', 'b'])).resolves.toBe(2);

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
  });
  afterEach(() => {
    jest.restoreAllMocks();
    t.close();
  });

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

  it('still stops at the first set when the connection is lost', async () => {
    const fetchMock = useFetch(offlineFetch);

    await runVariantTopUp(t.db);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(checkedSetIds()).toEqual([]);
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
