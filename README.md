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

**Project status** — Inception and Construction are complete through Build and Test and integrated into `main` ([PR #10](https://github.com/lawrencegranda/INFO-5940-project/pull/10), [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53), with post-integration polish through [PR #60](https://github.com/lawrencegranda/INFO-5940-project/pull/60)). Operations is out of scope for the local course deliverable.

## Submission & AI-DLC Evidence Map

| Rubric / Artifact Area | Where to Inspect | Verified State |
| --- | --- | --- |
| **AI-DLC Workflow State** | [`aidlc-docs/aidlc-state.md`](aidlc-docs/aidlc-state.md) | 12 of 14 lifecycle stages complete through Build and Test (Greenfield; Operations out of scope) |
| **Append-Only Audit Log** | [`aidlc-docs/audit.md`](aidlc-docs/audit.md) | Prompts, approvals, PR gates, and reviews across Inception & Construction |
| **Inception & MVP Scope** | [`aidlc-docs/inception/`](aidlc-docs/inception/), [`mvp-scope.md`](aidlc-docs/inception/requirements/mvp-scope.md) | Approved in [PR #8](https://github.com/lawrencegranda/INFO-5940-project/pull/8) & [PR #10](https://github.com/lawrencegranda/INFO-5940-project/pull/10) (26 stories, 16 FRs, 7 NFRs, U-01 / 9 modules) |
| **Build & Test Receipts** | [`build-and-test-summary.md`](aidlc-docs/construction/build-and-test/build-and-test-summary.md) | `typecheck`, `1056/1056` tests (`88` files), `build:ui`, `build:extension`, `smoke:pdf-capture` (`8/8`), live Ollama, MCP & UI |
| **Team Q&A & Decisions** | [`requirement-verification-questions.md`](aidlc-docs/inception/requirements/requirement-verification-questions.md), [`requirements-clarification-questions.md`](aidlc-docs/inception/requirements/requirements-clarification-questions.md), [`construction/plans/`](aidlc-docs/construction/plans/) | `92` answered decision questions (`51` Inception, `41` Construction); `19` GitHub Q&A threads across Issues `#9`, `#14`, `#29`, `#54` and the PRs |
| **Coding Agent Rules** | [`CLAUDE.md`](CLAUDE.md), [`AGENTS.md`](AGENTS.md), [`.cursor/rules`](.cursor/rules/ai-dlc-workflow.mdc), [`.agent/rules`](.agent/rules/ai-dlc.md) | AI-DLC `v1.0.1` + INFO 5940 rubric rules enforced across all 4 coding agents |
| **Real-Site & Team Testing** | [`real-site-capture-trial.md`](aidlc-docs/construction/build-and-test/real-site-capture-trial.md), [Issue #54](https://github.com/lawrencegranda/INFO-5940-project/issues/54) | All five teammates ran the built app on their own real coursework: Canvas, Ed Discussion, Gradescope, and general course websites; PR #60 live acceptance passed on Canvas, Gradescope, and EdStem |
| **Presentation & Demo Video** | [INFO_5940_Group_17_Course_Copilot_Presentation_and_Demo.mp4](https://drive.google.com/file/d/12YeUyx9reNGhGDAzLh8dCANsaD7G5Zq5/view?usp=sharing) | 10:49 total at 1080p, in the required order: presentation `0:00`–`5:30`, then live demo `5:30`–`10:49`, including the MCP-from-Codex segment. Both parts sit inside the 5–7 minute window. Opens and downloads without signing in. Script in [`final-video-script.md`](course-materials/final-video-script.md) |
| **Final Project Checklist** | [`course-materials/final-project.md`](course-materials/final-project.md) | The INFO 5940 submission checklist this repository is built to satisfy |

## 1. Problem & Why an LLM Fits

Students taking several courses assemble the truth about each assignment from Canvas pages, Gradescope briefs, Ed Discussion threads, PDFs, and instructor or TA email. Each surface holds only part of the picture, and they disagree in ordinary ways: a syllabus says Assignment 2 is due November 20, a later announcement moves the date, a TA email adjusts the submission window, and a discussion reply adds a qualification. The platforms do not show whether a page changed, when it changed, or what the previous version said, so a student working from an older copy can miss the update, submit late, or spend a week on the wrong version of the task. During exam weeks several deadlines compete, an earlier message gets buried, and the student loses track of where they left off. Searching each platform by hand takes time, and keyword search often finds the original wording while missing the later, differently phrased update. A calendar records dates but not why a date changed or which instructor message changed it.

Students already handle this by hand, and the habit is expensive. They download the same file more than once and end up with duplicate copies, organize folders inconsistently or not at all, and often screenshot Ed Discussion posts and emails because a screenshot feels faster than saving the page. When a question comes up, they paste the pile, or the screenshots, into a new chat and ask what they need to do for the assignment; the next chat means finding and pasting it all again. Screenshots also make every page an image the assistant has to read, which costs more than text and is easier to get wrong. **Course Copilot** streamlines that existing routine into one private, local workspace per course: pages and files captured once, organized by course, with version history, extracted deadlines, and answers linked to exact sources.

The gap is one of meaning rather than wording. An instructor may write "we're pushing Project 2 back to Monday night" instead of editing the syllabus table, so a tool that matches words or patterns can find the old wording and still miss what the sentence means. The same instruction can arrive in a table, a paragraph, an Ed post, or an email, each phrased differently, and the student needs those versions read together rather than one at a time. A language model can read informal prose, recognize that a sentence concerns a particular assignment or exam, turn dates and requirements into a comparable form, sort an unfiled page into the right course, and answer a question in the student's own words from saved course evidence. That semantic work is the reason the project needs a model at all; the deterministic checks that constrain it are described in the next section.

## 2. How the LLM Works in the Built Product

The model appears only where meaning matters: classifying an unfiled page, extracting structured course facts, drafting summaries, and synthesizing cited answers. Each of those steps is paired with a deterministic check, described per feature below.

**Where the built product uses LLMs:**
1. **Inbox filing suggestions (`src/library/knowledge/filing.ts`):** When an Inbox item is selected and courses exist, the LLM reads its extracted passages and suggests a matching course from the user's existing courses.
2. **Structured fact & deadline extraction (`src/library/knowledge/claims.ts`, `src/library/knowledge/build.ts`):** After a filed document's text is read (or re-run via **Re-extract**), deterministic rule matching and the LLM extract structured deadlines, exam dates, and course facts from unstructured prose so the conflict detector can compare them across sources, while an untrustworthy empty model run keeps previously saved facts intact. A deadline the model reports must cite a passage that actually contains the date, so an informal reference with no written date stays unparsed rather than guessed.
3. **Document summary drafting (`src/library/knowledge/summaries.ts`):** Drafts concise summaries grounded in a document version's extracted passages (verified via `npm run smoke:knowledge`; not wired to a separate UI/HTTP summary route).
4. **Grounded Ask & multi-step Ask harness (`src/library/ask.ts`, `src/library/ask-harness.ts`):** Retrieves passages via SQLite FTS5 keyword search (and in the Ask harness, iteratively chooses search, deadline, document-list, or passage-read actions), synthesizes an answer, checks every citation in the final answer against the retrieved `passageIds`, and flags missing or conflicting evidence. When Ollama is unavailable, saving, text extraction, duplicate flagging, and keyword search continue to work, and Ask returns retrieved evidence on its own.
5. **External LLM integration via read-only MCP (`src/mcp/`):** Exposes 9 read-only tools over stdio (`list_courses`, `search_course`, `fetch_document`, `fetch_passages`, `get_document_history`, `get_conflicts`, `get_deadlines`, `list_course_documents`, `read_document_passages`) so an external coding/chat agent such as Codex CLI can query the local library through its HTTP routes.

**Conflict precedence (`src/library/knowledge/precedence.ts`):** Pure, read-only, and model-free. Only an instructor source that explicitly names an earlier value replaces it, capture time plays no part, and superseded or disagreeing claims stay visible in version history.

**Local gateway (`src/library/gateways/ollama.ts`):** Sends non-streaming requests to local Ollama (`http://127.0.0.1:11434`) with JSON Schema `format` constraints validated locally with Ajv `8.20.0`. At startup, `src/library/main.ts` honors `OLLAMA_MODEL` if set, otherwise picking the first installed model in order (`qwen3-vl:8b-instruct`, `qwen3:8b`, `gemma3:4b`, falling back to `gemma3:4b`).

## 3. Final Scope

- **Shipped:** Chrome capture extension (`src/extension/`, including direct PDF tab capture, Canvas/Gradescope attachment capture, a **This page** toggle, real file names in the popup, and `<main>` HTML cleanup) and local file import; original file preservation, version history, and **Re-extract**; native HTML, text, PDF, and Word/PowerPoint/Excel text reading copies (originals remain downloadable in their original format); SQLite FTS5 keyword search; per-course workspace (Import, Inbox, Courses with bulk course creation, Deadlines with **Coming up** and **Past** tabs, Conflicts, and Ask with Mochi); word-overlap duplicate flagging with manual **Merge…** and **Dismiss** controls; and the 9-tool read-only MCP server (`src/mcp/`).
- **Deferred (post-MVP):** Semantic duplicate scoring (removed in PR #45 in favor of word-overlap duplicate flagging; search uses SQLite FTS5 keyword search), scan/image OCR, advanced math/diagram recognition, audio/video processing, remote ChatGPT MCP, and hosted Jev reranking. See [Approved MVP and later work](aidlc-docs/inception/requirements/mvp-scope.md).

### Project Scale, Technical Complexity & Verification

- **Codebase & documentation footprint:** over **52,000 lines** of TypeScript, TSX, CSS, HTML, and build scripts (`src/`, `27,440` lines across `88` files; `tests/`, `25,697` lines across `103` files; `scripts/`, `520` lines across `6` files), plus **21,247 lines** of AI-DLC design, planning, and audit artifacts in `aidlc-docs/` (`81` files) and over **29,200 lines** of Markdown overall (`122` files). The repository tracks more than **84,000 text lines** across **323** files excluding `package-lock.json`, and over **90,000** including it.
- **System complexity:** Integrates 9 modules (`M-01` through `M-09`) across four runtime boundaries: a Manifest V3 Chrome capture extension (`src/extension/`), a local HTTP + SQLite FTS5 store (`src/library/`), a hybrid deterministic + Ollama LLM pipeline (`qwen3-vl:8b-instruct`, `qwen3:8b`, `gemma3:4b`) with Ajv JSON Schema enforcement and exact passage-citation verification, a React workspace UI (`src/ui/`), and a 9-tool read-only stdio MCP server (`src/mcp/`).
- **Automated test depth:** **1056 tests across 88 files** (`npm test`, `0` failed, `0` todo) combining unit suites, HTTP integration suites, React UI tests, and `fast-check` property-based tests on pure transformations, versioning, and serialization invariants, alongside `npm run typecheck`, `npm run build:ui`, `npm run build:extension`, and eight Chromium popup checks in `npm run smoke:pdf-capture`.
- **Full-team manual testing on real coursework:** every teammate installed and ran the product and tried it on their own current classes across **Canvas** (pages, announcements, PDFs), **Ed Discussion** (posts and attachments), **Gradescope** (courses and opened PDF tabs), and general course websites, checking Inbox filing, Courses, Deadlines, Conflicts, and Ask with Ollama on and off, plus the read-only MCP server ([Issue #54](https://github.com/lawrencegranda/INFO-5940-project/issues/54)).
- **Browser, model & site evidence:** Playwright captures across desktop and `375px` mobile viewports (`Inbox`, `Courses`, `Ask` with Mochi), eight PDF-capture Chromium checks covering Canvas, Gradescope, embeds, online PDFs, and local PDFs, and an isolated port-4319 live Ollama `Re-extract` check that recovered `7` dated items from a saved CS 6850 syllabus where the older stored build found `0` ([PR #59](https://github.com/lawrencegranda/INFO-5940-project/pull/59)). Live acceptance on the PR #60 handoff build confirmed Gradescope grades and PDFs; Canvas grades, Word documents, Excel spreadsheets, and PDFs; and EdStem PDFs and announcements. Real-site extraction was tuned against captured Canvas, Ed Discussion, Gradescope, and `cs.cornell.edu` pages, with before-and-after passage counts in [`real-site-capture-trial.md`](aidlc-docs/construction/build-and-test/real-site-capture-trial.md).

## 4. How the Team Worked

We followed **AI-DLC `v1.0.1`** (`.aidlc-rule-details/`, append-only [`aidlc-docs/audit.md`](aidlc-docs/audit.md), and [`aidlc-docs/aidlc-state.md`](aidlc-docs/aidlc-state.md)) across 12 of 14 lifecycle stages from Workspace Detection through Build and Test (Reverse Engineering skipped as Greenfield; Operations out of scope), keeping every stage gate, team answer, and PR review recorded across all four coding agents, with an AI-DLC rule file for each (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/ai-dlc-workflow.mdc`, `.agent/rules/ai-dlc.md`, and `GEMINI.md`).

**Recorded team Q&A:** **92 decision questions answered** in writing across the AI-DLC question documents, each with a `[Answer]:` selection: **51 in Inception** (43 requirements verification plus 8 requirements clarifications) and **41 in Construction** (functional design, its clarifications, infrastructure design, metadata, capture/MCP, extraction review, and library screens). GitHub adds **19 question-and-answer threads** across Issues #9, #14, #29, and #54 and the PRs, in **182 comments and reviews** total.

All five teammates aligned on the student problem and MVP scope during the November 23 Zoom session ([meeting minutes](aidlc-docs/inception/reviews/meeting-minutes-2026-11-23.md)) and December 5 class coordination, then handled day-to-day asynchronous decisions and handoffs in GitHub Issues and PRs:
- [Issue #9](https://github.com/lawrencegranda/INFO-5940-project/issues/9) — Inception milestone checklist and final verification
- [Issue #14](https://github.com/lawrencegranda/INFO-5940-project/issues/14) — Dec 5 meeting notes, module ownership, and Construction code-generation order (61 comments)
- [Issue #29](https://github.com/lawrencegranda/INFO-5940-project/issues/29) — Cross-module design questions (deadlines by date, file list, and keyword fallback)

Inception was approved in [PR #8](https://github.com/lawrencegranda/INFO-5940-project/pull/8#issuecomment-7115984386), Construction modules were built on feature branches, verified together in Build and Test, and merged into `main` via [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53).

---

## Setup, Run & Test

### Prerequisites & Settings

- **Node.js 22, from `22.21` up. Not Node 24.** Tested on **Node.js `22.21`** and **`22.23.3`**, with **npm `10.9.9`**. Node `22.14` has no FTS5, so text search does not work there; versions between `22.14` and `22.21` were not checked. On Node `24.24.0`, `npm test` fails five tests in `word-index-failures` and `word-index-recovery` with `cannot create triggers on shadow tables`. The app uses Node's built-in `node:sqlite` and `--experimental-strip-types`.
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

The PDF-capture check launches Chromium through Playwright. On a fresh copy, install that browser once, then run the check. `npm start` and `npm test` do not need it.

```bash
npx playwright install chromium
npm run smoke:pdf-capture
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
