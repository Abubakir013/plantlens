import { Platform } from 'react-native';

const RETRY_STATUS = new Set([502, 503, 504]);
const RETRY_DELAYS_MS = [1000, 2500]; // 2 extra attempts → 3 total

function isRetryableError(err: Error): boolean {
  if (err.name === 'AbortError') return true;
  const m = err.message.toLowerCase();
  return (
    m.includes('fetch failed') ||
    m.includes('tls') ||
    m.includes('ssl') ||
    m.includes('network') ||
    m.includes('timeout') ||
    m.includes('econnreset') ||
    m.includes('econnrefused') ||
    m.includes('enotfound') ||
    // Android/iOS network layer error strings
    m.includes('software caused connection abort') ||
    m.includes('connection reset') ||
    (Platform.OS === 'ios' && m.includes('nsurlsession'))
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((r) => setTimeout(r, ms));
}

/**
 * Shared fetch wrapper used by identify, diagnose and guide requests.
 * - 45 s timeout per attempt via AbortController
 * - Up to 3 total attempts with 1 s / 2.5 s delays between them
 * - Retries on network / TLS / timeout errors and HTTP 502 / 503 / 504
 * - Never retries on 4xx (bad client data, auth failures)
 * - The caller's init.body is reused unchanged on every attempt
 */
export async function apiFetch(url: string, init: RequestInit): Promise<Response> {
  let lastError: Error = new Error('fetch failed');

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);

    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 45_000);

    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(tid);

      // 4xx — don't retry, return as-is for the caller to handle
      if (res.status >= 400 && res.status < 500) return res;

      // 5xx gateway errors — retry if attempts remain, else return for caller
      if (RETRY_STATUS.has(res.status)) {
        lastError = new Error(`HTTP ${res.status}`);
        if (attempt < RETRY_DELAYS_MS.length) continue;
        return res;
      }

      return res;
    } catch (e) {
      clearTimeout(tid);
      const err = e instanceof Error ? e : new Error(String(e));
      if (!isRetryableError(err)) throw err; // non-network error, don't retry
      lastError = err;
      if (__DEV__) console.warn(`[apiFetch] attempt ${attempt + 1} failed:`, err.message);
    }
  }

  throw lastError;
}
