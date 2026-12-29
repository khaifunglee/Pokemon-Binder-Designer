import {
  chooseVariant,
  matchCardInSet,
  namesAgree,
  normalizeCardName,
  numberKey,
  planImport,
  buildSetIndex,
  resolveRowSets,
  resolveRows,
  resolveSetRef,
} from '../resolve';
import type { CardRef, SetRef, SetResolution } from '../resolve';
import { parseImportCsv } from '../formats';
import { spawnSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

const sets: SetRef[] = [
  { id: 'sv1', name: 'Scarlet & Violet', ptcgoCode: 'SVI' },
  { id: 'sv3', name: 'Obsidian Flames', ptcgoCode: 'OBF' },
  { id: 'cel25', name: 'Celebrations', ptcgoCode: 'CEL' },
  { id: 'cel25c', name: 'Celebrations: Classic Collection', ptcgoCode: 'CEL' },
];

describe('numberKey', () => {
  it('strips leading zeros and uppercases', () => {
    expect(numberKey('025')).toBe('25');
    expect(numberKey('25')).toBe('25');
    expect(numberKey('tg12')).toBe('TG12');
    expect(numberKey('0')).toBe('0');
    expect(numberKey('016')).toBe('16');
  });
});

/** The resolved set id, or the status when the row's set did not resolve. */
const setOutcome = (resolution: SetResolution): string =>
  resolution.status === 'resolved' ? resolution.set.id : resolution.status;

describe('resolveSetRef', () => {
  const resolve = (setCode: string | null, setName: string | null) =>
    setOutcome(resolveSetRef({ setCode, setName }, buildSetIndex(sets)));

  it('matches ptcgo code case-insensitively', () => {
    expect(resolve('svi', null)).toBe('sv1');
  });

  it('matches API id and set name via the name column', () => {
    expect(resolve(null, 'cel25')).toBe('cel25');
    expect(resolve(null, 'Obsidian Flames')).toBe('sv3');
    expect(resolve(null, 'Celebrations: Classic Collection')).toBe('cel25c');
  });

  it('uses whichever of code and name resolves when the other does not', () => {
    expect(resolve('OBF', 'Some Unknown Set')).toBe('sv3');
    expect(resolve('ZZZ', 'Obsidian Flames')).toBe('sv3');
  });

  it('reports a conflict when the code and the name resolve to different sets', () => {
    expect(resolve('OBF', 'Scarlet & Violet')).toBe('conflict');
  });

  it('reports unrecognized when nothing matches', () => {
    expect(resolve('ZZZ', 'Unknown Set')).toBe('unrecognized');
    expect(resolve(null, null)).toBe('unrecognized');
  });
});

const cards: CardRef[] = [
  { id: 'cel25-5', name: 'Pikachu', number: '5', variants: ['normal', 'reverseHolofoil'] },
  { id: 'cel25-11', name: 'Mew', number: '11', variants: ['holofoil'] },
  { id: 'cel25-11a', name: 'Mew (Alt)', number: '11a', variants: ['holofoil'] },
];

describe('matchCardInSet without a number', () => {
  const byName = (name: string, inSet: CardRef[]) =>
    matchCardInSet({ name, number: null, variantHint: null, variantRaw: null }, inSet, 'sv1');
  const card = (id: string, name: string): CardRef => ({ id, name, number: id, variants: ['normal'] });

  it.each([
    ['Charizard ex', 'Charizard-ex'],
    ['Nidoran M', 'Nidoran♂'],
    ["Professor's Research [Professor Sada]", "Professor's Research (Professor Sada)"],
  ])('matches "%s" to "%s"', (rowName, cardName) => {
    expect(byName(rowName, [card('1', cardName)])).toMatchObject({ status: 'matched' });
  });

  it('still reports two cards that share the normalised name', () => {
    expect(byName('Charizard ex', [card('1', 'Charizard ex'), card('2', 'Charizard-ex')])).toEqual({
      status: 'ambiguous',
    });
  });
});

describe('matching many rows against one set', () => {
  /** A card that counts how often its name is read, which each normalisation does once. */
  const countedCard = (id: string, name: string, reads: { count: number }): CardRef => ({
    id,
    get name() {
      reads.count += 1;
      return name;
    },
    number: id,
    variants: ['normal'],
  });

  it('normalises each card name once across numberless rows', () => {
    const reads = { count: 0 };
    const inSet = [countedCard('1', 'Pikachu', reads), countedCard('2', 'Charizard-ex', reads)];
    const row = { number: null, variantHint: null, variantRaw: null };

    for (let i = 0; i < 50; i++) {
      expect(matchCardInSet({ ...row, name: 'Mewtwo' }, inSet, 'sv1')).toEqual({
        status: 'no-card',
      });
    }

    expect(reads.count).toBe(inSet.length);
  });
});

describe('matchCardInSet', () => {
  it('matches by normalized number', () => {
    const m = matchCardInSet(
      { name: null, number: '005', variantHint: null, variantRaw: null },
      cards,
      'cel25',
    );
    expect(m).toEqual({
      status: 'matched',
      card: cards[0],
      variant: 'normal',
      variantWarning: null,
    });
  });

  it('uses the variant hint only when the card has that variant', () => {
    const hinted = matchCardInSet(
      { name: null, number: '5', variantHint: 'reverseHolofoil', variantRaw: null },
      cards,
      'cel25',
    );
    expect(hinted).toMatchObject({ variant: 'reverseHolofoil' });
    const bogus = matchCardInSet(
      { name: null, number: '11', variantHint: 'reverseHolofoil', variantRaw: null },
      cards,
      'cel25',
    );
    expect(bogus).toMatchObject({ variant: 'holofoil' });
  });

  it('falls back to unique name match without a number', () => {
    expect(
      matchCardInSet({ name: 'Mew', number: null, variantHint: null, variantRaw: null }, cards, 'cel25'),
    ).toMatchObject({ card: cards[1] });
  });

  it('reports no-card and ambiguous', () => {
    expect(
      matchCardInSet({ name: 'Missing', number: null, variantHint: null, variantRaw: null }, cards, 'cel25'),
    ).toEqual({ status: 'no-card' });
    const dupes: CardRef[] = [
      { id: 'x-1', name: 'Twin', number: '1', variants: ['normal'] },
      { id: 'x-1b', name: 'Twin', number: '1', variants: ['normal'] },
    ];
    expect(
      matchCardInSet({ name: 'Twin', number: '1', variantHint: null, variantRaw: null }, dupes, 'x'),
    ).toEqual({ status: 'ambiguous' });
  });

  it('disambiguates shared numbers by name', () => {
    const shared: CardRef[] = [
      { id: 'y-1', name: 'Alpha', number: '1', variants: ['normal'] },
      { id: 'y-1x', name: 'Beta', number: '01', variants: ['normal'] },
    ];
    expect(
      matchCardInSet({ name: 'Beta', number: '1', variantHint: null, variantRaw: null }, shared, 'y'),
    ).toMatchObject({ card: shared[1] });
  });
});

describe('normalizeCardName', () => {
  it('unifies hyphenated suffixes, gender signs and bracket styles', () => {
    expect(normalizeCardName('Pikachu & Zekrom-GX')).toBe(normalizeCardName('Pikachu & Zekrom GX'));
    expect(normalizeCardName('Nidoran M')).toBe(normalizeCardName('Nidoran ♂'));
    expect(normalizeCardName('Nidoran ♂')).toBe(normalizeCardName('Nidoran♂'));
    expect(normalizeCardName('Nidoran F')).toBe(normalizeCardName('Nidoran ♀'));
    expect(normalizeCardName('Nidoran ♂')).not.toBe(normalizeCardName('Nidoran ♀'));
    expect(normalizeCardName("Professor's Research [Professor Juniper]")).toBe(
      normalizeCardName("Professor's Research (Professor Juniper)"),
    );
  });
});

describe('normalizeCardName on long whitespace runs', () => {
  // Non-ASCII on purpose: Hermes only backtracks quadratically on such strings.
  const longName = `Flabébé${' '.repeat(50_000)}Ex`;

  it('normalizes a 50k-space name quickly', () => {
    const started = Date.now();
    expect(normalizeCardName(longName)).toBe('flabébé ex');
    expect(Date.now() - started).toBeLessThan(100);
  });

  // V8 hides the quadratic backtracking that Hermes (the app's engine) hits,
  // so the same check also runs in a Hermes VM when React Native ships one.
  // From SDK 55 it ships only the compiler (`hermes-compiler`), so this check
  // skips itself and the on-screen import check covers it.
  const hermesBin = join(
    dirname(require.resolve('react-native/package.json')),
    'sdks/hermesc',
    process.platform === 'darwin' ? 'osx-bin' : 'linux64-bin',
    'hermes',
  );
  const source = normalizeCardName.toString();
  // Coverage instrumentation adds counters Hermes can't see.
  const runnable = existsSync(hermesBin) && !source.includes('cov_');
  (runnable ? it : it.skip)('normalizes a 50k-space name quickly under Hermes', () => {
    const script = [
      `var normalizeCardName = ${source};`,
      `var name = 'Flab\\u00e9b\\u00e9' + new Array(50001).join(' ') + 'Ex';`,
      'var started = Date.now();',
      'var result = normalizeCardName(name);',
      "print(JSON.stringify({ result: result, ms: Date.now() - started }));",
    ].join('\n');
    const dir = mkdtempSync(join(tmpdir(), 'hermes-'));
    const file = join(dir, 'normalize.js');
    writeFileSync(file, script);
    try {
      const run = spawnSync(hermesBin, [file], { encoding: 'utf8', timeout: 3000 });
      expect(run.status).toBe(0);
      const output = JSON.parse(run.stdout) as { result: string; ms: number };
      expect(output.result).toBe('flabébé ex');
      expect(output.ms).toBeLessThan(100);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('matchCardInSet name fallback', () => {
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, '../__fixtures__', 'catalogue-snapshot.json'), 'utf8'),
  ) as { cards: Record<string, CardRef[]> };

  it('matches by name in a reprint set when the number finds nothing', () => {
    const m = matchCardInSet(
      { name: 'Pikachu & Zekrom-GX', number: '33', variantHint: null, variantRaw: null },
      snapshot.cards['30th-c'],
      '30th-c',
    );
    expect(m).toMatchObject({ status: 'matched', card: { id: '30th-c-008' } });
  });

  it('stays no-card in a reprint set when the name matches nothing', () => {
    expect(
      matchCardInSet(
        { name: 'Not A Card', number: '33', variantHint: null, variantRaw: null },
        snapshot.cards['30th-c'],
        '30th-c',
      ),
    ).toEqual({ status: 'no-card' });
  });

  it('ignores a number match whose name disagrees in a reprint set, matching by name instead', () => {
    const reprints = snapshot.cards['30th-c'];
    // 30th-c-004 is Genesect EX and 30th-c-009 Greninja BREAK: these are the original numbers.
    expect(
      matchCardInSet({ name: 'Charizard', number: '4', variantHint: null, variantRaw: null }, reprints, '30th-c'),
    ).toMatchObject({ status: 'matched', card: { id: '30th-c-001' } });
    expect(
      matchCardInSet({ name: 'Lugia', number: '9', variantHint: null, variantRaw: null }, reprints, '30th-c'),
    ).toMatchObject({ status: 'matched', card: { id: '30th-c-029' } });
  });

  it('keeps a number match in a reprint set when the name agrees', () => {
    expect(
      matchCardInSet(
        { name: 'Genesect-EX', number: '004', variantHint: null, variantRaw: null },
        snapshot.cards['30th-c'],
        '30th-c',
      ),
    ).toMatchObject({ status: 'matched', card: { id: '30th-c-004' } });
  });

  it('reports no-card in a reprint set when the number hits another card and the name matches nothing', () => {
    expect(
      matchCardInSet(
        { name: 'Not A Card', number: '4', variantHint: null, variantRaw: null },
        snapshot.cards['30th-c'],
        '30th-c',
      ),
    ).toEqual({ status: 'no-card' });
  });

  it('never falls back to the name outside reprint sets', () => {
    expect(
      matchCardInSet(
        { name: 'Arboliva', number: '999', variantHint: null, variantRaw: null },
        snapshot.cards['me06'],
        'me06',
      ),
    ).toEqual({ status: 'no-card' });
  });
});

describe('chooseVariant', () => {
  it('uses the hint when the card has it', () => {
    expect(chooseVariant('holofoil', 'Holofoil', ['normal', 'holofoil'])).toEqual({
      variant: 'holofoil',
      warning: null,
    });
  });

  it('lets 1st Edition follow the card finish, both ways', () => {
    expect(
      chooseVariant('1stEditionNormal', '1st Edition', ['holofoil', '1stEditionHolofoil']),
    ).toEqual({ variant: '1stEditionHolofoil', warning: null });
    expect(
      chooseVariant('1stEditionHolofoil', '1st Edition Holofoil', ['normal', '1stEditionNormal']),
    ).toEqual({ variant: '1stEditionNormal', warning: null });
  });

  it('falls back to the first variant with a warning naming the file text', () => {
    expect(chooseVariant('reverseHolofoil', 'Reverse Holo', ['holofoil'])).toEqual({
      variant: 'holofoil',
      warning: { requested: 'Reverse Holo' },
    });
    expect(chooseVariant(null, 'Alternate Art', ['holofoil'])).toEqual({
      variant: 'holofoil',
      warning: { requested: 'Alternate Art' },
    });
  });

  it('gives no warning when the row names no variant', () => {
    expect(chooseVariant(null, null, ['normal', 'reverseHolofoil'])).toEqual({
      variant: 'normal',
      warning: null,
    });
    expect(chooseVariant(null, null, [])).toEqual({ variant: 'normal', warning: null });
  });
});

describe('planImport', () => {
  const rows = [
    { cardId: 'a', variant: 'normal', quantity: 1 },
    { cardId: 'a', variant: 'holofoil', quantity: 1 },
    { cardId: 'a', variant: 'normal', quantity: 1 },
    { cardId: 'b', variant: 'normal', quantity: 1 },
  ];

  it('marks one owned entry per print, spares when the summed quantity is over 1', () => {
    const plan = planImport(rows, false, []);
    expect(plan.owned).toEqual([
      { cardId: 'a', variant: 'normal', spares: true },
      { cardId: 'a', variant: 'holofoil', spares: false },
      { cardId: 'b', variant: 'normal', spares: false },
    ]);
    expect(plan.sparesCount).toBe(1);
  });

  it('places one pocket per distinct print without stacking', () => {
    expect(planImport(rows, false, []).placements).toEqual([
      { cardId: 'a', variant: 'normal' },
      { cardId: 'a', variant: 'holofoil' },
      { cardId: 'b', variant: 'normal' },
    ]);
  });

  it('places one pocket per card with stacking, keeping other variants only in owned', () => {
    const plan = planImport(rows, true, []);
    expect(plan.placements).toEqual([
      { cardId: 'a', variant: 'normal' },
      { cardId: 'b', variant: 'normal' },
    ]);
    expect(plan.owned).toHaveLength(3);
  });

  it('skips prints already in the binder (importing the same file twice)', () => {
    const pockets = [
      { slotId: 's1', cardId: 'a', variant: 'normal' },
      { slotId: 's2', cardId: 'a', variant: 'holofoil' },
      { slotId: 's3', cardId: 'b', variant: 'normal' },
      { slotId: 's4', cardId: null, variant: null },
    ];
    expect(planImport(rows, false, pockets).placements).toEqual([]);
    expect(planImport(rows, true, pockets).placements).toEqual([]);
  });

  it('with stacking, a card already in the binder under any variant is not re-placed', () => {
    const pockets = [{ slotId: 's1', cardId: 'a', variant: 'holofoil' }];
    expect(planImport(rows, true, pockets).placements).toEqual([
      { cardId: 'b', variant: 'normal' },
    ]);
  });

  it('has no cap: quantity 5000 is one placement with spares', () => {
    const plan = planImport([{ cardId: 'a', variant: 'normal', quantity: 5000 }], false, []);
    expect(plan.placements).toEqual([{ cardId: 'a', variant: 'normal' }]);
    expect(plan.owned).toEqual([{ cardId: 'a', variant: 'normal', spares: true }]);
  });
});

describe('resolveSetRef against the catalogue snapshot', () => {
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, '../__fixtures__', 'catalogue-snapshot.json'), 'utf8'),
  ) as { sets: SetRef[] };
  const resolveId = (setCode: string | null, setName: string | null) => {
    const resolution = resolveSetRef({ setCode, setName }, buildSetIndex(snapshot.sets));
    return resolution.status === 'resolved' ? resolution.set.id : null;
  };

  it('resolves platform names through cleaning and aliases', () => {
    expect(resolveId(null, 'SV01: Scarlet & Violet Base Set')).toBe('sv01');
    expect(resolveId(null, 'ME: Mega Evolution Promo')).toBe('mep');
    expect(resolveId('me55c', '30th Celebration: Classic Collection')).toBe('30th-c');
    expect(resolveId('sv4pt5', 'Paldean Fates')).toBe('sv04.5');
    expect(resolveId('base1', 'Base')).toBe('base1');
    expect(resolveId('mee', 'Mega Evolution Energies')).toBe('mee');
    expect(resolveId(null, 'Aquapolis')).toBe('ecard2');
  });

  it('ignores a ptcgo code shared by two sets', () => {
    expect(resolveId('30C', null)).toBeNull();
  });

  it('returns null for a set the catalogue does not have', () => {
    expect(resolveId('mcd26', "McDonald's Collection 2026")).toBeNull();
  });

  it('treats a code that is one set\'s id and another set\'s ptcgo code as unresolved', () => {
    // "G1" is Generations' id and Gym Heroes' ptcgo code.
    expect(resolveId('G1', null)).toBeNull();
    expect(resolveId('G1', 'Gym Heroes')).toBe('gym1');
    expect(resolveId('g1', 'Generations')).toBe('g1');
  });

  it('does not let a set code override a set name that names another set', () => {
    const resolution = resolveSetRef(
      { setCode: 'SVI', setName: 'Obsidian Flames' },
      buildSetIndex(snapshot.sets),
    );
    expect(setOutcome(resolution)).toBe('conflict');
  });
});

