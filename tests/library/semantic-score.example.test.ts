import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cosineSimilarity,
  createOllamaSemanticScorer,
} from "../../src/library/gateways/semantic-score.ts";

const model = "nomic-embed-text:latest";
const leftText = "The project deadline is December 16.";
const rightText = "Submit the final project by December 16.";

function transportFor(
  embeddings: unknown = [[1, 0], [0, 1]],
  returnedModel = model,
) {
  return vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({ model: returnedModel, embeddings }),
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("scaled cosine similarity", () => {
  it("returns the raw cosine for identical, opposite, orthogonal and related vectors", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 12);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 12);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 12);
    expect(cosineSimilarity([3, 4], [4, 3])).toBeCloseTo(0.96, 12);
  });

  it("avoids overflow and underflow for huge and tiny finite components", () => {
    for (const scale of [1e307, 1e-308]) {
      expect(cosineSimilarity([3 * scale, 4 * scale], [4 * scale, 3 * scale]))
        .toBeCloseTo(0.96, 12);
    }
    expect(cosineSimilarity([1e308, 1e308], [1e308, -1e308])).toBeCloseTo(0, 12);
    expect(cosineSimilarity([Number.MIN_VALUE, 0], [Number.MIN_VALUE, 0]))
      .toBeCloseTo(1, 12);
  });

  it.each([
    [[], []],
    [[1], [1, 0]],
    [[0, 0], [1, 0]],
    [[1, 0], [0, 0]],
    [[NaN, 1], [1, 1]],
    [[Infinity, 1], [1, 1]],
    [[1, 1], [-Infinity, 1]],
  ])("rejects unusable vectors %j and %j", (left, right) => {
    expect(cosineSimilarity(left, right)).toBeNull();
  });
});

