import { afterEach, expect, it } from "vitest";
import { readDocumentPassages } from "../../../src/library/query/document-passages.ts";
import { tempStore } from "../helpers.ts";

const course = { id: "info-5940", title: "INFO 5940" };
const day = "2026-12-15";
const place = {
  kind: "web" as const,
  address: "https://canvas.example.edu/files/9/download?download_frd=1",
};

let cleanup = () => {};
afterEach(() => cleanup());

function words(text: string) {
  return {
    status: "success" as const,
    text,
    reason: null,
    passages: [{ text, location: { kind: "page" as const, page: 1 } }],
  };
}

it("reads the selected version and keeps a later page on that same text read", () => {
  const opened = tempStore();
  cleanup = opened.cleanup;
  const { store } = opened;
  const first = store.save({
    place, course, bytes: Buffer.from("%PDF-1.4\nold"), failureReason: null, day,
  });
  if (!first.stored) throw new Error("first save failed");
  store.recordExtraction(first.versionId, words("Old handout."), day);
  const second = store.save({
    place, course, bytes: Buffer.from("%PDF-1.4\nnew"), failureReason: null, day,
  });
  if (!second.stored) throw new Error("second save failed");
  store.recordExtraction(second.versionId, words("New handout."), day);

  const older = readDocumentPassages(store, course.id, first.documentId, { versionId: first.versionId });
  const current = readDocumentPassages(store, course.id, first.documentId);
  expect(older.found && older.value.items.map((item) => item.quote)).toEqual(["Old handout."]);
  expect(current.found && current.value.items.map((item) => item.quote)).toEqual(["New handout."]);

  const pinned = readDocumentPassages(store, course.id, second.documentId, { versionId: second.versionId });
  if (!pinned.found || !pinned.value.textReadId) throw new Error("missing text read");
  store.recordExtraction(second.versionId, words("Newer handout."), day);
  const held = readDocumentPassages(store, course.id, second.documentId, {
    versionId: second.versionId,
    textReadId: pinned.value.textReadId,
  });
  const latest = readDocumentPassages(store, course.id, second.documentId, { versionId: second.versionId });
  expect(held.found && held.value.items.map((item) => item.quote)).toEqual(["New handout."]);
  expect(latest.found && latest.value.items.map((item) => item.quote)).toEqual(["Newer handout."]);
});

it("shows a partial reading copy without letting Ask use it as the full text", () => {
  const opened = tempStore();
  cleanup = opened.cleanup;
  const saved = opened.store.save({
    place, course, bytes: Buffer.from("PK\u0003\u0004partial"), failureReason: null, day,
  });
  if (!saved.stored) throw new Error("save failed");
  opened.store.recordExtraction(saved.versionId, {
    status: "partial",
    text: "Kept rows.",
    reason: "Reading stopped because the sheet is too large to lay out.",
    passages: [{ text: "Kept rows.", location: { kind: "page", page: 1 } }],
  }, day);
  const viewed = readDocumentPassages(opened.store, course.id, saved.documentId, { versionId: saved.versionId });
  const ask = readDocumentPassages(opened.store, course.id, saved.documentId);
  expect(viewed.found && viewed.value.items.map((item) => item.quote)).toEqual(["Kept rows."]);
  expect(viewed.found && viewed.value.reason).toContain("too large");
  expect(ask.found && ask.value.items).toEqual([]);

  opened.store.recordExtraction(saved.versionId, words("Full sheet."), day);
  const after = readDocumentPassages(opened.store, course.id, saved.documentId, { versionId: saved.versionId });
  expect(after.found && after.value.items.map((item) => item.quote)).toEqual(["Full sheet."]);
});

it("returns no text while the selected version has not been read yet", () => {
  const opened = tempStore();
  cleanup = opened.cleanup;
  const saved = opened.store.save({
    place, course, bytes: Buffer.from("%PDF-1.4\npending"), failureReason: null, day,
  });
  if (!saved.stored) throw new Error("save failed");
  const read = readDocumentPassages(opened.store, course.id, saved.documentId, { versionId: saved.versionId });
  expect(read).toMatchObject({
    found: true,
    value: { versionId: saved.versionId, textReadId: null, items: [] },
  });
});

it("says why a failed read left no text to show", () => {
  const opened = tempStore();
  cleanup = opened.cleanup;
  const saved = opened.store.save({
    place, course, bytes: Buffer.from("%PDF-1.4\ndamaged"), failureReason: null, day,
  });
  if (!saved.stored) throw new Error("save failed");
  opened.store.recordExtraction(saved.versionId, {
    status: "failed",
    text: "",
    reason: "The PDF could not be opened.",
  }, day);
  const read = readDocumentPassages(opened.store, course.id, saved.documentId, { versionId: saved.versionId });
  expect(read).toMatchObject({
    found: true,
    value: { textReadId: null, items: [], reason: "The PDF could not be opened." },
  });
});
