# U-01 Knowledge Smoke Test With the Real Model (Step 12)

**Run:** 2026-12-09 UTC (2026-12-08 local) on Chloe's Mac (macOS 26.4, Node v22.21.0, Ollama 0.40.21, `gemma3:4b`).
**Branch:** `chloe/extraction`, after merging `construction/01-functional-design` with PR 19 (`createOllamaGateway`).
**Commands:** `npm run smoke:gateway` (Xiaolong's) and `npm run smoke:knowledge` (`scripts/smoke-knowledge.ts`, new in Step 12).

The knowledge smoke test uses synthetic course text in a temporary library that is deleted afterwards. It prints what the model returned and does not decide pass or fail. Times include the first model load.

## Input

- Courses: `info-5940` "INFO 5940 Applied Machine Learning" and `cs-5110` "CS 5110 Algorithms".
- `syllabus.txt`, filed in INFO 5940: meeting times; "Assignment 2 is due November 20, 2026."; "The midterm exam is on October 15, 2026 in Statler Hall 185."; "Reports are due December 16, 2026." for the final project.
- `announcement.txt`, filed in INFO 5940: "Assignment 2 has moved from November 20 to November 22, 2026."
- An unfiled copy of the syllabus.

Both filed files were read by the job runner, and `buildFacts` ran through the Step 9b hook with the real gateway and role `unknown`.

## Results

| Check | Time | What came back |
| ----- | ---- | -------------- |
| `smoke:gateway` course | 9.3 s | `ok`, `2026-12-16`, correct passage |
| `smoke:gateway` unfiled | 1.6 s | `ok`, `smoke-course` |
| `smoke:gateway` missing model | — | `unavailable` |
| Facts, syllabus | 17.6 s | 3 facts saved: `assignment-2:deadline` 2026-11-20 (rule), `final-project:deadline` 2026-12-16 (model), `midterm:exam-date` 2026-10-15 (model). 1 model fact rejected. |
| Facts, announcement | 5.4 s | 1 fact saved: `assignment-2:deadline` 2026-11-22 replacing 2026-11-20 (rule). The model's copy was the same fact, so it was kept once as the rule fact. |
| Conflicts read | 10 ms | `notBuilt` empty. `assignment-2:deadline` is a `conflict` with both values. `final-project:deadline` and `midterm:exam-date` apply. |
| Summary, syllabus | 9.7 s | `drafted`, citing passage 0. Correct on every date, time, and place. |
| Filing, unfiled copy | 3.1 s | `suggested` INFO 5940, citing passages 0 and 1. Correct. |

## Wrong answers and gaps

1. **Wrong kind, rejected.** The model returned `{ subject: "Midterm", kind: "exam-place", value: "2026-10-15" }`, a date given as a place. The Step 9 check rejected it ("\"2026-10-15\" is not in passage 0."), so it was not saved. The check worked as designed.
2. **Exam place missed.** Neither the model nor the rule path saved "Statler Hall 185" as `midterm:exam-place`. The rule path only finds deadline sentences, and the model's only place answer was the wrong one above. The exam date was saved.
3. **The moved deadline is a conflict, not an update.** Both Assignment 2 sources are role `unknown` (Decision 7), so the announcement's `replaces` does not settle it, and both values are shown. This is the agreed result until there is a real source signal.
4. **Summary repeats itself.** The last sentence restates the group project. It is still correct and cites its passage.
5. **Quotes are whole passages.** Passages are cut at paragraph breaks with a length cap (Step 4), so on a short file a fact's quote is the whole passage, not the single sentence. The citation is correct; it is just coarse.
6. **Speed.** The first call took 17.6 s, including loading the model. Later calls took 3–10 s. Facts run after the read in the background, so saving is not slowed.

## What changed in Step 12

- `src/library/main.ts`: the after-read hook uses `createOllamaGateway({ model: process.env.OLLAMA_MODEL ?? "gemma3:4b" })` in place of `modelNotConnected`. With Ollama off or the model missing, the gateway answers `unavailable` and only rule facts are saved, as before.
- `scripts/smoke-knowledge.ts` and the `smoke:knowledge` script in `package.json`.
- Summaries and filing suggestions are still not called from the running library (Step 11 question on issue 14). The smoke test calls them directly.
