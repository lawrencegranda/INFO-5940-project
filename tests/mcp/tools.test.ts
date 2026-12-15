import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCourseGate } from '../../src/library/course-gate.ts';
import { createJobRunner, type TextExtractor } from '../../src/library/jobs.ts';
import { startLibraryServer } from '../../src/library/server.ts';
import { createLibraryClient } from '../../src/mcp/library-client.ts';
import { createTools, READ_ONLY_ANNOTATIONS, TOOL_DESCRIPTIONS, TOOL_NAMES } from '../../src/mcp/tools.ts';
import { tempStore } from '../library/helpers.ts';

const mine = { id: 'synthetic-101', title: 'Synthetic 101' };
const other = { id: 'synthetic-202', title: 'Synthetic 202' };

let library: { port: number; close(): Promise<void> };
let fixture: ReturnType<typeof tempStore>;
let documentId: string;
let foreignId: string;
let calls: Array<{ url: string; method: string }>;

function save(course: typeof mine, address: string, text: string): string {
  const result = fixture.store.save({ place: { kind: 'web', address }, bytes: new TextEncoder().encode(text), course, failureReason: null, day: '2026-12-10' });
  if (!result.stored) throw new Error('fixture save failed');
  return result.documentId;
}

function tools(baseUrl = `http://127.0.0.1:${library.port}`) {
  const send = ((url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? 'GET' });
    return fetch(url, init);
  }) as typeof fetch;
  return createTools(createLibraryClient({ baseUrl, send }));
}

beforeEach(async () => {
  fixture = tempStore();
  const extractor: TextExtractor = { async read() { return { status: 'success', text: 'x', reason: null }; } };
  library = await startLibraryServer({ store: fixture.store, gate: createCourseGate(fixture.store), jobs: createJobRunner(fixture.store, extractor) }, 0);
  documentId = save(mine, 'https://lms.example.edu/c/1/syllabus', 'Synthetic syllabus v1');
  save(mine, 'https://lms.example.edu/c/1/syllabus', 'Synthetic syllabus v2');
  foreignId = save(other, 'https://lms.example.edu/c/2/notes', 'Other course notes');
  calls = [];
});
afterEach(async () => {
  await library.close();
  fixture.cleanup();
});

it('has exactly the read-only tools and no write tool', () => {
  const handlers = tools();
  expect(Object.keys(handlers).sort()).toEqual([...TOOL_NAMES].sort());
  expect(TOOL_NAMES).toHaveLength(9);
  expect(Object.keys(TOOL_DESCRIPTIONS).sort()).toEqual([...TOOL_NAMES].sort());
  for (const name of TOOL_NAMES) expect(name).not.toMatch(/save|edit|update|move|file_|retry|delete|write|create/);
  expect(READ_ONLY_ANNOTATIONS).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
});

it('list_courses returns every course', async () => {
  expect(await tools().list_courses({})).toEqual({ ok: true, value: expect.arrayContaining([mine, other]) });
});

it('fetch_document and get_document_history read a document in its own course', async () => {
  const t = tools();
  const doc = await t.fetch_document({ courseId: mine.id, documentId });
  expect(doc).toMatchObject({ ok: true, value: expect.objectContaining({ id: documentId, courseId: mine.id }) });
  const history = await t.get_document_history({ courseId: mine.id, documentId });
  expect(history.ok).toBe(true);
  const versions = (history as { value: Array<{ current: boolean }> }).value;
  expect(versions).toHaveLength(2);
  expect(versions.filter((v) => v.current)).toHaveLength(1);
});

it('a document from another course is the same not_found as a missing one', async () => {
  const t = tools();
  const foreign = await t.fetch_document({ courseId: mine.id, documentId: foreignId });
  const missing = await t.fetch_document({ courseId: mine.id, documentId: 'no-such-document' });
  expect(foreign).toEqual(missing);
  expect(foreign).toMatchObject({ ok: false, error: 'not_found' });
  expect(await t.get_document_history({ courseId: mine.id, documentId: foreignId })).toEqual(missing);
  expect(JSON.stringify(foreign)).not.toContain(other.id);
});

it('every course tool needs a courseId', async () => {
  const t = tools();
  for (const run of [
    () => t.fetch_document({ courseId: '', documentId }),
    () => t.get_document_history({ courseId: undefined, documentId }),
    () => t.get_conflicts({ courseId: '  ' }),
    () => t.search_course({ courseId: 7, query: 'x' }),
    () => t.fetch_passages({ courseId: null, refs: [] }),
  ]) expect(await run()).toMatchObject({ ok: false, error: 'invalid_input' });
  expect(calls).toEqual([]);
});

