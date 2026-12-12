# U-01 Model Gateway, Word Index, and Search — Code Generation Plan

**Stage:** Construction / Code Generation, Part 2 — approved personal module plan in progress.
**Owner:** Xiaolong; M-06 Model Gateways / C-07 and M-08 Index and Query / C-11.
**Branch:** `xiaolong/step-12-closeout` for Step 12, cut from `construction/01-functional-design` at `32301a1` on December 12, 2026. Historical: work started on `xiaolong/model-search`, cut at `f52b8619c06c1b8cba828a6ef4b41d9ed387634e` on December 6.
**Status:** The plan is approved by [Lawrence](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469867442) and [Chloe](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469802659); [Safi accepted Section 4.2](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7492453293). Steps 1-11 and 13 are approved and merged into `construction/01-functional-design`: Steps 1-5 through PRs #18, #19 and #21, Steps 6-10 through PR #23, Step 11 through PR #34 and Step 13 through PR #36. The Step 12 checks ran on the merged branch at `32301a1`; Ask is checked again after PR #32. The scorer stays unwired and X/Y stay unmeasured. The team still has to run and approve Build and Test for the integrated product.

## Review boundary — December 9 (historical)

PR #23 was approved and merged on December 10. This section records the rules that applied before that merge.

Lawrence's [latest PR #23 instructions](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7569422348) take precedence over older implementation intentions below. Update from `construction/01-functional-design` before a future push; retain both audit sides if they conflict. Do not merge Iris's branch. This PR leaves `server.ts`, `jobs.ts`, `main.ts`, `course-gate.ts`, `package.json` and `package-lock.json` unchanged. Indexing is connected through `store.ts` hooks, the legacy search payload stays compatible, and Iris adds `/hits` and `/passages` after the exports reach the shared branch. No scorer wiring or X/Y calibration is included. Step 6 is approved; Steps 7-10 and 12 preparation still need review, and Step 11 stays pending.

`aidlc-docs/audit.md` records the PR metadata update and these review corrections as append-only entries. The corrections are published to PR #23 after merging shared `c9fcff7`; no team notification is part of them.

### Published review corrections — e69b761

- [x] Align the current plan, README and model/search summary with Step 6 approval, the published PR #23 scope and the remaining review gates; retain dated historical records and validation counts.
- [x] Verify NFC normalization and passage/preview selection against the actual FTS tokenizer, including multilingual and cross-passage regression cases. Map document FTS highlights onto the current read's passage boundaries without a second text index.
- [x] Verify index failure lifecycle, revision/completion/dirty metadata, bounded refresh/rebuild attempts and startup/backfill recovery without query-triggered writes. Report dirty-document failures as `index_unavailable` for the affected course without changing document reads; true global FTS/schema or incomplete-fill failures can affect all courses; keep saves and merges to one document's index work; preserve successful extraction status.
- [x] Leave older successful `text_reads.body` rows without passages untouched: the index never writes stored passages, so such a read stays unsearchable until its text is read again. Preserve the legacy `{ documentId, text }[]` compatibility path without changing course-gate or route source.
- [x] Run and record the new targeted/full regression, typecheck and whitespace checks for the corrected application tree. The earlier 359-pass/2-todo result is historical and does not validate these local corrections.
- [x] Obtain Lawrence's review of the expanded Steps 7-10/12 preparation, integrate one branch at a time, and notify Iris once the exports are on the shared branch. Steps 7-10 were [approved by Lawrence](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7593044449) and merged through PR #23 on December 10. Iris added the routes in PR #26.

### Schema-isolation follow-up — published in PR #23

The local correction resolves the reproduced `schemaReady` latch: an inconclusive initialization lookup no longer revokes previously verified readiness, while a positively missing FTS/state/dirty table or state singleton invalidates readiness before recreation. Two transient-failure regressions failed on the old code; all eight initialization cases now pass, including first-initialization and genuine missing-schema guards. The local tree passes 400 tests with 2 threshold todos (41 files passed, 1 skipped), plus typecheck and whitespace checks. The model/search subset has 80 tests across nine files. The correction and its audit record are published in PR #23; broader review and shared integration remain pending.

- [x] Align current documentation with the untouched body-only legacy-read limitation, the published 392-test baseline and the distinction between document-specific and true global failures.
- [x] Verify initialization regressions: retain previously confirmed readiness when schema existence cannot be checked, but invalidate it when a required table or state row is positively missing. A transient schema-check failure must not latch otherwise healthy courses unavailable; true global failures must remain visible.
- [x] Run and record focused/full regression, typecheck and whitespace results for the new local tree before claiming this correction verified. Keep Step 11 pending and protected owner files and thresholds unchanged.

## Review decisions — December 6

These decisions remain applicable except where the current December 9 review boundary above supersedes an older implementation intention.

