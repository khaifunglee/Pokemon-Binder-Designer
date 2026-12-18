import { BACKUP_FORMAT, CURRENT_SCHEMA_VERSION, MAX_BACKUP_BYTES } from '../format';
import type { BackupFile } from '../format';
import { MAX_ROWS, parseBackup } from '../validate';
import { withFullPages } from './helpers/fullPages';

function backupWith(groupOrder: string | null | unknown, colourOverrides: unknown = []): BackupFile {
  return withFullPages({
    format: BACKUP_FORMAT,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: '2026-11-25T10:00:00.000Z',
    reason: 'manual',
    appVersion: '1.0.0',
    summary: { binders: 1, cards: 0 },
    sets: [],
    data: {
      binders: [
        {
          id: 'b1',
          name: 'Binder',
          layout: '3x3',
          sort_strategy: 'custom',
          visual_theme: null,
          variant_stacking: 0,
          created_at: 1_700_000_000_000,
          updated_at: 1_700_000_100_000,
          kind: 'collection',
          template_scope: null,
          group_order: groupOrder,
        },
      ],
      pages: [{ id: 'p1', binder_id: 'b1', page_index: 0 }],
      slots: [],
      collection: [],
      manualVariants: [],
      colourOverrides,
      settings: {},
    },
  }) as BackupFile;
}

const parseOrder = (groupOrder: unknown) => parseBackup(JSON.stringify(backupWith(groupOrder)));
const parseOverrides = (overrides: unknown) => parseBackup(JSON.stringify(backupWith(null, overrides)));

function expectDamaged(result: ReturnType<typeof parseBackup>, detail?: string) {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.reason.startsWith('This backup is damaged: ')).toBe(true);
  if (detail) expect(result.reason).toContain(detail);
}

