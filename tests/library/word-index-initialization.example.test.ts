import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  openWordIndex,
  WORD_INDEX_DIRTY_TABLE,
  WORD_INDEX_STATE_TABLE,
  WORD_INDEX_TABLE,
} from "../../src/library/index/word-index.ts";
import type { SelectedRead } from "../../src/library/store.ts";

const fixtures: Array<{ db: DatabaseSync; dir: string }> = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const { db, dir } of fixtures.splice(0)) {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "word-index-initialization-"));
  const db = new DatabaseSync(join(dir, "library.sqlite"));
  fixtures.push({ db, dir });
  db.exec("CREATE TABLE documents(id TEXT PRIMARY KEY, course_id TEXT)");
  const reads = new Map<string, SelectedRead>();
  for (const [id, text] of [["a", "Deadline Monday"], ["b", "Quiz Tuesday"]]) {
    db.prepare("INSERT INTO documents(id, course_id) VALUES (?, ?)")
      .run(id, `course-${id}`);
    reads.set(id, {
      documentId: id,
      versionId: `${id}-version`,
      textReadId: `${id}-read`,
      passages: [{
        passageId: `${id}-passage`,
        position: 0,
        text,
        location: { kind: "page", page: 1 },
      }],
    });
  }
  return { db, reads, select: (id: string) => reads.get(id) ?? null };
}

const lookupSites = [
  ["schema lookup", /FROM sqlite_master/],
  ["state singleton lookup", /SELECT 1 FROM word_index_state WHERE singleton = 1/],
] as const;

describe("word index initialization readiness", () => {
  it.each(lookupSites)("contains two temporary %s failures to the refreshed document", (_name, site) => {
    const { db, reads, select } = fixture();
    const index = openWordIndex(db, select);
    expect(index.writer.available).toBe(true);
    const old = reads.get("a")!;
    reads.set("a", {
      ...old,
      textReadId: "a-new-read",
      passages: [{ ...old.passages[0]!, text: "Deadline Wednesday" }],
    });

    const prepare = db.prepare.bind(db);
    let failures = 0;
    const fault = vi.spyOn(db, "prepare").mockImplementation((sql) => {
      if (site.test(sql) && failures < 2) {
        failures += 1;
        throw new Error("Synthetic temporary initialization read failure");
      }
      return prepare(sql);
    });
    // The store gives a document refresh two attempts. Neither failure changes
    // the already completed global projection or course B's source/index row.
    expect(index.writer.refresh("a").status).toBe("unavailable");
    expect(index.writer.refresh("a").status).toBe("unavailable");
    expect(failures).toBe(2);
    fault.mockRestore();

    // No writer, reopen or reinitialization is allowed between clearing the
    // temporary fault and checking the unaffected course.
    expect(index.reader.match("course-b", ["Tuesday"])).toMatchObject({
      status: "ok",
      matches: [{ documentId: "b", textReadId: "b-read", passageId: "b-passage" }],
    });
    expect(index.writer.health("b")).toEqual({ status: "ok" });
    expect(index.writer.health("a").status).toBe("unavailable");
    expect(index.writer.available).toBe(false);
    expect(index.reader.match("course-a", ["Wednesday"]).status).toBe("unavailable");

    expect(index.writer.refresh("a")).toEqual({ status: "indexed", textReadId: "a-new-read" });
    expect(index.writer.available).toBe(true);
    expect(index.writer.health("a")).toEqual({ status: "ok" });
    expect(index.writer.health("b")).toEqual({ status: "ok" });
    expect(index.reader.match("course-a", ["Wednesday"])).toMatchObject({
      status: "ok", matches: [{ documentId: "a", textReadId: "a-new-read" }],
    });
    expect(index.reader.match("course-a", ["Monday"])).toEqual({ status: "ok", matches: [] });
    expect(index.reader.match("course-b", ["Tuesday"])).toMatchObject({ status: "ok", matches: [{ documentId: "b" }] });
  });

  it("does not claim readiness after the first initialization lookup fails", () => {
    const { db, select } = fixture();
    const prepare = db.prepare.bind(db);
    let failures = 0;
    const fault = vi.spyOn(db, "prepare").mockImplementation((sql) => {
      if (/FROM sqlite_master/.test(sql)) {
        failures += 1;
        throw new Error("Synthetic first initialization lookup failure");
      }
      return prepare(sql);
    });
    const index = openWordIndex(db, select);
    expect(failures).toBe(1);
    fault.mockRestore();
    expect(index.writer.available).toBe(false);
    expect(index.writer.health("b").status).toBe("unavailable");
    expect(index.reader.match("course-b", ["Tuesday"]).status).toBe("unavailable");
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = ?").get(WORD_INDEX_TABLE)).toBeUndefined();
  });

  it.each([
    ["FTS table", `DROP TABLE ${WORD_INDEX_TABLE}`, "exec", /CREATE VIRTUAL TABLE word_index/],
    // This lookup fails after the missing FTS table was positively detected,
    // but before its durable incomplete marker or recreation can be attempted.
    ["FTS table before the incomplete marker", `DROP TABLE ${WORD_INDEX_TABLE}`, "prepare", /SELECT 1 FROM word_index_state WHERE singleton = 1/],
    ["state table", `DROP TABLE ${WORD_INDEX_STATE_TABLE}`, "exec", /CREATE TABLE word_index_state/],
    ["dirty table", `DROP TABLE ${WORD_INDEX_DIRTY_TABLE}`, "exec", /CREATE TABLE word_index_dirty/],
    ["state singleton", `DELETE FROM ${WORD_INDEX_STATE_TABLE}`, "prepare", /INSERT INTO word_index_state/],
  ] as const)("invalidates cached readiness for a missing %s when recreation fails", (_name, remove, boundary, recreation) => {
    const { db, select } = fixture();
    const index = openWordIndex(db, select);
    expect(index.writer.available).toBe(true);
    db.exec(remove);

    let failures = 0;
    if (boundary === "exec") {
      const exec = db.exec.bind(db);
      vi.spyOn(db, "exec").mockImplementation((sql) => {
        if (recreation.test(sql)) {
          failures += 1;
          throw new Error("Synthetic schema recreation failure");
        }
        return exec(sql);
      });
    } else {
      const prepare = db.prepare.bind(db);
      vi.spyOn(db, "prepare").mockImplementation((sql) => {
        if (recreation.test(sql)) {
          failures += 1;
          throw new Error("Synthetic singleton recreation failure");
        }
        return prepare(sql);
      });
    }

    expect(index.writer.refresh("a").status).toBe("unavailable");
    expect(failures).toBe(1);
    vi.restoreAllMocks();
    expect(index.writer.available).toBe(false);
    expect(index.writer.health("b").status).toBe("unavailable");
    expect(index.reader.match("course-b", ["Tuesday"]).status).toBe("unavailable");
  });
});
