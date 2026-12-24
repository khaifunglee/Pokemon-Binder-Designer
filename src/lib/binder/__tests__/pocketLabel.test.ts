import { pocketLabel } from '../pocketLabel';

const collectionPocket = (cardId: string | null, cardName: string | null) => ({
  slot: { cardId },
  cardName,
});

const templatePocket = (
  cardName: string | null,
  template: { filled: boolean; outOfScope?: boolean; placeholderText?: string | null },
  cardId: string | null = 'sv1-1',
) => ({
  slot: { cardId },
  cardName,
  template: { outOfScope: false, placeholderText: null, ...template },
});

describe('pocketLabel', () => {
  it('names the card in a collection pocket', () => {
    expect(pocketLabel(collectionPocket('sv1-1', 'Pikachu'))).toBe('Pikachu');
  });

  it('says an empty pocket is empty', () => {
    expect(pocketLabel(collectionPocket(null, null))).toBe('Empty pocket');
  });

  it('says "Card" when the card has no name yet', () => {
    expect(pocketLabel(collectionPocket('sv1-1', null))).toBe('Card');
  });

  it('says whether a template card is owned or missing', () => {
    expect(pocketLabel(templatePocket('Pikachu', { filled: true }))).toBe('Pikachu, owned');
    expect(pocketLabel(templatePocket('Pikachu', { filled: false }))).toBe('Pikachu, missing');
  });

  it('uses the placeholder text of a pocket with no card to show', () => {
    expect(
      pocketLabel(templatePocket(null, { filled: false, placeholderText: '#025 Pikachu' }, null)),
    ).toBe('#025 Pikachu, missing');
  });

  it('keeps an empty template pocket short', () => {
    expect(pocketLabel(templatePocket(null, { filled: false }, null))).toBe('Empty pocket');
  });

  it('says when a card is no longer part of the template', () => {
    expect(pocketLabel(templatePocket('Mew', { filled: true, outOfScope: true }))).toBe(
      'Mew, owned, not in this binder',
    );
  });
});
