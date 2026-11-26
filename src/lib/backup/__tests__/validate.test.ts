import { getTableColumns, type Table } from 'drizzle-orm';

import { binders, collection, pages, slots } from '../../../db/schema';
import {
  BACKUP_FORMAT,
  CURRENT_SCHEMA_VERSION,
  MAX_BACKUP_BYTES,
  type BackupFile,
} from '../format';
import { buildBackup } from '../build';
import {
  BINDER_COLUMNS,
  COLLECTION_COLUMNS,
  PAGE_COLUMNS,
  SLOT_COLUMNS,
  parseBackup,
} from '../validate';

const NOT_OURS = "This file isn't a PokéBinder backup.";
const NEWER = 'This backup is from a newer version of the app. Update the app, then restore.';
const OLDER = "This backup is from an older version of the app and can't be restored.";
const TOO_LARGE = 'This file is too large to be a PokéBinder backup.';
const DAMAGED = 'This backup is damaged: ';

function validBackup(): BackupFile {
  return {
    format: BACKUP_FORMAT,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: '2026-11-25T10:00:00.000Z',
    reason: 'manual',
    appVersion: '1.0.0',
    summary: { binders: 1, cards: 2 },
    sets: [{ id: 'sv01', name: 'Scarlet & Violet', cardIds: ['sv01-001', 'sv01-002'] }],
    data: {
      binders: [
        {
          id: 'b1',
          name: 'Main binder',
          layout: '3x3',
          sort_strategy: 'custom',
          visual_theme: JSON.stringify({ accentColor: '#ff0000' }),
          variant_stacking: 1,
          created_at: 1_700_000_000_000,
          updated_at: 1_700_000_100_000,
        },
      ],
      pages: [
        { id: 'p1', binder_id: 'b1', page_index: 0 },
        { id: 'p2', binder_id: 'b1', page_index: 1 },
      ],
      slots: [
        {
          id: 's1',
          page_id: 'p1',
          slot_index: 0,
          card_id: 'sv01-001',
          variant: 'holofoil',
          quantity: 2,
          condition: 'NM',
        },
        {
          id: 's2',
          page_id: 'p1',
          slot_index: 8,
          card_id: null,
          variant: null,
          quantity: 1,
          condition: null,
        },
      ],
      collection: [
        { card_id: 'sv01-001', variant: 'holofoil', quantity_owned: 2 },
        { card_id: 'sv01-002', variant: 'normal', quantity_owned: 1 },
      ],
      manualVariants: [{ card_id: 'sv01-002', manual_variants: ['reverseHolofoil'] }],
      settings: { displayCurrency: 'EUR' },
    },
  };
}

function parse(backup: unknown) {
  return parseBackup(JSON.stringify(backup));
}

function expectReason(result: ReturnType<typeof parseBackup>, reason: string) {
  expect(result).toEqual({ ok: false, reason });
}

function expectDamaged(result: ReturnType<typeof parseBackup>) {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.reason.startsWith(DAMAGED)).toBe(true);
}

