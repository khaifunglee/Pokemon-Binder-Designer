/** Longest a card image download may take, headers and body together. */
export const IMAGE_DOWNLOAD_TIMEOUT_MS = 15_000;

export interface FetchedImage {
  status: number;
  ok: boolean;
  bytes: Uint8Array;
}

/**
 * Downloads a URL with a hard time limit. React Native's fetch has no timeout on Android, and
 * one stalled download would otherwise hang the single-flight colour queue for the whole session.
 * The timer covers the body read too, and an abort rejects like any other network failure.
 */
export async function fetchImageBytes(
  uri: string,
  timeoutMs: number = IMAGE_DOWNLOAD_TIMEOUT_MS,
): Promise<FetchedImage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(uri, { signal: controller.signal });
    // A 404 or error body is not worth reading.
    if (!response.ok) return { status: response.status, ok: false, bytes: new Uint8Array(0) };
    return { status: response.status, ok: true, bytes: new Uint8Array(await response.arrayBuffer()) };
  } finally {
    clearTimeout(timer);
  }
}
