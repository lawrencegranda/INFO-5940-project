// Follow-up plan Step 6: no login tokens in a saved page. Example tests with a
// Canvas-like page and a property test: no token parameter and no JWT survives
// in the HTML that is sent, and the page's text is unchanged.
import fc from 'fast-check';
import { DOMParser as LinkedomParser } from 'linkedom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readEmbed } from '../../src/extension/embed-fetch.ts';
import { scrubAddress, scrubbedHtml } from '../../src/extension/scrub.ts';
import { plainReason } from '../../src/ui/view.ts';

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261213);
console.log(`fast-check seed ${seed}`);

const JWT = /eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/;
const TOKEN_PARAMETER = /[?&](?:[a-z_]*token|blob|session_id|jwt|sig|signature|code|state|password)=/i;
const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyX2lkIjoiMTIzNDUifQ.c2lnbmF0dXJl';

// The page's DOMParser, as the content script has it.
beforeAll(() => vi.stubGlobal('DOMParser', LinkedomParser));
afterAll(() => vi.unstubAllGlobals());
const parse = (html: string) => new LinkedomParser().parseFromString(html, 'text/html') as unknown as Document;
const text = (document: Document) => {
  const copy = document.body.cloneNode(true) as HTMLElement;
  for (const script of copy.querySelectorAll('script')) script.remove();
  return copy.textContent;
};

const canvasPage = `<!doctype html><html><head><title>Feedback.pdf</title>
<script>ENV = { "current_user_id": "12345", "token": "${jwt}" };</script>
<script src="/dist/main.js?v=3&signature=abc"></script>
</head><body>
<h1>9_22 Feedback.pdf</h1>
<a href="/courses/1/files/16272113/download?download_frd=1&verifier=xyz">Download 9_22 Feedback.pdf</a>
<a href="#comments">Comments</a>
<a href="/courses/1/modules?module_item_id=5#week-3">Week 3</a>
<iframe src="https://canvas.example.edu/api/v1/canvadoc_session?blob=${jwt}" title="Document viewer"></iframe>
<iframe src="/courses/1/post_message_forwarding?current_host=canvas.example.edu&amp;token=${jwt}" hidden></iframe>
<form action="/courses/1/discussion?authenticity_token=abc123"><button>Reply</button></form>
<div data-viewer="${jwt}" class="viewer">Viewer</div>
<img srcset="/a.png?sig=1 1x, /b.png?width=2 2x" alt="chart">
</body></html>`;

describe('scrubbed page (follow-up Step 6)', () => {
  it('removes Canvas tokens and keeps the page text, links and layout', () => {
    const page = parse(canvasPage);
    const html = scrubbedHtml(page);
    expect(html).not.toMatch(JWT);
    expect(html).not.toMatch(TOKEN_PARAMETER);
    expect(html).not.toContain('authenticity_token');
    expect(html).not.toContain('12345');
    // Kept: ordinary parameters, fragments, relative addresses, the viewer frame.
    expect(html).toContain('href="/courses/1/files/16272113/download?download_frd=1"');
    expect(html).toContain('href="#comments"');
    expect(html).toContain('href="/courses/1/modules?module_item_id=5#week-3"');
    expect(html).toContain('src="https://canvas.example.edu/api/v1/canvadoc_session"');
    expect(html).toContain('src="/courses/1/post_message_forwarding?current_host=canvas.example.edu"');
    expect(html).toContain('src="/dist/main.js?v=3"');
    expect(html).toContain('srcset="/a.png 1x, /b.png?width=2 2x"');
    expect(html).toContain('<title>Feedback.pdf</title>');
    expect(text(parse(html))).toBe(text(page));
    // The page the student sees is not changed.
    expect(page.querySelector('iframe')?.getAttribute('src')).toContain(jwt);
  });

  it('scrubs a saved web page file the same way, and leaves other files as they are', async () => {
    const pageFile = new TextEncoder().encode(canvasPage);
    const send = (async (url: string) => {
      const pdf = url.endsWith('.pdf');
      const response = new Response(pdf ? new Uint8Array([37, 80, 68, 70, 45]) : pageFile, {
        headers: { 'content-type': pdf ? 'application/pdf' : 'text/html; charset=utf-8' },
      });
      Object.defineProperty(response, 'url', { value: url });
      return response;
    }) as unknown as typeof fetch;
    const html = await readEmbed('https://canvas.example.edu/courses/1/files/16272113', 'https://canvas.example.edu', send);
    if (!('bytesBase64' in html)) throw new Error('Expected bytes.');
    const saved = Buffer.from(html.bytesBase64, 'base64').toString('utf8');
    expect(saved.startsWith('<!doctype html>')).toBe(true);
    expect(saved).not.toMatch(JWT);
    expect(saved).not.toMatch(TOKEN_PARAMETER);
    expect(text(parse(saved))).toBe(text(parse(canvasPage)));
    const pdf = await readEmbed('https://canvas.example.edu/files/1/notes.pdf', 'https://canvas.example.edu', send);
    expect(pdf).toEqual({ bytesBase64: btoa('%PDF-') });
  });

  it('cleans one address and keeps it relative', () => {
    expect(scrubAddress('/a?x=1&token=2&y=3#top')).toBe('/a?x=1&y=3#top');
    expect(scrubAddress('../b?blob=' + jwt)).toBe('../b');
    expect(scrubAddress('mailto:ta@example.edu')).toBe('mailto:ta@example.edu');
    expect(scrubAddress('#' + jwt)).toBe('#');
  });

  it('shows addresses in "Show which" without their query', () => {
    const note = `2 embedded files were not read: https://canvas.example.edu/api/v1/canvadoc_session?blob=${jwt}, https://canvas.example.edu/x?token=1#y.`;
    expect(plainReason(note).details).toEqual([
      'https://canvas.example.edu/api/v1/canvadoc_session',
      'https://canvas.example.edu/x',
    ]);
  });
});

