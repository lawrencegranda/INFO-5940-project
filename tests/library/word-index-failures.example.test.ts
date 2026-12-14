import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  openWordIndex, WORD_INDEX_TABLE,
  WORD_INDEX_STATE_TABLE, WORD_INDEX_DIRTY_TABLE, WORD_INDEX_REVISION,
} from "../../src/library/index/word-index.ts";
import { searchCourse } from "../../src/library/query/word-search.ts";
import { openStore, type SelectedRead } from "../../src/library/store.ts";

const dirs: string[] = [];
const databases: DatabaseSync[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) { try { db.close(); } catch { /* Already closed. */ } }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function connection(path: string) {
  const db = new DatabaseSync(path);
  databases.push(db);
  return db;
}
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "word-index-recovery-"));
  dirs.push(dir);
  const path = join(dir, "library.sqlite");
  const db = connection(path);
  db.exec("CREATE TABLE documents(id TEXT PRIMARY KEY, course_id TEXT)");
  const reads = new Map<string, SelectedRead>();
  function add(id: string, courseId: string | null, texts: string[]) {
    db.prepare("INSERT OR IGNORE INTO documents(id,course_id) VALUES (?,?)").run(id, courseId);
    const read: SelectedRead = {
      documentId: id, versionId: `${id}-version`, textReadId: `${id}-read`,
      passages: texts.map((text, position) => ({
        passageId: `${id}-p${position}`, position, text,
        location: { kind: "page", page: position + 1 },
      })),
    };
    reads.set(id, read);
    return read;
  }
  return { path, db, reads, add, select: (id: string) => reads.get(id) ?? null };
}
function indexRows(db: DatabaseSync, table = WORD_INDEX_TABLE) {
  return db.prepare(`SELECT * FROM ${table} ORDER BY document_id`).all();
}
function failWrites(db: DatabaseSync, id?: string) {
  db.exec(`CREATE TRIGGER fail_index BEFORE INSERT ON ${WORD_INDEX_TABLE}_content
    ${id ? `WHEN NEW.c1 = '${id}'` : ""}
    BEGIN SELECT RAISE(FAIL, 'Synthetic derived index failure'); END`);
}

