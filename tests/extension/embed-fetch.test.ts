import { expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { readEmbed, toBase64 } from '../../src/extension/embed-fetch.ts';

const origin = 'https://canvas.example.edu';
const file = origin + '/courses/1/files/42/download';
const ok = (body: BodyInit | null, init: ResponseInit & { url?: string; redirected?: boolean; type?: string } = {}) => {
  const response = new Response(body, { status: 200, headers: { 'content-type': init.type ?? 'application/pdf' }, ...init });
  Object.defineProperty(response, 'url', { value: init.url ?? file });
  Object.defineProperty(response, 'redirected', { value: init.redirected ?? false });
  return response;
};

it('returns the bytes of a same-site file, fetched with the page session and no other credentials', async () => {
  const send = vi.fn().mockResolvedValue(ok(new Uint8Array([37, 80, 68, 70])));
  expect(await readEmbed(file, origin, send)).toEqual({ bytesBase64: Buffer.from('%PDF').toString('base64') });
  expect(send).toHaveBeenCalledWith(file, { credentials: 'same-origin', redirect: 'follow' });
});

it('never fetches a file on another site', async () => {
  const send = vi.fn();
  expect(await readEmbed('https://cdn.other.example/a.pdf', origin, send)).toEqual({ failureReason: 'blocked embed' });
  expect(send).not.toHaveBeenCalled();
});

it.each([
  ['a 401', () => new Response('no', { status: 401 }), 'login wall'],
  ['a 403', () => new Response('no', { status: 403 }), 'access denied'],
  ['a redirect to a sign-in page', () => ok('<html>Sign in</html>', { redirected: true, type: 'text/html', url: origin + '/login' }), 'login wall'],
  ['a redirect to a sign-in page on another site', () => ok('<html>Sign in</html>', { redirected: true, type: 'text/html', url: 'https://sso.example.edu/start' }), 'login wall'],
  ['a redirect to another site with no content type', () => ok('x', { redirected: true, type: '', url: 'https://sso.example.edu/start' }), 'login wall'],
  ['an empty file', () => ok(new Uint8Array()), 'empty file'],
  ['a same-site 404', () => new Response('gone', { status: 404 }), 'file not found'],
  ['a same-site 410', () => new Response('gone', { status: 410 }), "couldn't download the file (HTTP 410)"],
  ['a same-site 500', () => new Response('oops', { status: 500 }), "couldn't download the file (HTTP 500)"],
])('reports %s with the matching reason', async (_name, make, reason) => {
  expect(await readEmbed(file, origin, vi.fn().mockResolvedValue(make()))).toEqual({ failureReason: reason });
});

it('only a file on another site is a blocked embed; a same-site 404 is not', async () => {
  const send = vi.fn().mockResolvedValue(new Response('gone', { status: 404 }));
  expect(await readEmbed('https://cdn.other.example/missing.pdf', origin, send)).toEqual({ failureReason: 'blocked embed' });
  expect(send).not.toHaveBeenCalled();
  expect(await readEmbed(origin + '/files/missing-handout.pdf', origin, send)).toEqual({ failureReason: 'file not found' });
});

it('a failed fetch with no response is "couldn\'t download the file", and an abort is cancelled', async () => {
  expect(await readEmbed(file, origin, vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))).toEqual({ failureReason: "couldn't download the file" });
  expect(await readEmbed(file, origin, vi.fn().mockRejectedValue(new DOMException('stop', 'AbortError')))).toEqual({ failureReason: 'cancelled capture' });
});

it('encodes any bytes as standard base64, including large files', () => {
  fc.assert(fc.property(fc.uint8Array({ maxLength: 70_000 }), (bytes) => {
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  }), { numRuns: 30 });
});

// Step 8 Canvas finding: a file link that answers with an HTML page (Canvas's
// preview) must not be saved as the file.
it('does not save an HTML page in place of a file', async () => {
  const preview = origin + '/courses/1/files/42?wrap=1';
  const html = () => vi.fn().mockResolvedValue(ok('<html>preview</html>', { type: 'text/html; charset=utf-8', url: preview }));
  expect(await readEmbed(preview, origin, html())).toEqual({ failureReason: "couldn't download the file" });
  expect(await readEmbed(origin + '/files/notes.pdf', origin, html())).toEqual({ failureReason: "couldn't download the file" });
});

it('still saves a same-site page shown in a frame, which is not a file link', async () => {
  const frame = origin + '/courses/1/pages/reading';
  const send = vi.fn().mockResolvedValue(ok('<html>reading</html>', { type: 'text/html', url: frame }));
  expect(await readEmbed(frame, origin, send)).toEqual({ bytesBase64: Buffer.from('<html>reading</html>').toString('base64') });
});

it('a same-site download that the site hands to its file host is saved when the browser shares the file', async () => {
  const send = vi.fn().mockResolvedValue(ok(new Uint8Array([37, 80, 68, 70]), { redirected: true, url: 'https://files.example-host.com/abc?Expires=1&Signature=s' }));
  expect(await readEmbed(file, origin, send)).toEqual({ bytesBase64: Buffer.from('%PDF').toString('base64') });
  // An HTML page on another host after a redirect is still a sign-in page.
  const login = vi.fn().mockResolvedValue(ok('<html>Sign in</html>', { redirected: true, type: 'text/html', url: 'https://sso.example.edu/start' }));
  expect(await readEmbed(file, origin, login)).toEqual({ failureReason: 'login wall' });
});

it('a PDF-only link is saved only when the download is a PDF', async () => {
  const link = origin + '/pdf/1234.5678';
  const answer = (type: string) => vi.fn().mockResolvedValue(ok(new Uint8Array([37, 80, 68, 70]), { type, url: link }));
  expect(await readEmbed(link, origin, answer('application/pdf'), { pdfOnly: true })).toEqual({ bytesBase64: Buffer.from('%PDF').toString('base64') });
  expect(await readEmbed(link, origin, answer('text/html; charset=utf-8'), { pdfOnly: true })).toEqual({ failureReason: "couldn't download the file" });
  expect(await readEmbed(link, origin, answer('application/octet-stream'), { pdfOnly: true })).toEqual({ failureReason: "couldn't download the file" });
  expect(await readEmbed(link, origin, answer(''), { pdfOnly: true })).toEqual({ failureReason: "couldn't download the file" });
});
