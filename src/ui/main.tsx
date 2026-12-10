// Library page entry (plan Step 1). Makes the route client and the import
// queue, and mounts the shared frame (App.tsx), which holds Import, Inbox,
// Courses, and Ask.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createLibraryApi } from "./api.ts";
import { App } from "./App.tsx";
import { createImportMemory } from "./import-memory.ts";
import { createImportQueue } from "./import-queue.ts";

// Same origin as the library, so paths need no host.
const api = createLibraryApi();

// One import queue for the page visit, so an import keeps going while the
// student is on another screen.
const importQueue = createImportQueue(api, createImportMemory());

// Closing the page mid-import would drop the files not sent yet; ask first.
window.addEventListener("beforeunload", (event) => {
  if (importQueue.getSnapshot().running) event.preventDefault();
});

const mount = document.getElementById("root");
if (mount) {
  createRoot(mount).render(
    <StrictMode>
      <App api={api} queue={importQueue} />
    </StrictMode>,
  );
}
