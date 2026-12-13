# U-01 Keyword-only Duplicate Detection — Code Generation Plan

**Stage:** Construction / Code Generation, correction to the library slice
**Unit:** U-01 Local Course Copilot
**Owner:** Safi (handed over by Lawrence in draft pull request 42)
**Status:** In progress. Synthetic test files approved on pull request 42 by Chloe and by Xiaolong, who owns the semantic scorer (Lawrence was away; Chloe invited him to override).
**Branch:** `safi/keyword-only-duplicates`, from `construction/01-functional-design` at `b32ad42` (after pull request 41 merged).
**Decision source:** Lawrence's plan in pull request 42 (`aidlc-docs/construction/plans/u-01-keyword-only-duplicates-plan.md` on `lawrence/keyword-only-duplicates`).

## Decision being implemented

Two saves in the same course are compared by literal word overlap only (`literalOverlap` in `src/library/rules.ts`: shared words divided by the smaller word set). The semantic score is removed.

| Overlap | Outcome |
| --- | --- |
| at least 0.90 | merge: one document, the newer version current, the older bytes kept (**superseded by the review on pull request 45: flag instead**) |
| at least 0.70 and below 0.90 | flag: both documents stay separate and the library shows a review flag |
| below 0.70 | separate |
| different courses | separate, never merged or flagged |

Today the thresholds are unmeasured (`null`), so `compareWithinCourse` returns before comparing and nothing is ever merged or flagged. After this change, merging and flagging start happening after each successful text read.

## Review on pull request 45: flag-only for now

Xiaolong's review (2026-12-13) found that the overlap divides by the smaller word set, so a short page whose words all appear in a long syllabus scores 1.0 and merged, hiding the syllabus from search; two homeworks from one template scored 0.960 and merged. A revised syllabus scored 0.985, so a higher threshold does not separate these cases. He also found that a merge deleted the new document before `afterRead`, so its course facts (deadlines) were never built. Safi chose flag-only:

- [x] **Step 9.** Test first, then build course facts on the kept document (`compareWithinCourse` returns its id).
- [x] **Step 10.** Test first, then flag at 0.7 or more and never merge; turn the merge tests into flag tests; add the short-page and same-template homework cases (separate, flagged, searchable). `MERGE_AT` is removed; the `merge` decision stays in the type for when merging returns with a split action.
- [x] **Step 11.** README line 120 (no longer says the scorer is kept unwired), README library section, code summary, U-01 plan note, Safi's state line, audit.
- [x] **Step 12.** Typecheck and full suite on Node 22.23.3; real syllabus pair checked on a throwaway library (only the overlap and pass or fail recorded).

## Measurements behind the decision (from pull request 42, not repeated in tests)

Lawrence measured three real pairs on 2026-12-12: a lecture PDF against its slide deck (0.997), two years of the same recitation (0.985), and two versions of a syllabus (0.949). Unrelated files in the same course scored 0.22 to 0.57. These files are course material, so the tests use synthetic text built to the same overlaps instead (approved on pull request 42).

## Files

### Change

| File | Owner | Change |
| --- | --- | --- |
| `src/library/domain.ts` | Lawrence | Delete `SemanticScore`, `Thresholds`, `UNMEASURED_THRESHOLDS`; `SameDocumentDecision` becomes `separate`, `merge` or `flag`. |
| `src/library/rules.ts` | Lawrence | `MERGE_AT = 0.9`, `REVIEW_AT = 0.7`; `decideSameDocument({ sameCourse, overlap })`; delete the semantic branch and the null-threshold short circuit. `literalOverlap` unchanged. |
| `src/library/jobs.ts` | Lawrence | Remove `SemanticScorer`, `semanticScoreMissing` and the `scorer` and `thresholds` parameters; `compareWithinCourse` uses the new rule. Reword the flag message (no mention of a missing score). Keep: comparison once after a successful read only, merge keeps the newer version current and the older bytes readable, a flag never merges. |
| `src/library/main.ts` | Lawrence | Stop passing `semanticScoreMissing`. |
| `scripts/smoke-knowledge.ts` | Chloe | Call-site only: drop the two removed arguments from `createJobRunner`. Not in Lawrence's plan; needed so it still runs. |
| `tests/library/knowledge/build.example.test.ts` | Chloe | Call-site only, same as above. Not in Lawrence's plan. |
| `tests/library/no-model.example.test.ts` | Lawrence | Call-site only, same as above, and the test title no longer mentions a semantic score. Not in Lawrence's plan. |
| `tests/library/rules.example.test.ts`, `tests/library/rules.property.test.ts` | Lawrence | New signature; exact 0.9 and 0.7 boundaries (at the boundary merges or flags); different courses never merge or flag; empty text scores 0. |
| `package.json` | shared | Remove the `smoke:semantic` script line only, which runs a deleted file. Approved by Safi on 2026-12-12 and done; no dependency changed and the lockfile is unchanged. |
| `README.md` | shared | Library section: saving and duplicate detection need no Ollama; Ollama stays optional for Ask. Remove the semantic pair score instructions (the section around lines 87–102, including lines 92–96 that Xiaolong named) and the link to it. |
| `aidlc-docs/construction/u-01/code/code-summary.md` | shared | Library section only: the same-document rule is keyword only; the semantic scorer is gone. |
| `aidlc-docs/construction/plans/u-01-code-generation-plan.md` (holds the X and Y threshold TODOs) | Lawrence | Record the corrected rule and close the two threshold TODOs. |
| `aidlc-docs/aidlc-state.md` | shared | Only add or update Safi's line; keep every other line. |
| `aidlc-docs/audit.md` | shared | Append only; keep the 22 carriage-return bytes. |

