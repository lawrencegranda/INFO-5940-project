import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCourseGate } from '../../src/library/course-gate.ts';
import { createJobRunner, type TextExtractor } from '../../src/library/jobs.ts';
import { startLibraryServer } from '../../src/library/server.ts';
import { canvasPageAddress, clearCanvasOriginMemory } from '../../src/canvas-file.ts';
import { findEmbeds } from '../../src/extension/discover.ts';
import { readEmbed as fetchEmbed } from '../../src/extension/embed-fetch.ts';
import { describeRow, saveSelection, type PageCapture } from '../../src/extension/save-flow.ts';
import { documentName } from '../../src/ui/view.ts';
import { tempStore } from '../library/helpers.ts';

const course = { id: 'info-0000', title: 'Synthetic Course' };
const pdfBytes = readFileSync(new URL('../library/extraction/fixtures/syllabus.pdf', import.meta.url));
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

function storedMember(name: string, body: string): Buffer {
  const nameBytes = Buffer.from(name);
  const data = Buffer.from(body);
  const local = Buffer.alloc(30 + nameBytes.length + data.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  nameBytes.copy(local, 30);
  data.copy(local, 30 + nameBytes.length);
  const central = Buffer.alloc(46 + nameBytes.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  nameBytes.copy(central, 46);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, eocd]);
}

function originalAt(address: string) {
  const place = store.findWebPlace(address);
  const document = place && store.getDocument(place.documentId);
  const versionId = document?.currentVersionId;
  expect(versionId).toBeTruthy();
  return Buffer.from(store.openBytes(versionId!)!);
}

it.each([
  ['syllabus', '/courses/1', '/courses/1/files/42?location=syllabus&amp;wrap=1'],
  ['assignment', '/courses/1/assignments/2', '/courses/1/files/42?wrap=1'],
  ['top-level file', '/courses/1/pages/week-1', '/files/42?wrap=1'],
])('saves original PDF bytes from the Canvas %s attachment', async (_name, path, href) => {
  const address = 'https://canvas.example.edu' + path;
  const html = `<!doctype html><html><body><a id="global_nav_courses_link">Courses</a><a href="${href}">Handout.pdf</a></body></html>`;
  const document = parseHTML(html).document as unknown as Document;
  const embeds = findEmbeds(document, address);
  const reply = vi.fn<typeof fetch>(async input => new URL(String(input)).pathname.endsWith('/download')
    ? new Response(new Uint8Array(pdfBytes), { headers: { 'content-type': 'application/pdf' } })
    : new Response('<html>File preview</html>', { headers: { 'content-type': 'text/html' } }));
  const rows = await saveSelection({ address, html, embeds }, {
    course, selected: embeds.map(embed => embed.address),
  }, (file, options) => fetchEmbed(file, new URL(address).origin, reply, options), { send });

  expect(rows.map(row => row.outcome)).toEqual(['Saved', 'Saved']);
  expect(originalAt(address).toString()).toBe(html);
  expect(originalAt(embeds[0].address)).toEqual(pdfBytes);
});

