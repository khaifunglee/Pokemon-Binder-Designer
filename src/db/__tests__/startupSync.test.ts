import { FetchError } from 'expo/src/winter/fetch/FetchErrors';

import { GRAPHQL_URL } from '../../lib/tcgdex/graphql';
import { DAY_MS } from '../../lib/tcgdex/syncPlan';
import { useSyncStore } from '../../state/syncStore';
import { CATALOGUE_RECHECKED_KEY, getSetting } from '../appSettings';
import { isOnboarded, resyncSet, runOnboarding, runStartupSync } from '../catalogueSync';
import {
  fillSlot,
  own,
  openTestDb,
  seedBinder,
  seedCatalogue,
  type TestDb,
} from './helpers/nodeSqliteDb';

const NOW = new Date('2026-06-15T12:00:00Z');
const RECENT = '2026-05-01';
const OLD = '2020-01-01';
const HOUR_MS = 60 * 60 * 1000;
/** Mirrors the pause in catalogueSync.ts before onboarding retries failed sets. */
const RETRY_DELAY_MS = 3000;

const imageBase = (cardId: string, art = 'art') => `https://assets.tcgdex.net/en/${art}/${cardId}`;

type Failure = number | 'offline';

interface ServerCard {
  localId: string;
  name?: string;
  image?: string;
  /** Defaults to normal and holo, so a set is not taken for placeholder data. */
  variants?: Record<string, boolean>;
}

interface ServerSet {
  id: string;
  releaseDate?: string;
  series?: string;
  cards?: ServerCard[];
}

interface ServerOptions {
  sets?: ServerSet[];
  pocketSetIds?: string[];
  listFailure?: Failure;
  pocketFailure?: Failure;
  setFailure?: (setId: string) => Failure | undefined;
  cardsFailure?: (setId: string) => Failure | undefined;
  cardFailure?: (cardId: string) => Failure | undefined;
  priceKeys?: string[];
}

type RequestKind = 'list' | 'pocket' | 'set' | 'cards' | 'card';

const realFetch = global.fetch;

/** A fake TCGdex behind global.fetch that records what it was asked for. */
function fakeServer(options: ServerOptions = {}) {
  const sets = options.sets ?? [];
  const requests: { kind: RequestKind; id: string }[] = [];
  const json = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  const fail = (failure: Failure) => {
    if (failure === 'offline') throw new FetchError('The Internet connection appears to be offline.');
    return { ok: false, status: failure };
  };
  const answer = (kind: RequestKind, id: string, failure: Failure | undefined, body: () => unknown) => {
    requests.push({ kind, id });
    return failure === undefined ? json(body()) : fail(failure);
  };
  const flagsOf = (card: ServerCard) => card.variants ?? { normal: true, holo: true };
  const setOf = (id: string) => sets.find((s) => s.id === id);
  const brief = (id: string) => {
    const total = setOf(id)?.cards?.length ?? 1;
    return { id, name: `Set ${id}`, cardCount: { total, official: total } };
  };

  global.fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    if (url === GRAPHQL_URL) {
      const prefix = (JSON.parse(init?.body ?? '{}') as { variables: { prefix: string } }).variables.prefix;
      const setId = prefix.slice(0, -1);
      return answer('cards', setId, options.cardsFailure?.(setId), () => ({
        data: {
          cards: (setOf(setId)?.cards ?? []).map((card) => ({
            id: `${setId}-${card.localId}`,
            localId: card.localId,
            name: card.name ?? `Card ${card.localId}`,
            category: 'Pokemon',
            set: { id: setId },
            image: card.image ?? imageBase(`${setId}-${card.localId}`),
            variants: flagsOf(card),
          })),
        },
      }));
    }
    if (url.includes('/series/')) {
      return answer('pocket', 'tcgp', options.pocketFailure, () => ({
        id: 'tcgp',
        name: 'Pocket',
        sets: (options.pocketSetIds ?? ['A1']).map(brief),
      }));
    }
    if (url.endsWith('/sets')) {
      return answer('list', 'sets', options.listFailure, () => sets.map((s) => brief(s.id)));
    }
    const id = url.split('/').pop() as string;
    if (url.includes('/sets/')) {
      return answer('set', id, options.setFailure?.(id), () => ({
        ...brief(id),
        releaseDate: setOf(id)?.releaseDate ?? OLD,
        serie: { id: setOf(id)?.series ?? 'x', name: 'Series' },
        cards: [],
      }));
    }
    const setId = id.split('-')[0];
    const card = setOf(setId)?.cards?.find((c) => `${setId}-${c.localId}` === id);
    return answer('card', id, options.cardFailure?.(id), () => ({
      id,
      localId: id.split('-')[1],
      name: card?.name ?? id,
      category: 'Pokemon',
      set: { id: setId },
      variants: card ? flagsOf(card) : { normal: true, holo: true },
      pricing: {
        tcgplayer: Object.fromEntries(
          (options.priceKeys ?? ['normal']).map((key) => [key, { marketPrice: 1 }]),
        ),
      },
    }));
  }) as unknown as typeof fetch;

  return {
    asked: (kind: RequestKind) =>
      requests
        .filter((r) => r.kind === kind)
        .map((r) => r.id)
        .sort(),
    forget: () => {
      requests.length = 0;
    },
  };
}

