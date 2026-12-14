import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { createJobRunner, type TextExtractor } from "../../../src/library/jobs.ts";
import type { LibraryStore } from "../../../src/library/store.ts";
import { tempStore } from "../helpers.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

function save(store: LibraryStore, name: string, bytes: Uint8Array) {
  const saved = store.save({
    place: { kind: "web", address: `https://canvas.example.edu/files/${name}` },
    bytes: Buffer.from(bytes),
    course: { id: "info-5940", title: "INFO 5940" },
    failureReason: null,
    day: "2026-12-07",
  });
  if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
  return saved.jobId;
}

describe("job message on a successful read (Step 6a)", () => {
  it("shows the omissions of a successful read", async () => {
    const { store, cleanup } = tempStore();
    try {
      const jobId = save(store, "figure-page.pdf", fixture("figure-page.pdf"));
      await createJobRunner(store, textExtractor).schedule(jobId);
      expect(store.getJob(jobId)).toMatchObject({
        status: "succeeded",
        message: "Page 2 has no text layer and was not read.",
      });
    } finally {
      cleanup();
    }
  });

  it("leaves no message on a success with nothing left out", async () => {
    const { store, cleanup } = tempStore();
    try {
      const jobId = save(store, "syllabus.pdf", fixture("syllabus.pdf"));
      await createJobRunner(store, textExtractor).schedule(jobId);
      expect(store.getJob(jobId)).toMatchObject({ status: "succeeded", message: null });
    } finally {
      cleanup();
    }
  });

  it("treats an empty reason as no message", async () => {
    const { store, cleanup } = tempStore();
    try {
      const jobId = save(store, "notes.txt", new TextEncoder().encode("notes"));
      const emptyReason: TextExtractor = {
        async read() {
          return { status: "success", text: "notes", reason: "" };
        },
      };
      await createJobRunner(store, emptyReason).schedule(jobId);
      expect(store.getJob(jobId)).toMatchObject({ status: "succeeded", message: null });
    } finally {
      cleanup();
    }
  });

  it("replaces an earlier failure message when a retry succeeds", async () => {
    const { store, cleanup } = tempStore();
    try {
      const jobId = save(store, "retry.pdf", fixture("figure-page.pdf"));
      const failing: TextExtractor = {
        async read() {
          return { status: "failed", text: "", reason: "Disk was busy." };
        },
      };
      await createJobRunner(store, failing).schedule(jobId);
      expect(store.getJob(jobId)).toMatchObject({ status: "failed", message: "Disk was busy." });
      await createJobRunner(store, textExtractor).retry(jobId);
      expect(store.getJob(jobId)).toMatchObject({
        status: "succeeded",
        message: "Page 2 has no text layer and was not read.",
      });
    } finally {
      cleanup();
    }
  });
});
