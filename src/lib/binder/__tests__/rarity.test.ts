import fixture from '../__fixtures__/catalogue-rarities.json';
import { RARITY_LADDER, isFullArt, rarityBucket, rarityRank } from '../rarity';

describe('rarity ladder', () => {
  it('knows every rarity string in the real catalogue', () => {
    expect(fixture).toHaveLength(34);
    for (const rarity of fixture) {
      expect(rarityRank(rarity)).toBeLessThan(RARITY_LADDER.length);
    }
  });

  it('ignores case, because TCGdex is inconsistent about it', () => {
    expect(rarityRank('illustration rare')).toBe(rarityRank('Illustration Rare'));
    expect(rarityRank('illustration rare')).toBeLessThan(RARITY_LADDER.length);
  });

  it('orders common to rarest', () => {
    expect(rarityRank('Common')).toBeLessThan(rarityRank('Double rare'));
    expect(rarityRank('Double rare')).toBeLessThan(rarityRank('Special illustration rare'));
    expect(rarityRank('Special illustration rare')).toBeLessThan(rarityRank('Hyper rare'));
  });

  it('puts unknown rarities after known ones and null last', () => {
    expect(rarityRank('Made Up')).toBe(RARITY_LADDER.length);
    expect(rarityRank(null)).toBe(RARITY_LADDER.length + 1);
  });

  it('keeps ladder buckets non-decreasing so rank order never splits a bucket', () => {
    const buckets = RARITY_LADDER.map((step) => step.bucket);
    expect(buckets).toEqual([...buckets].sort((a, b) => a - b));
  });

  it('keeps the 0-7 bucket contract', () => {
    expect(rarityBucket('Common')).toBe(0);
    expect(rarityBucket('Rare Holo')).toBe(1);
    expect(rarityBucket('Double rare')).toBe(2);
    expect(rarityBucket('Ultra Rare')).toBe(3);
    expect(rarityBucket('Illustration rare')).toBe(4);
    expect(rarityBucket('Special illustration rare')).toBe(5);
    expect(rarityBucket('Hyper rare')).toBe(6);
    expect(rarityBucket('Promo')).toBe(7);
    expect(rarityBucket('Made Up')).toBe(7);
    expect(rarityBucket(null)).toBe(7);
  });
});

describe('isFullArt', () => {
  it('is true for ultra rare, illustration, special illustration and hyper buckets', () => {
    for (const rarity of ['Ultra Rare', 'Illustration Rare', 'Special Illustration Rare', 'Hyper Rare', 'Secret Rare']) {
      expect(isFullArt(rarity)).toBe(true);
    }
  });

  it('is false for framed buckets, promos and unknown rarities', () => {
    for (const rarity of ['Common', 'Rare', 'Double Rare', 'Promo', 'Something New', null]) {
      expect(isFullArt(rarity)).toBe(false);
    }
  });
});