interface SeededSet {
  id: string;
  releaseDate?: string;
  /** How many cards the set should have; defaults to the number stored. */
  total?: number;
  /** null = the set's cards were never downloaded. */
  ingested?: boolean;
  placeholder?: boolean;
  checkedDaysAgo?: number;
  cards?: {
    localId: string;
    image?: boolean;
    priceVariants?: string[];
    priceCheckedDaysAgo?: number;
  }[];
}

const daysAgo = (days: number) => NOW.getTime() - days * DAY_MS;

let t: TestDb;

/** By default a set is old, complete, has images and was never priced: nothing is due. */
function seed(...seeded: SeededSet[]): void {
  for (const set of seeded) {
    const cards = set.cards ?? [{ localId: '001' }];
    seedCatalogue(
      t.raw,
      [{ id: set.id, releaseDate: set.releaseDate ?? OLD }],
      cards.map((c) => ({
        id: `${set.id}-${c.localId}`,
        setId: set.id,
        number: c.localId,
        name: `Card ${c.localId}`,
        variants: ['normal'],
      })),
    );
    t.raw
      .prepare(
        'UPDATE sets SET total = ?, cards_ingested_at = ?, placeholder_flags = ?, variants_checked_at = ? WHERE id = ?',
      )
      .run(
        set.total ?? cards.length,
        set.ingested === false ? null : 1,
        set.placeholder ? 1 : 0,
        set.checkedDaysAgo == null ? null : daysAgo(set.checkedDaysAgo),
        set.id,
      );
    const update = t.raw.prepare(
      'UPDATE cards SET image_small_uri = ?, price_variants = ?, price_checked_at = ? WHERE id = ?',
    );
    for (const c of cards) {
      const id = `${set.id}-${c.localId}`;
      update.run(
        c.image === false ? null : `${imageBase(id)}/low.webp`,
        c.priceVariants ? JSON.stringify(c.priceVariants) : null,
        c.priceCheckedDaysAgo == null ? null : daysAgo(c.priceCheckedDaysAgo),
        id,
      );
    }
  }
}

const rows = (query: string) =>
  t.raw
    .prepare(query)
    .all()
    .map((row) => ({ ...(row as Record<string, unknown>) }));
const storedSetIds = () => rows('SELECT id FROM sets ORDER BY id').map((r) => r.id);
const recheckedAt = () => getSetting(t.db, CATALOGUE_RECHECKED_KEY);
const variantsOf = (cardId: string) =>
  JSON.parse(
    (t.raw.prepare('SELECT variants FROM cards WHERE id = ?').get(cardId) as { variants: string }).variants,
  ) as string[];

