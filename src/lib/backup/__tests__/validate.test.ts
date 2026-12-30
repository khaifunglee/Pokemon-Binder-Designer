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
import { emptySlot, withFullPages } from './helpers/fullPages';

const NOT_OURS = "This file isn't a Grail Pages backup.";
const NEWER = 'This backup is from a newer version of the app. Update the app, then restore.';
const OLDER = "This backup is from an older version of the app and can't be restored.";
const TOO_LARGE = 'This file is too large to be a Grail Pages backup.';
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
          kind: 'collection',
          template_scope: null,
          group_order: null,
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
          condition: 'NM',
          dex_number: null,
          seen_card_id: null,
        },
        {
          id: 's2',
          page_id: 'p1',
          slot_index: 8,
          card_id: null,
          variant: null,
          condition: null,
          dex_number: null,
          seen_card_id: null,
        },
      ],
      collection: [
        { card_id: 'sv01-001', variant: 'holofoil', has_spares: 1 },
        { card_id: 'sv01-002', variant: 'normal', has_spares: 0 },
      ],
      manualVariants: [{ card_id: 'sv01-002', manual_variants: ['reverseHolofoil'] }],
      colourOverrides: [],
      settings: { displayCurrency: 'EUR' },
    },
  };
}

/** validBackup with every page full, for tests that edit the JSON text directly. */
function fullValidBackup(): BackupFile {
  return withFullPages(validBackup()) as BackupFile;
}

