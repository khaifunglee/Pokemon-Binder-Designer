import { CURRENT_SCHEMA_VERSION, schemaVersionFor } from '../format';

const whens = [100, 200, 300, 400, 500, 600];

describe('schemaVersionFor', () => {
  it('fresh install has no version', () => {
    expect(schemaVersionFor(whens, null)).toBeNull();
  });

  it('counts applied entries', () => {
    expect(schemaVersionFor(whens, 500)).toBe(5);
    expect(schemaVersionFor(whens, 600)).toBe(6);
  });

  it('a created_at beyond the journal (newer app ran here) counts every entry', () => {
    expect(schemaVersionFor(whens, 999)).toBe(6);
  });
});

describe('CURRENT_SCHEMA_VERSION', () => {
  it('is the journal length', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(11);
  });
});