it.each([
  '/courses/1/files/42/download?location=syllabus&download_frd=1',
  '/files/42?wrap=1',
])('keeps Canvas PDF history from a legacy URL (%s)', async (legacyPath) => {
  const address = 'https://canvas.example.edu/courses/1/assignments/2';
  const pageFor = (link: string) => {
    const html = `<html><body><header class="ic-app-header"></header><a href="${link}">Handout.pdf</a></body></html>`;
    return { address, html, embeds: findEmbeds(parseHTML(html).document as unknown as Document, address) };
  };
  const previews = pageFor('/courses/1/files/42?wrap=1&amp;location=syllabus');
  const explicit = pageFor('/files/42/download');
  async function save(capture: typeof previews, bytes: Buffer) {
    const reply = vi.fn<typeof fetch>(async () =>
      new Response(new Uint8Array(bytes), { headers: { 'content-type': 'application/pdf' } }));
    const rows = await saveSelection(capture, { course, selected: [capture.embeds[0].address] },
      (file, options) => fetchEmbed(file, new URL(address).origin, reply, options), { send });
    expect(reply).toHaveBeenCalledWith(capture.embeds[0].downloadAddress ?? capture.embeds[0].address, expect.anything());
    return rows[1];
  }

  const legacy = new URL(legacyPath, address).href;
  const seeded = store.save({
    place: { kind: 'web', address: legacy }, course, bytes: pdfBytes,
    day: '2026-12-13', failureReason: null,
  });
  expect(seeded.stored).toBe(true);
  const oldPlace = store.findWebPlace(legacy)!;
  const firstVersion = store.getDocument(oldPlace.documentId)!.currentVersionId!;
  const updated = Buffer.concat([pdfBytes, Buffer.from('\n% updated')]);
  expect((await save(previews, updated)).outcome).toBe('Saved a new copy');
  expect(store.findWebPlace(previews.embeds[0].address)?.documentId).toBe(oldPlace.documentId);
  const third = Buffer.concat([updated, Buffer.from('\n% updated again')]);
  expect((await save(explicit, third)).outcome).toBe('Saved a new copy');
  expect(store.findWebPlace(explicit.embeds[0].address)?.documentId).toBe(oldPlace.documentId);
  expect(originalAt(explicit.embeds[0].address)).toEqual(third);
  expect(Buffer.from(store.openBytes(firstVersion)!)).toEqual(pdfBytes);
});

it('keeps one history for a Canvas Office file saved from two links', async () => {
  const address = 'https://canvas.example.edu/courses/1/assignments/2';
  const pageFor = (link: string) => {
    const html = `<html><body><header class="ic-app-header"></header><a href="${link}">Handout.docx</a></body></html>`;
    return { address, html, embeds: findEmbeds(parseHTML(html).document as unknown as Document, address) };
  };
  const courseLink = pageFor('/courses/1/files/42/download?download_frd=1');
  const globalLink = pageFor('/files/42/download');
  const zip = storedMember("word/document.xml", "<w:document><w:t>Handout</w:t></w:document>");
  const legacy = 'https://canvas.example.edu/courses/1/files/42/download?download_frd=1';
  const seeded = store.save({
    place: { kind: 'web', address: legacy }, course, bytes: zip,
    day: '2026-12-13', failureReason: null,
  });
  expect(seeded.stored).toBe(true);
  const oldPlace = store.findWebPlace(legacy)!;
  async function save(capture: typeof courseLink, bytes: Buffer) {
    const reply = vi.fn<typeof fetch>(async () => new Response(new Uint8Array(bytes), {
      headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    }));
    const rows = await saveSelection(capture, { course, selected: [capture.embeds[0].address] },
      (file, options) => fetchEmbed(file, new URL(address).origin, reply, options), { send });
    expect(reply).toHaveBeenCalledWith(capture.embeds[0].downloadAddress ?? capture.embeds[0].address, expect.anything());
    return rows[1];
  }
  const updated = Buffer.concat([zip, Buffer.from('v2')]);
  expect((await save(courseLink, updated)).outcome).toBe('Saved a new copy');
  expect(store.findWebPlace(courseLink.embeds[0].address)?.documentId).toBe(oldPlace.documentId);
  const third = Buffer.concat([updated, Buffer.from('v3')]);
  expect((await save(globalLink, third)).outcome).toBe('Saved a new copy');
  expect(store.findWebPlace(globalLink.embeds[0].address)?.documentId).toBe(oldPlace.documentId);
  expect(originalAt(globalLink.embeds[0].address)).toEqual(third);
});

