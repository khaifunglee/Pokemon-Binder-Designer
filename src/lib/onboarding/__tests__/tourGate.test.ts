import {
  shouldFinishOnboarding,
  tourGateView,
  type DownloadState,
} from '../tourGate';

type Row = [boolean, DownloadState, 'tour' | 'download', string | null, boolean];

const TABLE: Row[] = [
  [true, 'running', 'tour', 'progress', false],
  [true, 'succeeded', 'tour', 'ready', false],
  [true, 'error', 'tour', 'paused', false],
  [true, 'partial', 'tour', 'paused', false],
  [false, 'running', 'download', null, false],
  [false, 'succeeded', 'download', null, true],
  [false, 'error', 'download', null, false],
  [false, 'partial', 'download', null, false],
];

describe('tour gate', () => {
  test.each(TABLE)(
    'tourOpen=%s download=%s -> show %s, strip %s, finish %s',
    (tourOpen, download, show, strip, finish) => {
      expect(tourGateView(tourOpen, download)).toEqual({ show, strip });
      expect(shouldFinishOnboarding(tourOpen, download)).toBe(finish);
    },
  );
});
