import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { DOMParser as LinkedomParser } from 'linkedom';
import fc from 'fast-check';
import { readEmbed, toBase64 } from '../../src/extension/embed-fetch.ts';

beforeAll(() => vi.stubGlobal('DOMParser', LinkedomParser));
afterAll(() => vi.unstubAllGlobals());

const origin = 'https://canvas.example.edu';
const file = origin + '/courses/1/files/42/download';
const ok = (body: BodyInit | null, init: ResponseInit & { url?: string; redirected?: boolean; type?: string } = {}) => {
  const response = new Response(body, { status: 200, headers: { 'content-type': init.type ?? 'application/pdf' }, ...init });
  Object.defineProperty(response, 'url', { value: init.url ?? file });
  Object.defineProperty(response, 'redirected', { value: init.redirected ?? false });
  return response;
};

it('returns the bytes of a same-site file, fetched with the page session and no other credentials', async () => {
  const send = vi.fn().mockResolvedValue(ok(new Uint8Array([37, 80, 68, 70, 45])));
  expect(await readEmbed(file, origin, send)).toEqual({ bytesBase64: Buffer.from('%PDF-').toString('base64') });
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
  const send = vi.fn().mockResolvedValue(ok('<html><body>reading</body></html>', { type: 'text/html', url: frame }));
  const saved = await readEmbed(frame, origin, send);
  expect('bytesBase64' in saved).toBe(true);
  if ('bytesBase64' in saved) {
    expect(Buffer.from(saved.bytesBase64, 'base64').toString('utf8')).toContain('reading');
  }
});

it('sniffs and scrubs HTML even when served with a missing or generic content-type', async () => {
  const frame = origin + '/courses/1/pages/reading';
  const raw = '<!doctype html><html><body><input type="hidden" name="authenticity_token" value="generic-secret"><p>Reading</p></body></html>';
  const send = vi.fn().mockResolvedValue(ok(raw, { type: 'application/octet-stream', url: frame }));
  const saved = await readEmbed(frame, origin, send);
  expect('bytesBase64' in saved).toBe(true);
  if ('bytesBase64' in saved) {
    const html = Buffer.from(saved.bytesBase64, 'base64').toString('utf8');
    expect(html).not.toContain('generic-secret');
    expect(html).toContain('Reading');
  }
  const preview = origin + '/courses/1/files/42?wrap=1';
  const genericPreview = vi.fn().mockResolvedValue(ok(raw, { type: 'application/octet-stream', url: preview }));
  expect(await readEmbed(preview, origin, genericPreview)).toEqual({ failureReason: "couldn't download the file" });
});

it('a same-site download that the site hands to its file host is saved when the browser shares the file', async () => {
  const send = vi.fn().mockResolvedValue(ok(new Uint8Array([37, 80, 68, 70, 45]), { redirected: true, url: 'https://files.example-host.com/abc?Expires=1&Signature=s' }));
  expect(await readEmbed(file, origin, send)).toEqual({ bytesBase64: Buffer.from('%PDF-').toString('base64') });
  // An HTML page on another host after a redirect is still a sign-in page.
  const login = vi.fn().mockResolvedValue(ok('<html>Sign in</html>', { redirected: true, type: 'text/html', url: 'https://sso.example.edu/start' }));
  expect(await readEmbed(file, origin, login)).toEqual({ failureReason: 'login wall' });
});

it('a PDF-only link is saved only when the download is a PDF', async () => {
  const link = origin + '/pdf/1234.5678';
  const answer = (type: string) => vi.fn().mockResolvedValue(ok(new Uint8Array([37, 80, 68, 70, 45]), { type, url: link }));
  expect(await readEmbed(link, origin, answer('application/pdf'), { pdfOnly: true })).toEqual({ bytesBase64: Buffer.from('%PDF-').toString('base64') });
  expect(await readEmbed(link, origin, answer('text/html; charset=utf-8'), { pdfOnly: true })).toEqual({ failureReason: "couldn't download the file" });
  expect(await readEmbed(link, origin, answer('application/octet-stream'), { pdfOnly: true })).toEqual({ failureReason: "couldn't download the file" });
  expect(await readEmbed(link, origin, answer(''), { pdfOnly: true })).toEqual({ failureReason: "couldn't download the file" });
});