describe('resolveRows with an empty catalogue set', () => {
  it('reports the set as having no cards and matches nothing', () => {
    const row = {
      line: 2,
      name: 'Pikachu',
      setCode: 'SVI',
      setName: null,
      number: '25',
      quantity: 1,
      variantHint: null,
      variantRaw: null,
      condition: null,
    };
    const result = resolveRows([row], sets, () => []);
    expect(result.matched).toEqual([]);
    expect(result.problems).toEqual([
      { line: 2, detail: 'set has no cards in the catalogue yet: Scarlet & Violet' },
    ]);
  });
});

describe('resolveRows keeps the parsed row order', () => {
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, '../__fixtures__', 'catalogue-snapshot.json'), 'utf8'),
  ) as { sets: SetRef[]; cards: Record<string, CardRef[]> };

  it('places pkmnbindr rows by position, not by file line', () => {
    const csv = [
      'position,card.id,card.name,card.set.id,card.set.name,card.number,card.reverseHolo',
      "2,base1-27,Farfetch'd,base1,Base,27/102,false",
      '0,base1-10,Mewtwo,base1,Base,10/102,false',
      '1,base1-1,Alakazam,base1,Base,1/102,false',
    ].join('\n');
    const parsed = parseImportCsv(csv);
    const resolution = resolveRows(parsed.rows, snapshot.sets, (id) =>
      Object.hasOwn(snapshot.cards, id) ? snapshot.cards[id] : [],
    );
    const plan = planImport(
      resolution.matched.map((m) => ({ cardId: m.cardId, variant: m.variant, quantity: 1 })),
      false,
      [],
    );
    expect(plan.placements.map((p) => p.cardId)).toEqual(['base1-10', 'base1-1', 'base1-27']);
  });

  it('lists problems in the parsed row order too', () => {
    const csv = [
      'position,card.id,card.name,card.set.id,card.set.name,card.number,card.reverseHolo',
      '1,x-1,Nothing,zzz1,No Such Set,1/1,false',
      '0,x-2,Nothing,zzz2,Another Missing Set,2/1,false',
    ].join('\n');
    const resolution = resolveRows(parseImportCsv(csv).rows, snapshot.sets, () => []);
    expect(resolution.problems.map((p) => p.line)).toEqual([3, 2]);
  });
});

