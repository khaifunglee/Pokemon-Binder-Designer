import {
  extrasUseVariants,
  generationRange,
  isFlexibleScope,
  MAX_TEMPLATE_EXTRAS,
  parseTemplateScope,
  scopeLabel,
  type TemplateScope,
} from '../scope';

describe('generationRange', () => {
  it('spans from the first generation start to the last generation end', () => {
    expect(generationRange(1, 3)).toEqual({ from: 1, to: 386 });
    expect(generationRange(9, 9)).toEqual({ from: 906, to: 1025 });
  });

  it('throws on an unknown generation or a reversed range', () => {
    expect(() => generationRange(0, 1)).toThrow();
    expect(() => generationRange(1, 10)).toThrow();
    expect(() => generationRange(3, 1)).toThrow();
  });
});

describe('parseTemplateScope', () => {
  const valid: TemplateScope[] = [
    { type: 'set', setId: 'sv2', mode: 'complete' },
    { type: 'set', setId: 'sv2', mode: 'master' },
    { type: 'pokedex', from: 1, to: 386 },
    { type: 'pokedex', from: 5, to: 5 },
    { type: 'artist', artist: 'Mitsuhiro Arita', extras: [] },
    { type: 'pokemon', dex: 25, mode: 'master', extras: [{ cardId: 'sv1-1', variant: 'holofoil' }] },
  ];

  it.each(valid)('accepts %j as an object and as a JSON string', (scope) => {
    expect(parseTemplateScope(scope)).toEqual(scope);
    expect(parseTemplateScope(JSON.stringify(scope))).toEqual(scope);
  });

  const invalid: [string, unknown][] = [
    ['reversed range', { type: 'pokedex', from: 5, to: 4 }],
    ['from zero', { type: 'pokedex', from: 0, to: 4 }],
    ['negative from', { type: 'pokedex', from: -1, to: 4 }],
    ['fractional from', { type: 'pokedex', from: 1.5, to: 4 }],
    ['to over cap', { type: 'pokedex', from: 1, to: 10000 }],
    ['unknown mode', { type: 'set', setId: 'x', mode: 'full' }],
    ['empty set id', { type: 'set', setId: '', mode: 'master' }],
    ['unknown type', { type: 'rarity' }],
    ['empty artist', { type: 'artist', artist: '' }],
    ['artist too long', { type: 'artist', artist: 'a'.repeat(101) }],
    ['artist with control char', { type: 'artist', artist: 'a\u0000b' }],
    ['artist with bidi override', { type: 'artist', artist: 'a‮b' }],
    ['extra key', { type: 'artist', artist: 'A', extra: 1 }],
    ['non-JSON string', 'not json'],
    ['null', null],
    ['array', []],
    ['number', 3],
  ];

  it.each(invalid)('rejects %s', (_name, value) => {
    expect(parseTemplateScope(value)).toBeNull();
  });

  it('rejects an own __proto__ key arriving through JSON', () => {
    const json = '{"type":"artist","artist":"A","__proto__":1}';
    expect(parseTemplateScope(json)).toBeNull();
  });
});

describe('scopeLabel', () => {
  it('labels a set scope with its name and mode', () => {
    expect(scopeLabel({ type: 'set', setId: 'sv2', mode: 'master' }, 'Paldea Evolved')).toBe(
      'Paldea Evolved · Master set',
    );
    expect(scopeLabel({ type: 'set', setId: 'sv2', mode: 'complete' }, 'Paldea Evolved')).toBe(
      'Paldea Evolved · Complete set',
    );
  });

  it('falls back to the set id when no name is given', () => {
    expect(scopeLabel({ type: 'set', setId: 'sv2', mode: 'complete' })).toBe('sv2 · Complete set');
  });

  it('names generations when the range is whole generations', () => {
    expect(scopeLabel({ type: 'pokedex', from: 1, to: 386 })).toBe('Pokédex #1–#386 (Gens 1–3)');
    expect(scopeLabel({ type: 'pokedex', from: 152, to: 251 })).toBe('Pokédex #152–#251 (Gen 2)');
  });

  it('shows a plain range otherwise', () => {
    expect(scopeLabel({ type: 'pokedex', from: 10, to: 40 })).toBe('Pokédex #10–#40');
  });

  it('labels an artist scope', () => {
    expect(scopeLabel({ type: 'artist', artist: 'Mitsuhiro Arita', extras: [] })).toBe(
      'Artist: Mitsuhiro Arita',
    );
  });

  it('labels a pokemon scope with the species name or the dex number', () => {
    const master: TemplateScope = { type: 'pokemon', dex: 25, mode: 'master', extras: [] };
    const complete: TemplateScope = { type: 'pokemon', dex: 25, mode: 'complete', extras: [] };
    expect(scopeLabel(master, 'Pikachu')).toBe('Pikachu · Master set');
    expect(scopeLabel(complete, 'Pikachu')).toBe('Pikachu · Complete');
    expect(scopeLabel(complete)).toBe('#25 · Complete');
  });
});

