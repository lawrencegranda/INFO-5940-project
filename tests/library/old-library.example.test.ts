import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { openStore } from "../../src/library/store.ts";

// A library saved before item labels existed: course_facts has no label
// column. Opening it must add the column and read the old rows.
describe("an older library opens", () => {
  it("adds the label column and reads facts saved without one", () => {
    const dir = mkdtempSync(join(tmpdir(), "course-copilot-old-"));
    let store: ReturnType<typeof openStore> | null = null;
    try {
      const old = new DatabaseSync(join(dir, "library.sqlite"));
      old.exec(`
        CREATE TABLE courses (id TEXT PRIMARY KEY, title TEXT NOT NULL);
        CREATE TABLE documents (
          id TEXT PRIMARY KEY,
          course_id TEXT,
          created_on TEXT NOT NULL
        );
        CREATE TABLE versions (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL,
          byte_hash TEXT NOT NULL UNIQUE,
          first_saved TEXT NOT NULL,
          last_confirmed TEXT NOT NULL,
          current INTEGER NOT NULL
        );
        CREATE TABLE course_facts (
          id TEXT PRIMARY KEY,
          course_id TEXT NOT NULL,
          document_id TEXT NOT NULL,
          version_id TEXT NOT NULL,
          passage INTEGER NOT NULL,
          quote TEXT NOT NULL,
          subject TEXT NOT NULL,
          value TEXT NOT NULL,
          role TEXT NOT NULL,
          replaces TEXT,
          captured_at TEXT NOT NULL,
          origin TEXT NOT NULL,
          created_on TEXT NOT NULL
        );
      `);
      old.prepare("INSERT INTO courses (id, title) VALUES (?, ?)").run("info-5940", "INFO 5940");
      old.prepare(
        "INSERT INTO documents (id, course_id, created_on) VALUES (?, ?, ?)",
      ).run("doc-1", "info-5940", "2026-12-01");
      old.prepare(
        `INSERT INTO versions (id, document_id, byte_hash, first_saved, last_confirmed, current)
         VALUES (?, ?, ?, ?, ?, 1)`,
      ).run("version-1", "doc-1", "hash-1", "2026-12-01", "2026-12-01");
      old.prepare(
        `INSERT INTO course_facts
         (id, course_id, document_id, version_id, passage, quote, subject, value, role, replaces,
          captured_at, origin, created_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      ).run(
        "fact-1",
        "info-5940",
        "doc-1",
        "version-1",
        0,
        "Homework 3 is due Friday, December 11.",
        "homework-3:deadline",
        "2026-12-11",
        "unknown",
        "2026-12-07",
        "rule",
        "2026-12-07",
      );
      old.close();

      store = openStore(dir);
      const [fact] = store.listFacts("info-5940");
      expect(fact).toMatchObject({
        subject: "homework-3:deadline",
        value: "2026-12-11",
        // The wording was never stored, so it reads empty rather than invented.
        label: "",
      });
      expect(store.listItemLabels("info-5940")).toEqual([]);
    } finally {
      store?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
