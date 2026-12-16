import { describe, expect, it } from "vitest";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import type { ModelGateway } from "../../../src/library/gateways/contracts.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import { buildFacts } from "../../../src/library/knowledge/build.ts";
import {
  listFactsBuildInFlight,
  trackFactsBuild,
} from "../../../src/library/knowledge/facts-build-flight.ts";
import { tempStore } from "../helpers.ts";

const info = { id: "info-5940", title: "INFO 5940" };
const syllabus = "Assignment 2 is due November 20, 2026.\n";

describe("facts build flight", () => {
  it("lists a build while it runs and clears the lock when it finishes", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus),
        course: info,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file");
      await createJobRunner(store, textExtractor).schedule(saved.jobId);
      let during = false;
      const gateway: ModelGateway = {
        async generate() {
          during = listFactsBuildInFlight(info.id).includes(saved.documentId);
          return { status: "unavailable", reason: "off" };
        },
      };
      await trackFactsBuild(store, gateway, saved.documentId, saved.versionId);
      expect(during).toBe(true);
      expect(listFactsBuildInFlight(info.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("clears the lock when the build throws", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus),
        course: info,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored) throw new Error("expected a stored file");
      store.listCitablePassagesWithRead = () => {
        throw new Error("read failed");
      };
      const gateway: ModelGateway = { async generate() { return { status: "unavailable", reason: "off" }; } };
      await trackFactsBuild(store, gateway, saved.documentId, saved.versionId);
      expect(listFactsBuildInFlight(info.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("does not save facts when the course changes before the save", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus),
        course: info,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file");
      await createJobRunner(store, textExtractor).schedule(saved.jobId);
      const read = store.getDocument.bind(store);
      let moved = false;
      store.getDocument = (id) => {
        const document = read(id);
        if (moved && document?.id === saved.documentId) return { ...document, courseId: "elsewhere" };
        return document;
      };
      const gateway: ModelGateway = {
        async generate() {
          moved = true;
          return { status: "ok", data: { facts: [] }, model: "fake" };
        },
      };
      const built = await buildFacts(store, gateway, saved.documentId, saved.versionId);
      expect(built).toMatchObject({ status: "refused" });
      expect(store.listFacts(info.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("runs one more build when a newer read lands while the first build is running", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus),
        course: info,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file");
      await createJobRunner(store, textExtractor).schedule(saved.jobId);
      const original = store.listCitablePassagesWithRead.bind(store);
      let calls = 0;
      store.listCitablePassagesWithRead = (versionId) => {
        calls += 1;
        const read = original(versionId);
        if (calls <= 2) return read;
        return { ...read, textReadId: `${read.textReadId}-next` };
      };
      let generates = 0;
      // Answer cleanly, so one build makes one call and the count is the number
      // of builds. The retry on a failed call would otherwise double it.
      const gateway: ModelGateway = {
        async generate() {
          generates += 1;
          return { status: "ok", model: "probe", data: { facts: [] } };
        },
      };
      await trackFactsBuild(store, gateway, saved.documentId, saved.versionId);
      expect(generates).toBe(2);
      expect(listFactsBuildInFlight(info.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("runs one follow-up for a newer version and does not chase a third", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus),
        course: info,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file");
      await createJobRunner(store, textExtractor).schedule(saved.jobId);
      const readDocument = store.getDocument.bind(store);
      const readPassages = store.listCitablePassagesWithRead.bind(store);
      let moved = false;
      store.getDocument = (id) => {
        const document = readDocument(id);
        if (!moved || !document?.currentVersionId) return document;
        return { ...document, currentVersionId: `${document.currentVersionId}-next` };
      };
      store.listCitablePassagesWithRead = (versionId) => {
        const base = versionId.endsWith("-next") ? versionId.slice(0, -"-next".length) : versionId;
        const read = readPassages(base);
        if (!versionId.endsWith("-next") || !read.textReadId) return read;
        return { ...read, textReadId: `${read.textReadId}-next` };
      };
      let generates = 0;
      // Answer cleanly, so one build makes one call and the count is the number
      // of builds. The retry on a failed call would otherwise double it.
      const gateway: ModelGateway = {
        async generate() {
          generates += 1;
          moved = true;
          return { status: "ok", model: "probe", data: { facts: [] } };
        },
      };
      await trackFactsBuild(store, gateway, saved.documentId, saved.versionId);
      expect(generates).toBe(2);
      expect(listFactsBuildInFlight(info.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("does not take the build slot when the text read is not stored yet", async () => {
    const { store, cleanup } = tempStore();
    try {
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus),
        course: info,
        failureReason: null,
        day: "2026-12-07",
      });
      if (!saved.stored) throw new Error("expected a stored file");
      const gateway: ModelGateway = {
        async generate() {
          return { status: "unavailable", reason: "off" };
        },
      };
      const built = await trackFactsBuild(store, gateway, saved.documentId, saved.versionId);
      expect(built).toEqual({ status: "skipped" });
      expect(listFactsBuildInFlight(info.id)).toEqual([]);
    } finally {
      cleanup();
    }
  });
});