it('sniffs and scrubs ambiguous HTML preceded by comments or declared non-UTF-8/UTF-16 encodings, and rejects unreadable ambiguous bytes', async () => {
  const frame = origin + '/courses/1/pages/leading-comment';
  const commentBanner = `<!-- ${'x'.repeat(3000)} -->\n<!-- second comment -->\n<!doctype html><html><body><input type="hidden" name="csrf" value="banner-secret"><p>Banner body</p></body></html>`;
  const withBanner = vi.fn().mockResolvedValue(ok(commentBanner, { type: 'application/octet-stream', url: frame }));
  const scrubbedBanner = await readEmbed(frame, origin, withBanner);
  expect('bytesBase64' in scrubbedBanner).toBe(true);
  if ('bytesBase64' in scrubbedBanner) {
    const html = Buffer.from(scrubbedBanner.bytesBase64, 'base64').toString('utf8');
    expect(html).not.toContain('banner-secret');
    expect(html).toContain('Banner body');
  }

  // UTF-16LE BOM HTML delivered as generic application/octet-stream is detected and scrubbed to UTF-8.
  const utf16Html = '<!doctype html><html><body><input type="hidden" name="sid" value="u16-secret"><p>UTF16 body</p></body></html>';
  const utf16Bom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(utf16Html, 'utf16le')]);
  const utf16Send = vi.fn().mockResolvedValue(ok(utf16Bom, { type: 'application/octet-stream', url: frame }));
  const scrubbedUtf16 = await readEmbed(frame, origin, utf16Send);
  expect('bytesBase64' in scrubbedUtf16).toBe(true);
  if ('bytesBase64' in scrubbedUtf16) {
    const html = Buffer.from(scrubbedUtf16.bytesBase64, 'base64').toString('utf8');
    expect(html).not.toContain('u16-secret');
    expect(html).toContain('UTF16 body');
  }

  // ISO-8859-1 HTML served under text/html; charset=iso-8859-1 is decoded and scrubbed.
  const latinHtml = Buffer.from('<html><body><input type="hidden" name="token" value="latin-secret"><p>Caf\u00e9 notes</p></body></html>', 'latin1');
  const latinSend = vi.fn().mockResolvedValue(ok(latinHtml, { type: 'text/html; charset=iso-8859-1', url: frame }));
  const scrubbedLatin = await readEmbed(frame, origin, latinSend);
  expect('bytesBase64' in scrubbedLatin).toBe(true);
  if ('bytesBase64' in scrubbedLatin) {
    const html = Buffer.from(scrubbedLatin.bytesBase64, 'base64').toString('utf8');
    expect(html).not.toContain('latin-secret');
    expect(html).toContain('Caf\u00e9 notes');
  }

  // Undeclared Latin-1 HTML or unknown non-UTF-8 ambiguous payload fails closed rather than storing unscrubbed bytes.
  const undeclaredLatin = vi.fn().mockResolvedValue(ok(latinHtml, { type: 'application/octet-stream', url: frame }));
  expect(await readEmbed(frame, origin, undeclaredLatin)).toEqual({ failureReason: "couldn't download the file" });
  const unknownBytes = vi.fn().mockResolvedValue(ok(new Uint8Array([0x80, 0xff, 0x10, 0x99]), { type: '', url: frame }));
  expect(await readEmbed(frame, origin, unknownBytes)).toEqual({ failureReason: "couldn't download the file" });
});