it('does not attach a Canvas Office file to an older PDF from another link', async () => {
  const address = 'https://canvas.example.edu/courses/1/assignments/2';
  const html = '<html><body><header class="ic-app-header"></header><a href="/files/77/download">Notes.docx</a></body></html>';
  const capture = { address, html, embeds: findEmbeds(parseHTML(html).document as unknown as Document, address) };
  const legacy = 'https://canvas.example.edu/courses/1/files/77?wrap=1';
  const seeded = store.save({
    place: { kind: 'web', address: legacy }, course, bytes: pdfBytes,
    day: '2026-12-13', failureReason: null,
  });
  expect(seeded.stored).toBe(true);
  const reply = vi.fn<typeof fetch>(async () => new Response(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1]), {
    headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  }));
  const rows = await saveSelection(capture, { course, selected: [capture.embeds[0].address] },
    (file, options) => fetchEmbed(file, new URL(address).origin, reply, options), { send });
  expect(rows[1].outcome).toBe('Saved');
  expect(store.findWebPlace(capture.embeds[0].address)?.documentId).not.toBe(store.findWebPlace(legacy)?.documentId);
});

it('does not join a Canvas Word file to an earlier spreadsheet or plain zip', async () => {
  const address = 'https://canvas.example.edu/courses/1/assignments/2';
  const html = '<html><body><header class="ic-app-header"></header><a href="/files/42/download">Notes.docx</a></body></html>';
  const capture = { address, html, embeds: findEmbeds(parseHTML(html).document as unknown as Document, address) };
  const legacy = 'https://canvas.example.edu/courses/1/files/42/download?download_frd=1';
  const docx = storedMember("word/document.xml", "<w:document><w:t>Notes</w:t></w:document>");
  for (const earlier of [
    storedMember("xl/workbook.xml", "<workbook/>"),
    storedMember("photos/pic.txt", "hello"),
    storedMember("readme.txt", "see word/document.xml"),
  ]) {
    const seeded = store.save({
      place: { kind: 'web', address: legacy }, course, bytes: earlier,
      day: '2026-12-13', failureReason: null,
    });
    expect(seeded.stored).toBe(true);
    const reply = vi.fn<typeof fetch>(async () => new Response(new Uint8Array(docx), {
      headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    }));
    const rows = await saveSelection(capture, { course, selected: [capture.embeds[0].address] },
      (file, options) => fetchEmbed(file, new URL(address).origin, reply, options), { send });
    expect(rows[1].outcome).toBe('Saved');
    expect(store.findWebPlace(capture.embeds[0].address)?.documentId).not.toBe(store.findWebPlace(legacy)?.documentId);
    store.removeDocument(seeded.documentId);
    store.removeDocument(store.findWebPlace(capture.embeds[0].address)!.documentId);
  }
});

it('keeps one Canvas PDF history when the file is opened and when it is linked', async () => {
  const origin = 'https://canvas.cornell.edu';
  const viewer = `${origin}/courses/1/files/88/file_preview`;
  const canonical = `${origin}/files/88/download?download_frd=1`;
  const pageAddress = `${origin}/courses/1/assignments/2`;
  const html = '<html><body><header class="ic-app-header"></header><a href="/courses/1/files/88/file_preview">Syllabus.pdf</a></body></html>';
  const linked = { address: pageAddress, html, embeds: findEmbeds(parseHTML(html).document as unknown as Document, pageAddress) };
  const updated = Buffer.concat([pdfBytes, Buffer.from('\n% updated')]);

  async function saveTab(bytes: Buffer) {
    const read = vi.fn(async (file: string) => {
      expect(file).toBe(viewer);
      return { bytesBase64: Buffer.from(bytes).toString('base64') };
    });
    const rows = await saveSelection(
      { address: viewer, html: '', embeds: [], isPdf: true },
      { course, selected: [] },
      read,
      { send },
    );
    expect(read).toHaveBeenCalledWith(viewer, { pdfOnly: true });
    return rows[0];
  }
  async function saveLink(bytes: Buffer) {
    const reply = vi.fn<typeof fetch>(async () => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'application/pdf' } }));
    const rows = await saveSelection(linked, { course, selected: [linked.embeds[0].address] },
      (file, options) => fetchEmbed(file, new URL(pageAddress).origin, reply, options), { send });
    expect(reply).toHaveBeenCalledWith(linked.embeds[0].downloadAddress ?? linked.embeds[0].address, expect.anything());
    return rows[1];
  }

  expect((await saveTab(pdfBytes)).outcome).toBe('Saved');
  expect(store.findWebPlace(canonical)?.documentId).toBeTruthy();
  expect((await saveLink(updated)).outcome).toBe('Saved a new copy');
  expect(store.findWebPlace(linked.embeds[0].address)?.documentId).toBe(store.findWebPlace(canonical)?.documentId);
  expect(originalAt(canonical)).toEqual(updated);

  store.removeDocument(store.findWebPlace(canonical)!.documentId);
  expect((await saveLink(pdfBytes)).outcome).toBe('Saved');
  expect((await saveTab(updated)).outcome).toBe('Saved a new copy');
  expect(store.findWebPlace(canonical)?.documentId).toBe(store.findWebPlace(linked.embeds[0].address)?.documentId);
  expect(originalAt(canonical)).toEqual(updated);
});

