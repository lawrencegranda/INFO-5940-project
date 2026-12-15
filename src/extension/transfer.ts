import type { Course, SourcePlace } from '../library/domain.ts';
import { cleanUrl } from './clean-url.ts';

export interface CaptureSave {
  place: SourcePlace;
  canvasAttachment?: true;
  bytesBase64?: string;
  course?: Course | null;
  failureReason?: string | null;
}

// How long one try may take, from sending the request to reading the whole
// response body. A try that runs past this is abandoned and counts as failed.
export const ATTEMPT_TIMEOUT_MS = 30_000;

type TryError = Error & { retryable?: boolean };

// What one save did, in the words the popup shows (follow-up plan Step 3).
// A library that does not send `copy` yet is read as a plain "Saved".
export type TransferOutcome = 'Saved' | 'Saved a new copy' | 'Already saved, nothing changed' | 'Nothing stored';

export function outcomeOf(result: { stored: boolean; copy?: unknown }): TransferOutcome {
  if (!result.stored) return 'Nothing stored';
  if (result.copy === 'new-copy') return 'Saved a new copy';
  if (result.copy === 'same-copy') return 'Already saved, nothing changed';
  return 'Saved';
}

async function attempt(send: typeof fetch, body: string, timeoutMs: number): Promise<TransferOutcome> {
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
    return outcomeOf(result);
  })();
  request.catch(() => {}); // an abandoned try may still reject after the timeout
  try {
    return await Promise.race([request, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

export async function transfer(
  save: CaptureSave,
  send: typeof fetch = fetch,
  timeoutMs: number = ATTEMPT_TIMEOUT_MS,
): Promise<TransferOutcome> {
  const place = save.place.kind === 'web'
    ? { ...save.place, address: cleanUrl(save.place.address) }
    : save.place;
  const body = JSON.stringify({ ...save, place });
  for (let tries = 1; ; tries++) {
    try {
      return await attempt(send, body, timeoutMs);
    } catch (error) {
      if ((error as TryError).retryable === false || tries === 2) throw error;
    }
  }
}
