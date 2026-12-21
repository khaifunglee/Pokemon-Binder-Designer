import { normalizeVariant, normalizeNumber, parseImportCsv } from '../../import/formats';
import { KNOWN_VARIANTS } from '../../tcgdex/mappers';
import { buildCollectionCsv, csvFileStem, EXPORT_HEADER, formatCardNumber, printingForVariant, UnsupportedVariantError } from '../collectionCsv';

describe('printingForVariant', () => {
  it.each(KNOWN_VARIANTS)('maps %s to a printing the import reads back', (variant) => {
    expect(normalizeVariant(printingForVariant(variant))).toBe(variant);
  });

  it('throws for an unknown variant, including prototype names', () => {
    expect(() => printingForVariant('mystery')).toThrow();
    expect(() => printingForVariant('constructor')).toThrow();
  });
});

describe('formatCardNumber', () => {
  it('pads plain numbers and totals to three digits', () => {
    expect(formatCardNumber('86', 86)).toBe('086/086');
    expect(formatCardNumber('105', 86)).toBe('105/086');
  });

  it('keeps prefixed numbers and sets without a total as stored', () => {
    expect(formatCardNumber('TG12', 30)).toBe('TG12');
    expect(formatCardNumber('5', 0)).toBe('5');
  });

  it('is read back by the import as the plain number', () => {
    expect(normalizeNumber(formatCardNumber('105', 86))).toBe('105');
  });
});

describe('buildCollectionCsv', () => {
  it('writes the TCGplayer header and one row per entry', () => {
    const text = buildCollectionCsv([
      {
        setName: 'Black Bolt',
        printedTotal: 86,
        cardName: 'Seismitoad',
        number: '105',
        rarity: null,
        variant: 'reverseHolofoil',
        quantity: 2,
      },
    ]);
    expect(text.split('\r\n')).toEqual([
      EXPORT_HEADER.join(','),
      'Pokemon,Black Bolt,Seismitoad,105/086,,Near Mint,Reverse Holofoil,2',
      '',
    ]);
  });

  it('fails the whole export on an unknown variant instead of dropping the row', () => {
    expect(() =>
      buildCollectionCsv([
        { setName: 's', printedTotal: 1, cardName: 'c', number: '1', rarity: 'Common', variant: 'weird', quantity: 1 },
      ]),
    ).toThrow();
  });
});

describe('csvFileStem', () => {
  it('keeps letters and digits and turns the rest into single dashes', () => {
    expect(csvFileStem('Kanto & Johto #1')).toBe('kanto-johto-1');
    expect(csvFileStem('Élan')).toBe('elan');
  });

  it('cannot escape the directory and never comes out empty', () => {
    expect(csvFileStem('../../etc/passwd')).toBe('etc-passwd');
    expect(csvFileStem('???')).toBe('binder');
    expect(csvFileStem('a'.repeat(100))).toHaveLength(40);
  });
});

describe('buildCollectionCsv formula guard', () => {
  const entry = {
    setName: '=HYPERLINK("x")',
    printedTotal: 0,
    cardName: '@evil',
    number: '-5',
    rarity: null,
    variant: 'normal',
    quantity: 1,
  };

  it('guards the free-text columns, set name and product name', () => {
    const [, row] = buildCollectionCsv([entry]).split('\r\n');
    expect(row).toContain("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(row).toContain(",'@evil,");
  });

  it('guards a hostile number and rarity', () => {
    const [, row] = buildCollectionCsv([
      { ...entry, setName: 'Base', cardName: 'Pikachu', number: '-2+3', rarity: '=HYPERLINK("http://x","y")' },
    ]).split('\r\n');
    expect(row).toContain(",'-2+3,");
    expect(row).toContain("\"'=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"");
  });

  it.each([
    // [stored number, printed total, expected CSV cell, number the importer reads back]
    ['86', 86, '086/086', '086'],
    ['TG12', 172, 'TG12', 'TG12'],
    ['SV001', 91, 'SV001', 'SV001'],
  ])('writes number %s (total %i) as %s and the importer reads %s back', (number, printedTotal, cell, parsedNumber) => {
    const csv = buildCollectionCsv([{ ...entry, setName: 'Base', cardName: 'Pikachu', number, printedTotal }]);
    expect(csv.split('\r\n')[1]).toContain(`,${cell},`);
    expect(parseImportCsv(csv).rows[0].number).toBe(parsedNumber);
  });

  it('round trips a guarded number through the importer', () => {
    const parsed = parseImportCsv(buildCollectionCsv([{ ...entry, number: '-5' }]));
    expect(parsed.rows[0].number).toBe('-5');
  });

  it('round trips a guarded name through the importer', () => {
    const parsed = parseImportCsv(buildCollectionCsv([entry]));
    expect(parsed.rows[0].name).toBe('@evil');
    expect(parsed.rows[0].setName).toBe('=HYPERLINK("x")');
  });
});

describe('printingForVariant error', () => {
  it('names the variant in the error', () => {
    expect(() => printingForVariant('mystery')).toThrow('mystery');
  });
});

describe('buildCollectionCsv unknown variant', () => {
  it('reports the card id and variant', () => {
    const entry = { cardId: 'sv1-5', setName: 'S', printedTotal: 0, cardName: 'C', number: '5', rarity: null, variant: 'mystery', quantity: 1 };
    expect(() => buildCollectionCsv([entry])).toThrow(/sv1-5.*mystery/);
    let thrown: unknown;
    try {
      buildCollectionCsv([entry]);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(UnsupportedVariantError);
  });
});
