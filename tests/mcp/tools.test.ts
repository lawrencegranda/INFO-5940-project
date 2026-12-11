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

it('has exactly the six read-only tools and no write tool', () => {
  const handlers = tools();
  expect(Object.keys(handlers).sort()).toEqual([...TOOL_NAMES].sort());
  expect(TOOL_NAMES).toHaveLength(6);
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
    ok: true, value: { courseId: mine.id, results: [], notBuilt: expect.any(Array) },
  });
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

it('search_course and fetch_passages say not available instead of returning an empty result', async () => {
  const t = tools();
  expect(await t.search_course({ courseId: mine.id, query: 'syllabus' })).toMatchObject({ ok: false, error: 'not_available_yet' });
  expect(await t.fetch_passages({ courseId: mine.id, refs: [] })).toMatchObject({ ok: false, error: 'not_available_yet' });
});

it('only ever sends GET requests and leaves the library unchanged', async () => {
  const t = tools();
  const before = JSON.stringify([fixture.store.listCourses(), fixture.store.listVersions(documentId), fixture.store.getDocument(documentId)]);
  await t.list_courses({});
  await t.fetch_document({ courseId: mine.id, documentId });
  await t.get_document_history({ courseId: mine.id, documentId });
  await t.get_conflicts({ courseId: mine.id });
  await t.get_conflicts({ courseId: 'no-such-course' });
  expect(calls.length).toBeGreaterThan(0);
  expect(new Set(calls.map((c) => c.method))).toEqual(new Set(['GET']));
  expect(JSON.stringify([fixture.store.listCourses(), fixture.store.listVersions(documentId), fixture.store.getDocument(documentId)])).toBe(before);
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
    expect(code, file).not.toMatch(/sqlite|node:fs|library\/store|openStore|method: 'POST'|method: "POST"/i);
  }
  vi.restoreAllMocks();
});