beforeEach(() => {
  t = openTestDb();
  useSyncStore.setState({
    phase: 'idle',
    message: null,
    done: 0,
    total: 0,
    failedSetIds: [],
    busySetIds: [],
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  global.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
  t.close();
});

describe('a startup sync and the user data', () => {
  const userData = () => ({
    binders: rows('SELECT * FROM binders ORDER BY id'),
    pages: rows('SELECT * FROM pages ORDER BY id'),
    slots: rows('SELECT * FROM slots ORDER BY id'),
    collection: rows('SELECT * FROM collection ORDER BY card_id, variant'),
    cardChoices: rows('SELECT id, manual_variants, colour_override FROM cards ORDER BY id'),
  });

  it('leaves it identical when the cards are rewritten and one is no longer listed', async () => {
    seed({
      id: 's1',
      releaseDate: RECENT,
      cards: [{ localId: '001' }, { localId: '002', priceVariants: [], priceCheckedDaysAgo: 8 }],
    });
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, 'b1-p0-s0', 's1-001', 'holofoil');
    fillSlot(t.raw, 'b1-p0-s4', 's1-002', 'reverseHolofoil');
    own(t.raw, 's1-001', 'holofoil', true);
    own(t.raw, 's1-002', 'reverseHolofoil');
    t.raw.exec(
      `UPDATE cards SET manual_variants = '["1stEditionHolofoil"]', colour_override = 'red' WHERE id = 's1-001'`,
    );
    t.raw.exec(`UPDATE cards SET colour_override = 'blue' WHERE id = 's1-002'`);
    const before = userData();
    // s1-002 is gone from TCGdex's set listing; s1-001 comes back renamed, redrawn and with other variants.
    const server = fakeServer({
      sets: [
        {
          id: 's1',
          releaseDate: RECENT,
          cards: [
            { localId: '001', name: 'Renamed', image: imageBase('s1-001', 'new'), variants: { normal: true } },
          ],
        },
      ],
      priceKeys: ['reverse-holofoil'],
    });

    await runStartupSync(t.db, NOW);

    expect(userData()).toEqual(before);
    // The sync really did rewrite the card, through both the set download and the card details.
    expect(rows("SELECT name, image_small_uri AS image FROM cards WHERE id = 's1-001'")).toEqual([
      { name: 'Renamed', image: `${imageBase('s1-001', 'new')}/low.webp` },
    ]);
    expect(server.asked('card')).toContain('s1-001');
    expect(variantsOf('s1-001')).toEqual(['holofoil', 'reverseHolofoil', '1stEditionHolofoil']);
    expect(rows("SELECT name FROM cards WHERE id = 's1-002'")).toEqual([{ name: 'Card 002' }]);
  });
});

describe('runStartupSync when the set listing fails', () => {
  it.each([
    ['the set list', { listFailure: 500 }],
    ['the Pocket lookup', { pocketFailure: 500 }],
    ['the set list, offline', { listFailure: 'offline' as const }],
  ])('still runs the later stages and returns to idle when %s fails', async (_case, failure) => {
    seed(
      { id: 'unsynced', ingested: false, total: 1, cards: [] },
      { id: 'recent', releaseDate: RECENT },
      { id: 'topup', placeholder: true },
    );
    const server = fakeServer({
      ...failure,
      sets: [
        { id: 'unsynced', cards: [{ localId: '001' }] },
        { id: 'recent', releaseDate: RECENT, cards: [{ localId: '001' }] },
        { id: 'topup', cards: [{ localId: '001' }] },
      ],
    });

    await expect(runStartupSync(t.db, NOW)).resolves.toBeUndefined();

    expect(server.asked('cards')).toContain('unsynced');
    expect(server.asked('cards')).toContain('recent');
    expect(server.asked('card')).toEqual(['topup-001']);
    expect(useSyncStore.getState()).toMatchObject({ phase: 'idle', message: null, busySetIds: [] });
  });
});

describe('daily re-check', () => {
  const recentServer = (options: ServerOptions = {}) =>
    fakeServer({ sets: [{ id: 's1', releaseDate: RECENT, cards: [{ localId: '001' }] }], ...options });

  it('runs when due and not again until 24 hours have passed', async () => {
    seed({ id: 's1', releaseDate: RECENT });
    const server = recentServer();

    await runStartupSync(t.db, NOW);
    expect(server.asked('cards')).toEqual(['s1']);
    expect(await recheckedAt()).toBe(NOW.toISOString());

    server.forget();
    await runStartupSync(t.db, new Date(NOW.getTime() + 23 * HOUR_MS));
    expect(server.asked('cards')).toEqual([]);

    await runStartupSync(t.db, new Date(NOW.getTime() + DAY_MS));
    expect(server.asked('cards')).toEqual(['s1']);
  });

  it.each<[string, ServerOptions]>([
    ['refreshing a set row', { setFailure: () => 500 }],
    ['downloading a set', { cardsFailure: () => 500 }],
    ['re-checking an unpriced card', { cardFailure: () => 500 }],
  ])('does not save its time when %s fails', async (_case, failure) => {
    seed({
      id: 's1',
      releaseDate: RECENT,
      cards: [{ localId: '001', priceVariants: [], priceCheckedDaysAgo: 8 }],
    });
    recentServer(failure);

    await runStartupSync(t.db, NOW);

    expect(await recheckedAt()).toBeNull();
  });

  it('re-downloads recent, incomplete and image-less sets and leaves complete old ones alone', async () => {
    seed(
      { id: 'complete' },
      { id: 'recent', releaseDate: RECENT },
      { id: 'short', total: 2 },
      { id: 'noimage', cards: [{ localId: '001', image: false }] },
    );
    const server = fakeServer({
      sets: ['complete', 'recent', 'short', 'noimage'].map((id) => ({ id, cards: [{ localId: '001' }] })),
    });

    await runStartupSync(t.db, NOW);

    expect(server.asked('cards')).toEqual(['noimage', 'recent', 'short']);
    expect(server.asked('set')).toEqual(['noimage', 'recent', 'short']);
  });

  it('re-opens the variant top-up of a recent set checked more than a week ago', async () => {
    seed(
      { id: 'week', releaseDate: RECENT, placeholder: true, checkedDaysAgo: 8 },
      { id: 'days', releaseDate: RECENT, placeholder: true, checkedDaysAgo: 6 },
      { id: 'old', releaseDate: OLD, placeholder: true, checkedDaysAgo: 30 },
    );
    const normalOnly = [{ localId: '001', variants: { normal: true } }];
    const server = fakeServer({
      sets: [
        { id: 'week', releaseDate: RECENT, cards: normalOnly },
        { id: 'days', releaseDate: RECENT, cards: normalOnly },
        { id: 'old', releaseDate: OLD, cards: normalOnly },
      ],
    });

    await runStartupSync(t.db, NOW);

    expect(server.asked('card')).toEqual(['week-001']);
  });

  it('asks again for an unpriced card only after a week', async () => {
    seed({
      id: 's1',
      cards: [
        { localId: '001', priceVariants: [], priceCheckedDaysAgo: 8 },
        { localId: '002', priceVariants: [], priceCheckedDaysAgo: 6 },
        { localId: '003', priceVariants: ['normal'], priceCheckedDaysAgo: 30 },
      ],
    });
    const server = fakeServer({
      sets: [{ id: 's1', cards: [{ localId: '001' }, { localId: '002' }, { localId: '003' }] }],
    });

    await runStartupSync(t.db, NOW);

    expect(server.asked('card')).toEqual(['s1-001']);
    expect(rows('SELECT card_id FROM card_prices')).toEqual([{ card_id: 's1-001' }]);
  });
});

describe('new sets at startup', () => {
  const sets: ServerSet[] = [
    { id: 'new', cards: [{ localId: '001' }] },
    { id: 'A1', series: 'tcgp', cards: [{ localId: '001' }] },
  ];

  it('stores a new set and never a Pocket set', async () => {
    const server = fakeServer({ sets, pocketSetIds: ['A1'] });

    await runStartupSync(t.db, NOW);

    expect(storedSetIds()).toEqual(['new']);
    expect(server.asked('set')).not.toContain('A1');
    expect(server.asked('cards')).not.toContain('A1');
    expect(rows('SELECT id FROM cards')).toEqual([{ id: 'new-001' }]);
  });

  it('stores nothing when the Pocket lookup fails', async () => {
    const server = fakeServer({ sets, pocketFailure: 500 });

    await runStartupSync(t.db, NOW);

    expect(storedSetIds()).toEqual([]);
    expect(server.asked('set')).toEqual([]);
    expect(server.asked('cards')).toEqual([]);
  });
});

describe('onboarding', () => {
  const sets: ServerSet[] = ['s1', 's2', 's3'].map((id) => ({ id, cards: [{ localId: '001' }] }));
  const onboard = async () => {
    jest.useFakeTimers();
    const work = runOnboarding(t.db);
    await jest.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    return work;
  };

  it('resumes without downloading finished sets again', async () => {
    seed({ id: 's1' });
    const server = fakeServer({ sets });

    await onboard();

    expect(server.asked('cards')).toEqual(['s2', 's3']);
    expect(await isOnboarded(t.db)).toBe(true);
  });

  it('retries a failed set and is done when the retry succeeds', async () => {
    let failures = 0;
    const server = fakeServer({
      sets,
      cardsFailure: (id) => (id === 's2' && failures++ === 0 ? 500 : undefined),
    });

    const result = await onboard();

    expect(server.asked('cards')).toEqual(['s1', 's2', 's2', 's3']);
    expect(result).toEqual({ failedSetIds: [], connectionLost: false });
    expect(await isOnboarded(t.db)).toBe(true);
  });

  it('retries a failing set only once and is not marked done', async () => {
    const server = fakeServer({ sets, cardsFailure: (id) => (id === 's2' ? 500 : undefined) });

    const result = await onboard();

    expect(server.asked('cards')).toEqual(['s1', 's2', 's2', 's3']);
    expect(result).toEqual({ failedSetIds: ['s2'], connectionLost: false });
    expect(useSyncStore.getState().failedSetIds).toEqual(['s2']);
    expect(await isOnboarded(t.db)).toBe(false);
    expect(await recheckedAt()).toBeNull();
  });
});

describe('resyncSet', () => {
  beforeEach(() => seed({ id: 's1' }));

  it('keeps the variants the user added, owns or has placed', async () => {
    t.raw.exec(`UPDATE cards SET manual_variants = '["unlimited"]'`);
    own(t.raw, 's1-001', '1stEditionNormal');
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, 'b1-p0-s0', 's1-001', 'reverseHolofoil');
    const server = fakeServer({ sets: [{ id: 's1', cards: [{ localId: '001' }] }] });

    await resyncSet(t.db, 's1');

    expect(variantsOf('s1-001')).toEqual([
      'normal',
      'holofoil',
      'reverseHolofoil',
      '1stEditionNormal',
      'unlimited',
    ]);
    expect(server.asked('card')).toEqual([]);
  });

  it('tops up the variants of a placeholder set', async () => {
    const server = fakeServer({
      sets: [{ id: 's1', cards: [{ localId: '001', variants: { normal: true } }] }],
      priceKeys: ['holofoil'],
    });

    await resyncSet(t.db, 's1');

    expect(server.asked('card')).toEqual(['s1-001']);
    expect(variantsOf('s1-001')).toEqual(['holofoil']);
    expect(useSyncStore.getState().busySetIds).toEqual([]);
  });

  it('does nothing while the set is busy', async () => {
    useSyncStore.getState().markBusy('s1');
    const server = fakeServer({ sets: [{ id: 's1', cards: [{ localId: '001' }] }] });

    await resyncSet(t.db, 's1');

    expect(server.asked('cards')).toEqual([]);
    expect(useSyncStore.getState().busySetIds).toEqual(['s1']);
  });
});