### Add

| File | What it tests |
| --- | --- |
| `tests/library/duplicates.test.ts` | Real store and job runner, synthetic text only: (1) a pair at or above 0.9 in one course becomes one document, newer version current, both byte copies readable; (2) a pair between 0.7 and 0.9 stays two documents with a review flag and no merge; (3) a pair below 0.7 stays two documents with no flag; (4) the same high-overlap pair in two courses never merges or flags; (5) three synthetic pairs built to about 0.997, 0.985 and 0.949 all merge; (6) a failed text read triggers no comparison; (7) the runner needs no model or Ollama. |

### Delete

| File | Owner |
| --- | --- |
| `src/library/gateways/semantic-score.ts` | Xiaolong (pull request 21) |
| `scripts/smoke-semantic-score.ts` | Xiaolong |
| `tests/library/semantic-score.example.test.ts` | Xiaolong |
| `tests/library/semantic-score.property.test.ts` | Xiaolong |
| `tests/library/thresholds.later.test.ts` | Lawrence (its two `todo` cases move into `duplicates.test.ts` as real tests) |

### Not touched

Ask and its model gateway, MCP search and tools (`src/mcp/`), the extension (`src/extension/`), `src/library/server.ts`, and the lockfile.

## Steps

- [x] **Step 0.** Log the go-ahead on pull request 42 (Chloe and Xiaolong) and the start in `aidlc-docs/audit.md`.
- [x] **Step 1.** Write `tests/library/duplicates.test.ts` and the new rule tests first, with synthetic text only. Confirm they fail against the current code. (Before the change: 5 duplicate tests and 3 rule tests failed; the separate, cross-course and failed-read guards passed, since nothing is merged or flagged today.)
- [x] **Step 2.** Change `domain.ts` and `rules.ts` (keyword-only rule, 0.9 and 0.7).
- [x] **Step 3.** Change `jobs.ts` and `main.ts`; update the three call sites in Chloe's and Lawrence's files (arguments only).
- [x] **Step 4.** Delete the semantic scorer, its smoke script, its two test files, and `thresholds.later.test.ts`. The `smoke:semantic` line was already removed from `package.json` (approved by Safi).
- [x] **Step 5.** Check that no file under `src/` imports `semantic-score`, and that Ask's model gateway is unchanged.
- [x] **Step 6.** Run `npm run typecheck` and `npm test` (no `todo` left in the library suite) and the extension and MCP tests. Result on Node 22.23.3 / npm 10.9.9: typecheck clean; 67 test files, 693 passed, 0 todo, 0 failed (744 before, minus 68 deleted scorer tests, plus 15 duplicate tests and 2 more rule tests).
- [x] **Step 7.** Update the README library section, the code summary, the U-01 plan TODOs and Safi's state line; append the audit entries.
- [x] **Step 8.** Show Safi the diff, the deleted files and the check results. No push or pull request until Safi says "push".

## Acceptance (from pull request 42)

- `npm run typecheck` and `npm test` pass with no `todo` tests left in the library suite. The 5 word-index tests that already fail on the shared branch with Node 24's SQLite are reported separately.
- The three high-overlap synthetic pairs merge under the new thresholds.
- Saving and duplicate detection work with Ollama stopped.
- No file under `src/` imports `semantic-score`.
- Ask still answers through the model gateway when Ollama is running, and still returns saved passages when it is not.

## Questions open

1. Answered on pull request 42: synthetic files built to the same overlaps are acceptable (Chloe; Xiaolong confirmed as scorer owner).
2. Answered: Safi approved removing only the `smoke:semantic` script line (2026-12-12). Dependencies and lockfile unchanged.
3. Lawrence's plan does not list the three call sites in Chloe's and Lawrence's files; this plan changes only the arguments there.
