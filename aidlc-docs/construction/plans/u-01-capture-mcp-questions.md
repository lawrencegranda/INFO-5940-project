# U-01 Capture and Read-only MCP — Code Generation Plan Questions

**Stage:** Construction / Code Generation, Part 1 (Planning)
**Owner:** Safi (M-01 Capture, M-09 MCP; C-01, C-12)
**Plan:** `aidlc-docs/construction/plans/u-01-capture-mcp-code-generation-plan.md`

Safi answers each question after the `[Answer]:` tag. A letter plus a short reason is enough. The plan is updated from these answers before it goes to the team for approval. No code is written before that approval.

## Question 1
How should the read-only MCP process read the library?

A) Through the library's HTTP routes on `127.0.0.1:4310` (`GET /courses`, the course-gated document and history reads, and later `/hits` and `/passages`). The course gate stays in one place, and the process cannot write because it only calls read routes.

B) By opening `data/library.sqlite` directly in read-only mode and calling the course gate in the same process.

X) Other (please describe after [Answer]: tag below)

[Answer]: 

## Question 2
Where does the student choose the course when saving from the extension?

A) The popup lists courses from `GET /courses` and also offers "Leave unfiled". The chosen course is sent with the save. Unfiled saves go to Iris's inbox.

B) Always save unfiled. The student files everything later in the library.

X) Other (please describe after [Answer]: tag below)

[Answer]: 

## Question 3
How should embedded or linked files on a page be handled (US-03)?

A) List them in the popup, all unselected by default. Each file the student selects is fetched with the browser's own session and sent as its own save, so it gets its own result row. A file the browser will not expose keeps its row with the browser's reason.

B) Select PDFs by default and leave other files unselected.

C) Save only the page in this build. Embedded files come later.

X) Other (please describe after [Answer]: tag below)

[Answer]: 

## Question 4
C-12 lists a `get_conflicts` tool, but there is no HTTP route for Chloe's precedence view yet. What should the MCP process do until there is one?

A) Leave `get_conflicts` out of the tool list until the route exists, and ask Lawrence and Chloe for the route. An empty list would look like "no conflicts".

B) Register it and return a clear "not available yet" error.

X) Other (please describe after [Answer]: tag below)

[Answer]: 

## Question 5
How should the extension code be written?

A) Plain JavaScript with no build step, loaded unpacked from `src/extension/`. Logic that does not need Chrome (`clean-url.js`, `transfer.js`) is tested with Vitest.

B) TypeScript bundled with esbuild into a `dist/extension/` folder.

X) Other (please describe after [Answer]: tag below)

[Answer]: 

## Question 6
Which dependencies may this plan add to `package.json`?

A) `@modelcontextprotocol/sdk` and `zod`, for the MCP process only. Announce in the group chat before touching `package.json`, and regenerate the lockfile with npm after updating from the shared branch.

B) No new dependency. Write the stdio MCP protocol by hand.

X) Other (please describe after [Answer]: tag below)

[Answer]: 

## Question 7
Should the MCP process start the library itself if port 4310 is closed?

A) No. It returns a clear "library is not running" error, and the README says to start the library first. The MCP process never writes `data/`.

B) Yes. It starts the library in the background.

X) Other (please describe after [Answer]: tag below)

[Answer]: 
