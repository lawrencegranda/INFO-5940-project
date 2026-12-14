# Course Copilot — INFO 5940 Class Project, Group 17

Cornell University · **INFO 5940: Special Topics in Information Science (AI Chatbots, RAG, AI Agents)** · Fall 2026

- **Methodology**: **AI-DLC `v1.0.1`** ([`awslabs/aidlc-workflows@v1.0.1`](https://github.com/awslabs/aidlc-workflows/releases/tag/v1.0.1))
- **Mid-semester Milestone (Inception Phase)**: Due **Tuesday, November 24, 2026, 11:59 PM EST** (150 pts · 15% of grade)
- **Final Project (Construction + Demo)**: Due **Wednesday, December 16, 2026** (35% of grade)
- **Course Materials & Checklists**: [`course-materials/mid-semester-milestone.md`](course-materials/mid-semester-milestone.md) · [`course-materials/final-project.md`](course-materials/final-project.md)

## Team Members & Tooling

| Name                     | NetID    | GitHub                                                            | Coding Agent(s)                                 |
| ------------------------ | -------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| Lawrence Granda Zarzuela | `lg626`  | [`lawrencegranda`](https://github.com/lawrencegranda)             | Claude Code, Codex, Cursor, Antigravity (`agy`) |
| Jiaxin (Iris) Li         | `jl2726` | [`irisli0926`](https://github.com/irisli0926)                     | Claude Code, Codex                              |
| Xiaolong Lin             | `xl2333` | [`xiaolonglin1124-bit`](https://github.com/xiaolonglin1124-bit)   | Claude Code, Codex                              |
| Safiullah Safdariyan     | `ss3322` | [`safi902`](https://github.com/safi902)                           | Claude Code, Codex                              |
| Chloe Wang               | `sw2322` | [`chloeshixuanwang-bit`](https://github.com/chloeshixuanwang-bit) | Claude Code, Codex                              |

---

**Project status** — Inception and Construction are complete through Build and Test and integrated into `main` ([PR #10](https://github.com/lawrencegranda/INFO-5940-project/pull/10), [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53)). Operations is out of scope for the local course deliverable.

## 1. Problem & Why an LLM Fits

Students juggling several courses have to piece together instructions from Canvas, Gradescope, EdStem, PDFs, and email. An instructor can move a deadline in an announcement while Canvas still shows the old date. **Course Copilot** gives each course a private, local workspace for saved materials, version history, extracted deadlines, and answers linked to exact sources. A local language model connects differently worded instructions and extracts structured facts and dates from unstructured text, while saved versions and explicit source-authority rules surface conflicts for the student to inspect.

## 2. How the LLM Works in the Built Product

- **Local Ollama gateway (`src/library/gateways/ollama.ts`):** Sends non-streaming requests to local Ollama (`http://127.0.0.1:11434`, defaulting to `gemma3:4b` or overridden via `OLLAMA_MODEL`) with JSON Schema `format` constraints validated locally with Ajv `8.20.0`.
- **Grounded Ask & fact extraction:** Ask retrieves passages from the selected course via SQLite FTS5 keyword search, checks citations against those retrieved passages, and flags missing or conflicting evidence. Background jobs also extract structured deadlines and course summaries after a document's text is read. When Ollama is unavailable, saving, text extraction, duplicate flagging, and keyword search continue to work, and Ask returns retrieved evidence on its own.
- **Read-only local MCP server (`src/mcp/`):** Exposes 9 read-only tools over stdio (`list_courses`, `search_course`, `fetch_document`, `fetch_passages`, `get_document_history`, `get_conflicts`, `get_deadlines`, `list_course_documents`, `read_document_passages`) so Codex CLI can query the local library through its HTTP routes.

## 3. Final Scope

- **Shipped:** Chrome capture extension (`src/extension/`) and local file import; original file preservation and version history; native HTML, text, and PDF extraction; SQLite FTS5 keyword search; per-course workspace (Import, Inbox, Courses, Deadlines, Conflicts, and Ask with Mochi); flag-only duplicate review; and the 9-tool read-only MCP server (`src/mcp/`).
- **Deferred (post-MVP):** Vector/semantic scoring (removed in PR #45 in favor of SQLite FTS5 keyword search), scan/image OCR, advanced math/diagram recognition, audio/video processing, remote ChatGPT MCP, and hosted Jev reranking. See [Approved MVP and later work](aidlc-docs/inception/requirements/mvp-scope.md).

## 4. How the Team Worked

All five teammates aligned on the student problem and MVP scope during the November 23 Zoom session ([meeting minutes](aidlc-docs/inception/reviews/meeting-minutes-2026-11-23.md)) and coordinated between meetings in group chat and GitHub PRs. We followed **AI-DLC `v1.0.1`** across Inception (approved in [PR #8](https://github.com/lawrencegranda/INFO-5940-project/pull/8#issuecomment-7115984386)) and Construction (one unit of work divided across module leads on feature branches, verified together in Build and Test, and merged to `main` via [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53)).

---

## Setup, Run & Test

### Prerequisites & Settings

- **Node.js `22.23.3`** and **npm `10.9.9`** (required for Node's built-in `node:sqlite` and `--experimental-strip-types`).
- **Ollama** (optional, required for Ask answers and LLM fact extraction): install Ollama locally and pull a model, e.g.:
  ```bash
  ollama pull gemma3:4b
  ```
- **Settings / API keys:** None required. No API keys or `.env` files are used. Optional environment variables:
  - `OLLAMA_MODEL` — select another installed local Ollama model (e.g., `qwen3-vl:8b-instruct`).
  - `FAST_CHECK_SEED` — replay property-based tests with a specific seed.

### Install & Start

```bash
npm install
npm start
```

- `npm start` builds the UI (`dist/ui/`) and starts the library on `http://127.0.0.1:4310`.
- Open `http://127.0.0.1:4310/` in a browser for **Import**, **Inbox**, **Courses**, and **Ask**.
- Saved courses and SQLite data live in `data/` (gitignored; delete `data/` to reset). If port `4310` is already in use, the server exits.

### Tests & Verification

```bash
npm run typecheck
npm test
```

With Ollama running locally (`gemma3:4b` or `OLLAMA_MODEL` set):

```bash
npm run smoke:gateway
npm run smoke:knowledge
```

### Chrome Extension & Read-Only MCP

- **Chrome capture extension:** Build with `npm run build:extension` (outputs `dist/extension/`). See [`src/extension/README.md`](src/extension/README.md) for loading unpacked in Chrome, supported sites, and known limits.
- **Read-only MCP for Codex CLI:** Start the library (`npm start`), then register or run `npm run mcp`. See [`src/mcp/README.md`](src/mcp/README.md) for Codex CLI setup and the 9 read-only tools.

## Repository Quickstart & Layout

- **Verify your agent loaded AI-DLC `v1.0.1`**:
  - **Claude Code**: `CLAUDE.md` is at repo root (`/config` or ask _"What instructions are currently active in this project?"_)
  - **Codex**: `AGENTS.md` is at repo root (ask _"Using AI-DLC, what workflow do you see?"_)
  - **Cursor**: `.cursor/rules/ai-dlc-workflow.mdc` (check **Settings → Rules, Commands**)
  - **Antigravity**: `.agent/rules/ai-dlc.md` (and `GEMINI.md` for `agy` CLI)
- **Shared rule details & rubric enforcement**: `.aidlc-rule-details/` (includes always-enforced [`extensions/course/info5940-rubric.md`](.aidlc-rule-details/extensions/course/info5940-rubric.md))
- **Course assignment & rubric**: [`course-materials/mid-semester-milestone.md`](course-materials/mid-semester-milestone.md) · [`course-materials/final-project.md`](course-materials/final-project.md)
- **AI-DLC artifacts and record**: [Inception artifacts](aidlc-docs/inception/), [Build and Test summary](aidlc-docs/construction/build-and-test/build-and-test-summary.md), [audit log](aidlc-docs/audit.md), and [workflow state](aidlc-docs/aidlc-state.md).
