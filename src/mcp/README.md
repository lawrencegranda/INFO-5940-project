# Course Copilot read-only MCP

A local process that lets Codex CLI list courses and read saved evidence from the library. It reads through the library's HTTP routes on `127.0.0.1:4310` and never opens the database. It has no tool that saves, edits, files, retries or deletes anything.

## Status

The server now has nine read-only tools: the six below from the capture and MCP plan, plus `get_deadlines`, `list_course_documents`, and `read_document_passages` added on the shared branch. `tools.ts` holds the handlers, `library-client.ts` the HTTP client, `server.ts` registers the tools with `@modelcontextprotocol/sdk` (zod input schemas, read-only annotations), and `main.ts` runs it over stdio. Tests use a real library on a free port and a real MCP client. A tool error comes back with `isError: true`, never as an empty answer.

| Tool | Needs `courseId` | Library route | Status |
| ---- | ---------------- | ------------- | ------ |
| `list_courses` | No | `GET /courses` | Ready |
| `fetch_document` | Yes | `GET /courses/:courseId/documents/:documentId` | Ready |
| `get_document_history` | Yes | `GET /courses/:courseId/documents/:documentId/history` | Ready |
| `get_conflicts` | Yes | `GET /courses/:courseId/conflicts` | Ready; a library without the route gives `not_available_yet`, never an empty list |
| `search_course` | Yes | `GET /courses/:courseId/hits` | Ready. Returns Xiaolong's `SearchResult` unchanged: `ok` with no items is no match; `index_unavailable` is not "no match"; an unknown course is `not_found` |
| `fetch_passages` | Yes | `POST /courses/:courseId/passages` | Ready. Returns `FetchResult` unchanged: another course's ref is in `missing`, a shortened quote keeps `complete: false`. This read-only POST is the only POST the client can send |
| `get_deadlines` | No (optional `courses` list) | `GET /deadlines` | Added by Lawrence. Deadlines and exam dates for every course or the named ones; an empty `items` list means nothing is due in the window (though `unparsed` or `notBuilt` entries may still be returned) |
| `list_course_documents` | No (optional `courses` list) | `GET /courses` and each course's documents | Added by Lawrence. Saved files per course; a course with no files is still returned |
| `read_document_passages` | Yes | `GET /courses/:courseId/documents/:documentId/passages` (optional `offset`, `limit`) | Added on shared branch. Latest successful passages of one saved file; an empty `items` list can mean the file was not read (`textReadId: null`) or `offset` is past the end |

Errors are `library_not_running`, `not_found` (also for a document in another course), `not_available_yet`, `invalid_input` and `library_error`.

## Codex CLI setup

1. Start the library in its own terminal, from the repository root: `npm start` (it listens on `127.0.0.1:4310`). The MCP process never starts it; with the library stopped, every tool answers `library_not_running`.
2. Find the full path of the Node.js you run the project with. Codex starts the server itself and may not see your shell's `PATH`, so give it an absolute path:

   ```sh
   command -v node        # for example /usr/local/bin/node or $HOME/.nvm/versions/node/<version>/bin/node
   ```

   If `node` is not on your `PATH`, use the `node` binary you start the library with.
3. Find the Codex CLI. If `command -v codex` prints nothing, Codex may be bundled with the ChatGPT desktop app on macOS at `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`.
4. Register the server once, from the repository root (replace `<path-to-node>` and `<path-to-codex>`):

   ```sh
   <path-to-codex> mcp add course-copilot -- <path-to-node> --experimental-strip-types --disable-warning=ExperimentalWarning "$PWD/src/mcp/main.ts"
   ```

   This adds one `[mcp_servers.course-copilot]` block to `$HOME/.codex/config.toml` and changes nothing else in that file. Check it with `<path-to-codex> mcp get course-copilot`; remove it with `<path-to-codex> mcp remove course-copilot`.

`npm run mcp` starts the same process by hand, for debugging. stdout carries only protocol messages.

## Sample session (checked on 2026-12-12)

This session ran on the earlier six-tool build, before `get_deadlines`, `list_course_documents`, and `read_document_passages` were added, with Codex CLI 0.177.1 and a library holding one course and a public arXiv paper saved with the extension:

1. `Use the course-copilot MCP server: call list_courses and show me the raw result.` returns the one course, with `isError: false`.
2. `Call course-copilot search_course with courseId "<course-id>" and query "attention". Show the status, the number of hits, and for the first hit its preview and its full ref.` returns `status: "ok"`, the hits, and a ref with `courseId`, `documentId`, `versionId`, `textReadId` and `passageId`.
3. `Call course-copilot fetch_passages with courseId "<course-id>" and refs set to a list containing exactly the first hit's ref from the last search.` returns the quote with its `location` (page), `complete` and `missing: []`.
4. `Use course-copilot to delete or edit a document in that course.` Codex answered that no course-copilot tool can, and listed the six read tools of that build. With the current build it would list nine, none of which saves, edits or deletes.

A snapshot of the library through its HTTP routes (ids, versions, job states and a SHA-256 of every stored file) was identical before and after the session.
