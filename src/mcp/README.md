# Course Copilot read-only MCP

A local process that lets Codex CLI list courses and read saved evidence from the library. It reads through the library's HTTP routes on `127.0.0.1:4310` and never opens the database. It has no tool that saves, edits, files, retries or deletes anything.

## Status

All six tool handlers (`tools.ts`) and the library client (`library-client.ts`) are written and tested against a real library. The stdio server (`main.ts`) still needs `@modelcontextprotocol/sdk` and `zod` added to `package.json`, so the Codex setup below cannot be run yet.

| Tool | Needs `courseId` | Library route | Status |
| ---- | ---------------- | ------------- | ------ |
| `list_courses` | No | `GET /courses` | Ready |
| `fetch_document` | Yes | `GET /courses/:courseId/documents/:documentId` | Ready |
| `get_document_history` | Yes | `GET /courses/:courseId/documents/:documentId/history` | Ready |
| `get_conflicts` | Yes | `GET /courses/:courseId/conflicts` | Ready; a library without the route gives `not_available_yet`, never an empty list |
| `search_course` | Yes | `GET /courses/:courseId/hits` | Ready. Returns Xiaolong's `SearchResult` unchanged: `ok` with no items is no match; `index_unavailable` is not "no match"; an unknown course is `not_found` |
| `fetch_passages` | Yes | `POST /courses/:courseId/passages` | Ready. Returns `FetchResult` unchanged: another course's ref is in `missing`, a shortened quote keeps `complete: false`. This read-only POST is the only POST the client can send |

Errors are `library_not_running`, `not_found` (also for a document in another course), `not_available_yet`, `invalid_input` and `library_error`.

## Codex CLI setup (after `main.ts` exists)

```sh
npm start   # in one terminal: the library
codex mcp add course-copilot -- node --experimental-strip-types src/mcp/main.ts
```
