import { errorSummary } from '../errorSummary';
import { isUserFacingError, UserFacingError } from '../userFacingError';

describe('UserFacingError', () => {
  it('is an Error with its own name, so instanceof checks and log summaries work', () => {
    const error = new UserFacingError('This file is too large to be a Grail Pages backup.');
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(UserFacingError);
    expect(error.name).toBe('UserFacingError');
    expect(error.message).toBe('This file is too large to be a Grail Pages backup.');
    expect(errorSummary(error)).toBe('UserFacingError');
  });

  it('tells our own messages apart from other errors', () => {
    expect(isUserFacingError(new UserFacingError('ok'))).toBe(true);
    expect(isUserFacingError(new Error('Failed query: select * from binders'))).toBe(false);
    expect(isUserFacingError('text')).toBe(false);
    expect(isUserFacingError(undefined)).toBe(false);
  });
});