// ---- Property: whatever the page, no token survives and the text stays ----

const word = fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/).filter((value) => !value.startsWith('eyj'));
const base64url = fc.stringMatching(/^[A-Za-z0-9_-]{4,24}$/);
const token = fc.tuple(base64url, base64url, base64url).map(([a, b, c]) => `eyJ${a}.${b}.${c}`);
const secretName = fc.constantFrom('token', 'access_token', 'authenticity_token', 'blob', 'session_id', 'jwt', 'sig', 'signature', 'code', 'state', 'password', 'X-Amz-Signature');
const plainName = fc.constantFrom('page', 'module_item_id', 'download_frd', 'current_host', 'v', 'width');
const parameter = fc.oneof(
  fc.tuple(secretName, fc.oneof(token, word)).map(([name, value]) => `${name}=${value}`),
  fc.tuple(plainName, word).map(([name, value]) => `${name}=${value}`),
);
const address = fc
  .tuple(
    fc.constantFrom('https://canvas.example.edu', '', '..', 'http://other.example'),
    fc.array(word, { minLength: 1, maxLength: 3 }),
    fc.array(parameter, { maxLength: 4 }),
    fc.option(word),
  )
  .map(([origin, path, query, fragment]) =>
    `${origin}/${path.join('/')}${query.length ? '?' + query.join('&') : ''}${fragment ? '#' + fragment : ''}`,
  );
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const element = fc.oneof(
  fc.tuple(address, word).map(([href, label]) => `<a href="${escape(href)}">${label}</a>`),
  fc.tuple(address, word).map(([src, title]) => `<iframe src="${escape(src)}" title="${title}"></iframe>`),
  address.map((src) => `<img src="${escape(src)}" alt="">`),
  address.map((data) => `<object data="${escape(data)}"></object>`),
  fc.tuple(address, word).map(([action, label]) => `<form action="${escape(action)}"><span>${label}</span></form>`),
  fc.tuple(token, word).map(([secret, label]) => `<div data-session="${secret}">${label}</div>`),
  fc.tuple(token, word).map(([secret, name]) => `<script>var ${name} = "${secret}";</script>`),
  word.map((value) => `<p>${value}</p>`),
);

describe('property: a scrubbed page keeps no token (follow-up Step 6)', () => {
  it('leaves no token parameter or JWT, and the same text', () => {
    fc.assert(
      fc.property(fc.array(element, { minLength: 1, maxLength: 12 }), (parts) => {
        const page = parse(`<!doctype html><html><head><title>t</title></head><body>${parts.join('\n')}</body></html>`);
        const html = scrubbedHtml(page);
        expect(html).not.toMatch(JWT);
        const scrubbed = parse(html);
        for (const node of scrubbed.querySelectorAll('[href], [src], [data], [action]')) {
          for (const name of ['href', 'src', 'data', 'action']) {
            const value = node.getAttribute(name);
            if (value !== null) expect(value).not.toMatch(TOKEN_PARAMETER);
          }
        }
        expect(text(scrubbed)).toBe(text(page));
      }),
      { seed, numRuns: 150 },
    );
  });
});
