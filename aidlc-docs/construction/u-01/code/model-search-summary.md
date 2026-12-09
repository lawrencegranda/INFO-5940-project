# Model and Search - Gateway Delivery

**Owner:** Xiaolong (M-06, M-08). **Scope:** approved Steps 1-5 and the ordering portion of Step 6. Callable adapter commit: `cf79d398e147c4d911d3ba5ff7be4bd32a119208`; [Gate 2 handoff](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7504682752), [PR #19](https://github.com/lawrencegranda/INFO-5940-project/pull/19). Lawrence approved the dependency diff and requested the ordering correction on December 8; the correction is verified and merged through PR #19 at `8f3be16`. This is a partial U-01 delivery, not completed code generation or Build and Test for the unit.

## Delivered behavior

`createOllamaGateway` from `src/library/gateways/ollama.ts` implements the published `ModelGateway` without changing its contract or fake. It sends selected evidence to one configured local Ollama generation model and returns schema-validated data with model identity. The gateway has no database, retrieval, save, filing, job-retry or action capability. Callers own factual support, actual course membership, reference validation and existing-course suggestions.

The adapter uses `POST /api/generate`, `stream: false`, a separate system instruction that marks passages as untrusted data, and the caller's schema as `format` and prompt context. Internal `validate.ts` uses pinned Ajv 8.20.0, synchronous draft-07, strict keywords/formats, local references, and no data coercion/defaults/property removal. Remote references, unsupported dialects and asynchronous schemas fail safely. Requests and output are not repaired or silently truncated.

Transport/model-missing/timeout/cancellation failures return `unavailable`; callers use their no-model path. Invalid generated JSON, schema mismatch, incomplete generation, malformed envelopes and oversized/invalid UTF-8 responses return `invalid_output`; callers show an error. Invalid caller requests/schemas also return `invalid_output`, because the published union has no separate caller-error status. Invalid adapter settings return `unavailable`. Reasons contain no raw source, output or exception details.

Defaults: `http://127.0.0.1:11434`, `gemma3:4b`, 60-second full network-operation timeout, 256 KiB UTF-8 request cap, 1 MiB UTF-8 response-envelope cap and 2,048 output tokens. Options configure those values, injected fetch and a cancellation signal. Only literal HTTP loopback origins are allowed, with no redirects, model pulls, retries or provider fallback. Protective defaults are not measured performance targets. CPU work on caller-supplied schemas is synchronous; the timer is a network-operation deadline, not CPU isolation.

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

Gate 2 announces the callable generation adapter; Chloe owns its facts/summaries/filing integration. Lawrence's December 8 decisions keep source roles unknown for this build and approve Chloe's conflicts route and reviewed job wiring, included from shared `3e3f3b7`. Positional passage IDs in current facts need coordination with the stable-ID store projection. Step 5's Nomic adapter and its verified synchronization are merged through PR #21 at shared `dbcfacb`. Steps 6-12, including stable-ID projections, the FTS5 writer, `searchCourse`/`fetchPassages`, persistence/source tests and scoring/indexing job wiring remain open. X/Y stay unmeasured, hybrid retrieval and actual Codex MCP acceptance remain open, and Operations has not started.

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

## Local synchronization after owner review

Integrated shared `3e3f3b703dcc38f74c78940a58530893e8bf7d4a` into the local personal branch. The only conflicts were `package.json` and `aidlc-docs/audit.md`. Every shared script is preserved, including `smoke:knowledge`, with `smoke:semantic` added. The entire incoming audit is kept byte-for-byte before the three earlier personal records and the new synchronization entry. Incoming shared production files, `aidlc-state.md` and lockfile are unchanged; the semantic implementation still matches `64f5de9`. The scorer remains unwired and both thresholds remain null.

Combined checks on Node 22.23.3/npm 10.9.9: **323 passed, 2 threshold todos**, 33 files passed/1 skipped; typecheck and whitespace checks passed. The retained Nomic smoke reproduced identical=1, paraphrase/reversed=0.9314717821509205, unrelated=0.5980685737204078 and both `missing` fallbacks. Observed times were 592/48/51/50 ms, respectively.

The retained Gemma knowledge smoke completed with synthetic course data in a temporary library: syllabus facts saved (3), announcement facts saved (1), conflicting November 20/22 deadlines preserved, syllabus summary drafted and the existing INFO course suggested. One incorrect exam-place model fact was rejected by passage validation; this script is observational and does not assert general model accuracy. Neither smoke run selects X/Y or activates scoring in jobs.

After Xiaolong authorized publication, pushed tested integration commit `e6fb17e0c049643522e8b3f1a53eba3ecfdf6dcb` to the personal branch, updating draft PR #21. This workflow follow-up changes documentation only; all application files match the tree validated with 323 passing tests, 2 threshold todos, typecheck and both local smoke scripts. No shared-branch merge or new issue/PR comment was performed. Step 6 and later implementation have not resumed.

## Step 5 shared delivery

PR #21 is merged into `construction/01-functional-design` at `dbcfacb8c3bf659c1c4830cdc33fc0d2d15b04c7` by `xiaolonglin1124-bit`. Its parents are shared `3e3f3b7` and tested PR head `ba0ea06`; the exact tree hash is `b19d04f8e5924347b7be3076751cd6f4e395e87c`, identical to the tested head. Existing 323-pass/2-todo, typecheck and both smoke results apply to the delivered files. Main remains unchanged at `642bd9e`.

The merge followed Xiaolong's explicit instruction and treated Lawrence's favorable comment plus verified pre-merge requirements as conditional written assent. This is distinct from a formal GitHub Approve review, which was not recorded. The personal branch was fast-forwarded locally to the merge before appending this documentation-only record. No new issue/PR comment or WhatsApp message was posted. Scoring stays unwired, X/Y stay unmeasured, and Step 6 and later implementation remain paused.

## Steps 6-10 local delivery (keyword search)

Implemented on `xiaolong/model-search` and not yet pushed beyond Step 6. Commits on top of shared `dbcfacb`: `c0e9174` (Step 6, in PR #23), `d635e2e` (Step 7), `c1320a7` (Step 9), `35f3563` (Step 8) and `0234cb6` (Step 10). Step 9 was written before Step 8 so that the wiring could be tested through the public search functions. A `git merge-tree` check on December 9 found no conflict with the shared branch, which had not moved since `dbcfacb`.

### Delivered behavior

- **Stable-ID projection (Step 6).** `store.selectedRead(documentId)` returns the current version's latest successful read, ordered by `created_on, rowid`, with stored passage IDs and locations; there is no fallback to an older version. `store.findPassage(ref)` resolves an exact `documentId/versionId/textReadId/passageId` chain, including retained older successful reads.
- **Word index (Step 7).** `src/library/index/word-index.ts` keeps one FTS5 row per document (`unicode61 remove_diacritics 2`), holding the selected read's passages joined by newlines and the version and read IDs. It stores no course column. If FTS5 is unavailable the library still opens and the index reports `unavailable`.
- **Wiring (Step 8).** The store refreshes the affected entry after `save`, `recordExtraction` and `mergeInto`. Background reads, both automatic attempts and manual retries therefore update the index through the existing job runner, without changes to `jobs.ts`, `main.ts` or `server.ts`. A refresh failure is logged and never fails the write. The table is filled once when it is first created, so earlier libraries become searchable. `CourseGate.search` and the `/search` response are unchanged.
- **Search and fetch (Step 9).** `src/library/query/contracts.ts` holds the accepted Section 4.2 types and limits. `src/library/query/word-search.ts` exports `searchCourse(store, { courseId, query, limit? })` and `fetchPassages(store, { courseId, refs })`.
  - Search turns query text into at most 32 distinct lower-cased literal words and quotes each one, so FTS operators stay literal. Every word must occur in the document's indexed read.
  - Membership is read from `documents.course_id` at query time, and entries that no longer name the selected read are skipped.
  - Results are ordered by FTS5 rank, then document ID. The default is 10 and the maximum 50. Each hit carries the passage with the most distinct query words and a preview of at most 320 code points.
  - Fetch returns up to 50 references in request order and caps each quote at 8,000 code points, with `complete`, `returnedRange` and `totalCharacters`. Foreign, unfiled, moved, broken and over-limit references all appear in `missing`.
  - The mode is always `"keyword"`.
- **Properties (Step 10).** `tests/library/model-search.property.test.ts` adds five fast-check properties (seed 20261209, shrinking on). The query-word property found that FTS5 keeps the accent on Cyrillic `й` while query parsing removed it. Query words are now only lower-cased, and the index tokenizer folds each quoted word. The minimized case is kept as an example.

### Validation

Node 22.23.3 and npm 10.9.9 on December 9:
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
- An index entry that failed to refresh stays skipped until the document's next save, read or merge. `rebuildWordIndex()` exists, but nothing calls it automatically.
- Real extracted PDF/HTML text has not been searched yet; Step 11 waits for Chloe's Gate 1 read.

### Integration and remaining work

- The routes `GET /courses/:courseId/hits` and `POST /courses/:courseId/passages` belong to Iris, who adds them after merge.
- Before push, Lawrence reviews the `store.ts` diff. It adds `selectedRead`, `findPassage`, `refreshWordIndex`, `rebuildWordIndex`, `matchWordIndex` and the three write-path refreshes.
- The group notice precedes publication, and branches merge into `construction/01-functional-design` one at a time.
- Steps 6-12 stay unchecked until that review and integration. X/Y stay unmeasured, the semantic scorer stays unwired, and Operations has not started.
