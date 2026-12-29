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
import { MAX_IMPORT_CELL_LENGTH, MAX_IMPORT_ROWS } from '../limits';
import { UserFacingError } from '../../userFacingError';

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
      name: 'Toedscool',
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
      name: 'Ninetales',
      number: '199',
      variantHint: 'holofoil',
    });
    expect(parsed.rows[3]).toMatchObject({
      name: 'Town Store',
      variantHint: 'reverseHolofoil',
      quantity: 1,
    });
  });
});

describe('parseImportCsv — TCGplayer app export (real file, 2026-12-08)', () => {
  const parsed = parseImportCsv(fixture('tcgplayer.csv'));

  it('detects the format and skips sealed and Japanese rows', () => {
    expect(parsed.format).toBe('tcgplayer');
    expect(parsed.rows).toHaveLength(16);
    expect(parsed.skipped.map(({ line, kind }) => ({ line, kind }))).toEqual([
      { line: 2, kind: 'sealed' },
      { line: 3, kind: 'japanese' },
      { line: 10, kind: 'japanese' },
    ]);
  });

  it('maps a full row', () => {
    expect(parsed.rows.find((r) => r.line === 20)).toEqual({
      line: 20,
      name: 'Arboliva',
      setCode: null,
      setName: 'ME06: Delta Reign',
      number: '017',
      quantity: 2,
      variantHint: 'normal',
      variantRaw: 'Normal',
      condition: 'Near Mint',
    });
  });

  it('keeps alpha numbers and punctuation in names', () => {
    expect(parsed.rows.find((r) => r.name === 'Kingdra')?.number).toBe('TG03');
    expect(parsed.rows.some((r) => r.name === "Professor's Research [Professor Juniper]")).toBe(
      true,
    );
  });

  describe('quantity columns', () => {
    const header =
      'Product Line,Set Name,Product Name,Number,Rarity,Condition,Printing,Total Quantity,Add to Quantity';
    const parseRow = (cells: string) => parseImportCsv(`${header}\n${cells}\n`);

    it('prefers Total Quantity over Add to Quantity', () => {
      const result = parseRow('Pokemon,Base Set,Alakazam,001/102,Holo Rare,Near Mint,Holofoil,3,1');
      expect(result.rows[0].quantity).toBe(3);
    });

    it('treats two blank quantity cells as one copy', () => {
      const result = parseRow('Pokemon,Base Set,Alakazam,001/102,Holo Rare,Near Mint,Holofoil,,');
      expect(result.rows[0].quantity).toBe(1);
      expect(result.skipped).toEqual([]);
    });

    it('skips Add to Quantity 0 with a blank Total Quantity', () => {
      const result = parseRow('Pokemon,Base Set,Alakazam,001/102,Holo Rare,Near Mint,Holofoil,,0');
      expect(result.rows).toEqual([]);
      expect(result.skipped).toMatchObject([{ line: 2, kind: 'zero-quantity' }]);
    });

    it('maps 1st Edition printings', () => {
      const result = parseRow('Pokemon,Base Set,Alakazam,001/102,Holo Rare,Near Mint,1st Edition,,1');
      expect(result.rows[0]).toMatchObject({
        variantHint: '1stEditionNormal',
        variantRaw: '1st Edition',
      });
    });
  });
});

describe('parseImportCsv — pkmnbindr (real export, 2026-12-08)', () => {
  const parsed = parseImportCsv(fixture('pkmnbindr.csv'));

  it('detects the format, keeps 21 rows and skips the Japanese card', () => {
    expect(parsed.format).toBe('pkmnbindr');
    expect(parsed.rows).toHaveLength(21);
    expect(parsed.skipped).toEqual([{ line: 23, kind: 'japanese', reason: 'Japanese card' }]);
  });

  it('maps a plain row', () => {
    expect(parsed.rows.find((r) => r.line === 2)).toMatchObject({
      name: 'Arboliva',
      setCode: 'me6',
      setName: 'Delta Reign',
      number: '017',
      quantity: 1,
      variantHint: null,
      variantRaw: null,
    });
  });

  it('turns card.reverseHolo true into a reverse holo hint', () => {
    expect(parsed.rows.find((r) => r.line === 4)).toMatchObject({
      variantHint: 'reverseHolofoil',
      variantRaw: 'Reverse Holo',
    });
  });

  it('keeps names with ampersands and long set names', () => {
    expect(parsed.rows.find((r) => r.line === 13)).toMatchObject({
      name: 'Pikachu & Zekrom-GX',
      setName: '30th Celebration: Classic Collection',
      number: '33',
    });
  });

  it('emits rows in position order', () => {
    const lines = parsed.rows.map((r) => r.line);
    expect(lines).toEqual([...lines].sort((a, b) => a - b));
  });
});

