// Import queue (plan Step 6, revised with Iris on 2026-12-09). Holds every
// file of the imports made on this page visit and sends them to the library a
// few at a time. It lives outside React, so an import keeps going while the
// student looks at another screen. No React, no DOM beyond `File`.
import { LIBRARY_UNREACHABLE, type Course, type LibraryApi } from "./api.ts";
import { newImportIdentity, type ImportMemory, type PickedHandle } from "./import-memory.ts";

export type ImportQueueApi = Pick<LibraryApi, "save" | "listCourses" | "readDocument">;

export type Place =
  | { kind: "inbox" }
  | { kind: "course"; course: Course }
  | { kind: "unknown" };

export type RowState = "waiting" | "saving" | "saved" | "already" | "failed";

export type ImportRow = {
  readonly key: string;
  readonly name: string;
  // The folder a dropped file came from, like "Week 3/". Empty otherwise.
  readonly path: string;
  readonly importIdentity: string;
  readonly remembered: boolean;
  // A picked file is read from this computer when it is sent; a dropped file
  // is kept as it was dropped.
  readonly handle: PickedHandle | null;
  readonly file: File | null;
  readonly course: Course | null;
  state: RowState;
  place: Place | null;
  reason: string | null;
};

export type ImportEntry = {
  name: string;
  path: string;
  handle: PickedHandle | null;
  file: File | null;
};

export type QueueSnapshot = {
  readonly rows: readonly ImportRow[];
  readonly running: boolean;
  // Set when the library stopped answering part way through.
  readonly unreachable: boolean;
};

export type ImportQueue = {
  add(entries: ImportEntry[], course: Course | null): Promise<void>;
  // Files not sent yet are marked "Not sent"; files being sent finish.
  stop(): void;
  // Sends every file that was not saved again, with the same identity.
  retryFailed(): void;
  // Forgets finished rows. Does nothing while files are being sent.
  clear(): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): QueueSnapshot;
};

export const NOT_SENT_STOPPED = "Not sent. You stopped the import.";
export const NOT_SENT_UNREACHABLE = "Not sent. The library stopped answering.";
const UNREADABLE = "The page couldn't read this file from your computer.";

// How many files are sent at once. The library runs on this computer, so a
// few at a time keeps it busy without flooding it.
const AT_ONCE = 4;

export function createImportQueue(api: ImportQueueApi, memory: ImportMemory): ImportQueue {
  const rows: ImportRow[] = [];
  let pending: ImportRow[] = [];
  let next = 0;
  let active = 0;
  let unreachable = false;
  let counter = 0;
  const listeners = new Set<() => void>();
  let snapshot: QueueSnapshot = { rows, running: false, unreachable };

  // The rows array is shared and changed in place; each flush makes a new
  // snapshot object so React sees that something changed. Changes are
  // batched, at most one flush every 50 ms, so 10,000 files do not redraw the
  // screen 30,000 times.
  let timer: ReturnType<typeof setTimeout> | null = null;
  function emit() {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      snapshot = { rows, running: active > 0 || next < pending.length, unreachable };
      for (const listener of listeners) listener();
    }, 50);
  }

  function pump() {
    while (active < AT_ONCE && next < pending.length) {
      const row = pending[next];
      next += 1;
      if (row.state !== "waiting") continue;
      active += 1;
      void send(row).finally(() => {
        active -= 1;
        pump();
        if (active === 0 && next >= pending.length) finish();
      });
    }
    emit();
  }

  function finish() {
    pending = [];
    next = 0;
    emit();
  }

  function fail(row: ImportRow, reason: string) {
    row.state = "failed";
    row.place = null;
    row.reason = reason;
  }

  function markNotSent(reason: string) {
    for (let index = next; index < pending.length; index += 1) {
      if (pending[index].state === "waiting") fail(pending[index], reason);
    }
    next = pending.length;
  }

  async function send(row: ImportRow) {
    row.state = "saving";
    emit();
    let bytes: Uint8Array;
    try {
      const file = row.file ?? (await row.handle!.getFile());
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      fail(row, UNREADABLE);
      return;
    }
    const saved = await api.save({
      place: { kind: "local", importIdentity: row.importIdentity, displayName: row.name },
      bytes,
      course: row.course,
    });
    if (saved.kind === "error" && saved.message === LIBRARY_UNREACHABLE) {
      // Every other file would fail the same way, so stop here.
      fail(row, LIBRARY_UNREACHABLE);
      unreachable = true;
      markNotSent(NOT_SENT_UNREACHABLE);
      return;
    }
    if (saved.kind !== "ok") {
      fail(row, saved.kind === "error" ? saved.message : "The library couldn't save this file.");
      return;
    }
    if (!saved.value.stored) {
      // Screen rule 1: nothing was stored, so the file is not in the inbox.
      fail(row, saved.value.reason);
      return;
    }
    const already = saved.value.jobId === null;
    // A new file with a new identity becomes a new document where it was
    // sent. Bytes the library already had, or a file picked before, can be
    // in the course it was first added to, so ask.
    row.place =
      already || row.remembered
        ? await findPlace(api, saved.value.documentId, row.course)
        : row.course
          ? { kind: "course", course: row.course }
          : { kind: "inbox" };
    row.state = already ? "already" : "saved";
    row.reason = null;
  }

  return {
    async add(entries, course) {
      const added: ImportRow[] = [];
      const seen = new Set(
        rows
          .filter((row) => row.state === "waiting" || row.state === "saving")
          .map((row) => row.importIdentity),
      );
      for (const entry of entries) {
        const identity = entry.handle
          ? await memory.identityFor(entry.handle)
          : { importIdentity: newImportIdentity(), remembered: false };
        // The same file picked twice is sent once.
        if (seen.has(identity.importIdentity)) continue;
        seen.add(identity.importIdentity);
        counter += 1;
        added.push({
          key: `file-${counter}`,
          name: entry.name,
          path: entry.path,
          importIdentity: identity.importIdentity,
          remembered: identity.remembered,
          handle: entry.handle,
          file: entry.file,
          course,
          state: "waiting",
          place: null,
          reason: null,
        });
      }
      if (added.length === 0) return;
      unreachable = false;
      rows.push(...added);
      pending.push(...added);
      pump();
    },
    stop() {
      markNotSent(NOT_SENT_STOPPED);
      emit();
    },
    retryFailed() {
      const failed = rows.filter((row) => row.state === "failed");
      if (failed.length === 0) return;
      unreachable = false;
      for (const row of failed) {
        row.state = "waiting";
        row.reason = null;
      }
      pending.push(...failed);
      pump();
    },
    clear() {
      if (active > 0 || next < pending.length) return;
      rows.length = 0;
      unreachable = false;
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return snapshot;
    },
  };
}