it('get_conflicts reads the conflicts route for a known course', async () => {
  expect(await tools().get_conflicts({ courseId: mine.id })).toEqual({
    ok: true,
    value: { courseId: mine.id, results: [], notBuilt: expect.any(Array), factsBuilding: [] },
  });
});

it('get_deadlines reads every course, one course, and tells a missing route from an unknown course', async () => {
  const t = tools();
  const all = await t.get_deadlines({});
  expect(all).toMatchObject({ ok: true, value: { items: [], unparsed: [], range: { includePast: false } } });
  const one = await t.get_deadlines({ courses: [mine.id], includePast: true, end: '2026-12-31' });
  expect(one).toMatchObject({ ok: true, value: { items: [], range: { end: '2026-12-31', includePast: true } } });
  expect(calls.some((call) => call.url.includes('/deadlines?') && call.url.includes('course=synthetic-101') && call.url.includes('include_past=true'))).toBe(true);
  expect(await t.get_deadlines({ courses: ['no-such-course'] })).toMatchObject({ ok: false, error: 'not_found' });
  expect(await t.get_deadlines({ start: 1 })).toMatchObject({ ok: false, error: 'invalid_input' });
  const oldLibrary = ((url: string, init: RequestInit) => url.includes('/deadlines')
    ? Promise.resolve(Response.json({ found: false }, { status: 404 }))
    : fetch(url, init)) as typeof fetch;
  const stale = createTools(createLibraryClient({ baseUrl: `http://127.0.0.1:${library.port}`, send: oldLibrary }));
  expect(await stale.get_deadlines({})).toMatchObject({ ok: false, error: 'not_available_yet' });
  expect(await stale.get_deadlines({ courses: [mine.id] })).toMatchObject({ ok: false, error: 'not_available_yet' });
});

it('list_course_documents reads every course, one course, several courses, or an empty course', async () => {
  const empty = { id: 'synthetic-303', title: 'Synthetic 303' };
  const emptied = save(empty, 'https://lms.example.edu/c/3/notes', 'Will move to the inbox');
  const current = fixture.store.getDocument(emptied);
  if (!current) throw new Error('expected the file');
  expect(fixture.store.updateMetadata(emptied, {
    title: '', folder: '', tags: [], authorityNote: '', course: null, expectedRevision: current.revision,
  }).kind).toBe('ok');

  const t = tools();
  const all = await t.list_course_documents({});
  expect(all.ok).toBe(true);
  const every = (all as { value: { courses: Array<{ courseId: string; documents: Array<{ id: string }> }> } }).value.courses;
  expect(every.map((course) => course.courseId)).toEqual([mine.id, other.id, empty.id]);
  expect(every.find((course) => course.courseId === empty.id)?.documents).toEqual([]);
  expect(every.find((course) => course.courseId === mine.id)?.documents.map((file) => file.id)).toContain(documentId);

  const one = await t.list_course_documents({ courses: [other.id] });
  expect(one).toMatchObject({ ok: true, value: { courses: [{ courseId: other.id, documents: [expect.objectContaining({ id: foreignId })] }] } });

  const many = await t.list_course_documents({ courses: [mine.id, empty.id] });
  expect(many.ok).toBe(true);
  const picked = (many as { value: { courses: Array<{ courseId: string; documents: unknown[] }> } }).value.courses;
  expect(picked.map((course) => course.courseId)).toEqual([mine.id, empty.id]);
  expect(picked[1].documents).toEqual([]);

  expect(await t.list_course_documents({ courses: [] })).toMatchObject({ ok: true, value: { courses: expect.any(Array) } });
  expect(await t.list_course_documents({ courses: ['no-such-course'] })).toMatchObject({ ok: false, error: 'not_found' });
  expect(await t.list_course_documents({ courses: [mine.id, 'no-such-course'] })).toMatchObject({ ok: false, error: 'not_found' });
  expect(await t.list_course_documents({ courses: [''] })).toMatchObject({ ok: false, error: 'invalid_input' });

  const oldLibrary = ((url: string, init: RequestInit) => url.endsWith('/documents')
    ? Promise.resolve(Response.json({ found: false }, { status: 404 }))
    : fetch(url, init)) as typeof fetch;
  const stale = createTools(createLibraryClient({ baseUrl: `http://127.0.0.1:${library.port}`, send: oldLibrary }));
  expect(await stale.list_course_documents({ courses: [mine.id] })).toMatchObject({ ok: false, error: 'not_available_yet' });
});

