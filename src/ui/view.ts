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
  "text-read": "Text",
  "word-search": "Word search",
  summary: "Summary",
  "meaning-search": "Meaning search",
};

export function jobKindLabel(kind: string | undefined): string {
  if (kind === undefined || kind === "") return "Text";
  return Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind] : kind;
}

// Only `succeeded` is ever shown as done. An unknown status is shown as it is
// and never as done. Wording agreed with Iris on 2026-12-09: say what the
// result means for the student, not the job's state.
export function jobView(job: {
  kind?: string;
  status: string;
  message: string | null;
}): JobView {
  const kindLabel = jobKindLabel(job.kind);
  const message = job.message && job.message.trim() !== "" ? job.message : null;
  switch (job.status) {
    case "succeeded":
      return {
        kindLabel,
        label: isTextRead(job.kind) ? "Ready to search" : "Done",
        tone: "done",
        reason: message,
        canRetry: false,
      };
    case "pending":
      return { kindLabel, label: "Waiting", tone: "waiting", reason: null, canRetry: false };
    case "failed":
      return {
        kindLabel,
        label: "Couldn't read",
        tone: "problem",
        reason: message ?? "The file may be damaged.",
        canRetry: true,
      };
    case "unsupported":
      return {
        kindLabel,
        label: "No text found",
        tone: "problem",
        reason: message ?? "Images and scanned pages can't be read yet.",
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

function isTextRead(kind: string | undefined): boolean {
  return kind === undefined || kind === "" || kind === "text-read";
}

// ---- Inbox groups -----------------------------------------------------------

export type InboxGroup = "attention" | "reading" | "ready";

export const INBOX_GROUPS: ReadonlyArray<{ id: InboxGroup; label: string }> = [
  { id: "attention", label: "Couldn't read" },
  { id: "reading", label: "Still reading" },
  { id: "ready", label: "Ready to add" },
];

// A file with any failed or unreadable job goes under "Couldn't read". A file
// with a job still waiting is being read. Everything else is ready to add to a
// course.
export function inboxGroup(jobs: ReadonlyArray<{ status: string }>): InboxGroup {
  if (jobs.some((job) => job.status === "failed" || job.status === "unsupported")) {
    return "attention";
  }
  if (jobs.some((job) => job.status === "pending")) return "reading";
  return "ready";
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

// "Saved", and "Saved again" only when the same copy was saved again on a
// later day. "Saved again" is when the library last received these same
// bytes, not proof that the course site still says this.
export function savedDates(document: {
  firstSaved: string | null;
  lastConfirmed: string | null;
}): DateLine[] {
  const saved = dayLabel(document.firstSaved);
  const again = dayLabel(document.lastConfirmed);
  const lines: DateLine[] = [{ label: "Saved", value: saved }];
  if (again !== "Unknown" && again !== saved) {
    lines.push({ label: "Saved again", value: again });
  }
  return lines;
}

// ---- File names (issue 14) -------------------------------------------------

// A web address names the file by its last path segment when that looks like
// a file name ("syllabus.pdf"); otherwise by the address without "https://".
// A local place is already its file name.
export function placeName(place: { kind: string; label: string }): string {
  if (place.kind !== "web") return place.label;
  let url: URL;
  try {
    url = new URL(place.label);
  } catch {
    return place.label;
  }
  const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    // Keep the raw segment.
  }
  if (/\p{L}.*\.[\p{L}\p{N}]{1,8}$/u.test(decoded)) return decoded;
  return (url.host + url.pathname).replace(/\/+$/, "");
}

// The name a file is listed under: the title the student gave it, else the
// name of the first place it came from, else "Untitled file".
export function documentName(document: {
  documentTitle: string;
  places?: ReadonlyArray<{ kind: string; label: string }>;
}): string {
  const title = document.documentTitle.trim();
  if (title !== "") return title;
  const place = document.places?.[0];
  const name = place ? placeName(place).trim() : "";
  return name === "" ? "Untitled file" : name;
}

// ---- Word search (Step 7) ---------------------------------------------------

// The words the library's search matches: English letters and digits, lower
// case. Matches `searchStoredText` in the store.
export function searchWords(query: string): string[] {
  return query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export type SnippetPart = { text: string; match: boolean };

// A short piece of `text` around the first searched word, cut at spaces, with
// every searched word marked. Null when no word is in the text.
export function snippet(
  text: string,
  words: readonly string[],
  before = 60,
  after = 160,
): SnippetPart[] | null {
  const lower = text.toLowerCase();
  const positions = words
    .map((word) => lower.indexOf(word))
    .filter((index) => index >= 0);
  if (words.length === 0 || positions.length === 0) return null;
  const at = Math.min(...positions);
  let start = Math.max(0, at - before);
  let end = Math.min(text.length, at + after);
  if (start > 0) {
    const space = text.indexOf(" ", start);
    start = space >= 0 && space < at ? space + 1 : at;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    if (space > at) end = space;
  }
  let piece = text.slice(start, end).replace(/\s+/g, " ");
  if (end < text.length) piece = piece.replace(/[\s.,;:!?]+$/, "");
  piece = piece.trim();
  const pattern = new RegExp(
    `(${[...words].sort((a, b) => b.length - a.length).join("|")})`,
    "gi",
  );
  const parts: SnippetPart[] = [];
  if (start > 0) parts.push({ text: "…", match: false });
  for (const chunk of piece.split(pattern)) {
    if (chunk === "") continue;
    parts.push({ text: chunk, match: words.includes(chunk.toLowerCase()) });
  }
  if (end < text.length) parts.push({ text: "…", match: false });
  return parts;
}

// ---- New course ids (Step 4 findings) --------------------------------------

// An id for a course the student names. Letters and digits in any script are
// kept, lower-cased; everything else becomes "-". Never empty, never "." or
// "..", never holds a control character, and never one of `taken`.
export function newCourseId(title: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base =
    title
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "course";
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  return id;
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
