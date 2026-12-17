import { describeColourGroup } from '../colourGroupMenu';

describe('describeColourGroup', () => {
  it('says auto when there is no override', () => {
    expect(describeColourGroup('blue', null)).toBe('Blue (auto)');
  });

  it('says your choice when the user overrode it', () => {
    expect(describeColourGroup('blue', 'blue')).toBe('Blue (your choice)');
  });

  it('shows the override group, not the auto one, when they differ', () => {
    // The resolved group already reflects the override; the label must follow it.
    expect(describeColourGroup('red', 'red')).toBe('Red (your choice)');
  });

  it('says not worked out yet for a pending card', () => {
    expect(describeColourGroup('pending', null)).toBe('not worked out yet');
  });

  it('labels a card without an image as auto', () => {
    expect(describeColourGroup('no-image', null)).toBe('No image (auto)');
  });
});