it('get_conflicts keeps an unknown course, a missing route and "no conflicts" apart', async () => {
  expect(await tools().get_conflicts({ courseId: 'no-such-course' })).toMatchObject({ ok: false, error: 'not_found' });
  // A library without the route answers any unknown path with 404 { found: false }.
  const oldLibrary = ((url: string, init: RequestInit) => url.endsWith('/conflicts')
    ? Promise.resolve(Response.json({ found: false }, { status: 404 }))
    : fetch(url, init)) as typeof fetch;
  const t = createTools(createLibraryClient({ baseUrl: `http://127.0.0.1:${library.port}`, send: oldLibrary }));
  expect(await t.get_conflicts({ courseId: mine.id })).toMatchObject({ ok: false, error: 'not_available_yet' });
});

function indexed(course: typeof mine, address: string, text: string): string {
  const saved = fixture.store.save({ place: { kind: 'web', address }, bytes: new TextEncoder().encode(address), course, failureReason: null, day: '2026-12-11' });
  if (!saved.stored) throw new Error('fixture save failed');
  fixture.store.recordExtraction(saved.versionId, { status: 'success', text, passages: [{ text, location: { kind: 'page', page: 1 } }], reason: null }, '2026-12-11');
  fixture.store.refreshWordIndex(saved.documentId);
  return saved.documentId;
}

type Hit = { ref: { courseId: string; documentId: string; passageId: string }; preview: string };

it('search_course returns hits whose ref fetches the same passage (Step 6)', async () => {
  const docId = indexed(mine, 'https://lms.example.edu/c/1/exam', 'The synthetic final exam is in Room 101.');
  const t = tools();
  const found = await t.search_course({ courseId: mine.id, query: 'exam', limit: 5 });
  expect(found).toMatchObject({ ok: true, value: { status: 'ok', mode: 'keyword' } });
  const hits = (found as { value: { items: Hit[] } }).value.items;
  expect(hits).toHaveLength(1);
  expect(hits[0].ref).toMatchObject({ courseId: mine.id, documentId: docId });
  const fetched = await t.fetch_passages({ courseId: mine.id, refs: [hits[0].ref] });
  expect(fetched).toEqual({ ok: true, value: { items: [expect.objectContaining({ ref: hits[0].ref, quote: 'The synthetic final exam is in Room 101.', complete: true })], missing: [] } });
});

it('search_course: no match is ok with no items, and an unknown course is not_found', async () => {
  indexed(mine, 'https://lms.example.edu/c/1/exam', 'The synthetic final exam is in Room 101.');
  const t = tools();
  expect(await t.search_course({ courseId: mine.id, query: 'zebra' })).toEqual({ ok: true, value: { status: 'ok', mode: 'keyword', items: [] } });
  expect(await t.search_course({ courseId: 'no-such-course', query: 'exam' })).toMatchObject({ ok: false, error: 'not_found' });
  // Another course's text is not found from this course.
  indexed(other, 'https://lms.example.edu/c/2/quiz', 'Synthetic quiz on Friday.');
  expect(await t.search_course({ courseId: mine.id, query: 'quiz' })).toEqual({ ok: true, value: { status: 'ok', mode: 'keyword', items: [] } });
});

it('search_course reports index_unavailable as such, not as no match', async () => {
  const broken = ((url: string, init: RequestInit) => url.includes('/hits')
    ? Promise.resolve(Response.json({ status: 'index_unavailable', mode: 'keyword', items: [] }))
    : fetch(url, init)) as typeof fetch;
  const t = createTools(createLibraryClient({ baseUrl: `http://127.0.0.1:${library.port}`, send: broken }));
  expect(await t.search_course({ courseId: mine.id, query: 'exam' })).toEqual({ ok: true, value: { status: 'index_unavailable', mode: 'keyword', items: [] } });
});

it('search_course and fetch_passages check their input', async () => {
  const t = tools();
  for (const run of [
    () => t.search_course({ courseId: mine.id, query: '' }),
    () => t.search_course({ courseId: mine.id, query: 'exam', limit: 0 }),
    () => t.search_course({ courseId: mine.id, query: 'exam', limit: 51 }),
    () => t.search_course({ courseId: mine.id, query: 'exam', limit: 2.5 }),
    () => t.fetch_passages({ courseId: mine.id, refs: [] }),
    () => t.fetch_passages({ courseId: mine.id, refs: 'ref' }),
    () => t.fetch_passages({ courseId: mine.id, refs: [null] }),
  ]) expect(await run()).toMatchObject({ ok: false, error: 'invalid_input' });
  expect(calls).toEqual([]);
});

