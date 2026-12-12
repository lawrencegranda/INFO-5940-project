# U-01 Duplicate detection: keyword only

**Stage:** Construction / Code Generation, correction to the library slice
**Unit:** U-01 Local Course Copilot
**Status:** Decision recorded by Lawrence on 2026-12-13. This pull request contains the plan only. No application code is changed here; the implementation is for Safi to take over.
**Base:** `construction/01-functional-design` at `32301a1`
**Supersedes:** the semantic half of `decideSameDocument`, the unmeasured X and Y thresholds, and the two `todo` tests in `tests/library/thresholds.later.test.ts`.

## Decision

Remove semantic similarity from duplicate detection completely. Two saves are compared by literal word overlap inside the same course, and nothing else. Three outcomes:

| Word overlap | Outcome | Student sees |
| --- | --- | --- |
| **>= 0.90** | **merge** | One document. The newer version is current and the older bytes remain readable. |
| **0.70 to 0.90** | **review flag** | Both documents stay separate, and the library shows a review flag. |
| **< 0.70** | **separate** | Nothing happens. |

`literalOverlap` stays as it is: the size of the intersection of the two word sets divided by the smaller set.

## Why

Measured on the course files that motivated the check, on 2026-12-12 (word overlap; semantic scores from the configured `nomic-embed-text` scorer):

| Pair | Same words | Semantic today |
| --- | --- | --- |
| Lecture 15 PDF vs its PPTX (same lecture) | **0.997** | missing (20k characters, over the 2,048-token window) |
| Recitation 6, 2026 vs older copy | **0.985** | 1.000 |
| INFO 5940 syllabus, Sep 12 vs Nov 17 revision | **0.949** | missing (14k characters, over the window) |
| Unrelated files in the same course | 0.22 to 0.57 | not needed |

- A single cutoff of 0.90 keeps all three real duplicate pairs and rejects every unrelated pair. 0.70/0.90 leaves a review band that no unrelated pair in the sample entered.
- The semantic path needs a 274 MB model and a running Ollama service. Its 2,048-token window means every document longer than about 8 KB of text gets no score, and the current rule then **flags instead of merging an exact duplicate**.
- Word overlap alone already separated the sample cleanly. The semantic score added a dependency, a download, and a failure mode without changing a decision on these files.
- The course gate already prevents cross-course matches, which is where paraphrased boilerplate (two syllabi from different courses) would otherwise be a risk.

## Changes to make (the implementing PR)

### 1. Domain types (`src/library/domain.ts`)

- Delete `SemanticScore`, `Thresholds`, and `UNMEASURED_THRESHOLDS`.
- Reduce `SameDocumentDecision` to `{ kind: "separate" | "merge" | "flag" }`; the `not-measured` case no longer exists.
- Add the two constants next to the decision type or in `rules.ts`: `MERGE_AT = 0.9`, `REVIEW_AT = 0.7`.

### 2. Rule (`src/library/rules.ts`)

- `decideSameDocument` takes `{ sameCourse, overlap }`.
- Returns `merge` at `overlap >= 0.9`, `flag` at `overlap >= 0.7`, otherwise `separate`; and `separate` when `sameCourse` is false.
- Delete the semantic branch and the null-threshold short circuit.

### 3. Job runner (`src/library/jobs.ts`)

- Remove the `scorer` and `thresholds` parameters from `createJobRunner` and `runJob`, and remove their use in `compareWithinCourse`.
- `compareWithinCourse` calls the rule with `sameCourse: true` and the measured overlap; keep the existing merge and flag messages, rewording the flag text so it says the files share many words and were not combined, without mentioning a missing score.
- Remove `SemanticScorer` and `semanticScoreMissing`.
- Behaviour to preserve: comparison runs once after a successful read (not after a failed one), the merge keeps the newer version current and the older bytes readable, and a flag never merges.

### 4. Delete the semantic path

- `src/library/gateways/semantic-score.ts`
- `scripts/smoke-semantic-score.ts`
- The scorer construction in `src/library/main.ts`
- Confirm nothing in `src/mcp/` or `src/library/server.ts` imports them. Ask's answer model (the separate model gateway) is **not** touched.

### 5. Tests

- Delete `tests/library/semantic-score.example.test.ts`, `tests/library/semantic-score.property.test.ts`, and `tests/library/thresholds.later.test.ts`.
- Replace the two `todo` cases in `thresholds.later.test.ts` with a real database test file, `tests/library/duplicates.test.ts`:
  1. A pair above 0.9 in the same course becomes one document; the newer version is current; both byte copies exist and open.
  2. A pair between 0.7 and 0.9 keeps two documents and adds a review flag; nothing is merged.
  3. A pair below 0.7 stays two unremarkable documents with no flag.
  4. The same pair across two courses never merges or flags.
- Update `tests/library/rules.example.test.ts` and `rules.property.test.ts` for the new signature, including the exact 0.9 and 0.7 boundaries (>= merges / flags) and empty text scoring 0.

### 6. Documentation and AI-DLC

- `aidlc-docs/construction/u-01/code/code-summary.md`: same-document rule is keyword only.
- `README.md` library section: no Ollama needed for saving or duplicate detection; Ollama stays optional for Ask.
- `aidlc-docs/audit.md`: append the decision entry (Lawrence, 2026-12-13) and the implementation entries; keep the file append-only and preserve existing bytes.
- `aidlc-docs/aidlc-state.md` and the U-01 plan: record the corrected rule and close the two threshold TODOs.

## Acceptance

- `npm run typecheck` and `npm test` pass with **no `todo` tests left** in the library suite.
- The three real pairs above are exercised in a test: each merges under the new thresholds.
- Saving and duplicate detection work with Ollama stopped.
- No file under `src/` imports `semantic-score`.
- Ask still answers through the model gateway when Ollama is running, and still returns saved passages when it is not.

## Not in scope

- The Ask answer model, MCP search, the extension capture path, and the Canvas file-download problem (tracked separately in PR #41).
- Replacing keyword matching with a cheaper embedding model later. If that happens it is a new, optional signal behind a flag, never a prerequisite for a decision.

## Open point for the implementer

`literalOverlap` is quadratic only in the smaller word set and is called once per earlier document after each successful read. No caching is needed at the current scale; note in the PR if a course with hundreds of files shows otherwise.