function parse(backup: unknown) {
  return parseBackup(JSON.stringify(withFullPages(backup)));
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
      condition: null,
      dexNumber: null,
      seenCardId: null,
    });
    expect(result.restore.collection[0]).toEqual({
      cardId: 'sv01-001',
      variant: 'holofoil',
      hasSpares: true,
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
        colourOverrides: data.colourOverrides,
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
    // Shaped like raw `SELECT *` rows: a name after many "(copy)" suffixes.
    const { data } = validBackup();
    const longName = 'Main binder' + ' (copy)'.repeat(85);
    expect(longName.length).toBeGreaterThan(600);
    const backup = buildBackup(
      {
        binders: [{ ...data.binders[0], name: longName }],
        pages: data.pages,
        slots: data.slots,
        collection: data.collection,
        manualVariants: data.manualVariants,
        colourOverrides: data.colourOverrides,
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
  });

  it('rejects has_spares other than 0 or 1', () => {
    const backup = validBackup();
    backup.data.collection[0].has_spares = 2;
    expectReason(parse(backup), `${DAMAGED}collection: has_spares invalid.`);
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
    const text = JSON.stringify(fullValidBackup()).replace(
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

  it('accepts a 4x3 binder with 12 pockets per page and rejects pocket 12', () => {
    const accepted = validBackup();
    accepted.data.binders[0].layout = '4x3';
    accepted.data.slots[1].slot_index = 11;
    const result = parse(accepted);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.restore.binders[0].layout).toBe('4x3');
    // Every page is filled to 12 pockets (a 3x3 backup would fill only 9).
    if (result.ok) expect(result.restore.slots.filter((slot) => slot.pageId === 'p1')).toHaveLength(12);

    const rejected = validBackup();
    rejected.data.binders[0].layout = '4x3';
    rejected.data.slots[1].slot_index = 12;
    expectReason(parse(rejected), `${DAMAGED}slots: slot_index out of range.`);
  });

  it('rejects a current-version slot that still has a quantity column', () => {
    const backup = validBackup();
    backup.data.slots[0].quantity = 1;
    expectReason(parse(backup), `${DAMAGED}slots: unknown column.`);
  });

  it('rejects a current-version collection row that still has quantity_owned', () => {
    const backup = validBackup();
    backup.data.collection[0].quantity_owned = 1;
    expectReason(parse(backup), `${DAMAGED}collection: unknown column.`);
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
    backup.data.collection.push({ ...backup.data.collection[0], has_spares: 0 });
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

  it('restores a boolean setting stored as "false"', () => {
    const backup = validBackup();
    backup.data.settings = { placeMarksOwned: 'false' };
    const result = parse(backup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.settings).toEqual([{ key: 'placeMarksOwned', value: 'false' }]);
  });

  it('treats a boolean setting that is not "true" or "false" as damaged', () => {
    const backup = validBackup();
    backup.data.settings = { showVariantBadges: 'yes' };
    expectDamaged(parse(backup));
  });
});

// A schema change without a matching validator change would make every new
// backup fail with "unknown column", so the two lists must stay in step.
function sqlColumnNames(table: Table): string[] {
  return Object.values(getTableColumns(table))
    .map((column) => column.name)
    .sort();
}

/** validBackup() as the v7 app wrote it: counts always 1, plus has_spares. */
function v7Backup(): BackupFile {
  const backup = validBackup();
  backup.schemaVersion = 7;
  backup.data.slots = backup.data.slots.map((slot) => ({ ...slot, quantity: 1 }));
  backup.data.collection = backup.data.collection.map((row) => ({ ...row, quantity_owned: 1 }));
  return backup;
}

/** validBackup() as the v6 app wrote it: copy counts, no has_spares column. */
function v6Backup(): BackupFile {
  const backup = validBackup();
  backup.schemaVersion = 6;
  backup.data.slots = backup.data.slots.map((slot) => ({ ...slot, quantity: 1 }));
  backup.data.collection = backup.data.collection.map(({ has_spares, ...row }) => ({
    ...row,
    quantity_owned: has_spares === 1 ? 2 : 1,
  }));
  return backup;
}

describe('parseBackup: v7 files', () => {
  it('drops the count columns and restores everything else', () => {
    const result = ok(parse(v7Backup()));
    const current = ok(parse(validBackup()));
    expect(result.restore.slots).toEqual(current.restore.slots);
    expect(result.restore.collection).toEqual(current.restore.collection);
    expect(result.backup.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});

describe('parseBackup: v6 files', () => {
  it('upgrades counts above the old cap before validating them', () => {
    // A step 3 pre-update backup can hold more copies than the old 999 cap allowed.
    const backup = v6Backup();
    backup.data.slots[0].quantity = 5000;
    backup.data.collection[0].quantity_owned = 2000;
    const result = ok(parse(backup));
    expect(result.restore.slots[0]).toMatchObject({ id: 's1', cardId: 'sv01-001', variant: 'holofoil' });
    expect(result.restore.collection[0]).toEqual({
      cardId: 'sv01-001',
      variant: 'holofoil',
      hasSpares: true,
    });
    expect(result.backup.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('rejects an over-limit table before running the upgrade', () => {
    // Null rows would make the v6 upgrade throw, so the size message proves the check ran first.
    const backup = v6Backup();
    backup.data.slots = Array.from({ length: 100_001 }, () => null) as unknown as typeof backup.data.slots;
    expectReason(parse(backup), `${DAMAGED}slots: too many rows.`);
  });

  it('rejects a table that is not a list before running the upgrade', () => {
    const backup = v6Backup();
    (backup.data as unknown as Record<string, unknown>).pages = { length: 1 };
    expectReason(parse(backup), `${DAMAGED}pages: not a list.`);
  });

  it('keeps a filled pocket whose variant is null', () => {
    const backup = v6Backup();
    backup.data.slots[0].variant = null;
    const result = ok(parse(backup));
    expect(result.restore.slots[0]).toMatchObject({ id: 's1', cardId: 'sv01-001', variant: null });
  });
});

describe('template columns', () => {
  const setScope = { type: 'set', setId: 'sv01', mode: 'complete' };

  function withBinder(overrides: Record<string, unknown>) {
    const backup = validBackup();
    Object.assign(backup.data.binders[0], overrides);
    return parse(backup);
  }

  // Pokedex pockets only exist in a Pokedex template, so the binder is one.
  function withEmptyPocket(overrides: Record<string, unknown>) {
    const backup = validBackup();
    Object.assign(backup.data.binders[0], {
      kind: 'template',
      template_scope: JSON.stringify({ type: 'pokedex', from: 1, to: 151 }),
    });
    Object.assign(backup.data.slots[1], overrides);
    return parse(backup);
  }

  it('accepts a template binder with a valid scope and restores it as an object', () => {
    const result = withBinder({ kind: 'template', template_scope: JSON.stringify(setScope) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.binders[0]).toMatchObject({ kind: 'template', templateScope: setScope });
  });

  it('rejects an unknown kind', () => {
    expectDamaged(withBinder({ kind: 'other' }));
  });

  it('rejects a template binder without a scope', () => {
    expectDamaged(withBinder({ kind: 'template', template_scope: null }));
  });

  it('rejects a collection binder that carries a scope', () => {
    expectDamaged(withBinder({ kind: 'collection', template_scope: JSON.stringify(setScope) }));
  });

  it.each([
    ['not JSON', 'nope'],
    ['not a string', setScope],
    ['unknown type', JSON.stringify({ type: 'colour' })],
    ['extra key', JSON.stringify({ ...setScope, extra: 1 })],
  ])('rejects a scope that is %s', (_label, scope) => {
    expectDamaged(withBinder({ kind: 'template', template_scope: scope }));
  });

  it.each([0, 1.5, 10000, '25', -1])('rejects dex_number %p', (dexNumber) => {
    expectDamaged(withEmptyPocket({ dex_number: dexNumber }));
  });

  it('accepts a Pokedex pocket and restores dex_number', () => {
    const result = withEmptyPocket({ dex_number: 25 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.slots[1]).toMatchObject({ cardId: null, dexNumber: 25, seenCardId: null });
  });

  it('rejects a seen_card_id that is not an id', () => {
    expectDamaged(withEmptyPocket({ dex_number: 25, seen_card_id: '' }));
    expectDamaged(withEmptyPocket({ dex_number: 25, seen_card_id: 7 }));
  });

  it('accepts seen_card_id on a Pokedex pocket with no chase card', () => {
    const result = withEmptyPocket({ dex_number: 25, seen_card_id: 'sv01-002' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.slots[1]).toMatchObject({ dexNumber: 25, seenCardId: 'sv01-002' });
  });

  it('rejects seen_card_id on an empty pocket that has no dex_number', () => {
    expectDamaged(withEmptyPocket({ seen_card_id: 'sv01-002' }));
  });

  it('accepts seen_card_id on a pocket that holds a card', () => {
    const backup = validBackup();
    Object.assign(backup.data.binders[0], { kind: 'template', template_scope: JSON.stringify(setScope) });
    backup.data.slots[0].seen_card_id = 'sv01-001';
    expect(parse(backup).ok).toBe(true);
  });
});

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

// ---------------------------------------------------------------------------
// Untrusted-input hardening. A backup file can arrive from anyone, so these
// pin the exact outcome for hostile or malformed content.
// ---------------------------------------------------------------------------

type Loose = Record<string, unknown>;

/** Sets an own, enumerable key, so even "__proto__" is serialised as JSON data. */
function setOwn(target: object, key: string, value: unknown) {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function loose(value: object): Loose {
  return value as Loose;
}

function ok(result: ReturnType<typeof parseBackup>) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`expected ok, got: ${result.reason}`);
  return result;
}

function expectPrototypeClean() {
  const probe: Loose = {};
  expect(probe.polluted).toBeUndefined();
  expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(Array.prototype, 'polluted')).toBe(false);
}

const POISON = { polluted: 'yes' };

describe('parseBackup: prototype pollution', () => {
  afterEach(expectPrototypeClean);

  it.each(['__proto__', 'constructor', 'prototype'])(
    'ignores a top-level %s key without polluting',
    (key) => {
      const backup = validBackup();
      setOwn(backup, key, key === 'constructor' ? { prototype: POISON } : POISON);
      const result = ok(parse(backup));
      expect(loose(result.backup).polluted).toBeUndefined();
      expect(Object.keys(result.backup).sort()).toEqual(
        ['appVersion', 'createdAt', 'data', 'format', 'reason', 'schemaVersion', 'sets', 'summary'],
      );
    },
  );

  it('does not read format from a top-level __proto__ key', () => {
    const backup = loose(validBackup());
    delete backup.format;
    setOwn(backup, '__proto__', { format: BACKUP_FORMAT });
    expectReason(parse(backup), NOT_OURS);
  });

  it('does not read schemaVersion from a top-level __proto__ key', () => {
    const backup = loose(validBackup());
    delete backup.schemaVersion;
    setOwn(backup, '__proto__', { schemaVersion: CURRENT_SCHEMA_VERSION });
    expectReason(parse(backup), NOT_OURS);
  });

  it.each(['__proto__', 'constructor', 'prototype'])('ignores a %s key inside data', (key) => {
    const backup = validBackup();
    setOwn(backup.data, key, key === 'constructor' ? { prototype: POISON } : POISON);
    const result = ok(parse(backup));
    expect(Object.keys(result.backup.data).sort()).toEqual(
      ['binders', 'collection', 'colourOverrides', 'manualVariants', 'pages', 'settings', 'slots'],
    );
  });

  it('does not read a table from a __proto__ key inside data', () => {
    const backup = validBackup();
    const tables = loose(backup.data);
    const binderRows = tables.binders;
    delete tables.binders;
    setOwn(backup.data, '__proto__', { binders: binderRows });
    expectReason(parse(backup), `${DAMAGED}binders: not a list.`);
  });

  const rowCases: [string, (backup: BackupFile) => object][] = [
    ['binders', (backup) => backup.data.binders[0]],
    ['pages', (backup) => backup.data.pages[0]],
    ['slots', (backup) => backup.data.slots[0]],
    ['collection', (backup) => backup.data.collection[0]],
    ['manualVariants', (backup) => backup.data.manualVariants[0]],
    ['sets', (backup) => backup.sets[0]],
  ];

  describe.each(rowCases)('a %s row', (table, rowOf) => {
    it.each(['__proto__', 'constructor', 'prototype'])('rejects a %s column', (key) => {
      const backup = validBackup();
      setOwn(rowOf(backup), key, POISON);
      expectReason(parse(backup), `${DAMAGED}${table}: unknown column.`);
    });
  });

  it('does not accept a required column supplied through __proto__', () => {
    const backup = validBackup();
    const row = loose(backup.data.binders[0]);
    delete row.layout;
    setOwn(row, '__proto__', { layout: '3x3' });
    expectReason(parse(backup), `${DAMAGED}binders: layout missing.`);
  });

  it('does not read a setting from a __proto__ key in settings', () => {
    const backup = validBackup();
    backup.data.settings = {};
    setOwn(backup.data.settings, '__proto__', { displayCurrency: 'EUR' });
    expect(ok(parse(backup)).restore.settings).toEqual([]);
  });

  it.each(['__proto__', 'constructor', 'prototype'])('ignores a %s key in settings', (key) => {
    const backup = validBackup();
    setOwn(backup.data.settings, key, 'x');
    expect(ok(parse(backup)).restore.settings).toEqual([{ key: 'displayCurrency', value: 'EUR' }]);
  });

  it('rejects a setting value that is an object, even a poisoned one', () => {
    const backup = validBackup();
    loose(backup.data.settings).displayCurrency = POISON;
    expectReason(parse(backup), `${DAMAGED}settings: displayCurrency invalid.`);
  });

  it('does not read summary counts from a __proto__ key', () => {
    const backup = validBackup();
    backup.summary = {} as BackupFile['summary'];
    setOwn(backup.summary, '__proto__', { binders: 1, cards: 2 });
    expectReason(parse(backup), `${DAMAGED}file: summary invalid.`);
  });

  it.each(['__proto__', 'constructor', 'prototype'])(
    'drops a %s key in summary from the parsed result',
    (key) => {
      const backup = validBackup();
      setOwn(backup.summary, key, POISON);
      expect(ok(parse(backup)).backup.summary).toStrictEqual({ binders: 1, cards: 2 });
    },
  );

  it.each([
    '{"__proto__":{"polluted":"yes"}}',
    '{"constructor":{"prototype":{"polluted":"yes"}}}',
    '{"prototype":{"polluted":"yes"}}',
    '{"accentColor":"#ff0000","__proto__":{"accentColor":"#00ff00"}}',
  ])('rejects visual_theme %s as an unknown key', (theme) => {
    const backup = validBackup();
    backup.data.binders[0].visual_theme = theme;
    expectReason(parse(backup), `${DAMAGED}binders: visual_theme unknown key.`);
  });

  it('pollutes nothing when every container carries __proto__ at once', () => {
    const backup = validBackup();
    setOwn(backup, '__proto__', POISON);
    setOwn(backup.data, '__proto__', POISON);
    setOwn(backup.data.settings, '__proto__', POISON);
    setOwn(backup.summary, '__proto__', POISON);
    // Parsed for its side effects only; afterEach checks the prototypes.
    expect(parse(backup).ok).toBe(true);
  });
});

describe('parseBackup: duplicate JSON keys', () => {
  // JSON.parse keeps the last value for a repeated key. The validator sees only
  // that value, and restore writes the same parsed object, so there is no gap
  // between what is checked and what is stored.
  it('uses the last format value (accepts when the last one is ours)', () => {
    const text = JSON.stringify(fullValidBackup()).replace(
      '"format":"pokebinder-backup"',
      '"format":"something-else","format":"pokebinder-backup"',
    );
    expect(parseBackup(text).ok).toBe(true);
  });

  it('uses the last format value (rejects when the last one is not ours)', () => {
    const text = JSON.stringify(fullValidBackup()).replace(
      '"format":"pokebinder-backup"',
      '"format":"pokebinder-backup","format":"something-else"',
    );
    expectReason(parseBackup(text), NOT_OURS);
  });

  it('validates the last value of a repeated column', () => {
    const text = JSON.stringify(fullValidBackup()).replace(
      '"layout":"3x3"',
      '"layout":"3x3","layout":"5x5"',
    );
    expectReason(parseBackup(text), `${DAMAGED}binders: layout invalid.`);
  });

  it('restores the same last value it validated', () => {
    const text = JSON.stringify(fullValidBackup()).replace(
      '"layout":"3x3"',
      '"layout":"5x5","layout":"2x2"',
    );
    // 2x2 holds 4 pockets, so slot_index 8 proves the 2x2 layout was the one checked.
    expectReason(parseBackup(text), `${DAMAGED}slots: slot_index out of range.`);
  });

  it('does not count a repeated column as an unknown one', () => {
    const text = JSON.stringify(fullValidBackup()).replace(
      '"page_index":0',
      '"page_index":5,"page_index":0',
    );
    const result = ok(parseBackup(text));
    expect(result.restore.pages[0].pageIndex).toBe(0);
  });
});

/**
 * Gives every string field a value derived from `text`, keeping references intact.
 * The binder name and slot condition get `shownText` (they forbid control characters).
 */
function withEveryString(text: string, shownText = text): BackupFile {
  const backup = validBackup();
  const binderId = `${text}b`;
  const pageIds = [`${text}p1`, `${text}p2`];
  const cardIds = [`${text}c1`, `${text}c2`];
  backup.appVersion = text;
  backup.data.binders[0].id = binderId;
  backup.data.binders[0].name = shownText;
  backup.data.pages.forEach((page, index) => {
    page.id = pageIds[index];
    page.binder_id = binderId;
  });
  backup.data.slots.forEach((slot, index) => {
    slot.id = `${text}s${index}`;
    slot.page_id = pageIds[0];
  });
  backup.data.slots[0].card_id = cardIds[0];
  backup.data.slots[0].condition = shownText;
  backup.data.collection[0].card_id = cardIds[0];
  backup.data.collection[1].card_id = cardIds[1];
  backup.data.manualVariants[0].card_id = cardIds[1];
  backup.sets = [{ id: `${text}set`, name: text, cardIds }];
  return backup;
}

function expectEveryStringKept(text: string, shownText = text) {
  const result = ok(parse(withEveryString(text, shownText)));
  const { restore } = result;
  expect(result.backup.appVersion).toBe(text);
  expect(restore.binders[0].id).toBe(`${text}b`);
  expect(restore.binders[0].name).toBe(shownText);
  expect(restore.pages.map((page) => [page.id, page.binderId])).toEqual([
    [`${text}p1`, `${text}b`],
    [`${text}p2`, `${text}b`],
  ]);
  const listedSlots = restore.slots.filter((slot) => !slot.id.startsWith('fill-'));
  expect(listedSlots.map((slot) => [slot.id, slot.pageId])).toEqual([
    [`${text}s0`, `${text}p1`],
    [`${text}s1`, `${text}p1`],
  ]);
  expect(restore.slots[0].cardId).toBe(`${text}c1`);
  expect(restore.slots[0].condition).toBe(shownText);
  expect(restore.collection.map((row) => row.cardId)).toEqual([`${text}c1`, `${text}c2`]);
  expect(restore.manualVariants[0].cardId).toBe(`${text}c2`);
  expect(restore.sets).toEqual([
    { id: `${text}set`, name: text, cardIds: [`${text}c1`, `${text}c2`] },
  ]);
}

// Free-text fields are bound as SQL parameters on restore and rendered as plain
// React Native <Text>, so hostile-looking text is data and must survive unchanged.
const HOSTILE_TEXT = [
  "'; DROP TABLE binders; --",
  "1' OR '1'='1",
  '"); DELETE FROM slots; --',
  'x UNION SELECT * FROM cards',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  'javascript:alert(1)',
  '${7*7}{{7*7}}',
  '../../../etc/passwd',
  '%27%00%3C',
];

describe('parseBackup: SQL- and script-looking strings', () => {
  it.each(HOSTILE_TEXT)('keeps %j byte-for-byte in every free-text field', (text) => {
    expectEveryStringKept(text);
  });

  const payload = "'; DROP TABLE binders; --";
  const enumCases: [string, (backup: BackupFile) => void, string][] = [
    ['format', (backup) => setOwn(backup, 'format', payload), NOT_OURS],
    [
      'binder layout',
      (backup) => (backup.data.binders[0].layout = payload),
      `${DAMAGED}binders: layout invalid.`,
    ],
    [
      'binder sort_strategy',
      (backup) => (backup.data.binders[0].sort_strategy = payload),
      `${DAMAGED}binders: sort_strategy invalid.`,
    ],
    [
      'slot variant',
      (backup) => (backup.data.slots[0].variant = payload),
      `${DAMAGED}slots: variant invalid.`,
    ],
    [
      'collection variant',
      (backup) => (backup.data.collection[0].variant = payload),
      `${DAMAGED}collection: variant invalid.`,
    ],
    [
      'manual variant',
      (backup) => (backup.data.manualVariants[0].manual_variants = [payload]),
      `${DAMAGED}manualVariants: unknown variant.`,
    ],
    [
      'file reason',
      (backup) => setOwn(backup, 'reason', payload),
      `${DAMAGED}file: reason invalid.`,
    ],
    [
      'accentColor',
      (backup) => (backup.data.binders[0].visual_theme = JSON.stringify({ accentColor: payload })),
      `${DAMAGED}binders: visual_theme invalid.`,
    ],
  ];

  it.each(enumCases)('rejects it in the %s enum field', (_field, apply, reason) => {
    const backup = validBackup();
    apply(backup);
    expectReason(parse(backup), reason);
  });

  it.each([
    ['layout', '3x3 '],
    ['layout', '3X3'],
    ['sort_strategy', 'Custom'],
  ])('rejects near-miss enum value %s=%j', (column, value) => {
    const backup = validBackup();
    loose(backup.data.binders[0])[column] = value;
    expectReason(parse(backup), `${DAMAGED}binders: ${column} invalid.`);
  });

  it.each(['Normal', 'normal ', 'holofoil\u0000'])('rejects near-miss variant %j', (variant) => {
    const backup = validBackup();
    backup.data.collection[0].variant = variant;
    expectReason(parse(backup), `${DAMAGED}collection: variant invalid.`);
  });

  it('rejects script text as createdAt', () => {
    const backup = validBackup();
    backup.createdAt = '<script>alert(1)</script>';
    expectReason(parse(backup), `${DAMAGED}file: createdAt invalid.`);
  });

  it('drops hostile text as displayCurrency instead of restoring it', () => {
    const backup = validBackup();
    backup.data.settings = { displayCurrency: payload };
    expect(ok(parse(backup)).restore.settings).toEqual([]);
  });
});

// Allowed in ids, set names and appVersion, but not in the binder name or slot
// condition, which are shown as the user's own text.
const DECEPTIVE_TEXT: [string, string][] = [
  ['NUL', 'a\u0000b'],
  ['bell and escape', '\u0007\u001b[31mred'],
  ['CR LF', 'line\r\nbreak'],
  ['tab', 'a\tb'],
  ['DEL', 'a\u007fb'],
  ['RTL override', 'abc\u202egpj.exe'],
  ['LTR embedding', '\u202aabc'],
  ['first-strong isolate', 'x\u2068y\u2069'],
];

const CONTROL_TEXT: [string, string][] = [
  ['U+2028 / U+2029', 'a b c'],
  ['zero-width and BOM', '​﻿'],
  ['lone high surrogate', 'x\ud800'],
  ['lone low surrogate', '\udfffx'],
  ['emoji pair', '🔥'],
];

describe('parseBackup: control and unusual characters', () => {
  it.each(CONTROL_TEXT)('keeps %s byte-for-byte in every free-text field', (_label, text) => {
    expectEveryStringKept(text);
  });

  it.each(DECEPTIVE_TEXT)('keeps %s byte-for-byte in ids, set names and appVersion', (_label, text) => {
    expectEveryStringKept(text, 'Main binder');
  });

  it.each(DECEPTIVE_TEXT)('rejects %s in a binder name', (_label, text) => {
    const backup = validBackup();
    backup.data.binders[0].name = text;
    expectReason(parse(backup), `${DAMAGED}binders: name invalid.`);
  });

  it.each(DECEPTIVE_TEXT)('rejects %s in a slot condition', (_label, text) => {
    const backup = validBackup();
    backup.data.slots[0].condition = text;
    expectReason(parse(backup), `${DAMAGED}slots: condition invalid.`);
  });

  it('keeps an emoji ZWJ sequence in a binder name and condition', () => {
    const backup = validBackup();
    backup.data.binders[0].name = 'Family 👨‍👩‍👧';
    backup.data.slots[0].condition = '👨‍👩‍👧';
    const result = ok(parse(backup));
    expect(result.restore.binders[0].name).toBe('Family 👨‍👩‍👧');
    expect(result.restore.slots[0].condition).toBe('👨‍👩‍👧');
  });

  it('rejects a JSON file with a leading byte-order mark as not ours', () => {
    expectReason(parseBackup(`﻿${JSON.stringify(fullValidBackup())}`), NOT_OURS);
  });

  it('rejects an accentColor with a trailing newline', () => {
    const backup = validBackup();
    backup.data.binders[0].visual_theme = JSON.stringify({ accentColor: '#ff0000\n' });
    expectReason(parse(backup), `${DAMAGED}binders: visual_theme invalid.`);
  });

  it('counts length in UTF-16 code units (an emoji is two)', () => {
    const atLimit = validBackup();
    atLimit.data.slots[0].condition = '🔥'.repeat(20);
    expect(parse(atLimit).ok).toBe(true);
    const over = validBackup();
    over.data.slots[0].condition = '🔥'.repeat(20) + 'x';
    expectReason(parse(over), `${DAMAGED}slots: condition invalid.`);
  });
});

describe('parseBackup: length limits', () => {
  const lengthCases: [string, number, (backup: BackupFile, text: string) => void, string][] = [
    [
      'binder id',
      200,
      (backup, text) => {
        backup.data.binders[0].id = text;
        backup.data.pages.forEach((page) => (page.binder_id = text));
      },
      'binders: id invalid',
    ],
    ['binder name', 1000, (backup, text) => (backup.data.binders[0].name = text), 'binders: name invalid'],
    [
      'page id',
      200,
      (backup, text) => {
        backup.data.pages[0].id = text;
        backup.data.slots.forEach((slot) => (slot.page_id = text));
      },
      'pages: id invalid',
    ],
    ['slot id', 200, (backup, text) => (backup.data.slots[0].id = text), 'slots: id invalid'],
    ['slot card_id', 200, (backup, text) => (backup.data.slots[0].card_id = text), 'slots: card_id invalid'],
    ['slot condition', 40, (backup, text) => (backup.data.slots[0].condition = text), 'slots: condition invalid'],
    [
      'collection card_id',
      200,
      (backup, text) => (backup.data.collection[0].card_id = text),
      'collection: card_id invalid',
    ],
    [
      'manualVariants card_id',
      200,
      (backup, text) => (backup.data.manualVariants[0].card_id = text),
      'manualVariants: card_id invalid',
    ],
    [
      'displayCurrency',
      200,
      (backup, text) => (backup.data.settings.displayCurrency = text),
      'settings: displayCurrency invalid',
    ],
    ['set id', 200, (backup, text) => (backup.sets[0].id = text), 'sets: id invalid'],
    ['set name', 200, (backup, text) => (backup.sets[0].name = text), 'sets: name invalid'],
    ['set card id', 200, (backup, text) => (backup.sets[0].cardIds = [text]), 'sets: cardIds invalid'],
    ['appVersion', 40, (backup, text) => (backup.appVersion = text), 'file: appVersion invalid'],
    [
      'visual_theme coverImageUri',
      2000,
      (backup, text) => (backup.data.binders[0].visual_theme = JSON.stringify({ coverImageUri: text })),
      'binders: visual_theme invalid',
    ],
  ];

  it.each(lengthCases)('accepts a %s of exactly %i characters', (_field, limit, apply) => {
    const backup = validBackup();
    apply(backup, 'x'.repeat(limit));
    expect(parse(backup).ok).toBe(true);
  });

  it.each(lengthCases)('rejects a %s of %i + 1 characters', (_field, limit, apply, detail) => {
    const backup = validBackup();
    apply(backup, 'x'.repeat(limit + 1));
    expectReason(parse(backup), `${DAMAGED}${detail}.`);
  });

  // Reference columns are checked for length before lookup, so an over-long
  // reference is rejected as invalid rather than "not found".
  it('rejects a page binder_id of 201 characters as invalid', () => {
    const backup = validBackup();
    backup.data.pages[0].binder_id = 'x'.repeat(201);
    expectReason(parse(backup), `${DAMAGED}pages: binder_id invalid.`);
  });

  it('rejects a slot page_id of 201 characters as invalid', () => {
    const backup = validBackup();
    backup.data.slots[0].page_id = 'x'.repeat(201);
    expectReason(parse(backup), `${DAMAGED}slots: page_id invalid.`);
  });

  it.each([
    ['binder id', (backup: BackupFile) => (backup.data.binders[0].id = ''), 'binders: id invalid'],
    ['page id', (backup: BackupFile) => (backup.data.pages[0].id = ''), 'pages: id invalid'],
    ['slot id', (backup: BackupFile) => (backup.data.slots[0].id = ''), 'slots: id invalid'],
    ['slot card_id', (backup: BackupFile) => (backup.data.slots[0].card_id = ''), 'slots: card_id invalid'],
    [
      'collection card_id',
      (backup: BackupFile) => (backup.data.collection[0].card_id = ''),
      'collection: card_id invalid',
    ],
    ['set id', (backup: BackupFile) => (backup.sets[0].id = ''), 'sets: id invalid'],
  ])('rejects an empty %s', (_field, apply, detail) => {
    const backup = validBackup();
    apply(backup);
    expectReason(parse(backup), `${DAMAGED}${detail}.`);
  });

  it('accepts empty free-text fields (binder name, condition, set name)', () => {
    const backup = validBackup();
    backup.data.binders[0].name = '';
    backup.data.slots[0].condition = '';
    backup.sets[0].name = '';
    const result = ok(parse(backup));
    expect(result.restore.binders[0].name).toBe('');
    expect(result.restore.slots[0].condition).toBe('');
  });
});

/** Replaces one exact JSON fragment of the valid backup with raw JSON text. */
function rawReplace(fragment: string, replacement: string): string {
  const text = JSON.stringify(fullValidBackup());
  expect(text).toContain(fragment);
  return text.replace(fragment, replacement);
}

describe('parseBackup: type confusion', () => {
  const schemaCases: [string, string][] = [
    ['a string', '"6"'],
    ['a float', '6.5'],
    ['a boolean', 'true'],
    ['null', 'null'],
    ['an array', '[6]'],
    ['an overflowing exponent (Infinity)', '1e400'],
  ];

  it.each(schemaCases)('rejects schemaVersion as %s', (_label, raw) => {
    const fragment = `"schemaVersion":${CURRENT_SCHEMA_VERSION}`;
    expectReason(parseBackup(rawReplace(fragment, `"schemaVersion":${raw}`)), NOT_OURS);
  });

  it.each(['NaN', 'Infinity', '-Infinity', 'undefined', '0x6'])(
    'rejects the non-JSON number literal %s',
    (raw) => {
      const fragment = `"schemaVersion":${CURRENT_SCHEMA_VERSION}`;
      expectReason(parseBackup(rawReplace(fragment, `"schemaVersion":${raw}`)), NOT_OURS);
    },
  );

  it('accepts equivalent number spellings for an integer (exponent, trailing .0)', () => {
    const exponent = rawReplace('"page_index":1', '"page_index":1e0');
    expect(ok(parseBackup(exponent)).restore.pages[1].pageIndex).toBe(1);
    const trailing = rawReplace('"page_index":1', '"page_index":1.0');
    expect(ok(parseBackup(trailing)).restore.pages[1].pageIndex).toBe(1);
  });

  it('treats page_index -0 as 0, so it collides with page 0', () => {
    const text = rawReplace('"page_index":1', '"page_index":-0');
    expectReason(parseBackup(text), `${DAMAGED}pages: duplicate page_index in binder.`);
  });

  function rowFor(backup: BackupFile, table: string): Loose {
    const rows: Record<string, object> = {
      binders: backup.data.binders[0],
      pages: backup.data.pages[1],
      slots: backup.data.slots[0],
      'slots (empty pocket)': backup.data.slots[1],
      collection: backup.data.collection[0],
      manualVariants: backup.data.manualVariants[0],
      sets: backup.sets[0],
    };
    return loose(rows[table]);
  }

  const columnCases: [string, string, unknown, string][] = [
    ['binders', 'id', 1, 'binders: id invalid'],
    ['binders', 'id', null, 'binders: id invalid'],
    ['binders', 'name', 123, 'binders: name invalid'],
    ['binders', 'name', null, 'binders: name invalid'],
    ['binders', 'name', ['Main'], 'binders: name invalid'],
    ['binders', 'name', { text: 'Main' }, 'binders: name invalid'],
    ['binders', 'layout', ['3x3'], 'binders: layout invalid'],
    ['binders', 'layout', null, 'binders: layout invalid'],
    ['binders', 'variant_stacking', '1', 'binders: variant_stacking invalid'],
    ['binders', 'variant_stacking', true, 'binders: variant_stacking invalid'],
    ['binders', 'variant_stacking', 2, 'binders: variant_stacking invalid'],
    ['binders', 'variant_stacking', null, 'binders: variant_stacking invalid'],
    ['binders', 'created_at', '1700000000000', 'binders: created_at invalid'],
    ['binders', 'created_at', -1, 'binders: created_at invalid'],
    ['binders', 'created_at', 1.5, 'binders: created_at invalid'],
    ['binders', 'created_at', null, 'binders: created_at invalid'],
    ['binders', 'updated_at', [1], 'binders: updated_at invalid'],
    ['binders', 'visual_theme', { accentColor: '#ff0000' }, 'binders: visual_theme invalid'],
    ['binders', 'visual_theme', 5, 'binders: visual_theme invalid'],
    ['pages', 'page_index', '1', 'pages: page_index invalid'],
    ['pages', 'page_index', 0.5, 'pages: page_index invalid'],
    ['pages', 'page_index', -1, 'pages: page_index invalid'],
    ['pages', 'page_index', null, 'pages: page_index invalid'],
    ['pages', 'page_index', [1], 'pages: page_index invalid'],
    ['pages', 'binder_id', ['b1'], 'pages: binder_id invalid'],
    ['slots', 'slot_index', '0', 'slots: slot_index not an integer'],
    ['slots', 'slot_index', null, 'slots: slot_index not an integer'],
    ['slots', 'slot_index', 2 ** 53, 'slots: slot_index not an integer'],
    ['slots', 'slot_index', 1e21, 'slots: slot_index not an integer'],
    ['slots', 'card_id', 5, 'slots: card_id invalid'],
    ['slots', 'card_id', ['sv01-001'], 'slots: card_id invalid'],
    ['slots', 'variant', ['holofoil'], 'slots: variant invalid'],
    ['slots', 'condition', 5, 'slots: condition invalid'],
    ['slots', 'condition', { grade: 10 }, 'slots: condition invalid'],
    ['slots (empty pocket)', 'condition', 'NM', 'slots: empty pocket has card details'],
    ['collection', 'variant', null, 'collection: variant invalid'],
    ['collection', 'card_id', null, 'collection: card_id invalid'],
    ['collection', 'has_spares', true, 'collection: has_spares invalid'],
    ['manualVariants', 'manual_variants', 'reverseHolofoil', 'manualVariants: manual_variants invalid'],
    ['manualVariants', 'manual_variants', { 0: 'normal' }, 'manualVariants: manual_variants invalid'],
    ['manualVariants', 'manual_variants', [['normal']], 'manualVariants: unknown variant'],
    ['manualVariants', 'manual_variants', ['normal', 'normal'], 'manualVariants: duplicate variant'],
    ['sets', 'name', 1, 'sets: name invalid'],
    ['sets', 'cardIds', 'sv01-001', 'sets: not a list'],
    ['sets', 'cardIds', [1], 'sets: cardIds invalid'],
    ['sets', 'cardIds', [['sv01-001']], 'sets: cardIds invalid'],
  ];

  it.each(columnCases)('%s.%s = %j is rejected', (table, column, value, detail) => {
    const backup = validBackup();
    rowFor(backup, table)[column] = value;
    expectReason(parse(backup), `${DAMAGED}${detail}.`);
  });

  it('accepts timestamps at the Date range edges', () => {
    const backup = validBackup();
    backup.data.binders[0].created_at = 0;
    backup.data.binders[0].updated_at = 8.64e15;
    const result = ok(parse(backup));
    expect(result.restore.binders[0].createdAt.getTime()).toBe(0);
    expect(result.restore.binders[0].updatedAt.getTime()).toBe(8.64e15);
  });

  it('rejects a very large integer written out in full (rounds past safe range)', () => {
    const text = rawReplace('"page_index":1', '"page_index":9007199254740993');
    expectReason(parseBackup(text), `${DAMAGED}pages: page_index invalid.`);
  });

  const containerCases: [string, (backup: Loose) => void, string][] = [
    ['data as an array', (b) => (b.data = []), 'file: data missing'],
    ['data as a string', (b) => (b.data = 'x'), 'file: data missing'],
    ['data as null', (b) => (b.data = null), 'file: data missing'],
    ['a table as an object', (b) => (loose(b.data as object).binders = {}), 'binders: not a list'],
    ['a table as null', (b) => (loose(b.data as object).slots = null), 'slots: not a list'],
    ['a row as an array', (b) => (loose(b.data as object).pages = [['p1', 'b1', 0]]), 'pages: row is not an object'],
    ['a row as null', (b) => (loose(b.data as object).collection = [null]), 'collection: row is not an object'],
    ['a row as a string', (b) => (loose(b.data as object).slots = ['s1']), 'slots: row is not an object'],
    ['manualVariants as an object', (b) => (loose(b.data as object).manualVariants = {}), 'manualVariants: not a list'],
    ['settings as an array', (b) => (loose(b.data as object).settings = []), 'settings: not an object'],
    ['settings as null', (b) => (loose(b.data as object).settings = null), 'settings: not an object'],
    ['displayCurrency as a number', (b) => (loose(b.data as object).settings = { displayCurrency: 5 }), 'settings: displayCurrency invalid'],
    ['displayCurrency as null', (b) => (loose(b.data as object).settings = { displayCurrency: null }), 'settings: displayCurrency invalid'],
    ['sets as an object', (b) => (b.sets = {}), 'sets: not a list'],
    ['sets missing', (b) => delete b.sets, 'sets: not a list'],
    ['summary as an array', (b) => (b.summary = [1, 2]), 'file: summary invalid'],
    ['summary counts as strings', (b) => (b.summary = { binders: '1', cards: '2' }), 'file: summary invalid'],
    ['a negative summary count', (b) => (b.summary = { binders: -1, cards: 2 }), 'file: summary invalid'],
    ['summary missing', (b) => delete b.summary, 'file: summary invalid'],
    ['reason in another case', (b) => (b.reason = 'Manual'), 'file: reason invalid'],
    ['appVersion as a number', (b) => (b.appVersion = 1), 'file: appVersion invalid'],
    ['createdAt as a number', (b) => (b.createdAt = 1_700_000_000_000), 'file: createdAt invalid'],
    ['createdAt as non-date text', (b) => (b.createdAt = 'yesterday'), 'file: createdAt invalid'],
  ];

  it.each(containerCases)('rejects %s', (_label, apply, detail) => {
    const backup = loose(validBackup());
    apply(backup);
    expectReason(parse(backup), `${DAMAGED}${detail}.`);
  });

  it.each([
    ['an array', [validBackup()]],
    ['a string', 'pokebinder-backup'],
    ['a number', 6],
    ['true', true],
  ])('rejects a file that is %s', (_label, value) => {
    expectReason(parse(value), NOT_OURS);
  });

  it('rejects an empty file', () => {
    expectReason(parseBackup(''), NOT_OURS);
  });
});

describe('parseBackup: visual_theme JSON-in-JSON', () => {
  function withTheme(theme: string | null) {
    const backup = validBackup();
    backup.data.binders[0].visual_theme = theme;
    return parse(backup);
  }

  it('accepts null as no theme', () => {
    expect(ok(withTheme(null)).restore.binders[0].visualTheme).toBeNull();
  });

  it('accepts an empty object as an empty theme', () => {
    expect(ok(withTheme('{}')).restore.binders[0].visualTheme).toEqual({});
  });

  it.each([
    ['non-JSON text', 'accentColor=#ff0000'],
    ['an empty string', ''],
    ['truncated JSON', '{"accentColor":"#ff0000"'],
    ['the JSON text null', 'null'],
    ['a JSON array', '["#ff0000"]'],
    ['a JSON array of objects', '[{"accentColor":"#ff0000"}]'],
    ['a JSON string', '"#ff0000"'],
    ['a JSON number', '16711680'],
    ['accentColor as a nested object', '{"accentColor":{"value":"#ff0000"}}'],
    ['accentColor as an array', '{"accentColor":["#ff0000"]}'],
    ['accentColor as a number', '{"accentColor":16711680}'],
    ['accentColor as null', '{"accentColor":null}'],
    ['coverImageUri as a number', '{"coverImageUri":1}'],
    ['coverImageUri as an object', '{"coverImageUri":{"uri":"x"}}'],
  ])('rejects %s', (_label, theme) => {
    expectReason(withTheme(theme), `${DAMAGED}binders: visual_theme invalid.`);
  });

  it.each([
    ['empty', ''],
    ['leading space', ' #ff0000'],
    ['trailing newline', '#ff0000\n'],
    ['CSS after the colour', '#ff0000;background:url(https://x.example)'],
    ['a newline then CSS', '#ff0000\nbackground:url(x)'],
    ['7 hex digits', '#ff00000'],
    ['9 hex digits', '#ff0000000'],
    ['no hash', 'ff0000'],
    ['rgb()', 'rgb(255,0,0)'],
    ['a full-width hash', '＃ff0000'],
  ])('rejects an accentColor that is %s', (_label, accentColor) => {
    expectReason(withTheme(JSON.stringify({ accentColor })), `${DAMAGED}binders: visual_theme invalid.`);
  });

  it('accepts an upper-case 6-digit accentColor', () => {
    const theme = ok(withTheme(JSON.stringify({ accentColor: '#ABCDEF' }))).restore.binders[0]
      .visualTheme;
    expect(theme).toEqual({ accentColor: '#ABCDEF' });
  });

  it.each([
    'https://beacon.example/pixel.png',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
  ])('drops coverImageUri %j and keeps nothing else from it', (coverImageUri) => {
    const theme = ok(withTheme(JSON.stringify({ coverImageUri }))).restore.binders[0].visualTheme;
    expect(theme).toEqual({});
  });

  it('rejects an unknown key even next to a valid accentColor, wherever it sits', () => {
    expectReason(
      withTheme('{"font":"x","accentColor":"#ff0000"}'),
      `${DAMAGED}binders: visual_theme unknown key.`,
    );
  });

  it('uses the last of duplicate accentColor keys in the theme text', () => {
    expectReason(
      withTheme('{"accentColor":"#ff0000","accentColor":"url(x)"}'),
      `${DAMAGED}binders: visual_theme invalid.`,
    );
    const theme = ok(withTheme('{"accentColor":"url(x)","accentColor":"#00ff00"}')).restore
      .binders[0].visualTheme;
    expect(theme).toEqual({ accentColor: '#00ff00' });
  });
});

describe('parseBackup: deep nesting and size caps', () => {
  const DEPTH = 10_000;
  const deepArray = '['.repeat(DEPTH) + ']'.repeat(DEPTH);
  const deepObject = '{"a":'.repeat(DEPTH) + 'null' + '}'.repeat(DEPTH);

  it('rejects a file that is 10,000 nested arrays', () => {
    expectReason(parseBackup(deepArray), NOT_OURS);
  });

  it('rejects a file that is 10,000 nested objects', () => {
    expectReason(parseBackup(deepObject), NOT_OURS);
  });

  it('rejects a binder name that is 10,000 nested arrays', () => {
    const text = rawReplace('"name":"Main binder"', `"name":${deepArray}`);
    expectReason(parseBackup(text), `${DAMAGED}binders: name invalid.`);
  });

  it('rejects a deeply nested row in a table', () => {
    const text = rawReplace('"collection":[', `"collection":[${deepArray},`);
    expectReason(parseBackup(text), `${DAMAGED}collection: row is not an object.`);
  });

  it('rejects a visual_theme whose JSON text is 10,000 levels deep', () => {
    const arrayTheme = validBackup();
    arrayTheme.data.binders[0].visual_theme = deepArray;
    expectReason(parse(arrayTheme), `${DAMAGED}binders: visual_theme invalid.`);
    const objectTheme = validBackup();
    objectTheme.data.binders[0].visual_theme = `{"accentColor":${deepObject}}`;
    expectReason(parse(objectTheme), `${DAMAGED}binders: visual_theme invalid.`);
  });

  it('ignores a deeply nested unknown top-level key and does not carry it', () => {
    const text = rawReplace('"format":', `"junk":${deepObject},"format":`);
    const result = ok(parseBackup(text));
    expect(loose(result.backup).junk).toBeUndefined();
  });

  it('accepts text of exactly MAX_BACKUP_BYTES and rejects one more', () => {
    const json = JSON.stringify(fullValidBackup());
    const atCap = json + ' '.repeat(MAX_BACKUP_BYTES - json.length);
    expect(atCap.length).toBe(MAX_BACKUP_BYTES);
    expect(parseBackup(atCap).ok).toBe(true);
    expectReason(parseBackup(`${atCap} `), TOO_LARGE);
  });

  it('checks the size cap before parsing (oversized valid JSON is still too large)', () => {
    const json = JSON.stringify(fullValidBackup());
    expectReason(parseBackup(json + ' '.repeat(MAX_BACKUP_BYTES)), TOO_LARGE);
  });

  function collectionRows(count: number) {
    return Array.from({ length: count }, (_, index) => ({
      card_id: `c${index}`,
      variant: 'normal',
      has_spares: 0,
    }));
  }

  it('accepts exactly 100,000 rows in a table', () => {
    const backup = validBackup();
    backup.data.collection = collectionRows(100_000);
    expect(ok(parse(backup)).restore.collection).toHaveLength(100_000);
  });

  it('rejects 100,001 rows in a table', () => {
    const backup = validBackup();
    backup.data.collection = collectionRows(100_001);
    expectReason(parse(backup), `${DAMAGED}collection: too many rows.`);
  });

  it('rejects 100,001 card ids in one set', () => {
    const backup = validBackup();
    backup.sets[0].cardIds = Array.from({ length: 100_001 }, (_, index) => `c${index}`);
    expectReason(parse(backup), `${DAMAGED}sets: too many rows.`);
  });
});

describe('parseBackup: referential edges', () => {
  it('accepts a backup with no rows at all', () => {
    const backup = validBackup();
    backup.data = {
      binders: [],
      pages: [],
      slots: [],
      collection: [],
      manualVariants: [],
      colourOverrides: [],
      settings: {},
    };
    backup.sets = [];
    const result = ok(parse(backup));
    expect(result.restore).toEqual({
      binders: [],
      pages: [],
      slots: [],
      collection: [],
      manualVariants: [],
      colourOverrides: [],
      settings: [],
      sets: [],
    });
  });

  it('rejects a duplicate page id', () => {
    const backup = validBackup();
    backup.data.pages[1].id = 'p1';
    expectReason(parse(backup), `${DAMAGED}pages: duplicate id.`);
  });

  it('rejects a duplicate slot id', () => {
    const backup = validBackup();
    backup.data.slots[1].id = 's1';
    expectReason(parse(backup), `${DAMAGED}slots: duplicate id.`);
  });

  it('rejects two slots at the same index on one page', () => {
    const backup = validBackup();
    backup.data.slots[1].slot_index = 0;
    expectReason(parse(backup), `${DAMAGED}slots: duplicate slot_index on page.`);
  });

  it('allows the same slot_index on different pages', () => {
    const backup = validBackup();
    backup.data.slots[1].page_id = 'p2';
    backup.data.slots[1].slot_index = 0;
    expect(parse(backup).ok).toBe(true);
  });

  it('allows the same page_index in different binders', () => {
    const backup = validBackup();
    backup.data.binders.push({ ...backup.data.binders[0], id: 'b2' });
    backup.data.pages[1].binder_id = 'b2';
    backup.data.pages[1].page_index = 0;
    expect(parse(backup).ok).toBe(true);
  });

  it('does not confuse ids whose concatenation collides', () => {
    // ("p1", 11) and ("p11", 1) would collide under naive string concatenation.
    const backup = validBackup();
    backup.data.binders[0].layout = '4x4';
    backup.data.pages[1].id = 'p11';
    backup.data.slots[0].slot_index = 11;
    backup.data.slots[1].page_id = 'p11';
    backup.data.slots[1].slot_index = 1;
    expect(parse(backup).ok).toBe(true);
  });

  it.each([
    ['2x2', 3, 4],
    ['3x3', 8, 9],
    ['3x4', 11, 12],
    ['4x4', 15, 16],
  ])('bounds slot_index by the %s layout (%i ok, %i out)', (layout, last, first_out) => {
    const inside = validBackup();
    inside.data.binders[0].layout = layout;
    inside.data.slots[0].slot_index = 0;
    inside.data.slots[1].slot_index = last;
    expect(parse(inside).ok).toBe(true);
    const outside = validBackup();
    outside.data.binders[0].layout = layout;
    outside.data.slots[0].slot_index = 0;
    outside.data.slots[1].slot_index = first_out;
    expectReason(parse(outside), `${DAMAGED}slots: slot_index out of range.`);
  });

  it('uses the layout of the binder that owns the page', () => {
    const backup = validBackup();
    backup.data.binders.push({ ...backup.data.binders[0], id: 'b2', layout: '2x2' });
    backup.data.pages[1].binder_id = 'b2';
    backup.data.slots[1].page_id = 'p2';
    backup.data.slots[1].slot_index = 8; // fits 3x3, not the 2x2 binder b2
    expectReason(parse(backup), `${DAMAGED}slots: slot_index out of range.`);
  });

  it('rejects a slot whose page_id names a binder, not a page', () => {
    const backup = validBackup();
    backup.data.slots[0].page_id = 'b1';
    expectReason(parse(backup), `${DAMAGED}slots: page_id not found.`);
  });

  it('rejects a page whose binder_id names a page, not a binder', () => {
    const backup = validBackup();
    backup.data.pages[1].binder_id = 'p1';
    expectReason(parse(backup), `${DAMAGED}pages: binder_id not found.`);
  });

  it('does not depend on row order across tables', () => {
    const backup = validBackup();
    backup.data.pages.reverse();
    backup.data.slots.reverse();
    expect(parse(backup).ok).toBe(true);
  });

  it('allows the same card in collection with different variants', () => {
    const backup = validBackup();
    backup.data.collection.push({ card_id: 'sv01-001', variant: 'normal', has_spares: 0 });
    expect(ok(parse(backup)).restore.collection).toHaveLength(3);
  });

  it('allows a placed card with no variant', () => {
    const backup = validBackup();
    backup.data.slots[0].variant = null;
    expect(ok(parse(backup)).restore.slots[0].variant).toBeNull();
  });

  it('rejects a duplicate manualVariants card_id', () => {
    const backup = validBackup();
    backup.data.manualVariants.push({ card_id: 'sv01-002', manual_variants: ['holofoil'] });
    expectReason(parse(backup), `${DAMAGED}manualVariants: duplicate card_id.`);
  });

  it('rejects a duplicate set id', () => {
    const backup = validBackup();
    backup.sets.push({ ...backup.sets[0] });
    expectReason(parse(backup), `${DAMAGED}sets: duplicate id.`);
  });

  it('rejects a page row with a column missing', () => {
    const backup = validBackup();
    delete loose(backup.data.pages[0]).page_index;
    expectReason(parse(backup), `${DAMAGED}pages: page_index missing.`);
  });
});

describe('parseBackup: displayCurrency allowlist', () => {
  it.each(['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'SGD', 'MYR', 'CHF', 'NZD', 'HKD', 'KRW'])(
    'restores the supported currency %s',
    (currency) => {
      const backup = validBackup();
      backup.data.settings = { displayCurrency: currency };
      expect(ok(parse(backup)).restore.settings).toEqual([
        { key: 'displayCurrency', value: currency },
      ]);
    },
  );

  // Dropped, not damaged: an older or newer app might support a currency this one doesn't.
  it.each(['BRL', 'eur', 'EUR ', '', 'x'.repeat(200)])(
    'drops the unsupported currency %j and restores the rest',
    (currency) => {
      const backup = validBackup();
      backup.data.settings = { displayCurrency: currency };
      const result = ok(parse(backup));
      expect(result.restore.settings).toEqual([]);
      expect(result.backup.data.settings).toEqual({});
      expect(result.restore.binders).toHaveLength(1);
    },
  );

  it('still rejects a displayCurrency that is not a string', () => {
    const backup = loose(validBackup());
    loose(backup.data as object).settings = { displayCurrency: 5 };
    expectReason(parse(backup), `${DAMAGED}settings: displayCurrency invalid.`);
  });
});

describe('parseBackup: createdAt must be toISOString output', () => {
  it('accepts the exact shape Date.prototype.toISOString produces', () => {
    const backup = validBackup();
    backup.createdAt = new Date(1_700_000_000_000).toISOString();
    expect(ok(parse(backup)).backup.createdAt).toBe('2023-11-14T22:13:20.000Z');
  });

  it.each([
    "'; DROP TABLE x; -- 2020",
    '2026-11-25',
    '2026-11-25T10:00:00Z',
    '2026-11-25T10:00:00.000+00:00',
    '2026-11-25 10:00:00.000Z',
    ' 2026-11-25T10:00:00.000Z',
    '2026-11-25T10:00:00.000Z\n',
    'Wed Nov 25 2026 10:00:00 GMT+0000',
    '2026-13-01T10:00:00.000Z',
    '2026-02-30T10:00:00.000Z',
    '2026-11-25T25:00:00.000Z',
  ])('rejects createdAt %j', (createdAt) => {
    const backup = validBackup();
    backup.createdAt = createdAt;
    expectReason(parse(backup), `${DAMAGED}file: createdAt invalid.`);
  });
});

describe('step 7: group_order and colour overrides', () => {
  function withGroupOrder(groupOrder: unknown) {
    const backup = validBackup();
    Object.assign(backup.data.binders[0], { group_order: groupOrder });
    return parse(backup);
  }

  function withOverrides(rows: unknown[]) {
    const backup = validBackup();
    (backup.data as unknown as { colourOverrides: unknown[] }).colourOverrides = rows;
    return parse(backup);
  }

  it('parses a stored group order into an object', () => {
    const result = ok(withGroupOrder('{"colour-gradient":["pink","red"]}'));
    expect(result.restore.binders[0].groupOrder).toEqual({ 'colour-gradient': ['pink', 'red'] });
  });

  it.each([
    ['an unknown strategy', '{"bogus":[]}'],
    ['a duplicate key', '{"rarity":["common","common"]}'],
    ['an unknown key', '{"rarity":["nope"]}'],
    ['a tail key', '{"colour-gradient":["pending"]}'],
    ['non-JSON text', 'not json'],
    ['a JSON array', '[]'],
    ['a non-string value', { rarity: ['common'] }],
    ['a number', 5],
  ])('rejects a group_order with %s', (_label, value) => {
    expectDamaged(withGroupOrder(value));
  });

  it('accepts a known colour override and restores it', () => {
    const result = ok(withOverrides([{ card_id: 'sv01-001', colour_override: 'blue' }]));
    expect(result.restore.colourOverrides).toEqual([{ cardId: 'sv01-001', group: 'blue' }]);
  });

  it.each([
    ['no-image', [{ card_id: 'sv01-001', colour_override: 'no-image' }]],
    ['orange', [{ card_id: 'sv01-001', colour_override: 'orange' }]],
    [
      'a duplicate card_id',
      [
        { card_id: 'sv01-001', colour_override: 'blue' },
        { card_id: 'sv01-001', colour_override: 'red' },
      ],
    ],
    ['an extra column', [{ card_id: 'sv01-001', colour_override: 'blue', extra: 1 }]],
  ])('rejects an override with %s', (_label, rows) => {
    expectDamaged(withOverrides(rows));
  });

  it('restores a complete v9 file: colour sort renamed, no group order, no overrides', () => {
    const backup = validBackup();
    backup.schemaVersion = 9;
    Object.assign(backup.data.binders[0], { sort_strategy: 'colour' });
    delete (backup.data.binders[0] as Record<string, unknown>).group_order;
    delete (backup.data as unknown as Record<string, unknown>).colourOverrides;
    const result = ok(parse(backup));
    expect(result.restore.binders[0]).toMatchObject({ sortStrategy: 'energy-type', groupOrder: null });
    expect(result.restore.colourOverrides).toEqual([]);
  });
});

describe('step 8a: backup hardening', () => {
  const pokedexScope = JSON.stringify({ type: 'pokedex', from: 1, to: 151 });
  const setScope = JSON.stringify({ type: 'set', setId: 'sv01', mode: 'complete' });
  const artistScope = JSON.stringify({ type: 'artist', artist: 'Ken Sugimori' });

  function withBinderKind(kind: string, templateScope: string | null) {
    const backup = validBackup();
    Object.assign(backup.data.binders[0], { kind, template_scope: templateScope });
    return backup;
  }

  it('parseBackup refuses a file over 20 MB', () => {
    expect(MAX_BACKUP_BYTES).toBe(20 * 1024 * 1024);
    expectReason(parseBackup('x'.repeat(20 * 1024 * 1024 + 1)), TOO_LARGE);
  });

  it('parseBackup refuses a page with fewer pockets than its layout', () => {
    const backup = validBackup();
    // A 3x3 page with 8 slots: every index but 4.
    backup.data.slots = [0, 1, 2, 3, 5, 6, 7, 8].map((slotIndex) => emptySlot('p1', slotIndex));
    backup.data.pages = [backup.data.pages[0]];
    expectReason(
      parseBackup(JSON.stringify(backup)),
      `${DAMAGED}pages: fewer pockets than the layout.`,
    );
  });

  it('checkReferences refuses dex_number on a collection binder pocket', () => {
    const backup = validBackup();
    backup.data.slots[1].dex_number = 25;
    expectReason(parse(backup), `${DAMAGED}slots: dex_number outside a pokedex template.`);
  });

  it('checkReferences refuses seen_card_id on a collection binder pocket', () => {
    const backup = validBackup();
    backup.data.slots[0].seen_card_id = 'sv01-001';
    expectReason(parse(backup), `${DAMAGED}slots: seen_card_id on a collection binder.`);
  });

  it.each([
    ['set', setScope],
    ['artist', artistScope],
  ])('checkReferences refuses dex_number on a %s template pocket', (_label, scope) => {
    const backup = withBinderKind('template', scope);
    backup.data.slots[1].dex_number = 25;
    expectReason(parse(backup), `${DAMAGED}slots: dex_number outside a pokedex template.`);
  });

  it('accepts dex_number and seen_card_id on a pokedex template pocket', () => {
    const backup = withBinderKind('template', pokedexScope);
    Object.assign(backup.data.slots[1], { dex_number: 25, seen_card_id: 'sv01-002' });
    expect(parse(backup).ok).toBe(true);
  });

  it.each([
    ['set', setScope],
    ['artist', artistScope],
  ])('accepts seen_card_id on a %s template pocket (templateService writes it there)', (_label, scope) => {
    const backup = withBinderKind('template', scope);
    backup.data.slots[0].seen_card_id = 'sv01-001';
    expect(parse(backup).ok).toBe(true);
  });
});
