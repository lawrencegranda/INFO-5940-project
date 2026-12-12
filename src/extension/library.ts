import type { Course } from '../library/domain.ts';

// The only address the extension talks to. Called from the popup and the
// background worker only; never from the page (the library sends no CORS
// headers, and page code must not see it).
export const LIBRARY_ORIGIN = 'http://127.0.0.1:4310';

export const LIBRARY_NOT_RUNNING = 'The library is not running. Start it with npm start, then reopen this popup.';

export async function fetchCourses(send: typeof fetch = fetch, timeoutMs = 5_000): Promise<Course[]> {
  let response: Response;
  try {
    response = await send(LIBRARY_ORIGIN + '/courses', {
      method: 'GET', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new Error(LIBRARY_NOT_RUNNING);
  }
  if (!response.ok) throw new Error('Library returned HTTP ' + response.status + ' for the course list');
  const courses: unknown = await response.json();
  if (!Array.isArray(courses) || !courses.every(isCourse)) throw new Error('Invalid course list from the library');
  return courses.map(({ id, title }) => ({ id, title }));
}

function isCourse(value: unknown): value is Course {
  const course = value as Course;
  return typeof course === 'object' && course !== null
    && typeof course.id === 'string' && course.id !== ''
    && typeof course.title === 'string' && course.title !== '';
}
