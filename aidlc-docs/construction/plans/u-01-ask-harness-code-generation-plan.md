# U-01 Ask Harness Code Generation Plan

**Stage:** Construction / Code Generation
**Unit:** U-01
**Branch:** `lawrence/ask-harness`
**Status:** Steps 1–4 are done. The one-course Ask route stays as it is. The screen posts to `POST /ask`.

The harness and an MCP agent call the same library reads. `ModelGateway.generate` returns one JSON object. There is no tool-calling package. The loop allows four reads, then an answer. Tool results are data. A passage id in the answer must have been retrieved in that turn. `notes` are sentences no file said.

- [x] **Step 1. Passages of one file.** `readDocumentPassages` and `GET /courses/:courseId/documents/:documentId/passages`. A file in another course is not found. An unread file returns no passages. References match `fetchPassages`.
- [x] **Step 2. MCP tool.** `read_document_passages` calls that route.
- [x] **Step 3. Harness.** `runAskHarness` and `POST /ask` with `{ questionId, text, courses }`. Actions are `deadlines`, `documents`, `passages`, `search`, and `answer`. A course outside `courses` is not read. Omit `courses` for every course.
- [x] **Step 4. Screen.** The Ask screen keeps the question box, the card, and the sources list. The course control is all courses, one course, or a few. The page posts `{ questionId, text, courses }` to `POST /ask`. One course stays at `#/ask/<courseId>`. A sentence no file said is labeled "Not from a file."
- [x] **Step 5. Ask reliability repair & architecture decision.** Kept `ModelGateway` (rejected native `/api/chat` `tools` and LangGraph.js after comparative benchmarking showed `gemma3:4b` lacks `tools` support and `qwen3-vl:8b-instruct` scored `5/7` vs. `7/7` with pre-retrieval). Updated `GatewayScope` in `src/library/gateways/contracts.ts` cleanly with explicit `{ kind: "courses", courseIds }` alongside `{ kind: "course", courseId }` and `{ kind: "unfiled", itemId }`, added bounded `preRetrieve`, `search` `text` fallback, separated missing-query error, gap-free cursor pagination, and prompt grounding fixes in `src/library/ask-harness.ts` (details in `aidlc-docs/construction/u-01/code/ask-harness-benchmark.md`).
