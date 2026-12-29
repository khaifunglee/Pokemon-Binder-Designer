import { isUserFacingError } from './userFacingError';

/** The error's own message when we wrote it for users, else the given fixed text. */
export function failureMessage(error: unknown, fallback: string): string {
  return isUserFacingError(error) ? error.message : fallback;
}
