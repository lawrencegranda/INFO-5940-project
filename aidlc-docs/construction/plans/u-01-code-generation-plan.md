# U-01 Code Generation Plan

**Stage:** Construction / Code Generation, Part 1
**Unit:** U-01 Local Course Copilot
**Status:** Approved by the team on 2026-12-05. Application source is not written yet. No pull request to `main` is open.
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

This pass does not mark the other stories done. US-10, correcting metadata, and US-26, Ask, belong to Lawrence's modules. They are not in the twelve steps, and they are not in Safi's, Iris's, Chloe's, or Xiaolong's plans. US-23 and US-25 are also primary to Lawrence's API module and have that same gap. Those four stories go in Lawrence's later plan. The other stories go in the plans named below.

## Model check

No file in this plan calls Ollama or any other model. Same-document comparison treats a missing semantic score as missing. Files that call a model wait until that model is installed, and they belong to the later module work.

## Generation steps

- [x] **Step 1. Project setup.** Add a TypeScript config and a `start` script at the repository root. Create `src/library/` and `tests/library/`.
- [x] **Step 2. Domain types.** Write `src/library/domain.ts` from the approved domain entities.
- [x] **Step 3. Business rules and example tests.** Write `src/library/rules.ts` and example tests for the save, version, retry, and same-document rules.
- [x] **Step 4. Property tests for the pure rules.** Write `tests/library/rules.property.test.ts` with fast-check. Generators draw bytes, cleaned addresses, course ids, and text-read outcomes. Cover one version when the bytes repeat, older bytes kept when the file changes, search following the latest successful text read, the course boundary, and both similarity thresholds. Log the fast-check seed. Keep these tests in a file separate from the example tests.
- [x] **Step 5. Store.** Write `src/library/store.ts`. On startup it creates `data/library.sqlite` and `data/originals/`. Identical bytes stay one version. Changed bytes add a version. Example tests cover a failed save that stores nothing.
- [x] **Step 6. Byte round-trip property.** Write `tests/library/store.property.test.ts`. Random bytes stored and opened again come back unchanged. Log the seed.
- [x] **Step 7. Course gate.** Write `src/library/course-gate.ts` and example tests. Course listing needs no course. Search, history, and the original file do.
- [x] **Step 8. Jobs and the extraction handoff.** Write `src/library/jobs.ts`. A job starts after the save has returned. It tries twice, then records the failure. The student can retry it. The handoff is an interface. This step does not parse a PDF and does not call a model.
- [x] **Step 9. Loopback API.** Write `src/library/server.ts` and `src/library/main.ts`. Bind `127.0.0.1` port 4310. If the port is taken, exit and say so. Routes cover a save, the unfiled inbox, course listing, a course-scoped read, job status, and retry.
- [x] **Step 10. API example tests.** Start the server on a test port and check the routes, including a read that must return nothing for another course.
- [x] **Step 11. Code summary.** Write `aidlc-docs/construction/u-01/code/code-summary.md` with the paths above and the rules each file carries.
- [x] **Step 12. Run note.** Add a short library-slice section to `README.md` with the start command and `npm test`. Leave the existing milestone sections in place.

## After this pass

These parts are not steps in this plan. They start after this slice is in the tree, on the owners' branches. One driver still updates `audit.md` and `aidlc-state.md`.

U-01 is one unit. The stages already approved stay. A later module adds its own part to the section below. It does not start a second Inception, a second functional design, a second NFR design, or a second laptop map.

