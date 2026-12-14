# U-01 Deployment Architecture

**Stage:** Construction / Infrastructure Design
**Unit:** U-01 Local Course Copilot
**Status:** Approved by the team on 2026-12-05. One laptop. The library listens on `127.0.0.1` port 4310. No cloud deployment.

```mermaid
flowchart TD
    Student["Student browser"]
    Extension["Chrome extension"]
    Library["Node library on loopback"]
    Data["Data directory"]
    Sqlite["library.sqlite with FTS5"]
    Files["originals directory"]
    Ollama["Ollama on the same laptop"]
    Codex["Codex CLI"]
    Mcp["Read-only local MCP process"]
    Student --> Extension
    Extension -->|"paired loopback request"| Library
    Student --> Library
    Library --> Sqlite
    Library --> Files
    Sqlite --> Data
    Files --> Data
    Library -.->|"optional local model call"| Ollama
    Codex --> Mcp
    Mcp -->|"read only"| Library
```

**Text alternative:** The student uses Chrome. The extension sends a selected page or file to the Node library on the laptop's loopback address. The library UI also uses that address. The library stores rows in `library.sqlite` and original bytes in the originals directory, both under the project's `data/` folder. Ollama is called only when a local model is needed. Codex CLI talks to a separate read-only process, which reads through the library and cannot write.

## Processes

| Process               | How it starts                                                                      | What it can reach                                                                 |
| --------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Chrome extension      | The student loads the unpacked extension and clicks Save.                          | The open page, and the loopback library.                                          |
| Node library          | A local command starts it and keeps it running while the student uses the product. | Its data directory, and Ollama on loopback when a model call is required.         |
| Ollama                | The student installs and starts it separately.                                     | Local models only. The library does not require it for a save or for word search. |
| Read-only MCP process | Codex CLI starts it when the student uses the coding assistant.                    | Read calls to the library. No save, no job, and no file write.                    |

## Network

The library binds to `127.0.0.1` port 4310. It does not listen on the LAN address. The extension and the library UI call that fixed address. If the port is taken, the library does not start. A request from another machine is not part of this design. There is no TLS certificate, API gateway, or public DNS name. The MCP process does not open a port. It uses the local standard streams.

## Data lifecycle

Original bytes and SQLite rows stay in `data/` until the student deletes them through the library, or deletes that folder to reset the library. A new version adds files. It does not replace the older bytes. Build output, dependencies, and `data/` are not committed. Secrets are not written into committed documentation or into the repository.

## Shared infrastructure

This unit does not share infrastructure with another deployment. No `shared-infrastructure.md` file is produced.
