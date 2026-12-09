import type {
  PassageDraft,
  SemanticScore,
  TextReadStatus,
  Thresholds,
} from "./domain.ts";
import { UNMEASURED_THRESHOLDS } from "./domain.ts";
import { decideSameDocument, literalOverlap, recordAttempt } from "./rules.ts";
import type { LibraryStore } from "./store.ts";

export type ExtractionDraft = {
  status: TextReadStatus;
  text: string;
  reason: string | null;
  passages?: PassageDraft[];
};

export type TextExtractor = {
  read(bytes: Uint8Array): Promise<ExtractionDraft>;
};

export type SemanticScorer = {
  score(left: string, right: string): Promise<SemanticScore>;
};

export const extractionNotConnected: TextExtractor = {
  async read() {
    return {
      status: "failed",
      text: "",
      reason: "Text extraction is not connected yet.",
    };
  },
};

export const semanticScoreMissing: SemanticScorer = {
  async score() {
    return { kind: "missing" };
  },
};

// Called once after a read ends `succeeded` (Step 9b). It cannot change the
// job: the text read did succeed and search still works (rule 8).
export type AfterRead = (documentId: string, versionId: string) => Promise<unknown>;

const nothingAfterRead: AfterRead = async () => {};

export type JobRunner = {
  schedule(jobId: string): Promise<void>;
  retry(jobId: string): Promise<void>;
};

export function createJobRunner(
  store: LibraryStore,
  extractor: TextExtractor,
  scorer: SemanticScorer = semanticScoreMissing,
  thresholds: Thresholds = UNMEASURED_THRESHOLDS,
  afterRead: AfterRead = nothingAfterRead,
): JobRunner {
  return {
    schedule(jobId) {
      return runJob(store, extractor, scorer, thresholds, afterRead, jobId);
    },
    async retry(jobId) {
      store.resetJob(jobId);
      await runJob(store, extractor, scorer, thresholds, afterRead, jobId);
    },
  };
}

async function runJob(
  store: LibraryStore,
  extractor: TextExtractor,
  scorer: SemanticScorer,
  thresholds: Thresholds,
  afterRead: AfterRead,
  jobId: string,
): Promise<void> {
  const job = store.getJob(jobId);
  if (!job || job.status === "succeeded") {
    return;
  }
  let attempts = job.attempts;
  let status = job.status;
  let message: string | null = job.message;
  let sawUnsupported = false;
  while (status === "pending" && attempts < 2) {
    let draft: ExtractionDraft;
    try {
      const bytes = store.openBytes(job.versionId);
      draft = bytes
        ? await extractor.read(bytes)
        : {
            status: "failed",
            text: "",
            reason: "The original file is missing.",
          };
    } catch (error) {
      draft = {
        status: "failed",
        text: "",
        reason:
          error instanceof Error ? error.message : "Text extraction failed.",
      };
    }
    const outcome = recordAttempt(attempts, draft.status === "success");
    attempts = outcome.attempts;
    if (draft.status === "unsupported") {
      sawUnsupported = true;
    }
    if (draft.status === "success") {
      status = "succeeded";
      // A success can still name omissions, such as a page without text.
      message = draft.reason ? draft.reason : null;
    } else if (outcome.status === "pending") {
      status = "pending";
      message = draft.reason;
    } else {
      status = sawUnsupported ? "unsupported" : "failed";
      message = draft.reason;
    }
    store.recordExtraction(
      job.versionId,
      draft,
      new Date().toISOString().slice(0, 10),
    );
    store.updateJob(jobId, attempts, status, message);
    if (draft.status === "success") {
      await compareWithinCourse(store, scorer, thresholds, job.documentId);
      try {
        await afterRead(job.documentId, job.versionId);
      } catch (error) {
        console.error("Building course facts failed:", error);
      }
    }
  }
}

async function compareWithinCourse(
  store: LibraryStore,
  scorer: SemanticScorer,
  thresholds: Thresholds,
  documentId: string,
): Promise<void> {
  const document = store.getDocument(documentId);
  const ownText = store.searchableText(documentId);
  if (
    !document?.courseId ||
    !ownText ||
    thresholds.literal === null ||
    thresholds.semantic === null
  ) {
    return;
  }
  const others = store.comparableTexts(document.courseId, documentId);
  for (const other of others) {
    const decision = decideSameDocument({
      sameCourse: true,
      overlap: literalOverlap(ownText, other.text),
      semantic: await scorer.score(ownText, other.text),
      thresholds,
    });
    if (decision.kind === "merge") {
      store.mergeInto(
        other.documentId,
        documentId,
        "This file matches an older saved file. The newer copy is current, and the older copy is still here.",
      );
      return;
    }
    if (decision.kind === "flag") {
      store.flagPair(
        document.courseId,
        documentId,
        "These files share many words, and there is no usable similarity score. They were not combined.",
      );
    }
  }
}