describe('resolveRows with a set code and name that disagree', () => {
  it('reports the row as a problem naming both values', () => {
    const row = {
      line: 4,
      name: 'Pikachu',
      setCode: 'OBF',
      setName: 'Scarlet & Violet',
      number: '25',
      quantity: 1,
      variantHint: null,
      variantRaw: null,
      condition: null,
    };
    const result = resolveRows([row], sets, () => cards);
    expect(result.matched).toEqual([]);
    expect(result.problems).toEqual([
      { line: 4, detail: 'set code and set name disagree: "OBF" vs "Scarlet & Violet"' },
    ]);
  });
});

describe('resolveRowSets: one set resolution per import', () => {
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, '../__fixtures__', 'catalogue-snapshot.json'), 'utf8'),
  ) as { sets: SetRef[] };
  const row = (line: number, setCode: string | null, setName: string | null) => ({
    line,
    name: 'Pikachu',
    setCode,
    setName,
    number: '5',
    quantity: 1,
    variantHint: null,
    variantRaw: null,
    condition: null,
  });

  it('gives each row the same result as resolveSetRef', () => {
    const rows = [
      row(2, 'SVI', null),
      row(3, 'G1', 'Gym Heroes'),
      row(4, 'SVI', 'Obsidian Flames'),
      row(5, null, 'SV01: Scarlet & Violet Base Set'),
      row(6, 'zzz', null),
      row(7, 'SVI', null),
    ];
    const index = buildSetIndex(snapshot.sets);
    expect(resolveRowSets(rows, snapshot.sets)).toEqual(rows.map((r) => resolveSetRef(r, index)));
  });

  it('resolves 20,000 rows with distinct unknown sets quickly', () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => row(i + 2, `zz${i}`, `Unknown Set ${i}`));
    const started = Date.now();
    const resolutions = resolveRowSets(rows, snapshot.sets);
    expect(Date.now() - started).toBeLessThan(500);
    expect(resolutions.every((r) => r.status === 'unrecognized')).toBe(true);
  });

  it('lets resolveRows use resolutions computed earlier instead of resolving again', () => {
    // The row names no known set; the precomputed resolution decides.
    const rows = [row(2, 'zzz', null)];
    const result = resolveRows(rows, sets, () => cards, [{ status: 'resolved', set: sets[2] }]);
    expect(result.problems).toEqual([]);
    expect(result.matched.map((m) => `${m.setId}:${m.cardId}`)).toEqual(['cel25:cel25-5']);
  });

  it('rejects resolutions that do not line up with the rows', () => {
    expect(() => resolveRows([row(2, 'SVI', null)], sets, () => cards, [])).toThrow();
  });
});