it('tries the next download link when the first one is denied', async () => {
  const pageAddress = 'https://canvas.example.edu/courses/1/pages/week-3';
  const html = '<html><body><a id="global_nav_courses_link"></a>' +
    '<a href="/courses/1/files/42/download">Syllabus.pdf</a>' +
    '<a href="/courses/1/files/42/download?verifier=ok">Syllabus.pdf</a></body></html>';
  const embeds = findEmbeds(parseHTML(html).document as unknown as Document, pageAddress);
  const read = vi.fn(async (address: string) => address.includes('verifier=ok')
    ? { bytesBase64: Buffer.from(pdfBytes).toString('base64') }
    : { failureReason: 'access denied' as const });
  const rows = await saveSelection(
    { address: pageAddress, html, embeds },
    { course, selected: [embeds[0].address] },
    read,
    { send },
  );
  expect(rows[1].outcome).toBe('Saved');
  expect(read).toHaveBeenCalledTimes(2);
});

it.each([false, true])('tries the original Canvas preview after denied downloads (preview first: %s)', async (previewFirst) => {
  const pageAddress = 'https://canvas.example.edu/courses/1/pages/week-3';
  const origin = new URL(pageAddress).origin;
  const preview = '/courses/1/files/42/file_preview?verifier=ok';
  const download = '/files/42/download';
  const links = [preview, download];
  if (!previewFirst) links.reverse();
  const html = '<a id="global_nav_courses_link"></a>' +
    links.map((path) => `<a href="${path}">Syllabus.pdf</a>`).join('');
  const embeds = findEmbeds(parseHTML(html).document as unknown as Document, pageAddress);
  const responses = vi.fn<typeof fetch>(async (address) => String(address) === origin + preview
    ? new Response(new Uint8Array(pdfBytes), { headers: { 'content-type': 'application/pdf' } })
    : new Response(null, { status: 403 }));
  const save = () => saveSelection(
    { address: pageAddress, html, embeds },
    { course, selected: [embeds[0].address], savePage: false },
    (address, options) => fetchEmbed(address, origin, responses, options),
    { send },
  );
  expect(embeds).toHaveLength(1);
  expect((await save())[0].outcome).toBe('Saved');
  expect(responses.mock.calls.map(([url]) => url)).toEqual([
    origin + download, origin + '/courses/1/files/42/download?verifier=ok&download_frd=1', origin + preview,
  ]);
  expect(originalAt(embeds[0].address)).toEqual(pdfBytes);

  responses.mockImplementation(async (address) => String(address) === origin + preview
    ? new Response('<html><body>Preview shell</body></html>', { headers: { 'content-type': 'text/html' } })
    : new Response(null, { status: 403 }));
  expect((await save())[0]).toMatchObject({ outcome: 'Not saved', detail: 'access denied' });
  expect(originalAt(embeds[0].address)).toEqual(pdfBytes);
});

it('remembers a school Canvas page after the header is cleaned away', async () => {
  const origin = 'https://overview.example.edu';
  const viewer = `${origin}/courses/1/files/88/file_preview`;
  const canonical = `${origin}/files/88/download?download_frd=1`;
  try {
    await saveSelection(
      {
        address: `${origin}/courses/1`,
        html: '<html><body><main><p>Week 1</p></main></body></html>',
        embeds: [],
        canvasPage: true,
      },
      { course, selected: [] },
      async () => ({ bytesBase64: Buffer.from('<html>Week 1</html>').toString('base64') }),
      { send },
    );
    const rows = await saveSelection(
      { address: viewer, html: '', embeds: [], isPdf: true },
      { course, selected: [] },
      async () => ({ bytesBase64: Buffer.from(pdfBytes).toString('base64') }),
      { send },
    );
    expect(rows[0].address).toBe(canonical);
    expect(rows[0].outcome).toBe('Saved');
  } finally {
    clearCanvasOriginMemory();
  }
});

