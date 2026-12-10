import { artistKey, buildArtistIndex, cardHasArtist, splitCredits } from '../artists';

describe('splitCredits', () => {
  it('splits joint credits on a slash', () => {
    expect(splitCredits('Nobusawa/Mochipuyo')).toEqual(['Nobusawa', 'Mochipuyo']);
  });

  it('drops a leading Direc. role marker from each part', () => {
    expect(splitCredits('Wataru Kawahara/Direc. Shinji Higuchi')).toEqual([
      'Wataru Kawahara',
      'Shinji Higuchi',
    ]);
  });

  it('returns nothing for null, empty and N/A in any case', () => {
    expect(splitCredits(null)).toEqual([]);
    expect(splitCredits('')).toEqual([]);
    expect(splitCredits('N/A')).toEqual([]);
    expect(splitCredits('n/a')).toEqual([]);
  });

  it('keeps a company credit unchanged', () => {
    expect(splitCredits('Illus. & Direc. The Pokémon Company Art Team')).toEqual([
      'Illus. & Direc. The Pokémon Company Art Team',
    ]);
  });

  it('drops empty parts', () => {
    expect(splitCredits('A// B /')).toEqual(['A', 'B']);
  });
});

describe('artistKey', () => {
  it('merges spacing variants', () => {
    expect(artistKey('Miki Tanaka')).toBe(artistKey('MikiTanaka'));
    expect(artistKey('aky CG Works')).toBe(artistKey('akyCG Works'));
  });

  it('merges case variants', () => {
    expect(artistKey('saino misaki')).toBe(artistKey('Saino Misaki'));
  });
});

describe('buildArtistIndex', () => {
  it('merges spellings, splits credits and sorts by name', () => {
    const index = buildArtistIndex(['Miki Tanaka', 'Miki Tanaka', 'MikiTanaka', null, 'Nobusawa/Mochipuyo']);
    expect(index.map((e) => [e.name, e.cardCount])).toEqual([
      ['Miki Tanaka', 3],
      ['Mochipuyo', 1],
      ['Nobusawa', 1],
    ]);
  });

  it('breaks spelling ties alphabetically', () => {
    const index = buildArtistIndex(['saino misaki', 'Saino Misaki']);
    expect(index).toHaveLength(1);
    expect(index[0].name).toBe(['saino misaki', 'Saino Misaki'].sort((a, b) => a.localeCompare(b))[0]);
  });
});

describe('cardHasArtist', () => {
  it('matches any credited artist by key', () => {
    expect(cardHasArtist('Nobusawa/Mochipuyo', artistKey('Mochipuyo'))).toBe(true);
    expect(cardHasArtist('Nobusawa/Mochipuyo', artistKey('Other'))).toBe(false);
    expect(cardHasArtist(null, artistKey('Other'))).toBe(false);
  });
});