| What is being added                                                                                          | Where it is added                                                                               | Who adds it                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A business rule that is not already in the approved save design or the Inception application design          | `aidlc-docs/construction/u-01/functional-design/`                                               | The module owner, before their code plan                                                                                                                                 |
| A new quality constraint, such as an extension permission                                                    | `aidlc-docs/construction/u-01/nfr-requirements/` and `aidlc-docs/construction/u-01/nfr-design/` | The module owner, before their code plan                                                                                                                                 |
| A new machine or service                                                                                     | `aidlc-docs/construction/u-01/infrastructure-design/`                                           | The module owner. The current laptop map stays for work that uses `data/` and port 4310                                                                                  |
| The files and stories for capture and the read-only assistant connection                                     | A new plan, `aidlc-docs/construction/plans/u-01-capture-mcp-code-generation-plan.md`            | Safi, approved before that code is written                                                                                                                               |
| The files and stories for the library screens                                                                | A new plan, `aidlc-docs/construction/plans/u-01-library-screens-code-generation-plan.md`        | Iris, approved before that code is written                                                                                                                               |
| The files and stories for text extraction, filing, and summaries                                             | A new plan, `aidlc-docs/construction/plans/u-01-extraction-code-generation-plan.md`             | Chloe, approved before that code is written. Summaries also wait for the model gateway                                                                                   |
| The files and stories for the model gateway and search, including the word index and the semantic-score port | A new plan, `aidlc-docs/construction/plans/u-01-model-search-code-generation-plan.md`           | Xiaolong, approved before that code is written. The twelve steps do not build the word index or the semantic-score port. A model call waits until the model is installed |
| US-10 metadata correction, US-23 recovery, US-25 use without a model, and US-26 Ask                          | A new plan, `aidlc-docs/construction/plans/u-01-metadata-ask-code-generation-plan.md`           | Lawrence, after the twelve steps. These stories are not in the twelve, and they are not in the other four plans                                                          |
| Build and Test                                                                                               | `aidlc-docs/construction/build-and-test/`, one shared stage                                     | The team, after the branches are together                                                                                                                                |

Lawrence's twelve steps stay in this file. The other code plans are separate files. They are not checkboxes added to the twelve.

| Owner    | Module                                                             | Starts after                                                                                                                                               |
| -------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Safi     | Capture, and the read-only coding-assistant connection             | His plan is approved, and the save route and course-scoped read routes are on the branch.                                                                  |
| Iris     | Library screens                                                    | Her plan is approved, and the inbox, job status, and course read routes are on the branch.                                                                 |
| Chloe    | Text extraction, filing, and summaries                             | Her plan is approved, and the extraction handoff is on the branch. Summaries also wait for the model gateway.                                              |
| Xiaolong | Model gateway, search, the word index, and the semantic-score port | His plan is approved. He writes those parts. This plan does not leave them for him to find already built. A model call waits until the model is installed. |
| Lawrence | The twelve library steps                                           | This plan.                                                                                                                                                 |
| Lawrence | US-10, US-23, US-25, and US-26                                     | His later plan, `u-01-metadata-ask-code-generation-plan.md`, after the twelve steps.                                                                       |

Build and Test is shared. Operations is not part of this plan.

## Later test, do not drop

X and Y are unmeasured, so the running library does not merge or flag a pair. The pure table is tested. The database path is not. When X and Y are measured, implement the two cases in `tests/library/thresholds.later.test.ts`: a pair at or above both thresholds keeps both byte copies and makes the newer one current, and overlap at or above X with a missing semantic score flags the pair and does not merge it. Lawrence accepted the library slice on 2026-12-05 with this test still open.

**Closed on 2026-12-13 by pull request 42 (keyword-only duplicates):** X and Y are replaced by a fixed word-overlap threshold with no semantic score: 0.7 or more flags the pair for review, and nothing is merged for now (flag-only per Xiaolong's review on pull request 45; automatic merging can return with a split action). `tests/library/thresholds.later.test.ts` is deleted, and its cases are real database tests in `tests/library/duplicates.test.ts`: a flagged pair keeps both documents, both byte copies and both searchable, and is never merged. Plan: `aidlc-docs/construction/plans/u-01-keyword-only-duplicates-code-generation-plan.md`.

## Follow-up: removal and saved-before (2026-12-13)

Iris added to the library from `u-01-remove-and-capture-followups-code-generation-plan.md` (Steps 1 and 3), for Lawrence to review: `POST /documents/:documentId/remove` (business rule 37), `SaveResult.copy` and `GET /places?address=` (rule 38), and a `copies` count on each document. The save, version and course-reading rules above are unchanged.

## Checklist for this review

- The file list matches the approved save, version, and course-reading design.
- Application code is planned at the repository root.
- No generated file calls a model.
- README setup trial, the video, and the peer evaluation belong to later reviews.
