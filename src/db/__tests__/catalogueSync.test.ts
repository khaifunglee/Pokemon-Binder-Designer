import { FetchError } from 'expo/src/winter/fetch/FetchErrors';

import { fetchSetDetail } from '../../lib/tcgdex/api';
import { GRAPHQL_URL, postGraphql } from '../../lib/tcgdex/graphql';
import { isNetworkError, runOnboarding } from '../catalogueSync';
import { openTestDb, type TestDb } from './helpers/nodeSqliteDb';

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
