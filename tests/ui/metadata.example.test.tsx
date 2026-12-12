// @vitest-environment happy-dom
// Step 8: a saved file's details (screen rules 4 and 20). Filing an inbox
// file into a course, moving a file back to the inbox, a new course, and the
// Edit / Cancel control. The 409 case runs through the saved file page in
// course.example.test.tsx.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiResult, Course, DocumentJob, MetadataSaved, StoredDocument } from "../../src/ui/api.ts";
import { DocumentDetails, type MetadataApi } from "../../src/ui/screens/Metadata.tsx";

const INFO: Course = { id: "info-5940", title: "INFO 5940 Applied Generative AI" };
const HIST: Course = { id: "hist-2000", title: "HIST 2000 Modern Europe" };

const job: DocumentJob = { id: "job-1", kind: "text-read", status: "succeeded", message: null, attempts: 1 };

function doc(overrides: Partial<StoredDocument> = {}): StoredDocument {
  return {
    id: "doc-1",
    courseId: INFO.id,
    title: INFO.title,
    documentTitle: "Syllabus",
    folder: "",
    tags: [],
    authorityNote: "",
    revision: 3,
    currentVersionId: "v1",
    firstSaved: "2026-09-01",
    lastConfirmed: null,
    notices: [],
    places: [{ kind: "local", label: "syllabus.pdf" }],
    jobs: [job],
    ...overrides,
  };
}

function saved(document: StoredDocument, course: Course | null): Promise<ApiResult<MetadataSaved>> {
  return Promise.resolve({
    kind: "ok",
    value: {
      documentId: document.id,
      revision: document.revision + 1,
      courseId: course?.id ?? null,
      title: document.documentTitle,
      folder: "",
      tags: [],
      authorityNote: "",
    },
  });
}

function show(document: StoredDocument, editMetadata: MetadataApi["editMetadata"]) {
  const onSaved = vi.fn(() => Promise.resolve());
  const onMoved = vi.fn();
  render(
    <DocumentDetails
      api={{ editMetadata }}
      document={document}
      courses={[INFO, HIST]}
      onSaved={onSaved}
      onMoved={onMoved}
    />,
  );
  return { onSaved, onMoved };
}

const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });

afterEach(cleanup);

describe("details (Step 8)", () => {
  it("opens and closes with the same control (rule 20)", () => {
    show(doc({ folder: "Week 1", tags: ["exam", "midterm review"], authorityNote: "From the instructor" }), vi.fn());
    expect(screen.getByTestId("details-course-text").textContent).toBe(INFO.title);
    expect(screen.getByTestId("details-folder-text").textContent).toBe("Week 1");
    expect(screen.getByTestId("details-tags-text").textContent).toBe("exam, midterm review");
    expect(screen.getByTestId("details-note-text").textContent).toBe("From the instructor");
    const toggle = screen.getByTestId("details-edit-button");
    expect(toggle.textContent).toBe("Edit");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe("Cancel");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect((screen.getByTestId("details-tags-input") as HTMLInputElement).value).toBe("exam, midterm review");
    fireEvent.click(toggle);
    expect(screen.queryByTestId("details-form")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("files an inbox file into a course, sending every field with the revision (rule 4)", async () => {
    const inboxFile = doc({ courseId: null, title: null as unknown as string, documentTitle: "" });
    const editMetadata = vi.fn((_id: string, _metadata: unknown) => saved(inboxFile, HIST));
    const { onMoved } = show(inboxFile, editMetadata);
    expect(screen.getByTestId("details-course-text").textContent).toBe("Inbox");
    fireEvent.click(screen.getByTestId("details-edit-button"));
    type("details-course-select", HIST.id);
    type("details-title-input", "  Essay prompt ");
    type("details-folder-input", "Final essay");
    type("details-tags-input", "essay, , essay, due soon");
    fireEvent.click(screen.getByTestId("details-save-button"));
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith(HIST));
    expect(editMetadata).toHaveBeenCalledWith("doc-1", {
      title: "Essay prompt",
      folder: "Final essay",
      tags: ["essay", "due soon"],
      authorityNote: "",
      course: HIST,
      expectedRevision: 3,
    });
  });

  it("clears the folder when a file moves back to the inbox", async () => {
    const filed = doc({ folder: "Week 2", tags: ["slides"] });
    const editMetadata = vi.fn((_id: string, _metadata: unknown) => saved(filed, null));
    const { onMoved } = show(filed, editMetadata);
    fireEvent.click(screen.getByTestId("details-edit-button"));
    type("details-course-select", "__inbox__");
    const folder = screen.getByTestId("details-folder-input") as HTMLInputElement;
    expect(folder.disabled).toBe(true);
    expect(folder.value).toBe("");
    expect(screen.getByTestId("details-folder-hint-text").textContent).toBe("Files in the inbox have no folder.");
    fireEvent.click(screen.getByTestId("details-save-button"));
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith(null));
    expect(editMetadata.mock.calls[0][1]).toMatchObject({ course: null, folder: "", tags: ["slides"] });
  });

  it("asks for a new course's name, then makes its id from the name", async () => {
    const editMetadata = vi.fn((_id: string, _metadata: unknown) =>
      saved(doc(), { id: "hci-5300", title: "HCI 5300" }),
    );
    const { onMoved } = show(doc(), editMetadata);
    fireEvent.click(screen.getByTestId("details-edit-button"));
    type("details-course-select", "__new__");
    fireEvent.click(screen.getByTestId("details-save-button"));
    const name = screen.getByTestId("details-new-course-input");
    expect(screen.getByTestId("details-new-course-error-text").textContent).toBe("Name the new course.");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(name);
    expect(editMetadata).not.toHaveBeenCalled();

    type("details-new-course-input", "HCI 5300");
    expect(screen.queryByTestId("details-new-course-error-text")).toBeNull();
    fireEvent.click(screen.getByTestId("details-save-button"));
    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    expect(editMetadata.mock.calls[0][1]).toMatchObject({ course: { id: "hci-5300", title: "HCI 5300" } });
  });

  it("keeps the form and the typed values when the library can't save", async () => {
    const editMetadata = vi.fn(() =>
      Promise.resolve<ApiResult<MetadataSaved>>({ kind: "error", message: "The library is not answering." }),
    );
    const { onSaved, onMoved } = show(doc(), editMetadata);
    fireEvent.click(screen.getByTestId("details-edit-button"));
    type("details-note-input", "From the TA");
    fireEvent.click(screen.getByTestId("details-save-button"));
    expect((await screen.findByTestId("details-problem-text")).textContent).toBe(
      "Your changes weren't saved. The library is not answering.",
    );
    expect((screen.getByTestId("details-note-input") as HTMLInputElement).value).toBe("From the TA");
    expect(onSaved).not.toHaveBeenCalled();
    expect(onMoved).not.toHaveBeenCalled();
  });
});
