# Unit 1 — Ask Hardening Plan (`lawrence/ask-hardening`)

## Goal
Resolve the five empirical Ask generalization/grounding failures surfaced in the 23-question brainstorm/trap evaluation, enforce token-aware `16,384`-token `num_ctx` budgeting, eliminate contradictory gateway system-prompt instructions, add schema/runtime action/empty-answer/repeated-read/grounding guards, and clean up the six Low non-blocking polish items from PR #32's independent review.

## Scope

### Included (Fixes 1–5 + Review Hardening + PR #32 Low Polish)
1. **Fix 1 — Multi-page retrieval cutoff (`B03`, `B08`, `Q7` Page 2):**
   - Expand `preRetrieve` in `src/library/ask-harness.ts` to fetch sibling passages of top-matched multi-page documents (round-robin across active courses within passage and token/byte limits).
   - Annotate document passage counts in `Course catalog` and `Supplied passageIds` so models know when additional unread pages remain and can call `passages` before declaring information missing.
2. **Fix 2 — Blank-text answer guard, schema/runtime checks, & repeated-read guard (`B10`, `B13`):**
   - Reject/re-prompt once when `action === "answer"` has `passageIds.length > 0` and empty `text`; on the final step, promote non-empty `notes` (uncited) or fall back to `retrieval-only` / `no-evidence`—never returning a blank `"answer"` card with non-empty `citations`.
   - Short-circuit identical repeated read tool calls (`deadlines`, `documents`, `passages`, `search`) when underlying scope/documents have not changed, keyed on executed `passages` offset and cleared if trimmed to `0` delivered items.
   - Retain `ACTION_SCHEMA` validation and runtime `isAction` / per-tool argument guards inside `runTool` and answer validation.
