import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type LibraryStore } from "../../src/library/store.ts";

export function tempStore(): { store: LibraryStore; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), "course-copilot-"));
  const store = openStore(dir);
  return {
    store,
    cleanup() {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
