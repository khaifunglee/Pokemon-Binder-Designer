import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  detectFormat,
  normalizeNumber,
  normalizeVariant,
  parseImportCsv,
  skipKindFor,
  type SkipFields,
} from '../formats';

const fixture = (name: string) =>
  readFileSync(join(__dirname, '../__fixtures__', name), 'utf8');

describe('normalizeNumber', () => {
  it('strips the printed-total suffix', () => {
    expect(normalizeNumber('025/198')).toBe('025');
    expect(normalizeNumber('TG12/TG30')).toBe('TG12');
    expect(normalizeNumber(' 5 ')).toBe('5');
    expect(normalizeNumber(undefined)).toBeNull();
    expect(normalizeNumber('')).toBeNull();
  });
});

describe('normalizeVariant', () => {
  it('maps printings to canonical variant keys', () => {
    expect(normalizeVariant('Normal')).toBe('normal');
    expect(normalizeVariant('Holofoil')).toBe('holofoil');
    expect(normalizeVariant('Reverse Holofoil')).toBe('reverseHolofoil');
    expect(normalizeVariant('Reverse Holo')).toBe('reverseHolofoil');
    expect(normalizeVariant('1st Edition Holofoil')).toBe('1stEditionHolofoil');
    expect(normalizeVariant('mystery future foil x')).toBeNull();
    expect(normalizeVariant(undefined)).toBeNull();
  });
});

describe('parseImportCsv — TCGplayer export', () => {
  const parsed = parseImportCsv(fixture('tcgplayer-legacy-reconstructed.csv'));

  it('detects the format', () => {
    expect(parsed.format).toBe('tcgplayer');
    expect(parsed.rows).toHaveLength(4);
    expect(parsed.skipped).toHaveLength(0);
  });

  it('prefers Simple Name over the decorated Name column', () => {
    expect(parsed.rows[0]).toMatchObject({
      name: 'Pikachu',
      setName: 'Scarlet & Violet',
      setCode: 'SVI',
      number: '025',
      quantity: 2,
      variantHint: 'normal',
      condition: 'Near Mint',
    });
  });

  it('maps printings and numbers on every row', () => {
    expect(parsed.rows[1]).toMatchObject({
      name: 'Charizard ex',
      number: '199',
      variantHint: 'holofoil',
    });
    expect(parsed.rows[3]).toMatchObject({
      name: 'Ultra Ball',
      variantHint: 'reverseHolofoil',
      quantity: 1,
    });
  });
});

describe('parseImportCsv — old pkmnbindr guess now reads as generic', () => {
  // Task 3 replaces this fixture with a real export. Until then its columns
  // (Card Name,Set,Number,Variant,Quantity) must still map through synonyms.
  const parsed = parseImportCsv(fixture('pkmnbindr.csv'));

  it('detects generic and maps rows through synonyms', () => {
    expect(parsed.format).toBe('generic');
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toMatchObject({
      name: 'Pikachu',
      setName: 'cel25',
      number: '5',
      quantity: 1,
      variantHint: 'normal',
    });
    expect(parsed.rows[2].variantHint).toBe('reverseHolofoil');
  });
});

describe('detectFormat', () => {
  it('detects pkmnbindr by position + card.id', () => {
    expect(detectFormat(['position', 'card.id', 'card.name'])).toBe('pkmnbindr');
  });
  it('detects the real TCGplayer app export', () => {
    expect(detectFormat(['product line', 'set name', 'product name', 'printing'])).toBe(
      'tcgplayer',
    );
  });
  it('detects the legacy TCGplayer layout', () => {
    expect(detectFormat(['simple name', 'set code', 'printing'])).toBe('tcgplayer');
  });
  it('detects Collectr by product name + variance or card condition', () => {
    expect(detectFormat(['product name', 'variance'])).toBe('collectr');
    expect(detectFormat(['product name', 'card condition'])).toBe('collectr');
  });
  it('no longer lets pkmnbindr claim CardCurrent-style columns', () => {
    expect(detectFormat(['card name', 'set', 'card number', 'variant', 'quantity'])).toBe(
      'generic',
    );
  });
});

describe('prototype-named keys in untrusted files', () => {
  it('normalizeVariant treats prototype members as unknown', () => {
    expect(normalizeVariant('constructor')).toBeNull();
    expect(normalizeVariant('__proto__')).toBeNull();
  });

  it('maps only real headers when a header is named constructor', () => {
    const parsed = parseImportCsv('constructor,name\nboom,Mew\n');
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({ name: 'Mew', setCode: null, variantRaw: null });
  });

  it('treats a __proto__ variant cell as no variant', () => {
    const parsed = parseImportCsv('Name,Variant\nMew,__proto__\n');
    expect(parsed.rows[0].variantHint).toBeNull();
    expect(parsed.rows[0].variantRaw).toBe('__proto__');
  });
});

