import { expect, it, vi } from 'vitest';
import { outcomeOf, transfer } from '../../src/extension/transfer.ts';

const save = { place: { kind: 'web' as const, address: 'https://example.org/file?token=secret' }, bytesBase64: 'YQ==' };
const response = (stored: boolean) => Response.json({ stored }, { status: stored ? 201 : 200 });

it('sends one cleaned save on success', async () => {
  const send = vi.fn().mockResolvedValue(response(true));
  expect(await transfer(save, send)).toBe('Saved');
  expect(send).toHaveBeenCalledTimes(1);
  const [url, options] = send.mock.calls[0];
  expect(url).toBe('http://127.0.0.1:4310/saves');
  expect(options).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
  expect(JSON.parse(options.body)).toEqual({ ...save, place: { kind: 'web', address: 'https://example.org/file' } });
});
it('succeeds after a network failure', async () => {
  const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response(true));
  expect(await transfer(save, send)).toBe('Saved');
  expect(send).toHaveBeenCalledTimes(2);
});
it('reports a failure after two HTTP errors', async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
  await expect(transfer(save, send)).rejects.toThrow('503');
  expect(send).toHaveBeenCalledTimes(2);
});
it.each([400, 401, 403, 404, 422])('reports HTTP %i after one request', async (status) => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status }));
  await expect(transfer(save, send)).rejects.toThrow('Library returned HTTP ' + status);
  expect(send).toHaveBeenCalledTimes(1);
});
it.each([408, 429])('retries transient HTTP %i once', async (status) => {
  const send = vi.fn().mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(response(true));
  expect(await transfer(save, send)).toBe('Saved');
  expect(send).toHaveBeenCalledTimes(2);
});
it('reports nothing stored without retrying', async () => {
  const send = vi.fn().mockResolvedValue(response(false));
  expect(await transfer(save, send)).toBe('Nothing stored');
  expect(send).toHaveBeenCalledTimes(1);
});
it('starts the second try when the first request stays pending', async () => {
  const signals: AbortSignal[] = [];
  const send = vi.fn((_url: unknown, options: RequestInit) => {
    signals.push(options.signal as AbortSignal);
    return send.mock.calls.length === 1 ? new Promise<Response>(() => {}) : Promise.resolve(response(true));
  });
  expect(await transfer(save, send as unknown as typeof fetch, 20)).toBe('Saved');
  expect(send).toHaveBeenCalledTimes(2);
  expect(signals[0].aborted).toBe(true);
});
it('starts the second try when the first response body stalls', async () => {
  const stalled = { ok: true, status: 201, json: () => new Promise(() => {}) } as unknown as Response;
  const send = vi.fn().mockResolvedValueOnce(stalled).mockResolvedValueOnce(response(true));
  expect(await transfer(save, send, 20)).toBe('Saved');
  expect(send).toHaveBeenCalledTimes(2);
});
it('reports a failure when both tries stall', async () => {
  const send = vi.fn(() => new Promise<Response>(() => {}));
  await expect(transfer(save, send as unknown as typeof fetch, 20)).rejects.toThrow('did not answer');
  expect(send).toHaveBeenCalledTimes(2);
});

it('passes the library\'s copy through in the popup\'s words (follow-up Step 3)', async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ stored: true, copy: 'same-copy' }));
  expect(await transfer(save, send)).toBe('Already saved, nothing changed');
  expect(outcomeOf({ stored: true, copy: 'new' })).toBe('Saved');
  expect(outcomeOf({ stored: true, copy: 'new-copy' })).toBe('Saved a new copy');
  expect(outcomeOf({ stored: true, copy: 'same-copy' })).toBe('Already saved, nothing changed');
  // An older library sends no copy.
  expect(outcomeOf({ stored: true })).toBe('Saved');
  expect(outcomeOf({ stored: false, copy: 'new' })).toBe('Nothing stored');
});
