import { binderPockets, collectionRows, openTestDb, own, seedCatalogue, type SeedCatalogueCard, type TestDb } from './helpers/nodeSqliteDb';
import {
  ALREADY_IN_BINDER_MESSAGE,
  addTemplateExtra,
  clearCatalogueCache,
  createTemplateBinder,
  removeTemplateExtra,
} from '../templateService';
import { parseTemplateScope, type TemplateScope } from '../../lib/template/scope';
import { UserFacingError } from '../../lib/userFacingError';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  clearCatalogueCache();
  t = openTestDb();
  seedCatalogue(
    t.raw,
    [
      { id: 'old', releaseDate: '2018-01-01' },
      { id: 'new', releaseDate: '2020-01-01' },
    ],
    [
      card('a-1', 'old', 'Ann', ['normal']),
      card('a-2', 'new', 'Ann', ['normal']),
      card('x-1', 'old', 'Bob', ['normal', 'holofoil']),
      card('x-2', 'new', 'Bob', ['normal']),
      card('x-3', 'new', 'Bob', []),
      { id: 'pk-1', setId: 'old', number: '010', name: 'Pikachu', dexIds: [25], variants: ['normal', 'holofoil'] },
      { id: 'pk-2', setId: 'new', number: '011', name: 'Pikachu', dexIds: [25], variants: ['normal'] },
    ],
  );
});
afterEach(() => t.close());

function card(id: string, setId: string, illustrator: string, variants: string[]): SeedCatalogueCard {
  return { id, setId, number: id.replace(/\D/g, '').padStart(3, '0'), name: `Card ${id}`, illustrator, variants };
}

async function makeBinder(scope: TemplateScope): Promise<string> {
  return createTemplateBinder(t.db, { name: 'B', layout: '3x3', scope });
}
const artist: TemplateScope = { type: 'artist', artist: 'Ann', extras: [] };
const scopeOf = (id: string) =>
  parseTemplateScope((t.raw.prepare('SELECT template_scope AS s FROM binders WHERE id = ?').get(id) as { s: string }).s);
const updatedAt = (id: string) =>
  Number((t.raw.prepare('SELECT updated_at AS u FROM binders WHERE id = ?').get(id) as { u: number }).u);
const keyed = (id: string) => binderPockets(t.raw, id).filter((p) => p.card_id !== null);
const backdate = (id: string) => t.raw.prepare('UPDATE binders SET updated_at = 1 WHERE id = ?').run(id);

