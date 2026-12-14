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

## Deadline read, 2026-12-12

`tests/library/deadlines.example.test.ts` starts the library on a free port and calls `GET /deadlines`. The cases are: today and yesterday, `include_past` with and without an end, a past start, both bounds, a reversed window, an unparsed value, an exam place, every course, one course, a course with no deadlines, a library with no courses, an unknown course, and a bad query. Those nine tests passed inside the 690-pass run. Safi's deadlines MCP tool and Xiaolong's keyword fallback are not in this run.

## Ask buddy (Mochi), 2026-12-13

The three Mochi cases in `tests/ui/ask.example.test.tsx` start the test library (`tests/ui/ask-library.ts`, fake model) in its own process and drive the page through the frame: the waiting card shows Mochi and one announced status; the held answer shows Mochi holding it with the hop, and no hop after leaving for the inbox and coming back; model off shows Mochi napping with the passages; an error and "nothing matches" show no Mochi. The built page was also opened against the same test library at 1024 px light and dark and at 375 px, including the switch to the wheel after 30 s. Not run: reduced motion in a browser, and an answer from the real local model.