describe('template extras and the pokemon scope', () => {
  const holo = { cardId: 'sv1-1', variant: 'holofoil' };
  const master = (extras: unknown) => ({ type: 'pokemon', dex: 25, mode: 'master', extras });
  const complete = (extras: unknown) => ({ type: 'pokemon', dex: 25, mode: 'complete', extras });
  const artist = (extras: unknown) => ({ type: 'artist', artist: 'A', extras });

  it('parses an old artist scope without extras as extras: []', () => {
    expect(parseTemplateScope('{"type":"artist","artist":"Ken Sugimori"}')).toEqual({
      type: 'artist',
      artist: 'Ken Sugimori',
      extras: [],
    });
  });

  it('parses a pokemon scope', () => {
    const scope = master([holo]);
    expect(parseTemplateScope(JSON.parse(JSON.stringify(scope)))).toEqual(scope);
    expect(parseTemplateScope(JSON.stringify(scope))).toEqual(scope);
    expect(parseTemplateScope('{"type":"pokemon","dex":25,"mode":"complete"}')).toEqual({
      type: 'pokemon',
      dex: 25,
      mode: 'complete',
      extras: [],
    });
  });

  const badPokemon: [string, unknown][] = [
    ['dex 0', { type: 'pokemon', dex: 0, mode: 'master' }],
    ['dex 10000', { type: 'pokemon', dex: 10000, mode: 'master' }],
    ['dex 2.5', { type: 'pokemon', dex: 2.5, mode: 'master' }],
    ['mode x', { type: 'pokemon', dex: 25, mode: 'x' }],
    ['extra key foo', { type: 'pokemon', dex: 25, mode: 'master', foo: 1 }],
  ];
  it.each(badPokemon)('rejects bad pokemon scope: %s', (_name, value) => {
    expect(parseTemplateScope(value)).toBeNull();
  });

  const badExtras: [string, unknown][] = [
    ['extras not an array', master('nope')],
    ['501 entries', master(Array.from({ length: 501 }, (_, i) => ({ cardId: `c${i}`, variant: 'normal' })))],
    ['entry with extra key', master([{ ...holo, foo: 1 }])],
    ['entry missing variant', master([{ cardId: 'sv1-1' }])],
    ['empty cardId', master([{ cardId: '', variant: 'normal' }])],
    ['201-char cardId', master([{ cardId: 'a'.repeat(201), variant: 'normal' }])],
    ['unknown variant', master([{ cardId: 'sv1-1', variant: 'shiny' }])],
    ['variant on artist scope', artist([{ cardId: 'sv1-1', variant: 'normal' }])],
    ['variant on pokemon complete', complete([{ cardId: 'sv1-1', variant: 'normal' }])],
    ['duplicate cardId + variant', master([holo, { ...holo }])],
    ['non-object entry', master(['sv1-1'])],
  ];
  it.each(badExtras)('rejects bad extras: %s', (_name, value) => {
    expect(parseTemplateScope(value)).toBeNull();
  });

  it('rejects an extras entry carrying __proto__', () => {
    const json = '{"type":"artist","artist":"A","extras":[{"cardId":"x","variant":null,"__proto__":1}]}';
    expect(parseTemplateScope(json)).toBeNull();
  });

  it('accepts null variants on artist and pokemon complete, and the same card in two variants', () => {
    expect(parseTemplateScope(artist([{ cardId: 'x', variant: null }]))).not.toBeNull();
    expect(parseTemplateScope(complete([{ cardId: 'x', variant: null }]))).not.toBeNull();
    expect(
      parseTemplateScope(master([holo, { cardId: 'sv1-1', variant: 'normal' }])),
    ).not.toBeNull();
  });

  it('accepts a null variant on a master scope, once per card', () => {
    expect(parseTemplateScope(master([{ cardId: 'x', variant: null }]))).not.toBeNull();
    expect(
      parseTemplateScope(master([{ cardId: 'x', variant: null }, { cardId: 'x', variant: null }])),
    ).toBeNull();
  });

  it('accepts 500 extras on a pokemon master scope', () => {
    const extras = Array.from({ length: MAX_TEMPLATE_EXTRAS }, (_, i) => ({
      cardId: `c${i}`,
      variant: 'normal',
    }));
    expect(parseTemplateScope(master(extras))).toEqual(master(extras));
  });

  it('knows which scopes are flexible and which use variants for extras', () => {
    const artistScope = parseTemplateScope(artist([]));
    const masterScope = parseTemplateScope(master([]));
    const completeScope = parseTemplateScope(complete([]));
    expect(isFlexibleScope(artistScope)).toBe(true);
    expect(isFlexibleScope(masterScope)).toBe(true);
    expect(isFlexibleScope({ type: 'set', setId: 'sv2', mode: 'master' })).toBe(false);
    expect(isFlexibleScope({ type: 'pokedex', from: 1, to: 5 })).toBe(false);
    expect(isFlexibleScope(null)).toBe(false);
    if (!artistScope || !masterScope || !completeScope) throw new Error('fixtures must parse');
    if (!isFlexibleScope(artistScope) || !isFlexibleScope(masterScope) || !isFlexibleScope(completeScope)) {
      throw new Error('fixtures must be flexible');
    }
    expect(extrasUseVariants(masterScope)).toBe(true);
    expect(extrasUseVariants(completeScope)).toBe(false);
    expect(extrasUseVariants(artistScope)).toBe(false);
  });
});
