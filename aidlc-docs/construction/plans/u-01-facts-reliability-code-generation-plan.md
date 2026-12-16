# Facts reliability code generation plan

Branch `fix/facts-reliability`, from `9764564` (the pull request 64 merge).

Two changes, plus one that was measured, attempted, and withdrawn.

## What was measured first

| Question | Measurement |
| --- | --- |
| Does one page exceed the 60 s limit? | The ORIE 5340 grades table: 60 s (fail), 60 s (fail), 56 s (pass) warm; **117 s cold**. The answer is 12 facts, so the time goes on writing facts, not reading the page |
| Is batching the cause? | No. Splitting into one passage per call measured 18, 49, 26 and 4 s, but the same four passages return instantly when the answer holds no facts. The cost is the number of facts written, and a dense table is one passage anyway |
| Can a prompt line stop the late dates? | Yes. Current prompt: 6 facts, both the due and the late date for each item. With one added line: 3 facts, all correct |

## Scope

| Step | Change | Why |
| --- | --- | --- |
| 1 | A prompt line and a checker guard for late dates | The prompt line alone fixed the sample, but a small model can ignore an instruction, so the guard makes it deterministic |
| 2 | A posted-date guard | With passages split the Ed question post stands alone and the model reaches for the post timestamp. Caught in the live test |
| 3 | Warm the model at startup, and keep it resident | A cold load measured 117 s, longer than any request may take, so the first page after a restart is the one that fails |

Out of scope, recorded so it is not retried blindly:

- **One passage per request.** Built, measured, and withdrawn. It turns one call into N, so a 60-passage syllabus becomes 60 sequential calls and the worst case grows from four timeouts to 2N. It also does not help the page that motivated it, because a dense grades table is already a single passage. A page needing more than 49 s still fails either way.
- **A longer timeout.** 90 s passes a warm call, but a cold load is 117 s, so it moves the cliff rather than removing it.
- **The item menu**, the Gradescope table read by the rules, and quiz classification.

## Step 1: late dates

The prompt gains one line: a date after "late date" or "late" is not the deadline. The checker gains `dateIsLate`, which refuses a deadline fact whose own wording is a late date.

**It requires an earlier date on the line.** Without one, "Portfolio late date 15 DEC" is the item's own date, and main stored it. A line-scoped rule with no such requirement rejects that real deadline.

## Step 2: post timestamps

`dateIsPosted` refuses a date that is itself the timestamp of a relative-time phrase. The first version matched the phrase anywhere earlier on the line, which rejected "updated 1 month ago: the essay deadline is Nov 13". The rule now requires the date to follow the phrase directly, with only spacing and punctuation between, so a deadline mentioned on the same line as a past change is kept.

## Step 3: warm-up

`warmUpOllamaModel` loads the model at startup, in the background, with the same `num_ctx` the real requests name, so it loads the instance they will use. `keep_alive` is a gateway option defaulting to 30 minutes, because Ollama's five-minute default is shorter than a study session and a cold reload costs more than a call. A failed warm-up is silent: a model that is not running is the same as one that is not installed.

## Tests

| Area | Test |
| --- | --- |
| Late copy | A model deadline whose wording is a late date, after a real due date, is refused |
| Late date alone | "Portfolio late date 15 DEC" and "late due date:" are kept |
| Post timestamp | A date that is the timestamp of a relative-time phrase is refused |
| Past change | Five phrasings where a relative phrase sits earlier on the line keep their deadline |
| Prompt | The late-date instruction is in `FACT_PROMPT` |
| Warm-up | Posts one token with the request's context and `keep_alive`; reports a missing model without throwing; real requests carry `keep_alive` |

## Live result, seven real pages, one page at a time

| Page | Before this branch | After |
| --- | --- | --- |
| ORIE 5340 grades | 0 facts, 60 s timeout | unchanged: still 0 with a cold model |
| Ed Discussion | 4 rule + 4 model facts, **3 conflicts** | **4 rule + 1 model, 0 conflicts** |
| Gradescope | 5 model facts, late dates refused | 5 model facts, late dates refused |
| ORIE 5980 home | 2 facts | 2 facts |
| ORIE 5980 Oct 28 | 1 fact | 1 fact |
| ORIE 5980 syllabus | 0 facts | 0 facts |

The Ed conflicts are gone, which is the change this branch makes. The grades page still needs a warm model and a page it can finish inside one call; that is the table work.

## Known limits

- **A page whose single request still needs more than 49 s fails that request.** The warm-up makes the first call cheaper, not a dense table smaller. Bounding that needs the table read by the rules, not by the model.
- **The warm-up adds a load at startup.** About two minutes of model loading in the background on a cold machine. It does not block the server but does use memory, and `keep_alive` holds the model for 30 minutes after the last request.
- **`keep_alive` is a gateway option, not a setting.** It can be passed, but nothing reads it from the environment yet.

## Verification

```bash
npm run typecheck
npm test
npm run build:ui
npm run build:extension
```