it('keeps one history when a custom Canvas host is opened after its link', async () => {
  const origin = 'https://learn.example.edu';
  const viewer = `${origin}/courses/1/files/88/file_preview`;
  const canonical = `${origin}/files/88/download?download_frd=1`;
  const pageAddress = `${origin}/courses/1/assignments/2`;
  const html = '<html><body><header class="ic-app-header"></header><a href="/courses/1/files/88/download">Syllabus.pdf</a></body></html>';
  const linked = { address: pageAddress, html, embeds: findEmbeds(parseHTML(html).document as unknown as Document, pageAddress) };
  const updated = Buffer.concat([pdfBytes, Buffer.from('\n% updated')]);
  const reply = vi.fn<typeof fetch>(async () => new Response(new Uint8Array(pdfBytes), { headers: { 'content-type': 'application/pdf' } }));
  const linkRows = await saveSelection(linked, { course, selected: [linked.embeds[0].address] },
    (file, options) => fetchEmbed(file, new URL(pageAddress).origin, reply, options), { send });
  expect(linkRows[1].address).toBe(canonical);
  const read = vi.fn(async () => ({ bytesBase64: Buffer.from(updated).toString('base64') }));
  const tabRows = await saveSelection(
    { address: viewer, html: '', embeds: [], isPdf: true },
    { course, selected: [] },
    read,
    { send },
  );
  expect(tabRows[0].outcome).toBe('Saved a new copy');
  expect(tabRows[0].address).toBe(canonical);
  expect(store.findWebPlace(canonical)?.documentId).toBe(store.findWebPlace(linked.embeds[0].address)?.documentId);
  expect(originalAt(canonical)).toEqual(updated);
});

it('keeps that custom-host history after the worker restarts', async () => {
  const bag: Record<string, unknown> = {};
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: bag[key] }),
        set: async (items: Record<string, unknown>) => { Object.assign(bag, items); },
      },
    },
  });
  try {
    const origin = 'https://class.example.edu';
    const viewer = `${origin}/courses/1/files/88/file_preview`;
    const canonical = `${origin}/files/88/download?download_frd=1`;
    const pageAddress = `${origin}/courses/1/assignments/2`;
    const html = '<html><body><header class="ic-app-header"></header><a href="/courses/1/files/88/download">Syllabus.pdf</a></body></html>';
    const linked = { address: pageAddress, html, embeds: findEmbeds(parseHTML(html).document as unknown as Document, pageAddress) };
    const updated = Buffer.concat([pdfBytes, Buffer.from('\n% restarted')]);
    const reply = vi.fn<typeof fetch>(async () => new Response(new Uint8Array(pdfBytes), { headers: { 'content-type': 'application/pdf' } }));
    await saveSelection(linked, { course, selected: [linked.embeds[0].address] },
      (file, options) => fetchEmbed(file, new URL(pageAddress).origin, reply, options), { send });
    clearCanvasOriginMemory();
    expect(canvasPageAddress(viewer)).toBe(viewer);
    const read = vi.fn(async () => ({ bytesBase64: Buffer.from(updated).toString('base64') }));
    const tabRows = await saveSelection(
      { address: viewer, html: '', embeds: [], isPdf: true },
      { course, selected: [] },
      read,
      { send },
    );
    expect(tabRows[0].address).toBe(canonical);
    expect(tabRows[0].outcome).toBe('Saved a new copy');
    expect(canvasPageAddress(viewer)).toBe(canonical);
    expect(originalAt(canonical)).toEqual(updated);
  } finally {
    clearCanvasOriginMemory();
    vi.unstubAllGlobals();
  }
});

