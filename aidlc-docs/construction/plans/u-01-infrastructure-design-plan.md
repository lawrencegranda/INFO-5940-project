# U-01 Infrastructure Design Plan

**Stage:** Construction / Infrastructure Design
**Unit:** U-01 Local Course Copilot
**Status:** Laptop map ready for approval. Saved courses are in gitignored `data/`. The extension uses `127.0.0.1` port 4310. A port range is a possible later change and is not part of this build.
**Branch:** `construction/01-functional-design`

## Category assessment

| Category               | Choice                                                                                    | Why no new question                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Deployment environment | One team laptop. No cloud account.                                                        | NFR-01 and the technical environment already exclude hosting.                               |
| Compute                | Chrome for capture, one Node library process, and Ollama only when a local model is used. | The approved components already name these processes.                                       |
| Storage                | A SQLite file with FTS5, plus an originals directory, both outside the git repository.    | NFR-01 and the original-store rule already require this.                                    |
| Messaging              | Background jobs run inside the library process.                                           | The NFR design rejected a hosted queue.                                                     |
| Networking             | The library listens on loopback only. The extension and the library UI call that address. | The approved API is a paired local entry, not a public service.                             |
| Monitoring             | Job status is shown in the library. A local log may keep a failed save.                   | The approved failure rules already say where a problem appears. There is no paging service. |
| Shared infrastructure  | None. One student, one library.                                                           | NFR-01 fixes the tenancy boundary.                                                          |

## Checklist

- [x] Read the approved functional design, NFR design, and technical environment.
- [x] Evaluate deployment, compute, storage, messaging, networking, monitoring, and shared infrastructure.
- [x] Write `infrastructure-design.md` and `deployment-architecture.md`.
- [x] Leave shared infrastructure unwritten because this unit does not share a service.
- [x] Present the map for approval before Code Generation.