describe('parseBackup', () => {
  it('accepts a valid backup and maps snake_case to insert rows', () => {
    const result = parse(validBackup());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const binder = result.restore.binders[0];
    expect(binder.createdAt instanceof Date).toBe(true);
    expect(binder.createdAt.getTime()).toBe(1_700_000_000_000);
    expect(binder.variantStacking).toBe(true);
    expect(binder.visualTheme).toEqual({ accentColor: '#ff0000' });
    expect(binder.sortStrategy).toBe('custom');
    expect(result.restore.pages[1]).toEqual({ id: 'p2', binderId: 'b1', pageIndex: 1 });
    expect(result.restore.slots[1]).toEqual({
      id: 's2',
      pageId: 'p1',
      slotIndex: 8,
      cardId: null,
      variant: null,
      quantity: 1,
      condition: null,
    });
    expect(result.restore.collection[0]).toEqual({
      cardId: 'sv01-001',
      variant: 'holofoil',
      quantityOwned: 2,
    });
    expect(result.restore.manualVariants).toEqual([
      { cardId: 'sv01-002', variants: ['reverseHolofoil'] },
    ]);
    expect(result.restore.settings).toEqual([{ key: 'displayCurrency', value: 'EUR' }]);
    expect(result.restore.sets).toEqual(validBackup().sets);
    expect(result.backup.reason).toBe('manual');
  });

  it('buildBackup output round-trips through parseBackup', () => {
    const { data } = validBackup();
    const backup = buildBackup(
      {
        binders: data.binders,
        pages: data.pages,
        slots: data.slots,
        collection: data.collection,
        manualVariants: data.manualVariants,
        settings: [{ key: 'displayCurrency', value: 'EUR' }],
        cardSets: [{ card_id: 'sv01-001', set_id: 'sv01', set_name: 'Scarlet & Violet' }],
      },
      {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        reason: 'manual',
        now: new Date('2026-11-25T10:00:00.000Z'),
        appVersion: '1.0.0',
      },
    );
    expect(parse(backup).ok).toBe(true);
  });

  it('round-trips the largest values the app can store', () => {
    // Shaped like raw `SELECT *` rows: a typo'd CSV quantity and a name after many "(copy)" suffixes.
    const { data } = validBackup();
    const longName = 'Main binder' + ' (copy)'.repeat(85);
    expect(longName.length).toBeGreaterThan(600);
    const backup = buildBackup(
      {
        binders: [{ ...data.binders[0], name: longName }],
        pages: data.pages,
        slots: [{ ...data.slots[0], quantity: 1e15 }, data.slots[1]],
        collection: [{ ...data.collection[0], quantity_owned: 1e15 }, data.collection[1]],
        manualVariants: data.manualVariants,
        settings: [{ key: 'displayCurrency', value: 'EUR' }],
        cardSets: [{ card_id: 'sv01-001', set_id: 'sv01', set_name: 'Scarlet & Violet' }],
      },
      {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        reason: 'manual',
        now: new Date('2026-11-25T10:00:00.000Z'),
        appVersion: '1.0.0',
      },
    );
    const result = parse(backup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.binders[0].name).toBe(longName);
    expect(result.restore.slots[0].quantity).toBe(1e15);
    expect(result.restore.collection[0].quantityOwned).toBe(1e15);
  });

  it('rejects a binder name over 1000 characters', () => {
    const backup = validBackup();
    backup.data.binders[0].name = 'x'.repeat(1001);
    expectReason(parse(backup), `${DAMAGED}binders: name invalid.`);
  });

  it('rejects non-JSON', () => {
    expectReason(parseBackup('id,name\n1,x'), NOT_OURS);
  });

  it('rejects {} / [] / null', () => {
    expectReason(parseBackup('{}'), NOT_OURS);
    expectReason(parseBackup('[]'), NOT_OURS);
    expectReason(parseBackup('null'), NOT_OURS);
  });

  it('rejects wrong magic', () => {
    expectReason(parse({ ...validBackup(), format: 'some-other-app' }), NOT_OURS);
  });

  it('rejects a newer schemaVersion', () => {
    expectReason(parse({ ...validBackup(), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }), NEWER);
  });

  it('rejects version 5', () => {
    expectReason(parse({ ...validBackup(), schemaVersion: 5 }), OLDER);
  });

  it('rejects oversized text', () => {
    expectReason(parseBackup('x'.repeat(MAX_BACKUP_BYTES + 1)), TOO_LARGE);
  });

  it('rejects an unknown column', () => {
    const backup = validBackup();
    backup.data.binders[0] = { ...backup.data.binders[0], is_admin: 1 };
    expectDamaged(parse(backup));
  });

  it('rejects a __proto__ column', () => {
    const backup = validBackup();
    const text = JSON.stringify(backup).replace(
      '"page_index":0',
      '"page_index":0,"__proto__":{"x":1}',
    );
    expectDamaged(parseBackup(text));
  });

  it('rejects a timestamp beyond the Date range', () => {
    const tooLate = 8.64e15 + 1;
    const created = validBackup();
    created.data.binders[0].created_at = tooLate;
    expectReason(parse(created), `${DAMAGED}binders: created_at invalid.`);
    const updated = validBackup();
    updated.data.binders[0].updated_at = 9_000_000_000_000_000;
    expectReason(parse(updated), `${DAMAGED}binders: updated_at invalid.`);
  });

  it('rejects a bad layout', () => {
    const backup = validBackup();
    backup.data.binders[0].layout = '5x5';
    expectDamaged(parse(backup));
  });

  it('rejects a non-integer quantity', () => {
    const backup = validBackup();
    backup.data.slots[0].quantity = 1.5;
    expectDamaged(parse(backup));
  });

  it('rejects quantity 0', () => {
    const backup = validBackup();
    backup.data.collection[0].quantity_owned = 0;
    expectDamaged(parse(backup));
  });

  it('rejects a slot index beyond the layout', () => {
    const backup = validBackup();
    backup.data.slots[1].slot_index = 9;
    const result = parse(backup);
    expectReason(result, `${DAMAGED}slots: slot_index out of range.`);
  });

  it('rejects a slot pointing at a missing page', () => {
    const backup = validBackup();
    backup.data.slots[0].page_id = 'nope';
    expectDamaged(parse(backup));
  });

  it('rejects duplicate page_index in a binder', () => {
    const backup = validBackup();
    backup.data.pages[1].page_index = 0;
    expectDamaged(parse(backup));
  });

  it('rejects a page whose binder is missing', () => {
    const backup = validBackup();
    backup.data.pages[1].binder_id = 'nope';
    expectReason(parse(backup), `${DAMAGED}pages: binder_id not found.`);
  });

  it('rejects a duplicate binder id', () => {
    const backup = validBackup();
    backup.data.binders.push({ ...backup.data.binders[0] });
    expectReason(parse(backup), `${DAMAGED}binders: duplicate id.`);
  });

  it('rejects a duplicate collection card and variant', () => {
    const backup = validBackup();
    backup.data.collection.push({ ...backup.data.collection[0], quantity_owned: 5 });
    expectReason(parse(backup), `${DAMAGED}collection: duplicate card_id and variant.`);
  });

  it('rejects a negative slot index', () => {
    const backup = validBackup();
    backup.data.slots[1].slot_index = -1;
    expectReason(parse(backup), `${DAMAGED}slots: slot_index out of range.`);
  });

  it('caps page_index below 100,000', () => {
    const highest = validBackup();
    highest.data.pages[1].page_index = 99_999;
    expect(parse(highest).ok).toBe(true);
    const tooHigh = validBackup();
    tooHigh.data.pages[1].page_index = 100_000;
    expectReason(parse(tooHigh), `${DAMAGED}pages: page_index invalid.`);
  });

  it('rejects an empty pocket with a variant', () => {
    const backup = validBackup();
    backup.data.slots[1].variant = 'normal';
    expectDamaged(parse(backup));
  });

  it('rejects an unknown slot or collection variant', () => {
    const slot = validBackup();
    slot.data.slots[0].variant = 'Fake1';
    expectReason(parse(slot), `${DAMAGED}slots: variant invalid.`);
    const owned = validBackup();
    owned.data.collection[1].variant = 'Fake1';
    expectReason(parse(owned), `${DAMAGED}collection: variant invalid.`);
  });

  it('rejects an unknown manual variant', () => {
    const backup = validBackup();
    backup.data.manualVariants[0].manual_variants = ['shinyGold'];
    expectDamaged(parse(backup));
  });

  it('rejects a visual_theme with an extra key', () => {
    const backup = validBackup();
    // A valid accentColor, so the unknown key is what fails (not the hex check).
    backup.data.binders[0].visual_theme = JSON.stringify({ accentColor: '#ffffff', script: 'x' });
    expectReason(parse(backup), `${DAMAGED}binders: visual_theme unknown key.`);
  });

  it('accepts a 6- or 8-digit hex accentColor', () => {
    const backup = validBackup();
    backup.data.binders[0].visual_theme = JSON.stringify({ accentColor: '#A1b2C3d4' });
    const result = parse(backup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.binders[0].visualTheme).toEqual({ accentColor: '#A1b2C3d4' });
  });

  it('rejects an accentColor that is not a hex colour', () => {
    for (const accentColor of ['red', '#fff', '#ff00001', 'url(https://x.example)', '#gg0000']) {
      const backup = validBackup();
      backup.data.binders[0].visual_theme = JSON.stringify({ accentColor });
      expectReason(parse(backup), `${DAMAGED}binders: visual_theme invalid.`);
    }
  });

  it('drops coverImageUri on restore', () => {
    const backup = validBackup();
    backup.data.binders[0].visual_theme = JSON.stringify({
      coverImageUri: 'https://beacon.example/pixel.png',
      accentColor: '#ff0000',
    });
    const result = parse(backup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.binders[0].visualTheme).toEqual({ accentColor: '#ff0000' });
  });

  it('never echoes file content in the damaged detail', () => {
    const backup = validBackup();
    backup.data.binders[0].layout = 'SECRET-LAYOUT';
    const result = parse(backup);
    expectDamaged(result);
    if (!result.ok) expect(result.reason).not.toContain('SECRET');
  });

  it('drops sync bookkeeping settings', () => {
    const backup = validBackup();
    backup.data.settings = { displayCurrency: 'USD', catalogueOnboardedAt: '123' };
    const result = parse(backup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.settings).toEqual([{ key: 'displayCurrency', value: 'USD' }]);
  });
});

// A schema change without a matching validator change would make every new
// backup fail with "unknown column", so the two lists must stay in step.
function sqlColumnNames(table: Table): string[] {
  return Object.values(getTableColumns(table))
    .map((column) => column.name)
    .sort();
}

describe('validator column lists', () => {
  it.each([
    ['binders', binders, BINDER_COLUMNS],
    ['pages', pages, PAGE_COLUMNS],
    ['slots', slots, SLOT_COLUMNS],
    ['collection', collection, COLLECTION_COLUMNS],
  ] as const)('%s matches src/db/schema.ts', (_name, table, columns) => {
    expect([...columns].sort()).toEqual(sqlColumnNames(table));
  });
});
