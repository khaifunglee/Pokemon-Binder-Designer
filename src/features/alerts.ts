import { Alert } from 'react-native';

import { errorSummary } from '../lib/errorSummary';
import { failureMessage } from '../lib/failureMessage';

/** Says that an action failed. Only the error's class is logged, never its message. */
export function alertFailure(
  logTag: string,
  title: string,
  error: unknown,
  fallback = 'Something went wrong. Nothing was changed.',
): void {
  console.warn(logTag, errorSummary(error));
  Alert.alert(title, failureMessage(error, fallback));
}