describe('parseImportCsv — Collectr (reconstructed from cardcurrent.app/collectr-csv-export, 2026-12-08)', () => {
  const parsed = parseImportCsv(fixture('collectr-reconstructed.csv'));

  it('detects the format and keeps the Pokémon singles', () => {
    expect(parsed.format).toBe('collectr');
    expect(parsed.rows).toHaveLength(3);
  });

  it('maps a plain row', () => {
    expect(parsed.rows[0]).toMatchObject({
      name: 'Arboliva',
      setName: 'Delta Reign',
      number: '017',
      quantity: 2,
      variantHint: 'normal',
      variantRaw: 'Normal',
    });
  });

  it('keeps the raw variant text when it has no canonical key', () => {
    expect(parsed.rows[1]).toMatchObject({
      name: 'Umbreon VMAX',
      variantHint: null,
      variantRaw: 'Alternate Art',
    });
    expect(parsed.rows.map((r) => r.name)).toContain('Pikachu');
  });

  it('skips sold cards and other games with a kind', () => {
    expect(parsed.skipped).toEqual([
      expect.objectContaining({ line: 4, kind: 'bad-quantity' }),
      expect.objectContaining({ line: 5, kind: 'not-pokemon', reason: 'not a Pokémon card' }),
    ]);
  });
});

describe('skipKindFor', () => {
  const base: SkipFields = {
    productLine: null,
    condition: null,
    number: '1',
    rarity: 'Rare',
    setCode: null,
    format: 'generic',
  };
  const kind = (over: Partial<SkipFields>) => skipKindFor({ ...base, ...over });

  it('flags Japanese before not-Pokémon', () => {
    expect(kind({ productLine: 'Pokemon Japan' })).toBe('japanese');
  });
  it('flags Japanese conditions', () => {
    expect(kind({ condition: 'Near Mint - Japanese' })).toBe('japanese');
  });
  it('flags pkmnbindr _ja set ids only for pkmnbindr', () => {
    expect(kind({ format: 'pkmnbindr', setCode: 'm7_ja' })).toBe('japanese');
    expect(kind({ format: 'generic', setCode: 'm7_ja' })).toBeNull();
  });
  it('flags sealed products', () => {
    expect(kind({ condition: 'Unopened' })).toBe('sealed');
    expect(kind({ format: 'tcgplayer', number: null, rarity: null })).toBe('sealed');
  });
  it('flags other games', () => {
    expect(kind({ productLine: 'Magic' })).toBe('not-pokemon');
  });
  it('accepts Pokémon spellings', () => {
    expect(kind({ productLine: 'Pokémon TCG' })).toBeNull();
    expect(kind({ productLine: 'pokemon' })).toBeNull();
    expect(kind({ productLine: 'Pokemon' })).toBeNull();
  });
});

describe('parseImportCsv — generic fallback and row validation', () => {
  it('maps unknown-but-synonymous headers', () => {
    const parsed = parseImportCsv('Card,Qty,No\nMewtwo,2,10\n');
    expect(parsed.format).toBe('generic');
    expect(parsed.rows[0]).toMatchObject({ name: 'Mewtwo', quantity: 2, number: '10' });
  });

  it('defaults missing quantity to 1', () => {
    const parsed = parseImportCsv('Name,Number\nDitto,132\n');
    expect(parsed.rows[0].quantity).toBe(1);
  });

  it('skips rows with bad quantity or no identity', () => {
    const parsed = parseImportCsv('Name,Qty\nMew,zero\n,3\nMewtwo,2\n');
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].name).toBe('Mewtwo');
    expect(parsed.skipped).toEqual([
      { line: 2, kind: 'bad-quantity', reason: 'bad quantity "zero"' },
      { line: 3, kind: 'no-identity', reason: 'no card name or number' },
    ]);
  });

  it('accepts a quantity of 999', () => {
    const parsed = parseImportCsv('Name,Qty\nMew,999\n');
    expect(parsed.rows[0].quantity).toBe(999);
    expect(parsed.skipped).toEqual([]);
  });

  it('skips a fractional quantity under 1 and floors 1.9 to 1', () => {
    const parsed = parseImportCsv('Name,Qty\nMew,0.5\nMewtwo,1.9\n');
    expect(parsed.rows.map((r) => [r.name, r.quantity])).toEqual([['Mewtwo', 1]]);
    expect(parsed.skipped).toEqual([
      { line: 2, kind: 'bad-quantity', reason: 'bad quantity "0.5"' },
    ]);
  });

  it('keeps a quantity of 5000 (no cap)', () => {
    const parsed = parseImportCsv('Name,Qty\nMew,5000\n');
    expect(parsed.rows[0].quantity).toBe(5000);
    expect(parsed.skipped).toEqual([]);
  });
});
