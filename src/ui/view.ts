// Pure display rules for the library page (plan Step 3). No React, no fetch:
// screens call these so every screen words jobs, dates, originals, and tags
// the same way. Screen rules are in `frontend-components.md`.
import { detectFormat } from "../library/extraction/detect.ts";

// ---- Jobs (screen rule 2, US-23) -------------------------------------------

export type JobTone = "done" | "waiting" | "problem";

export type JobView = {
  kindLabel: string;
  label: string;
  tone: JobTone;
  // The library's own words: why it failed, or what a successful read left out.
  reason: string | null;
  canRetry: boolean;
};

const KIND_LABELS: Readonly<Record<string, string>> = {
  "text-read": "Text read",
  "word-search": "Word search",
  summary: "Summary",
  "meaning-search": "Meaning search",
};

export function jobKindLabel(kind: string | undefined): string {
  if (kind === undefined || kind === "") return "Text read";
  return Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind] : kind;
}

// Only `succeeded` is ever shown as done. An unknown status is shown as it is
// and never as done.
export function jobView(job: {
  kind?: string;
  status: string;
  message: string | null;
}): JobView {
  const kindLabel = jobKindLabel(job.kind);
  const message = job.message && job.message.trim() !== "" ? job.message : null;
  switch (job.status) {
    case "succeeded":
      return { kindLabel, label: "Done", tone: "done", reason: message, canRetry: false };
    case "pending":
      return { kindLabel, label: "Waiting", tone: "waiting", reason: null, canRetry: false };
    case "failed":
      return {
        kindLabel,
        label: "Failed",
        tone: "problem",
        reason: message ?? "The library did not say why.",
        canRetry: true,
      };
    case "unsupported":
      return {
        kindLabel,
        label: "Can't read this file",
        tone: "problem",
        reason: message ?? "The library cannot read this file type yet.",
        canRetry: true,
      };
    default:
      return {
        kindLabel,
        label: `Unknown status: ${job.status || "none"}`,
        tone: "problem",
        reason: message,
        canRetry: false,
      };
  }
}

// ---- Dates (screen rule 3, US-12) ------------------------------------------

const DAY = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

const DAY_FORMAT = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

// The library stores days as `YYYY-MM-DD`. Anything missing or unreadable is
// "Unknown", never a guessed date.
export function dayLabel(value: string | null | undefined): string {
  const match = value ? DAY.exec(value) : null;
  if (!match) return "Unknown";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return "Unknown";
  }
  return DAY_FORMAT.format(date);
}

export type DateLine = { label: string; value: string };

// Two labelled dates, always both. "Last confirmed" is when the library last
// saw these same bytes, not proof that the course site still says this.
export function savedDates(document: {
  firstSaved: string | null;
  lastConfirmed: string | null;
}): [DateLine, DateLine] {
  return [
    { label: "First saved", value: dayLabel(document.firstSaved) },
    { label: "Last confirmed", value: dayLabel(document.lastConfirmed) },
  ];
}

// ---- Originals (screen rule 8, Question 8, US-07) --------------------------

export type OriginalView =
  | { kind: "pdf" }
  | { kind: "html" }
  | { kind: "text" }
  | { kind: "download"; reason: string };

// Uses the library's own detector, so the page shows a file the way the
// library read it. Never throws.
export function originalView(bytes: Uint8Array): OriginalView {
  try {
    const detection = detectFormat(bytes);
    if (detection.format === "unsupported") {
      return {
        kind: "download",
        reason: `This is a ${detection.kind}. Download it to open it.`,
      };
    }
    return { kind: detection.format };
  } catch {
    return { kind: "download", reason: "The page cannot show this file. Download it to open it." };
  }
}

// ---- Tags (US-10) ----------------------------------------------------------

// Tags are typed as one comma-separated line. Spaces around a tag are
// dropped, inner runs of spaces become one, empty tags are dropped, and a
// repeated tag is kept once. A tag cannot contain a comma.
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = part.trim().replace(/\s+/g, " ");
    if (tag !== "" && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
    }
  }
  return tags;
}

export function formatTags(tags: readonly string[]): string {
  return tags.join(", ");
}
