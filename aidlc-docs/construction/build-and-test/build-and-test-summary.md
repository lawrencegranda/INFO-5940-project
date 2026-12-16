# Build and Test Summary

## Latest Verification Snapshot (`main`, after PRs #63–#67)

- **Codebase & tests:** over **52,000** lines of TypeScript, TSX, CSS, HTML, and build scripts (`src/`, `27,440` lines across `88` files; `tests/`, `25,697` lines across `103` files; `scripts/`, `520` lines across `6` files), plus `21,247` lines of AI-DLC artifacts in `aidlc-docs/` (`81` files, `79` of them Markdown) and `84,302` total tracked text lines across `323` files excluding `package-lock.json`. Every figure is measured on `5320f38` itself, so it does not include later documentation commits. Verified at **`88` test files, `1056/1056` tests passing** (`0` failed, `0` todo) via `npm test`, plus `npm run typecheck`, `npm run build:ui`, `npm run build:extension`, and `npm run smoke:pdf-capture` (8/8 Chromium checks) on merged `main` at `5320f38` (Node `v22.23.3`, npm `10.9.9`).
- **Live model & MCP checks:** `npm run smoke:gateway` and `npm run smoke:knowledge` passed against local Ollama (`qwen3-vl:8b-instruct`), and all `9` read-only stdio MCP tools passed against `http://127.0.0.1:4310`.
- **Live capture acceptance (PR #60, handoff build `f89f1c9`):** Lawrence confirmed Gradescope grades and PDFs; Canvas grades, Word documents, Excel spreadsheets, and PDFs; and EdStem PDFs and announcements all work.
- **Automated vs. manual split:** `1056` automated tests (unit, HTTP integration, React UI, and `fast-check` property-based) plus eight Chromium popup checks cover the code paths; manual checks cover what tests cannot, namely real browsers, a live model on real coursework, and the Chrome extension on live sites.
- **Full-team manual testing on real coursework:** every teammate installed and ran the product and tried it on their own current classes across **Canvas** (pages, announcements, PDFs), **Ed Discussion** (posts and attachments), **Gradescope** (courses and opened PDF tabs), and general course websites, checking Inbox filing, Courses, Deadlines, Conflicts, and Ask with Ollama on and off, plus the read-only MCP server ([Issue #54](https://github.com/lawrencegranda/INFO-5940-project/issues/54)).
- **Browser, model & site evidence:** Playwright verified desktop and `375px` mobile Ask/Inbox/Courses flows, the eight PDF-capture popup checks, and an isolated port-4319 `gemma3:4b` rebuild that recovered `7` dated facts via `Re-extract` on CS 6850 coursework where the older stored build found `0` (`PR #59`). Before-and-after passage counts for captured Canvas, Ed Discussion, Gradescope, and `cs.cornell.edu` pages are in [`real-site-capture-trial.md`](real-site-capture-trial.md).
- **Operations:** Out of scope / not started.

## Known Issues Still Open on `main` (2026-12-16)

These are not fixed for submission. Each was reproduced during the Issue #54 testing round between 2026-12-15 and 2026-12-16 and confirmed still present at the time of writing. The sources differ: issues 3, 4, 5 and 7 come from Chloe's real-site retests on `881cb70` and `f9a5c64`; issue 6 was reported by Xiaolong; issue 1 comes from Lawrence's live runs on merged `main` after the date work landed; issue 2 surfaced during the PR #67 guard work, which is why those guards were withdrawn; issue 8 is measured on this machine.

1. **Dense tables still exceed the 60-second model budget.** The ORIE 5340 grades table and the Gradescope dashboard each produce around a dozen facts in one passage, and the model does not finish inside `timeoutMs`. Both save no dates. Measured on merged `main`: 90 s with no result, twice. Bounding this needs the table read by the rules rather than by the model.
2. **A partial rejection can silently drop a stored fact.** `buildFacts` saves a partial set while `saveFacts` deletes the document's previous rows, so any future rejection can lose a fact that was already stored. This is why the date checker guards were withdrawn rather than extended, and it should be its own change before any guard is rebuilt.
3. **Ed thread lists keep almost no text.** Since the `<main>` pruning in PR #55, an Ed discussion list reads only "…Discussion / Select a thread". Single Ed posts read normally. A Re-extract that reads nothing keeps the earlier facts, so an old false conflict can stay visible.
4. **Filing suggestions can be wrong on real pages.** An ENMGT 6020 Canvas announcement was suggested for COMM 2450, and a PDF suggestion was rejected because the model cited a passage it was not sent. Manual filing works.
5. **Ask across all courses can cite the wrong course.** The claim check verifies that a cited passage was retrieved, not that it answers the question asked. Left open on purpose in PR #63.
6. **Identical bytes saved to two courses are shared.** Version storage and course membership are one row set, so a change at one address appears under the other. Left open on purpose in PR #63.
7. **Gradescope inside Canvas saves only the Canvas frame.** Opening Gradescope in its own tab is the documented way to save it.
8. **A few tests are sensitive to host load.** `ask-harness` and `remove.property` fail a 5 s timeout when the machine is busy, and `course.example.test.tsx` can miss the matching-files dialog while it is still showing "Finding matching files…". Chloe measured the same effect at its worst: eight failures across five files in a run that took over five minutes instead of 58 s, with those five files passing 72/72 on their own. Every one of them passes in isolation and on repeated full runs on an idle machine, and they fail the same way on earlier commits. Not a product defect, but a full `npm test` on a loaded laptop can report several of them as failed.

## README setup trial from a clean copy (2026-12-15)

The checklist asks that a teammate follow the README where the product was not already set up, and that the README be fixed where the steps failed. Chloe did this from a clean copy of the repository. Her machine already had Node and Ollama installed, so the trial covers the repository steps rather than installing those tools from nothing.

- **First run** on `main` at `b9fbe6a`, Node `v22.21.0`, local Ollama `gemma3:4b`: a clean copy, `npm install`, `npm start`, `npm run build:extension`, then the extension loaded unpacked. Typecheck and both builds passed. She saved four real pages with the extension and filed them into two courses.
- **Second run** on the Issue 54 branch at `881cb70`, same Node and model: a clean `npm ci`, typecheck, both builds, and `npm test` at 85 files and 1023/1023. See [Issue #54](https://github.com/lawrencegranda/INFO-5940-project/issues/54#issuecomment-7752847063).
- **What it changed in the README:** the Node requirement. Her default Node `22.14` has no FTS5, so text search failed, and the README said only "Node.js 22+". It now states `22.21+`, names the tested versions, and explains the FTS5 limit.

The steps that worked as written, and the product behaviour she found on real pages, are in the known-issues section above rather than repeated here.

### Retest on PR #63 (Chloe, 2026-12-15)

Her second run above was itself a full retest. On PR #63 at `881cb70` (merged as `491d01e`) the library held real ENMGT 6020 pages saved with the extension: the Canvas home, syllabus, two assignments, Grades, an announcement, a page, a PDF attachment and its file page, and Ed posts.

**Fixed by PR #63 and confirmed in that retest:** facts are built when an Inbox file is added to a course (no Re-extract needed), ISO timestamps such as `2026-12-18T23:59:00Z` keep their calendar date, a due line under an item title gets that item, Canvas attachments keep their real names, and Ask no longer shows retry instructions. What still failed on those pages is recorded in the known-issues section above.

---

## Historical & Milestone Runs

These are dated records of individual runs. Several describe a slice of the product rather than the whole product, so statements such as "not built" or "not tested" refer to the scope named in that section's `Scope` line and to that date, not to the current build. For the current state, use the sections above this heading.

### Initial U-01 Library Slice, 2026-12-05

**Run:** 2026-12-05, local time 16:54, on this laptop.
**Scope:** The U-01 library slice in the working tree. The other modules are not built. This is not a full-product Build and Test.
**Operations:** Not started.

#### Build status (2026-12-05)

- **Tools:** Node.js 22.23.3, npm 10.9.9, TypeScript `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** `npm run typecheck` exited 0 and printed nothing.
- **Test command:** `npm test` exited 0.
- **Artifacts:** No compiled `dist/` output. Runtime data would appear under gitignored `data/`.
- **Warning seen:** `ExperimentalWarning: SQLite is an experimental feature`.
- **Source location:** Local working tree. Not in remote commit `5fda531`.

#### Test execution summary (2026-12-05)

#### Unit tests

- **Total counted by Vitest:** 23
- **Passed:** 21
- **Todo:** 2
- **Failed:** 0
- **Coverage:** Not measured
- **Status:** Pass, with two deferred todo tests

#### Integration tests

- **Scenarios run:** 2, inside `tests/library/server.example.test.ts`
- **Passed:** 2
- **Failed:** 0
- **Status:** Pass for the library HTTP path. Extension, screens, extraction, model, and the coding-assistant connection were not run.

#### Performance tests

- **Status:** Not applicable. No numeric target exists.

#### Additional tests

- **Contract tests:** Not applicable. One local process.
- **Security tests:** Not run. The security baseline is disabled.
- **End-to-end tests:** Not run. The Chrome save, the screens, and Ask are not built.
- **Property tests:** Included in the 21 passed tests. Seed `20261205`.
- **Deferred:** `tests/library/thresholds.later.test.ts` stays todo until X and Y are measured.

#### Overall status (2026-12-05)

- **Library slice tests:** Pass
- **Whole product:** Not built, so not tested
- **Operations:** Not started
- **Ready for Operations:** No

#### Local live check (2026-12-05)

On 2026-12-05 the library was started on `http://127.0.0.1:4310` and then stopped. A save returned 201 and stored the bytes. Course listing returned INFO 5940. A read for another course returned 404 `{ "found": false }`. The background job finished as failed with `Text extraction is not connected yet.` The temporary files were deleted.

A live save from Canvas, Gradescope, or Ed was not run. The Chrome extension is not built.

#### INFO 5940 checklist at this gate

- The summary above is this run, including the SQLite warning and the two todo tests.
- README setup on a fresh laptop, the video, and the peer evaluation are later submission items. They were not part of this run.

### Deadline read, 2026-12-12

**Scope:** `GET /deadlines` on `lawrence/deadlines`. Not a full-product Build and Test. Xiaolong's keyword fallback and Safi's MCP tools for this issue are not in this run.

- **Tools:** Node.js 22.23.3, npm 10.9.9, `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** exited 0.
- **`npm test`:** 690 passed, 2 todo, 0 failed. The two todo tests are still the unmeasured X and Y thresholds.
- **Deadline cases:** 9 passed, including every course, one course, a course with no deadlines, a library with no courses, and an unknown course.
- **Warning:** `ExperimentalWarning: SQLite is an experimental feature`.
- **Performance, security, and end-to-end:** Not run. The security baseline stays off.
- **Ready for Operations:** No. Operations has not started.

### Ask buddy (Mochi), 2026-12-13

**Scope:** Mochi on `iris/ask-buddy` at `383d93d` (PR 47, stacked on PR 32). Not a full-product Build and Test, and not the shared run for the integrated submission candidate.

- **Tools:** Node.js 22.22.3 (the team's 22.23.3 is not installed here), npm 10.9.8, `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** exited 0. **Builds:** `build:ui` and `build:extension` passed.
- **`npm test`:** 78 files, 805 passed, 0 failed (`FAST_CHECK_SEED=20261205`). Mochi and Ask files alone: 28 passed.
- **Browser check:** built page with the test library's fake model, light and dark, 1024 px and 375 px, every Mochi moment.
- **Not run:** reduced motion in a browser; a real local-model answer; performance, security and end-to-end beyond the above. The security baseline stays off.
- **Ready for Operations:** No. Operations has not started.

### Integrated Build and Test, 2026-12-14

**Scope:** Integrated submission candidate on `construction/01-functional-design` (`92d2cd8`, including PR #32, PR #47 Mochi, PR #48/#51 audit catch-ups, PR #50 Ask hardening, and PR #52 flaky-remove-test fix).

- **Tools:** Node.js `v22.23.3`, npm `10.9.9`, TypeScript `tsc --noEmit`, Vitest `4.0.15`, local Ollama (`qwen3-vl:8b-instruct` and `gemma3:4b`), Playwright Chromium.
- **Typecheck & Builds:** `npm run typecheck`, `npm run build:ui` (`dist/ui`), and `npm run build:extension` (`dist/extension`) all exited `0`.
- **Unit & Property Tests (`npm test`):** `78` test files passed, `832` tests passed, `0` failed, `0` todo (`10.62s`).
- **Live Model Gateway (`OLLAMA_MODEL=qwen3-vl:8b-instruct npm run smoke:gateway`):** `course` passed (`16,191 ms`), `unfiled` passed (`1,562 ms`), and `missing_model` returned `unavailable` as expected.
- **Live Knowledge (`OLLAMA_MODEL=qwen3-vl:8b-instruct npm run smoke:knowledge`):** Syllabus (`4` facts) and announcement (`1` replacement fact) built; `assignment-2:deadline` conflict (`2026-11-20` vs `2026-11-22`) detected; grounded summary drafted (`7,323 ms`); course-gate rejected invalid unfiled suggestion (`4,337 ms`).
- **Live MCP (`src/mcp/main.ts` over stdio against `http://127.0.0.1:4310`):** All `9` read-only tools (`list_courses`, `search_course`, `list_course_documents`, `fetch_document`, `fetch_passages`, `read_document_passages`, `get_document_history`, `get_conflicts`, `get_deadlines`) succeeded against the running library server.
- **Live Browser UI (Playwright Chromium against `http://127.0.0.1:4310`):** Verified Inbox (`#/inbox`), Course deadlines & saved files (`#/courses/info-5940`), desktop Ask (`#/ask` with live `qwen3-vl:8b-instruct` grounded answer, Mochi Ask buddy, and cited source), and `375px` mobile Ask layout.
- **Operations:** Out of scope / not started.

### Post-Integration Follow-Ups on `main` (PRs #55–#59), 2026-12-14

**Scope:** `main` at `d1ed000` after merging PR #55 (`ef17f04`, open PDF tab capture & `<main>` HTML pruning), PR #56 (`b8b2c7f`, bulk empty course creation modal), PR #57 (`0b3f84c`, `Past` deadlines tab), PR #58 (`ef3c3eb`, deduplicated same-document warning & manual `Merge…` / `Dismiss` modal), and PR #59 (`d1ed000`, expanded date/item parsing, untrustworthy empty-build preservation, and `Re-extract`).

- **Tools:** Node.js `v22.23.3`, npm `10.9.9`, TypeScript `tsc --noEmit`, Vitest `5.1.2`.
- **Typecheck & Builds:** `npm run typecheck`, `npm run build:ui` (`dist/ui/`), and `npm run build:extension` (`dist/extension/`) all exited `0`.
- **Unit & Property Tests (`npm test`):** `79` test files passed, `874` tests passed, `0` failed, `0` todo (`10.23s`).
- **Additional verified checks:**
  - PR #55 HTML re-extraction against saved Canvas, Gradescope, EdStem, and `cs.cornell.edu` HTML originals (`real-site-capture-trial.md`).
  - PR #58 HTTP & UI verification of deduplicated warnings, metadata-conflict resolution, and `409` concurrency guards.
  - PR #59 isolated port-4319 manual rebuild of the saved CS 6850 coursework page with live Ollama (`gemma3:4b`), recovering `7` dated facts via `Re-extract` where the previous stored build had `0`.
  - [Issue #54](https://github.com/lawrencegranda/INFO-5940-project/issues/54#issuecomment-7705862733) manual check (`lawrencegranda`) confirming UI, save, and read-only MCP via the Antigravity (`agy`) harness.
  - Full-team manual verification across real coursework on **Canvas**, **Ed Discussion**, **Gradescope**, and general course websites.
- **Operations:** Out of scope / not started.

### Post-Integration Canvas Attachment Follow-Up on `main` (PR #60), 2026-12-15

**Scope:** Merged `main` at `bb29e83` (merge commit of [PR #60](https://github.com/lawrencegranda/INFO-5940-project/pull/60), `codex/canvas-pdf-download`; reviewed head `f89f1c9`, audit closeout `bea0353`).

- **Tools:** Node.js `v22.23.3`, npm `10.9.9`, TypeScript `tsc --noEmit`, Vitest, Playwright Chromium.
- **Typecheck & Builds:** `npm run typecheck`, `npm run build:ui` (`dist/ui/`), and `npm run build:extension` (`dist/extension/`) all exited `0`.
- **Unit & Property Tests (`npm test`):** `83` test files passed, `996` tests passed, `0` failed, `0` todo.
- **Chromium PDF Capture Smoke Test (`npm run smoke:pdf-capture`):** all `8` checks passed: Canvas attachment, Canvas preview fallback after denied downloads, Gradescope attachment redirect, Canvas embed, generic embed, open online PDF, open local PDF, and local PDF with Chrome file access disabled.
- **Live Acceptance (handoff build `f89f1c9`):** Lawrence confirmed Gradescope grades and PDFs; Canvas grades, Word documents, Excel spreadsheets, and PDFs; and EdStem PDFs and announcements all work.
- **Operations:** Out of scope / not started.
