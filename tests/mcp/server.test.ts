import { spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createCourseGate } from '../../src/library/course-gate.ts';
import { createJobRunner, type TextExtractor } from '../../src/library/jobs.ts';
import { startLibraryServer } from '../../src/library/server.ts';
import { createLibraryClient } from '../../src/mcp/library-client.ts';
import { createMcpServer } from '../../src/mcp/server.ts';
import { createTools, TOOL_NAMES } from '../../src/mcp/tools.ts';
import { tempStore } from '../library/helpers.ts';

// Plan Step 5: the SDK server over a real MCP client, with a real library on a
// free port. Synthetic courses and text only.

const mine = { id: 'synthetic-101', title: 'Synthetic 101' };

let library: { port: number; close(): Promise<void> };
let fixture: ReturnType<typeof tempStore>;
let client: Client;

beforeEach(async () => {
  fixture = tempStore();
  const extractor: TextExtractor = { async read() { return { status: 'success', text: 'x', reason: null }; } };
  library = await startLibraryServer({ store: fixture.store, gate: createCourseGate(fixture.store), jobs: createJobRunner(fixture.store, extractor) }, 0);
  const saved = fixture.store.save({ place: { kind: 'web', address: 'https://lms.example.edu/c/1/exam' }, bytes: new TextEncoder().encode('exam page'), course: mine, failureReason: null, day: '2026-12-11' });
  if (!saved.stored) throw new Error('fixture save failed');
  const text = 'The synthetic final exam is in Room 101.';
  fixture.store.recordExtraction(saved.versionId, { status: 'success', text, passages: [{ text, location: { kind: 'page', page: 1 } }], reason: null }, '2026-12-11');
  fixture.store.refreshWordIndex(saved.documentId);

  const server = createMcpServer(createTools(createLibraryClient({ baseUrl: `http://127.0.0.1:${library.port}` })));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});
afterEach(async () => {
  await client.close();
  await library.close();
  fixture.cleanup();
});

function json(result: Awaited<ReturnType<Client['callTool']>>) {
  return JSON.parse((result.content as Array<{ text: string }>)[0].text);
}

it('lists exactly the read-only tools, all marked read-only', async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
  for (const tool of tools) {
    expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    expect(tool.description, tool.name).toBeTruthy();
  }
  const needsCourse = tools.filter((t) => (t.inputSchema.required ?? []).includes('courseId')).map((t) => t.name).sort();
  expect(needsCourse).toEqual(TOOL_NAMES.filter((n) => n !== 'list_courses' && n !== 'get_deadlines' && n !== 'list_course_documents').sort());
});

it('search then fetch through the protocol returns the same passage', async () => {
  expect(json(await client.callTool({ name: 'list_courses', arguments: {} }))).toEqual([mine]);
  const found = await client.callTool({ name: 'search_course', arguments: { courseId: mine.id, query: 'exam' } });
  expect(found.isError).toBe(false);
  const hits = json(found);
  expect(hits.status).toBe('ok');
  const fetched = await client.callTool({ name: 'fetch_passages', arguments: { courseId: mine.id, refs: [hits.items[0].ref] } });
  expect(json(fetched).items[0].quote).toBe('The synthetic final exam is in Room 101.');
});

it('a tool error is marked isError, never an empty answer', async () => {
  const missing = await client.callTool({ name: 'fetch_document', arguments: { courseId: mine.id, documentId: 'no-such-document' } });
  expect(missing.isError).toBe(true);
  expect(json(missing)).toMatchObject({ error: 'not_found' });
  const unknown = await client.callTool({ name: 'search_course', arguments: { courseId: 'no-such-course', query: 'exam' } });
  expect(unknown.isError).toBe(true);
  const bad = await client.callTool({ name: 'search_course', arguments: { courseId: mine.id, query: 'exam', limit: 500 } });
  expect(bad.isError).toBe(true);
});

it('read_document_passages paginates with offset and limit and rejects a document outside the course', async () => {
  const other = { id: 'other-202', title: 'Other 202' };
  const mineMulti = fixture.store.save({
    place: { kind: 'web', address: 'https://lms.example.edu/c/1/syllabus' },
    bytes: new TextEncoder().encode('syllabus pages'),
    course: mine,
    failureReason: null,
    day: '2026-12-12',
  });
  const otherDoc = fixture.store.save({
    place: { kind: 'web', address: 'https://lms.example.edu/c/2/syllabus' },
    bytes: new TextEncoder().encode('other syllabus'),
    course: other,
    failureReason: null,
    day: '2026-12-12',
  });
  if (!mineMulti.stored || !otherDoc.stored) throw new Error('expected fixture saves');
  fixture.store.recordExtraction(
    mineMulti.versionId,
    {
      status: 'success',
      text: 'P1 P2 P3 P4 P5',
      passages: [1, 2, 3, 4, 5].map((page) => ({ text: `Page ${page}`, location: { kind: 'page' as const, page } })),
      reason: null,
    },
    '2026-12-12',
  );
  fixture.store.recordExtraction(
    otherDoc.versionId,
    { status: 'success', text: 'Other secret', passages: [{ text: 'Other secret', location: { kind: 'page', page: 1 } }], reason: null },
    '2026-12-12',
  );

  const page1 = json(await client.callTool({ name: 'read_document_passages', arguments: { courseId: mine.id, documentId: mineMulti.documentId, offset: 0, limit: 2 } }));
  expect(page1.totalPassages).toBe(5);
  expect(page1.offset).toBe(0);
  expect(page1.nextOffset).toBe(2);
  expect(page1.items.map((item: { quote: string }) => item.quote)).toEqual(['Page 1', 'Page 2']);

  const page2 = json(await client.callTool({ name: 'read_document_passages', arguments: { courseId: mine.id, documentId: mineMulti.documentId, offset: page1.nextOffset, limit: 2 } }));
  expect(page2.offset).toBe(2);
  expect(page2.nextOffset).toBe(4);
  expect(page2.items.map((item: { quote: string }) => item.quote)).toEqual(['Page 3', 'Page 4']);

  const page3 = json(await client.callTool({ name: 'read_document_passages', arguments: { courseId: mine.id, documentId: mineMulti.documentId, offset: page2.nextOffset, limit: 2 } }));
  expect(page3.offset).toBe(4);
  expect(page3.nextOffset).toBeNull();
  expect(page3.items.map((item: { quote: string }) => item.quote)).toEqual(['Page 5']);

  const wrongCourse = await client.callTool({ name: 'read_document_passages', arguments: { courseId: mine.id, documentId: otherDoc.documentId } });
  expect(wrongCourse.isError).toBe(true);
  expect(json(wrongCourse)).toMatchObject({ error: 'not_found' });
});

it('main.ts starts over stdio and answers a tools/list without a library running', async () => {
  const child = spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'src/mcp/main.ts'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  try {
    await expect.poll(() => out.split('\n').some((line) => line.includes('"id":2')), { timeout: 10_000 }).toBe(true);
    const list = JSON.parse(out.split('\n').find((line) => line.includes('"id":2'))!);
    expect(list.result.tools).toHaveLength(9);
    // stdout carries only protocol messages.
    for (const line of out.split('\n').filter(Boolean)) expect(JSON.parse(line).jsonrpc).toBe('2.0');
  } finally {
    child.kill();
  }
});
