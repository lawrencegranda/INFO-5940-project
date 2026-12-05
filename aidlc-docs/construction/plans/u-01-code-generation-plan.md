# U-01 Code Generation Plan

**Stage:** Construction / Code Generation, Part 1
**Unit:** U-01 Local Course Copilot
**Status:** Awaiting approval. No application source is written by this plan until the team approves it.
**Branch:** `construction/01-functional-design`

This plan is the source of truth for the next generation pass. It builds the save, version, extraction handoff, retry, and course-reading slice that Functional Design, NFR Design, and Infrastructure Design approved. It does not build the Chrome extension, the library screens, text-extraction adapters, Ollama calls, Ask, or the coding-assistant connection.

## Where the code goes

Application code stays at the repository root, outside `aidlc-docs/`.

| Path                                 | Purpose                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `src/library/domain.ts`              | Course, source place, document, version, text read, passage, capture log, unfiled item, and course reference. |
| `src/library/rules.ts`               | Identity, version, retry, and same-document decisions.                                                        |
| `src/library/store.ts`               | SQLite and original files under `data/`.                                                                      |
| `src/library/course-gate.ts`         | Course listing is open. Every other read checks the filed course.                                             |
| `src/library/jobs.ts`                | Background jobs after a durable save. Two tries, then a visible failure.                                      |
| `src/library/server.ts`              | Loopback HTTP on `127.0.0.1` port 4310, using Node's HTTP module.                                             |
| `src/library/main.ts`                | Starts the library and creates `data/` when needed.                                                           |
| `tests/library/`                     | Example tests and separate property tests.                                                                    |
| `aidlc-docs/construction/u-01/code/` | Markdown summary only.                                                                                        |

`package.json` and `tsconfig.json` stay at the repository root. The library uses Node's built-in SQLite. This pass does not add Express. `data/` stays gitignored. Deleting `data/` resets the library.

## Stories this pass covers

| Story                                    | What this pass builds                                                                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| US-08 Separate courses                   | The course gate. An unfiled file and another course's file are not returned.                                                      |
| US-12 Inspect source and capture details | Stored address, first-saved date, and last-confirmed date.                                                                        |
| US-13 Recapture with history             | Same bytes stay one version. Changed bytes add a version and keep the older bytes.                                                |
| US-01, US-02, US-03                      | The library side of a save: accept bytes, store them, and record a missing capture. The extension and the screens are later work. |

US-04 through US-07, US-09 through US-11, and US-14 through US-26 stay with the later module work below. This pass does not mark them done.

## Model check

No file in this plan calls Ollama or any other model. Same-document comparison treats a missing semantic score as missing. Files that call a model wait until that model is installed, and they belong to the later module work.

## Generation steps

- [ ] **Step 1. Project setup.** Add a TypeScript config and a `start` script at the repository root. Create `src/library/` and `tests/library/`.
- [ ] **Step 2. Domain types.** Write `src/library/domain.ts` from the approved domain entities.
- [ ] **Step 3. Business rules and example tests.** Write `src/library/rules.ts` and example tests for the save, version, retry, and same-document rules.
- [ ] **Step 4. Property tests for the pure rules.** Write `tests/library/rules.property.test.ts` with fast-check. Generators draw bytes, cleaned addresses, course ids, and text-read outcomes. Cover one version when the bytes repeat, older bytes kept when the file changes, search following the latest successful text read, the course boundary, and both similarity thresholds. Log the fast-check seed. Keep these tests in a file separate from the example tests.
- [ ] **Step 5. Store.** Write `src/library/store.ts`. On startup it creates `data/library.sqlite` and `data/originals/`. Identical bytes stay one version. Changed bytes add a version. Example tests cover a failed save that stores nothing.
- [ ] **Step 6. Byte round-trip property.** Write `tests/library/store.property.test.ts`. Random bytes stored and opened again come back unchanged. Log the seed.
- [ ] **Step 7. Course gate.** Write `src/library/course-gate.ts` and example tests. Course listing needs no course. Search, history, and the original file do.
- [ ] **Step 8. Jobs and the extraction handoff.** Write `src/library/jobs.ts`. A job starts after the save has returned. It tries twice, then records the failure. The student can retry it. The handoff is an interface. This step does not parse a PDF and does not call a model.
- [ ] **Step 9. Loopback API.** Write `src/library/server.ts` and `src/library/main.ts`. Bind `127.0.0.1` port 4310. If the port is taken, exit and say so. Routes cover a save, the unfiled inbox, course listing, a course-scoped read, job status, and retry.
- [ ] **Step 10. API example tests.** Start the server on a test port and check the routes, including a read that must return nothing for another course.
- [ ] **Step 11. Code summary.** Write `aidlc-docs/construction/u-01/code/code-summary.md` with the paths above and the rules each file carries.
- [ ] **Step 12. Run note.** Add a short library-slice section to `README.md` with the start command and `npm test`. Leave the existing milestone sections in place.

## After this pass

These parts are not steps in this plan. They start after this slice is in the tree, on the owners' branches. One driver still updates `audit.md` and `aidlc-state.md`.

| Owner    | Module                                                 | Starts from                                                                                  |
| -------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Safi     | Capture, and the read-only coding-assistant connection | The save route and the course-scoped read routes.                                            |
| Iris     | Library screens                                        | The inbox, job status, and course read routes.                                               |
| Chloe    | Text extraction, filing, and summaries                 | The extraction handoff.                                                                      |
| Xiaolong | Model gateway and search                               | The word index and the semantic-score port. A model call waits until the model is installed. |
| Lawrence | API, workflow, and the evidence store                  | This plan.                                                                                   |

Build and Test is shared. Operations is not part of this plan.

## Checklist for this review

- The file list matches the approved save, version, and course-reading design.
- Application code is planned at the repository root.
- No generated file calls a model.
- README setup trial, the video, and the peer evaluation belong to later reviews.
