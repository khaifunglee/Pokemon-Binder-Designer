import {
  COLOUR_GROUP_KEYS,
  GROUP_LABELS,
  RARITY_GROUP_KEYS,
  defaultGroupOrder,
  normaliseGroupOrder,
  tailKeys,
} from '../groupKeys';

describe('normaliseGroupOrder', () => {
  it('keeps the stored order, drops unknown and repeated keys, and adds missing keys', () => {
    const result = normaliseGroupOrder('colour-gradient', ['pink', 'red', 'bogus', 'red']);
    // Missing keys that follow 'pink' by default (light, white...) slot in right after it.
    expect(result[0]).toBe('pink');
    expect(result.indexOf('pink')).toBeLessThan(result.indexOf('red'));
    expect([...result].sort()).toEqual([...COLOUR_GROUP_KEYS].sort());
    expect(result).not.toContain('bogus');
    expect(result.indexOf('brown')).toBe(result.indexOf('red') + 1);
  });

  it('returns the default order when nothing is stored', () => {
    expect(normaliseGroupOrder('rarity', undefined)).toEqual([...RARITY_GROUP_KEYS]);
  });

  it('puts a missing key at the front when no earlier default key is present', () => {
    const result = normaliseGroupOrder('rarity', ['rare', 'common']);
    expect(result[0]).toBe('rare');
    expect(result).toHaveLength(RARITY_GROUP_KEYS.length);
  });
});

describe('defaultGroupOrder and tailKeys', () => {
  it('lists only draggable keys in the default order', () => {
    expect(defaultGroupOrder('colour-gradient')).toEqual([...COLOUR_GROUP_KEYS]);
  });

  it('has fixed tail keys per strategy', () => {
    expect(tailKeys('colour-gradient')).toEqual(['no-image', 'pending']);
    expect(tailKeys('energy-type')).toEqual(['other']);
    expect(tailKeys('rarity')).toEqual([]);
  });
});

describe('GROUP_LABELS', () => {
  it('has readable labels', () => {
    expect(GROUP_LABELS['promo-other']).toBe('Promo & other');
    expect(GROUP_LABELS['special-illustration']).toBe('Special illustration');
    expect(GROUP_LABELS['no-image']).toBe('No image');
    expect(GROUP_LABELS.pending).toBe('Not sorted yet');
    expect(GROUP_LABELS.lightning).toBe('Lightning');
  });
});
