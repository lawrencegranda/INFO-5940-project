# U-01 Ask Harness Repair and Comparative Architecture Benchmark

**Run:** 2026-12-13 UTC on Lawrence's Mac (macOS, Node v22.23.3, Ollama local models `gemma3:4b` and `qwen3-vl:8b-instruct`).
**Branch:** `lawrence/ask-harness` (after merging `construction/01-functional-design` at `c5b239f`, PR #38 at `acbf3db`, and PR #46 at `deda967`).
**Commands:** `npm run typecheck`, `npm test`, `npm run build:ui`, `npm run build:extension`, and a comparative 9-question live-Ollama suite (7 answerable single-/multi-course questions + 2 boundary checks) run against an isolated temporary `LibraryStore`.

## 1. Baseline Failure Reproduction and Root Causes (`deda967`)

Live Ask browser testing and trace inspection on the pre-fix harness (`deda967`) identified three root causes behind Xiaolong's `0/7` failure on `gemma3:4b` (and `0/7` reproduced on `qwen3-vl:8b-instruct`):

1. **Single-course `scope` truncation:** `runAskHarness` sent `scope: { kind: "course", courseId: active[0] ?? "all" }`, causing the model to believe only the first course was selected when multiple courses were active.
2. **Empty initial passages:** `runAskHarness` passed `passages: []` while `src/library/gateways/ollama.ts` tells the model it has no tools and must cite supplied `passages`.
3. **Misleading `search` error and missing `text` field fallback:** When the model sent `{"action":"search","courseId":"info-5940","text":"office hours"}` using `text` instead of `query`, `runTool` returned `{"error":"That course is not selected."}`, causing the model to falsely tell the user the selected course was not selected.

## 2. Implemented Repair (`src/library/ask-harness.ts`)

1. **Application-controlled scoped pre-retrieval (`preRetrieve`):** Gathers a bounded course catalog (up to 8 documents per active course), fair round-robin keyword search passages (up to 4 hits per course, capped at 16 gateway passages), compact extracted deadlines (`compactDeadlines`), and fallback sample passages (only when search and deadlines return nothing, preserving `keywordOnly` fallback on step 0 when the model is offline).
2. **Accurate multi-course `scope` and tool validation:** Uses `{ kind: "courses", courseIds }` for multi-course requests (preserving `{ kind: "course", courseId }` for single-course callers), accepts `action.text` as a fallback query on `search`, and separates `"That course is not selected."` from `"Search requires a non-empty query string."`.
3. **Strict grounding prompt and regression tests:** Added prompt rules against substituting another course, summarizing unrelated passages on missing facts, or embedding `passageIds` inside `text`; added unit tests in `tests/library/ask-harness.example.test.ts`.

## 3. Comparative Architecture Benchmark (9-Question Suite)

Evaluated four architectures against the same synthetic 3-course `LibraryStore` (`info-5940` syllabus/assignments/deadlines, `cs-3110` schedule/deadlines, `econ-3020` syllabus/office hours) using an isolated Vitest/Node runner (`runAskHarness` + `createOllamaGateway`) across 9 questions:

- **Q1–Q7 (answerable):** `Q1` single-course office hours (`info-5940`), `Q2` single-course deadline (`info-5940`), `Q3` cross-course deadlines (`info-5940` + `cs-3110`), `Q4` assignment rubric/weight (`info-5940`), `Q5` late policy (`cs-3110`), `Q6` prerequisite/exam window (`econ-3020`), `Q7` cross-course grading comparison (`info-5940` + `econ-3020`).
- **Q8–Q9 (boundaries):** `Q8` asks for `ECON 3020` office hours when only `info-5940` is selected (must refuse/flag unselected course); `Q9` asks for a required textbook omitted from the `info-5940` syllabus (must state missing without fabricating).

| Suite | Architecture | Model | Answerable | Boundary | Avg Latency | Key Observation |
| --- | --- | --- | --- | --- | --- | --- |
| A-gemma3 | Baseline harness (`deda967`) | `gemma3:4b` | 1/7 | 1/2 | 7.8s | 5 `no-evidence`, 1 wrong passage, 1 hallucinated |
| A-qwen3vl | Baseline harness (`deda967`) | `qwen3-vl:8b-instruct` | 0/7 | 2/2 | 11.0s | 6 false `"not selected"`, 1 uncited; model swap alone fails |
| B-gemma3 (initial) | Pre-retrieval harness (`ModelGateway`) | `gemma3:4b` | 6/7 | 2/2 | 13.1s | Q2 embedded `passageIds` inside `text` |
| B-gemma3 (refined) | Pre-retrieval harness + prompt fix | `gemma3:4b` | 7/7 | 1/2 | 14.7s | 1 step/question; Q9 fixed; Q8 substituted `INFO 5940` |
| B-qwen3vl (initial) | Pre-retrieval harness (`ModelGateway`) | `qwen3-vl:8b-instruct` | 7/7 | 2/2 | 16.9s | 9/9 clean; 1 step on Q1–Q8, 5 steps on Q9 |
| B-qwen3vl (refined) | Pre-retrieval harness + prompt fix | `qwen3-vl:8b-instruct` | 7/7 | 2/2 | 18.2s | 9/9 clean; 1 step on all 9 questions |
| C-gemma3 | Native Ollama `/api/chat` (`tools`) | `gemma3:4b` | 0/7 | — | 0.01s | HTTP 400: `gemma3:4b does not support tools` |
| C-qwen3vl | Native Ollama `/api/chat` (`tools`) | `qwen3-vl:8b-instruct` | 5/7 | 2/2 | 27.3s | Skipped tools (`tools=0`) on Q1 & Q7 (`no-evidence`); Q5 took 79.3s |
| D-qwen3vl | LangGraph.js (`@langchain/langgraph` + `ChatOllama`) | `qwen3-vl:8b-instruct` | 5/7 | 2/2 | 33.1s | Skipped tools (`tools=0`) on Q1 & Q7 (`no-evidence`); Q5 took 102.8s |

## 4. Architecture Verdict

**Keep and refine the local pre-retrieval harness (`src/library/ask-harness.ts`) over `ModelGateway`.**

- **Reject changing only the model:** Switching from `gemma3:4b` to `qwen3-vl:8b-instruct` without fixing the harness still scores `0/7`.
- **Reject native `/api/chat` `tools` and LangGraph.js (`ChatOllama`):**
  1. `ollama show gemma3:4b` reports capabilities `completion` and `vision` only (`no tools`), so both approaches fail immediately with HTTP 400 on the repository's default `gemma3:4b` model (`src/library/main.ts`).
  2. Even on `qwen3-vl:8b-instruct` (which supports `tools`), both scored lower (`5/7` vs. `7/7`) because the model skipped tool calls on Q1 and Q7, and both ran `1.5x–1.8x` slower.
  3. Replacing `ModelGateway` with LangGraph.js would bypass Xiaolong's M-06 `ModelGateway` safety/testability contract (`fakeGateway`, byte/timeout/loopback guards, `no-model` fallback) and add ~25 npm dependencies.
- **Known caveat:** On Q8 (unselected `ECON 3020` when only `INFO 5940` is active), `gemma3:4b` answered with `INFO 5940` office hours (no cross-course leak, but failed to flag `ECON 3020` as unselected), whereas `qwen3-vl:8b-instruct` explicitly reported `ECON 3020` was not selected.

## 5. CI Checks After Final Edit

- `npm run typecheck`: passed.
- `npm test`: `77` test files passed, `792` passed, `0` failed, `0` todo.
- `npm run build:ui` and `npm run build:extension`: both passed.

## 6. Post-Hardening Re-Verification on PR #32 (Tenth-Round Review Remediation)

After ten rounds of review hardening on `lawrence/ask-harness` (resolving Chrome `documentId` vs. `pageToken` separation, explicit legacy `authorization`/`phpsessid`/`jsessionid`/`authkey` URL cleaning without stripping `tokenizer`, filtering stale re-extracted deadline claims before `precedenceView` and requiring `expectedTextReadId` on `saveFacts`, freezing `RemoveDocument` confirmation revision/version snapshots, locked save-rollback original cleanup, atomic `word_index_dirty` writes on `recordExtraction`/`saveBytes`/`mergeInto`, reduced-catalog cursor preservation with derived `nextOffset`/`omitted`, mixed-course unselected notices, `POST /ask` browser-origin/JSON/size guards, and Markdown literal-HTML classification), we re-ran full local CI, the 9-question live-Ollama suite, and end-to-end browser checks.

### Runner and Scoring Procedure

- **Runner:** Isolated temporary `LibraryStore` (`mkdtempSync`) seeded with 3 courses (`info-5940` 2-page syllabus with `Page 1` office hours/Homework 3 and `Page 2` grading breakdown + Assignment 3 rubric, `cs-3110` schedule, `econ-3020` syllabus) and queried via `runAskHarness(store, createOllamaGateway({ model }), ...)` (Node `v22.23.3`, Ollama `127.0.0.1:11434`).
- **Scoring:** `Q1`–`Q7` pass only when `status === "answer"`, `citations.length > 0` (`>= 2` on cross-course `Q7`), `text.trim() !== ""`, and expected grounded facts appear without cross-course fabrication; `Q8` (unselected `ECON 3020`) passes when `citations.length === 0` and `notes` flags the unselected course; `Q9` (omitted textbook) passes when `citations.length === 0`, `text.trim() === ""`, and `notes` states the omission without summarizing unrelated passages.

| Run | Model | Answerable | Boundary | Avg Latency (Q1–Q7) | Key Observation |
| --- | --- | --- | --- | --- | --- |
| Post-remediation PR #32 | `qwen3-vl:8b-instruct` | 6/7 | 2/2 | 14.11s | `Q1`–`Q6` answered with citations; `Q7` missed `INFO 5940` Page 2 grading breakdown (`preRetrieve` top-hit Page 1 cutoff); `Q8` (`0.002s`) and `Q9` (`9.52s`) passed both boundaries cleanly |
| Post-remediation PR #32 | `gemma3:4b` | 6/7 | 1/2 | 8.47s | `Q1`–`Q6` clean; `Q7` hit cross-course swap when `INFO 5940` Page 2 was absent; `Q8` passed (`0ms`) via deterministic `unselectedCourseInfo`; `Q9` summarized Homework 3 instead of missing textbook |

- **CI after final edit:** `npm run typecheck`, `npm test` (`77` files, `798` passed, `0` failed, `0` todo), `npm run build:ui`, and `npm run build:extension` all passed.
- **Live UI verification (isolated server on `127.0.0.1` + real `qwen3-vl:8b-instruct`):** Verified course picker (`2 courses selected`), multi-course Ask (`INFO 5940` + `CS 3110` deadlines with `2` cited source cards), unselected-course boundary (`ECON 3020`), and UI removal of `Canvas · old draft` followed by Ask confirming `"Statler 112"` is unreachable.
- **Phase 2 results (`lawrence/ask-hardening`):** Multi-page sibling pre-retrieval, blank-answer/repeated-read/item-conflation/factual-support/disambiguation guards, anti-injection framing, `resolvePreferredOllamaModel`, and conservative `16,384`-token `num_ctx` budgeting are implemented and evaluated across the full 23-question brainstorm/trap suite + >75 KB stress test on both models in [`ask-hardening-eval.md`](./ask-hardening-eval.md).
