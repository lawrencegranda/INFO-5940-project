import { DOMParser as LinkedomParser } from 'linkedom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanCapturedHtml } from '../../src/extension/clean-html.ts';

beforeAll(() => vi.stubGlobal('DOMParser', LinkedomParser));
afterAll(() => vi.unstubAllGlobals());

const parse = (html: string) => new LinkedomParser().parseFromString(html, 'text/html') as unknown as Document;

describe('cleanCapturedHtml', () => {
  it('keeps visible <main>, strips noscript, nav, dialogs, extension overlays, icon buttons, and secrets', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyX2lkIjoiMSJ9.sig';
    const doc = parse(`<!doctype html><html>
      <test-element>Overlay</test-element>
      <style id="ext-style">body { opacity: 0; }</style>
      <head><title>Course Assignments</title><link rel="stylesheet" href="/app.css"></head>
      <body>
        <noscript><h1>You need to have JavaScript enabled in order to access this site.</h1></noscript>
        <nav>Dashboard Courses Calendar</nav>
        <aside>30 unrelated threads</aside>
        <main>
          <div role="navigation">Breadcrumbs</div>
          <button aria-label="More"><svg aria-hidden="true"><path d="M0 0"/></svg></button>
          <table>
            <tr><th><button type="button">Project Write-Up</button></th><td>No Submission</td></tr>
          </table>
          <a href="/files/syllabus.pdf?token=${jwt}&download=1">Syllabus</a>
          <dialog open><h1>Submit Assignment</h1><p>Upload PDF</p></dialog>
          <div aria-modal="true">Unenroll from Course?</div>
          <div style="display: none">Hidden banner</div>
        </main>
        <script>window.SECRET = "${jwt}";</script>
      </body>
    </html>`);

    const cleaned = cleanCapturedHtml(doc);
    expect(cleaned).toContain('<title>Course Assignments</title>');
    expect(cleaned).toContain('Project Write-Up');
    expect(cleaned).toContain('href="/files/syllabus.pdf?download=1"');
    expect(cleaned).not.toContain('JavaScript enabled');
    expect(cleaned).not.toContain('Dashboard Courses Calendar');
    expect(cleaned).not.toContain('30 unrelated threads');
    expect(cleaned).not.toContain('Breadcrumbs');
    expect(cleaned).not.toContain('Submit Assignment');
    expect(cleaned).not.toContain('Unenroll from Course?');
    expect(cleaned).not.toContain('Hidden banner');
    expect(cleaned).not.toContain('Overlay');
    expect(cleaned).not.toContain('<svg');
    expect(cleaned).not.toContain(jwt);
    // Live document is untouched.
    expect(doc.querySelector('noscript')).not.toBeNull();
    expect(doc.querySelector('nav')).not.toBeNull();
  });

  it('respects live getComputedStyle display:none and visibility:hidden without mutating the page', () => {
    const doc = parse(`<!doctype html><html><body><main>
      <div class="visible-row">Homework 1</div>
      <div class="css-hidden-modal">Secret Modal</div>
    </main></body></html>`);

    const fakeView = {
      getComputedStyle: (el: Element) => ({
        display: el.getAttribute('class') === 'css-hidden-modal' ? 'none' : 'block',
        visibility: 'visible',
      }),
    };
    Object.defineProperty(doc, 'defaultView', { value: fakeView, configurable: true });

    const cleaned = cleanCapturedHtml(doc);
    expect(cleaned).toContain('Homework 1');
    expect(cleaned).not.toContain('Secret Modal');
    expect(doc.body.textContent).toContain('Secret Modal');
  });

  it('falls back to cleaned body when no <main> landmark is present', () => {
    const doc = parse(`<!doctype html><html><body>
      <nav>Site Nav</nav>
      <h1>Course Syllabus</h1>
      <p>Lectures meet Monday and Wednesday.</p>
    </body></html>`);

    const cleaned = cleanCapturedHtml(doc);
    expect(cleaned).toContain('Course Syllabus');
    expect(cleaned).toContain('Lectures meet Monday and Wednesday.');
    expect(cleaned).not.toContain('Site Nav');
  });

  it('ignores <main> containing only button/form chrome, preserves outside embeds, and keeps display:none;visibility:visible hidden', () => {
    const doc = parse(`<!doctype html><html><body>
      <main><button type="button">Menu</button></main>
      <p>Readable syllabus paragraph</p>
      <p style="display:none;visibility:visible">Hidden mixed style</p>
    </body></html>`);
    const cleaned = cleanCapturedHtml(doc);
    expect(cleaned).toContain('Readable syllabus paragraph');
    expect(cleaned).not.toContain('Hidden mixed style');

    const withEmbed = parse(`<!doctype html><html><body>
      <aside><iframe src="https://files.example.edu/handout.pdf"></iframe></aside>
      <main><p>Main content</p></main>
    </body></html>`);
    const cleanedWithEmbed = cleanCapturedHtml(withEmbed);
    expect(cleanedWithEmbed).toContain('Main content');
    expect(cleanedWithEmbed).toContain('https://files.example.edu/handout.pdf');
  });
});