describe('group_order in a backup', () => {
  it('accepts null, an empty object and an empty list for a strategy', () => {
    expect(parseOrder(null).ok).toBe(true);
    expect(parseOrder('{}').ok).toBe(true);
    const result = parseOrder(JSON.stringify({ rarity: [] }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.restore.binders[0].groupOrder).toEqual({ rarity: [] });
  });

  it('keeps a short order as written, leaving the sort to repair it', () => {
    const result = parseOrder(JSON.stringify({ rarity: ['gold', 'common'] }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.restore.binders[0].groupOrder).toEqual({ rarity: ['gold', 'common'] });
  });

  it.each([
    ['a JSON null', 'null'],
    ['a JSON array', '[]'],
    ['a JSON string', '"rarity"'],
    ['a JSON number', '7'],
    ['not JSON', '{rarity:'],
    ['an empty string', ''],
    ['a raw object instead of text', { rarity: ['gold'] }],
    ['a number instead of text', 7],
    ['true', true],
  ])('refuses group_order that is %s', (_label, value) => {
    expectDamaged(parseOrder(value));
  });

  it.each([
    ['__proto__ as a strategy', '{"__proto__": ["red"]}'],
    ['constructor as a strategy', '{"constructor": ["red"]}'],
    ['toString as a strategy', '{"toString": []}'],
    ['an unknown strategy', '{"custom": []}'],
    ['a strategy with the wrong case', '{"Rarity": []}'],
  ])('refuses %s', (_label, text) => {
    expectDamaged(parseOrder(text), 'group_order strategy unknown');
  });

  it('does not let a __proto__ key pollute Object.prototype', () => {
    parseOrder('{"__proto__": {"polluted": true}}');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it.each([
    ['an object', '{"rarity": {"0": "gold"}}'],
    ['a string', '{"rarity": "gold"}'],
    ['a number', '{"rarity": 3}'],
    ['null', '{"rarity": null}'],
    ['a boolean', '{"rarity": false}'],
  ])('refuses a strategy whose keys are %s', (_label, text) => {
    expectDamaged(parseOrder(text), 'group_order keys invalid');
  });

  it.each([
    ['a null entry', '{"rarity": [null]}'],
    ['a number entry', '{"rarity": [1]}'],
    ['a nested list', '{"rarity": [["gold"]]}'],
    ['an object entry', '{"rarity": [{"k": "gold"}]}'],
    ['an unknown key', '{"rarity": ["platinum"]}'],
    ['a key from another strategy', '{"rarity": ["fire"]}'],
    ['a tail key', '{"colour-gradient": ["pending"]}'],
    ['a key with different case', '{"rarity": ["Gold"]}'],
    ['a prototype name', '{"rarity": ["constructor"]}'],
    ['__proto__ as a key', '{"rarity": ["__proto__"]}'],
    ['a duplicate', '{"rarity": ["gold", "gold"]}'],
  ])('refuses a list holding %s', (_label, text) => {
    expectDamaged(parseOrder(text));
  });

  it('refuses a huge list of one repeated key quickly, as a duplicate', () => {
    const text = JSON.stringify({ rarity: Array.from({ length: 200_000 }, () => 'gold') });
    const started = Date.now();
    expectDamaged(parseOrder(text), 'group_order key duplicated');
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('refuses a huge list of unknown keys quickly', () => {
    const text = JSON.stringify({ rarity: Array.from({ length: 200_000 }, (_, i) => `k${i}`) });
    const started = Date.now();
    expectDamaged(parseOrder(text), 'group_order key unknown');
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('accepts the full default order for every grouped strategy', () => {
    const result = parseOrder(
      JSON.stringify({
        'colour-gradient': ['red', 'brown', 'gold', 'yellow', 'green', 'blue', 'purple', 'pink', 'light', 'white', 'grey', 'black', 'trainer'],
        'energy-type': ['grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal', 'fairy', 'dragon', 'colorless', 'trainer', 'energy'],
        rarity: ['common', 'rare', 'ex-v', 'ultra', 'illustration', 'special-illustration', 'gold', 'promo-other'],
      }),
    );
    expect(result.ok).toBe(true);
  });
});

describe('colourOverrides in a backup', () => {
  const row = (cardId: unknown, colour: unknown) => ({ card_id: cardId, colour_override: colour });

  it('accepts an empty list and a valid override', () => {
    expect(parseOverrides([]).ok).toBe(true);
    const result = parseOverrides([row('sv01-001', 'trainer')]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.restore.colourOverrides).toEqual([{ cardId: 'sv01-001', group: 'trainer' }]);
  });

  it.each([
    ['an object', { 'sv01-001': 'red' }],
    ['a string', 'red'],
    ['null', null],
    ['a number', 3],
  ])('refuses colourOverrides that is %s', (_label, value) => {
    expectDamaged(parseOverrides(value), 'colourOverrides');
  });

  it.each([
    ['null', null],
    ['a number', 5],
    ['a string', 'red'],
    ['an array', [row('a', 'red')]],
  ])('refuses an entry that is %s', (_label, entry) => {
    expectDamaged(parseOverrides([entry]), 'colourOverrides');
  });

  it.each([
    ['no-image', 'no-image'],
    ['pending', 'pending'],
    ['an upper-case name', 'RED'],
    ['a padded name', ' red'],
    ['an empty string', ''],
    ['null', null],
    ['a number', 1],
    ['__proto__', '__proto__'],
    ['constructor', 'constructor'],
    ['an array holding a valid key', ['red']],
  ])('refuses an override value of %s', (_label, colour) => {
    expectDamaged(parseOverrides([row('sv01-001', colour)]), 'colour_override invalid');
  });

  it.each([
    ['null', null],
    ['an empty string', ''],
    ['a number', 7],
  ])('refuses a card_id that is %s', (_label, cardId) => {
    expectDamaged(parseOverrides([row(cardId, 'red')]), 'card_id invalid');
  });

  it('refuses a duplicated card_id', () => {
    expectDamaged(parseOverrides([row('a', 'red'), row('a', 'blue')]), 'duplicate card_id');
  });

  it('accepts a card id that happens to be __proto__ without polluting anything', () => {
    const result = parseOverrides([row('__proto__', 'red')]);
    if (result.ok) expect(result.restore.colourOverrides[0].cardId).toBe('__proto__');
    expect(({} as Record<string, unknown>).red).toBeUndefined();
  });

  it('refuses an extra or missing column, including a __proto__ key', () => {
    expectDamaged(parseOverrides([{ card_id: 'a', colour_override: 'red', extra: 1 }]), 'unknown column');
    expectDamaged(parseOverrides([{ card_id: 'a' }]), 'colour_override missing');
    expectDamaged(parseOverrides([JSON.parse('{"card_id":"a","colour_override":"red","__proto__":{"x":1}}')]), 'unknown column');
  });

  it(`refuses more than ${MAX_ROWS} overrides`, () => {
    const many = Array.from({ length: MAX_ROWS + 1 }, (_, i) => row(`c${i}`, 'red'));
    const text = JSON.stringify(backupWith(null, many));
    expect(text.length).toBeLessThan(MAX_BACKUP_BYTES);
    expectDamaged(parseBackup(text), 'colourOverrides: too many rows');
  });

  it(`accepts exactly ${MAX_ROWS} overrides`, () => {
    const many = Array.from({ length: MAX_ROWS }, (_, i) => row(`c${i}`, 'red'));
    expect(parseBackup(JSON.stringify(backupWith(null, many))).ok).toBe(true);
  });
});
