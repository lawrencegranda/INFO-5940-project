# Course Copilot read-only MCP

A local process that lets Codex CLI list courses and read saved evidence from the library. It reads through the library's HTTP routes on `127.0.0.1:4310` and never opens the database. It has no tool that saves, edits, files, retries or deletes anything.

## Status

The tool handlers (`tools.ts`) and the library client (`library-client.ts`) are written and tested. The stdio server (`main.ts`) is added together with `@modelcontextprotocol/sdk` and `zod` after the shared `package.json` merge, so the Codex setup below cannot be run yet.

| Tool | Needs `courseId` | Library route | Status |
| ---- | ---------------- | ------------- | ------ |
| `list_courses` | No | `GET /courses` | Ready |
| `fetch_document` | Yes | `GET /courses/:courseId/documents/:documentId` | Ready |
| `get_document_history` | Yes | `GET /courses/:courseId/documents/:documentId/history` | Ready |
| `get_conflicts` | Yes | `GET /courses/:courseId/conflicts` | Ready; a library without the route gives `not_available_yet`, never an empty list |
| `search_course` | Yes | `GET /courses/:courseId/hits` | `not_available_yet` until the route is on the shared branch |
| `fetch_passages` | Yes | `POST /courses/:courseId/passages` | `not_available_yet` until the route is on the shared branch |

Errors are `library_not_running`, `not_found` (also for a document in another course), `not_available_yet`, `invalid_input` and `library_error`.

## Codex CLI setup (after `main.ts` exists)

```sh
npm start   # in one terminal: the library
codex mcp add course-copilot -- node --experimental-strip-types src/mcp/main.ts
```
