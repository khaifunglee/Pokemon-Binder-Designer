/**
 * An error whose message we wrote for users, so it is safe to show on screen.
 * Any other error's message may hold SQL, bound values or file paths.
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

export function isUserFacingError(error: unknown): error is UserFacingError {
  return error instanceof UserFacingError;
}
