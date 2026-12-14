// Read-only HTTP client for the local library (C-12, plan decision 1). It
// never opens SQLite and never sends a write route. It sends GET, plus one
// read-only POST: /courses/:courseId/passages, which takes the refs to read in
// its body and changes nothing (plan Step 6). No other path can be POSTed.

export const DEFAULT_LIBRARY_URL = 'http://127.0.0.1:4310';

export type ToolError = 'library_not_running' | 'not_found' | 'not_available_yet' | 'invalid_input' | 'library_error';
export type ToolResult<T> = { ok: true; value: T } | { ok: false; error: ToolError; message: string };

export type LibraryResponse = { status: number; body: unknown };

export type LibraryClient = {
  get(path: string): Promise<LibraryResponse>;
  readPassages(courseId: string, refs: unknown[]): Promise<LibraryResponse>;
};

const READ_ONLY_POST = /^\/courses\/[^/]+\/passages$/;

export function libraryNotRunning(): ToolResult<never> {
  return { ok: false, error: 'library_not_running', message: 'The library is not running. Start it with npm start; this process does not start it.' };
}

export class LibraryUnreachable extends Error {}

export function createLibraryClient(options: { baseUrl?: string; send?: typeof fetch; timeoutMs?: number } = {}): LibraryClient {
  const base = new URL(options.baseUrl ?? DEFAULT_LIBRARY_URL);
  // Rule 9: the process talks only to 127.0.0.1. There is no hosted MCP.
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1') throw new Error('The library address must be http://127.0.0.1');
  const send = options.send ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  async function call(path: string, init: { method: 'GET' } | { method: 'POST'; body: string }): Promise<LibraryResponse> {
    if (!path.startsWith('/')) throw new Error('Library paths start with /');
    if (init.method === 'POST' && !READ_ONLY_POST.test(path)) throw new Error('Only the passages read may be posted');
    let response: Response;
    try {
      response = await send(new URL(path, base).href, {
        ...init,
        ...(init.method === 'POST' ? { headers: { 'content-type': 'application/json' } } : {}),
        redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new LibraryUnreachable((error as Error)?.message ?? 'unreachable');
    }
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: response.status, body };
  }
  return {
    get: (path) => call(path, { method: 'GET' }),
    readPassages: (courseId, refs) =>
      call(`/courses/${encodeURIComponent(courseId)}/passages`, { method: 'POST', body: JSON.stringify({ refs }) }),
  };
}
