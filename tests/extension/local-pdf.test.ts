import { expect, it, vi } from 'vitest';
import { localPdf, saveLocalPdf } from '../../src/extension/local-pdf.ts';

const address = 'file:///fixtures/private/Week%201.pdf';
const file = localPdf(address)!;
const course = { id: 'testing', title: 'Testing' };
const pdf = () => new Response('%PDF-1.4\nfixture');

it('only recognizes paths to a local PDF and ignores the viewer fragment', () => {
  expect(localPdf(address + '#page=2')).toEqual({ address, name: 'Week 1.pdf' });
  expect(localPdf('file://remote.example/Notes.pdf')).toBeNull();
  expect(localPdf('file:///fixtures/Notes.txt')).toBeNull();
  expect(localPdf('https://course.example/Notes.pdf')).toBeNull();
});

it('sends PDF bytes through local import with a stable opaque identity and filename', async () => {
  const read = vi.fn<typeof fetch>(async () => pdf());
  const send = vi.fn<typeof fetch>(async () => Response.json({ stored: true }));
  for (const fragment of ['#page=1', '#page=2']) {
    const row = await saveLocalPdf(localPdf(address + fragment)!, course, async () => true, read, send);
    expect(row.outcome).toBe('Saved');
  }
  expect(read).toHaveBeenCalledWith(address, { credentials: 'omit', redirect: 'error' });
  const bodies = send.mock.calls.map(([, options]) => String(options?.body));
  expect(bodies[0]).toBe(bodies[1]);
  expect(bodies[0]).not.toContain('private');
  expect(JSON.parse(bodies[0])).toEqual({
    course,
    place: { kind: 'local', displayName: 'Week 1.pdf', importIdentity: expect.stringMatching(/^browser-pdf:[0-9a-f]{64}$/) },
    bytesBase64: Buffer.from('%PDF-1.4\nfixture').toString('base64'),
  });
});

it('stores nothing when the PDF tab navigates during the read or a file is not a PDF', async () => {
  const send = vi.fn<typeof fetch>();
  const navigated = await saveLocalPdf(file, course, async () => false, async () => pdf(), send);
  expect(navigated.detail).toBe('cancelled capture');
  const wrongType = await saveLocalPdf(file, course, async () => true, async () => new Response('not PDF'), send);
  expect(wrongType.outcome).toBe('Not saved');
  expect(send).not.toHaveBeenCalled();
});

it('refuses a local PDF that is too large to send', async () => {
  const send = vi.fn<typeof fetch>();
  const declared = new Response('%PDF-1.4\nfixture', { headers: { 'content-length': String(20 * 1024 * 1024) } });
  const row = await saveLocalPdf(file, course, async () => true, async () => declared, send);
  expect(row).toMatchObject({ outcome: 'Not saved', detail: 'Too large to save (over 11 MB).' });
  expect(send).not.toHaveBeenCalled();
});

it('accepts a PDF whose header sits behind leading bytes, as the reader does', async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json({ stored: true }));
  const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from('%PDF-1.7\nfixture')]);
  const row = await saveLocalPdf(file, course, async () => true, async () => new Response(withBom), send);
  expect(row.outcome).toBe('Saved');
});

it('stops reading a body that has no declared length once it passes the limit', async () => {
  const send = vi.fn<typeof fetch>();
  const chunk = new Uint8Array(1024 * 1024);
  let sent = 0;
  // A chunked body with no Content-Length: the read must stop at the budget
  // instead of buffering the whole stream.
  const stream = new ReadableStream({
    pull(controller) {
      if (sent > 14) { controller.close(); return; }
      sent += 1;
      controller.enqueue(chunk);
    },
  });
  const row = await saveLocalPdf(file, course, async () => true,
    async () => new Response(stream, { headers: { 'content-type': 'application/pdf' } }), send);
  expect(row).toMatchObject({ outcome: 'Not saved', detail: 'Too large to save (over 11 MB).' });
  expect(sent).toBeLessThan(14);
  expect(send).not.toHaveBeenCalled();
});