describe("word index recovery and revision", () => {
  it("contains initial fill failure, persists incomplete state, and fills on a later open", () => {
    const { path, db, add, select } = fixture();
    add("a", "course-a", ["Deadline Monday"]);
    let attempts = 0;
    const failed = openWordIndex(db, () => { attempts += 1; throw new Error("Synthetic failed projection"); });
    expect(attempts).toBe(2);
    expect(failed.writer.health().status).toBe("unavailable");
    expect(failed.reader.match("course-a", ["Monday"]).status).toBe("unavailable");
    expect(db.prepare(`SELECT complete FROM ${WORD_INDEX_STATE_TABLE}`).get()).toMatchObject({ complete: 0 });
    expect(indexRows(db)).toEqual([]);
    db.close();

    const reopened = connection(path);
    const repaired = openWordIndex(reopened, select);
    expect(repaired.writer.health()).toEqual({ status: "ok" });
    expect(repaired.reader.match("course-a", ["Monday"])).toMatchObject({
      status: "ok", matches: [{ documentId: "a", passageId: "a-p0", firstMatch: 9 }],
    });
    expect(reopened.prepare(`SELECT revision, complete FROM ${WORD_INDEX_STATE_TABLE}`).get())
      .toMatchObject({ revision: WORD_INDEX_REVISION, complete: 1 });
  });

  it("recovers a transient initial failure within two attempts", () => {
    const { db, add, select } = fixture();
    add("a", "course-a", ["Monday"]);
    let attempts = 0;
    const index = openWordIndex(db, (id) => {
      attempts += 1;
      if (attempts === 1) throw new Error("Transient projection failure");
      return select(id);
    });
    expect(attempts).toBe(2);
    expect(index.writer.health()).toEqual({ status: "ok" });
  });

  it("does not reindex a clean completed revision on reopen", () => {
    const { path, db, add, select } = fixture();
    add("a", "course-a", ["Monday"]);
    openWordIndex(db, select);
    const before = indexRows(db);
    db.close();
    const reopened = connection(path);
    let projections = 0;
    const changes = reopened.prepare("SELECT total_changes() AS value").get();
    const index = openWordIndex(reopened, (id) => { projections += 1; return select(id); });
    expect(projections).toBe(1); // A read-only freshness check, not a rebuild.
    expect(reopened.prepare("SELECT total_changes() AS value").get()).toEqual(changes);
    expect(index.writer.health()).toEqual({ status: "ok" });
    expect(indexRows(reopened)).toEqual(before);
  });

  it("upgrades an existing pre-revision index and normalizes only derived text", () => {
    const { db, add, select } = fixture();
    const source = "😀 preface\nи\u0306 deadline";
    const read = add("a", "course-a", [source]);
    db.exec(`CREATE VIRTUAL TABLE ${WORD_INDEX_TABLE} USING fts5(
      body,document_id UNINDEXED,version_id UNINDEXED,text_read_id UNINDEXED)`);
    db.prepare(`INSERT INTO ${WORD_INDEX_TABLE} VALUES(?,?,?,?)`).run(source, "a", read.versionId, read.textReadId);
    const index = openWordIndex(db, select);
    expect(indexRows(db)[0]).toMatchObject({ body: source.normalize("NFC") });
    expect(read.passages[0]!.text).toBe(source);
    expect(index.reader.match("course-a", ["й"])).toMatchObject({
      status: "ok", matches: [{ passageId: "a-p0", firstMatch: 10 }],
    });
    expect(db.prepare(`SELECT revision,complete FROM ${WORD_INDEX_STATE_TABLE}`).get())
      .toMatchObject({ revision: WORD_INDEX_REVISION, complete: 1 });
  });

  it("rolls back a failed refresh and exposes only the affected course as unavailable", () => {
    const { db, add, select, reads } = fixture();
    const a = add("a", "course-a", ["Old Monday"]);
    add("b", "course-b", ["Healthy Tuesday"]);
    const index = openWordIndex(db, select);
    const before = indexRows(db);
    reads.set("a", { ...a, textReadId: "a-read-new", passages: [{ ...a.passages[0]!, text: "New Wednesday" }] });
    failWrites(db, "a");
    expect(index.writer.refresh("a").status).toBe("unavailable");
    expect(indexRows(db)).toEqual(before);
    expect(index.writer.health("a").status).toBe("unavailable");
    expect(index.writer.health("b")).toEqual({ status: "ok" });
    expect(index.reader.match("course-a", ["Wednesday"]).status).toBe("unavailable");
    expect(index.reader.match("course-b", ["Tuesday"])).toMatchObject({ status: "ok", matches: [{ documentId: "b" }] });
    expect(db.prepare(`SELECT document_id FROM ${WORD_INDEX_DIRTY_TABLE}`).all()).toEqual([{ document_id: "a" }]);

    db.exec("DROP TRIGGER fail_index");
    expect(index.writer.refresh("a")).toEqual({ status: "indexed", textReadId: "a-read-new" });
    expect(index.writer.health()).toEqual({ status: "ok" });
    expect(index.reader.match("course-a", ["Monday"])).toEqual({ status: "ok", matches: [] });
    expect(index.reader.match("course-a", ["Wednesday"])).toMatchObject({ status: "ok", matches: [{ documentId: "a" }] });
  });

  it("retries persisted dirty documents twice on reopen without disabling another course", () => {
    const { path, db, add, select } = fixture();
    add("a", "course-a", ["Monday"]);
    add("b", "course-b", ["Tuesday"]);
    const first = openWordIndex(db, select);
    failWrites(db, "a");
    expect(first.writer.refresh("a").status).toBe("unavailable");
    db.close();
    const reopened = connection(path);
    let attempts = 0;
    const index = openWordIndex(reopened, (id) => { attempts += 1; return select(id); });
    expect(attempts).toBe(4); // Inspect a/b once, then retry dirty a twice.
    expect(index.writer.health("a").status).toBe("unavailable");
    expect(index.writer.health("b")).toEqual({ status: "ok" });
    expect(index.reader.match("course-a", ["Monday"]).status).toBe("unavailable");
    expect(index.reader.match("course-b", ["Tuesday"])).toMatchObject({ status: "ok", matches: [{ documentId: "b" }] });
    reopened.exec("DROP TRIGGER fail_index");
    expect(index.writer.refresh("a").status).toBe("indexed");
    expect(index.writer.health()).toEqual({ status: "ok" });
  });

  it("contains failed rebuilds and preserves incomplete state until a successful retry", () => {
    const { db, add, select } = fixture();
    add("a", "course-a", ["Monday"]);
    const index = openWordIndex(db, select);
    const before = indexRows(db);
    failWrites(db);
    expect(index.writer.rebuild().status).toBe("unavailable");
    expect(indexRows(db)).toEqual(before);
    expect(index.writer.health().status).toBe("unavailable");
    expect(db.prepare(`SELECT complete FROM ${WORD_INDEX_STATE_TABLE}`).get()).toMatchObject({ complete: 0 });
    db.exec("DROP TRIGGER fail_index");
    expect(index.writer.rebuild()).toEqual({ status: "ok", indexed: 1, empty: 0 });
    expect(index.writer.health()).toEqual({ status: "ok" });
  });

  it("returns unavailable when the index disappears; a document refresh does not refill it, a rebuild does", () => {
    const { db, add, select } = fixture();
    add("a", "course-a", ["Monday"]);
    const index = openWordIndex(db, select);
    db.exec(`DROP TABLE ${WORD_INDEX_TABLE}`);
    const changes = db.prepare("SELECT total_changes() AS value").get();
    expect(index.reader.match("course-a", ["Monday"]).status).toBe("unavailable");
    expect(db.prepare("SELECT total_changes() AS value").get()).toEqual(changes);
    expect(index.writer.refresh("a").status).toBe("unavailable");
    expect(index.writer.needsRebuild()).toBe(true);
    expect(index.writer.rebuild()).toEqual({ status: "ok", indexed: 1, empty: 0 });
    expect(index.writer.needsRebuild()).toBe(false);
    expect(index.reader.match("course-a", ["Monday"])).toMatchObject({ status: "ok", matches: [{ documentId: "a" }] });
  });

  it("reports an inconsistent current index body as unavailable for its course only, without query repairs", () => {
    const { db, add, select } = fixture();
    add("a", "course-a", ["Monday"]);
    add("b", "course-b", ["Monday"]);
    const index = openWordIndex(db, select);
    db.exec(`UPDATE ${WORD_INDEX_TABLE} SET body = 'Monday tampered' WHERE document_id = 'a'`);
    const changes = db.prepare("SELECT total_changes() AS value").get();
    expect(index.reader.match("course-a", ["Monday"]).status).toBe("unavailable");
    expect(index.reader.match("course-b", ["Monday"])).toMatchObject({ status: "ok", matches: [{ documentId: "b" }] });
    expect(index.reader.match("course-a", ["Monday"]).status).toBe("unavailable");
    expect(db.prepare("SELECT total_changes() AS value").get()).toEqual(changes);
    expect(index.writer.rebuild().status).toBe("ok");
    expect(index.reader.match("course-a", ["Monday"])).toMatchObject({ status: "ok", matches: [{ passageId: "a-p0" }] });
  });

  it("skips absent terms and stale reads in partial matches but detects a mismatched body", () => {
    const { db, add, select, reads } = fixture();
    add("a", "course-a", ["lab", "lab report"]);
    const stale = add("stale", "course-a", ["lab exam report"]);
    add("b", "course-b", ["lab"]);
    const index = openWordIndex(db, select);
    reads.set("stale", { ...stale, textReadId: "new-read" });
    const terms = ["lab", "exam", "report"];
    const before = db.prepare("SELECT total_changes() AS n").get();
    expect(index.reader.match("course-a", terms)).toEqual({ status: "ok", matches: [] });
    expect(index.reader.match("course-a", terms, "any")).toMatchObject({
      status: "ok", matches: [{ documentId: "a", passageId: "a-p1" }],
    });
    expect(index.writer.health()).toEqual({ status: "ok" });
    expect(index.reader.match("course-a", ["lab"]).status).toBe("ok");
    expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(before);

    db.exec(`UPDATE ${WORD_INDEX_TABLE} SET body = 'lab tampered' WHERE document_id = 'a'`);
    expect(index.reader.match("course-a", terms, "any").status).toBe("unavailable");
    expect(index.writer.health("a").status).toBe("unavailable");
    expect(index.reader.match("course-b", terms, "any").status).toBe("ok");
  });

  it("chooses the passage with most distinct FTS terms and uses position for ties", () => {
    const { db, add, select } = fixture();
    add("a", "course-a", ["report report", "😀 report deadline", "deadline report"]);
    const index = openWordIndex(db, select);
    expect(index.reader.match("course-a", ["report", "deadline"])).toMatchObject({
      status: "ok", matches: [{ passageId: "a-p1", firstMatch: 2 }],
    });
  });

  it("keeps a failed dirty marker to its own course and repairs it by the startup check", () => {
    const { path, db, add, select, reads } = fixture();
    const read = add("a", "course-a", ["Monday"]);
    add("b", "course-b", ["Tuesday"]);
    const index = openWordIndex(db, select);
    reads.set("a", { ...read, textReadId: "read-new", passages: [{ ...read.passages[0]!, text: "Tuesday" }] });
    db.exec(`CREATE TRIGGER fail_dirty BEFORE INSERT ON ${WORD_INDEX_DIRTY_TABLE}
      BEGIN SELECT RAISE(FAIL, 'Synthetic marker failure'); END`);
    expect(index.writer.refresh("a").status).toBe("unavailable");
    // No whole-index state change: only course-a is unavailable.
    expect(db.prepare(`SELECT complete FROM ${WORD_INDEX_STATE_TABLE}`).get()).toMatchObject({ complete: 1 });
    expect(index.reader.match("course-a", ["Tuesday"]).status).toBe("unavailable");
    expect(index.reader.match("course-b", ["Tuesday"])).toMatchObject({ status: "ok", matches: [{ documentId: "b" }] });
    db.exec("DROP TRIGGER fail_dirty");
    db.close();
    const reopened = connection(path);
    const repaired = openWordIndex(reopened, select);
    expect(repaired.writer.health()).toEqual({ status: "ok" });
    expect(repaired.reader.match("course-a", ["Tuesday"])).toMatchObject({ status: "ok", matches: [{ textReadId: "read-new" }] });
  });

  it("stays unavailable if both marker writes fail and reconciles on the next startup", () => {
    const { path, db, add, select, reads } = fixture();
    const read = add("a", "course-a", ["Monday"]);
    const index = openWordIndex(db, select);
    reads.set("a", { ...read, textReadId: "read-new", passages: [{ ...read.passages[0]!, text: "Tuesday" }] });
    db.exec(`CREATE TRIGGER fail_dirty BEFORE INSERT ON ${WORD_INDEX_DIRTY_TABLE}
      BEGIN SELECT RAISE(FAIL, 'Synthetic marker failure'); END;
      CREATE TRIGGER fail_state BEFORE UPDATE ON ${WORD_INDEX_STATE_TABLE}
      BEGIN SELECT RAISE(FAIL, 'Synthetic state failure'); END`);
    expect(index.writer.refresh("a").status).toBe("unavailable");
    expect(index.writer.health().status).toBe("unavailable");
    expect(index.reader.match("course-a", ["Tuesday"]).status).toBe("unavailable");
    expect(db.prepare(`SELECT complete FROM ${WORD_INDEX_STATE_TABLE}`).get()).toMatchObject({ complete: 1 });
    db.exec("DROP TRIGGER fail_dirty; DROP TRIGGER fail_state");
    db.close();
    const repaired = openWordIndex(connection(path), select);
    expect(repaired.writer.health()).toEqual({ status: "ok" });
    expect(repaired.reader.match("course-a", ["Tuesday"])).toMatchObject({ status: "ok", matches: [{ textReadId: "read-new" }] });
  });

  it("keeps failed rebuilds unavailable even when the incomplete marker update fails", () => {
    const { db, add, select } = fixture();
    add("a", "course-a", ["Monday"]);
    const index = openWordIndex(db, select);
    db.exec(`CREATE TRIGGER fail_state BEFORE UPDATE ON ${WORD_INDEX_STATE_TABLE}
      BEGIN SELECT RAISE(FAIL, 'Synthetic state failure'); END`);
    expect(index.writer.rebuild().status).toBe("unavailable");
    expect(index.writer.health().status).toBe("unavailable");
    expect(index.reader.match("course-a", ["Monday"]).status).toBe("unavailable");
    db.exec("DROP TRIGGER fail_state");
    expect(index.writer.rebuild().status).toBe("ok");
    expect(index.writer.health()).toEqual({ status: "ok" });
  });

  it.each(["missing", "new-read", "no-success"] as const)("reconciles %s source/index gaps at startup without a dirty marker", (scenario) => {
    const { path, db, add, select, reads } = fixture();
    const read = add("a", "course-a", ["Monday"]);
    openWordIndex(db, select);
    if (scenario === "missing") db.exec(`DELETE FROM ${WORD_INDEX_TABLE}`);
    if (scenario === "new-read") reads.set("a", { ...read, textReadId: "read-new", passages: [{ ...read.passages[0]!, text: "Tuesday" }] });
    if (scenario === "no-success") reads.delete("a");
    db.close();
    const reopened = connection(path);
    const repaired = openWordIndex(reopened, select);
    expect(repaired.writer.health()).toEqual({ status: "ok" });
    expect(repaired.reader.match("course-a", [scenario === "new-read" ? "Tuesday" : "Monday"]))
      .toMatchObject({ status: "ok", matches: scenario === "no-success" ? [] : [{ documentId: "a" }] });
    if (scenario === "no-success") expect(indexRows(reopened)).toEqual([]);
  });


  it("uses the matching document's highlight when two unfiled documents share the same query words", () => {
    const { db, add, select } = fixture();
    add("a", null, ["lab exam ", "exam "]);
    add("b", null, ["exam ", "lab exam "]);
    const index = openWordIndex(db, select);
    db.prepare("UPDATE documents SET course_id = ? WHERE id = ?").run("course-b", "b");
    expect(index.reader.match("course-b", ["lab"])).toEqual({
      status: "ok", matches: [{ documentId: "b", versionId: "b-version", textReadId: "b-read", passageId: "b-p1", firstMatch: 0 }],
    });
    expect(index.reader.match("course-b", ["exam"])).toMatchObject({
      status: "ok", matches: [{ documentId: "b", passageId: "b-p0", firstMatch: 0 }],
    });
  });

  it("persists the dirty marker with recordExtraction so a second connection never gets a false empty search", () => {
    const dir = mkdtempSync(join(tmpdir(), "word-index-two-conn-"));
    dirs.push(dir);
    const storeA = openStore(dir);
    const storeB = openStore(dir);
    try {
      const course = { id: "info-5940", title: "INFO 5940" };
      const saved = storeA.save({
        place: { kind: "web", address: "https://canvas.example.edu/two-conn" },
        bytes: Buffer.from("two-conn"),
        course,
        failureReason: null,
        day: "2026-12-15",
      });
      if (!saved.stored) throw new Error("expected save");
      storeA.recordExtraction(
        saved.versionId,
        {
          status: "success",
          text: "Initial topic alpha.",
          passages: [{ text: "Initial topic alpha.", location: { kind: "page", page: 1 } }],
          reason: null,
        },
        "2026-12-15",
      );
      expect(searchCourse(storeB, { courseId: course.id, query: "alpha" })).toMatchObject({
        status: "ok",
        items: [{ ref: { documentId: saved.documentId } }],
      });

      const faultDb = connection(join(dir, "library.sqlite"));
      faultDb.exec(`CREATE TRIGGER fail_dirty_clear BEFORE DELETE ON ${WORD_INDEX_DIRTY_TABLE}
        BEGIN SELECT RAISE(FAIL, 'Synthetic projection failure'); END`);
      storeA.recordExtraction(
        saved.versionId,
        {
          status: "success",
          text: "Updated topic beta.",
          passages: [{ text: "Updated topic beta.", location: { kind: "page", page: 1 } }],
          reason: null,
        },
        "2026-12-16",
      );
      // storeB has no in-memory dirty marker for this document, yet sees the durable marker
      // committed atomically with recordExtraction and refuses to return a false empty match.
      expect(searchCourse(storeB, { courseId: course.id, query: "beta" })).toEqual({
        status: "index_unavailable",
        mode: "keyword",
        items: [],
      });
      expect(storeB.matchWordIndex(course.id, ["beta"]).status).toBe("unavailable");
      faultDb.exec("DROP TRIGGER IF EXISTS fail_dirty_clear");
    } finally {
      storeB.close();
      storeA.close();
    }
  });
});
