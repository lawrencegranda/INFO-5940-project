import type { Course } from '../library/domain.ts';
import { cleanUrl } from './clean-url.ts';

export interface WebSave {
  place: { kind: 'web'; address: string };
  bytesBase64?: string;
  course?: Course | null;
  failureReason?: string | null;
}

// How long one try may take, from sending the request to reading the whole
// response body. A try that runs past this is abandoned and counts as failed.
export const ATTEMPT_TIMEOUT_MS = 30_000;

type TryError = Error & { retryable?: boolean };

async function attempt(send: typeof fetch, body: string, timeoutMs: number): Promise<'Saved' | 'Nothing stored'> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Library did not answer within ' + timeoutMs + ' ms'));
    }, timeoutMs);
  });
  const request = (async () => {
    const response = await send('http://127.0.0.1:4310/saves', {
      method: 'POST', credentials: 'omit', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' }, body,
    });
    if (!response.ok) {
      const status = response.status;
      const error: TryError = new Error('Library returned HTTP ' + status);
      error.retryable = status < 400 || status >= 500 || status === 408 || status === 429;
      throw error;
    }
    const result = await response.json();
    if (typeof result?.stored !== 'boolean') throw new Error('Invalid save response');
    return result.stored ? 'Saved' as const : 'Nothing stored' as const;
  })();
  request.catch(() => {}); // an abandoned try may still reject after the timeout
  try {
    return await Promise.race([request, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

export async function transfer(
  save: WebSave,
  send: typeof fetch = fetch,
  timeoutMs: number = ATTEMPT_TIMEOUT_MS,
): Promise<'Saved' | 'Nothing stored'> {
  const body = JSON.stringify({ ...save, place: { kind: 'web', address: cleanUrl(save.place.address) } });
  for (let tries = 1; ; tries++) {
    try {
      return await attempt(send, body, timeoutMs);
    } catch (error) {
      if ((error as TryError).retryable === false || tries === 2) throw error;
    }
  }
}
