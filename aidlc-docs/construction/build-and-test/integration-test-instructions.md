# Integration Test Instructions

**Scope:** The library process only. The extension, screens, extraction adapter, model gateway, and coding-assistant connection are not in the tree, so they were not part of this run.

## What was run

`tests/library/server.example.test.ts` starts the library on a free local port and calls it over HTTP. It checks two interactions:

- A save returns before text extraction finishes, and a read for another course returns the same not-found body as a missing file.
- A second listener on the same port fails with the port-taken message.

Those two tests passed inside `npm test` on 2026-12-05. There is no separate integration command.

## Not run

- Chrome saving a page into the library.
- A screen reading the inbox.
- An extraction adapter writing a text read.
- A model call.
- Codex CLI calling the read-only connection.

Those waits are in the code-generation plan. They belong to the shared Build and Test after those branches are merged.