describe("local Ollama semantic scorer", () => {
  it("makes one symmetric embedding request with the clustering prefix and no truncation", async () => {
    const fetch = transportFor([[3, 4], [4, 3]]);
    const result = await createOllamaSemanticScorer({ fetch, dimensions: 2 })
      .score(leftText, rightText);

    expect(result.kind).toBe("score");
    if (result.kind === "score") expect(result.value).toBeCloseTo(0.96, 12);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("http://127.0.0.1:11434/api/embed");
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init?.body as string)).toEqual({
      model,
      input: [`clustering: ${leftText}`, `clustering: ${rightText}`],
      truncate: false,
    });
  });

  it("uses the default 768 dimensions and preserves a negative score", async () => {
    const positive = Array<number>(768).fill(0);
    const negative = Array<number>(768).fill(0);
    positive[0] = 1;
    negative[0] = -1;
    const result = await createOllamaSemanticScorer({
      fetch: transportFor([positive, negative]),
    }).score(leftText, rightText);
    expect(result).toEqual({ kind: "score", value: -1 });
  });

  it("supports an explicitly configured local model, IPv6 loopback and dimensions", async () => {
    const fetch = transportFor([[1, 0, 0], [0, 1, 0]], "installed-embedding:version-2");
    const result = await createOllamaSemanticScorer({
      fetch,
      baseUrl: "http://[::1]:11435",
      model: "installed-embedding:version-2",
      dimensions: 3,
    }).score(leftText, rightText);
    expect(result).toEqual({ kind: "score", value: 0 });
    expect(String(fetch.mock.calls[0]![0])).toBe("http://[::1]:11435/api/embed");
    expect(JSON.parse(fetch.mock.calls[0]![1]?.body as string).model)
      .toBe("installed-embedding:version-2");
  });

  it.each([
    ["", rightText],
    [leftText, ""],
    [" \t\n", rightText],
  ])("rejects empty evidence before transport", async (left, right) => {
    const fetch = transportFor();
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2 }).score(left, right))
      .toEqual({ kind: "unconfident" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    "https://127.0.0.1:11434",
    "http://example.com:11434",
    "http://127.0.0.1.example.com:11434",
    "http://user:password@127.0.0.1:11434",
    "http://127.0.0.1:11434/other",
    "http://127.0.0.1:11434?target=remote",
    "http://127.0.0.1:11434#remote",
  ])("refuses unsupported endpoint %s before transport", async (baseUrl) => {
    const fetch = transportFor();
    expect(await createOllamaSemanticScorer({ fetch, baseUrl, dimensions: 2 })
      .score(leftText, rightText)).toEqual({ kind: "missing" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { dimensions: 0 },
    { dimensions: 1.5 },
    { dimensions: 4097 },
    { timeoutMs: 0 },
    { timeoutMs: 2_147_483_648 },
    { maxRequestBytes: -1 },
    { maxResponseBytes: Infinity },
    { model: "" },
    { signal: {} as AbortSignal },
  ])("returns missing for invalid configuration %j", async (options) => {
    const fetch = transportFor();
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2, ...options })
      .score(leftText, rightText)).toEqual({ kind: "missing" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([404, 500, 503, 302])("returns missing for HTTP %s without retrying", async (status) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      new Response("private service details", { status }),
    );
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2 })
      .score(leftText, rightText)).toEqual({ kind: "missing" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects a followed redirect even if the returned vectors look valid", async () => {
    const response = Response.json({ model, embeddings: [[1, 0], [0, 1]] });
    Object.defineProperty(response, "redirected", { value: true });
    const fetch = vi.fn<typeof globalThis.fetch>(async () => response);
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2 })
      .score(leftText, rightText)).toEqual({ kind: "missing" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("catches transport failure without retries, hosted fallback or exception details", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error("private source text in a transport failure");
    });
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2 })
      .score(leftText, rightText)).toEqual({ kind: "missing" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["null vectors", null],
    ["no vectors", []],
    ["one vector", [[1, 0]]],
    ["three vectors", [[1, 0], [0, 1], [1, 1]]],
    ["a non-array vector", [{ 0: 1, 1: 0 }, [0, 1]]],
    ["an empty vector", [[], [0, 1]]],
    ["incompatible dimensions", [[1, 0], [0, 1, 0]]],
    ["the wrong configured dimensions", [[1, 0, 0], [0, 1, 0]]],
    ["a zero vector", [[0, 0], [1, 0]]],
    ["a string component", [["1", 0], [0, 1]]],
    ["a null component", [[null, 0], [0, 1]]],
  ])("returns unconfident for %s", async (_name, embeddings) => {
    expect(await createOllamaSemanticScorer({
      fetch: transportFor(embeddings), dimensions: 2,
    }).score(leftText, rightText)).toEqual({ kind: "unconfident" });
  });

  it("requires the response to identify the exact configured embedding model", async () => {
    const fetch = transportFor([[1, 0], [0, 1]], "another-embedding:latest");
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2 })
      .score(leftText, rightText)).toEqual({ kind: "unconfident" });
  });

  it("rejects malformed JSON, invalid UTF-8, null envelopes and non-finite components", async () => {
    for (const body of [
      "private malformed JSON",
      new Uint8Array([0xff, 0xfe]),
      "null",
      '{"model":"nomic-embed-text:latest"}',
      '{"model":"nomic-embed-text:latest","embeddings":[[1e400,0],[0,1]]}',
    ]) {
      const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(body));
      expect(await createOllamaSemanticScorer({ fetch, dimensions: 2 })
        .score(leftText, rightText)).toEqual({ kind: "unconfident" });
    }
  });

  it("bounds the serialized UTF-8 request, including prefixes and multibyte evidence", async () => {
    const left = "\u{1f9ea}".repeat(50);
    const probe = transportFor();
    await createOllamaSemanticScorer({ fetch: probe, dimensions: 2 }).score(left, rightText);
    const serialized = probe.mock.calls[0]![1]?.body as string;
    const bytes = Buffer.byteLength(serialized, "utf8");
    expect(bytes).toBeGreaterThan(serialized.length);
    for (const [cap, expected] of [[bytes, "score"], [bytes - 1, "unconfident"]] as const) {
      const fetch = transportFor();
      const result = await createOllamaSemanticScorer({
        fetch, dimensions: 2, maxRequestBytes: cap,
      }).score(left, rightText);
      expect(result.kind).toBe(expected);
      expect(fetch).toHaveBeenCalledTimes(expected === "score" ? 1 : 0);
    }
  });

  it("enforces the response-byte boundary without requiring Content-Length", async () => {
    const body = JSON.stringify({ model, embeddings: [[1, 0], [0, 1]] });
    const bytes = Buffer.byteLength(body, "utf8");
    for (const [cap, expected] of [[bytes, "score"], [bytes - 1, "unconfident"]] as const) {
      const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(body));
      expect((await createOllamaSemanticScorer({
        fetch, dimensions: 2, maxResponseBytes: cap,
      }).score(leftText, rightText)).kind).toBe(expected);
    }
  });

  it("rejects an oversized streamed body even if its declared length is smaller", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode(" ".repeat(32))); },
      cancel,
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      new Response(stream, { headers: { "Content-Length": "1" } }),
    );
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2, maxResponseBytes: 16 })
      .score(leftText, rightText)).toEqual({ kind: "unconfident" });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("times out a transport that ignores AbortSignal without a second attempt", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(() => {}));
    const pending = createOllamaSemanticScorer({ fetch, dimensions: 2, timeoutMs: 25 })
      .score(leftText, rightText);
    await vi.advanceTimersByTimeAsync(25);
    expect(await pending).toEqual({ kind: "missing" });
    expect(fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the deadline active while a successful response body stalls", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('{"model":')); },
      cancel,
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(stream));
    const pending = createOllamaSemanticScorer({ fetch, dimensions: 2, timeoutMs: 25 })
      .score(leftText, rightText);
    await vi.advanceTimersByTimeAsync(25);
    expect(await pending).toEqual({ kind: "missing" });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("cancels and unlocks a response that arrives after timeout", async () => {
    vi.useFakeTimers();
    let finish!: (response: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise<Response>((resolve) => {
      finish = resolve;
    }));
    const pending = createOllamaSemanticScorer({ fetch, dimensions: 2, timeoutMs: 25 })
      .score(leftText, rightText);
    await vi.advanceTimersByTimeAsync(25);
    expect(await pending).toEqual({ kind: "missing" });
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }));
    finish(response);
    await vi.advanceTimersByTimeAsync(0);
    expect(cancel).toHaveBeenCalledOnce();
    expect(response.body?.locked).toBe(false);
  });

  it("does not start transport for a pre-aborted caller signal", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetch = transportFor();
    expect(await createOllamaSemanticScorer({ fetch, dimensions: 2, signal: controller.signal })
      .score(leftText, rightText)).toEqual({ kind: "missing" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("cancels an in-flight request without waiting for an uncooperative transport", async () => {
    const controller = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(() => {}));
    const pending = createOllamaSemanticScorer({ fetch, dimensions: 2, signal: controller.signal })
      .score(leftText, rightText);
    controller.abort();
    expect(await pending).toEqual({ kind: "missing" });
    expect(fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true);
  });
});
