import { generationRange, parseTemplateScope, scopeLabel, type TemplateScope } from '../scope';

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
    { type: 'artist', artist: 'Mitsuhiro Arita' },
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
    expect(scopeLabel({ type: 'artist', artist: 'Mitsuhiro Arita' })).toBe(
      'Artist: Mitsuhiro Arita',
    );
  });
});
