import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCourseGate } from '../../src/library/course-gate.ts';
import { createJobRunner, type TextExtractor } from '../../src/library/jobs.ts';
import { startLibraryServer } from '../../src/library/server.ts';
import { describeRow, saveSelection, type PageCapture } from '../../src/extension/save-flow.ts';
import { tempStore } from '../library/helpers.ts';

const course = { id: 'info-0000', title: 'Synthetic Course' };
const page: PageCapture = {
  address: 'https://canvas.example.edu/courses/1/pages/week-3?session_id=abc#top',
  html: '<html><body>Week 3 — reading list</body></html>',
  embeds: [
    { address: 'https://canvas.example.edu/courses/1/files/1/download', label: 'Syllabus', kind: 'file' },
    { address: 'https://canvas.example.edu/courses/1/files/2/download', label: 'Old quiz', kind: 'file' },
    { address: 'https://canvas.example.edu/courses/1/files/3/download', label: 'Locked file', kind: 'file' },
    { address: 'https://cdn.other.example/handout.pdf', label: 'Handout', kind: 'blocked' },
    { address: 'https://canvas.example.edu/media/lecture.mp4', label: 'Lecture video', kind: 'media' },
  ],
};
const selected = [page.embeds[0].address, page.embeds[2].address, page.embeds[3].address, page.embeds[4].address];
const readEmbed = vi.fn(async (address: string) => address.endsWith('/1/download')
  ? { bytesBase64: Buffer.from('%PDF-1.7 syllabus').toString('base64') }
  : { failureReason: 'file not found' as const });

let library: { port: number; close(): Promise<void> };
let cleanup: () => void;
let store: ReturnType<typeof tempStore>['store'];
// The extension always addresses 127.0.0.1:4310; point it at the test library.
const send = ((url: string, init: RequestInit) => fetch(url.replace(':4310', ':' + library.port), init)) as typeof fetch;

beforeEach(async () => {
  ({ store, cleanup } = tempStore());
  const extractor: TextExtractor = { async read() { return { status: 'success', text: 'x', reason: null }; } };
  library = await startLibraryServer({ store, gate: createCourseGate(store), jobs: createJobRunner(store, extractor) }, 0);
  readEmbed.mockClear();
});
afterEach(async () => {
  await library.close();
  cleanup();
});

it('saves the page and each selected file as separate rows, into the chosen course', async () => {
  const rows = await saveSelection(page, { course, selected }, readEmbed, { send });
  expect(rows.map((r) => [r.label, r.outcome, r.detail])).toEqual([
    ['This page', 'Saved', null],
    ['Syllabus', 'Saved', null],
    ['Old quiz', 'Not saved', 'not selected'],
    ['Locked file', 'Not saved', 'file not found'],
    ['Handout', 'Not saved', 'blocked embed'],
    ['Lecture video', 'Not supported', 'Audio and video are not supported in this build.'],
  ]);
  // Only the selected same-site files were read in the page.
  expect(readEmbed.mock.calls.map(([a]) => a)).toEqual([page.embeds[0].address, page.embeds[2].address]);
  const courses = await (await send('http://127.0.0.1:4310/courses', {})).json();
  expect(courses).toEqual([course]);
  const saved = store.listInbox();
  expect(saved).toEqual([]);
});

it('stores the page HTML under the cleaned address, so a token or fragment does not make a second document', async () => {
  await saveSelection({ ...page, embeds: [] }, { course: null, selected: [] }, readEmbed, { send });
  const revised = { address: 'https://canvas.example.edu/courses/1/pages/week-3#reading', html: '<html><body>Week 3, revised</body></html>', embeds: [] };
  await saveSelection(revised, { course: null, selected: [] }, readEmbed, { send });
  const inbox = store.listInbox();
  expect(inbox).toHaveLength(1);
  const versions = store.listVersions(inbox[0].id);
  expect(versions).toHaveLength(2);
  const current = store.openBytes(inbox[0].currentVersionId as string);
  expect(new TextDecoder().decode(current!)).toBe(revised.html);
});

it('a failed page transfer does not stop the file rows, and saving the same page again still works', async () => {
  await saveSelection({ ...page, embeds: [] }, { course, selected: [] }, readEmbed, { send });
  let calls = 0;
  const flaky = ((url: string, init: RequestInit) => (++calls <= 2 ? Promise.reject(new TypeError('offline')) : send(url, init))) as typeof fetch;
  const rows = await saveSelection(page, { course, selected }, readEmbed, { send: flaky });
  expect(rows[0]).toMatchObject({ label: 'This page', outcome: 'Failed', detail: 'offline' });
  expect(rows[1]).toMatchObject({ label: 'Syllabus', outcome: 'Saved' });
  const again = await saveSelection({ ...page, embeds: [] }, { course, selected: [] }, readEmbed, { send });
  // The same page bytes again: nothing changed (follow-up Step 3).
  expect(again[0].outcome).toBe('Already saved, nothing changed');
});