it('fetch_passages keeps a shortened quote complete: false and another course in missing', async () => {
  const long = 'Synthetic reading. ' + 'word '.repeat(2000);
  indexed(mine, 'https://lms.example.edu/c/1/long', long);
  indexed(other, 'https://lms.example.edu/c/2/quiz', 'Synthetic quiz on Friday.');
  const t = tools();
  const longHit = ((await t.search_course({ courseId: mine.id, query: 'reading' })) as { value: { items: Hit[] } }).value.items[0];
  const foreignHit = ((await t.search_course({ courseId: other.id, query: 'quiz' })) as { value: { items: Hit[] } }).value.items[0];
  const fetched = await t.fetch_passages({ courseId: mine.id, refs: [longHit.ref, foreignHit.ref] });
  expect(fetched.ok).toBe(true);
  const value = (fetched as { value: { items: Array<{ complete: boolean; quote: string; totalCharacters: number }>; missing: unknown[] } }).value;
  expect(value.items).toHaveLength(1);
  expect(value.items[0].complete).toBe(false);
  expect(Array.from(value.items[0].quote).length).toBeLessThan(value.items[0].totalCharacters);
  expect(value.missing).toEqual([foreignHit.ref]);
  expect(await t.fetch_passages({ courseId: 'no-such-course', refs: [longHit.ref] })).toMatchObject({ ok: false, error: 'not_found' });
});

it('only sends GET and the passages read, and leaves the library unchanged', async () => {
  const docId = indexed(mine, 'https://lms.example.edu/c/1/exam', 'The synthetic final exam is in Room 101.');
  const t = tools();
  const snapshot = () => JSON.stringify([fixture.store.listCourses(), fixture.store.listVersions(documentId), fixture.store.getDocument(documentId), fixture.store.listVersions(docId), fixture.store.getDocument(docId)]);
  const before = snapshot();
  await t.list_courses({});
  await t.fetch_document({ courseId: mine.id, documentId });
  await t.get_document_history({ courseId: mine.id, documentId });
  await t.get_conflicts({ courseId: mine.id });
  await t.get_deadlines({});
  await t.get_conflicts({ courseId: 'no-such-course' });
  const hits = await t.search_course({ courseId: mine.id, query: 'exam' });
  await t.fetch_passages({ courseId: mine.id, refs: [(hits as { value: { items: Hit[] } }).value.items[0].ref] });
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    expect(call.method === 'GET' || (call.method === 'POST' && new URL(call.url).pathname === `/courses/${mine.id}/passages`), `${call.method} ${call.url}`).toBe(true);
  }
  expect(calls.some((c) => c.method === 'POST')).toBe(true);
  expect(snapshot()).toBe(before);
});

it('reports a stopped library plainly and does not start it', async () => {
  const port = library.port;
  await library.close();
  const t = tools(`http://127.0.0.1:${port}`);
  expect(await t.list_courses({})).toMatchObject({ ok: false, error: 'library_not_running' });
  expect(await t.get_conflicts({ courseId: mine.id })).toMatchObject({ ok: false, error: 'library_not_running' });
  library = await startLibraryServer({ store: fixture.store, gate: createCourseGate(fixture.store), jobs: createJobRunner(fixture.store, { async read() { return { status: 'failed', text: '', reason: 'x' }; } }) }, 0);
});

it('talks only to 127.0.0.1 and never opens the database', () => {
  expect(() => createLibraryClient({ baseUrl: 'http://localhost:4310' })).toThrow('127.0.0.1');
  expect(() => createLibraryClient({ baseUrl: 'https://example.com' })).toThrow('127.0.0.1');
  for (const file of ['library-client.ts', 'tools.ts']) {
    const code = readFileSync(new URL('../../src/mcp/' + file, import.meta.url), 'utf8')
      .split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
    expect(code, file).not.toMatch(/sqlite|node:fs|library\/|openStore/i);
  }
  // Only the client sends a POST, and only to the passages read.
  const tools = readFileSync(new URL('../../src/mcp/tools.ts', import.meta.url), 'utf8');
  expect(tools).not.toMatch(/POST|readPassages\(.*\/(?!passages)/);
  expect(readFileSync(new URL('../../src/mcp/library-client.ts', import.meta.url), 'utf8')).toMatch(/Only the passages read may be posted/);
  vi.restoreAllMocks();
});
