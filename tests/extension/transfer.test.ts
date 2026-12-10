import { expect, it, vi } from 'vitest';
import { transfer } from '../../src/extension/transfer.ts';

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
it('reports nothing stored without retrying', async () => {
  const send = vi.fn().mockResolvedValue(response(false));
  expect(await transfer(save, send)).toBe('Nothing stored');
  expect(send).toHaveBeenCalledTimes(1);
});
