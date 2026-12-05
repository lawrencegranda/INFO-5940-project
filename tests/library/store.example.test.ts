import { describe, expect, it } from "vitest";
import { tempStore } from "./helpers.ts";

const place = {
  kind: "web" as const,
  address: "https://canvas.example.edu/files/1",
};

describe("original store", () => {
  it("stores nothing when the capture has no bytes", () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place,
        bytes: new Uint8Array(),
        course: null,
        failureReason: "The embed never arrived.",
        day: "2026-12-05",
      });
      expect(saved.stored).toBe(false);
      expect(store.listInbox()).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("keeps one version for the same bytes and a new version for changed bytes", () => {
    const { store, cleanup } = tempStore();
    try {
      const first = store.save({
        place,
        bytes: Buffer.from("monday"),
        course: null,
        failureReason: null,
        day: "2026-12-01",
      });
      const again = store.save({
        place,
        bytes: Buffer.from("monday"),
        course: null,
        failureReason: null,
        day: "2026-12-05",
      });
      const revised = store.save({
        place,
        bytes: Buffer.from("tuesday"),
        course: null,
        failureReason: null,
        day: "2026-12-06",
      });
      if (!first.stored || !again.stored || !revised.stored) {
        throw new Error("expected the files to be stored");
      }
      expect(again.versionId).toBe(first.versionId);
      expect(again.firstSaved).toBe("2026-12-01");
      expect(again.lastConfirmed).toBe("2026-12-05");
      expect(
        store.listVersions(first.documentId).map((version) => version.id),
      ).toEqual([first.versionId, revised.versionId]);
      expect(Buffer.from(store.openBytes(first.versionId) ?? [])).toEqual(
        Buffer.from("monday"),
      );
    } finally {
      cleanup();
    }
  });
});