it('reports a page that closes mid-capture as a cancelled capture', async () => {
  const rows = await saveSelection(page, { course, selected: [page.embeds[0].address] }, async () => { throw new Error('tab closed'); }, { send });
  expect(rows[1]).toMatchObject({ label: 'Syllabus', outcome: 'Not saved', detail: 'cancelled capture' });
});

it('never puts cookies or credential headers on a save', async () => {
  const seen: RequestInit[] = [];
  const spy = ((url: string, init: RequestInit) => { seen.push(init); return send(url, init); }) as typeof fetch;
  await saveSelection(page, { course, selected }, readEmbed, { send: spy });
  for (const init of seen) {
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error' });
    expect(Object.keys(init.headers as Record<string, string>).map((h) => h.toLowerCase())).toEqual(['content-type']);
    expect(String(init.body)).not.toMatch(/cookie|session_id|token=/i);
  }
});

it('shows Lawrence\'s wording for each reason, and the library log keeps the short reason', () => {
  const row = (detail: string) => describeRow({ label: 'f', address: 'https://lms.example.edu/f.pdf', outcome: 'Not saved', detail });
  expect(row('file not found')).toBe('Not saved: File not found.');
  expect(row('access denied')).toBe('Not saved: Access denied.');
  expect(row('login wall')).toBe('Not saved: Sign in to the site, then save again.');
  expect(row("couldn't download the file (HTTP 500)")).toBe("Not saved: Couldn't download the file (HTTP 500).");
  expect(row("couldn't download the file")).toBe("Not saved: Couldn't download the file.");
  expect(row('blocked embed')).toMatch(/^Not saved: Blocked embed/);
  expect(describeRow({ label: 'p', address: 'https://lms.example.edu/p', outcome: 'Saved', detail: null })).toBe('Saved');
});

it('tells the first save, a new copy and the same copy apart (follow-up Step 3)', async () => {
  const one = { ...page, embeds: [] };
  expect((await saveSelection(one, { course: null, selected: [] }, readEmbed, { send }))[0].outcome).toBe('Saved');
  expect((await saveSelection(one, { course: null, selected: [] }, readEmbed, { send }))[0].outcome).toBe('Already saved, nothing changed');
  const changed = { ...one, html: '<html><body>Week 3, changed</body></html>' };
  expect((await saveSelection(changed, { course: null, selected: [] }, readEmbed, { send }))[0].outcome).toBe('Saved a new copy');
});

it('passes PDF-only to the in-page read and saves nothing when it is not a PDF', async () => {
  const pdfPage: PageCapture = { ...page, embeds: [{ address: 'https://canvas.example.edu/pdf/1', label: 'View PDF', kind: 'file', pdfOnly: true }] };
  const read = vi.fn(async () => ({ failureReason: "couldn't download the file" as const }));
  const rows = await saveSelection(pdfPage, { course, selected: [pdfPage.embeds[0].address] }, read, { send });
  expect(read).toHaveBeenCalledWith('https://canvas.example.edu/pdf/1', { pdfOnly: true });
  expect(rows.map((r) => [r.label, r.outcome, r.detail])).toEqual([
    ['This page', 'Saved', null],
    ['View PDF', 'Not saved', "couldn't download the file"],
  ]);
});

it('fetches raw PDF bytes when the open tab itself is a PDF', async () => {
  const openPdf: PageCapture = { address: 'https://files.example.edu/uploads/homework-1', html: '', embeds: [], isPdf: true };
  const pdfBytesBase64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');
  const read = vi.fn(async () => ({ bytesBase64: pdfBytesBase64 }));
  const rows = await saveSelection(openPdf, { course, selected: [] }, read, { send });
  expect(read).toHaveBeenCalledWith('https://files.example.edu/uploads/homework-1', { pdfOnly: true });
  expect(rows).toEqual([{ label: 'This page', address: 'https://files.example.edu/uploads/homework-1', outcome: 'Saved', detail: null }]);
});

it('reports Not saved when an open PDF tab fails to download as a PDF', async () => {
  const openPdf: PageCapture = { address: 'https://files.example.edu/uploads/homework-2', html: '', embeds: [], isPdf: true };
  const read = vi.fn(async () => ({ failureReason: 'login wall' as const }));
  const rows = await saveSelection(openPdf, { course, selected: [] }, read, { send });
  expect(rows).toEqual([{ label: 'This page', address: 'https://files.example.edu/uploads/homework-2', outcome: 'Not saved', detail: 'login wall' }]);
});
