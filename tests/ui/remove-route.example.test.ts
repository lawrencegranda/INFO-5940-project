// Follow-up plan Step 2 against the real library: the page's route client
// removes a file, a second removal is `not-found`, and the lists that
// "Imported before" reads no longer have it. (The screen tests run in
// happy-dom, which cannot load `node:sqlite`, so this part runs in Node.)
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { createJobRunner } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { createLibraryApi } from "../../src/ui/api.ts";
import { importedBefore } from "../../src/ui/view.ts";
import { tempStore } from "../library/helpers.ts";

describe("remove through the page's route client", () => {
  it("removes a file once and Imported before no longer lists it", async () => {
    const { store, cleanup } = tempStore();
    const idle = { read: async () => ({ status: "success" as const, text: "", reason: null }) };
    const server = await startLibraryServer(
      { store, gate: createCourseGate(store), jobs: createJobRunner(store, idle) },
      0,
    );
    try {
      const api = createLibraryApi(`http://127.0.0.1:${server.port}`);
      for (const [name, text] of [["Week 14 notes.txt", "notes"], ["Feedback.pdf", "preview"]]) {
        const saved = await api.save({
          place: { kind: "local", importIdentity: name, displayName: name },
          bytes: new TextEncoder().encode(text),
          course: null,
        });
        expect(saved.kind).toBe("ok");
      }
      const before = await api.listInbox();
      if (before.kind !== "ok") throw new Error("Expected the inbox.");
      const preview = before.value.find((document) => document.places[0]?.label === "Feedback.pdf");
      if (!preview) throw new Error("Expected the file.");
      expect(preview.copies).toBe(1);

      expect(await api.removeDocument(preview.id)).toEqual({ kind: "ok", value: { removed: true } });
      expect(await api.removeDocument(preview.id)).toEqual({ kind: "not-found" });

      const after = await api.listInbox();
      if (after.kind !== "ok") throw new Error("Expected the inbox.");
      expect(importedBefore([{ courseId: null, documents: after.value }]).map((file) => file.name)).toEqual([
        "Week 14 notes.txt",
      ]);
    } finally {
      await server.close();
      cleanup();
    }
  });
});
