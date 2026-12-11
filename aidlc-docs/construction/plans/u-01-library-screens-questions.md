# U-01 Library Screens Plan Questions

These questions go with [the library screens code plan](u-01-library-screens-code-generation-plan.md). Each one is a gap between what the screens need and what `construction/01-functional-design` at `2b89666` offers today. Questions 2, 3, and 7 touch Lawrence's files, so he answers those. The team answers the rest.

Fill the letter after `[Answer]:`. If no option fits, choose the last option and describe it.

## Question 1

The library page is TypeScript like the rest of the library. A browser cannot run `.ts` files directly. How should the screens reach the browser?

A) Plain TypeScript modules with no framework. The library serves `src/ui/` and removes the types per request with Node's built-in `stripTypeScriptTypes` (Node 22 already runs the library this way). No build step and no new runtime package.

B) React with an esbuild build step into `dist/ui/`, as the prototype on `safi/prototype-improvements` did. Adds `react`, `react-dom`, and `esbuild`, and an `npm run build` before `npm start`.

C) Plain JavaScript files with JSDoc types. No build step, but the screens are not TypeScript.

D) Other (please describe after [Answer]: tag below)

[Answer]: B. Iris: "嗯，那我觉得选 B 吧。因为之前它原型就是这么做的嘛，而且我感觉这个 DOM 有点麻烦，因为它没有 React 这种框架嘛，你像你说的那样。"

## Question 2

The infrastructure design says the library page is served by the library on `127.0.0.1` port 4310. `src/library/server.ts` has no route for a page. Who adds it?

A) Iris writes `src/ui/serve.ts`, which answers `GET /` and `GET /ui/...` from a fixed list of files under `src/ui/`. Lawrence adds the one call to it in `server.ts`, or approves Iris adding that call after she says so in the group chat.

B) Iris edits `server.ts` directly after saying so in the group chat, and Lawrence reviews it in the merge.

C) The page runs on its own port. This is a new service, so it needs an infrastructure-design change first.

D) Other (please describe after [Answer]: tag below)

[Answer]: A. Iris: "那就a吧" (Iris's choice. Lawrence to confirm, because the call goes in his `server.ts`.)

Confirmed by [Lawrence on issue 14, 2026-12-07T02:29:10Z](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469867442): "You add the one `server.ts` call. `GET /` and listed files under `GET /ui/...` are served. Any other path, including a path that escapes the built files, returns 404."

## Question 3

The job-status screen needs the job for each stored file. `GET /jobs/:jobId` exists, but the inbox and the document read do not say which job belongs to a document. Only the save response returns `jobId`, so a file saved by the extension has no job id on the page.

A) Lawrence adds the latest job (id, status, message, attempts) to each document in `GET /inbox` and in the course document read. One request fills a row.

B) Lawrence adds a new route, `GET /documents/:documentId/jobs`, under the same course rules as the document read.

C) The page remembers job ids from its own imports only. Files saved by the extension show no job status.

D) Other (please describe after [Answer]: tag below)

[Answer]: D. Option A, changed so each document carries the latest job of each job kind (text read, word search, summary, meaning search), not one latest job. Iris: "我其实就是想找一个办法，让他能把能改的一次性都改掉，然后之后就少改一点嘛。" then "A吧", after A as first written was ruled out because it would need a second change when Chloe's and Xiaolong's jobs arrive. (Lawrence to confirm, because the change is in his `store.ts`.)

Confirmed with a change by [Lawrence on issue 14, 2026-12-07T02:29:10Z](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469867442): Iris adds `jobs.kind`, not Lawrence. "The job created at save has kind `text-read`. The inbox and the course document read include, for each document, the latest job of each kind that already exists: `id`, `kind`, `status`, `message`, `attempts`. Do not insert empty jobs for word search, summary, or meaning search."

## Question 4

US-02 imports a local file. Business rule 8 says a remembered local file with changed bytes becomes a new version of that file. A browser page cannot read a file's path, so it needs another way to remember the file for `importIdentity`.

A) Use Chrome's file picker (`showOpenFilePicker`). The page gives each picked file a random `importIdentity` and keeps the file handle and that identity in the browser's IndexedDB. A "Re-import" button reads the same file again with the same identity. Drag and drop also works, but a dropped file is a new identity.

B) A normal file input. Every import gets a new random identity. Identical bytes still become one version. Changed bytes become a new document unless the student picks "new version of" an earlier import from a list the page keeps.

C) Use the file name and size as the identity.

D) Other (please describe after [Answer]: tag below)

[Answer]: A. Iris: "for now i would say just do a for mvp"

## Question 5

Which screens does this plan build?

A) Import, inbox, job status with retry, course reading (course list, document, history, original, search), the same-document notice, filing and metadata correction, and course Ask. Course facts, conflicts, relations, and summaries get their own short addendum after Chloe's routes exist.

B) All of A, plus course facts and conflicts now, against sample data shaped like Chloe's plan, connected when her routes land.

C) Only the screens whose routes exist today: import, inbox, job status, and course reading. Filing, metadata, and Ask go in a later plan.

D) Other (please describe after [Answer]: tag below)

[Answer]: A. Iris: "目前来说最好的是A吧 但是是不是需要make a note就是之后chloe做了再加东西？" (The plan keeps a note that the course facts, conflicts, and summaries screens are added after Chloe's routes exist.)

## Question 6

How are the screens tested?

A) Screen logic lives in pure modules tested in Node with Vitest, plus fast-check properties. Each screen also has example tests that render into `happy-dom`, a new dev dependency. A short manual click-through is recorded in Build and Test.

B) Pure modules only, with Vitest and fast-check. Screens are checked by the manual click-through in Build and Test.

C) Browser tests with Playwright, a new dev dependency that downloads a browser.

D) Other (please describe after [Answer]: tag below)

[Answer]: A. Iris: "A" (With React from Question 1, the screen tests use `happy-dom` and `@testing-library/react`.)

## Question 7

The same-document notice says the student can split a wrong match. There is no split route yet. X and Y are unmeasured, so today the running library never merges or flags a pair.

A) The document screen shows each notice and flag in plain words. The "Split" button is shown disabled, with "Not available yet", until Lawrence adds a split route. The screen is wired when that route exists.

B) Lawrence adds a split route in his metadata plan now, and this plan wires the button.

C) Leave the notice off the screens until X and Y are measured.

D) Other (please describe after [Answer]: tag below)

[Answer]: A. Iris: "A 这个我感觉目前只能这么选？" (Lawrence to confirm, because a split route would be his.)

Confirmed by [Lawrence on issue 14, 2026-12-07T02:29:10Z](https://github.com/lawrencegranda/INFO-5940-project/issues/14#issuecomment-7469867442): "Split stays disabled, with “Not available yet”. There is no split route in this pass."

## Question 8

`GET /courses/:courseId/documents/:documentId/original` returns bytes as `application/octet-stream`. To show a PDF or a saved page instead of downloading it, the browser needs a type.

A) The page reads the first bytes. `%PDF-` opens as a PDF, HTML opens in a sandboxed frame with scripts off, plain UTF-8 text opens as text, and anything else downloads. The library route stays as it is.

B) Lawrence's route sends a content type that the library records at save time.

C) Every original downloads. The page does not display it.

D) Other (please describe after [Answer]: tag below)

[Answer]: A. Iris: "A吧 我觉得也够了？"
