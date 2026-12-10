// Library page entry (plan Step 1). Mounts the app and the navigation between
// Import, Inbox, Courses, and Ask. Each screen is filled in by a later step.
// Courses (Step 7) has pages of its own under `#/courses/...`, and each page
// renders its own heading.
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createLibraryApi } from "./api.ts";
import { createImportMemory } from "./import-memory.ts";
import { createImportQueue } from "./import-queue.ts";
import { courseRoute, Courses } from "./screens/Course.tsx";
import { Import } from "./screens/Import.tsx";
import { Inbox } from "./screens/Inbox.tsx";

type ScreenId = "import" | "inbox" | "courses" | "ask";

const SCREENS: ReadonlyArray<{ id: ScreenId; label: string }> = [
  { id: "import", label: "Import" },
  { id: "inbox", label: "Inbox" },
  { id: "courses", label: "Courses" },
  { id: "ask", label: "Ask" },
];

const DEFAULT_SCREEN: ScreenId = "inbox";

// Same origin as the library, so paths need no host.
const api = createLibraryApi();

// One import queue for the page visit, so an import keeps going while the
// student is on another screen.
const importQueue = createImportQueue(api, createImportMemory());

// Closing the page mid-import would drop the files not sent yet; ask first.
window.addEventListener("beforeunload", (event) => {
  if (importQueue.getSnapshot().running) event.preventDefault();
});

// `#/courses/...` opens Courses. An unknown or empty hash opens the inbox.
function screenFromHash(hash: string): ScreenId {
  const first = hash.replace(/^#\/?/, "").split("/")[0];
  return SCREENS.find((screen) => screen.id === first)?.id ?? DEFAULT_SCREEN;
}

function App() {
  const [hash, setHash] = useState(() => window.location.hash);
  const screen = screenFromHash(hash);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  // True once the student has moved to another page, so headings take focus
  // from then on but not on first load.
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    const onHash = () => {
      setHash(window.location.hash);
      setMoved(true);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    // Move focus to the new screen's heading so keyboard and screen reader
    // users land on it, but not on first load.
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus();
  }, [screen]);

  const label = SCREENS.find((entry) => entry.id === screen)?.label ?? "";

  return (
    <div className="shell">
      <header className="shell-header">
        <p className="shell-name">Course Copilot</p>
        <nav aria-label="Library">
          <ul className="shell-nav">
            {SCREENS.map((entry) => (
              <li key={entry.id}>
                <a
                  href={`#/${entry.id}`}
                  aria-current={entry.id === screen ? "page" : undefined}
                  data-testid={`nav-${entry.id}-link`}
                >
                  {entry.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main
        className={screen === "courses" ? "shell-main course" : "shell-main"}
        data-testid={`${screen}-screen-region`}
      >
        {screen === "courses" ? null : (
          <h1 ref={heading} tabIndex={-1}>
            {label}
          </h1>
        )}
        {screen === "courses" ? (
          <Courses api={api} route={courseRoute(hash)} focusHeading={moved} />
        ) : screen === "inbox" ? (
          <Inbox api={api} />
        ) : screen === "import" ? (
          <Import api={api} queue={importQueue} />
        ) : (
          <p className="shell-empty">This screen is not built yet.</p>
        )}
      </main>
    </div>
  );
}

const mount = document.getElementById("root");
if (mount) {
  createRoot(mount).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