it('keeps two files apart on a host that only starts with canvas', async () => {
  async function saveTab(address: string, bytes: Buffer) {
    const read = vi.fn(async () => ({ bytesBase64: Buffer.from(bytes).toString('base64') }));
    const rows = await saveSelection(
      { address, html: '', embeds: [], isPdf: true },
      { course, selected: [] },
      read,
      { send },
    );
    expect(rows[0].address).toBe(address);
    return rows[0];
  }
  const preview = 'https://canvas.unverified.example/courses/1/files/88/file_preview';
  const download = 'https://canvas.unverified.example/files/88/download?download_frd=1';
  expect((await saveTab(preview, pdfBytes)).outcome).toBe('Saved');
  expect((await saveTab(download, Buffer.concat([pdfBytes, Buffer.from('\n% other')]))).outcome).toBe('Saved');
  expect(store.findWebPlace(preview)?.documentId).not.toBe(store.findWebPlace(download)?.documentId);
});

it('does not treat a lookalike file path on another site as one Canvas file', async () => {
  async function saveTab(address: string, bytes: Buffer) {
    const read = vi.fn(async () => ({ bytesBase64: Buffer.from(bytes).toString('base64') }));
    const rows = await saveSelection(
      { address, html: '', embeds: [], isPdf: true },
      { course, selected: [] },
      read,
      { send },
    );
    expect(rows[0].address).toBe(address);
    return rows[0];
  }
  const first = 'https://school.example.edu/courses/1/files/88/file_preview';
  const second = 'https://school.example.edu/courses/2/files/88/file_preview';
  expect((await saveTab(first, pdfBytes)).outcome).toBe('Saved');
  expect((await saveTab(second, Buffer.concat([pdfBytes, Buffer.from('\n% other')]))).outcome).toBe('Saved');
  expect(store.findWebPlace(first)?.documentId).not.toBe(store.findWebPlace(second)?.documentId);
});

it('saves a selected Gradescope attachment when its download redirects to the file host', async () => {
  const address = 'https://www.gradescope.com/courses/2/assignments/3/submissions/4';
  const html = '<html><body><a href="/submissions/4/download">Download graded copy</a></body></html>';
  const embeds = findEmbeds(parseHTML(html).document as unknown as Document, address);
  const response = new Response(new Uint8Array(pdfBytes), { headers: { 'content-type': 'application/pdf' } });
  Object.defineProperties(response, {
    url: { value: 'https://files.example.edu/graded-copy' },
    redirected: { value: true },
  });
  const reply = vi.fn<typeof fetch>(async () => response);
  const file = 'https://www.gradescope.com/submissions/4/download';
  const rows = await saveSelection({ address, html, embeds }, { course, selected: [file] },
    (url, options) => fetchEmbed(url, new URL(address).origin, reply, options), { send });
  expect(rows.map(row => [row.address, row.outcome])).toEqual([[address, 'Saved'], [file, 'Saved']]);
  expect(originalAt(file)).toEqual(pdfBytes);
});