// Where a saved document is. The chosen course first, then every course; a
// document in no course is in the inbox.
export async function findPlace(
  api: ImportQueueApi,
  documentId: string,
  chosen: Course | null,
): Promise<Place> {
  if (chosen && (await api.readDocument(chosen.id, documentId)).kind === "ok") {
    return { kind: "course", course: chosen };
  }
  const courses = await api.listCourses();
  if (courses.kind !== "ok") return { kind: "unknown" };
  for (const course of courses.value) {
    if (course.id === chosen?.id) continue;
    if ((await api.readDocument(course.id, documentId)).kind === "ok") {
      return { kind: "course", course };
    }
  }
  return { kind: "inbox" };
}

// ---- What the screen shows -------------------------------------------------

export type ResultGroup = "failed" | "waiting" | "saved" | "already";

export function groupOf(row: ImportRow): ResultGroup {
  if (row.state === "saving") return "waiting";
  return row.state;
}

// The line under a file's name. A dropped folder's path comes first.
export function statusText(row: ImportRow): string {
  const where = (place: Place | null) =>
    !place || place.kind === "unknown"
      ? null
      : place.kind === "inbox"
        ? "the inbox"
        : place.course.title;
  let text: string;
  switch (row.state) {
    case "waiting":
      text = "Waiting";
      break;
    case "saving":
      text = "Saving…";
      break;
    case "failed":
      text = row.reason ?? "Not saved.";
      break;
    case "saved": {
      const place = where(row.place);
      text = place ? `Saved to ${place}` : "Saved. The page couldn't tell which course it's in.";
      break;
    }
    case "already": {
      const place = where(row.place);
      text = place
        ? `Already in ${place}`
        : "Already saved. The page couldn't tell which course it's in.";
      break;
    }
  }
  return row.path ? `${row.path} · ${text}` : text;
}

export type Counts = Record<ResultGroup, number> & { total: number };

export function countRows(rows: readonly ImportRow[]): Counts {
  const counts: Counts = { total: rows.length, failed: 0, waiting: 0, saved: 0, already: 0 };
  for (const row of rows) counts[groupOf(row)] += 1;
  return counts;
}

const n = (value: number) => value.toLocaleString("en-US");
const files = (value: number) => (value === 1 ? "1 file" : `${n(value)} files`);

// The one line under "Imported".
export function summaryLine(
  rows: readonly ImportRow[],
  counts: Counts,
  running: boolean,
  unreachable: boolean,
): string {
  if (running) return `Saving ${n(counts.total - counts.waiting)} of ${n(counts.total)}…`;
  if (unreachable) {
    const notSent = rows.filter((row) => row.reason === NOT_SENT_UNREACHABLE).length;
    return notSent > 0
      ? `The library stopped answering. ${files(notSent)} ${notSent === 1 ? "wasn't" : "weren't"} sent.`
      : "The library stopped answering.";
  }
  const parts = [`${n(counts.saved)} saved`];
  if (counts.already > 0) parts.push(`${n(counts.already)} already saved`);
  if (counts.failed > 0) parts.push(`${n(counts.failed)} not saved`);
  return `Done. ${parts.join(", ")}.`;
}

// ---- Dropped folders --------------------------------------------------------

// The parts of Chrome's `FileSystemEntry` the walker needs; tests pass fakes.
export type DroppedEntry = {
  readonly name: string;
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  file?(success: (file: File) => void, failure?: (error: unknown) => void): void;
  createReader?(): {
    readEntries(success: (entries: DroppedEntry[]) => void, failure?: (error: unknown) => void): void;
  };
};

// Every file inside the dropped entries, with the folder it came from. Hidden
// files such as `.DS_Store` are skipped.
export async function filesFromEntries(entries: readonly DroppedEntry[]): Promise<ImportEntry[]> {
  const found: ImportEntry[] = [];
  async function walk(entry: DroppedEntry, path: string) {
    if (entry.name.startsWith(".")) return;
    if (entry.isFile && entry.file) {
      try {
        const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
        found.push({ name: file.name, path, handle: null, file });
      } catch {
        found.push({ name: entry.name, path, handle: null, file: null });
      }
      return;
    }
    if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      // readEntries returns a batch at a time, then an empty batch.
      for (;;) {
        const batch = await new Promise<DroppedEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        ).catch(() => []);
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, `${path}${entry.name}/`);
      }
    }
  }
  for (const entry of entries) await walk(entry, "");
  return found;
}