it('detects HTML disguised under non-HTML MIME types and accepts legacy OLE2 Office files under generic content-type', async () => {
  const frame = origin + '/courses/1/pages/mismatched';
  const secretHtml = '<!doctype html><html><body><input type="hidden" name="nonce" value="disguised-secret"><p>Safe text</p></body></html>';
  const spoofedCss = vi.fn().mockResolvedValue(ok(secretHtml, { type: 'text/css', url: frame }));
  const scrubbedCss = await readEmbed(frame, origin, spoofedCss);
  expect('bytesBase64' in scrubbedCss).toBe(true);
  if ('bytesBase64' in scrubbedCss) {
    const html = Buffer.from(scrubbedCss.bytesBase64, 'base64').toString('utf8');
    expect(html).not.toContain('disguised-secret');
    expect(html).toContain('Safe text');
  }

  const spoofedPdf = vi.fn().mockResolvedValue(ok(secretHtml, { type: 'application/pdf', url: origin + '/files/report.pdf' }));
  expect(await readEmbed(origin + '/files/report.pdf', origin, spoofedPdf)).toEqual({ failureReason: "couldn't download the file" });

  // Fake non-PDF bytes without %PDF magic under application/pdf fail format verification.
  const bogusPdf = vi.fn().mockResolvedValue(ok(Buffer.from('not actually a pdf'), { type: 'application/pdf', url: origin + '/files/bad.pdf' }));
  expect(await readEmbed(origin + '/files/bad.pdf', origin, bogusPdf)).toEqual({ failureReason: "couldn't download the file" });

  // Legacy OLE2 Compound Binary File (.doc/.xls/.ppt) downloaded with generic application/octet-stream succeeds.
  const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x01]);
  const docUrl = origin + '/courses/1/files/handout.doc';
  const ole2Send = vi.fn().mockResolvedValue(ok(ole2, { type: 'application/octet-stream', url: docUrl }));
  expect(await readEmbed(docUrl, origin, ole2Send)).toEqual({ bytesBase64: Buffer.from(ole2).toString('base64') });

  // HTML fragments without a full <html> document wrapper are still detected and scrubbed.
  const fragment = '<div><input type="hidden" name="csrf" value="frag-secret"><p>Snippet body</p></div>';
  const fragUrl = origin + '/courses/1/fragment';
  const fragSend = vi.fn().mockResolvedValue(ok(fragment, { type: 'text/plain', url: fragUrl }));
  const scrubbedFrag = await readEmbed(fragUrl, origin, fragSend);
  expect('bytesBase64' in scrubbedFrag).toBe(true);
  if ('bytesBase64' in scrubbedFrag) {
    const html = Buffer.from(scrubbedFrag.bytesBase64, 'base64').toString('utf8');
    expect(html).not.toContain('frag-secret');
    expect(html).toContain('Snippet body');
  }

  // Plain-text files containing generics like List<T> are preserved as text, not treated as HTML.
  const javaNote = 'Use List<T> and Map<String, Integer> for collections.';
  const javaUrl = origin + '/courses/1/generics.txt';
  const javaSend = vi.fn().mockResolvedValue(ok(javaNote, { type: 'text/plain', url: javaUrl }));
  const savedJava = await readEmbed(javaUrl, origin, javaSend);
  expect(savedJava).toEqual({ bytesBase64: Buffer.from(javaNote, 'utf8').toString('base64') });

  // pdfOnly rejects ZIP bytes even when served as application/pdf.
  const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  const pdfUrl = origin + '/courses/1/viewer';
  const spoofedZip = vi.fn().mockResolvedValue(ok(zipBytes, { type: 'application/pdf', url: pdfUrl }));
  expect(await readEmbed(pdfUrl, origin, spoofedZip, { pdfOnly: true })).toEqual({ failureReason: "couldn't download the file" });

  // BOM takes precedence over a conflicting declared charset.
  const bomHtml = '<!doctype html><html><body><input type="hidden" name="token" value="bom-win"><p>BOM wins</p></body></html>';
  const bomBytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(bomHtml, 'utf16le')]);
  const bomMismatch = vi.fn().mockResolvedValue(ok(bomBytes, { type: 'text/html; charset=utf-8', url: frame }));
  const scrubbedBom = await readEmbed(frame, origin, bomMismatch);
  expect('bytesBase64' in scrubbedBom).toBe(true);
  if ('bytesBase64' in scrubbedBom) {
    const html = Buffer.from(scrubbedBom.bytesBase64, 'base64').toString('utf8');
    expect(html).not.toContain('bom-win');
    expect(html).toContain('BOM wins');
  }

  // Ordinary Markdown and plain-text downloads containing literal HTML examples stay intact.
  const mdBody = '# Week 2 Notes\n\nUse `<div class="note">hello</div>` or `</p>` in examples.\n';
  const mdUrl = origin + '/courses/1/files/notes.md';
  const mdSend = vi.fn().mockResolvedValue(ok(mdBody, { type: 'text/markdown; charset=utf-8', url: mdUrl }));
  expect(await readEmbed(mdUrl, origin, mdSend)).toEqual({
    bytesBase64: Buffer.from(mdBody, 'utf8').toString('base64'),
  });
  const plainMdSend = vi.fn().mockResolvedValue(ok(mdBody, { type: 'text/plain; charset=utf-8', url: mdUrl }));
  expect(await readEmbed(mdUrl, origin, plainMdSend)).toEqual({
    bytesBase64: Buffer.from(mdBody, 'utf8').toString('base64'),
  });
  const txtBody = 'HTML example: <div>hello</div> and </section> in notes.\n';
  const txtUrl = origin + '/courses/1/files/notes.txt';
  const txtSend = vi.fn().mockResolvedValue(ok(txtBody, { type: 'text/plain; charset=utf-8', url: txtUrl }));
  expect(await readEmbed(txtUrl, origin, txtSend)).toEqual({
    bytesBase64: Buffer.from(txtBody, 'utf8').toString('base64'),
  });

  // A mislabeled .md file link that actually returns a full HTML document is still rejected.
  const mdLoginPage = '<!doctype html><html><body><p>Preview sign in</p></body></html>';
  const fakeMdSend = vi.fn().mockResolvedValue(ok(mdLoginPage, { type: 'text/plain', url: mdUrl }));
  expect(await readEmbed(mdUrl, origin, fakeMdSend)).toEqual({ failureReason: "couldn't download the file" });

  // pdfOnly accepts text/pdf and application/x-pdf when %PDF magic bytes match.
  const realPdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
  const textPdfSend = vi.fn().mockResolvedValue(ok(realPdfBytes, { type: 'text/pdf', url: pdfUrl }));
  expect(await readEmbed(pdfUrl, origin, textPdfSend, { pdfOnly: true })).toEqual({
    bytesBase64: Buffer.from(realPdfBytes).toString('base64'),
  });
});

it('never treats plain text under an alternate PDF MIME as a PDF', async () => {
  const notPdf = new TextEncoder().encode('just some plain text, not a PDF at all');
  for (const type of ['text/pdf', 'application/x-pdf', 'application/pdf']) {
    const send = vi.fn().mockResolvedValue(ok(new Uint8Array(notPdf), { type, url: origin + '/handout.pdf' }));
    expect(await readEmbed(origin + '/handout.pdf', origin, send, { pdfOnly: true }))
      .toEqual({ failureReason: "couldn't download the file" });
  }
});
