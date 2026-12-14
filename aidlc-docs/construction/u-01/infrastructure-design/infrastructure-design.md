# U-01 Infrastructure Design

**Stage:** Construction / Infrastructure Design
**Unit:** U-01 Local Course Copilot
**Status:** Approved by the team on 2026-12-05. Saved courses live in gitignored `data/`. The extension and the library UI use `127.0.0.1` port 4310. A later module adds a section here only when it adds a new machine or service. Work that uses this laptop map does not redo it.

## Placement

| Approved part                 | Laptop place                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Extension transfer            | Chrome extension, Manifest V3. A save starts from the student's click on the page they are viewing.                                              |
| Library UI and course reading | Local page served by the library, used in the browser.                                                                                           |
| Original store                | SQLite database file, with FTS5 for word search, in the project's `data/` folder. Original bytes live as files beside that database, not in git. |
| Local background jobs         | The same Node process as the library. A job runs after the save response returns.                                                                |
| Word index                    | FTS5 tables in the same SQLite file.                                                                                                             |
| Semantic score                | Ollama on the same laptop, only when a local embedding model is installed. A missing score flags a possible match and does not block the save.   |
| Course gate                   | A check inside the library before it returns a course file.                                                                                      |
| Coding-assistant connection   | A separate local process using standard input and output. It can read. It cannot save or change files.                                           |

The database file is `library.sqlite`. Original bytes live in an `originals/` folder beside it. Both live in `data/` at the project root. That path is the same on every operating system. `data/` is listed in `.gitignore`. Deleting `data/` resets the library to empty. The repository stores code and design only.

## What is not deployed

No AWS, Azure, or Google Cloud service. No hosted database, queue, cache, load balancer, or log platform. No second copy of the library for failover. Ollama is a local program the student installs. It is not part of the application repository.

## Capture boundary

The extension uses the browser session that is already logged in. It sends page HTML, or the bytes of a same-site file it is allowed to download, to the library. It does not send cookies, tokens, or passwords. A cross-origin embed that the browser will not expose is recorded with the browser's reason. The wrapper page can still be stored.

The extension removes the login token, the `#fragment`, and session query parameters before it stores an address. A query parameter that identifies the file stays in the address.

## Run and stop

Starting the library creates `data/` if needed, opens SQLite, and listens on `127.0.0.1` port 4310. The extension and the library page have that address built in. If another program already has port 4310, the library does not start and shows that reason. There is no port file. A later change may try ports 4310 through 4319 if this fixed port becomes a problem. This build does not do that. Stopping the library leaves the database and the original files on disk. An unfinished job stays unfinished until the student retries it from the library.
