interface LabelledPocket {
  slot: { cardId: string | null };
  cardName: string | null;
  template?: { filled: boolean; outOfScope: boolean; placeholderText: string | null };
}

/** What a screen reader says for a pocket, which otherwise shows only the card art. */
export function pocketLabel({ slot, cardName, template }: LabelledPocket): string {
  const placeholder = template?.placeholderText ?? null;
  if (slot.cardId === null && placeholder === null) return 'Empty pocket';
  const name = placeholder ?? cardName ?? 'Card';
  if (!template) return name;
  const owned = template.filled ? 'owned' : 'missing';
  return `${name}, ${owned}${template.outOfScope ? ', not in this binder' : ''}`;
}
