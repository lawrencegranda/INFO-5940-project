import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { textExtractor } from "../../src/library/extraction/extractor.ts";
import { createJobRunner } from "../../src/library/jobs.ts";
import type { FetchResult, SearchResult } from "../../src/library/query/contracts.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

// Step 11 of the model and search plan: saved PDF and HTML bytes go through
// the real extractor and the job runner, then are searched and fetched over
// HTTP. No model runs. Nothing here writes passages or index rows by hand.

const info: Course = { id: "info-5940", title: "INFO 5940" };
const cs: Course = { id: "cs-4780", title: "CS 4780" };

const extraction = (name: string) => readFileSync(new URL(`./extraction/fixtures/${name}`, import.meta.url));
const printed = () => readFileSync(new URL("./fixtures/printed-notes.pdf", import.meta.url));

type Library = {
  store: LibraryStore;
  save(name: string, bytes: Uint8Array, course?: Course | null): Promise<{ documentId: string; jobId: string }>;
  hits(query: string, course?: Course): Promise<SearchResult>;
  passages(result: SearchResult, course?: Course): Promise<FetchResult>;
  ask(text: string): Promise<unknown>;
};

async function withLibrary(run: (library: Library) => Promise<void>) {
  const { store, cleanup } = tempStore();
  const jobs = createJobRunner(store, textExtractor);
  const server = await startLibraryServer({ store, gate: createCourseGate(store), jobs }, 0);
  const base = `http://127.0.0.1:${server.port}/courses`;
  const post = async (path: string, body: unknown) => {
    const response = await fetch(`${base}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(200);
    return response.json();
  };
  try {
    await run({
      store,
      async save(name, bytes, course = info) {
        const saved = store.save({
          place: { kind: "web", address: `https://canvas.example.edu/files/${name}` },
          bytes: Buffer.from(bytes),
          course,
          failureReason: null,
          day: "2026-12-12",
        });
        if (!saved.stored || !saved.jobId) throw new Error("Expected a stored file with a job.");
        await jobs.schedule(saved.jobId);
        return { documentId: saved.documentId, jobId: saved.jobId };
      },
      async hits(query, course = info) {
        const response = await fetch(`${base}/${course.id}/hits?q=${encodeURIComponent(query)}`);
        expect(response.status).toBe(200);
        return (await response.json()) as SearchResult;
      },
      async passages(result, course = info) {
        return (await post(`${course.id}/passages`, { refs: result.items.map((item) => item.ref) })) as FetchResult;
      },
      ask: (text) => post(`${info.id}/ask`, { questionId: "q", text }),
    });
  } finally {
    await server.close();
    cleanup();
  }
}

const none = { status: "ok", mode: "keyword", items: [] };

