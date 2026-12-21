import { fnv1a32, pocketFingerprint, slotFingerprint } from '../fingerprint';

const pocket = (cardId: string, variant: string | null = 'normal', condition: string | null = null) => ({
  cardId,
  variant,
  condition,
});

describe('fnv1a32', () => {
  it('matches the published FNV-1a 32-bit test vectors', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
  });
});

describe('pocketFingerprint', () => {
  const base = [pocket('a'), null, pocket('b', 'holo'), pocket('c', null, 'NM')];

  it('gives the same value for the same pockets', () => {
    const copy = base.map((p) => (p === null ? null : { ...p }));
    expect(pocketFingerprint(copy)).toBe(pocketFingerprint(base));
  });

  it('is prefixed with the pocket count', () => {
    expect(pocketFingerprint(base)).toMatch(/^4:[0-9a-f]{8}$/);
  });

  it('changes when two cards swap pockets', () => {
    const swapped = [base[2], null, base[0], base[3]];
    expect(pocketFingerprint(swapped)).not.toBe(pocketFingerprint(base));
  });

  it('changes when a variant changes', () => {
    const changed = [pocket('a', 'reverse'), null, base[2], base[3]];
    expect(pocketFingerprint(changed)).not.toBe(pocketFingerprint(base));
  });

  it('changes when a condition changes', () => {
    const changed = [base[0], null, base[2], pocket('c', null, 'LP')];
    expect(pocketFingerprint(changed)).not.toBe(pocketFingerprint(base));
  });

  it('changes when an empty pocket is added', () => {
    expect(pocketFingerprint([...base, null])).not.toBe(pocketFingerprint(base));
  });

  it('tells a missing variant apart from an empty-string variant', () => {
    expect(pocketFingerprint([pocket('a', null)])).not.toBe(pocketFingerprint([pocket('a', '')]));
  });

  it('is stable for a binder with no pockets', () => {
    expect(pocketFingerprint([])).toBe(pocketFingerprint([]));
    expect(pocketFingerprint([])).toMatch(/^0:[0-9a-f]{8}$/);
  });
});

describe('slotFingerprint', () => {
  const slot = (
    slotId: string,
    cardId: string | null = null,
    variant: string | null = null,
    seenCardId: string | null = null,
    dexNumber: number | null = null,
  ) => ({ slotId, cardId, variant, seenCardId, dexNumber });
  const base = [slot('s0', 'a'), slot('s1', null, null, null, 25), slot('s2', 'b', 'holo', 'b')];

  it('gives the same value for the same pockets, prefixed with the count', () => {
    expect(slotFingerprint(base.map((s) => ({ ...s })))).toBe(slotFingerprint(base));
    expect(slotFingerprint(base)).toMatch(/^3:[0-9a-f]{8}$/);
  });

  it.each([
    ['slot id', { slotId: 'sX' }],
    ['card', { cardId: 'z' }],
    ['variant', { variant: 'reverse' }],
    ['seen card', { seenCardId: 'a' }],
    ['dex number', { dexNumber: 7 }],
  ])('changes when a pocket\'s %s changes', (_label, change) => {
    const changed = [{ ...base[0], ...change }, base[1], base[2]];
    expect(slotFingerprint(changed)).not.toBe(slotFingerprint(base));
  });

  it('changes when two pockets swap places', () => {
    expect(slotFingerprint([base[1], base[0], base[2]])).not.toBe(slotFingerprint(base));
  });
});