describe('addTemplateExtra', () => {
  it('adds an extra as a new pocket at the end', async () => {
    const id = await makeBinder(artist);
    backdate(id);
    await addTemplateExtra(t.db, id, 'x-2', null);
    expect(keyed(id).map((p) => p.card_id)).toEqual(['a-1', 'a-2', 'x-2']);
    expect(updatedAt(id)).toBeGreaterThan(1);
    expect(scopeOf(id)).toEqual({ ...artist, extras: [{ cardId: 'x-2', variant: null }] });
  });

  it('master mode adds one pocket per chosen variant', async () => {
    const id = await makeBinder({ type: 'pokemon', dex: 25, mode: 'master', extras: [] });
    // x-1 is not Pikachu, so it is outside the scope and becomes an extra
    await addTemplateExtra(t.db, id, 'x-1', 'normal');
    await addTemplateExtra(t.db, id, 'x-1', 'holofoil');
    expect(keyed(id).slice(-2).map((p) => `${p.card_id}:${p.variant}`)).toEqual(['x-1:normal', 'x-1:holofoil']);
  });

  it('master mode adds one variant-less pocket for a card with no variants', async () => {
    const id = await makeBinder({ type: 'pokemon', dex: 25, mode: 'master', extras: [] });
    await addTemplateExtra(t.db, id, 'x-3', null);
    expect(keyed(id).slice(-1)[0]).toMatchObject({ card_id: 'x-3', variant: null });
  });

  it('complete mode refuses a non-null variant', async () => {
    const id = await makeBinder({ type: 'pokemon', dex: 25, mode: 'complete', extras: [] });
    const before = keyed(id).length;
    await expect(addTemplateExtra(t.db, id, 'x-1', 'normal')).rejects.toThrow(Error);
    expect(keyed(id)).toHaveLength(before);
  });

  it('master mode refuses a variant the card lacks', async () => {
    const id = await makeBinder({ type: 'pokemon', dex: 25, mode: 'master', extras: [] });
    const before = keyed(id).length;
    await expect(addTemplateExtra(t.db, id, 'x-2', 'holofoil')).rejects.toThrow(Error);
    await expect(addTemplateExtra(t.db, id, 'x-1', null)).rejects.toThrow(Error);
    expect(keyed(id)).toHaveLength(before);
    expect((scopeOf(id) as { extras: unknown[] }).extras).toEqual([]);
  });

  it('refuses a card already in scope', async () => {
    const id = await makeBinder(artist);
    await expect(addTemplateExtra(t.db, id, 'a-1', null)).rejects.toThrow(new UserFacingError(ALREADY_IN_BINDER_MESSAGE));
    expect(ALREADY_IN_BINDER_MESSAGE).toBe('Already in this binder.');
  });

  it('refuses the same extra twice', async () => {
    const id = await makeBinder(artist);
    await addTemplateExtra(t.db, id, 'x-2', null);
    const err = await addTemplateExtra(t.db, id, 'x-2', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UserFacingError);
    expect((err as Error).message).toBe('Already in this binder.');
  });

  it('two calls started together leave exactly one pocket', async () => {
    const id = await makeBinder(artist);
    const results = await Promise.allSettled([
      addTemplateExtra(t.db, id, 'x-2', null),
      addTemplateExtra(t.db, id, 'x-2', null),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(keyed(id).filter((p) => p.card_id === 'x-2')).toHaveLength(1);
    expect((scopeOf(id) as { extras: unknown[] }).extras).toHaveLength(1);
  });

  it('refuses at 500 extras', async () => {
    const extras = Array.from({ length: 500 }, (_, i) => ({ cardId: `ghost-${i}`, variant: null }));
    const id = await makeBinder({ ...artist, extras });
    await expect(addTemplateExtra(t.db, id, 'x-2', null)).rejects.toThrow(
      new UserFacingError('This binder already has 500 added cards.'),
    );
  });

  it('refuses set and Pokédex templates and collection binders', async () => {
    const setId = await makeBinder({ type: 'set', setId: 'old', mode: 'complete' });
    const dexId = await makeBinder({ type: 'pokedex', from: 25, to: 25 });
    t.raw
      .prepare(
        `INSERT INTO binders (id, name, kind, layout, sort_strategy, visual_theme, created_at, updated_at)
         VALUES ('col', 'C', 'collection', '3x3', 'custom', 'classic', 1, 1)`,
      )
      .run();
    for (const id of [setId, dexId, 'col']) {
      await expect(addTemplateExtra(t.db, id, 'x-2', null)).rejects.toThrow(Error);
    }
  });
});

describe('removeTemplateExtra', () => {
  it('removes an extra, leaving an empty pocket and later positions intact', async () => {
    const id = await makeBinder(artist);
    await addTemplateExtra(t.db, id, 'x-2', null);
    await addTemplateExtra(t.db, id, 'x-3', null);
    own(t.raw, 'x-2', 'normal');
    t.raw.prepare('UPDATE slots SET seen_card_id = card_id WHERE card_id = ?').run('x-2');
    const pockets = binderPockets(t.raw, id);
    const slotId = pockets[2].id;
    expect(pockets[2].card_id).toBe('x-2');
    backdate(id);
    await removeTemplateExtra(t.db, id, slotId);
    const after = binderPockets(t.raw, id);
    expect(after[2]).toMatchObject({ id: slotId, card_id: null, variant: null });
    expect(after[3].card_id).toBe('x-3');
    const row = t.raw.prepare('SELECT seen_card_id AS s FROM slots WHERE id = ?').get(slotId) as { s: string | null };
    expect(row.s).toBeNull();
    expect(scopeOf(id)).toEqual({ ...artist, extras: [{ cardId: 'x-3', variant: null }] });
    expect(collectionRows(t.raw)).toHaveLength(1);
    expect(updatedAt(id)).toBeGreaterThan(1);
  });

  it('refuses to remove an in-scope pocket', async () => {
    const id = await makeBinder(artist);
    const slotId = binderPockets(t.raw, id)[0].id;
    await expect(removeTemplateExtra(t.db, id, slotId)).rejects.toThrow(Error);
    expect(binderPockets(t.raw, id)[0].card_id).toBe('a-1');
  });

  it('refuses an extra that has since entered scope', async () => {
    const id = await makeBinder(artist);
    await addTemplateExtra(t.db, id, 'x-2', null);
    t.raw.prepare("UPDATE cards SET illustrator = 'Ann' WHERE id = 'x-2'").run();
    t.raw.prepare("UPDATE sets SET cards_ingested_at = 2 WHERE id = 'new'").run();
    const slotId = binderPockets(t.raw, id).find((p) => p.card_id === 'x-2')!.id;
    await expect(removeTemplateExtra(t.db, id, slotId)).rejects.toThrow(Error);
    expect(binderPockets(t.raw, id).find((p) => p.id === slotId)!.card_id).toBe('x-2');
  });

  it('decides from the scope stored inside the transaction, not the pre-transaction load', async () => {
    const id = await makeBinder(artist);
    await addTemplateExtra(t.db, id, 'x-2', null);
    const slotId = binderPockets(t.raw, id).find((p) => p.card_id === 'x-2')!.id;
    // The removal reads the catalogue asynchronously; a competing write lands in that window and
    // drops the extra from the stored scope, so this pocket is no longer a removable extra.
    const removal = removeTemplateExtra(t.db, id, slotId);
    t.raw.prepare('UPDATE binders SET template_scope = ? WHERE id = ?').run(JSON.stringify(artist), id);
    await expect(removal).rejects.toThrow(Error);
    expect(binderPockets(t.raw, id).find((p) => p.id === slotId)!.card_id).toBe('x-2');
  });

  it('refuses a slot from another binder', async () => {
    const id = await makeBinder(artist);
    const other = await makeBinder(artist);
    await addTemplateExtra(t.db, other, 'x-2', null);
    const slotId = binderPockets(t.raw, other).find((p) => p.card_id === 'x-2')!.id;
    await expect(removeTemplateExtra(t.db, id, slotId)).rejects.toThrow(Error);
  });
});