describe("search over real extracted text (Step 11)", () => {
  it.each([
    ["Homework December", 1, "INFO 5940 Syllabus\nHomework 3 is due Friday, December 11.\n"],
    ["final exam Gates", 2, "The final exam is in Gates G01.\n"],
  ])("finds %s on page %i of a PDF and fetches the exact page text", async (query, page, quote) => {
    await withLibrary(async ({ save, hits, passages }) => {
      const { documentId } = await save("syllabus.pdf", extraction("syllabus.pdf"));
      const result = await hits(query);
      expect(result.status).toBe("ok");
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ ref: { documentId }, location: { kind: "page", page }, preview: quote });
      expect(await passages(result)).toMatchObject({
        items: [{ ref: result.items[0]!.ref, quote, location: { kind: "page", page }, complete: true }],
        missing: [],
      });
    });
  });

  it("reads a browser-printed PDF: embedded fonts, accents, a table and page numbers", async () => {
    await withLibrary(async ({ save, hits, passages }) => {
      await save("printed-notes.pdf", printed());
      for (const [query, page, words] of [
        ["office final reflection", 1, "final reflection is due December 14"],
        ["Studio 114", 1, "Gates 114"],
        ["RESUME efficient", 2, "efficient review session"],
      ] as const) {
        const result = await hits(query);
        expect(result.items.map((item) => item.location)).toEqual([{ kind: "page", page }]);
        expect((await passages(result)).items[0]?.quote).toContain(words);
      }
      expect(await hits("tracker")).toEqual(none);
    });
  });

  it("keeps real page numbers after a page without text, and reports that page", async () => {
    await withLibrary(async ({ store, save, hits }) => {
      const { jobId } = await save("figure-page.pdf", extraction("figure-page.pdf"));
      expect((await hits("Quiz weeks")).items.map((item) => item.location)).toEqual([{ kind: "page", page: 3 }]);
      expect(store.getJob(jobId)).toMatchObject({
        status: "succeeded",
        message: "Page 2 has no text layer and was not read.",
      });
      // The omission note is about the file. It is not searchable file text.
      expect(await hits("layer")).toEqual(none);
    });
  });

  it("finds only the visible text of a web page and reports its embedded files", async () => {
    await withLibrary(async ({ store, save, hits, passages }) => {
      const { documentId, jobId } = await save("announcement.html", extraction("announcement.html"));
      const result = await hits("midterm Thursday calculator");
      expect(result.items).toHaveLength(1);
      const { items } = await passages(result);
      expect(items[0]?.quote).toContain("The midterm moves to Thursday, December 10.");
      const location = items[0]!.location;
      if (location.kind !== "range") throw new Error("Expected a character range.");
      expect(store.searchableText(documentId)?.slice(location.start, location.end)).toBe(items[0]!.quote);
      // Script, title, hidden text, form controls and embedded files.
      for (const query of ["tracker", "Announcement", "Draft", "Search", "diagram", "preview"]) {
        expect(await hits(query), query).toEqual(none);
      }
      expect(store.getJob(jobId)?.message).toContain("2 embedded files were not read");
    });
  });

  it("points to the matching passage of a long web page", async () => {
    await withLibrary(async ({ store, save, hits, passages }) => {
      const names = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"];
      const filler = "Read the course notes before the weekly section. ".repeat(9);
      const { documentId } = await save(
        "long.html",
        Buffer.from(`<html><body>${names.map((n) => `<p>Topic ${n}. ${filler}</p>`).join("")}</body></html>`),
      );
      const text = store.searchableText(documentId)!;
      const starts = new Set<number>();
      for (const name of names) {
        const result = await hits(`topic ${name}`);
        expect(result.items).toHaveLength(1);
        expect(result.items[0]?.preview).toContain(name);
        const { location, quote } = (await passages(result)).items[0]!;
        if (location.kind !== "range") throw new Error("Expected a character range.");
        expect(quote).toContain(`Topic ${name}.`);
        expect(text.slice(location.start, location.end)).toBe(quote);
        starts.add(location.start);
      }
      expect(starts.size).toBe(names.length);
    });
  });

  it.each([
    ["stops-partway.pdf", "Milestones", "failed", "Reading stopped at page 3 of 3"],
    ["scanned.pdf", "Pages", "unsupported", "Reading scanned pages needs OCR"],
    ["damaged.pdf", "Catalog", "failed", "The PDF could not be opened"],
    ["script-only.html", "JavaScript", "failed", "The page has no visible text."],
  ])("keeps %s out of search with a recorded reason, without hiding other files", async (name, word, status, reason) => {
    await withLibrary(async ({ store, save, hits }) => {
      const { jobId } = await save(name, extraction(name));
      const readable = await save("syllabus.pdf", extraction("syllabus.pdf"));
      expect(store.getJob(jobId)?.status).toBe(status);
      expect(store.getJob(jobId)?.message).toContain(reason);
      expect(await hits(word)).toEqual(none);
      expect((await hits("Homework")).items.map((item) => item.ref.documentId)).toEqual([readable.documentId]);
    });
  });

  it("keeps extracted text inside its course", async () => {
    await withLibrary(async ({ save, hits, passages }) => {
      await save("syllabus.pdf", extraction("syllabus.pdf"), info);
      const page = await save("announcement.html", extraction("announcement.html"), cs);
      await save("printed-notes.pdf", printed(), null);
      const own = await hits("Gates", cs);
      expect(own.items.map((item) => item.ref.documentId)).toEqual([page.documentId]);
      expect(await hits("midterm", info)).toEqual(none);
      expect(await hits("reflection", info)).toEqual(none);
      expect(await passages(own, info)).toEqual({ items: [], missing: own.items.map((item) => item.ref) });
    });
  });

  it("gives Ask the PDF page as evidence when no model is connected", async () => {
    await withLibrary(async ({ save, ask }) => {
      const { documentId } = await save("syllabus.pdf", extraction("syllabus.pdf"));
      expect(await ask("final exam Gates")).toMatchObject({
        status: "retrieval-only",
        passages: [
          { ref: { documentId }, quote: "The final exam is in Gates G01.\n", location: { kind: "page", page: 2 } },
        ],
      });
    });
  });
});
