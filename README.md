# Course Copilot — INFO 5940 Class Project, Group 17

Cornell University · **INFO 5940: Special Topics in Information Science (AI Chatbots, RAG, AI Agents)** · Fall 2026

- **Methodology**: **AI-DLC `v1.0.1`** ([`awslabs/aidlc-workflows@v1.0.1`](https://github.com/awslabs/aidlc-workflows/releases/tag/v1.0.1))
- **Mid-semester Milestone (Inception Phase)**: Due **Tuesday, November 24, 2026, 11:59 PM EST** (150 pts · 15% of grade)
- **Final Project (Construction + Demo)**: Due **Wednesday, December 16, 2026** (35% of grade)
- **Course Materials & Rubric**: [`course-materials/mid-semester-milestone.md`](course-materials/mid-semester-milestone.md)

## Team Members & Tooling

| Name                     | NetID    | GitHub                                                            | Coding Agent(s)                                 |
| ------------------------ | -------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| Lawrence Granda Zarzuela | `lg626`  | [`lawrencegranda`](https://github.com/lawrencegranda)             | Claude Code, Codex, Cursor, Antigravity (`agy`) |
| Jiaxin (Iris) Li         | `jl2726` | [`irisli0926`](https://github.com/irisli0926)                     | Claude Code, Codex                              |
| Xiaolong Lin             | `xl2333` | [`xiaolonglin1124-bit`](https://github.com/xiaolonglin1124-bit)   | Claude Code, Codex                              |
| Safiullah Safdariyan     | `ss3322` | [`safi902`](https://github.com/safi902)                           | Claude Code, Codex                              |
| Chloe Wang               | `sw2322` | [`chloeshixuanwang-bit`](https://github.com/chloeshixuanwang-bit) | Claude Code, Codex                              |

---

**Milestone status** — Inception is complete through Units Generation and the approved artifacts have merged into `main`. The November 24 milestone stops before Construction. [Inception approval](https://github.com/lawrencegranda/INFO-5940-project/pull/8#issuecomment-7115984386) · [Integration PR](https://github.com/lawrencegranda/INFO-5940-project/pull/10)

## 1. Problem & Rationale for Using LLMs

Students juggling several courses have to piece together instructions from Canvas, Gradescope, EdStem, PDFs and email. An instructor can move a deadline by email while Canvas still shows the old date. During exam weeks, students can miss an update or lose track of where they left off. **Course Copilot** gives each course its own private, local workspace for saved materials, version history and answers linked to exact sources. A language model can connect differently worded instructions and extract dates and requirements from unstructured text. Saved versions and explicit source-authority rules determine which updates apply. Students can inspect the evidence when a conflict remains unresolved.

## 2. Planned LLM Integration

The app uses a local model for source-linked summaries, structured fact extraction and **Ask**. Ask retrieves a small set of passages from the selected course, checks answer citations against those passages and flags missing or conflicting evidence. When the local model is unavailable, Ask can return the retrieved evidence on its own. The model evaluation starts with **`gemma3:4b` through Ollama**. Early Construction will compare it with suitable Qwen and DeepSeek candidates and evaluate embeddings separately.

An external assistant can also query the library through a **read-only local Model Context Protocol (MCP) server**, with **Codex CLI** as the first demonstration host. The assistant can locate a course with `list_courses` and search it with `search_course`. When a deadline looks disputed, it can use `fetch_document` or `fetch_passages` to get exact evidence, then consult `get_document_history` and `get_conflicts` before answering with citations. Codex follows its own model and provider settings. [Technical environment and MCP tool list](docs/technical-environment.md)

## 3. Project Scope & Feasibility

By **December 16**, the MVP will let students use Chrome to save pages they can already access or import PDFs and local files. It will preserve originals and version history, extract available native HTML, text and PDF content, and organize saved material by course. Hybrid keyword and semantic search will support both the local Ask interface and the Codex CLI MCP demo. When course sources disagree, students can inspect the saved evidence and see whether an update is supported or the conflict remains unresolved.

The library, ingestion pipeline, Ollama model and MCP server run on the student's laptop. We can test browser capture, citation accuracy and the Codex connection early on a team laptop. The extension reports capture failures and offers manual import as a fallback. Later work includes scan and image OCR, advanced math and diagram recognition, audio and video processing, remote ChatGPT MCP, and Jev, TypeSafe AI's hosted classifier and reranker. [Product vision](docs/vision.md) · [Approved MVP and later work](aidlc-docs/inception/requirements/mvp-scope.md) · [Jev provider](https://github.com/TypeSafeAI/typesafe-playground)

## 4. Collaboration Plan

We schedule Zoom meetings as needed based on project needs and team availability. All five teammates discussed the student problem and how it shaped the Course Copilot MVP on **November 23, 2026, from 10:00 to 10:10 AM EST**. Between meetings we coordinate in the team group chat and review artifacts in GitHub draft PRs. For Inception, one teammate drives each AI-DLC stage and records feedback and approvals while the rest of the team reviews. In Construction, we will confirm leads for the nine modules in the single unit of work, build on feature branches, and integrate and test together for the December 16 demo. [Meeting minutes](aidlc-docs/inception/reviews/meeting-minutes-2026-11-23.md) · [Unit of work](aidlc-docs/inception/application-design/unit-of-work.md)

---

## Library slice

The original library slice stores saved files on the laptop and provides the existing local HTTP interface. The model adapters and course keyword-search additions are described below; capture, screens and extraction remain with their owning modules.

```bash
npm install
npm test
npm start
```

The library listens on `http://127.0.0.1:4310`. Saved courses are in `data/`. Deleting `data/` resets the library. If port 4310 is already taken, the library does not start.

After `npm start`, open `http://127.0.0.1:4310/` in a browser for the library page: Import, Inbox, Courses and Ask.

## Local model gateway (Gate 2)

Use Node 22.23.3 and npm 10.9.9. Install dependencies with `npm ci`, run Ollama locally, and install the candidate model with `ollama pull gemma3:4b` if it is not already installed. Then run:

```bash
npm run smoke:gateway
npx vitest run tests/library/model-gateway.example.test.ts tests/library/ollama-gateway.example.test.ts tests/library/ollama-gateway.property.test.ts
```

The smoke command uses synthetic evidence through the actual application adapter. It checks a course deadline and passage reference, an unfiled filing suggestion, and a missing-model response. `OLLAMA_MODEL` selects another installed local generation model for the smoke test. No model is downloaded by the adapter.

```ts
import { createOllamaGateway } from "./src/library/gateways/ollama.ts";
import type { ModelGateway } from "./src/library/gateways/contracts.ts";

const gateway: ModelGateway = createOllamaGateway({ model: "gemma3:4b" });
// await gateway.generate<YourAnswer>({ scope, prompt, passages, schema });
```

The published contract and `fakeGateway` are unchanged. `generate` returns `ok`, `unavailable` or `invalid_output`, without throwing. Transport failures, missing models, cancellation and timeouts are `unavailable`; malformed/incomplete model answers or schema mismatches are `invalid_output`. Invalid caller requests and unsupported schemas also return `invalid_output` so configuration errors stay visible. Invalid adapter settings return `unavailable`. Reasons do not include source text, model output or exception details.

The adapter sends one non-streaming [`/api/generate`](https://docs.ollama.com/api/generate) request, supplies the [JSON Schema as `format`](https://docs.ollama.com/capabilities/structured-outputs), and validates the answer locally with [Ajv](https://ajv.js.org/guide/getting-started.html) 8.20.0. It supports synchronous draft-07 schemas and local references. Unsupported dialects, unknown keywords/formats, remote references and asynchronous schemas fail visibly. Validation does not coerce types, add defaults or remove fields. The gateway checks JSON shape; callers still check factual support, course membership, citations and the existing-course allowlist.

Defaults are `http://127.0.0.1:11434`, `gemma3:4b`, a 60,000 ms deadline covering headers and body, a 256 KiB UTF-8 request-body cap, a 1 MiB UTF-8 response-envelope cap, 2,048 generated tokens, and a 16,384-token context length for the prompt and answer together. These are configurable protective limits, not latency promises. `createOllamaGateway` accepts `baseUrl`, `model`, `timeoutMs`, `maxRequestBytes`, `maxResponseBytes`, `maxOutputTokens`, `contextTokens`, an injected `fetch`, and a factory-level cancellation `signal`. Only HTTP literal loopback origins (`127.0.0.1` or `[::1]`) are accepted; redirects are rejected. A transport override is trusted test/application code. There is no retry or provider fallback inside the gateway.

This delivery is an importable model adapter. Facts/summaries/job wiring remains with the owning modules. The separate [semantic pair scorer](#local-semantic-pair-score-step-5) and [persistent keyword index](#course-keyword-search-steps-6-10) have their own boundaries and validation; the generation adapter does not provide hybrid retrieval.

## Local semantic pair score (Step 5)

With local Ollama and `nomic-embed-text:latest` installed, run:

```bash
npm run smoke:semantic
npx vitest run tests/library/semantic-score.example.test.ts tests/library/semantic-score.property.test.ts
```

Import `createOllamaSemanticScorer` from `src/library/gateways/semantic-score.ts`. It implements the existing `score(left, right): Promise<SemanticScore>` port and returns `{ kind: "score", value }`, `{ kind: "missing" }`, or `{ kind: "unconfident" }`, without throwing. Cosine uses its raw [-1, 1] scale. It is not a probability or a confidence rating.

Both texts receive the same `clustering: ` task prefix, following the [Nomic model card's deduplication guidance](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5#task-instruction-prefixes). One local [`/api/embed`](https://docs.ollama.com/api/embed) call embeds the pair, with `truncate: false`. Inputs are never silently shortened or chunked. A model context-window refusal yields `missing`; this candidate may therefore provide no score for a long document. The adapter does not substitute a partial-text score.

The response must identify the configured model and contain exactly two finite, nonzero vectors of the expected length. Invalid inputs or successful-but-unusable responses return `unconfident`. Connection/HTTP/model/configuration failures, timeouts and cancellation return `missing`. Defaults: `http://127.0.0.1:11434`, `nomic-embed-text:latest`, 768 expected dimensions, a 60-second full network deadline, 256 KiB UTF-8 request and 1 MiB response limits. Options expose those settings plus injected `fetch` and cancellation `signal`; `dimensions` validates response length and does not request dimensionality reduction. Vectors are bounded at 4,096 dimensions. Only literal HTTP loopback origins are accepted; redirects, retries and model/provider fallback are absent.

The smoke records model identity/digest, identical/paraphrased/unrelated/reversed pair scores, missing-model fallback and over-context refusal using synthetic text. `OLLAMA_EMBED_MODEL` selects another installed compatible Nomic tag. The normal tests need no running model. X/Y remain unmeasured, and this scorer is not connected to the job runner yet. Hybrid retrieval and automatic document merging are not enabled by this delivery.

## Course keyword search (Steps 6-10)

Steps 6-10 are merged through PR [#23](https://github.com/lawrencegranda/INFO-5940-project/pull/23). Step 11 searches real extracted PDF and HTML text: the automated checks are in `tests/library/real-text-search.example.test.ts`, and three files from a live Canvas course were checked locally. Saving from Canvas with the Chrome extension is a separate check. Results, search times and known gaps are in the [model and search summary](aidlc-docs/construction/u-01/code/model-search-summary.md).

Search needs no model. Run its tests with:

```bash
npx vitest run tests/library/real-text-search.example.test.ts tests/library/search.example.test.ts tests/library/model-search.property.test.ts tests/library/word-index*.test.ts tests/library/selected-read.example.test.ts tests/library/latest-success.example.test.ts
```

`FAST_CHECK_SEED` replays a property run; the default seed is 20261209.

```ts
import { searchCourse, fetchPassages } from "./src/library/query/word-search.ts";

const found = searchCourse(store, { courseId: "info-5940", query: "final exam room", limit: 10 });
// found: { status: "ok" | "index_unavailable", mode: "keyword", items: SearchHit[] }
const quotes = fetchPassages(store, { courseId: "info-5940", refs: found.items.map((hit) => hit.ref) });
// quotes: { items: FetchedPassage[], missing: EvidenceRef[] }
```

The library keeps one local SQLite FTS5 row for each document's current successful read. Store hooks update it after a new version, a completed read or a document merge. Derived metadata tracks the index revision, completed backfill and failed document updates. Startup checks freshness and repairs incomplete or stale entries; a healthy index is not rewritten. Stored passages are never written by the index: a very old successful read saved before passages existed (before December 6) has no passages and is not searchable until its text is read again. Original text and locations are retained, while derived index bodies and queries use NFC normalization. Search and fetch only read.

**Search.** Search first looks for documents that contain every query word. If a successful search finds none and the query has at least two distinct words, it tries again without common English function words such as "when" and "is", and returns documents that contain any remaining word. These partial matches are ordered by how many of the words they contain, so they can be near misses: check the quoted passage. Case and accent matching follow SQLite's `unicode61` tokenizer; query words retain their case instead of using a separate JavaScript folding rule. Punctuation and FTS operators such as `OR`, `*` and quotes are treated as plain text. SQLite also selects the representative passage, including matches spanning passage boundaries, while previews use the unchanged original text. Only documents now in the requested course are returned. Each result names one exact passage (`courseId`, `documentId`, `versionId`, `textReadId`, `passageId`), its page or character range, the document title and dates, and a preview of at most 320 Unicode code points. Results default to 10, with at most 50. `status: "index_unavailable"` means the index could not be used; it is not an empty result.

**Recovery.** Index updates receive at most two automatic attempts. A failed document update preserves the successful text read and original file; its dirty-document state returns `index_unavailable` for that document's current course without changing document reads. True global FTS/schema failures or an incomplete whole-index fill can affect all courses. The schema-check latch reported on baseline `e69b761` is fixed by `52a86d6`, with eight passing initialization regressions. Previously confirmed readiness now survives inconclusive lookup errors, while positively missing required tables or state rows invalidate it immediately. A failed search read answers only that query; the next query tries again. A save or merge updates one document's entry and never refills the whole index; a refill of an incomplete index runs at startup, from the background text-read job, or from an explicit `refreshWordIndex`/`rebuildWordIndex`. The existing text-read retry repairs a failed document. Startup retries incomplete builds and failed or stale entries; queries never trigger repairs.

**Fetch.** Up to 50 references come back in request order. A quote longer than 8,000 characters is cut, marked `complete: false`, and reports `returnedRange` and `totalCharacters`. A reference from another course, an unfiled or moved document, or one that does not resolve is listed in `missing`, with no reason given. Older successful reads stay fetchable by their exact reference.

**Limits.** This is keyword search, not hybrid search: there is no vector index. There is no stemming, so `exam` does not find `Exams`. Chinese and Japanese text is not split into words, so a search must match a whole run of characters: `考试` does not find `期末考试在周五`. A preview shows one passage, even when the query words are spread across several. Fetch has no request for text beyond the first 8,000 characters. A saved Canvas page also includes its menu text, so a search for a menu word such as `Modules` can find every saved page. Words hyphenated at a PDF line break may not be found. Right after files are saved, Ask can take more than 30 seconds while the model is still reading them; search is not affected.

The older `/search` route still returns `{ documentId, text }[]`. The library page, Ask and the MCP server use `searchCourse` and `fetchPassages`; over HTTP they are `GET /courses/:courseId/hits` and `POST /courses/:courseId/passages`. The semantic scorer is not connected, and X/Y are unmeasured.

## Capture extension and read-only MCP

The Chrome extension in `src/extension/` saves the page you are viewing, and the files you pick, to the library; see `src/extension/README.md` to build and load it, which sites it was checked on, and its known limits. The read-only MCP in `src/mcp/` lets Codex CLI list courses, search a course and fetch passages through the library's HTTP routes, with no tool that saves, edits or deletes; see `src/mcp/README.md` to connect it to Codex CLI and for a sample session.

## Repository Quickstart & Layout

- **Verify your agent loaded AI-DLC `v1.0.1`**:
  - **Claude Code**: `CLAUDE.md` is at repo root (`/config` or ask _"What instructions are currently active in this project?"_)
  - **Codex**: `AGENTS.md` is at repo root (ask _"Using AI-DLC, what workflow do you see?"_)
  - **Cursor**: `.cursor/rules/ai-dlc-workflow.mdc` (check **Settings → Rules, Commands**)
  - **Antigravity**: `.agent/rules/ai-dlc.md` (and `GEMINI.md` for `agy` CLI)
- **Shared rule details & rubric enforcement**: `.aidlc-rule-details/` (includes always-enforced [`extensions/course/info5940-rubric.md`](.aidlc-rule-details/extensions/course/info5940-rubric.md))
- **Course assignment & rubric**: [`course-materials/mid-semester-milestone.md`](course-materials/mid-semester-milestone.md)
- **AI-DLC artifacts and record** — [Inception artifacts](aidlc-docs/inception/), [audit log](aidlc-docs/audit.md), and [workflow state](aidlc-docs/aidlc-state.md). The approved Inception design records 16 functional requirements, seven non-functional requirements, 26 stories, 13 components and five logical services. [Review package](aidlc-docs/inception/reviews/step2-review-package.md)
