import type { SemanticScore } from "../domain.ts";
import type { SemanticScorer } from "../jobs.ts";

export const INPUT_PREFIX = "clustering: ";
export const MAX_EMBEDDING_DIMENSIONS = 4096;
export const SEMANTIC_DEFAULTS = Object.freeze({
  baseUrl: "http://127.0.0.1:11434",
  model: "nomic-embed-text:latest",
  dimensions: 768,
  timeoutMs: 60_000,
  maxRequestBytes: 256 * 1024,
  maxResponseBytes: 1024 * 1024,
});

export type OllamaSemanticScorerOptions = {
  baseUrl?: string;
  // Compatible Nomic model/tag; the response must identify the configured model.
  model?: string;
  // Expected response length, not an API request to reduce vector dimensions.
  dimensions?: number;
  timeoutMs?: number;
  maxRequestBytes?: number;
  maxResponseBytes?: number;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
};

const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Raw cosine in [-1, 1], or null when vectors cannot support a score. */
export function cosineSimilarity(left: readonly number[], right: readonly number[]): number | null {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0 ||
      left.length !== right.length || left.length > MAX_EMBEDDING_DIMENSIONS) return null;
  let maxLeft = 0;
  let maxRight = 0;
  for (let i = 0; i < left.length; i += 1) {
    if (typeof left[i] !== "number" || !Number.isFinite(left[i]) ||
        typeof right[i] !== "number" || !Number.isFinite(right[i])) return null;
    maxLeft = Math.max(maxLeft, Math.abs(left[i]));
    maxRight = Math.max(maxRight, Math.abs(right[i]));
  }
  if (maxLeft === 0 || maxRight === 0) return null;
  // Independent scaling avoids overflow/underflow in squared norms for finite
  // vectors near the ends of the numeric range. Each scaled norm is >= 1.
  let squaresLeft = 0;
  let squaresRight = 0;
  for (let i = 0; i < left.length; i += 1) {
    squaresLeft += (left[i] / maxLeft) ** 2;
    squaresRight += (right[i] / maxRight) ** 2;
  }
  const normLeft = Math.sqrt(squaresLeft);
  const normRight = Math.sqrt(squaresRight);
  let sum = 0;
  let compensation = 0;
  for (let i = 0; i < left.length; i += 1) {
    const product = (left[i] / maxLeft / normLeft) * (right[i] / maxRight / normRight);
    const adjusted = product - compensation;
    const next = sum + adjusted;
    compensation = (next - sum) - adjusted;
    sum = next;
  }
  // Only floating-point roundoff is clamped; the scale is not remapped to [0, 1].
  return Number.isFinite(sum) ? Math.max(-1, Math.min(1, sum)) : null;
}

class InvalidEmbeddings extends Error {}

function endpoint(baseUrl: string): string {
  const url = new URL(baseUrl);
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Invalid local endpoint");
  }
  return new URL("/api/embed", url).href;
}

async function readBody(response: Response, maxBytes: number, signal: AbortSignal): Promise<string> {
  if (signal.aborted) {
    void response.body?.cancel().catch(() => {});
    throw new Error("Aborted");
  }
  if (!response.body) throw new InvalidEmbeddings();
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    if (Number(response.headers.get("content-length")) > maxBytes) throw new InvalidEmbeddings();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new InvalidEmbeddings();
      size += value.byteLength;
      if (size > maxBytes) throw new InvalidEmbeddings();
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { throw new InvalidEmbeddings(); }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

/** One local pair request. Callers select same-course texts; this port has no store. */
export function createOllamaSemanticScorer(options: OllamaSemanticScorerOptions = {}): SemanticScorer {
  return {
    async score(left: string, right: string): Promise<SemanticScore> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let controller: AbortController | undefined;
      let cancel: (() => void) | undefined;
      let externalSignal: AbortSignal | undefined;
      try {
        const config = { ...SEMANTIC_DEFAULTS, ...options };
        let url: string;
        try {
          url = endpoint(config.baseUrl);
          if (typeof config.model !== "string" || !config.model.trim() ||
              !positive(config.dimensions) || config.dimensions > MAX_EMBEDDING_DIMENSIONS ||
              !positive(config.timeoutMs) || config.timeoutMs > 2_147_483_647 ||
              !positive(config.maxRequestBytes) || !positive(config.maxResponseBytes) ||
              (config.signal !== undefined && !(config.signal instanceof AbortSignal))) {
            throw new Error("Invalid configuration");
          }
        } catch { return { kind: "missing" }; }
        if (typeof left !== "string" || typeof right !== "string" || !left.trim() || !right.trim()) {
          return { kind: "unconfident" };
        }
        const body = JSON.stringify({
          model: config.model,
          input: [INPUT_PREFIX + left, INPUT_PREFIX + right],
          // A context-window error must never turn a partial document into a usable score.
          truncate: false,
        });
        if (Buffer.byteLength(body, "utf8") > config.maxRequestBytes) return { kind: "unconfident" };

        controller = new AbortController();
        externalSignal = options.signal;
        cancel = () => controller!.abort();
        externalSignal?.addEventListener("abort", cancel, { once: true });
        if (externalSignal?.aborted) controller.abort();
        const signal = controller.signal;
        const aborted = new Promise<never>((_, reject) => {
          if (signal.aborted) reject(new Error("Aborted"));
          else signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
        });
        timer = setTimeout(cancel, config.timeoutMs);
        const operation = async (): Promise<SemanticScore> => {
          if (signal.aborted) throw new Error("Aborted");
          const response = await (options.fetch ?? globalThis.fetch)(url, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body, signal, redirect: "error",
          });
          if (signal.aborted) {
            void response.body?.cancel().catch(() => {});
            throw new Error("Aborted");
          }
          if (response.redirected || !response.ok) {
            void response.body?.cancel().catch(() => {});
            return { kind: "missing" };
          }
          const text = await readBody(response, config.maxResponseBytes, signal);
          let data: unknown;
          try { data = JSON.parse(text); }
          catch { throw new InvalidEmbeddings(); }
          if (!record(data) || data.model !== config.model || !Array.isArray(data.embeddings) ||
              data.embeddings.length !== 2) throw new InvalidEmbeddings();
          const [a, b] = data.embeddings;
          if (!Array.isArray(a) || !Array.isArray(b) ||
              a.length !== config.dimensions || b.length !== config.dimensions) throw new InvalidEmbeddings();
          const value = cosineSimilarity(a, b);
          return value === null ? { kind: "unconfident" } : { kind: "score", value };
        };
        return await Promise.race([operation(), aborted]);
      } catch (error) {
        return error instanceof InvalidEmbeddings ? { kind: "unconfident" } : { kind: "missing" };
      } finally {
        clearTimeout(timer);
        try { externalSignal && cancel && externalSignal.removeEventListener("abort", cancel); }
        catch { /* Cleanup must not turn a safe score fallback into a rejection. */ }
        controller?.abort();
      }
    },
  };
}
