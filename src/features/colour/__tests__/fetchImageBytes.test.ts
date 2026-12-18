import { fetchImageBytes, IMAGE_DOWNLOAD_TIMEOUT_MS, MAX_IMAGE_BYTES } from '../fetchImageBytes';

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** A fetch that never answers but rejects when aborted, like the real one. */
function stalledFetch() {
  return jest.fn(
    (_uri: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
}

describe('fetchImageBytes', () => {
  it('rejects after the timeout when the request stalls', async () => {
    jest.useFakeTimers();
    global.fetch = stalledFetch() as unknown as typeof fetch;
    const result = fetchImageBytes('https://img/x');
    const assertion = expect(result).rejects.toThrow('aborted');
    await jest.advanceTimersByTimeAsync(IMAGE_DOWNLOAD_TIMEOUT_MS);
    await assertion;
  });

  it('rejects when the body read stalls after the headers arrive', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(async (_uri: string, init?: RequestInit) => ({
      ok: true,
      status: 200,
      arrayBuffer: () =>
        new Promise<ArrayBuffer>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    })) as unknown as typeof fetch;
    const assertion = expect(fetchImageBytes('https://img/x')).rejects.toThrow('aborted');
    await jest.advanceTimersByTimeAsync(IMAGE_DOWNLOAD_TIMEOUT_MS);
    await assertion;
  });

  it('returns the bytes and clears the timer on success', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    })) as unknown as typeof fetch;
    const fetched = await fetchImageBytes('https://img/x');
    expect(Array.from(fetched.bytes)).toEqual([1, 2, 3]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('reports a 404 status without reading the body', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
    await expect(fetchImageBytes('https://img/x')).resolves.toMatchObject({ status: 404, ok: false });
  });

  it('rejects on content-length over the cap without reading the body', async () => {
    const arrayBuffer = jest.fn(async () => new ArrayBuffer(1));
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-length' ? String(MAX_IMAGE_BYTES + 1) : null) },
      arrayBuffer,
    })) as unknown as typeof fetch;
    await expect(fetchImageBytes('https://img/x')).rejects.toThrow(/too large/);
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it('rejects when the body is over the cap despite no content-length', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: async () => new ArrayBuffer(MAX_IMAGE_BYTES + 1),
    })) as unknown as typeof fetch;
    await expect(fetchImageBytes('https://img/x')).rejects.toThrow(/too large/);
  });

  it('accepts a body exactly at the cap', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => String(MAX_IMAGE_BYTES) },
      arrayBuffer: async () => new ArrayBuffer(MAX_IMAGE_BYTES),
    })) as unknown as typeof fetch;
    const fetched = await fetchImageBytes('https://img/x');
    expect(fetched.bytes.byteLength).toBe(MAX_IMAGE_BYTES);
  });

  it('uses cached bytes without a download when the reader has them', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch;
    const fetched = await fetchImageBytes('https://img/x', { readCached: async () => new Uint8Array([7, 8]) });
    expect(fetched).toMatchObject({ status: 200, ok: true, fromCache: true });
    expect(Array.from(fetched.bytes)).toEqual([7, 8]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('downloads when the image is not cached', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1]).buffer,
    })) as unknown as typeof fetch;
    const fetched = await fetchImageBytes('https://img/x', { readCached: async () => null });
    expect(fetched.fromCache).toBe(false);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('ignores cached bytes over the cap and downloads instead', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1]).buffer,
    })) as unknown as typeof fetch;
    const fetched = await fetchImageBytes('https://img/x', {
      readCached: async () => new Uint8Array(MAX_IMAGE_BYTES + 1),
    });
    expect(fetched.fromCache).toBe(false);
    expect(fetched.bytes.byteLength).toBe(1);
  });
});
