# Facts reliability code generation plan

Branch `fix/facts-reliability`, from `9764564` (the pull request 64 merge).

Three changes, each measured on real course pages before it was written.

## What was measured first

| Question | Measurement |
| --- | --- |
| Does one page exceed the 60 s limit? | The ORIE 5340 grades table: 60 s (fail), 60 s (fail), 56 s (pass) warm; **117 s cold**. The answer is 12 facts, so the time goes on writing facts, not reading the page |
| Is batching the cause? | The same four passages return instantly when the answer has no facts. One passage per call: 18 s, 49 s, 26 s, 4 s, total 97 s, and 13 facts instead of 12 |
| Can a prompt line stop the late dates? | Yes. Current prompt: 6 facts, both the due and the late date for each item. With one added line: 3 facts, all correct |
| Does the model use an item id when offered? | Not with the current wording (0 of 6). With insistent wording it did (3 of 3). The item menu is held back for that reason, not for this one |

## Scope

| Step | Change | Why |
| --- | --- | --- |
| 1 | One passage per model request | Bounds each call. The slowest single call measured 49 s, inside the existing 60 s |
| 2 | One retry per failed passage, and stop after two in a row | A slow passage costs only that passage; a model that is down is not paid for on every passage |
| 3 | A prompt line and a checker guard for late dates | The prompt line alone fixed the sample, but a small model can ignore an instruction, so the guard makes it deterministic |
| 4 | A posted-date guard | With passages split, the Ed question post stands alone and the model reaches for the post timestamp. Caught in the live test |
| 5 | Warm the model at startup, and keep it resident | A cold load measured 117 s, longer than any request may take, so the first page after a restart is the one that fails |

Out of scope: the item menu, the Gradescope table read by the rules, and quiz classification.

## Step 1 and 2: one passage per request

`draftFacts` builds one request per passage instead of fitting as many passages as possible into four requests. A passage larger than the context is still divided, keeping its passage id, so a fragment can be cited.

A failed call is retried once. Two failures in a row mean the model is down, so the loop stops rather than paying a timeout for every remaining passage. Rule facts are saved either way, and the error text is unchanged.

## Step 3: late dates

The prompt gains one line: a date after "late date" or "late" is not the deadline. The checker gains `dateIsLate`, which refuses a deadline fact whose own wording is a late date. Both together: the instruction does the semantic work, the guard makes it reliable.

## Step 4: post timestamps

`dateIsPosted` refuses a date that follows a relative-time phrase on its own line (`2 months ago`, `last month`, `yesterday`). Found by the live test: with the Ed question post alone in a passage, the model reported `Oct 27, 2026` as the deadline for HW 8, HW 9 and HW 10.

## Step 5: warm-up

`warmUpOllamaModel` loads the model at startup, in the background, with `keep_alive` of 30 minutes. Real requests also send `keep_alive: 30m`, because Ollama's five-minute default is shorter than a study session and a cold reload costs more than a call. A failed warm-up is silent: a model that is not running is the same as one that is not installed.

## Tests

| Area | Test |
| --- | --- |
| Per passage | Two passages produce two requests, each with one passage, in order |
| One failure | A single failed passage is retried and the run continues |
| Model down | Two failures in a row stop the run instead of trying every passage |
| Retry | A failed call is retried once and the answer is kept |
| Late date | A model deadline whose wording is a late date is refused |
| Late date prompt | The instruction is in `FACT_PROMPT` |
| Post timestamp | A date after a relative-time phrase is refused as a deadline |

## Live result, seven real pages, one page at a time

| Page | Before this branch | After |
| --- | --- | --- |
| ORIE 5340 grades | 0 facts, 60 s timeout | **13 facts, 62 s** |
| Ed Discussion | 4 rule + 4 model facts, **3 conflicts** | **4 rule + 1 model, 0 conflicts** |
| Gradescope | 5 model facts, late dates refused | 5 model facts, late dates refused |
| ORIE 5980 home | 2 facts | 2 facts |
| ORIE 5980 Oct 28 | 1 fact | 1 fact |
| ORIE 5980 syllabus | 0 facts | 0 facts |

## Known limits

- **One conflict remains on the grades page:** `final-project` has both `2026-12-20` (the due date) and `2026-12-15` (the submitted time, on the line "Dec 15 at 10:27am"). Splitting by passage makes the model more likely to report the submitted column. The distinguishing signal is the wording: the due column says "by", the submitted column says "at". That is Canvas-specific and belongs with the table work, not here. On `main` this page saved no facts at all, because the batched call took 94 s against a 60 s limit, so nothing surfaced the conflict.
- **A page whose passage needs more than 49 s still fails that passage.** The retry gives it a second chance; a machine slower than this one may need the limit raised.
- **The warm-up adds a load at startup.** On a cold machine that is about two minutes of model loading in the background, which does not block the server but does use memory.

## Verification

```bash
npm run typecheck
npm test
npm run build:ui
npm run build:extension
```
