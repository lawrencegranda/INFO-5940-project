import type { Course } from "./domain.ts";
import { visibleInCourse } from "./rules.ts";
import type { LibraryStore, StoredDocument, StoredVersion } from "./store.ts";

export type CourseRead<T> = { found: true; value: T } | { found: false };

export type CourseGate = {
  listCourses(): Course[];
  listInbox(): StoredDocument[];
  // A course the library does not have is not found. A course with no files
  // is an empty list.
  listCourseDocuments(courseId: string): CourseRead<StoredDocument[]>;
  readDocument(
    courseId: string,
    documentId: string,
  ): CourseRead<StoredDocument>;
  readHistory(
    courseId: string,
    documentId: string,
  ): CourseRead<StoredVersion[]>;
  readOriginal(
    courseId: string,
    documentId: string,
    versionId: string,
  ): CourseRead<Uint8Array>;
  search(
    courseId: string,
    query: string,
  ): Array<{ documentId: string; text: string }>;
};

export function createCourseGate(store: LibraryStore): CourseGate {
  return {
    listCourses() {
      return store.listCourses();
    },
    listInbox() {
      return store.listInbox();
    },
    listCourseDocuments(courseId) {
      if (!store.listCourses().some((course) => course.id === courseId)) {
        return { found: false };
      }
      return {
        found: true,
        value: store
          .listCourseDocuments(courseId)
          .filter((document) => visibleInCourse(document.courseId, courseId)),
      };
    },
    readDocument(courseId, documentId) {
      return scoped(store, courseId, documentId, (document) => document);
    },
    readHistory(courseId, documentId) {
      return scoped(store, courseId, documentId, () =>
        store.listVersions(documentId),
      );
    },
    readOriginal(courseId, documentId, versionId) {
      return scoped(store, courseId, documentId, () => {
        const versions = store.listVersions(documentId);
        if (!versions.some((version) => version.id === versionId)) {
          return null;
        }
        return store.openBytes(versionId);
      });
    },
    search(courseId, query) {
      return store.searchStoredText(courseId, query);
    },
  };
}

function scoped<T>(
  store: LibraryStore,
  courseId: string,
  documentId: string,
  read: (document: StoredDocument) => T | null,
): CourseRead<T> {
  const document = store.getDocument(documentId);
  if (!document || !visibleInCourse(document.courseId, courseId)) {
    return { found: false };
  }
  const value = read(document);
  if (value === null) {
    return { found: false };
  }
  return { found: true, value };
}
