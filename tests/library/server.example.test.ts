import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import { tempStore } from "./helpers.ts";

describe("loopback library", () => {
  it("returns the save before extraction finishes and hides another course", async () => {
    const { store, cleanup } = tempStore();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const extractor: TextExtractor = {
      async read() {
        await gate;
        return { status: "success", text: "done", reason: null };
      },
    };
    const server = await startLibraryServer(
      {
        store,
        gate: createCourseGate(store),
        jobs: createJobRunner(store, extractor),
      },
      0,
    );
    try {
      const saved = await fetch(`http://127.0.0.1:${server.port}/saves`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          place: { kind: "web", address: "https://canvas.example.edu/files/4" },
          bytesBase64: Buffer.from("page").toString("base64"),
          course: { id: "info-5940", title: "INFO 5940" },
        }),
      });
      expect(saved.status).toBe(201);
      const body = (await saved.json()) as {
        stored: boolean;
        documentId: string;
        versionId: string;
        jobId: string;
      };
      expect(body.stored).toBe(true);
      const hidden = await fetch(
        `http://127.0.0.1:${server.port}/courses/other-course/documents/${body.documentId}`,
      );
      expect(hidden.status).toBe(404);
      expect(await hidden.json()).toEqual({ found: false });
      release();
      await waitFor(() => store.getJob(body.jobId)?.status === "succeeded");
    } finally {
      await server.close();
      cleanup();
    }
  });

  it("refuses to start when the port is taken", async () => {
    const first = tempStore();
    const second = tempStore();
    const extractor: TextExtractor = {
      async read() {
        return { status: "failed", text: "", reason: "stopped" };
      },
    };
    const running = await startLibraryServer(
      {
        store: first.store,
        gate: createCourseGate(first.store),
        jobs: createJobRunner(first.store, extractor),
      },
      0,
    );
    try {
      await expect(
        startLibraryServer(
          {
            store: second.store,
            gate: createCourseGate(second.store),
            jobs: createJobRunner(second.store, extractor),
          },
          running.port,
        ),
      ).rejects.toThrow(`Port ${running.port} is already in use`);
    } finally {
      await running.close();
      first.cleanup();
      second.cleanup();
    }
  });
});

async function waitFor(ready: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (ready()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("The library job did not finish.");
}
