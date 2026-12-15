// Reads a response body without ever holding more than the capture budget.
//
// A declared Content-Length is a hint: a chunked response has none, and a
// server can understate it. Reading `arrayBuffer()` first would buffer the
// whole file in the extension's memory before the size check could refuse it,
// so the body is read in chunks and the read is cancelled at the budget.

import { MAX_CAPTURE_BYTES } from '../capture-size.ts';

export type CappedRead =
  | { bytes: Uint8Array }
  | { tooLarge: true };

// Cancelling tells the browser to stop sending. It is never awaited: a cancel
// that does not settle must not hold the row, and its rejection is not the
// student's problem.
function cancelQuietly(reader: ReadableStreamDefaultReader<Uint8Array>): void {
  try {
    void reader.cancel().catch(() => {});
  } catch {
    // The stream is already gone.
  }
}

export async function readCappedBody(response: Response): Promise<CappedRead> {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_CAPTURE_BYTES) {
    // The body is not read, so it is cancelled rather than left open.
    if (response.body) {
      const reader = response.body.getReader();
      cancelQuietly(reader);
      reader.releaseLock?.();
    }
    return { tooLarge: true };
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > MAX_CAPTURE_BYTES ? { tooLarge: true } : { bytes };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let lockReleased = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      size += value.byteLength;
      // One chunk past the budget is enough to know the file does not fit.
      if (size > MAX_CAPTURE_BYTES) {
        cancelQuietly(reader);
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    if (!lockReleased) {
      lockReleased = true;
      try {
        reader.releaseLock();
      } catch {
        // A cancelled reader releases its lock on its own.
      }
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes };
}
