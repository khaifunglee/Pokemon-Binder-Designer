import { isValidSetBrief } from './setGuard';
import type { DexCardDetail, DexSeriesDetail, DexSetBrief, DexSetDetail } from './types';

const BASE_URL = 'https://api.tcgdex.net/v2/en';

/** TCGdex asks for considerate use; keep parallelism modest. */
const CONCURRENCY = 6;

/** fetch has no default timeout we control; a stalled request must fail. */
const TIMEOUT_MS = 15_000;

/**
 * Largest TCGdex response read; real ones are far smaller. A broken or hostile
 * endpoint could otherwise send a body big enough to exhaust memory on parse.
 */
export const MAX_TCGDEX_RESPONSE_BYTES = 2 * 1024 * 1024;

/** The request never completed: offline, connection dropped, or timed out. */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'NetworkError';
  }
}

/** The server answered with an error status. */
export class HttpStatusError extends Error {
  constructor(
    label: string,
    readonly status: number,
  ) {
    super(`${label} failed: ${status}`);
    this.name = 'HttpStatusError';
  }
}

/** The server is turning requests away (blocked, rate limit or outage), whatever they ask for. */
const isRefusal = (e: unknown): boolean =>
  e instanceof HttpStatusError && (e.status === 403 || e.status === 429 || e.status >= 500);

/** The server answered that it has no such set or card. */
const isMissing = (e: unknown): boolean => e instanceof HttpStatusError && e.status === 404;

/**
 * Tags a failed fetch or body read as a NetworkError. Done at the call because
 * Expo's fetch gives these failures no stable class, and their text comes from
 * the platform, so callers could not tell them from other errors later.
 */
export async function orNetworkError<T>(transfer: Promise<T>): Promise<T> {
  try {
    return await transfer;
  } catch (e) {
    throw new NetworkError(e);
  }
}

/**
 * Parse a TCGdex JSON body, refusing it when it is over the cap. A declared
 * content-length is checked before the body is read; without one, the text
 * length is checked before parsing (UTF-16 units, a close enough bound).
 */
export async function readCappedJson<T>(res: Response, label: string): Promise<T> {
  const declared = Number(res.headers?.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_TCGDEX_RESPONSE_BYTES) {
    throw new Error(`${label} response too large`);
  }
  const text = await orNetworkError(res.text());
  if (text.length > MAX_TCGDEX_RESPONSE_BYTES) throw new Error(`${label} response too large`);
  return JSON.parse(text) as T;
}

/** GET a JSON body with the request timeout and the size cap; used for the exchange rates too. */
export async function getCappedJson<T>(url: string, label: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await orNetworkError(fetch(url, { signal: controller.signal }));
    if (!res.ok) throw new HttpStatusError(label, res.status);
    return await readCappedJson<T>(res, label);
  } finally {
    clearTimeout(timer);
  }
}

function getJson<T>(path: string): Promise<T> {
  return getCappedJson<T>(`${BASE_URL}${path}`, `TCGdex ${path}`);
}

/** The set list, without entries too malformed to ask for. */
export async function fetchSetBriefs(): Promise<DexSetBrief[]> {
  const briefs = await getJson<unknown>('/sets');
  if (!Array.isArray(briefs)) throw new Error('TCGdex /sets did not answer with a list');
  return briefs.filter(isValidSetBrief);
}

/**
 * Set ids in a series. Throws when the lookup fails or yields no set ids:
 * callers use this list to exclude sets, so an empty or malformed answer
 * would silently exclude nothing.
 */
export async function fetchSeriesSetIds(seriesId: string): Promise<string[]> {
  const series = await getJson<DexSeriesDetail>(`/series/${encodeURIComponent(seriesId)}`);
  const ids = (Array.isArray(series?.sets) ? series.sets : [])
    .map((s) => s?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  if (ids.length === 0) throw new Error(`TCGdex series ${seriesId} returned no sets`);
  return ids;
}

export function fetchSetDetail(setId: string): Promise<DexSetDetail> {
  return getJson<DexSetDetail>(`/sets/${encodeURIComponent(setId)}`);
}

export function fetchCardDetail(cardId: string): Promise<DexCardDetail> {
  return getJson<DexCardDetail>(`/cards/${encodeURIComponent(cardId)}`);
}

/**
 * Run fetches through a small worker pool, preserving input order in the
 * results. `onProgress` fires after each completion (ingestion UIs show
 * "45/122"). Individual failures reject the whole batch — callers treat
 * a set's ingestion as all-or-nothing.
 */
export async function pooledFetch<T, R>(
  items: T[],
  worker: (item: T) => Promise<R>,
  onProgress?: (done: number, total: number) => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let done = 0;

  const run = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
      done++;
      onProgress?.(done, items.length);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => run()),
  );
  return results;
}

/**
 * Like pooledFetch, but one failure doesn't stop the rest: onboarding
 * keeps every set that downloads and retries only the ones that didn't.
 */
export async function pooledSettled<T, R>(
  items: T[],
  worker: (item: T) => Promise<R>,
  concurrency: number,
  onProgress?: (done: number, total: number) => void,
): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let next = 0;
  let done = 0;

  const run = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { status: 'fulfilled', value: await worker(items[index]) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
      done++;
      onProgress?.(done, items.length);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => run()),
  );
  return results;
}

export interface SettledDetails<T> {
  details: T[];
  failedIds: string[];
  /** The failed ids TCGdex doesn't have (404). Asking again soon won't help, unlike the other failures. */
  missingIds: string[];
  /** At least one failure never reached an answer (offline, dropped or timed out). */
  networkFailed: boolean;
  /** At least one request was turned away (403, 429 or 5xx), as opposed to a card that isn't there (404). */
  refused: boolean;
}

function splitSettled<T>(ids: string[], results: PromiseSettledResult<T>[]): SettledDetails<T> {
  const out: SettledDetails<T> = {
    details: [],
    failedIds: [],
    missingIds: [],
    networkFailed: false,
    refused: false,
  };
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      out.details.push(r.value);
      return;
    }
    out.failedIds.push(ids[i]);
    if (r.reason instanceof NetworkError) out.networkFailed = true;
    if (isRefusal(r.reason)) out.refused = true;
    if (isMissing(r.reason)) out.missingIds.push(ids[i]);
  });
  return out;
}

/** Set details; one bad set no longer fails the whole listing. */
export async function fetchSetDetailsSettled(setIds: string[]): Promise<SettledDetails<DexSetDetail>> {
  return splitSettled(setIds, await pooledSettled(setIds, fetchSetDetail, CONCURRENCY));
}

/**
 * Card details; failures are returned by id. A detail whose id isn't the
 * one requested counts as failed, so it can't overwrite another card.
 */
export async function fetchCardDetailsSettled(
  cardIds: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<SettledDetails<DexCardDetail>> {
  const results = await pooledSettled(
    cardIds,
    async (id) => {
      const detail = await fetchCardDetail(id);
      if (detail?.id !== id) throw new Error(`TCGdex card ${id} answered as ${String(detail?.id)}`);
      return detail;
    },
    CONCURRENCY,
    onProgress,
  );
  return splitSettled(cardIds, results);
}