it.each([
  ['<embed src="/reading" type="application/pdf">'],
  ['<object data="/reading" type="application/pdf"></object>'],
])('saves an extensionless declared PDF embed, but rejects an HTML page on recapture (%s)', async (markup) => {
  const address = 'https://course.example.edu/week-3';
  const html = `<html><body>${markup}</body></html>`;
  const document = parseHTML(html).document as unknown as Document;
  const embeds = findEmbeds(document, address);
  const reply = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(new Uint8Array(pdfBytes), { headers: { 'content-type': 'application/octet-stream' } }))
    .mockResolvedValueOnce(new Response('<html><body>Sign in</body></html>', { headers: { 'content-type': 'text/html' } }));
  const pdfAddress = new URL('/reading', address).href;
  const run = () => saveSelection({ address, html, embeds }, { course, selected: [pdfAddress] },
    (file, options) => fetchEmbed(file, new URL(address).origin, reply, options), { send });
  const rows = await run();
  expect(rows.map(row => [row.address, row.outcome])).toEqual([[address, 'Saved'], [pdfAddress, 'Saved']]);
  expect(originalAt(pdfAddress)).toEqual(pdfBytes);
  const recapture = await run();
  expect(recapture[1]).toMatchObject({ address: pdfAddress, outcome: 'Not saved', detail: "couldn't download the file" });
  expect(originalAt(pdfAddress)).toEqual(pdfBytes);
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

it('saves only the ticked files when saving this page is turned off', async () => {
  const rows = await saveSelection(page, { course, selected: [page.embeds[0].address], savePage: false }, readEmbed, { send });
  expect(rows.map((r) => [r.label, r.outcome])).toEqual([
    ['Syllabus', 'Saved'],
    ['Old quiz', 'Not saved'],
    ['Locked file', 'Not saved'],
    ['Handout', 'Not saved'],
    ['Lecture video', 'Not supported'],
  ]);
  // The page itself never reached the library.
  expect(store.findWebPlace(page.address)).toBeNull();
  expect(store.findWebPlace(page.embeds[0].address)).not.toBeNull();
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
  const reply = vi.fn<typeof fetch>(async () =>
    new Response(new Uint8Array(pdfBytes), { headers: { 'content-type': 'application/pdf' } }));
  const read = vi.fn((file, options) => fetchEmbed(file, new URL(openPdf.address).origin, reply, options));
  const rows = await saveSelection(openPdf, { course, selected: [] }, read, { send });
  expect(read).toHaveBeenCalledWith('https://files.example.edu/uploads/homework-1', { pdfOnly: true });
  expect(rows).toEqual([{ label: 'This page', address: 'https://files.example.edu/uploads/homework-1', outcome: 'Saved', detail: null }]);
  expect(originalAt(openPdf.address)).toEqual(pdfBytes);
});

it('reports Not saved when an open PDF tab fails to download as a PDF', async () => {
  const openPdf: PageCapture = { address: 'https://files.example.edu/uploads/homework-2', html: '', embeds: [], isPdf: true };
  const read = vi.fn(async () => ({ failureReason: 'login wall' as const }));
  const rows = await saveSelection(openPdf, { course, selected: [] }, read, { send });
  expect(rows).toEqual([{ label: 'This page', address: 'https://files.example.edu/uploads/homework-2', outcome: 'Not saved', detail: 'login wall' }]);
});

it.each([
  { suffix: '/files/42/download?format=csv', bytes: pdfBytes, incomingFromCanvas: true },
  { suffix: '/files/42?wrap=1', bytes: Buffer.from('<html>Preview</html>'), incomingFromCanvas: true },
  { suffix: '/files/42/download?location=syllabus', bytes: pdfBytes, incomingFromCanvas: false },
])('keeps unrelated prior sources independent from a new PDF (%s)', ({ suffix, bytes, incomingFromCanvas }) => {
  const origin = 'https://course.example.edu';
  const base = { course, day: '2026-12-13', failureReason: null };
  const existing = store.save({ ...base, place: { kind: 'web', address: origin + suffix }, bytes });
  const result = store.save({
    ...base,
    place: { kind: 'web', address: origin + '/files/42/download?download_frd=1' },
    canvasAttachment: incomingFromCanvas,
    bytes: Buffer.concat([pdfBytes, Buffer.from('\n% different revision')]),
  });
  expect(existing.stored && result.stored).toBe(true);
  if (!existing.stored || !result.stored) return;
  expect(result.documentId).not.toBe(existing.documentId);
});

it('keeps the file name the popup showed, not just the download address', async () => {
  const address = 'https://canvas.example.edu/courses/1/pages/week-3';
  const html = '<html><body><a id="global_nav_courses_link">Courses</a>' +
    '<a href="/files/42/download?download_frd=1">Syllabus.pdf</a></body></html>';
  const embeds = findEmbeds(parseHTML(html).document as unknown as Document, address);
  const read = vi.fn(async () => ({ bytesBase64: Buffer.from(pdfBytes).toString('base64') }));
  const rows = await saveSelection({ address, html, embeds }, {
    course, savePage: false, selected: [embeds[0].address],
  }, read, { send });
  expect(rows[0].outcome).toBe('Saved');
  // The saved address is a Canvas /download route, which has no file name in
  // it. Without the name the library can only call the file "Canvas · download".
  const place = store.findWebPlace(embeds[0].address);
  const document = place && store.getDocument(place.documentId);
  expect(document?.places[0]).toMatchObject({ name: 'Syllabus.pdf' });
  expect(documentName(document!)).toBe('Syllabus.pdf');
});

it('keeps a file title that has no extension', async () => {
  const address = 'https://canvas.example.edu/courses/1/pages/week-3';
  const html = '<html><body><a id="global_nav_courses_link">Courses</a>' +
    '<a href="/files/45/download?download_frd=1">Assignment 2</a></body></html>';
  const embeds = findEmbeds(parseHTML(html).document as unknown as Document, address);
  const read = vi.fn(async () => ({ bytesBase64: Buffer.from(pdfBytes).toString('base64') }));
  const rows = await saveSelection({ address, html, embeds }, {
    course, savePage: false, selected: [embeds[0].address],
  }, read, { send });
  expect(rows[0].outcome).toBe('Saved');
  const place = store.findWebPlace(embeds[0].address);
  const document = place && store.getDocument(place.documentId);
  expect(documentName(document!)).toBe('Assignment 2');
});

it('does not send a page-style label as a file name', async () => {
  const address = 'https://canvas.example.edu/courses/1/pages/week-3';
  const html = '<html><body><a id="global_nav_courses_link">Courses</a>' +
    '<a href="/files/43/download?download_frd=1">View PDF</a></body></html>';
  const embeds = findEmbeds(parseHTML(html).document as unknown as Document, address);
  const read = vi.fn(async () => ({ bytesBase64: Buffer.from(pdfBytes).toString('base64') }));
  await saveSelection({ address, html, embeds }, {
    course, savePage: false, selected: [embeds[0].address],
  }, read, { send });
  const place = store.findWebPlace(embeds[0].address);
  const document = place && store.getDocument(place.documentId);
  expect(document?.places[0]?.name).toBeUndefined();
});

it('keeps the first recorded file name when a later save finds another', async () => {
  const address = 'https://canvas.example.edu/courses/1/pages/week-3';
  const named = '<html><body><a id="global_nav_courses_link">Courses</a>' +
    '<a href="/files/44/download?download_frd=1">Syllabus.pdf</a></body></html>';
  // A later page offers a worse name for the same file. The first recorded
  // name is the one the student saw when the file was saved.
  const unnamed = '<html><body><a id="global_nav_courses_link">Courses</a>' +
    '<a href="/files/44/download?download_frd=1">handout.pdf</a></body></html>';
  for (const [html, bytes] of [[named, pdfBytes], [unnamed, Buffer.concat([pdfBytes, Buffer.from('\n% v2')])]] as const) {
    const embeds = findEmbeds(parseHTML(html).document as unknown as Document, address);
    const rows = await saveSelection({ address, html, embeds }, {
      course, savePage: false, selected: [embeds[0].address],
    }, async () => ({ bytesBase64: Buffer.from(bytes).toString('base64') }), { send });
    expect(rows[0].outcome).toMatch(/^Saved/);
  }
  const place = store.findWebPlace('https://canvas.example.edu/files/44/download?download_frd=1');
  const document = place && store.getDocument(place.documentId);
  expect(documentName(document!)).toBe('Syllabus.pdf');
});

it('refuses a page too large to send instead of failing later with no reason', async () => {
  const address = 'https://course.example/huge';
  // A page past the shared budget would be encoded and then refused by the
  // library as an opaque 413, so it is refused here with a plain reason.
  const html = '<html><body>' + 'x'.repeat(11_500_000) + '</body></html>';
  const rows = await saveSelection({ address, html, embeds: [] }, { course, selected: [] }, vi.fn(), { send });
  expect(rows).toEqual([{
    label: 'This page', address, outcome: 'Not saved', detail: 'Too large to save (over 11 MB).',
  }]);
  expect(readEmbed).not.toHaveBeenCalled();
});