- **Approval:** Lawrence accepted Sections 4.2 and 4.3 and wrote "You can write the code." Search stays `mode: "keyword"`; this slice is keyword search plus the embedding pair score and is not called hybrid search in the README or the demo.
- **HTTP routes belong to Iris.** `GET /courses/:courseId/search` stays `{ documentId, text }`. Iris adds `GET /courses/:courseId/hits?q=&limit=`, returning `SearchResult`, and `POST /courses/:courseId/passages` with `{ refs }`, returning `FetchResult`, with no extra fields. This branch exports `searchCourse` and `fetchPassages` and does not edit `server.ts`. `status: "ok"` with empty `items` means no match; `status: "index_unavailable"` means the index cannot be read.
- **Runtime:** the recorded library run is Node 22.23.3 and npm 10.9.9. The isolated Node 22.23.5 FTS5 check is accepted. `@types/node` stays `^26`.
- **Same-day ordering:** `ORDER BY created_on, rowid` is accepted for `latestSuccess()`. Chloe already applied the same rowid tie-break to `listCitablePassages` on `chloe/extraction` at `8a6404d`. After her branch is on the shared branch, this branch applies it to `latestSuccess()`, so both reads agree on the latest successful read.
- **What is indexed:** the latest successful read only, with the passage id, text-read id and version id. Do not index `listPassages`. `listCitablePassages` does not return those ids.
- **One passage reference:** `passageId` is the reference every module uses (Chloe's review, point 1). The `passages` table already has a stable `id` primary key.
- **fakeGateway:** the `ok` mode accepts a fixed value or a function of the request (Chloe's review, point 3).
- **Merge order:** one branch at a time, Chloe first. Step 1 adds new files only and does not wait for Iris's routes; after Chloe's merge it goes into `construction/01-functional-design` as a small PR. Before editing `store.ts`, `jobs.ts`, `server.ts`, `main.ts`, `course-gate.ts`, `package.json` or `package-lock.json`, update from `construction/01-functional-design`. The later dependency branch keeps every agreed dependency and regenerates the lockfile with npm. Lawrence reviews those diffs.
- **Ajv:** adding Ajv in Step 3 changes `package.json`, so it waits for Chloe's merge and that update.
- **FTS edge case:** Chloe's range passages split inside a word only on a line over 600 characters with no spaces. Add that case to the FTS tests.

## Review summary

- Deliver the published gateway contract and fakeGateway first; deliver the real gateway/Gate 2 before FTS work.
- Build persistent FTS5 keyword search and exact, course-scoped passage reads on the existing library.
- Use Gemma for structured generation and a separate Nomic embedding model for pair scores; hybrid retrieval remains open.
- Lawrence approved the plan, Sections 4.2 and 4.3, the team Node runtime and the rowid change. Chloe approved from her side; Safi accepted Section 4.2.
- Iris adds the two HTTP routes; this branch exports `searchCourse` and `fetchPassages`. Merge order is Chloe first, then this branch's Step 1 PR.
- Existing design, `aidlc-state.md` ownership and source-capture gates stay. See "Review decisions" above.

## 1. Correct baseline and scope

Use the existing approved U-01 [Functional Design](../u-01/functional-design/business-rules.md), [NFR Requirements](../u-01/nfr-requirements/nfr-requirements.md), [NFR Design](../u-01/nfr-design/nfr-design-patterns.md), and [Infrastructure Design](../u-01/infrastructure-design/infrastructure-design.md). Do not generate a second functional design, reopen the folder/mapping questions, or restart the shared library's twelve-step plan.

Xiaolong clarified the boundary on December 6:

- A saved file goes into the unfiled inbox. The student chooses a course when filing. Course is the filing boundary for this slice. This plan adds no default folders, folder tree, or remembered LMS-to-course mapping.
- Filing suggestions can name only courses the student already has. Local-model processing of an authorized inbox item does not make it available to course search or Ask.
- Live Canvas, Gradescope and Ed saves wait for Safi's Chrome extension. Fixtures/imports and an extraction handoff are not evidence that these live integrations work.
- Xiaolong's part is the model gateway, word index, search, and semantic-score port. Ask orchestration/routes belong to Lawrence; extraction and knowledge/finding/summary callers belong to Chloe; capture and MCP transport belong to Safi; screens belong to Iris.

Sources and handoff:

- [Issue #14](https://github.com/lawrencegranda/INFO-5940-project/issues/14) and [Xiaolong's acceptance](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7446548921).
- [Shared-branch clarification](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7447553762): branch from `construction/01-functional-design`, not `main` or `lawrence/metadata-ask`.
- [PR #15](https://github.com/lawrencegranda/INFO-5940-project/pull/15) remains the shared work's PR to `main`. [PR #16](https://github.com/lawrencegranda/INFO-5940-project/pull/16) is merged into the shared branch; it supplies metadata, recovery and passage storage.
- [Library code plan](u-01-code-generation-plan.md), [metadata/Ask plan](u-01-metadata-ask-code-generation-plan.md), [passages plan](u-01-passages-code-generation-plan.md), and [extraction review](u-01-extraction-review-questions.md).

Lawrence remains the driver of `aidlc-state.md` under Issue #14. As Chloe and Iris do, this branch appends its own plan approval and step entries to `aidlc-docs/audit.md`; entries are ordered by timestamp when branches merge.

## 2. Historical implementation baseline — December 6

| Existing code at this baseline | Consequence for this plan |
|---|---|
| `store.ts` stores originals, versions, text reads and passages; successful passage text is joined in order. | Reuse the stored passages and their IDs/locations. Do not recreate page numbers from a joined blob or restore a second authoritative text body. |
| `searchStoredText()` scans course documents with `includes`; there is no FTS5 table. | Replace the scan with the approved persistent SQLite word index; preserve the existing synchronous search adapter for its consumers. |
| `latestSuccess()` sorts by day and random UUID; `listPassages()` includes all reads for a version. | Before indexing, select the latest successful read deterministically. Do not mix earlier, failed or partial reads into search. |
| `CourseGate.search()` returns `{ documentId, text }[]`; HTTP already exposes `GET /courses/:courseId/search?q=...`. | Keep that compatibility surface while adding a bounded evidence-query port for Ask/MCP. Coordinate richer consumers with their owners. |
| `SemanticScorer.score(left, right)` and the `missing / unconfident / score` union already exist. | Implement against that port; model failure must resolve to a safe non-score, not throw through the save job. |
| X/Y remain null; two database threshold tests are todo. | Do not choose thresholds, enable automatic matching with guesses, delete those tests, or claim semantic acceptance. |

## 3. Story coverage and dependencies

| Story / requirement | This module's evidence | Boundary |
|---|---|---|
| US-15 / FR-15: applicable saved evidence | Default word search uses the current version's latest successful text read, with current course checks. | History UI and fact precedence remain their owners' work. |
| US-19 / FR-12: retrieval | Actual FTS5 word search, empty/no-match handling and local-model-independent operation. | Full semantic/hybrid retrieval is not complete merely because the score port exists; it needs an installed, measured embedding path. |
| US-20 / FR-13: compact previews | Bounded ranked previews with exact evidence references and source locations. | Do not send whole-course text in a search result. |
| US-21 / FR-13: selected evidence | A course-scoped exact passage fetch; no implicit upgrade to another version/read. | Safi supplies MCP framing and the actual Codex smoke test. |
| US-11 / US-24 / US-25 / US-26, supporting | Local structured-generation port, safe failure, untrusted-input treatment, keyword fallback and reference validation. | This plan does not implement Chloe's summaries/facts or Lawrence's Ask state and route. |
| NFR-01–07 | Same local SQLite/files, bounded calls, explicit errors, repeatable fixtures/properties and later measured model smoke test. | No cloud endpoint, paid fallback, live capture claim or invented latency target. |

At the original December 6 baseline, PR #16's passage storage was available, while the application gateway and Gate 2 were still pending. The gateway and semantic adapter have since been delivered as recorded in Steps 1-5. Fixtures support index development independently of Gate 1; real HTML/PDF search remains Step 11. Runtime quality and X/Y remain unaccepted.

## 4. Proposed cross-module contracts

Q4 was answered through [Xiaolong's published reply](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7465169283). Section 4.3 uses that exact method, scope and result shape. Lawrence approved the payloads and Iris's routes, and Safi accepted Section 4.2. Shared-store integration still needs Lawrence and Chloe to coordinate.

### 4.1 Stored evidence and latest successful read

The approved narrow `selectedRead` projection contains document ID, version ID, text-read ID, passage ID, passage position, original quote and location. Source places and document dates come from existing document reads; callers read current course membership separately at query time. Course membership is not copied into the selected-read projection or the index.

The proposed ordering fix is the one-line change from `ORDER BY created_on, id` to `ORDER BY created_on, rowid` in `latestSuccess()`. `text_reads` is an ordinary SQLite table, so rowid breaks the same-day tie without a new column, backfill or migration. Give Lawrence the same-day counterexample and this diff before changing his code. This preserves the approved latest-success rule; it does not change version, date or filing policy. The current path records the actual extraction day; backdating is not introduced. Rowid is only an internal ordering aid, never an EvidenceRef or a promised permanent sequence across table rebuilds.

The current version is chosen first; its last successful read under that order is searchable. A later failed/partial attempt does not erase an earlier success. If the current version has no success, do not fall back to a previous version as current evidence. A successful empty read has no searchable words. Keep original bytes and all stored reads intact. Ask Lawrence for a narrow projection containing stable UUIDs for the selected read/passages; do not index the all-read output of `listPassages()` as if it were the latest successful read.

An exact `EvidenceRef` is `{ courseId, documentId, versionId, textReadId, passageId }`. Default search validates membership, the current version and its selected successful read. Exact fetch separately validates current course membership and the full document/version/successful-read/passage ID chain. A retained historical successful read may be fetched by its original reference; it does not become a current search candidate and never silently redirects to newer text. A missing, failed/partial, unavailable, foreign or unfiled reference returns the same `{ found: false }` result without revealing another course. Original/history access remains with the existing course gate. This preserves the earlier exact-evidence contract in [Evidence Query](../../inception/application-design/services.md).

### 4.2 Word index and search

- Use FTS5 in the same `data/library.sqlite`. The FTS body is a derived search projection of the successful passages in order, with separators between passages for tokenization. Authoritative quotes and PDF/range locations remain in `passages`; the index is disposable derived data, not another authoritative extracted body.
- The writer receives committed successful reads and replaces affected document entries. Capture of a new version, a later successful read, merge/split and explicit rebuild refresh or invalidate affected entries. Rebuilding is a write-side/startup task, never a side effect of search or exact fetch.
- Query current membership from `documents` at read time. Do not trust an indexed copy of the course ID. Filing, moving and unfiling must take effect immediately, even if a queued refresh has not run.
- Treat user query text as literal words, using safe token normalization and quoted bound MATCH terms. This slice does not expose raw FTS operators. Empty/punctuation-only input yields `[]`; repeated words are deduplicated. All query tokens must match the document's indexed read. Ranking is deterministic with a stable document-ID tie break.
- `searchCourse({ courseId, query, limit })` returns a maximum of 50 results, default 10; previews are at most 320 Unicode code points. Each result names the document/version/read and an actual representative matching passage/reference/location. If tokens span passages, the preview is not claimed to contain the whole answer. Consumers fetch selected passages next.
- `fetchPassages({ courseId, refs })` accepts at most 50 refs and returns each requested passage in order. Each quote is capped at 8,000 Unicode code points; a longer quote returns its actual prefix, `complete: false`, the original location, returned range and total character count. Never label a shortened quote complete. Missing/foreign refs have the same missing result. There is no 64-KiB response protocol, cursor or continuation token in this slice. The student can inspect the original through the existing original/history path; text continuation is later work. Ask uses only the quote actually returned and rechecks current course membership before displaying evidence.
- Preserve the current `{ documentId, text }[]` compatibility adapter and existing text behavior for HTTP/course-gate consumers; the new bounded port is separate. The local review verifies this compatibility without changing `course-gate.ts` or the existing HTTP response. Adding MCP tools belongs to Safi.
- Word-index failure leaves originals readable. The local review verifies failure visibility, bounded refresh/rebuild attempts and startup/backfill recovery; it does not add job-status, extraction retry or scorer wiring. Keep the existing two automatic extraction attempts and manual retry behavior. No model is needed to build or query FTS5.

**Search/fetch payload for consumer review:** These are internal read ports; they do not add a seventh MCP tool or change an HTTP response without its owner's review. Reuse `PassageLocation` from `domain.ts`.

```ts
type EvidenceRef = {
  courseId: string; documentId: string; versionId: string;
  textReadId: string; passageId: string;
};
type SearchRequest = { courseId: string; query: string; limit?: number };
type SearchHit = {
  ref: EvidenceRef; title: string; preview: string;
  location: PassageLocation; firstSaved: string; lastConfirmed: string;
};
type SearchResult = {
  status: "ok" | "index_unavailable";
  mode: "keyword"; items: SearchHit[];
};
type FetchRequest = { courseId: string; refs: EvidenceRef[] };
type FetchedPassage = {
  ref: EvidenceRef; quote: string; location: PassageLocation;
  complete: boolean;
  returnedRange: { start: number; end: number };
  totalCharacters: number;
};
type FetchResult = { items: FetchedPassage[]; missing: EvidenceRef[] };
```

`returnedRange` uses Unicode code-point offsets within the stored passage; `location` remains its original PDF page or source range. `title` is the document's editable title, not the course title. An unknown title stays empty. Search results never include a full document; original source details remain available via the existing document read. Lawrence's Ask, Safi's MCP and Iris's screen should consume the same result/reference fields. Before coding these consumers, request agreement or a concrete revision from all three. The gateway's shorter passage input is prepared from a successful fetch; the caller keeps the complete EvidenceRef-to-passageId mapping.

### 4.3 Local generation — Chloe's Q4 and Lawrence's Ask

The published Q4 contract is the source of truth. Export these types from `src/library/gateways/contracts.ts`, reusing `PassageLocation` from `domain.ts`:

```ts
type GatewayScope =
  | { kind: "course"; courseId: string }
  | { kind: "unfiled"; itemId: string };
type GatewayRequest = {
  scope: GatewayScope;
  prompt: string;
  passages: { passageId: string; text: string; location: PassageLocation }[];
  schema: object;
};
type GatewayResult<T> =
  | { status: "ok"; data: T; model: string }
  | { status: "unavailable"; reason: string }
  | { status: "invalid_output"; reason: string };
interface ModelGateway {
  generate<T>(req: GatewayRequest): Promise<GatewayResult<T>>;
}
```

`generate` never throws to the caller. Transport, parsing and validation failures are caught and mapped to the result union. There is no second `generateStructured` method or `json`/hyphenated status union. The caller supplies only the selected course's passages or, for filing, one explicitly identified unfiled item's passages. The gateway receives these data and has no database, retrieval, save, filing or retry capability.

The result union distinguishes:

| Result | Meaning and caller behavior |
|---|---|
| `ok` with `data` and model identity | Runtime-validated JSON of the requested shape; the generic T alone does not validate it. |
| `unavailable` with a safe reason | Disabled/missing model, connection failure or timeout. Chloe retains manual behavior; Ask can show its disclosed retrieval-only path. |
| `invalid_output` with a safe reason | The model answered but its JSON is malformed or fails the requested schema. Do not display it as a verified answer. |

**Responsibilities match the published reply.** The gateway checks JSON/schema shape. Chloe's `claims.ts` checks that a fact cites an available input passage and that its date/claim is supported. Chloe's `filing.ts` supplies the existing-course candidates and rejects an unknown course suggestion. The gateway does not take ownership of that allowlist or create courses. Claims/summaries use course scope; only filing suggestions use the unfiled scope. Authorized processing of an inbox item does not make it visible to course queries.

Lawrence's Ask validates answer references against the actual retrieved passages before display. If a caller supplies a schema with enum-constrained passage IDs, the gateway validates that schema too; it does not infer facts or repair citations. Source text is delimited untrusted data and cannot grant actions.

Use local Ollama only. The first generation candidate remains `gemma3:4b`; it is not a measured final selection. Use an injected HTTP transport, `POST /api/generate`, `stream: false`, and the `format` schema, then parse and validate the returned JSON locally. Bound request duration, input/output sizes and aborts through named configuration. These are protective limits, not claimed performance measurements. Allow only a configured loopback endpoint, reject redirects/off-machine endpoints, and do not pull a model or switch providers in a request.

Use Ajv 8 for runtime JSON Schema validation; add the dependency and lockfile only after plan approval. Pin its resolved version then. It is internal and does not add a `validate` callback to the public GatewayRequest. An invalid/unsupported schema is a safe caller-visible configuration failure, never an unchecked exception.

**First code delivery after approval:** `src/library/gateways/fake.ts` exports `fakeGateway` and a configurable fake factory with fixed `ok`, `unavailable` and `invalid_output` modes, plus a minimal calling example in the gateway test/README. It makes no model/network call and is published with the contract first so Chloe can write Steps 9–12 against it. It is a test double, not Gate 2.

**Gate 2:** After the real adapter can be called, its smoke test passes and the commit is accessible on `xiaolong/model-search`, notify Chloe on Issue #14 with that exact commit hash, import path and test command. A direct Ollama API probe or a working fake does not open Gate 2.

API references checked December 6: [Ollama generate](https://docs.ollama.com/api/generate), [structured outputs](https://docs.ollama.com/capabilities/structured-outputs), [Ajv validation](https://ajv.js.org/guide/getting-started.html). A schema-constrained API response still requires application validation.

### 4.4 Semantic-score port

Keep `SemanticScorer.score(left, right): Promise<SemanticScore>` and its existing union. Use a separate local embedding model: the first candidate is the already installed `nomic-embed-text:latest`, called through `/api/embed`. `gemma3:4b` generates text/JSON and is not asked to invent a numeric similarity score. Validate vector count, dimensions, finite values and nonzero norms before computing cosine similarity. Record the model identity and use its raw cosine scale [-1, 1] when later calibrating Y. Missing/invalid vectors and transport errors resolve to `missing` or `unconfident`, never a thrown exception or a generated confidence number.

An installed embedding adapter may be connected only after its input/output and numeric scale are measured and documented. X/Y stay unmeasured until their own evaluation; an embedding's existence cannot activate merging. Preserve the approved rule: below X stays separate; at/above X requires a usable score at/above measured Y to merge; a missing/unconfident score flags only when the thresholds have actually been measured. Current null thresholds leave the database comparison inactive.

**Hybrid-search gap is explicit:** This plan delivers keyword search and the embedding-based pair-score port. It does not yet implement a persistent vector index or hybrid result fusion. Its SearchResult therefore says `mode: "keyword"`. US-19/FR-12 hybrid acceptance remains open; a successful embedding probe does not close it. Tell the team this at review and do not describe this slice as hybrid search in the README or video. Completing hybrid retrieval remains an MVP gap requiring later work or an explicit team scope decision. Reference: [nomic-embed-text](https://ollama.com/library/nomic-embed-text), [Ollama embeddings API](https://docs.ollama.com/api/embed).

### 4.5 Shared-file coordination before implementation

**December 8 coordination update:** For Xiaolong's subsequent changes, source and merge notices are recorded in GitHub PR/Issue comments. WhatsApp is read-only under his instruction; owner review and the one-branch-at-a-time merge order still apply. Earlier group notices remain historical.

Use the current GitHub coordination channel for source and merge notices; earlier WhatsApp group notices are historical. WhatsApp remains read-only. A source change outside the approved PR #23 boundary requires owner coordination before implementation.

Lawrence approved Step 6's rowid/read projection and still reviews the broader FTS/store-hooks diff. Refresh from the shared branch before a future push and agree the one-branch-at-a-time merge order. The current work does not modify `main.ts`, `jobs.ts`, `course-gate.ts` or `server.ts`, or merge Iris's branch. Do not change save identity, version policy, filing rules or extraction retry rules under an index fix. If a change alters a business rule, stop that change for the existing unit's review.

Ajv and Chloe's extraction dependencies were already integrated through earlier reviewed branches. PR #23 and the current local corrections leave `package.json` and `package-lock.json` unchanged. Any later dependency change requires fresh owner coordination and npm-generated lockfile validation; do not hand-merge lockfile entries or drop agreed dependencies.

Keep the current @types/node ^26 unchanged. Lawrence confirmed Node 22.23.3 and npm 10.9.9, and Step 2 verified FTS5 on that runtime. The installed default executables now match those versions; no type-definition downgrade is needed.

## 5. Exact implementation paths

All application code stays outside `aidlc-docs/`. This table records the module's implementation paths; the current December 9 review boundary limits what may change now.

| Path | Planned change |
|---|---|
| `src/library/query/contracts.ts` | Evidence refs, stored-read projection, search/fetch DTOs and read-only port types. |
| `src/library/query/word-search.ts` | Safe literal query normalization, bounded ranked search and exact fetch. The legacy compatibility path remains separate and unchanged. |
| `src/library/index/word-index.ts` | FTS5 schema/migration helpers, affected-document writer and explicit rebuild. Writer construction is separate from query construction. |
| `src/library/gateways/contracts.ts` | Structured-generation request/result and passage-validation contracts for Chloe/Ask. |
| `src/library/gateways/fake.ts` | First delivery: exported fakeGateway and configurable fixed-result modes for Chloe's tests. |
| `src/library/gateways/validate.ts` | Internal JSON Schema compilation/validation; no fact or filing-policy decisions. |
| `src/library/gateways/ollama.ts` | Delivered loopback-only generation adapter with injected transport, cancellation, limits and safe validation/failure. No change in PR #23. |
| `src/library/gateways/semantic-score.ts` | Nomic embedding adapter for the existing score port, vector checks and missing/unconfident fallback; X/Y stay open. |
| `src/library/store.ts` | Review with Lawrence first: created_on/rowid tie-breaker, selected successful-passage projection, FTS writer hooks/transactions. No read_sequence column/backfill. Coordinate Chloe's fact/summary diff. |
| `src/library/course-gate.ts` | Unchanged in PR #23 and the current local corrections; retain the legacy search behavior and payload. |
| `src/library/jobs.ts` | Unchanged. Existing extraction attempts reach the index through store hooks; no new extraction retries or scorer wiring. |
| `src/library/main.ts` | Unchanged. Preserve startup composition, loopback 4310 and `data/` placement. |
| `tests/library/model-search.helpers.ts` | Sanitized read/passage/course fixtures and injected fake transport; temporary SQLite only. |
| `tests/library/word-index.example.test.ts` | Actual FTS5 index, refresh, re-extraction, restart, no-model and failure/retry tests. |
| `tests/library/search.example.test.ts` | Search/fetch, input handling, exact IDs, bounds, compatibility and course moves/unfiling. |
| `tests/library/model-gateway.example.test.ts` | Published contract/fake example, transport success, missing/timeout, invalid JSON/schema, and no action/write capability. Fact/reference support and existing-course policy remain caller tests. |
| `package.json`, `package-lock.json` | Earlier Ajv/extraction dependency integration is complete. Unchanged in PR #23 and the current local corrections; retain @types/node ^26. |
| `tests/library/model-search.property.test.ts` | Domain-generated reference round trips, query normalization, bounds, read-selection and course-scope invariants. Shrinking remains enabled and the seed is reported. |
| `README.md` | Append model/search setup, fallback and measured-run instructions; retain existing team/library documentation. |
| `aidlc-docs/construction/u-01/code/model-search-summary.md` | Actual implementation results, shared contracts, limitations and real test/model evidence after generation. |

Reuse Node, SQLite and the existing test dependencies; no dependency addition is needed for PR #23. No second database, hosted service, server route, MCP transport, UI, extraction adapter or default-folder setup is included. Keep `tests/library/thresholds.later.test.ts`. Shared-file changes follow the coordination and current review boundary above.

## 6. Numbered implementation sequence

- [x] **Step 1. Deliver the published contract and fake first.** Delivered `contracts.ts`, `fake.ts` and seven examples through [PR #18](https://github.com/lawrencegranda/INFO-5940-project/pull/18), merged at `6ce9e0b`. The prior shared baseline was `7d470b1`; the tested combined tree had 147 passing tests and 2 threshold todos. The group notice preceded the merge and the [hash handoff](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7499416069) was posted. Chloe has since completed her Step 9 with the fake. This was not Gate 2.
- [x] **Step 2. Confirm team-runtime/FTS5 and local-model prerequisites.** Verified the official Node 22.23.3 macOS installer against its published SHA256 and trusted Apple signature/notarization, then used its extracted arm64 runtime with npm 10.9.9 for the full project checks. After system installation, the default `/usr/local/bin/node` and `/usr/local/bin/npm` were verified as 22.23.3 and 10.9.9; the full suite passed again with local loopback ports allowed: 35 tests passed, 2 threshold todos, and typecheck passed. SQLite 3.51.3 passed an in-memory FTS5 create/insert/MATCH probe. Local Ollama 0.30.11 passed Gemma structured-JSON and Nomic embedding probes; see the Step 2 verification below. Keep @types/node ^26. Application transport/schema failure tests remain in Steps 3-4. Installing/testing a model does not deliver the application gateway or open Gate 2.
- [x] **Step 3. Implement the real local gateway before FTS.** Added `ollama.ts` and internal `validate.ts` against the unchanged published contract. Refreshed from shared `6ce9e0b` and sent the exact path/dependency notice to the INFO 5940 group before editing. Added pinned Ajv 8.20.0 and regenerated the lockfile while retaining the extraction dependencies and Node types. The adapter uses one local request, synchronous draft-07 validation, explicit limits, cancellation, and safe `unavailable`/`invalid_output` results. Fact support stays in claims.ts and existing-course suggestions in filing.ts. No shared application source or route changed.
- [x] **Step 4. Test the real adapter and open Gate 2 when real.** The real adapter and fake-transport tests passed, including missing model, timeout/abort, invalid JSON/schema and late-response cleanup. Published callable commit `cf79d398e147c4d911d3ba5ff7be4bd32a119208` on this branch and posted [Gate 2 on Issue #14](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7504682752) with the exact hash, import path, `npm run smoke:gateway`, observed results and draft PR #19. This is available for Chloe's real-model integration; PR #19 is now merged at shared `8f3be16`, with the final handoff in comment 7534855511.
- [x] **Step 5. Implement the separate embedding score port.** Delivered `createOllamaSemanticScorer` through PR #21 at shared `dbcfacb`, preserving the existing port/union. Both full texts use the symmetric `clustering: ` prefix and `truncate: false`; strict vector validation and bounded transport protect the raw cosine score in [-1, 1]. Model identity/digest, 768 dimensions and synthetic results are recorded below. Combined integration checks passed 323 tests with 2 threshold todos, typecheck and both local-model smoke scripts. At that delivery, Step 6 and FTS were still ahead. The current keyword-search status is recorded below; scorer wiring, X/Y calibration, automatic merge activation and hybrid retrieval remain deferred.
- [x] **Step 6. Agree the shared-store integration and fix the same-day tie.** The ordering portion is complete following [Lawrence's December 8 request](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7522911494): `latestSuccess()` now uses `ORDER BY created_on, rowid`, matching Chloe's existing `listCitablePassages` tie-break. Three deterministic regressions cover same-day A → B, later partial/failed/unsupported reads, date priority, course isolation and original preservation. GitHub coordination precedes this edit; Xiaolong limited WhatsApp to read-only. The shared baseline is `6ce9e0b`. The stable-ID projection is implemented on `xiaolong/model-search`: `store.selectedRead(documentId)` returns the current version's latest successful read with its `documentId`, `versionId`, `textReadId` and each passage's stable `passageId`, position, quote and location; `store.findPassage(ref)` returns one passage of a successful read only when the full document/version/read/passage chain matches, so a retained historical read stays fetchable by its exact reference. Course membership is not copied; callers read the document's current course at query time. Existing methods and the schema are unchanged. Five examples in `tests/library/selected-read.example.test.ts` cover same-day A → B, later unusable reads, no fallback to an older version, broken reference chains and reopen stability. On December 9 Lawrence [approved Step 6 and its `store.ts` change at `c0e9174`](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7569422348) and allowed Steps 7-10 and the Step 12 preparation on PR #23, with `server.ts`, `jobs.ts`, `main.ts` and `package.json` untouched, X/Y unwired and Step 11 pending. No read_sequence column or save/version/filing rule change. Older successful body-only reads without stored passages remain untouched and need re-extraction before appearing in the new keyword search; the index does not materialize stored passages.
- [x] **Step 7. Build the persistent FTS5 writer.** Add the derived index in the same SQLite through the reviewed store bridge. Refresh affected documents, replace obsolete entries and test reopen/idempotence. Retain original bytes and authoritative passages. Start with fixtures; this step does not require Chloe's real extractor. Implemented locally on `xiaolong/model-search` after Step 6: `src/library/index/word-index.ts` creates the `word_index` FTS5 table (one row per document: body, plus unindexed document, version and text-read IDs; no course column) and its writer. `store.refreshWordIndex(documentId)` replaces the document's entry with its selected read, or removes it when the current version has no usable successful read; `store.rebuildWordIndex()` drops and rebuilds every entry. Passages are joined with a newline separator. Each write runs in one transaction. If FTS5 cannot be created, the library still opens and the writer reports `unavailable`. Six examples in `tests/library/word-index.example.test.ts` cover stable IDs, separators, idempotence, obsolete-entry replacement, new versions, failed/unsupported/empty reads, reopen and rebuild, merge and unchanged originals/passages. Lawrence [approved this step](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7593044449) on December 10, and PR #23 merged it the same day.
- [x] **Step 8. Connect store indexing hooks and preserve compatibility reads.** Keep save behavior, two automatic extraction attempts and manual retry semantics unchanged. Do not edit `jobs.ts`, `main.ts`, `course-gate.ts` or `server.ts`; do not add query-triggered rebuilds, model calls or writes. The published implementation refreshes the index after `save`, `recordExtraction` and `mergeInto`, so existing background reads reach it through store hooks. It logs refresh failures without failing the underlying write and fills the index on first creation. Five examples in `tests/library/word-index-wiring.example.test.ts` covered the original wiring. The local correction adds durable revision/completion/dirty state, read-only startup freshness checks with bounded repairs and two update attempts while preserving successful extraction. Dirty-document failures show as `index_unavailable` for the affected course; true global FTS/schema or incomplete-fill failures may affect all courses, and document reads are unchanged. The schema-check latch finding is resolved in `52a86d6` and covered by eight initialization regressions. Saves and merges never refill the whole index; the background text-read job, an explicit refresh/rebuild or startup does. Stored passages are never written. The published baseline failure-recovery and compatibility regressions passed within the 392-pass/2-todo suite; the schema-isolation follow-up in `52a86d6` passes 400 tests with 2 threshold todos and the recorded typecheck/whitespace checks. Lawrence [approved this step](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7593044449) on December 10, and PR #23 merged it the same day.
- [x] **Step 9. Implement the consumer-reviewed search/fetch payload.** Lawrence and Safi accepted Section 4.2; Iris adds the HTTP routes. Export `searchCourse` and `fetchPassages`; do not edit `server.ts`. Keep literal FTS queries, deterministic ranking, current-membership filtering, 320-code-point previews and exact historical successful references. Fetch at most 50 passages, with an 8,000-code-point quote cap, `complete: false` and range metadata when shortened; there is no cursor/continuation protocol. The published implementation in `query/contracts.ts` and `query/word-search.ts` lower-cases NFC-normalized literal query words (at most 32, repeats dropped); FTS performs tokenizer folding, with every word quoted. The verified local correction retains the original case of NFC query words and aligns indexed NFC text and passage/preview selection with FTS itself rather than a separate JavaScript folding approximation. Highlighting is bound by the full string document/version/read identity chain; the pinned SQLite runtime can ignore a numeric rowid parameter alongside MATCH. Membership is checked at query time, stale selected-read entries are skipped, and exact historical successful reads remain fetchable. The query examples now pass 25 tests and the generated model/search file passes five properties, including the shrunk cross-document highlight regression. Lawrence [approved this step](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7593044449) on December 10, and PR #23 merged it the same day.
- [x] **Step 10. Verify persistence, source references and properties.** Test inbox → course, course A → B, unfile, stale index rows, unchanged historical quotes, missing/foreign refs, same-day reads, long-passage truncation disclosure and restart. Use realistic fast-check generators with shrinking and reported seeds. Confirm source bytes and query read-only behavior remain unchanged. Implemented locally on `xiaolong/model-search` after Step 8: `tests/library/model-search.property.test.ts` adds five fast-check properties (seed 20261209, overridable with `FAST_CHECK_SEED`, shrinking on). They generate course libraries with inbox → course, course A → B and unfile moves, repeated and same-day reads, failed, partial and unsupported reads, stale and unknown index rows, multi-script text and quotes around the 8,000-code-point cap, and check exact result sets, representative passages, preview bounds, historical-quote round trips, missing references, restart and that queries leave index rows, row counts and original bytes unchanged. The earlier query-word property found a Cyrillic folding mismatch; the current helper retains NFC literal case and delegates matching to FTS. Expanded Unicode generation and seed 20261209 pass on the corrected tree. Shrinking also exposed numeric-rowid highlighting selecting another matching document; that exact two-document example is now a regression. Historical published-tree runs also passed seeds 1, 42, 777 and 20261210. Lawrence [approved this step](https://github.com/lawrencegranda/INFO-5940-project/pull/23#issuecomment-7593044449) on December 10, and PR #23 merged it the same day.
- [x] **Step 11. Integrate real extracted text after Gate 1.** Reviewed and accepted in pull request 34; Chloe's accepted Gate 1 is not reopened. In the later integration check, exercise PDF/HTML keyword search and source locations, including omissions. Share search contracts/results with Lawrence, Safi and Iris. Actual live LMS saves still wait for Safi. Record no-model fallback, observed latency and failures; do not call keyword retrieval hybrid search.
  - [x] Automated PDF and HTML checks through the real extractor, job runner, `/hits`, `/passages` and Ask without a model: `tests/library/real-text-search.example.test.ts`.
  - [x] Local check on rendered copies of the two `course-materials/` documents, with search times and failures recorded in [model-search-summary.md](../u-01/code/model-search-summary.md).
  - [x] Check files from a real Canvas course with `scripts/smoke-text-search.ts`: two PDFs and one page, downloaded by hand. Live saves through the extension stay with Safi's Step 8.
  - [x] Reviewed with pull request 34. Live saves through the extension stay with Safi's Step 8.
- [ ] **Step 12. Run regression and prepare the shared review.** Run typecheck, targeted examples/properties and the existing library suite on Node 22.23.3/npm 10.9.9. Keep threshold todos until X/Y are measured. Record actual code summary/README limits and hand state facts to Lawrence. The historical preparation run on December 9 reported 359 passing tests, 2 threshold todos, passing typecheck/whitespace checks and 39 targeted model/search tests; a textual `git merge-tree` check found no conflict with shared `dbcfacb`. Those results describe the earlier published application tree, not the current local review corrections. Steps 6-10 and Step 12 preparation are published in PR #23 at `8058875`; its title/body request broader review. The correction baseline published at `e69b761`, after merging shared `c9fcff7`, passed 392 tests with 2 threshold todos (40 files passed, 1 skipped), 72 model/search tests, typecheck and whitespace checks. The schema-isolation follow-up in `52a86d6` is published on PR #23; it passes 400 tests with 2 threshold todos (41 files passed, 1 skipped), 80 model/search tests, typecheck and whitespace checks. Shared Build and Test follows integration; Operations is out of scope.
  - [x] Clean install, full tests, typecheck and whitespace check on the merged branch at `32301a1`.
  - [x] Save, search, exact passages, Ask and the MCP search tool in the running app. The table in the summary shows what was checked with the model on and with it unreachable. Results and findings are in [model-search-summary.md](../u-01/code/model-search-summary.md#step-12---checks-on-the-merged-branch).
  - [x] Update this plan, the summary and the README limits.
  - [ ] Check Ask again after PR #32 merges, because it replaces the Ask flow tested here.
  - [ ] Review by Lawrence, who owns `aidlc-state.md`.

- [x] **Step 13. Keyword fallback after an empty all-words search.** Issue 29, rule 35. Xiaolong owns this. In `searchCourse`, keep the all-words search first. When it finds nothing, return a ranked partial match. The `SearchResult` shape stays the same, so `/hits`, Ask, and `search_course` change together, and `server.ts` is not edited. A query whose words all match returns the same hits as before. A property test locks that. This is not semantic search and does not use the Nomic scorer. Step 11 remains his as well.

Checkboxes reflect actual generation only. Approving the plan does not complete a step or a story. Record the first unchecked step on each resume. Do not claim U-01, US-19 hybrid retrieval, actual Codex use or all-source acceptance from this module's fixture tests.

## 7. Verification and review gate

The published Q4 contract is fixed for implementation. New search/fetch details and shared-store hooks remain integration review items, not a second functional-design phase. Gateway work proceeds first; unresolved store integration must not hold the independent fake or real gateway behind FTS. No application implementation starts until this code plan is approved.

Historical Step 1 checks under the official Node 22.23.3 runtime reported 35 passed and 2 threshold todos, with typecheck passing and property seed 20261205. Later gateway, semantic-score and published keyword-search results are recorded below and in the code summary. The pushed `e69b761` correction baseline recorded 392 passing tests and 2 threshold todos. The published schema-isolation follow-up in `52a86d6` has its own verified 400-pass/2-todo result, typecheck and whitespace checks. `FAST_CHECK_SEED` must reproduce property failures. Document actual failing cases and keep minimized regressions. The separate model environment probes below are not application-model acceptance.

Before presenting generated-code completion, report which stories are covered, which module dependencies are still missing, which real model/source tests ran, and any remaining semantic/X/Y/actual-Codex gaps. INFO5940 workflow integrity, local scope and documentation/code separation remain applicable; the historical Inception-only stop does not restart. Partial PBT covers the pure/read/reference invariants here; disabled Security/Resiliency extensions are not silently enabled.

### Plan approval

A) Approve this model/search code plan and its sequence. Deliver the contract/fake first, then the real gateway without waiting for FTS. Shared-source changes still require group notice, owner review and agreed merge order.

B) Request changes. Name the path, contract, dependency or step to revise before implementation.

C) Other — describe the requested next action.

[Answer]: A. Lawrence, Issue #14, 2026-12-07T02:29:34Z: "I accept section 4.2 and section 4.3. You can write the code." Chloe, 2026-12-07T02:25:30Z: "With those, I approve your plan from my side." Safi's acceptance was pending at that approval and was supplied later in comment 7492453293.

The approval is logged in `aidlc-docs/audit.md` on this branch. It does not modify the approved design or `aidlc-state.md`.

## Historical planning verification — December 6, before approval

The local branch/base and shared audit/state/source preservation were checked. This revision aligns the published Q4 contract, adds fake-first/Gate 2 handoffs, moves the real gateway before FTS, proposes the rowid-only ordering fix, removes the fetch continuation protocol, and makes keyword-versus-hybrid limits explicit. It preserves @types/node ^26, asks Lawrence to confirm the team runtime, and coordinates dependency manifests/lockfiles with Chloe. The plan is prepared for the requested publication/review; approval and all 12 generation steps remain pending.

## Historical environment preflight — December 6, before Step 2

| Check | Actual result | Limit |
|---|---|---|
| Default executable Node | v20.13.1; importing node:sqlite failed with ERR_UNKNOWN_BUILTIN_MODULE. | Current default cannot run this library. No global Node setting was changed. |
| Isolated Node 22 | v22.23.5 with SQLite 3.54.1; created an in-memory FTS5 table, inserted text and retrieved it with MATCH. | Capability check only. Re-run FTS5 and project checks on the team Node/npm versions confirmed by Lawrence; @types/node 26 alone is not runtime proof. |
| Ollama | Service/client 0.30.11 reachable. gemma3:4b was installed during preflight; nomic-embed-text:latest was already installed. | Model files are outside the source repository. |
| Gemma structured output | Direct /api/generate call with synthetic evidence and JSON Schema returned exactly deadline=2026-12-16 and passageId=p1; local checks passed. Observed 6.632 seconds. | One API compatibility probe, not application gateway delivery, answer-quality acceptance or Gate 2. |
| Nomic embeddings | /api/embed returned three finite 768-dimensional vectors in 0.712 seconds. Synthetic same-topic cosine 0.800654, different-topic 0.466524. | A three-text capability probe does not calibrate Y, prove retrieval quality or complete hybrid search. |

The probes used synthetic text on local Ollama. No private course material, module source changes, shared audit/state edits or application-model acceptance are claimed.

## Step 2 verification — December 6

- **Workspace and Git:** the lasting clone is on `xiaolong/model-search`. Its local author is `xiaolonglin1124-bit`; its SSH push target uses that account's existing key. A push dry run succeeded.
- **Official runtime:** Node 22.23.3, arm64, and bundled npm 10.9.9 were extracted from the verified official macOS installer. The installer SHA256 is `55c853a53b4bf88c1d8fd70e6add0b22b49c0e76352d4044caaa90512734ab7e`; trusted signature and notarization checks passed. After administrator installation, the default `/usr/local/bin/node` reports v22.23.3 and `/usr/local/bin/npm` reports 10.9.9. The default runtime also passed the in-memory FTS5 probe, full suite and typecheck without a PATH override.
- **Full current-branch checks:** 12 test files passed and the threshold file retained 2 todos; 35 tests passed, none failed. All 7 fake-gateway examples passed under Vitest. Typecheck passed. These results passed both with the extracted runtime and, after installation, the default runtime. The HTTP tests require local loopback ports; the sandbox's initial EPERM failures cleared when the suite ran with those ports allowed. No package or lockfile change was needed.
- **FTS5:** Node's SQLite 3.51.3 created an in-memory virtual table, inserted a synthetic passage and retrieved the expected passage with MATCH.
- **Generation:** Ollama 0.30.11 with `gemma3:4b` returned the schema-conforming synthetic deadline and passage id through `/api/generate` in 5.090 seconds.
- **Embeddings:** `nomic-embed-text:latest` returned 3 finite, nonzero 768-dimensional vectors through `/api/embed` in 0.577 seconds. Synthetic same-topic cosine was 0.923084 and unrelated-topic cosine was 0.475782. These values do not calibrate Y or establish retrieval quality.
- **Team handoff:** [Issue #14 update](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7471450136) identifies Step 1 at `8cc9621`, confirms the passage/order/fake decisions and Lawrence's Chloe-first merge order, and keeps the Step 1 PR after her merge. The real adapter and Gate 2 remain pending.

Only synthetic local model inputs were used. Step 2 confirms runtime and model capabilities; it does not implement a real gateway, an embedding scorer, FTS indexing or hybrid retrieval.

## Step 1 integration verification - December 7

Updated this branch from Chloe's merged extraction handoff at `7d470b1` (PR #17). The only audit conflict was resolved by retaining the complete shared prefix and all 43 new entries from both branches, ordering the new entries by timestamp. Relative to the shared branch, this handoff adds the gateway contract, fake and seven example tests, plus the personal plan and audit records; it changes no existing application behavior.

On the installed Node 22.23.3/npm 10.9.9 runtime, `npm ci --ignore-scripts`, `npm test` and `npm run typecheck` passed: 147 tests passed, 2 threshold todos, 22 test files passed and 1 skipped. Property tests reported seeds 20261205 and 20261207. Audit review then corrected the personal records to follow the full shared prefix in `23a6c92`. The required group notice was sent, PR #18 merged at `6ce9e0b`, and the merged-hash handoff was posted on Issue #14. Steps 3-12 were pending at that handoff.

## Real adapter verification - December 7

Step 3 adds `createOllamaGateway` in `src/library/gateways/ollama.ts` and synchronous draft-07 validation in `validate.ts`, with pinned Ajv 8.20.0. The group received the exact path/dependency notice before edits. The shared baseline was refreshed at `6ce9e0b`; the contract, fake, store, job runner, startup composition, routes and shared state are unchanged.

`npm test` passed with 200 tests and 2 threshold todos (24 files passed, 1 skipped). `npm run typecheck` and `git diff --check` passed. This includes 50 adapter examples and 3 properties, each with 50 generated cases and seed 20261207. The properties keep shrinking and allow 15 seconds for parallel schema compilation. The pre-existing knowledge fixture now scopes a Date-only fake clock to its fixture day; its previous hardcoded date failed after UTC midnight. No production date/ordering behavior changed.

The final `npm run smoke:gateway` passed through the actual adapter and local `gemma3:4b`: the synthetic course deadline and passage reference returned `ok` in 1.933 seconds, the unfiled suggestion returned `ok` in 0.844 seconds, and a nonexistent model returned `unavailable`. An earlier smoke took 5.233 and 1.244 seconds respectively. These are observations, not quality or latency acceptance. No private course inputs were used. The source review found and fixed late-response cancellation after timeout, covered by a regression.

Step 4 publication/Issue notification completed at `cf79d39`, with draft PR #19 awaiting shared integration review. The pre-edit team-group notice was sent and Lawrence reacted with a thumbs-up; the separately attempted Gate 2 group follow-up was not verified as sent because native input became unavailable. Issue #14 is the verified Gate 2 handoff. Step 5 is the next implementation step. Chloe's source-role/job-wiring questions and proposed conflicts route remain team decisions; they do not expand the gateway's responsibilities. Stable passage IDs remain a later shared-store coordination item.

## December 8 review and ordering correction

Lawrence approved the Ajv/lockfile diff in PR #19 and explicitly requested the rowid correction in [Issue #14 comment 7522911494](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7522911494). Xiaolong approved handling the correction and merge. The only additional production change is the one-line `latestSuccess()` ordering. The unchanged old query produced two deterministic regression failures with reversed lexical UUIDs; the corrected query passes all three new examples. The complete suite reports 203 passed, 2 threshold todos (25 test files passed, 1 skipped), with typecheck and whitespace checks passing on Node 22.23.3/npm 10.9.9.

The source coordination and merge notice are recorded on [PR #19](https://github.com/lawrencegranda/INFO-5940-project/pull/19#issuecomment-7533634663). WhatsApp is read-only under Xiaolong's instruction; no message was sent during this work. `listCitablePassages`, model contract/fake, jobs/startup/routes, dependencies and shared state stay unchanged by this correction. The stable-ID projection and the remaining Step 6 integration are not claimed complete. Step 5 remains the next implementation task after this requested merge.

## PR #19 merge completed - December 8

Merged into `construction/01-functional-design` at `8f3be1604680eab0fe3642e5763c790c516a3caa` and posted the [GitHub handoff](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7534855511). The merge tree is identical to tested head `fbe14ab`; the pre-merge 203-pass/2-todo and typecheck results apply without another run. The local personal branch was fast-forwarded to that merge. Main is unchanged. Step 5 remains next; stable-ID projections keep Step 6 open.

## Step 5 verification - December 8

Published the exact source/supporting-file scope before editing in [Issue #14 comment 7536588111](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7536588111), using GitHub coordination under Xiaolong's read-only WhatsApp instruction. The shared baseline remained `8f3be16`; the personal branch also retains its append-only merge record. No dependency, lockfile, existing generation gateway/contract, store/job/startup/route, threshold or shared-state code changed. `package.json` adds only `smoke:semantic`.

The adapter uses `nomic-embed-text:latest`, 768 expected response dimensions, model digest `0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f`, and the same `clustering: ` prefix on both inputs. This follows the model's grouping/deduplication task. `/api/embed` receives the full pair with `truncate: false`; oversized-context HTTP refusal is `missing`, never a score over a silently shortened input. Input/response cap violations and unusable successful vectors return `unconfident`. `dimensions` is an expected response-length check, not requested vector reduction. Raw cosine remains [-1, 1] and does not estimate confidence.

`npm run smoke:semantic` passed through the actual adapter: identical score 1 (867 ms), paraphrase 0.9314717821509205 (65 ms), unrelated control 0.5980685737204078 (46 ms), reversed pair the same 0.9314717821509205 (39 ms), missing model `missing`, and over-context input `missing`. Only synthetic inputs were used. These observations do not select Y, establish general retrieval quality or calibrate a merge threshold.

`npm test` passed 271 tests and retained 2 threshold todos (27 files passed, 1 skipped); typecheck and whitespace checks passed on Node 22.23.3/npm 10.9.9. New coverage: 58 examples and 10 numeric-property/anchor tests, including four generated properties with 100 cases each, shrinking and seed 20261208. Tests cover loopback/redirect restrictions, no truncation, model and vector validity, UTF-8 byte limits, body/ignored-signal timeouts, late-body cancellation and malformed JavaScript cancellation settings. Independent review found the malformed-signal cleanup edge; the guard and regression fix it. Existing score port and null X/Y are unchanged; job integration remains a later reviewed step.

## Step 5 owner review and local synchronization - December 8

Lawrence's [review](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7537681754) accepts the adapter and `smoke:semantic`, requires updating from the shared branch, retaining both smoke commands, and appending personal audit notes after existing shared entries. The scorer must remain unwired and X/Y unmeasured.

- [x] Integrate shared `3e3f3b703dcc38f74c78940a58530893e8bf7d4a` locally into `xiaolong/model-search`.
- [x] Resolve `package.json` with every shared script plus `smoke:semantic`; retain `smoke:knowledge` exactly. Dependencies and lockfile are unchanged.
- [x] Keep the complete shared audit byte prefix, followed by all three personal records and the new local synchronization record. Do not reorder shared entries or alter incoming shared state.
- [x] Verify shared production files and null thresholds match the incoming branch; semantic scoring remains unwired.
- [x] Validate the combined tree: 323 tests passed, 2 threshold todos; typecheck and whitespace checks passed on Node 22.23.3/npm 10.9.9. Both real-model smoke scripts completed with synthetic data only.

`smoke:semantic` reproduced scores 1 / 0.9314717821509205 / 0.5980685737204078, pair symmetry, and safe missing-model/over-context results. `smoke:knowledge` saved the syllabus/announcement facts, retained the two unknown-source deadline conflict, drafted a summary and suggested the existing INFO course. Its passage check rejected one incorrect model exam-place fact; the smoke script reports observations rather than asserting factual quality. These checks do not calibrate X/Y.

Xiaolong subsequently authorized publication. Pushed the verified integration commit `e6fb17e0c049643522e8b3f1a53eba3ecfdf6dcb` to `xiaolong/model-search`, updating draft PR #21. The follow-up workflow record changes documentation only, so the tested application tree is preserved. No PR merge or new issue/PR comment was performed. Step 6 and later implementation remain paused.

## PR #21 shared merge completed - December 8

After Xiaolong explicitly authorized merging, marked PR #21 ready and merged it into `construction/01-functional-design` at `dbcfacb8c3bf659c1c4830cdc33fc0d2d15b04c7` through `xiaolonglin1124-bit`. The merge parents are shared `3e3f3b7` and PR head `ba0ea06`; its tree `b19d04f8e5924347b7be3076751cd6f4e395e87c` exactly equals the tested-head tree. The 323-pass/2-todo, typecheck and two smoke results therefore cover the shared delivery without repeating unchanged checks. Main remains `642bd9e`. Fast-forwarded the local personal branch to the merge and appended this workflow record; no new implementation was started.

The review basis was Lawrence's favorable written comment and its pre-merge instructions, interpreted as conditional assent after those instructions were satisfied. No formal GitHub Approve review was recorded; prior references to approval of this adapter meant the written comment. No issue/PR comment or WhatsApp message was posted during this merge. Step 6 and later implementation remain paused; the scorer remains unwired and X/Y unmeasured.
