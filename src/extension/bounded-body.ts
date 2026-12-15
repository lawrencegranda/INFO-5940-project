// Reads a response body without ever holding more than the capture budget.
//
// A declared Content-Length is a hint: a chunked response has none, and a
// server can understate it. Reading `arrayBuffer()` first would buffer the
// whole file in the extension's memory before the size check could refuse it,
// so the body is read in chunks and the read is cancelled at the budget.
//
// A body can also stall: the connection stays open and no more bytes arrive.
// Each read has a deadline, so a stalled file ends as a failure the student
// sees instead of a popup that never finishes.

import { MAX_CAPTURE_BYTES } from '../capture-size.ts';

// How long one chunk may take to arrive before the read is abandoned.
export const READ_STALL_MS = 30_000;

export type CappedRead =
  | { bytes: Uint8Array }
  | { tooLarge: true }
  | { stalled: true };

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

// One chunk, or a stall once the deadline passes. The read that loses the race
// is abandoned, not awaited, so a stream that never answers cannot hang here.
function readWithDeadline(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  stallMs: number,
): Promise<ReadableStreamReadResult<Uint8Array> | 'stalled'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'stalled'>((resolve) => {
    timer = setTimeout(() => resolve('stalled'), stallMs);
  });
  const read = reader.read();
  read.catch(() => {});
  return Promise.race([read, deadline]).finally(() => clearTimeout(timer));
}

export async function readCappedBody(
  response: Response,
  stallMs: number = READ_STALL_MS,
): Promise<CappedRead> {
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
      const step = await readWithDeadline(reader, stallMs);
      if (step === 'stalled') {
        cancelQuietly(reader);
        return { stalled: true };
      }
      if (step.done) break;
      if (!step.value) continue;
      size += step.value.byteLength;
      // One chunk past the budget is enough to know the file does not fit.
      if (size > MAX_CAPTURE_BYTES) {
        cancelQuietly(reader);
        return { tooLarge: true };
      }
      chunks.push(step.value);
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
