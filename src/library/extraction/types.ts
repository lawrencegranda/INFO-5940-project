import type { PassageDraft, TextReadStatus } from "../domain.ts";

// The formats a reader exists for. Anything else is unsupported (rule 24).
export type ReadableFormat = "pdf" | "html" | "text" | "docx" | "pptx" | "xlsx";

export type Detection =
  | { format: ReadableFormat }
  | { format: "unsupported"; kind: string };

// Something in the source that was not turned into a passage. Omissions are
// named in the read's reason; they are never filled in with generated text.
export type Omission =
  | { kind: "page-without-text"; page: number }
  | { kind: "unreadable-bytes"; count: number }
  | { kind: "embedded-file"; reference: string };

// What one reader returns. Passages reuse PassageDraft from domain.ts.
// A success may carry omissions (rule 23). A partial read keeps the passages
// read before it stopped. Failed and unsupported reads have no passages.
export type ReaderResult = {
  status: TextReadStatus;
  passages: PassageDraft[];
  omissions: Omission[];
  reason: string | null;
};

export type Reader = (bytes: Uint8Array) => Promise<ReaderResult>;
