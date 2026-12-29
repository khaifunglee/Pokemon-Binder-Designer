import { failureMessage } from '../failureMessage';
import { UserFacingError } from '../userFacingError';

describe('failureMessage', () => {
  it('shows a message written for users', () => {
    expect(failureMessage(new UserFacingError('Put away your new cards first.'), 'Try again.')).toBe(
      'Put away your new cards first.',
    );
  });

  it('never shows the text of any other error', () => {
    expect(failureMessage(new Error('SELECT * FROM binders'), 'Try again.')).toBe('Try again.');
    expect(failureMessage('boom', 'Try again.')).toBe('Try again.');
  });
});
