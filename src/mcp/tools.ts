// The six read-only MCP tools (C-12, US-22). Every tool except list_courses
// needs a courseId (rule 7), and a document in another course gets the same
// not_found as a missing one (rule 22). No tool saves, edits, files, retries or
// deletes anything (rule 6).
//
// The MCP SDK registration and zod input schemas (src/mcp/main.ts) wait for the
// shared package.json merge; these handlers are what that registration calls.

import { LibraryUnreachable, libraryNotRunning, type LibraryClient, type ToolResult } from './library-client.ts';

export const TOOL_NAMES = ['list_courses', 'search_course', 'fetch_document', 'fetch_passages', 'get_document_history', 'get_conflicts'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  list_courses: 'List the courses in the local library. The only tool that does not need a courseId.',
  search_course: 'Keyword search inside one course. Returns hits with evidence refs to pass to fetch_passages.',
  fetch_document: 'Read one saved document in a course: its metadata, current version and read status.',
  fetch_passages: 'Fetch the quoted passages for evidence refs returned by search_course, in the same course.',
  get_document_history: 'List the saved versions of one document in a course, with the current one marked.',
  get_conflicts: "Read a course's claims that apply and the claims that stay in conflict. An empty result with notBuilt documents means not checked yet, not no conflicts.",
};

const encode = encodeURIComponent;
const notFound = (what: string): ToolResult<never> => ({ ok: false, error: 'not_found', message: `No ${what} with that id in this course.` });
const invalid = (message: string): ToolResult<never> => ({ ok: false, error: 'invalid_input', message });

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

    // Step 6 waits for searchCourse/fetchPassages (Xiaolong) and the
    // GET /courses/:courseId/hits and POST /courses/:courseId/passages routes
    // (Iris). Until then these say so instead of returning an empty result.
    search_course: (args) => guarded(async () => {
      const courseId = text(args.courseId, 'courseId');
      if (typeof courseId !== 'string') return courseId;
      return { ok: false, error: 'not_available_yet', message: 'Not available yet: course search waits for the library search route.' };
    }),
    fetch_passages: (args) => guarded(async () => {
      const courseId = text(args.courseId, 'courseId');
      if (typeof courseId !== 'string') return courseId;
      return { ok: false, error: 'not_available_yet', message: 'Not available yet: passage fetch waits for the library passages route.' };
    }),
  };
}
