import { BACKUP_FORMAT, CURRENT_SCHEMA_VERSION, type BackupData } from '../format';
import { parseBackup } from '../validate';
import { withFullPages } from './helpers/fullPages';

function backupFile(schemaVersion: number, data: BackupData) {
  const file = {
    format: BACKUP_FORMAT,
    schemaVersion,
    createdAt: '2026-11-25T10:00:00.000Z',
    reason: 'manual',
    appVersion: '1.0.0',
    summary: { binders: data.binders.length, cards: 0 },
    sets: [],
    data,
  };
  return withFullPages(file) as typeof file;
}

function templateBackup(templateScope: unknown) {
  return backupFile(CURRENT_SCHEMA_VERSION, {
    binders: [
      {
        id: 'b1',
        name: 'Template',
        layout: '3x3',
        sort_strategy: 'custom',
        visual_theme: null,
        variant_stacking: 0,
        created_at: 1,
        updated_at: 2,
        kind: 'template',
        template_scope: templateScope as string,
        group_order: null,
      },
    ],
    pages: [{ id: 'p1', binder_id: 'b1', page_index: 0 }],
    slots: [
      {
        id: 's1',
        page_id: 'p1',
        slot_index: 0,
        card_id: null,
        variant: null,
        condition: null,
        dex_number: 25,
        seen_card_id: null,
      },
    ],
    collection: [],
    manualVariants: [],
    colourOverrides: [],
    settings: {},
  });
}

function expectDamaged(result: ReturnType<typeof parseBackup>) {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.reason).toContain('This backup is damaged');
}

describe('parseBackup template scope shapes', () => {
  it.each([
    ['set scope with an extra key', { type: 'set', setId: 'sv01', mode: 'complete', extra: true }],
    ['set scope with an unknown mode', { type: 'set', setId: 'sv01', mode: 'everything' }],
    ['set scope with a numeric set id', { type: 'set', setId: 5, mode: 'complete' }],
    ['pokedex scope with a string bound', { type: 'pokedex', from: '1', to: 151 }],
    ['pokedex scope with an inverted range', { type: 'pokedex', from: 151, to: 1 }],
    ['pokedex scope with a fractional bound', { type: 'pokedex', from: 1.5, to: 3 }],
    ['pokedex scope missing a bound', { type: 'pokedex', from: 1 }],
    ['artist scope with a non-string artist', { type: 'artist', artist: 42 }],
    ['artist scope with an empty artist', { type: 'artist', artist: '' }],
    ['scope that is a JSON array', [{ type: 'artist', artist: 'X' }]],
    ['scope that is JSON null', null],
  ])('rejects a template binder whose %s', (_label, scope) => {
    expectDamaged(parseBackup(JSON.stringify(templateBackup(JSON.stringify(scope)))));
  });

  it('rejects a scope carrying a __proto__ key', () => {
    const scopeText = '{"type":"artist","artist":"X","__proto__":{"a":1}}';
    expectDamaged(parseBackup(JSON.stringify(templateBackup(scopeText))));
  });

  it('accepts a well-formed scope in the same file shape, so the rejections are about the scope', () => {
    const scopeText = JSON.stringify({ type: 'pokedex', from: 1, to: 151 });
    const result = parseBackup(JSON.stringify(templateBackup(scopeText)));
    expect(result.ok).toBe(true);
  });
});

describe('parseBackup of an older (v8) backup', () => {
  it('restores every binder as a collection binder with no scope and pockets without template data', () => {
    const v8 = backupFile(8, {
      binders: [
        {
          id: 'b1',
          name: 'Old',
          layout: '3x3',
          sort_strategy: 'custom',
          visual_theme: null,
          variant_stacking: 0,
          created_at: 1,
          updated_at: 2,
        },
      ],
      pages: [{ id: 'p1', binder_id: 'b1', page_index: 0 }],
      slots: [
        { id: 's1', page_id: 'p1', slot_index: 0, card_id: 'sv01-001', variant: 'normal', condition: null },
      ],
      collection: [],
      manualVariants: [],
      colourOverrides: [],
      settings: {},
    });
    v8.sets = [{ id: 'sv01', name: 'Set', cardIds: ['sv01-001'] }] as never[];

    const result = parseBackup(JSON.stringify(v8));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.binders[0]).toMatchObject({ kind: 'collection', templateScope: null });
    expect(result.restore.slots[0]).toMatchObject({
      cardId: 'sv01-001',
      dexNumber: null,
      seenCardId: null,
    });
  });
});

describe('parseBackup of flexible template scopes', () => {
  it('restores an older (v11) artist scope with no extras as an empty extras list', () => {
    const file = templateBackup(JSON.stringify({ type: 'artist', artist: 'Ken Sugimori' }));
    file.schemaVersion = 11;
    // Only Pokédex pockets carry a dex number.
    file.data.slots[0].dex_number = null;

    const result = parseBackup(JSON.stringify(file));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.binders[0].templateScope).toEqual({
      type: 'artist',
      artist: 'Ken Sugimori',
      extras: [],
    });
  });

  const extra = (cardId: string) => ({ cardId, variant: null });
  it.each([
    [
      'a duplicate extra',
      { type: 'artist', artist: 'X', extras: [extra('s1-001'), extra('s1-001')] },
    ],
    [
      'a variant on an artist extra',
      { type: 'artist', artist: 'X', extras: [{ cardId: 's1-001', variant: 'normal' }] },
    ],
    [
      '501 extras',
      {
        type: 'artist',
        artist: 'X',
        extras: Array.from({ length: 501 }, (_, i) => extra(`s1-${i}`)),
      },
    ],
  ])('refuses a current-version file with %s', (_label, scope) => {
    expectDamaged(parseBackup(JSON.stringify(templateBackup(JSON.stringify(scope)))));
  });
});
