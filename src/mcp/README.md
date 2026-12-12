# Course Copilot read-only MCP

A local process that lets Codex CLI list courses and read saved evidence from the library. It reads through the library's HTTP routes on `127.0.0.1:4310` and never opens the database. It has no tool that saves, edits, files, retries or deletes anything.

## Status

All six tools are ready. `tools.ts` holds the handlers, `library-client.ts` the HTTP client, `server.ts` registers the tools with `@modelcontextprotocol/sdk` (zod input schemas, read-only annotations), and `main.ts` runs it over stdio. Tests use a real library on a free port and a real MCP client. A tool error comes back with `isError: true`, never as an empty answer.

| Tool | Needs `courseId` | Library route | Status |
| ---- | ---------------- | ------------- | ------ |
| `list_courses` | No | `GET /courses` | Ready |
| `fetch_document` | Yes | `GET /courses/:courseId/documents/:documentId` | Ready |
| `get_document_history` | Yes | `GET /courses/:courseId/documents/:documentId/history` | Ready |
| `get_conflicts` | Yes | `GET /courses/:courseId/conflicts` | Ready; a library without the route gives `not_available_yet`, never an empty list |
| `search_course` | Yes | `GET /courses/:courseId/hits` | Ready. Returns Xiaolong's `SearchResult` unchanged: `ok` with no items is no match; `index_unavailable` is not "no match"; an unknown course is `not_found` |
| `fetch_passages` | Yes | `POST /courses/:courseId/passages` | Ready. Returns `FetchResult` unchanged: another course's ref is in `missing`, a shortened quote keeps `complete: false`. This read-only POST is the only POST the client can send |

Errors are `library_not_running`, `not_found` (also for a document in another course), `not_available_yet`, `invalid_input` and `library_error`.

## Codex CLI setup

Run these from the repository root.

```sh
npm start   # in one terminal: the library on 127.0.0.1:4310
codex mcp add course-copilot -- node --experimental-strip-types --disable-warning=ExperimentalWarning "$PWD/src/mcp/main.ts"
```

`npm run mcp` starts the same process by hand. It does not start the library; with the library stopped, every tool answers `library_not_running`.

A sample session: ask Codex to list the courses, search one course for a word, then fetch the passages for the hits it found.