describe('daily re-check of unpriced cards', () => {
  const localIds = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(3, '0'));
  const seedUnpriced = (n: number) =>
    seed({
      id: 's1',
      cards: localIds(n).map((localId) => ({ localId, priceVariants: [], priceCheckedDaysAgo: 8 })),
    });
  const unpricedSets = (n: number): ServerSet[] => [
    { id: 's1', cards: localIds(n).map((localId) => ({ localId })) },
  ];
  /** The due cards are shuffled; the highest random value leaves every one in place. */
  const keepDueOrder = () => jest.spyOn(Math, 'random').mockReturnValue(1 - Number.EPSILON);

  it.each<[string, Failure]>([
    ['every card is refused', 429],
    ['the connection is lost', 'offline'],
  ])('stops after the first batch and does not count as done when %s', async (_case, failure) => {
    seedUnpriced(300);
    const server = fakeServer({ sets: unpricedSets(300), cardFailure: () => failure });

    await runStartupSync(t.db, NOW);

    expect(server.asked('card')).toHaveLength(60);
    expect(await recheckedAt()).toBeNull();
  });

  it('gets to the other cards over several starts when a full batch is refused every time', async () => {
    seedUnpriced(70);
    const refused = new Set(localIds(60).map((localId) => `s1-${localId}`));
    fakeServer({ sets: unpricedSets(70), cardFailure: (id) => (refused.has(id) ? 500 : undefined) });
    // A fixed sequence, so the test always sees the same orders.
    let state = 1;
    jest.spyOn(Math, 'random').mockImplementation(() => {
      state = (state * 48271) % 2147483647;
      return state / 2147483647;
    });

    for (let start = 0; start < 5; start++) await runStartupSync(t.db, NOW);

    expect(rows('SELECT card_id FROM card_prices ORDER BY card_id').map((r) => r.card_id)).toEqual(
      localIds(70)
        .slice(60)
        .map((localId) => `s1-${localId}`),
    );
  });

  it('counts as done when one card always answers 404', async () => {
    seedUnpriced(2);
    seed({ id: 's2', releaseDate: RECENT });
    const server = fakeServer({
      sets: [...unpricedSets(2), { id: 's2', releaseDate: RECENT, cards: [{ localId: '001' }] }],
      cardFailure: (id) => (id === 's1-001' ? 404 : undefined),
    });

    await runStartupSync(t.db, NOW);
    server.forget();
    await runStartupSync(t.db, new Date(NOW.getTime() + HOUR_MS));

    // Neither the recent set nor the dead card is asked for again.
    expect(server.asked('cards')).toEqual([]);
    expect(server.asked('card')).toEqual([]);
  });

  it('goes on past a batch that only answers 404', async () => {
    keepDueOrder();
    seedUnpriced(61);
    const server = fakeServer({
      sets: unpricedSets(61),
      cardFailure: (id) => (id === 's1-061' ? undefined : 404),
    });

    await runStartupSync(t.db, NOW);

    expect(server.asked('card')).toHaveLength(61);
    expect(rows('SELECT card_id FROM card_prices')).toEqual([{ card_id: 's1-061' }]);
    expect(await recheckedAt()).toBe(NOW.toISOString());
  });

  it('goes on past a batch where some cards arrived, but does not count as done', async () => {
    keepDueOrder();
    seedUnpriced(61);
    const server = fakeServer({
      sets: unpricedSets(61),
      cardFailure: (id) => (id === 's1-001' ? 429 : undefined),
    });

    await runStartupSync(t.db, NOW);

    expect(server.asked('card')).toHaveLength(61);
    expect(await recheckedAt()).toBeNull();
  });

  it('a missing card does not hide another card that was refused', async () => {
    seedUnpriced(3);
    fakeServer({
      sets: unpricedSets(3),
      cardFailure: (id) => ({ 's1-001': 404, 's1-002': 503 })[id],
    });

    await runStartupSync(t.db, NOW);

    expect(await recheckedAt()).toBeNull();
  });
});

