import { expect, it, vi } from 'vitest';
import { readCappedBody } from '../../src/extension/bounded-body.ts';
import { MAX_CAPTURE_BYTES } from '../../src/capture-size.ts';

it('returns the body when it fits', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  expect(await readCappedBody(new Response(bytes))).toEqual({ bytes });
});

it('refuses a declared size over the budget without reading the body', async () => {
  const pull = vi.fn();
  const stream = new ReadableStream({ pull });
  const response = new Response(stream, {
    headers: { 'content-length': String(MAX_CAPTURE_BYTES + 1) },
  });
  expect(await readCappedBody(response)).toEqual({ tooLarge: true });
  expect(pull).not.toHaveBeenCalled();
});

it('stops at the budget when no length is declared', async () => {
  const chunk = new Uint8Array(1024 * 1024);
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (sent > 14) { controller.close(); return; }
      sent += 1;
      controller.enqueue(chunk);
    },
  });
  expect(await readCappedBody(new Response(stream))).toEqual({ tooLarge: true });
  expect(sent).toBeLessThan(14);
});

it('does not wait for a cancel that never settles', async () => {
  const chunk = new Uint8Array(1024 * 1024);
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      // Far more than the budget; the read must stop long before the end.
      if (sent > 14) { controller.close(); return; }
      sent += 1;
      controller.enqueue(chunk);
    },
    // A cancel that never settles must not hold the row open.
    cancel() {
      return new Promise<void>(() => {});
    },
  });
  const answer = await Promise.race([
    readCappedBody(new Response(stream)),
    new Promise((resolve) => setTimeout(() => resolve('hung'), 1000)),
  ]);
  expect(answer).toEqual({ tooLarge: true });
  // It stopped at the budget (about 11 chunks), not at the end of the stream.
  expect(sent).toBeLessThan(14);
});

it('gives up on a body that stalls without closing', async () => {
  // A connection that stays open and never sends again.
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
    },
  });
  const answer = await readCappedBody(new Response(stream), 50);
  expect(answer).toEqual({ stalled: true });
});
