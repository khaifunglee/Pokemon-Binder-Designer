import { errorSummary } from '../errorSummary';

describe('errorSummary', () => {
  it('names the error class only, never its message', () => {
    const error = new Error('Failed query: insert into "binders" params: Secret binder,b1');
    expect(errorSummary(error)).toBe('Error');
  });

  it('includes the cause class when there is one', () => {
    const cause = new TypeError('UNIQUE constraint failed: slots.id');
    const error = new Error('Failed query: ...', { cause });
    expect(errorSummary(error)).toBe('Error (cause: TypeError)');
  });

  it('describes a non-Error cause by its type', () => {
    const error = new Error('x', { cause: 'file:///private/backup.json' });
    expect(errorSummary(error)).toBe('Error (cause: string)');
  });

  it('describes a thrown non-Error by its type', () => {
    expect(errorSummary('file:///data/backups/x.json')).toBe('string');
    expect(errorSummary({ query: 'select', params: ['a'] })).toBe('object');
    expect(errorSummary(undefined)).toBe('undefined');
  });

  it('uses a subclass name', () => {
    class DatabaseError extends Error {
      override name = 'DatabaseError';
    }
    expect(errorSummary(new DatabaseError('params: secret'))).toBe('DatabaseError');
  });
});
