import { Alert } from 'react-native';

import { errorSummary } from '../../lib/errorSummary';
import { isUserFacingError } from '../../lib/userFacingError';

/** Logs the summary only and shows either a vetted message or the fixed fallback, never raw error text. */
export function showFailure(logTag: string, title: string, error: unknown, fallback: string): void {
  console.warn(`[template] ${logTag}`, errorSummary(error));
  Alert.alert(title, isUserFacingError(error) ? error.message : fallback);
}