describe('namesAgree', () => {
  it.each([
    ['Basic Grass Energy', 'Grass Energy'],
    ["Brock's Rhydon", 'Rhydon'],
    ['Nidoran M', 'Nidoran♂'],
    ['Pikachu & Zekrom GX', 'Pikachu & Zekrom-GX'],
    ['Charizard ex', 'Charizard EX'],
    ['Flabébé', 'Flabebe'],
    ["Professor's Research [Professor Juniper]", "Professor's Research"],
    ["Pikachu - 020/M-P (McDonald's)", 'Pikachu'],
    ['Meganium - 001', 'Meganium'],
    ['Pikachu', 'Pikachu'],
  ])('agrees: %s / %s, in both directions', (a, b) => {
    expect(namesAgree(a, b)).toBe(true);
    expect(namesAgree(b, a)).toBe(true);
  });

  it.each([
    ['Pikachu', 'Toedscool'],
    ['Charizard ex', 'Ninetales'],
    ['Charizard', "Brock's Rhydon"],
    ['Mew', 'Mewtwo'],
  ])('disagrees: %s / %s', (a, b) => {
    expect(namesAgree(a, b)).toBe(false);
    expect(namesAgree(b, a)).toBe(false);
  });

  it('never agrees when a side has nothing left after cleaning', () => {
    expect(namesAgree('!!!', 'Pikachu')).toBe(false);
    expect(namesAgree('Pikachu', '()')).toBe(false);
    expect(namesAgree('!!!', '!!!')).toBe(false);
    expect(namesAgree('', '')).toBe(false);
  });

  it('stays fast on long runs of brackets and spaces', () => {
    const started = Date.now();
    namesAgree('['.repeat(40_000) + 'x', 'Pikachu');
    namesAgree(' '.repeat(40_000) + 'x', 'x');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('matchCardInSet name check on a number match', () => {
  const setCards: CardRef[] = [
    { id: 'sv1-25', name: 'Toedscool', number: '025', variants: ['normal'] },
    { id: 'gym1-2', name: "Brock's Rhydon", number: '2', variants: ['holofoil'] },
  ];
  const row = (name: string | null, number: string | null) => ({
    name,
    number,
    variantHint: null,
    variantRaw: null,
  });

  it('refuses a number match whose name belongs to another card', () => {
    expect(matchCardInSet(row('Pikachu', '025'), setCards, 'sv1')).toEqual({
      status: 'name-mismatch',
      card: setCards[0],
    });
    expect(matchCardInSet(row('Charizard', '2'), setCards, 'gym1')).toMatchObject({
      status: 'name-mismatch',
    });
  });

  it('still matches when the names agree', () => {
    expect(matchCardInSet(row('Rhydon', '2'), setCards, 'gym1')).toMatchObject({
      status: 'matched',
      card: setCards[1],
    });
  });

  it('keeps matching by number alone when the row has no name', () => {
    expect(matchCardInSet(row(null, '025'), setCards, 'sv1')).toMatchObject({ status: 'matched' });
  });
});

describe('resolveRows reports a name mismatch as a problem', () => {
  const rowFor = (name: string) => ({
    line: 7,
    name,
    setCode: 'SVI',
    setName: null,
    number: '025',
    quantity: 1,
    variantHint: null,
    variantRaw: null,
    condition: null,
  });
  const setCards: CardRef[] = [{ id: 'sv1-25', name: 'Toedscool', number: '025', variants: ['normal'] }];

  it('names the number, the set, the catalogue card and the row name', () => {
    const result = resolveRows([rowFor('Pikachu')], sets, () => setCards);
    expect(result.matched).toEqual([]);
    expect(result.problems).toEqual([
      { line: 7, detail: '#025 in Scarlet & Violet is Toedscool, not Pikachu' },
    ]);
  });

  it('imports the row when the name agrees', () => {
    const result = resolveRows([rowFor('Toedscool')], sets, () => setCards);
    expect(result.problems).toEqual([]);
    expect(result.matched).toHaveLength(1);
  });
});
