# Model and Search - Delivery and Review Status

Steps 1-11 and 13 are approved and merged. Step 12 is below. Older sections are dated records of earlier deliveries.

## Step 12 - Checks on the merged branch

December 12, on `construction/01-functional-design` at `32301a1`, which includes PRs #30, #34, #35, #36 and #37. Node 22.23.3, npm 10.9.9, Apple M2 Pro.

### Tests

- After a clean `npm ci`, `npm test` passed 729 tests with 2 threshold todos (68 files passed, 1 skipped). Typecheck and the whitespace check passed.
- With PR #32 (`5dd7530`) merged locally, 734 tests passed with 2 threshold todos, and typecheck passed. The five extra tests come from PR #32.
- `npm run smoke:gateway` and `npm run smoke:semantic` passed with `gemma3:4b` and `nomic-embed-text:latest`.

### Running app

`npm start` ran with an empty library. Two synthetic pages were imported through the Import screen. Other synthetic files and renderings of the two `course-materials/` documents were saved through `POST /saves`. For the second run, the app was restarted on the same library with its connection to Ollama blocked.

| Check | Model on | Model unreachable |
| --- | --- | --- |
| All-words search, and the partial match for "When is Assignment 2 due?" | Right passage | Same results |
| PDF hit | Page 2, as expected | Same |
| Same question in two courses | Each course returns its own file | Same |
| File moved to another course | Found only in the new course | Found in the new course after restart |
| Fetch a passage through another course | Listed in `missing` | Same |
| Damaged PDF | Two attempts, then a recorded reason | Same |
| Ask, with evidence | Correct answer that cites the saved passage | Matching passages, and the screen says the model is not available |
| Ask, with no match | `no-evidence` | `no-evidence` |
| New file saved | Read and searchable | Read and searchable |
| `search_course` through the MCP server | Same references as `/hits` | Same |

The two-course, cross-course fetch, damaged PDF and MCP rows were run again in both columns after review, on a new empty library. Search took 1-14 ms. The MCP server was called by a small test client, not by Codex CLI. The Chrome extension was not part of this check.

### Found, not changed here

1. **Ask is slow while new files are being processed.** Ask took 2-3 seconds for a short course and up to 12 seconds for a longer document. Right after files were saved it took 32 and 42 seconds, because the model was still drafting facts from them. The gateway stops waiting after 60 seconds, and Ask then returns only passages. For a demo, save the files a few minutes before asking.
2. **A deadline can stay missing after the model returns.** With the model unreachable, only the date rules run. They did not recognize "Lab report 4 is due December 15, 2026". After a restart with the model on, the date was still missing from `GET /deadlines`, and `notBuilt` was empty. A similar file saved with the model on gave the right date. The file can still be found by search. The rule part is fixed in PR #43, so "Lab report 4" is now found without the model. Building facts again when the model returns is open (Question 6 in the extraction plan). Until then, start Ollama before importing files.
3. **An answer can copy a long passage.** "How many points is the mid-semester milestone worth?" returned 593 characters copied from the page. They include the right number and cite the right passage.

## Step 13 - Keyword fallback

