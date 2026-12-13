// The read-only MCP tools (C-12, US-22). list_courses and get_deadlines do not
// need a courseId. Every other tool does (rule 7), and a document in another
// course gets the same not_found as a missing one (rule 22). No tool saves,
// edits, files, retries or deletes anything (rule 6).
//
// src/mcp/main.ts registers these handlers with the MCP SDK.

import { LibraryUnreachable, libraryNotRunning, type LibraryClient, type ToolResult } from './library-client.ts';

export const TOOL_NAMES = ['list_courses', 'search_course', 'fetch_document', 'fetch_passages', 'get_document_history', 'get_conflicts', 'get_deadlines', 'list_course_documents', 'read_document_passages'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  list_courses: 'List the courses in the local library. This tool does not need a courseId.',
  get_deadlines: 'Read deadlines and exam dates across every course, or the courses named in courses. includePast defaults to false and applies only when start is absent. A value that is not one date is returned in unparsed, not dropped. An empty items list means nothing is due in the window, not that the route is missing.',
  list_course_documents: 'List saved files for every course, or the courses named in courses. Same course argument as get_deadlines: omit it for every course, or pass one or more ids. Each course is returned even when it has no files. An empty documents list means that course has no files, not that the route is missing.',
  search_course: 'Keyword search inside one course (at most 50 hits). Each hit has a ref to pass to fetch_passages and a short preview. status "ok" with no items means no match; status "index_unavailable" means the search index could not be read, not that nothing matched.',
  fetch_document: 'Read one saved document in a course: its metadata, current version and read status.',
  fetch_passages: 'Fetch the exact quoted passages for refs returned by search_course, in the same course (at most 50 refs). A ref that is not in this course comes back in missing. complete: false means the quote was shortened.',
  get_document_history: 'List the saved versions of one document in a course, with the current one marked.',
  get_conflicts: "Read a course's claims that apply and the claims that stay in conflict. An empty result with notBuilt documents means not checked yet, not no conflicts.",
  read_document_passages: 'Read the latest successful passages of one saved file. Each passage has a ref that fetch_passages accepts. An empty items list means the file was not read, not that the route is missing.',
};

// Xiaolong's limit (section 4.2), copied rather than imported so this process
// never loads library code.
export const SEARCH_MAX_LIMIT = 50;

const encode = encodeURIComponent;

type SearchResult = { status: 'ok' | 'index_unavailable'; mode: string; items: unknown[] };
type FetchResult = { items: unknown[]; missing: unknown[] };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isSearchResult = (body: unknown): body is SearchResult =>
  isRecord(body) && (body.status === 'ok' || body.status === 'index_unavailable') && Array.isArray(body.items);
const isFetchResult = (body: unknown): body is FetchResult =>
  isRecord(body) && Array.isArray(body.items) && Array.isArray(body.missing);
const notFound = (what: string): ToolResult<never> => ({ ok: false, error: 'not_found', message: `No ${what} with that id in this course.` });
const invalid = (message: string): ToolResult<never> => ({ ok: false, error: 'invalid_input', message });

// null means every course. An empty list also means every course, matching
// get_deadlines. A bad list is invalid_input.
function courseIds(value: unknown): string[] | null | ToolResult<never> {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || id.trim() === '')) {
    return invalid('courses must be a list of course ids.');
  }
  return value.length === 0 ? null : [...new Set(value)];
}

function text(value: unknown, name: string): string | ToolResult<never> {
  return typeof value === 'string' && value.trim() !== '' ? value : invalid(`${name} must be a non-empty string.`);
}

function libraryError(status: number, body: unknown): ToolResult<never> {
  const detail = typeof body === 'object' && body && 'error' in body ? String((body as { error: unknown }).error) : `HTTP ${status}`;
  return { ok: false, error: 'library_error', message: `The library could not answer: ${detail}` };
}

async function guarded<T>(run: () => Promise<ToolResult<T>>): Promise<ToolResult<T>> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof LibraryUnreachable) return libraryNotRunning();
    throw error;
  }
}

// A course read: 200 { found: true, value } or 404 { found: false }.
async function courseRead(client: LibraryClient, path: string, what: string): Promise<ToolResult<unknown>> {
  const { status, body } = await client.get(path);
  if (status === 200 && (body as { found?: unknown })?.found === true) return { ok: true, value: (body as { value: unknown }).value };
  if (status === 404) return notFound(what);
  return libraryError(status, body);
}

