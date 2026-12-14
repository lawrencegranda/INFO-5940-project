// Import memory (plan Step 6, Question 4 = A). A browser page cannot read a
// file's path, so the page remembers each file the student picks by its file
// handle, with a random `importIdentity`, in this browser's IndexedDB. Picking
// the same file again reuses its identity, so changed bytes become a new
// version of that file (business rule 8). A dropped file, or a file from a
// plain file input, has no handle and always gets a new identity.

// The part of a File System Access handle the memory needs. Chrome's
// `FileSystemFileHandle` has these; tests pass small fakes.
export type PickedHandle = {
  readonly name: string;
  getFile(): Promise<File>;
  isSameEntry(other: PickedHandle): Promise<boolean>;
};

export type RememberedFile = { importIdentity: string; handle: PickedHandle };

// Where remembered files are kept. IndexedDB on the page; a plain array in
// tests and when IndexedDB is not available (a private window, for example).
export type HandleStore = {
  all(): Promise<RememberedFile[]>;
  add(record: RememberedFile): Promise<void>;
};

export type Identity = {
  importIdentity: string;
  // True when this file was picked before. Its bytes may already be filed in
  // a course, so the page has to ask where the document is after a save.
  remembered: boolean;
};

export type ImportMemory = {
  // The remembered identity for this file, or a new one that is remembered
  // from now on.
  identityFor(handle: PickedHandle): Promise<Identity>;
};

export function newImportIdentity(): string {
  return crypto.randomUUID();
}

export function createImportMemory(store: HandleStore = indexedDbStore()): ImportMemory {
  // Picks are handled one file at a time, so two picks of the same new file
  // cannot both miss and get two identities.
  let queue: Promise<unknown> = Promise.resolve();
  return {
    identityFor(handle) {
      const next = queue.then(async () => {
        for (const record of await store.all()) {
          if (await sameFile(record.handle, handle)) {
            return { importIdentity: record.importIdentity, remembered: true };
          }
        }
        const importIdentity = newImportIdentity();
        await store.add({ importIdentity, handle });
        return { importIdentity, remembered: false };
      });
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

async function sameFile(remembered: PickedHandle, picked: PickedHandle): Promise<boolean> {
  try {
    return await remembered.isSameEntry(picked);
  } catch {
    // A handle the browser can no longer compare is treated as another file.
    return false;
  }
}

export function memoryStore(initial: RememberedFile[] = []): HandleStore {
  const records = [...initial];
  return {
    async all() {
      return [...records];
    },
    async add(record) {
      records.push(record);
    },
  };
}

const DB_NAME = "course-copilot-import";
const STORE = "files";

// File handles can be stored in IndexedDB as they are. If the database cannot
// be opened, the page still imports: it remembers files until the page closes.
export function indexedDbStore(): HandleStore {
  const fallback = memoryStore();
  let opened: Promise<IDBDatabase | null> | null = null;
  const open = () =>
    (opened ??= new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(STORE, { keyPath: "importIdentity" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));

  function run<T>(
    database: IDBDatabase,
    mode: IDBTransactionMode,
    act: (store: IDBObjectStore) => IDBRequest,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = act(transaction.objectStore(STORE));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  }

  return {
    async all() {
      const database = await open();
      if (!database) return fallback.all();
      try {
        const stored = await run<RememberedFile[]>(database, "readonly", (store) =>
          store.getAll(),
        );
        return [...stored, ...(await fallback.all())];
      } catch {
        return fallback.all();
      }
    },
    async add(record) {
      const database = await open();
      if (database) {
        try {
          await run(database, "readwrite", (store) => store.put(record));
          return;
        } catch {
          // Fall through and remember it for this page only.
        }
      }
      await fallback.add(record);
    },
  };
}
