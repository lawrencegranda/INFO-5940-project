# Facts reliability code generation plan

Branch `fix/facts-reliability`, from `9764564` (the pull request 64 merge).

Two changes. Two other changes were built, reviewed, and withdrawn.

## What was measured first

| Question | Measurement |
| --- | --- |
| Does one page exceed the 60 s limit? | The ORIE 5340 grades table: 60 s (fail), 60 s (fail), 56 s (pass) warm; **117 s cold**. The answer is 12 facts, so the time goes on writing facts, not reading the page |
| Is batching the cause? | No. Splitting into one passage per call measured 18, 49, 26 and 4 s, but the same four passages return instantly when the answer holds no facts. The cost is the number of facts written, and a dense table is one passage anyway |
| Does a prompt line stop the late dates? | Yes. Current prompt: 6 facts, both the due and the late date for each item. With one added line: 3 facts, all correct. Re-measured on the real Ed thread with the model: 4 rule facts, 0 model facts, **0 conflicts** |

## Scope

| Step | Change | Why |
| --- | --- | --- |
| 1 | One prompt line: a date after "late date" or "late" is not the deadline | Measured to remove the Ed conflicts on its own |
| 2 | Warm the model at startup, and keep it resident | A cold load measured 117 s, longer than any request may take, so the first page after a restart is the one that fails |

## Step 1: the prompt line

`FACT_PROMPT` gains one sentence. Measured on the real Ed thread with `qwen3-vl:8b-instruct`: without it the model reported both the due and the late date for HW 8, HW 9 and HW 10, which precedence then showed as three conflicts. With it, the model reported no extra dates and the page has none.

**No checker guard ships with it.** A guard was built, in three rounds, and withdrawn each time after review. The reason is in "Withdrawn" below.

## Step 2: warm-up

`warmUpOllamaModel` loads the model at startup, in the background, with the same `num_ctx` the real requests name, so it loads the instance they will use. `keep_alive` is a gateway option defaulting to 30 minutes, because Ollama's five-minute default is shorter than a study session and a cold reload costs more than a call. A failed warm-up is silent: a model that is not running is the same as one that is not installed.

Verified: with no Ollama listening the call returns `false` in 15 ms, no timer holds the process open, and no unhandled rejection reaches startup.

## Withdrawn, with the reason

**One passage per request.** Built, measured, withdrawn. It turns one call into N, so a 60-passage syllabus becomes 60 sequential calls and the worst case grows from four timeouts to 2N. It also does not help the page that motivated it, because a dense grades table is already a single passage.

**The late-date and posted-date checker guards.** Built in three rounds, each one rejected by review for a reason that held:

1. Line-scoped `dateIsPosted` rejected real deadlines and deleted a stored fact on rebuild.
2. Requiring the date to follow the phrase directly still rejected `extended 2 days ago; Nov 13 is the new deadline`, `changed last week: Nov 13`, and `as of yesterday, Nov 13`.
3. Even the sentence-break version accepted four Ed post-timestamp shapes that the fixture did not cover.

The pattern is the same each time: a guard that is narrow enough to be safe is too narrow to catch the real page, and wide enough to catch the page rejects real deadlines. A rejection is not harmless either, because `buildFacts` saves a partial set and `saveFacts` deletes the document's previous rows, so a false rejection silently drops a fact that was already stored. That is a pre-existing property of the build, and it makes any new rejection costly.

The prompt line does the semantic work without that risk: if the model ignores it, the old behaviour returns, and nothing is deleted.

## Tests

| Area | Test |
| --- | --- |
| Prompt | The late-date instruction is in `FACT_PROMPT` |
| Warm-up | Posts one token with the request's context and `keep_alive`; reports a missing model without throwing; real requests carry `keep_alive` |

## Live result, seven real pages, one page at a time

Model `qwen3-vl:8b-instruct`, warmed first.

| Page | Before | After |
| --- | --- | --- |
| Ed Discussion | 4 rule + 4 model facts, **3 conflicts** | **4 rule facts, 0 conflicts** |
| ORIE 5340 grades | 0 facts, 60 s timeout | unchanged, 60 s timeout |
| Gradescope | 5 model facts | 60 s timeout on this run |
| ORIE 5980 home | 2 facts | 2 facts |
| ORIE 5980 Oct 28 | 1 fact | 1 fact |
| ORIE 5980 syllabus | 0 facts | 0 facts |

## Known limits

- **The grades and Gradescope pages still exceed 60 s and save nothing.** Bounding a dense table needs the table read by the rules, not by the model.
- **The late-date behaviour depends on the model obeying a prompt line.** Measured to work on the Ed thread, but it is a soft constraint. The hard guard was withdrawn for the reason above.
- **A partial rejection can still delete a stored fact.** Pre-existing in `buildFacts` plus `saveFacts`, not introduced here, but worth its own change before any guard is added.
- **The warm-up adds a load at startup.** About two minutes of model loading in the background on a cold machine, and `keep_alive` holds the model for 30 minutes after the last request.

## Verification

```bash
npm run typecheck
npm test
npm run build:ui
npm run build:extension
```
