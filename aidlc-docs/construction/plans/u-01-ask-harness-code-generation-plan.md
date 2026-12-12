# U-01 Ask Harness Code Generation Plan

**Stage:** Construction / Code Generation
**Unit:** U-01
**Branch:** `lawrence/ask-harness`
**Status:** In progress. The one-course Ask route stays as it is.

The harness and an MCP agent call the same library reads. `ModelGateway.generate` returns one JSON object. There is no tool-calling package. The loop allows four reads, then an answer. Tool results are data. A passage id in the answer must have been retrieved in that turn. `notes` are sentences no file said.

- [x] **Step 1. Passages of one file.** `readDocumentPassages` and `GET /courses/:courseId/documents/:documentId/passages`. A file in another course is not found. An unread file returns no passages. References match `fetchPassages`.
- [x] **Step 2. MCP tool.** `read_document_passages` calls that route.
- [x] **Step 3. Harness.** `runAskHarness` and `POST /ask` with `{ questionId, text, courses }`. Actions are `deadlines`, `documents`, `passages`, `search`, and `answer`. A course outside `courses` is not read. Omit `courses` for every course.
- [ ] **Step 4. Screen.** The Ask screen's course selector is not in this step. It still calls `POST /courses/:courseId/ask`.
