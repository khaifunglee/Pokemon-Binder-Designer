import * as Sharing from 'expo-sharing';
import { Alert } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { exportPageAsPng } from '../exportPage';

jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn(), releaseCapture: jest.fn() }));

const pagerRef = { current: null };

beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
  jest.mocked(Sharing.shareAsync).mockResolvedValue();
  jest.mocked(captureRef).mockResolvedValue('file:///tmp/page.png');
});

afterEach(() => jest.restoreAllMocks());

describe('exportPageAsPng', () => {
  it('deletes the PNG after sharing it', async () => {
    await exportPageAsPng(pagerRef);
    expect(releaseCapture).toHaveBeenCalledWith('file:///tmp/page.png');
  });

  it('deletes the PNG when sharing fails', async () => {
    jest.mocked(Sharing.shareAsync).mockRejectedValue(new Error('no'));
    await exportPageAsPng(pagerRef);
    expect(releaseCapture).toHaveBeenCalledWith('file:///tmp/page.png');
  });

  it('ignores a second tap while an export is running', async () => {
    await Promise.all([exportPageAsPng(pagerRef), exportPageAsPng(pagerRef)]);
    expect(captureRef).toHaveBeenCalledTimes(1);

    await exportPageAsPng(pagerRef);
    expect(captureRef).toHaveBeenCalledTimes(2);
  });
});
