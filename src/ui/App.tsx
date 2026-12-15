// The library page's shared frame (screen rule 14, plan Step 7): a dark
// navigation panel with the four screens, the student's courses, and the
// theme switch; a light main area; and, on some pages, a tinted side panel.
// Import and Inbox sit in the frame unchanged. Courses has pages of its own
// under `#/courses/...`, and each page renders its own heading. Ask is under
// `#/ask/...`; its per-selection state is held here, above every screen,
// so a waiting question keeps going while the student is elsewhere (rule 6).
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Course, LibraryApi } from "./api.ts";
import { AskIcon, CoursesIcon, ImportIcon, InboxIcon, ThemeIcon } from "./icons.tsx";
import type { ImportQueue } from "./import-queue.ts";
import { Ask, useAsk } from "./screens/Ask.tsx";
import { courseRoute, Courses } from "./screens/Course.tsx";
import { courseHref, Page } from "./screens/Document.tsx";
import { Import, type PickFiles } from "./screens/Import.tsx";
import { Inbox } from "./screens/Inbox.tsx";
import { applyTheme, readTheme, THEME_CHOICES, themeLabel, type ThemeChoice } from "./theme.ts";
import { courseColours } from "./course-colours.ts";
import { courseShortName } from "./view.ts";

export type ScreenId = "import" | "inbox" | "courses" | "ask";

const SCREENS: ReadonlyArray<{ id: ScreenId; label: string; icon: () => ReactNode }> = [
  { id: "import", label: "Import", icon: ImportIcon },
  { id: "inbox", label: "Inbox", icon: InboxIcon },
  { id: "courses", label: "Courses", icon: CoursesIcon },
  { id: "ask", label: "Ask", icon: AskIcon },
];

const DEFAULT_SCREEN: ScreenId = "inbox";

// `#/courses/...` opens Courses. An unknown or empty hash opens the inbox.
export function screenFromHash(hash: string): ScreenId {
  const first = hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  return SCREENS.find((screen) => screen.id === first)?.id ?? DEFAULT_SCREEN;
}

export function App(props: {
  api: LibraryApi;
  queue: ImportQueue;
  pickFiles?: PickFiles | null;
  pollMs?: number;
  today?: string;
  // Ask's example typing speed; tests pass 0 to show each example whole.
  askTypingMs?: number;
}) {
  const { api } = props;
  const [hash, setHash] = useState(() => window.location.hash);
  const screen = screenFromHash(hash);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  // True once the student has moved to another page, so headings take focus
  // from then on but not on first load.
  const [moved, setMoved] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const courseListRevision = useRef(0);
  const publishCourses = useCallback((next: Course[]) => {
    courseListRevision.current++;
    setCourses(next);
  }, []);
  const ask = useAsk(api);

  useEffect(() => {
    let previousHash = window.location.hash;
    const onHash = () => {
      const next = window.location.hash;
      const scopeChange = screenFromHash(previousHash) === "ask" && screenFromHash(next) === "ask";
      previousHash = next;
      setHash(next);
      // A picker change is not a new page: keep the checkbox focus and scroll.
      if (!scopeChange) {
        setMoved(true);
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Refresh after navigation too. A response started before an Inbox or
  // Courses update must not overwrite the newer list.
  useEffect(() => {
    let live = true;
    const revision = courseListRevision.current;
    void api.listCourses().then((result) => {
      if (live && result.kind === "ok" && revision === courseListRevision.current) setCourses(result.value);
    });
    return () => {
      live = false;
    };
  }, [api, hash]);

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
  const route = screen === "courses" ? courseRoute(hash) : null;
  const courseId = route && route.kind !== "home" ? route.courseId : null;

  let content: ReactNode;
  if (screen === "ask") {
    content = <Ask api={api} ask={ask} hash={hash} focusHeading={moved} today={props.today} typingMs={props.askTypingMs} />;
  } else if (screen === "courses" && route) {
    content = (
      <Courses
        api={api}
        route={route}
        focusHeading={moved}
        pollMs={props.pollMs}
        today={props.today}
        onCoursesChanged={publishCourses}
      />
    );
  } else {
    content = (
      <Page testId={`${screen}-screen-region`} wide>
        <h1 ref={heading} className="page-title screen-title" tabIndex={-1}>
          {label}
        </h1>
        {screen === "inbox" ? (
          <Inbox api={api} pollMs={props.pollMs} onCoursesChanged={publishCourses} />
        ) : (
          <Import api={api} queue={props.queue} pickFiles={props.pickFiles} />
        )}
      </Page>
    );
  }

  return (
    <div className="app">
      <NavPanel screen={screen} route={route} courseId={courseId} courses={courses} />
      {content}
    </div>
  );
}

function NavPanel(props: {
  screen: ScreenId;
  route: ReturnType<typeof courseRoute> | null;
  courseId: string | null;
  courses: readonly Course[];
}) {
  const [theme, setTheme] = useState<ThemeChoice>(() => readTheme());
  const [themeOpen, setThemeOpen] = useState(false);
  const colours = useMemo(
    () => courseColours(props.courses.map((course) => course.id)),
    [props.courses],
  );

  function choose(choice: ThemeChoice) {
    applyTheme(choice);
    setTheme(choice);
  }

  return (
    <nav className={themeOpen ? "nav theme-open" : "nav"} aria-label="Library">
      <p className="nav-name">Course Copilot</p>
      {/* Phones only: the theme switch sits behind this button (rule 15). */}
      <button
        type="button"
        className="theme-toggle"
        aria-expanded={themeOpen}
        aria-controls="theme-wrap"
        onClick={() => setThemeOpen((open) => !open)}
        data-testid="nav-theme-toggle"
      >
        <ThemeIcon />
        <span>Theme: {themeLabel(theme)}</span>
      </button>
      <ul className="nav-list screens">
        {SCREENS.map((entry) => {
          const Icon = entry.icon;
          // Courses is the page itself on the Courses home; on a course's own
          // pages it is the section the student is in.
          const current =
            entry.id !== props.screen
              ? undefined
              : entry.id === "courses" && props.route?.kind !== "home"
                ? "true"
                : "page";
          return (
            <li key={entry.id}>
              <a
                className="nav-link"
                href={`#/${entry.id}`}
                aria-current={current}
                data-testid={`nav-${entry.id}-link`}
              >
                <Icon />
                <span>{entry.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
      {props.courses.length > 0 ? (
        <>
          <p className="nav-section" id="nav-courses-title">
            Your courses
          </p>
          <ul className="nav-list courses" aria-labelledby="nav-courses-title">
            {props.courses.map((course) => (
              <li key={course.id}>
                <a
                  className="nav-link nav-course"
                  href={courseHref(course.id)}
                  style={{ "--c": colours.get(course.id) } as CSSProperties}
                  aria-current={
                    props.courseId !== course.id
                      ? undefined
                      : props.route?.kind === "course"
                        ? "page"
                        : "true"
                  }
                  title={course.title}
                  data-testid="nav-course-link"
                >
                  <span className="dot" aria-hidden="true" />
                  <span className="nav-course-name">{courseShortName(course.title)}</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="theme-wrap" id="theme-wrap">
        <p className="nav-section theme-label" id="theme-label">
          Theme
        </p>
        <div className="theme" role="group" aria-labelledby="theme-label">
          {THEME_CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              aria-pressed={theme === choice.id}
              onClick={() => choose(choice.id)}
              data-testid={`theme-${choice.id}-button`}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    </nav>
  );
}
