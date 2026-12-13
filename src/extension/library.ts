import type { Course, SavedPlace } from '../library/domain.ts';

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

// Whether this page was saved before (follow-up plan Step 3). `address` is
// the cleaned address the save would use. Any problem, including a library
// that does not know the route yet, means "not known": the popup just says
// nothing, and saving still works.
export async function fetchSavedBefore(
  address: string,
  send: typeof fetch = fetch,
  timeoutMs = 3_000,
): Promise<SavedPlace | null> {
  try {
    const response = await send(LIBRARY_ORIGIN + '/places?address=' + encodeURIComponent(address), {
      method: 'GET', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const place = await response.json() as Partial<SavedPlace> | null;
    if (typeof place?.documentId !== 'string' || typeof place.copies !== 'number') return null;
    return {
      documentId: place.documentId,
      courseId: typeof place.courseId === 'string' ? place.courseId : null,
      lastConfirmed: typeof place.lastConfirmed === 'string' ? place.lastConfirmed : null,
      copies: place.copies,
    };
  } catch {
    return null;
  }
}
