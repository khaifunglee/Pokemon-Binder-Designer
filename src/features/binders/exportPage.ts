import * as Sharing from 'expo-sharing';
import type { RefObject } from 'react';
import { Alert } from 'react-native';
import type { HostInstance } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { errorSummary } from '../../lib/errorSummary';

let exporting = false;

/**
 * Export the visible page as a PNG into the share sheet. Capture and share fail for different
 * reasons, so report which stage broke. The raw error can carry local file paths, so only its
 * class is logged. A tap during an export is ignored.
 */
export async function exportPageAsPng(pagerRef: RefObject<HostInstance | null>): Promise<void> {
  if (exporting) return;
  exporting = true;
  try {
    await captureAndShare(pagerRef);
  } finally {
    exporting = false;
  }
}

async function captureAndShare(pagerRef: RefObject<HostInstance | null>): Promise<void> {
  const reportFailure = (stage: 'capture' | 'share', e: unknown) => {
    console.warn(`[export] ${stage} failed`, errorSummary(e));
    Alert.alert('Export failed', `Could not ${stage} this page. Please try again.`);
  };

  try {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Export unavailable', "Sharing isn't available on this device.");
      return;
    }
  } catch (e) {
    reportFailure('share', e);
    return;
  }

  let uri: string;
  try {
    uri = await captureRef(pagerRef, {
      format: 'png',
      quality: 1,
      result: 'tmpfile',
    });
  } catch (e) {
    reportFailure('capture', e);
    return;
  }

  try {
    await Sharing.shareAsync(uri, { mimeType: 'image/png' });
  } catch (e) {
    reportFailure('share', e);
  } finally {
    // The PNG is a temporary file; without this every export stays on disk.
    releaseCapture(uri);
  }
}