async function courseExists(client: LibraryClient, courseId: string): Promise<boolean | ToolResult<never>> {
  const { status, body } = await client.get('/courses');
  if (status !== 200 || !Array.isArray(body)) return libraryError(status, body);
  return body.some((course) => (course as { id?: unknown })?.id === courseId);
}

export type ToolArgs = {
  list_courses: Record<string, never>;
  search_course: { courseId: unknown; query: unknown; limit?: unknown };
  fetch_document: { courseId: unknown; documentId: unknown };
  fetch_passages: { courseId: unknown; refs: unknown };
  get_document_history: { courseId: unknown; documentId: unknown };
  get_conflicts: { courseId: unknown };
  get_deadlines: { courses?: unknown; start?: unknown; end?: unknown; includePast?: unknown };
  list_course_documents: { courses?: unknown };
  read_document_passages: { courseId: unknown; documentId: unknown; offset?: unknown; limit?: unknown };
};

export function createTools(client: LibraryClient): { [K in ToolName]: (args: ToolArgs[K]) => Promise<ToolResult<unknown>> } {
  const documentRead = (suffix: string) => (args: { courseId: unknown; documentId: unknown }) => guarded(async () => {
    const courseId = text(args.courseId, 'courseId');
    if (typeof courseId !== 'string') return courseId;
    const documentId = text(args.documentId, 'documentId');
    if (typeof documentId !== 'string') return documentId;
    return courseRead(client, `/courses/${encode(courseId)}/documents/${encode(documentId)}${suffix}`, 'document');
  });

  return {
    list_courses: () => guarded(async () => {
      const { status, body } = await client.get('/courses');
      if (status !== 200 || !Array.isArray(body)) return libraryError(status, body);
      return { ok: true, value: body };
    }),

    fetch_document: documentRead(''),
    read_document_passages: (args) => guarded(async () => {
      const courseId = text(args.courseId, 'courseId');
      if (typeof courseId !== 'string') return courseId;
      const documentId = text(args.documentId, 'documentId');
      if (typeof documentId !== 'string') return documentId;
      const params = new URLSearchParams();
      if (args.offset !== undefined) {
        if (typeof args.offset !== 'number' || !Number.isSafeInteger(args.offset) || args.offset < 0) {
          return invalid('offset must be a non-negative integer.');
        }
        params.set('offset', String(args.offset));
      }
      if (args.limit !== undefined) {
        if (typeof args.limit !== 'number' || !Number.isSafeInteger(args.limit) || args.limit < 1 || args.limit > 50) {
          return invalid('limit must be an integer between 1 and 50.');
        }
        params.set('limit', String(args.limit));
      }
      const query = params.toString();
      return courseRead(
        client,
        `/courses/${encode(courseId)}/documents/${encode(documentId)}/passages${query ? `?${query}` : ''}`,
        'document',
      );
    }),
    // Issue 29. One GET /courses/:courseId/documents per course. Omit courses,
    // or pass an empty list, for every course. A course with no files is still
    // returned. A 404 for a course that exists means the route is missing.
    list_course_documents: (args) => guarded(async () => {
      const requested = courseIds(args.courses);
      if (requested !== null && !Array.isArray(requested)) return requested;
      const listed = await client.get('/courses');
      if (listed.status !== 200 || !Array.isArray(listed.body)) return libraryError(listed.status, listed.body);
      const known = listed.body.flatMap((course) => {
        const id = (course as { id?: unknown }).id;
        return typeof id === 'string' ? [id] : [];
      });
      const ids = requested === null ? known : requested;
      if (requested && ids.some((id) => !known.includes(id))) return notFound('course');
      const courses: Array<{ courseId: string; documents: unknown }> = [];
      for (const id of ids) {
        const read = await courseRead(client, `/courses/${encode(id)}/documents`, 'course');
        if (!read.ok) {
          return read.error === 'not_found'
            ? { ok: false, error: 'not_available_yet', message: 'Not available yet: this library has no documents route.' }
            : read;
        }
        courses.push({ courseId: id, documents: read.value });
      }
      return { ok: true, value: { courses } };
    }),
    get_document_history: documentRead('/history'),

    // Step 7. GET /courses/:courseId/conflicts answers 404 { found: false }
    // both for an unknown course and, on a library without the route, for an
    // unknown path. The course list tells them apart, so a missing route is
    // reported as not available and never as "no conflicts".
    get_conflicts: (args) => guarded(async () => {
      const courseId = text(args.courseId, 'courseId');
      if (typeof courseId !== 'string') return courseId;
      const read = await courseRead(client, `/courses/${encode(courseId)}/conflicts`, 'course');
      if (read.ok || read.error !== 'not_found') return read;
      const exists = await courseExists(client, courseId);
      if (typeof exists !== 'boolean') return exists;
      return exists
        ? { ok: false, error: 'not_available_yet', message: 'Not available yet: this library has no conflicts route.' }
        : notFound('course');
    }),

    // Step 6. Both return Xiaolong's SearchResult and FetchResult unchanged
    // (rule 8: the library keeps its own limits). A course the library does
    // not have is not_found, so an unknown course never looks like "no match".
    search_course: (args) => guarded(async () => {
      const courseId = text(args.courseId, 'courseId');
      if (typeof courseId !== 'string') return courseId;
      const query = text(args.query, 'query');
      if (typeof query !== 'string') return query;
      if (args.limit !== undefined && !(Number.isInteger(args.limit) && (args.limit as number) >= 1 && (args.limit as number) <= SEARCH_MAX_LIMIT)) {
        return invalid(`limit must be a whole number from 1 to ${SEARCH_MAX_LIMIT}.`);
      }
      const params = new URLSearchParams({ q: query });
      if (args.limit !== undefined) params.set('limit', String(args.limit));
      const { status, body } = await client.get(`/courses/${encode(courseId)}/hits?${params}`);
      if (status !== 200 || !isSearchResult(body)) return libraryError(status, body);
      if (body.items.length === 0) {
        const exists = await courseExists(client, courseId);
        if (typeof exists !== 'boolean') return exists;
        if (!exists) return notFound('course');
      }
      return { ok: true, value: body };
    }),
    // Issue 29. GET /deadlines. No course list means every course. A 404 with
    // no course list, or with courses that all exist, means the route is
    // missing. A 404 for a course the library does not have is not_found.
    get_deadlines: (args) => guarded(async () => {
      const params = new URLSearchParams();
      const requested = courseIds(args.courses);
      if (requested !== null && !Array.isArray(requested)) return requested;
      for (const id of requested ?? []) params.append('course', id);
      if (args.start !== undefined) {
        if (typeof args.start !== 'string') return invalid('start must be a YYYY-MM-DD day.');
        params.set('start', args.start);
      }
      if (args.end !== undefined) {
        if (typeof args.end !== 'string') return invalid('end must be a YYYY-MM-DD day.');
        params.set('end', args.end);
      }
      if (args.includePast !== undefined) {
        if (typeof args.includePast !== 'boolean') return invalid('includePast must be true or false.');
        params.set('include_past', String(args.includePast));
      }
      const { status, body } = await client.get(`/deadlines${params.size ? `?${params}` : ''}`);
      if (status === 200 && isRecord(body) && body.found === true) return { ok: true, value: body.value };
      if (status === 400 && isRecord(body) && typeof body.error === 'string') return invalid(body.error);
      if (status === 404 && isRecord(body) && body.found === false) {
        if (!requested || requested.length === 0) {
          return { ok: false, error: 'not_available_yet', message: 'Not available yet: this library has no deadlines route.' };
        }
        const listed = await client.get('/courses');
        if (listed.status !== 200 || !Array.isArray(listed.body)) return libraryError(listed.status, listed.body);
        const known = new Set(listed.body.map((course) => (course as { id?: unknown }).id));
        return requested.every((id) => known.has(id))
          ? { ok: false, error: 'not_available_yet', message: 'Not available yet: this library has no deadlines route.' }
          : notFound('course');
      }
      return libraryError(status, body);
    }),
    fetch_passages: (args) => guarded(async () => {
      const courseId = text(args.courseId, 'courseId');
      if (typeof courseId !== 'string') return courseId;
      if (!Array.isArray(args.refs) || args.refs.length === 0 || args.refs.some((ref) => typeof ref !== 'object' || ref === null)) {
        return invalid('refs must be a non-empty list of evidence refs from search_course.');
      }
      const { status, body } = await client.readPassages(courseId, args.refs);
      if (status !== 200 || !isFetchResult(body)) return libraryError(status, body);
      if (body.items.length === 0) {
        const exists = await courseExists(client, courseId);
        if (typeof exists !== 'boolean') return exists;
        if (!exists) return notFound('course');
      }
      return { ok: true, value: body };
    }),
  };
}