Under [Issue #29, section 3](https://github.com/lawrencegranda/INFO-5940-project/issues/29), `searchCourse` first searches for all query words, including common English words. It returns any hits in their original order. Only a successful search with zero valid hits and at least two distinct words can retry. The retry ignores common English function and question words, counts ASCII case variants once and skips the query if no words remain. An unavailable index never triggers a retry.

Before filtering function words, the retry strips attached English suffixes (`'s`, `'m`, `'d`, `'ll`, `'re`, `'ve`) and removes whole negative contractions such as `don't`, `can't` and `isn't`. It accepts both straight and curly apostrophes. A suffix cannot supply a second distinct word. Standalone letters such as the D in "Section D" remain searchable. The retry stays within the original 32-word limit.

Partial matches are ordered by the number of distinct remaining words found across the document, highest first, then by FTS5 rank and document ID. Both passes use quoted literal words, current course membership, the selected read, and the same limits and evidence references. A missing word is normal during the retry. A mismatch between the indexed body and the selected read still makes the affected course unavailable.

The Step 13 property compares complete all-words results with the original FTS5 ordering on generated course files. A route test checks that `/hits` and Ask return the same evidence for the assignment due-date question with the model disconnected.

## PR #23 review snapshot - December 9 (historical)

Lawrence approved Steps 7-10 on December 10, and PR #23 was merged the same day.

**Owner:** Xiaolong (M-06, M-08). Steps 1-5 are delivered through PRs #18/#19/#21. Lawrence [approved Step 6 at `c0e9174`](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7569422348) and permitted Steps 7-10 and Step 12 preparation on PR #23. PR #23 contains that expanded scope and awaits his broader review; it is not merged. Step 11 remains pending. The pushed correction baseline `e69b761` passed 392 tests with 2 threshold todos, typecheck and whitespace checks. The schema-isolation follow-up in `52a86d6` is published on PR #23 and passes 400 tests with 2 threshold todos, typecheck and whitespace checks. X/Y remain unmeasured and the scorer unwired. This is a partial U-01 delivery, not completed code generation or Build and Test for the unit.

## Published correction baseline and local follow-up

The published `e69b761` corrections use NFC-aligned query/index text and FTS-selected representative passages, and recoverable index failure/backfill state. The index keeps one FTS5 row per document; only derived revision/completion and dirty-document metadata tables are added. Per-term document FTS highlights map onto the current read's passage boundaries, including cross-passage matches, without a second text index or JavaScript folding approximation. Preview offsets map back to the unchanged original passage. Existing table schemas are unchanged, and the index never writes stored passages: a successful read saved before passages existed (before December 6) stays unsearchable until its text is read again. Queries remain read-only.

Failure recovery uses bounded store refresh/manual-rebuild attempts (at most two) and preserved successful extraction status; document reads are unchanged, and dirty-document failures show as `index_unavailable` for the affected document's current course. True global FTS/schema failures or an incomplete whole-index fill can affect all courses. A failed search read answers only that query. A save or merge never refills the whole index; a refill runs at startup, from the background text-read job or from an explicit refresh/rebuild. Initial/revision builds use a completed marker; dirty-document failures persist separately. Startup checks source/index IDs to recover missed hooks or failed marker writes, and clean startup performs no writes. Existing text-read retry and explicit index refresh/rebuild remain recovery paths; no new job kind or extraction retry policy is introduced.

### Schema-isolation follow-up — published in PR #23

The pushed baseline has a reproduced `schemaReady` latch: a transient schema-check failure during one document refresh can keep otherwise healthy courses unavailable until a later writer initialization succeeds. The verified local correction retains previously confirmed readiness after inconclusive lookup errors and invalidates it immediately when a required table or state singleton is positively missing. It adds no query-time repair or whole-index refill to saves/merges. Step 11, Lawrence's broader review and combined Iris runtime validation remain open.

- `tests/library/word-index-initialization.example.test.ts` adds eight cases. The two temporary-lookup cases failed on the old code; all eight pass after the fix, including missing-schema guards and first initialization failure.
- Focused initialization/failure/store-recovery tests: **31 passed**. Full `npm test`: **400 passed, 2 threshold todos**, 41 files passed and 1 skipped, on Node 22.23.3/npm 10.9.9.
- The README model/search command now covers **80 passing tests across nine files**. `npm run typecheck` and `git diff --check` pass. These results validate the application correction published in `52a86d6`; shared integration remains pending.
- Independent source/test review found no further issue in this change. Stored passages, existing document reads, protected owner files, dependency manifests and thresholds remain unchanged.

### Published-baseline validation — e69b761

- `npm test`: **392 passed, 2 threshold todos**, 40 files passed and 1 skipped, on Node 22.23.3/npm 10.9.9. The normal suite uses synthetic fixtures and requires no running model.
- At the pushed baseline, the model/search subset contained **72 passing tests across eight files**, including 17 focused index-failure/recovery examples and six store-level recovery examples. The README glob also includes the eight verified local initialization regressions; the updated 80-test combined result is recorded above.
- `npm run typecheck` and `git diff --check` pass. The expanded fast-check properties pass with seed `20261209` and shrinking; the other existing suite seeds are unchanged.
- Regressions cover Unicode normalization/casing, original-source preview offsets, cross-passage phrases, actual FTS read/write failures, bounded retries, failed initial fill/reopen, metadata-write failures, missed source hooks, healthy no-write startup, current-course isolation, one-document save/merge index work, a single failed query without lasting effect, and untouched pre-passage reads.
- The generated property found a pinned-runtime FTS `MATCH` numeric-rowid binding issue: highlighting could select a different matching document. Highlighting now uses string document/version/read predicates, and the minimized two-document/reversed-passage case is an example regression.
- The partial PBT scope remains pure transformations, exact source round trips and reference/versioning invariants; realistic generated libraries, Unicode inputs, deterministic seeds and shrinking remain in the normal test command. Optional Security/Resiliency extensions remain disabled. This is a local code-review correction, not U-01 or final Build and Test completion.

The latest Lawrence instructions override older wiring intentions: keep `server.ts`, `jobs.ts`, `main.ts`, `course-gate.ts`, package and lockfile unchanged; do not merge Iris's branch or enable scoring/thresholds. Audit entries from PR metadata updates and corrections are preserved on `xiaolong/model-search` as part of PR #23; shared integration remains pending.

## Historical gateway delivery — December 7–8

`createOllamaGateway` from `src/library/gateways/ollama.ts` implements the published `ModelGateway` without changing its contract or fake. It sends selected evidence to one configured local Ollama generation model and returns schema-validated data with model identity. The gateway has no database, retrieval, save, filing, job-retry or action capability. Callers own factual support, actual course membership, reference validation and existing-course suggestions.

The adapter uses `POST /api/generate`, `stream: false`, a separate system instruction that marks passages as untrusted data, and the caller's schema as `format` and prompt context. Internal `validate.ts` uses pinned Ajv 8.20.0, synchronous draft-07, strict keywords/formats, local references, and no data coercion/defaults/property removal. Remote references, unsupported dialects and asynchronous schemas fail safely. Requests and output are not repaired or silently truncated.

Transport/model-missing/timeout/cancellation failures return `unavailable`; callers use their no-model path. Invalid generated JSON, schema mismatch, incomplete generation, malformed envelopes and oversized/invalid UTF-8 responses return `invalid_output`; callers show an error. Invalid caller requests/schemas also return `invalid_output`, because the published union has no separate caller-error status. Invalid adapter settings return `unavailable`. Reasons contain no raw source, output or exception details.

Defaults: `http://127.0.0.1:11434`, `gemma3:4b`, 60-second full network-operation timeout, 256 KiB UTF-8 request cap, 1 MiB UTF-8 response-envelope cap, 2,048 output tokens and a 16,384-token context length for the prompt and answer together. Options configure those values, injected fetch and a cancellation signal. Only literal HTTP loopback origins are allowed, with no redirects, model pulls, retries or provider fallback. Protective defaults are not measured performance targets. CPU work on caller-supplied schemas is synchronous; the timer is a network-operation deadline, not CPU isolation.

## Validation

- Node 22.23.3, npm 10.9.9; PR #19's validation after the December 8 ordering correction: **203 passed, 2 threshold todos**, 25 files passed and 1 skipped. `npm run typecheck` and whitespace checks passed. The original gateway-only handoff reported 200 passed; the Step 5 combined results appear below.
- Seven original fake examples, 50 real-adapter examples and three generated properties pass. Properties cover evidence/response JSON preservation and schema type rejection, 50 cases each, seed 20261207 with shrinking. Other existing properties reported seeds 20261205/20261207.
- The full run exposed an existing knowledge-fixture date dependency after UTC midnight. Its helper now freezes only Date while the initial job runs, then restores the clock, without changing production date behavior. The property harness timeout is 15 seconds to allow 50 schema compilations under parallel workers.
- An independent review found a transport resolving after timeout could retain a late response body. The adapter now cancels it before reading; a regression covers the case.
- `npm run smoke:gateway` calls this application adapter with synthetic evidence. Final observed `gemma3:4b` results: course date `2026-12-16`, passage `smoke-passage-1`, `ok` in 1,933 ms; unfiled suggestion `smoke-course`, `ok` in 844 ms; nonexistent model `unavailable`. An earlier run took 5,233/1,244 ms. These few observations do not establish factual accuracy, target latency or full-source acceptance.
- `npm audit --omit=dev`: zero reported production vulnerabilities. The existing Vitest 4.0.15 development dependency still reports one critical and one moderate finding (UI/mock-server advisories). This delivery did not upgrade the shared test stack; tests use `vitest run`, not its UI server.

## Team integration and remaining work

The INFO 5940 group received the exact gateway paths and dependency intent before editing. The shared branch was refreshed at `6ce9e0b`; Ajv was added with npm while retaining `linkedom`, `pdfjs-dist` and `@types/node ^26`. Lawrence approved the dependency diff, and PR #19 integrated it into the shared branch. The audit retains the complete shared prefix and appends personal entries only. `aidlc-state.md` remains owned by Lawrence.

Import `createOllamaGateway` from `src/library/gateways/ollama.ts`; run `npm ci` then `npm run smoke:gateway` with the local model installed. `OLLAMA_MODEL` selects the smoke model. The normal regression suite does not require Ollama. README records the defaults and status behavior.

Gate 2 delivered the callable generation adapter; Chloe owns facts/summaries/filing integration. The gateway and Nomic pair scorer are merged through PRs #19/#21 at shared `dbcfacb`. Step 6 is approved, while the published FTS/search work and Step 12 preparation in PR #23 await broader review. Step 11 real-source integration, hybrid retrieval and actual Codex MCP acceptance remain open. X/Y stay unmeasured, the scorer stays unwired, and Operations has not started. Facts' passage references remain a cross-module integration check.

## Applicable workflow rules

INFO5940-01/03/04/05/07 apply: approved-plan implementation, English neutral audit input, local model, code outside documentation, real-model availability and bounded handoff evidence. INFO5940-02/06 are historical Inception gates (N/A here). Partial PBT-02/03/07/08/09 are covered by the generated serialization/schema properties, fast-check dependency, shrinking, recorded seed and inclusion in `npm test`. Disabled Security/Resiliency extensions remain disabled. The full-unit README trial, video, peer evaluation and stage-completion approval are later work.

## December 8 ordering correction

Following [Lawrence's request and dependency approval](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7522911494), `latestSuccess()` changes only `ORDER BY created_on, id` to `ORDER BY created_on, rowid`. Same-day text/search selection now agrees with `listCitablePassages`; later unusable reads do not replace the latest success. The date remains the primary sort key. This adds no column/migration or stable-ID projection.

`tests/library/latest-success.example.test.ts` controls only extraction read UUIDs so lexical order is deliberately opposite insertion order. The old query failed two of the three tests; the fixed query passes all three. They also cover later partial/failed/unsupported reads, historical-day insertion, course isolation and original bytes. Model adapter/contract/fake, jobs, startup and route source are unchanged by this follow-up. GitHub PR/Issue coordination is used under Xiaolong's read-only WhatsApp instruction. The remaining projection work keeps Step 6 open.

## Shared delivery

PR #19 merged at `8f3be1604680eab0fe3642e5763c790c516a3caa` into `construction/01-functional-design`. The merge tree exactly matches tested head `fbe14ab`, so the 203 passing tests, 2 threshold todos and passing typecheck cover the shared delivery. [Issue #14 handoff](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7534855511) includes the full hash and adapter smoke command. Main is unchanged. This closes gateway integration and the requested ordering correction; the remaining module steps stay open.

## Step 5 semantic pair adapter

Implemented at `64f5de94d3cfec413c7b844bc71a723b49d898f0` on `xiaolong/model-search` and delivered through [PR #21](https://github.com/lawrencegranda/INFO-5940-project/pull/21), merged at shared `dbcfacb8c3bf659c1c4830cdc33fc0d2d15b04c7`. The [Issue #14 handoff](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7536902099) provides the import, smoke command and results. Lawrence's [written review](https://github.com/lawrencegranda/INFO-5940-project/pull/21#issuecomment-7537693307) accepted the adapter/script and gave synchronization requirements; these were satisfied before Xiaolong authorized the merge. No formal GitHub Approve review was recorded.

`src/library/gateways/semantic-score.ts` exports `createOllamaSemanticScorer` and pure `cosineSimilarity`. The factory implements the existing `SemanticScorer` port without changing `SemanticScore`. One local `/api/embed` request embeds both full texts with the same `clustering: ` prefix, using `truncate: false`. Model identity must match configuration; exactly two vectors must have 768 expected dimensions (configurable, up to 4,096), finite components and nonzero norms. Independently scaled norms and compensated dot summation avoid overflow/underflow; raw cosine stays [-1, 1]. It is not a confidence estimate.

Connection/HTTP/configuration/model/timeout/cancellation failures yield `missing`. Invalid/empty/oversized inputs, invalid or oversized successful responses, unexpected model identity and unusable vectors yield `unconfident`. No exception or source/response detail escapes the score result. Protective defaults are a 60-second full network deadline, 256 KiB request and 1 MiB response cap. Only literal HTTP loopback origins are accepted; there is one attempt, no redirect following, no model pull and no provider fallback. `dimensions` means expected response length, not an API dimensionality-reduction setting. No existing generation gateway or dependency changes are included.

Final combined validation: **271 passed, 2 threshold todos**, 27 files passed/1 skipped, plus typecheck and whitespace checks. New tests comprise 58 examples and 10 property/numeric-anchor tests, including four 100-case properties with seed20261208 and shrinking. The properties cover symmetry, bounds, self/opposite scores, independent positive scaling and invalid inputs; anchors cover normal, maximum finite, subnormal and mixed numeric magnitudes. Independent review's malformed-signal cleanup issue was fixed and regression-tested.

Actual `npm run smoke:semantic` observations with `nomic-embed-text:latest`, 768 dimensions and digest `0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f`:

| Synthetic case | Raw cosine / fallback | Observed adapter time |
|---|---|---|
| Identical | 1 | 867 ms |
| Paraphrase | 0.9314717821509205 | 65 ms |
| Unrelated control | 0.5980685737204078 | 46 ms |
| Reversed paraphrase | 0.9314717821509205 | 39 ms |
| Nonexistent model | missing | Not measured |
| Over-context full input | missing | Not measured |

These are small synthetic observations, not X/Y calibration, general-quality acceptance or a latency guarantee. Long documents may produce no score until a separate chunking design is approved; the adapter never scores a silently truncated prefix. The job runner remains on its existing default and null thresholds, so no automatic merge is activated. Stable-ID projections, FTS/search, job wiring, hybrid retrieval and actual Codex acceptance remain open. [Ollama input truncation](https://docs.ollama.com/api/embed) and [Nomic task prefix](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5#task-instruction-prefixes) references support the selected request behavior. Source scope was announced in Issue #14 comment7536588111 before edits; WhatsApp stayed read-only.

## Historical local synchronization after owner review — December 8

Integrated shared `3e3f3b703dcc38f74c78940a58530893e8bf7d4a` into the local personal branch. The only conflicts were `package.json` and `aidlc-docs/audit.md`. Every shared script is preserved, including `smoke:knowledge`, with `smoke:semantic` added. The entire incoming audit is kept byte-for-byte before the three earlier personal records and the new synchronization entry. Incoming shared production files, `aidlc-state.md` and lockfile are unchanged; the semantic implementation still matches `64f5de9`. The scorer remains unwired and both thresholds remain null.

Combined checks on Node 22.23.3/npm 10.9.9: **323 passed, 2 threshold todos**, 33 files passed/1 skipped; typecheck and whitespace checks passed. The retained Nomic smoke reproduced identical=1, paraphrase/reversed=0.9314717821509205, unrelated=0.5980685737204078 and both `missing` fallbacks. Observed times were 592/48/51/50 ms, respectively.

The retained Gemma knowledge smoke completed with synthetic course data in a temporary library: syllabus facts saved (3), announcement facts saved (1), conflicting November 20/22 deadlines preserved, syllabus summary drafted and the existing INFO course suggested. One incorrect exam-place model fact was rejected by passage validation; this script is observational and does not assert general model accuracy. Neither smoke run selects X/Y or activates scoring in jobs.

After Xiaolong authorized publication, pushed tested integration commit `e6fb17e0c049643522e8b3f1a53eba3ecfdf6dcb` to the personal branch, updating draft PR #21. This workflow follow-up changes documentation only; all application files match the tree validated with 323 passing tests, 2 threshold todos, typecheck and both local smoke scripts. No shared-branch merge or new issue/PR comment was performed. Step 6 and later implementation have not resumed.

## Historical Step 5 shared delivery — December 8

PR #21 is merged into `construction/01-functional-design` at `dbcfacb8c3bf659c1c4830cdc33fc0d2d15b04c7` by `xiaolonglin1124-bit`. Its parents are shared `3e3f3b7` and tested PR head `ba0ea06`; the exact tree hash is `b19d04f8e5924347b7be3076751cd6f4e395e87c`, identical to the tested head. Existing 323-pass/2-todo, typecheck and both smoke results apply to the delivered files. Main remains unchanged at `642bd9e`.

The merge followed Xiaolong's explicit instruction and treated Lawrence's favorable comment plus verified pre-merge requirements as conditional written assent. This is distinct from a formal GitHub Approve review, which was not recorded. The personal branch was fast-forwarded locally to the merge before appending this documentation-only record. No new issue/PR comment or WhatsApp message was posted. Scoring stays unwired, X/Y stay unmeasured, and Step 6 and later implementation remain paused.

## Steps 6-10 published for review (keyword search)

Published on `xiaolong/model-search` in PR #23 at `8058875`. The implementation commits on top of shared `dbcfacb` are `c0e9174` (Step 6), `d635e2e` (Step 7), `c1320a7` (Step 9), `35f3563` (Step 8) and `0234cb6` (Step 10), followed by review-preparation documentation. Step 9 preceded Step 8 so wiring could be tested through the public search functions. The earlier textual `git merge-tree` check against shared `dbcfacb` was clean; it did not establish runtime compatibility with Iris's branch, which is not merged here. Lawrence approved Step 6 only and allowed the remaining work onto the same PR for review.

### Published behavior at `8058875`

- **Stable-ID projection (Step 6).** `store.selectedRead(documentId)` returns the current version's latest successful read, ordered by `created_on, rowid`, with stored passage IDs and locations; there is no fallback to an older version. `store.findPassage(ref)` resolves an exact `documentId/versionId/textReadId/passageId` chain, including retained older successful reads.
- **Word index (Step 7).** `src/library/index/word-index.ts` keeps one FTS5 row per document (`unicode61 remove_diacritics 2`), holding the selected read's passages joined by newlines and the version and read IDs. It stores no course column. If FTS5 is unavailable the library still opens and the index reports `unavailable`.
- **Wiring (Step 8).** The store refreshes the affected entry after `save`, `recordExtraction` and `mergeInto`. Background reads, both automatic attempts and manual retries therefore update the index through the existing job runner, without changes to `jobs.ts`, `main.ts` or `server.ts`. A refresh failure is logged and never fails the write. The table is filled once when it is first created, so earlier libraries become searchable. `CourseGate.search` and the `/search` response are unchanged.
- **Search and fetch (Step 9).** `src/library/query/contracts.ts` holds the accepted Section 4.2 types and limits. `src/library/query/word-search.ts` exports `searchCourse(store, { courseId, query, limit? })` and `fetchPassages(store, { courseId, refs })`.
  - Search quotes up to 32 distinct query words as literals. Step 13 retains the original all-words search as the first pass and adds the fallback described above.
  - Membership is read from `documents.course_id` at query time, and entries that no longer name the selected read are skipped.
  - Full matches are ordered by FTS5 rank, then document ID. The default is 10 and the maximum 50. Each hit carries the passage with the most distinct query words and a preview of at most 320 code points.
  - Fetch returns up to 50 references in request order and caps each quote at 8,000 code points, with `complete`, `returnedRange` and `totalCharacters`. Foreign, unfiled, moved, broken and over-limit references all appear in `missing`.
  - The mode is always `"keyword"`.
- **Properties (Step 10).** `tests/library/model-search.property.test.ts` adds five fast-check properties (seed 20261209, shrinking on). The query-word property found that FTS5 keeps the accent on Cyrillic `й` while query parsing removed it. Query words are now only lower-cased, and the index tokenizer folds each quoted word. The minimized case is kept as an example.

### Historical published-tree validation

The following December 9 results on Node 22.23.3/npm 10.9.9 predate the local review corrections. The corrected-tree result is recorded above; these figures remain historical:
- `npm test` passed with **359 tests and 2 threshold todos** (38 files passed, 1 skipped). Typecheck and whitespace checks passed.
- The targeted model/search files passed 39 tests. These are `selected-read`, `word-index`, `word-index-wiring`, `search` and `latest-success` examples, plus the new properties.
- The properties also passed with seeds 1, 42, 777 and 20261210.
- Each of these mutations made a test fail:
  - `rowid` order changed to `id`, or to oldest-first;
  - delete-before-insert removed;
  - the passage separator removed;
  - the stale-entry check removed;
  - the 50-reference cap removed;
  - word quoting removed;
  - the read refresh removed;
  - the one-time fill removed;
  - fetch membership removed;
  - the representative-passage choice changed;
  - the old query folding restored.

The normal suite needs no model, and no model is called by search or fetch.

### Limits observed

- Keyword search only. There is no vector index or result fusion, so US-19/FR-12 hybrid retrieval stays open.
- The unicode61 tokenizer has no stemming. A probe found `exam` does not match `Exams`.
- Chinese, Japanese and similar text has no word segmentation: a continuous run of characters is one token. A probe found `考试` does not match `期末考试在周五`, while the whole run does.
- One index row per document. When query words fall in different passages, the preview shows only the passage with the most of them.
- Fetch returns a quote from the start of the passage only. There is no continuation request beyond 8,000 code points.
- The pushed baseline includes persistent failure/completion metadata and bounded writer/startup repair. Dirty-document failures affect their current course; true global index failures may affect all courses. The schema-check latch correction is verified by eight initialization regressions and published in `52a86d6`, with 400 full-suite tests passing and 2 threshold todos. Search/fetch do not rebuild the index.
- Real extracted PDF/HTML text is now searched by automated tests and a local check; see [Step 11](#step-11---search-over-real-extracted-text). Three files from a live Canvas course were also checked.

### Integration and remaining work

- Iris added `GET /courses/:courseId/hits` and `POST /courses/:courseId/passages` in PR #26.
- Lawrence approved Step 6 at `c0e9174` and [Steps 7-10 with `52a86d6`](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7593044449). PR #23 is merged at `b56240c`.
- Steps 6-11 and 13 are approved and merged. Step 12 is recorded above and stays open until review and a repeat Ask check after PR #32. X/Y stay unmeasured, the semantic scorer stays unwired, and Operations has not started.

## Step 11 - Search over real extracted text

Saved bytes go through the real extractor and job runner, then `/hits`, `/passages` and Ask. No test writes passages or index rows by hand, and no model is used. This is keyword search, not hybrid retrieval.

### Automated checks

`tests/library/real-text-search.example.test.ts` has 12 cases. They use the extraction fixtures and `tests/library/fixtures/printed-notes.pdf`, a synthetic page printed by Chrome.

- PDF hits carry the right page, and the fetched quote is the exact page text. Page numbers stay correct after a page with no text layer.
- HTML hits carry a character range that points to the same text in the stored read. Scripts, the title, hidden text, form controls and embedded file names are not searchable.
- Partly read, scanned, damaged and script-only files stay out of search with a recorded reason. Other files in the course stay searchable.
- Results stay inside their course. Without a model, Ask returns the PDF page as retrieval-only evidence.

### Local check, December 12

Node 22.23.3 on an Apple M2 Pro. The two documents in `course-materials/` were rendered as Chrome PDF, macOS Quartz PDF and two kinds of HTML. Each distinct word of the source (264 and 912 words) was searched in each rendering.

| Rendering | Words not found | Cause |
| --- | --- | --- |
| Chrome PDF, HTML, `textutil` HTML | 0 | |
| Quartz PDF from plain text | 7 and 17 | The converter cut words in half at the line end. |
| Chrome PDF in three justified columns (longer document) | 34 of 912 | Words hyphenated at a line end stay in two parts. |

Every word that was found returned a quote containing it, at the location shown in the hit.

| Time | Observed |
| --- | --- |
| Read and index one file | 9-131 ms |
| One-word search, one file in the course | median 0.5-1.6 ms |
| Multi-word search, six readable files | median 5-10 ms |

These are single-machine observations, not limits. To check other files, run the script below. It uses a temporary library, deletes it afterwards and makes no network call.

```bash
node --experimental-strip-types scripts/smoke-text-search.ts notes.pdf page.html -- "exam date"
```

### Live Canvas course check, December 12

Two PDFs and one assignment page from a live course were downloaded by hand, checked on the same laptop and deleted. The page was saved as its full rendered HTML, the form the Chrome extension stores. No file name or course content is recorded here. Saving through the extension was not part of this check.

| File | Read | Words checked | Not found | One-word search, median / slowest |
| --- | --- | --- | --- | --- |
| Text PDF | 6 of 6 pages, 150 ms | 779 | 0 | 1.1 / 2.8 ms |
| Slide PDF | 25 of 25 pages, 99 ms | 851 | 0 | 1.0 / 2.8 ms |
| Canvas page | 58 passages, 51 ms | 1,052 | 21 | 1.1 / 3.2 ms |

The PDF words and page numbers were compared with macOS PDFKit: every hit pointed to a page that contains the word. The page was compared with `textutil`. Its 21 missing words are control labels, which fits the HTML reader skipping buttons, drop-downs, other form controls and hidden content, or are labels that `textutil` joins together. Ordinary menu links are kept (finding 4). Every quote contained the searched word. With the three files in one course, multi-word searches took a median of 1-6 ms, and "When is the final project due?" returned the passage with the due date.

### Found, not changed here

1. **A question can return the wrong passage of the right file.** A hit shows the passage with the most distinct query words, and "is" counts as much as "final". In the milestone page, "When is the final project due?" returns the passage about the November 24 milestone, not the next one with December 16. "final project due" returns the right one. This belongs to `word-index.ts`. It changes which passage an all-words hit returns, so it needs Lawrence's agreement under rule 35.
2. **Hyphenated line ends.** "Offi-" and "cial" are two words in the text, so "official" does not match them. This is common in typeset papers. The text comes from the PDF reader.
3. **A heading can end one passage while its text starts the next.** This happened to 1 of 6 and 6 of 21 headings. The text comes from the HTML passage splitter.
4. **Canvas menu text is searchable.** The saved page starts with the Canvas menu ("Dashboard", "Syllabus", "Modules"), so a search for one of those words can find every saved Canvas page. The text comes from the HTML reader.
5. **The read message can show a token from an embedded address.** The Canvas page embeds a frame whose address contains a `token=` value. The message that lists unread embedded files prints the whole address. Showing the address without its query string would avoid this. The message comes from `describeOmissions` in `extractor.ts`.