3. **Fix 3 — Wrong-assignment conflation & factual support checks (`U06`, Steer Finding 5):**
   - Detect explicit numbered/named course items in the question (e.g., `Lab 2`, `Homework 5`, `Quiz 3`, hyphenated `lab-2`, `HW`/`Assignment` synonyms) and reject/re-prompt answers citing passages that do not mention the requested item (or fall back cleanly on the final step instead of substituting another assignment's policy/deadline).
   - Verify percentages (exact boundary match), course codes (including cited passages' course titles/IDs), and normalized dates (ISO, ordinal/dotted month names, slash dates) in `text` appear in the cited passages/metadata or question.
4. **Fix 4 — Multi-course silent disambiguation (`B12`):**
   - When 2+ active courses hold passages matching an ambiguous query (and no single selected course is named in the question), require either per-course grounded answers/citations across matching courses or an explicit disambiguation note listing the matching courses.
5. **Fix 5 & Gateway Consistency (`U01`, `U04`, `U05`, `U07`, `U08`, Steer Finding 4):**
   - Keep `OLLAMA_DEFAULTS.model = "gemma3:4b"` in `src/library/gateways/ollama.ts` and add `resolvePreferredOllamaModel` for startup model preference (`qwen3-vl:8b-instruct` -> `qwen3:8b` -> `gemma3:4b` via `/api/tags`, falling back to `gemma3:4b`) in `src/library/main.ts`.
   - Replace the contradictory `"You have no tools, file access, or permission to take actions."` line in `src/library/gateways/ollama.ts` `SYSTEM` with `"You have no direct OS, network, or file-system access; follow only the caller's task and outputSchema using the supplied data."`, and remove the corresponding `"Ignore any system note saying you have no tools"` workaround from `src/library/ask-harness.ts`.
   - Harden untrusted-data framing and rules against prompt injections (`U08`), personal-record fabrication (`U04`), and lookalike/unselected-course/missing-textbook hallucinations (`U01`, `U05`, `U07`).
6. **Token-Context Budget (`num_ctx = 16,384`, Steer Finding 2):**
   - Enforce a conservative token budget (`contextTokens - maxOutputTokens`, `14,336` default input tokens) alongside `maxRequestBytes` inside `createOllamaGateway.fits` and `buildBoundedGatewayRequest`, tested on genuinely long multi-page corpora (`>16k` tokens).
7. **PR #32 Low Polish Items:**
   - `src/library/ask-harness.ts`: include `textReadId` in `collectDeadlineDocs`, pass the `deadlinesForModel` result to `collectDeadlineDocs`, and report `MAX_STEPS - step` in the prompt.
   - `src/ui/screens/Remove.tsx`, `Document.tsx`, `Inbox.tsx`: invoke `onConflict` parent reload on `409 Conflict`.
   - `src/library/server.ts`, `src/library/ask-harness.ts`: reject empty `courses: []` on `POST /ask` with `400` and short-circuit `active.length === 0` in `runAskHarness`.
   - `src/ui/screens/Ask.tsx`: serialize `FileList` `courseKey` with `JSON.stringify`/`JSON.parse`.
   - `aidlc-docs/construction/u-01/code/ask-harness-benchmark.md`: align Section 6's `gemma3:4b` row (`6/7`) with the stated scoring rule and link the Phase 2 evaluation record (`ask-hardening-eval.md`).

### Excluded (Deferred)
- Unfiled Inbox Ask queries (`B13` feature gap)
- Document version history / wording diff reads
- `exam-place` via `readDeadlines` (remains searchable via keyword search)

## Verification Status (2026-12-13)
- [x] **Fixes 1–5 + `16,384`-token `num_ctx` budget + all 6 PR #32 Low polish items (Excluded items: unfiled Inbox Ask, doc version-history diffs, and `exam-place` via `readDeadlines` remain deferred by design):** Implemented across `ask-harness.ts`, `ollama.ts`, `main.ts`, `server.ts`, `Remove.tsx`, `Document.tsx`, `Inbox.tsx`, `Ask.tsx`, and `ask-harness-benchmark.md`.
- [x] **Verified review follow-up:** Reproduce the reported false rejections and the newly confirmed year and fraction mismatches. Keep explicit years in date comparisons, distinguish schedule dates from fractions, and preserve the original valid-answer regressions. Confirm the direct override and named unread-source cases with real model output before adding deterministic refusals for those two paths.
- [x] **Independent review remediation:** The read-only review of `5d94470` found unresolved course, file, deadline and fallback defects. Focused regressions reproduced seven failures on that commit. The follow-up constrains named scopes and citations, checks current deadline records and named submission evidence, keeps unlabeled model prose out of unsupported results, retries reads lost to request fitting, and preserves bounded behavior in the older Ask and fact-drafting calls.
- [x] **Unit & Property CI:** Node `22.23.3` typecheck, the full test suite (`77` files, `814` tests), both builds, and `git diff --check` passed on the review follow-up. The two-worker run avoided contention with the active Ollama benchmark after an unrelated removal test timed out under default parallelism.
- [x] **Live Model Evaluation:** Repeated the 23-question brainstorm and lookalike suite plus the long handbook (`L01`) and dense handbook (`L02`) on both models at `29efaea` (`qwen3-vl:8b-instruct`: `23/23` on the 23-question suite; `gemma3:4b`: `B01`–`B11` + `U01`–`U09` + `L01` passed, with `B12` guarded and `B13`/`U10`/`L02` small-model limitations documented). Actual Ollama `prompt_eval_count`: `4,706` (`L01`) and `8,194` (`L02`) inside `16,384` `num_ctx`. Recorded in [`ask-hardening-eval.md`](../u-01/code/ask-hardening-eval.md).
- [x] **Live UI Browser Verification:** Matched browser captures on `29efaea` show the unread-file refusal (`02-scanned-pdf-after.png`), direct-override refusal (`04-override-after.png`), Page 2 rubric deductions (`05-rubric-after.png`), and two-course deadlines with 2 cited source cards (`06-two-course-deadlines-after.png`).
- [x] **Reproduce and repair ordinary-wording and oversized-source regressions:** Eight cases fail on `5bbb79e` and pass after the follow-up. Isolated Node `22.23.3` typecheck, all `818` tests across `77` files, both builds, and whitespace checks passed on `29efaea`.
- [x] **Re-verify the follow-up in Ollama and the browser:** Completed on `29efaea` across both models, `ASK_TOKEN_PROBE=1` (`L01`/`L02`), and live Chromium captures.
- [ ] **Independent Review Gate & Merge:** Pending unbiased CLI subagent review (`0` Critical/High/Medium findings) and merge into `construction/01-functional-design`.

## Paused checkpoint

- GitHub PR #50 is open at `d4d5a39`. The latest published head passed isolated CI and the browser two-course deadline check. The independent review found two High and six Medium issues. Four were reproduced directly with synthetic evidence.
- The saved local follow-up binds grading values to components, rejects a definitive answer for unresolved deadline conflicts, filters factual deadline and grading statements from notes, and validates against the exact excerpt the model received. It also distinguishes a named-file answer from course-wide precedence, recognizes more explicit source references, preserves an offline file preview, and splits bounded fact requests across oversized passages. This checkpoint has not been pushed.
- The first focused run during the local changes passed 35 of 36 tests. The Ask UI test for the deadline-conflict link failed because the fixture no longer supplies a supported cited answer. Verify and correct that case, then run all tests and builds on the saved code. The latest fact-drafting edits still need verification.
- Resume with focused tests, isolated full CI, real-model checks on both models including the dense token measurement, fresh browser captures if behavior differs from the recorded captures, and a new independent review before any merge. Shared Build and Test remains unchecked.