describe('parseImportCsv — pkmnbindr position handling', () => {
  const header =
    'position,card.id,card.name,card.set.id,card.set.name,card.number,card.reverseHolo';
  const row = (position: string, name: string) => `${position},x-1,${name},x,Set X,1,false`;

  it('sorts by numeric position, keeps duplicates and puts bad positions last', () => {
    const csv = [
      header,
      row('5', 'A'),
      row('1', 'B'),
      row('x', 'C'),
      row('3', 'D'),
      row('1', 'E'),
    ].join('\n');
    const parsed = parseImportCsv(csv);
    // line = file line (header is line 1)
    expect(parsed.rows.map((r) => [r.line, r.name])).toEqual([
      [3, 'B'],
      [6, 'E'],
      [5, 'D'],
      [2, 'A'],
      [4, 'C'],
    ]);
  });

  it('detects pkmnbindr with a BOM and CRLF line endings', () => {
    const csv = '\uFEFF' + [header, row('0', 'A'), row('1', 'B')].join('\r\n') + '\r\n';
    const parsed = parseImportCsv(csv);
    expect(parsed.format).toBe('pkmnbindr');
    expect(parsed.rows.map((r) => r.name)).toEqual(['A', 'B']);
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
      expect.objectContaining({ line: 4, kind: 'zero-quantity' }),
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

  it('keeps a non-numeric quantity as bad-quantity and a zero as zero-quantity', () => {
    const parsed = parseImportCsv('Name,Qty\nMew,abc\nMewtwo,0\n');
    expect(parsed.skipped.map((s) => [s.line, s.kind])).toEqual([
      [2, 'bad-quantity'],
      [3, 'zero-quantity'],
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

  it('treats a generic Category column as card data, not the game', () => {
    const parsed = parseImportCsv(
      "Name,Category,Set,Number\nProfessor's Research,Trainer,Base,88\nFire Energy,Energy,Base,98\n",
    );
    expect(parsed.format).toBe('generic');
    expect(parsed.rows.map((r) => r.name)).toEqual(["Professor's Research", 'Fire Energy']);
    expect(parsed.skipped).toEqual([]);
  });

  it('still reads a generic Game or Product Line column as the game', () => {
    const parsed = parseImportCsv('Name,Game,Number\nMew,Magic,1\nMewtwo,Pokemon,10\n');
    expect(parsed.rows.map((r) => r.name)).toEqual(['Mewtwo']);
    expect(parsed.skipped).toEqual([{ line: 2, kind: 'not-pokemon', reason: 'not a Pokémon card' }]);
  });

  it('keeps a quantity of 5000 (no cap)', () => {
    const parsed = parseImportCsv('Name,Qty\nMew,5000\n');
    expect(parsed.rows[0].quantity).toBe(5000);
    expect(parsed.skipped).toEqual([]);
  });
});

describe('parseImportCsv — size limits', () => {
  const rowsCsv = (count: number) =>
    ['Name,Set Code,Number,Quantity', ...Array.from({ length: count }, (_, i) => `Card ${i},sv01,${i},1`)].join(
      '\n',
    );

  it('reads a file of exactly 20,000 data rows', () => {
    expect(MAX_IMPORT_ROWS).toBe(20_000);
    const parsed = parseImportCsv(rowsCsv(MAX_IMPORT_ROWS));
    expect(parsed.rows).toHaveLength(MAX_IMPORT_ROWS);
    expect(parsed.skipped).toEqual([]);
  });

  it('refuses a file with more than 20,000 data rows', () => {
    const csv = rowsCsv(MAX_IMPORT_ROWS + 1);
    expect(() => parseImportCsv(csv)).toThrow(UserFacingError);
    expect(() => parseImportCsv(csv)).toThrow(
      'This file has more than 20,000 rows. Split it and import the parts.',
    );
  });

  it('does not count blank lines as rows', () => {
    const parsed = parseImportCsv(`${rowsCsv(MAX_IMPORT_ROWS)}\n\n\n`);
    expect(parsed.rows).toHaveLength(MAX_IMPORT_ROWS);
  });

  it('skips a row whose mapped cell is over 500 characters as unreadable', () => {
    expect(MAX_IMPORT_CELL_LENGTH).toBe(500);
    const long = 'x'.repeat(MAX_IMPORT_CELL_LENGTH + 1);
    const parsed = parseImportCsv(`Name,Number,Qty\n${long},1,1\nMew,${long},1\nMewtwo,10,1\n`);
    expect(parsed.rows.map((r) => r.name)).toEqual(['Mewtwo']);
    expect(parsed.skipped).toEqual([
      { line: 2, kind: 'no-identity', reason: 'cell too long' },
      { line: 3, kind: 'no-identity', reason: 'cell too long' },
    ]);
  });

  it('keeps a row whose cells are exactly 500 characters, or whose long cell is not mapped', () => {
    const edge = 'y'.repeat(MAX_IMPORT_CELL_LENGTH);
    const long = 'z'.repeat(10_000);
    const parsed = parseImportCsv(`Name,Notes\n${edge},short\nMew,${long}\n`);
    expect(parsed.rows.map((r) => r.name)).toEqual([edge, 'Mew']);
    expect(parsed.skipped).toEqual([]);
  });
});

describe('parseImportCsv — line endings and uneven rows', () => {
  it('reads a file with old Mac line endings the same as the original', () => {
    const original = fixture('tcgplayer.csv');
    const oldMac = original.replace(/\r?\n/g, '\r');
    expect(oldMac).not.toContain('\n');
    expect(parseImportCsv(oldMac)).toEqual(parseImportCsv(original));
  });

  it('keeps a row with fewer cells than the header, with one copy', () => {
    const { rows, skipped } = parseImportCsv('Name,Set,Card Number,Quantity\nPikachu,Base Set');
    expect(rows).toMatchObject([{ name: 'Pikachu', setName: 'Base Set', number: null, quantity: 1 }]);
    expect(skipped).toEqual([]);
  });

  it('skips, not drops, a short row that has no name or number', () => {
    const { rows, skipped } = parseImportCsv('Set,Name,Card Number\nBase Set');
    expect(rows).toEqual([]);
    expect(skipped).toMatchObject([{ line: 2, kind: 'no-identity' }]);
  });

  it('ignores cells past the last header without shifting the next row', () => {
    const { rows } = parseImportCsv('Name,Set,Card Number,Quantity\nMew,Base Set,8,2,extra,9\nAbra,Base Set,43,3');
    expect(rows).toMatchObject([
      { line: 2, name: 'Mew', setName: 'Base Set', number: '8', quantity: 2 },
      { line: 3, name: 'Abra', setName: 'Base Set', number: '43', quantity: 3 },
    ]);
  });
});
