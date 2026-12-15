# Build and Test Summary

## Latest Verification Snapshot (`main`, PRs #55–#60)

- **Codebase & tests:** over **50,000** lines of TypeScript, TSX, CSS, HTML, and build scripts (`src/`, `26,585` lines across `86` files; `tests/`, `24,445` lines across `98` files; `scripts/`, `520` lines across `6` files), plus `20,842` lines of AI-DLC artifacts in `aidlc-docs/` (`79` files) and `81,790` total tracked text lines excluding `package-lock.json`. Verified at **`83` test files, `996/996` tests passing** (`0` failed, `0` todo) via `npm test`, plus `npm run typecheck`, `npm run build:ui`, `npm run build:extension`, and `npm run smoke:pdf-capture` (8/8 Chromium checks) on merged `main` at `bb29e83` (Node `v22.23.3`, npm `10.9.9`).
- **Live model & MCP checks:** `npm run smoke:gateway` and `npm run smoke:knowledge` passed against local Ollama (`qwen3-vl:8b-instruct`), and all `9` read-only stdio MCP tools passed against `http://127.0.0.1:4310`.
- **Live capture acceptance (PR #60, handoff build `f89f1c9`):** Lawrence confirmed Gradescope grades and PDFs; Canvas grades, Word documents, Excel spreadsheets, and PDFs; and EdStem PDFs and announcements all work.
- **Automated vs. manual split:** `996` automated tests (unit, HTTP integration, React UI, and `fast-check` property-based) plus eight Chromium popup checks cover the code paths; manual checks cover what tests cannot, namely real browsers, a live model on real coursework, and the Chrome extension on live sites.
- **Full-team manual testing on real coursework:** every teammate installed and ran the product and tried it on their own current classes across **Canvas** (pages, announcements, PDFs), **Ed Discussion** (posts and attachments), **Gradescope** (courses and opened PDF tabs), and general course websites, checking Inbox filing, Courses, Deadlines, Conflicts, and Ask with Ollama on and off, plus the read-only MCP server ([Issue #54](https://github.com/lawrencegranda/INFO-5940-project/issues/54)).
- **Browser, model & site evidence:** Playwright verified desktop and `375px` mobile Ask/Inbox/Courses flows, the eight PDF-capture popup checks, and an isolated port-4319 `gemma3:4b` rebuild that recovered `7` dated facts via `Re-extract` on CS 6850 coursework where the older stored build found `0` (`PR #59`). Before-and-after passage counts for captured Canvas, Ed Discussion, Gradescope, and `cs.cornell.edu` pages are in [`real-site-capture-trial.md`](real-site-capture-trial.md).
- **Operations:** Out of scope / not started.

## Known Issues Still Open on `main` (Issue #54 retests, 2026-12-15)

Chloe retested on macOS with Node `v22.21.0` and local Ollama `gemma3:4b`. On PR #63 at `881cb70` (merged as `491d01e`), a clean `npm ci`, `npm run typecheck`, `npm run build:ui` and `npm run build:extension` passed, and `npm test` passed 85 files, `1023/1023` tests. The library held real ENMGT 6020 pages saved with the extension: the Canvas home, syllabus, two assignments, Grades, an announcement, a page, a PDF attachment and its file page, and Ed posts. Details are in [Issue #54](https://github.com/lawrencegranda/INFO-5940-project/issues/54#issuecomment-7752847063).

**Fixed by PR #63 and confirmed in the retest:** facts are built when an Inbox file is added to a course (no Re-extract needed), ISO timestamps such as `2026-12-18T23:59:00Z` keep their calendar date, a due line under an item title gets that item, Canvas attachments keep their real names, and Ask no longer shows retry instructions.

These still fail and are not fixed for submission:

1. **Most real pages got no dates with `gemma3:4b`, without a warning.** Eight real ENMGT 6020 files stayed `notBuilt` after their builds finished. The model returned year 2023 for dates written without a year ("Nov 2" became `2023-11-02`); the validator correctly rejected them, so the build was empty and saved nothing. A 22-passage page took longer than the gateway's 60-second `timeoutMs` and returned `unavailable`, which `draftFacts` does not report as an error. Lawrence's checks with `qwen3-vl:8b-instruct` did not show this.
2. **"Available after" can become a deadline.** "Available after Oct 5, 2026" on a Canvas assignment became a deadline that conflicts with its real "Due: Mon Oct 26". PR #63 checks that a model's exam date sits next to its item, but model deadlines are not checked that way.
3. **Ed thread lists keep almost no text.** Since the `<main>` pruning in PR #55, the Ed discussion list reads only "ENMGT 6020 Discussion / Select a thread". Single Ed posts read normally. A Re-extract that reads nothing keeps the facts from the earlier read, so an old false conflict stays visible.
4. **Filing suggestions can be wrong on real pages.** An ENMGT 6020 Canvas announcement was suggested for COMM 2450, and the PDF's suggestion was rejected because the model cited a passage it was not sent. Manual filing works.
5. **Ask across all courses can cite the wrong course.** On `f9a5c64`, an ENMGT 6020 question was answered from a COMM 2450 file; the citation check passes because that passage was retrieved. This is left open on purpose (PR #63).
6. **Identical bytes saved to two courses are shared.** Reported by Xiaolong; left open on purpose (PR #63).
7. **Gradescope inside Canvas saves only the Canvas frame.** Opening Gradescope in its own tab is the documented way to save it.

---

## Historical & Milestone Runs

### Initial U-01 Library Slice, 2026-12-05

**Run:** 2026-12-05, local time 16:54, on this laptop.
**Scope:** The U-01 library slice in the working tree. The other modules are not built. This is not a full-product Build and Test.
**Operations:** Not started.

## Build status

- **Tools:** Node.js 22.23.3, npm 10.9.9, TypeScript `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** `npm run typecheck` exited 0 and printed nothing.
- **Test command:** `npm test` exited 0.
- **Artifacts:** No compiled `dist/` output. Runtime data would appear under gitignored `data/`.
- **Warning seen:** `ExperimentalWarning: SQLite is an experimental feature`.
- **Source location:** Local working tree. Not in remote commit `5fda531`.

## Test execution summary

### Unit tests

- **Total counted by Vitest:** 23
- **Passed:** 21
- **Todo:** 2
- **Failed:** 0
- **Coverage:** Not measured
- **Status:** Pass, with two deferred todo tests

### Integration tests

- **Scenarios run:** 2, inside `tests/library/server.example.test.ts`
- **Passed:** 2
- **Failed:** 0
- **Status:** Pass for the library HTTP path. Extension, screens, extraction, model, and the coding-assistant connection were not run.

### Performance tests

- **Status:** Not applicable. No numeric target exists.

### Additional tests

- **Contract tests:** Not applicable. One local process.
- **Security tests:** Not run. The security baseline is disabled.
- **End-to-end tests:** Not run. The Chrome save, the screens, and Ask are not built.
- **Property tests:** Included in the 21 passed tests. Seed `20261205`.
- **Deferred:** `tests/library/thresholds.later.test.ts` stays todo until X and Y are measured.

## Overall status

- **Library slice tests:** Pass
- **Whole product:** Not built, so not tested
- **Operations:** Not started
- **Ready for Operations:** No

## Local live check

On 2026-12-05 the library was started on `http://127.0.0.1:4310` and then stopped. A save returned 201 and stored the bytes. Course listing returned INFO 5940. A read for another course returned 404 `{ "found": false }`. The background job finished as failed with `Text extraction is not connected yet.` The temporary files were deleted.

A live save from Canvas, Gradescope, or Ed was not run. The Chrome extension is not built.

## INFO 5940 checklist at this gate

- The summary above is this run, including the SQLite warning and the two todo tests.
- README setup on a fresh laptop, the video, and the peer evaluation are later submission items. They were not part of this run.

## Deadline read, 2026-12-12

**Scope:** `GET /deadlines` on `lawrence/deadlines`. Not a full-product Build and Test. Xiaolong's keyword fallback and Safi's MCP tools for this issue are not in this run.

- **Tools:** Node.js 22.23.3, npm 10.9.9, `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** exited 0.
- **`npm test`:** 690 passed, 2 todo, 0 failed. The two todo tests are still the unmeasured X and Y thresholds.
- **Deadline cases:** 9 passed, including every course, one course, a course with no deadlines, a library with no courses, and an unknown course.
- **Warning:** `ExperimentalWarning: SQLite is an experimental feature`.
- **Performance, security, and end-to-end:** Not run. The security baseline stays off.
- **Ready for Operations:** No. Operations has not started.

## Ask buddy (Mochi), 2026-12-13

**Scope:** Mochi on `iris/ask-buddy` at `383d93d` (PR 47, stacked on PR 32). Not a full-product Build and Test, and not the shared run for the integrated submission candidate.

- **Tools:** Node.js 22.22.3 (the team's 22.23.3 is not installed here), npm 10.9.8, `tsc --noEmit`, Vitest 4.0.15.
- **Typecheck:** exited 0. **Builds:** `build:ui` and `build:extension` passed.
- **`npm test`:** 78 files, 805 passed, 0 failed (`FAST_CHECK_SEED=20261205`). Mochi and Ask files alone: 28 passed.
- **Browser check:** built page with the test library's fake model, light and dark, 1024 px and 375 px, every Mochi moment.
- **Not run:** reduced motion in a browser; a real local-model answer; performance, security and end-to-end beyond the above. The security baseline stays off.
- **Ready for Operations:** No. Operations has not started.

## Integrated Build and Test, 2026-12-14

**Scope:** Integrated submission candidate on `construction/01-functional-design` (`92d2cd8`, including PR #32, PR #47 Mochi, PR #48/#51 audit catch-ups, PR #50 Ask hardening, and PR #52 flaky-remove-test fix).

- **Tools:** Node.js `v22.23.3`, npm `10.9.9`, TypeScript `tsc --noEmit`, Vitest `4.0.15`, local Ollama (`qwen3-vl:8b-instruct` and `gemma3:4b`), Playwright Chromium.
- **Typecheck & Builds:** `npm run typecheck`, `npm run build:ui` (`dist/ui`), and `npm run build:extension` (`dist/extension`) all exited `0`.
- **Unit & Property Tests (`npm test`):** `78` test files passed, `832` tests passed, `0` failed, `0` todo (`10.62s`).
- **Live Model Gateway (`OLLAMA_MODEL=qwen3-vl:8b-instruct npm run smoke:gateway`):** `course` passed (`16,191 ms`), `unfiled` passed (`1,562 ms`), and `missing_model` returned `unavailable` as expected.
- **Live Knowledge (`OLLAMA_MODEL=qwen3-vl:8b-instruct npm run smoke:knowledge`):** Syllabus (`4` facts) and announcement (`1` replacement fact) built; `assignment-2:deadline` conflict (`2026-11-20` vs `2026-11-22`) detected; grounded summary drafted (`7,323 ms`); course-gate rejected invalid unfiled suggestion (`4,337 ms`).
- **Live MCP (`src/mcp/main.ts` over stdio against `http://127.0.0.1:4310`):** All `9` read-only tools (`list_courses`, `search_course`, `list_course_documents`, `fetch_document`, `fetch_passages`, `read_document_passages`, `get_document_history`, `get_conflicts`, `get_deadlines`) succeeded against the running library server.
- **Live Browser UI (Playwright Chromium against `http://127.0.0.1:4310`):** Verified Inbox (`#/inbox`), Course deadlines & saved files (`#/courses/info-5940`), desktop Ask (`#/ask` with live `qwen3-vl:8b-instruct` grounded answer, Mochi Ask buddy, and cited source), and `375px` mobile Ask layout.
- **Operations:** Out of scope / not started.

## Post-Integration Follow-Ups on `main` (PRs #55–#59), 2026-12-14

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

## Post-Integration Canvas Attachment Follow-Up on `main` (PR #60), 2026-12-15

**Scope:** Merged `main` at `bb29e83` (merge commit of [PR #60](https://github.com/lawrencegranda/INFO-5940-project/pull/60), `codex/canvas-pdf-download`; reviewed head `f89f1c9`, audit closeout `bea0353`).

- **Tools:** Node.js `v22.23.3`, npm `10.9.9`, TypeScript `tsc --noEmit`, Vitest, Playwright Chromium.
- **Typecheck & Builds:** `npm run typecheck`, `npm run build:ui` (`dist/ui/`), and `npm run build:extension` (`dist/extension/`) all exited `0`.
- **Unit & Property Tests (`npm test`):** `83` test files passed, `996` tests passed, `0` failed, `0` todo.
- **Chromium PDF Capture Smoke Test (`npm run smoke:pdf-capture`):** all `8` checks passed: Canvas attachment, Canvas preview fallback after denied downloads, Gradescope attachment redirect, Canvas embed, generic embed, open online PDF, open local PDF, and local PDF with Chrome file access disabled.
- **Live Acceptance (handoff build `f89f1c9`):** Lawrence confirmed Gradescope grades and PDFs; Canvas grades, Word documents, Excel spreadsheets, and PDFs; and EdStem PDFs and announcements all work.
- **Operations:** Out of scope / not started.
