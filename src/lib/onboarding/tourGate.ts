export type DownloadState = 'running' | 'succeeded' | 'error' | 'partial';
export type StripState = 'progress' | 'ready' | 'paused';

export type TourGateView =
  | { show: 'tour'; strip: StripState }
  | { show: 'download'; strip: null };

/** What the first-launch screen renders: the tour (with a status strip) or the download view. */
export function tourGateView(tourOpen: boolean, download: DownloadState): TourGateView {
  if (!tourOpen) return { show: 'download', strip: null };
  if (download === 'running') return { show: 'tour', strip: 'progress' };
  if (download === 'succeeded') return { show: 'tour', strip: 'ready' };
  return { show: 'tour', strip: 'paused' };
}

/**
 * Onboarding ends only once the download succeeded AND the tour is closed, so a finished
 * download never pulls the user out of the tour mid-page.
 */
export function shouldFinishOnboarding(tourOpen: boolean, download: DownloadState): boolean {
  return !tourOpen && download === 'succeeded';
}
