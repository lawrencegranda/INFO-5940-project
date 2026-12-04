# U-01 NFR Design Plan

**Stage:** Construction / NFR Design
**Unit:** U-01 Local Course Copilot
**Status:** Design written from the approved NFR requirements and the approved save flow. No new product question was open.
**Branch:** `construction/01-functional-design`

## Category assessment

| Category           | Design choice                                                                                                                                       | Why no new question                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Resilience         | A transfer or library job tries twice, then the student is told. Original bytes stay. A missing semantic score flags a match and does not merge it. | The approved functional rules already fix retry, visibility, and the fallback.          |
| Scalability        | One student and one laptop. Background work stays in the local library process. No extra server, queue, or cache.                                   | NFR-01 fixes the load boundary.                                                         |
| Performance        | The extension returns after the bytes are stored. Text reading, word search, and similarity run afterward.                                          | The approved save flow and NFR performance section already fix this.                    |
| Security           | The extension removes login material before storage. Course reading checks the filed course. Page text cannot grant an action.                      | NFR-02 fixes the boundaries. The security baseline extension is disabled.               |
| Logical components | Extension transfer, original store, local background jobs, word index, optional semantic score, and a course gate.                                  | These are the local pieces required by the approved behavior. None is a hosted service. |

## Checklist

- [x] Read the approved NFR requirements and tech stack.
- [x] Evaluate resilience, scalability, performance, security, and logical components.
- [x] Write `nfr-design-patterns.md` and `logical-components.md`.
- [x] Present the design for approval before Infrastructure Design.