describe('daily re-check when TCGdex has deleted a set', () => {
  const seedBoth = () => {
    seed({ id: 'gone', releaseDate: RECENT }, { id: 's2', releaseDate: RECENT });
    own(t.raw, 'gone-001', 'normal');
  };
  const sets: ServerSet[] = [{ id: 's2', releaseDate: RECENT, cards: [{ localId: '001' }] }];

  it('counts as done, and keeps the set and its cards on the device', async () => {
    seedBoth();
    const server = fakeServer({ sets, setFailure: (id) => (id === 'gone' ? 404 : undefined) });

    await runStartupSync(t.db, NOW);

    expect(server.asked('set')).toEqual(['gone', 's2']);
    expect(await recheckedAt()).toBe(NOW.toISOString());
    expect(storedSetIds()).toEqual(['gone', 's2']);
    expect(rows('SELECT id FROM cards ORDER BY id')).toEqual([{ id: 'gone-001' }, { id: 's2-001' }]);
    expect(rows('SELECT card_id FROM collection')).toEqual([{ card_id: 'gone-001' }]);

    server.forget();
    await runStartupSync(t.db, new Date(NOW.getTime() + HOUR_MS));
    expect(server.asked('set')).toEqual([]);
    expect(server.asked('cards')).toEqual([]);
  });

  it('does not count as done when another set row was refused', async () => {
    seedBoth();
    fakeServer({ sets, setFailure: (id) => (id === 'gone' ? 404 : 500) });

    await runStartupSync(t.db, NOW);

    expect(await recheckedAt()).toBeNull();
  });
});
