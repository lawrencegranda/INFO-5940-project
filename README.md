# Course Copilot — INFO 5940 Class Project, Group 17

Cornell University · **INFO 5940: Special Topics in Information Science (AI Chatbots, RAG, AI Agents)** · Fall 2026

- **Methodology**: **AI-DLC `v1.0.1`** ([`awslabs/aidlc-workflows@v1.0.1`](https://github.com/awslabs/aidlc-workflows/releases/tag/v1.0.1))

## Team Members & Tooling

| Name                     | NetID    | GitHub                                                            | Coding Agent(s)                                 |
| ------------------------ | -------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| Lawrence Granda Zarzuela | `lg626`  | [`lawrencegranda`](https://github.com/lawrencegranda)             | Claude Code, Codex, Cursor, Antigravity (`agy`) |
| Jiaxin (Iris) Li         | `jl2726` | [`irisli0926`](https://github.com/irisli0926)                     | Claude Code, Codex                              |
| Xiaolong Lin             | `xl2333` | [`xiaolonglin1124-bit`](https://github.com/xiaolonglin1124-bit)   | Claude Code, Codex                              |
| Safiullah Safdariyan     | `ss3322` | [`safi902`](https://github.com/safi902)                           | Claude Code, Codex                              |
| Chloe Wang               | `sw2322` | [`chloeshixuanwang-bit`](https://github.com/chloeshixuanwang-bit) | Claude Code, Codex                              |

---

**Project status** — Inception and Construction are complete through Build and Test and integrated into `main` ([PR #10](https://github.com/lawrencegranda/INFO-5940-project/pull/10), [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53), with post-integration polish through [PR #59](https://github.com/lawrencegranda/INFO-5940-project/pull/59)). Operations is out of scope for the local course deliverable.

## 1. Problem & Why an LLM Fits

Students juggling several courses have to piece together instructions from Canvas, Gradescope, EdStem, PDFs, and email. An instructor can move a deadline in an announcement while Canvas still shows the old date. **Course Copilot** gives each course a private, local workspace for saved materials, version history, extracted deadlines, and answers linked to exact sources. A local language model connects differently worded instructions and extracts structured facts and dates from unstructured text, while saved versions and explicit source-authority rules surface conflicts for the student to inspect.

## 2. How the LLM Works in the Built Product

Course updates are scattered across Canvas pages, PDFs, Gradescope, and Ed posts in inconsistent, informal prose (for example, an announcement saying *"we're pushing Project 2 back to Monday night"* without matching the wording or table format of the syllabus). Traditional keyword search and regex rules can find exact strings, but they cannot reliably classify an unfiled page into the right course, normalize differently phrased dates and policies into comparable claims, or synthesize an answer across multiple sources while pointing out a conflict. Course Copilot uses an LLM specifically for those semantic steps, while keeping deterministic checks on model outputs (JSON Schema validation on every call, existing-course allowlists on filing suggestions, and exact passage-citation verification on Ask answers).

**Where the built product uses LLMs:**
1. **Inbox filing suggestions (`src/library/knowledge/filing.ts`):** When an Inbox item is selected and courses exist, the LLM reads its extracted passages and suggests a matching course from the user's existing courses.
2. **Structured fact & deadline extraction (`src/library/knowledge/claims.ts`, `src/library/knowledge/build.ts`):** After a filed document's text is read (or re-run via **Re-extract**), deterministic rule matching and the LLM extract structured deadlines, exam dates, and course facts from unstructured prose so the conflict detector can compare them across sources, while an untrustworthy empty model run keeps previously saved facts intact.
3. **Document summary drafting (`src/library/knowledge/summaries.ts`):** Drafts concise summaries grounded in a document version's extracted passages (verified via `npm run smoke:knowledge`; not wired to a separate UI/HTTP summary route).
4. **Grounded Ask & multi-step Ask harness (`src/library/ask.ts`, `src/library/ask-harness.ts`):** Retrieves passages via SQLite FTS5 keyword search (and in the Ask harness, iteratively chooses search, deadline, document-list, or passage-read actions), synthesizes an answer, checks every citation in the final answer against the retrieved `passageIds`, and flags missing or conflicting evidence. When Ollama is unavailable, saving, text extraction, duplicate flagging, and keyword search continue to work, and Ask returns retrieved evidence on its own.
5. **External LLM integration via read-only MCP (`src/mcp/`):** Exposes 9 read-only tools over stdio (`list_courses`, `search_course`, `fetch_document`, `fetch_passages`, `get_document_history`, `get_conflicts`, `get_deadlines`, `list_course_documents`, `read_document_passages`) so an external coding/chat agent such as Codex CLI can query the local library through its HTTP routes.

**Local gateway (`src/library/gateways/ollama.ts`):** Sends non-streaming requests to local Ollama (`http://127.0.0.1:11434`) with JSON Schema `format` constraints validated locally with Ajv `8.20.0`. At startup, `src/library/main.ts` honors `OLLAMA_MODEL` if set, otherwise picking the first installed model in order (`qwen3-vl:8b-instruct`, `qwen3:8b`, `gemma3:4b`, falling back to `gemma3:4b`).

## 3. Final Scope

- **Shipped:** Chrome capture extension (`src/extension/`, including direct PDF tab capture and `<main>` HTML cleanup) and local file import; original file preservation, version history, and **Re-extract**; native HTML, text, and PDF extraction; SQLite FTS5 keyword search; per-course workspace (Import, Inbox, Courses with bulk course creation, Deadlines with **Coming up** and **Past** tabs, Conflicts, and Ask with Mochi); word-overlap duplicate flagging with manual **Merge…** and **Dismiss** controls; and the 9-tool read-only MCP server (`src/mcp/`).
- **Deferred (post-MVP):** Semantic duplicate scoring (removed in PR #45 in favor of word-overlap duplicate flagging; search uses SQLite FTS5 keyword search), scan/image OCR, advanced math/diagram recognition, audio/video processing, remote ChatGPT MCP, and hosted Jev reranking. See [Approved MVP and later work](aidlc-docs/inception/requirements/mvp-scope.md).

## 4. How the Team Worked

We followed **AI-DLC `v1.0.1`** (`.aidlc-rule-details/`, append-only [`aidlc-docs/audit.md`](aidlc-docs/audit.md), and [`aidlc-docs/aidlc-state.md`](aidlc-docs/aidlc-state.md)) across both Inception and Construction, keeping every stage gate, team answer, and PR review recorded across all coding agents (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/ai-dlc-workflow.mdc`, `.agent/rules/ai-dlc.md`).

All five teammates aligned on the student problem and MVP scope during the November 23 Zoom session ([meeting minutes](aidlc-docs/inception/reviews/meeting-minutes-2026-11-23.md)) and December 5 class coordination, then handled day-to-day asynchronous decisions and handoffs in GitHub Issues and PRs:
- [Issue #9](https://github.com/lawrencegranda/INFO-5940-project/issues/9) — Inception milestone checklist and final verification
- [Issue #14](https://github.com/lawrencegranda/INFO-5940-project/issues/14) — Dec 5 meeting notes, module ownership, and Construction code-generation order (61 comments)
- [Issue #29](https://github.com/lawrencegranda/INFO-5940-project/issues/29) — Cross-module design questions (deadlines by date, file list, and keyword fallback)

Inception was approved in [PR #8](https://github.com/lawrencegranda/INFO-5940-project/pull/8#issuecomment-7115984386), Construction modules were built on feature branches, verified together in Build and Test, and merged into `main` via [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53), followed by real-site capture, UI, and date-extraction fixes in [PR #55](https://github.com/lawrencegranda/INFO-5940-project/pull/55)–[PR #59](https://github.com/lawrencegranda/INFO-5940-project/pull/59).

---

## Setup, Run & Test

### Prerequisites & Settings

- **Node.js `22+`** (tested on **Node.js `22.23.3`** and **npm `10.9.9`**; uses Node's built-in `node:sqlite` and `--experimental-strip-types`).
- **Ollama** (optional, required for Ask answers and LLM fact extraction): install Ollama locally, start the Ollama app or `ollama serve`, and pull one of the supported models (the app auto-selects `qwen3-vl:8b-instruct`, `qwen3:8b`, or `gemma3:4b` in that order unless `OLLAMA_MODEL` is set):
  ```bash
  ollama serve        # or open the Ollama desktop app
  ollama pull gemma3:4b
  ```
- **Settings / API keys:** None required. No API keys or `.env` files are used. Optional environment variables:
  - `OLLAMA_MODEL` — override the local Ollama model (smoke scripts default to `gemma3:4b` unless `OLLAMA_MODEL` is set, e.g., `qwen3-vl:8b-instruct`).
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
- **AI-DLC artifacts and record**: [Inception artifacts](aidlc-docs/inception/), [Build and Test summary](aidlc-docs/construction/build-and-test/build-and-test-summary.md), [audit log](aidlc-docs/audit.md), and [workflow state](aidlc-docs/aidlc-state.md).
