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
    const html = await readEmbed('https://canvas.example.edu/courses/1/lab/main', 'https://canvas.example.edu', send);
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
    expect(scrubAddress('/cb#access_token=secret123&view=grid')).toBe('/cb#view=grid');
    expect(scrubAddress('/cb#?token=abc')).toBe('/cb#');
    expect(scrubAddress('/app#/courses/1/files?token=opaque-route-secret&tab=2')).toBe('/app#/courses/1/files?tab=2');
  });

  it('scrubs credential-bearing form controls, data-token attributes, xlink:href, srcdoc, template contents with escaped text, selects, and decodes non-UTF-8/XHTML safely', async () => {
    const page = parse(
      '<!doctype html><html><body>' +
        '<input type="hidden" name="authenticity_token" value="csrf-secret-999">' +
        '<input type="password" value="hunter2">' +
        '<textarea name="session_token">opaque-session</textarea>' +
        '<select name="csrf_token"><option value="sel-secret" selected>sel-secret</option></select>' +
        '<div data-token="opaque-attr-secret" data-session="opaque-sess-2">Attr</div>' +
        '<svg><a xlink:href="/courses/1/doc?token=opaque-xlink-secret#top">Link</a></svg>' +
        '<iframe srcdoc="<form><input type=hidden name=authenticity_token value=opaque-srcdoc-secret><p>Frame body</p></form>"></iframe>' +
        '<template>&lt;escaped-tag&gt;<input type="hidden" name="t_token" value="tmpl-secret"></template>' +
        '<p>Visible syllabus note</p>' +
        '</body></html>',
    );
    const html = scrubbedHtml(page);
    expect(html).not.toContain('csrf-secret-999');
    expect(html).not.toContain('hunter2');
    expect(html).not.toContain('opaque-session');
    expect(html).not.toContain('sel-secret');
    expect(html).not.toContain('opaque-attr-secret');
    expect(html).not.toContain('opaque-sess-2');
    expect(html).not.toContain('opaque-xlink-secret');
    expect(html).toContain('xlink:href="/courses/1/doc#top"');
    expect(html).not.toContain('opaque-srcdoc-secret');
    expect(html).toContain('Frame body');
    expect(html).not.toContain('tmpl-secret');
    expect(html).toContain('&lt;escaped-tag&gt;');
    expect(html).toContain('Visible syllabus note');

    const xhtml = '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><input type="hidden" name="authenticity_token" value="xhtml-secret-1"/><p>XHTML body</p></body></html>';
    const xhtmlSend = (async (url: string) => {
      const response = new Response(new TextEncoder().encode(xhtml), {
        headers: { 'content-type': 'application/xhtml+xml; charset=utf-8' },
      });
      Object.defineProperty(response, 'url', { value: url });
      return response;
    }) as unknown as typeof fetch;
    const xhtmlSaved = await readEmbed('https://canvas.example.edu/courses/1/page.xhtml', 'https://canvas.example.edu', xhtmlSend);
    expect('bytesBase64' in xhtmlSaved).toBe(true);
    if ('bytesBase64' in xhtmlSaved) {
      const out = Buffer.from(xhtmlSaved.bytesBase64, 'base64').toString('utf8');
      expect(out).not.toContain('xhtml-secret-1');
      expect(out).toContain('XHTML body');
    }

    const latin1Html = '<!doctype html><html><body><p>Café</p><input type="hidden" name="authenticity_token" value="sec-1"></body></html>';
    const latin1Bytes = Uint8Array.from([...latin1Html].map((ch) => ch.charCodeAt(0)));
    const latinResponse = vi.fn().mockResolvedValue(new Response(latin1Bytes, { status: 200, headers: { 'content-type': 'text/html; charset=iso-8859-1' } }));
    const scrubbed = await readEmbed('https://canvas.example.edu/courses/1/page.html', 'https://canvas.example.edu', latinResponse);
    expect('bytesBase64' in scrubbed).toBe(true);
    if ('bytesBase64' in scrubbed) {
      const decoded = Buffer.from(scrubbed.bytesBase64, 'base64').toString('utf8');
      expect(decoded).toContain('Café');
      expect(decoded).not.toContain('sec-1');
    }

    const badCharset = vi.fn().mockResolvedValue(new Response(latin1Bytes, { status: 200, headers: { 'content-type': 'text/html; charset=x-unknown-charset' } }));
    expect(await readEmbed('https://canvas.example.edu/courses/1/page.html', 'https://canvas.example.edu', badCharset)).toEqual({
      failureReason: "couldn't download the file",
    });

    const savedParser = globalThis.DOMParser;
    vi.stubGlobal('DOMParser', undefined);
    try {
      const noDom = vi.fn().mockResolvedValue(new Response('<p>hi</p>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }));
      expect(await readEmbed('https://canvas.example.edu/courses/1/page.html', 'https://canvas.example.edu', noDom)).toEqual({
        failureReason: "couldn't download the file",
      });
    } finally {
      vi.stubGlobal('DOMParser', savedParser);
    }

    // Self-closing XHTML script leaves following body text intact while scrubbing tokens.
    const selfCloseXhtml = '<html xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="iso-8859-1"/></head><body><script src="https://canvas.example.edu/app.js?token=xhtml-self-close"/><p>Keep XHTML paragraph</p></body></html>';
    const selfCloseSend = vi.fn().mockResolvedValue(new Response(selfCloseXhtml, { status: 200, headers: { 'content-type': 'application/xhtml+xml' } }));
    const selfCloseOut = await readEmbed('https://canvas.example.edu/courses/1/self.xhtml', 'https://canvas.example.edu', selfCloseSend);
    expect('bytesBase64' in selfCloseOut).toBe(true);
    if ('bytesBase64' in selfCloseOut) {
      const out = Buffer.from(selfCloseOut.bytesBase64, 'base64').toString('utf8');
      expect(out).not.toContain('xhtml-self-close');
      expect(out).toContain('Keep XHTML paragraph');
      expect(out).toContain('utf-8');
    }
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

  it('strips URL user:pass authority from absolute and protocol-relative links while preserving relative links and fragments', () => {
    expect(scrubAddress('https://alice:s3cret@canvas.example.edu/courses/1?module_item_id=5&token=bad#section-2')).toBe(
      'https://canvas.example.edu/courses/1?module_item_id=5#section-2',
    );
    expect(scrubAddress('http://alice@canvas.example.edu/files/guide.pdf')).toBe(
      'http://canvas.example.edu/files/guide.pdf',
    );
    expect(scrubAddress('//alice:s3cret@cdn.example.edu/handout.pdf?session=xyz&v=2#page=3')).toBe(
      '//cdn.example.edu/handout.pdf?v=2#page=3',
    );
    expect(scrubAddress('/courses/1/pages/week-3?token=bad#comments')).toBe(
      '/courses/1/pages/week-3#comments',
    );
    expect(scrubAddress('#local-anchor')).toBe('#local-anchor');

    const page = parse(
      '<!doctype html><html><head><title>t</title></head><body>' +
      '<a href="https://alice:hunter2@canvas.example.edu/courses/1?csrf_token=t1&xsrf=x1&nonce=n1&tab=2#top">Course</a>' +
      '<form action="//alice:hunter2@canvas.example.edu/reply?auth=secret">' +
      '<button name="csrf_token" value="btn-secret">Submit</button>' +
      '<input type="text" name="nonce" value="input-secret">' +
      '<span>Go</span></form>' +
      '</body></html>',
    );
    const html = scrubbedHtml(page);
    expect(html).not.toContain('hunter2');
    expect(html).not.toContain('alice');
    expect(html).not.toContain('btn-secret');
    expect(html).not.toContain('input-secret');
    expect(html).not.toContain('csrf_token=t1');
    expect(html).not.toContain('xsrf=x1');
    expect(html).not.toContain('nonce=n1');
    expect(html).toContain('href="https://canvas.example.edu/courses/1?tab=2#top"');
    expect(html).toContain('action="//canvas.example.edu/reply"');
    expect(html).toContain('>Submit</button>');
  });

  it('scrubs credential parameters in meta refresh, ping attributes, and inline or element CSS url()', () => {
    const page = parse(
      '<!doctype html><html><head>' +
      '<meta http-equiv="refresh" content="0;url=https://canvas.example.edu/next?token=meta-secret&page=2">' +
      `<style>.hero { background: url('https://cdn.example.edu/bg.png?access_token=style-secret&jwt=${jwt}'); }</style>` +
      '</head><body>' +
      '<a href="https://canvas.example.edu/doc" ping="https://track.example/a?sig=ping1 https://track.example/b?sid=ping2&v=1">Doc</a>' +
      '<div style="background-image:url(https://cdn.example.edu/card.png?verifier=inline-secret&w=4)">Card</div>' +
      '</body></html>',
    );
    const html = scrubbedHtml(page);
    expect(html).not.toContain('meta-secret');
    expect(html).not.toContain('style-secret');
    expect(html).not.toContain('ping1');
    expect(html).not.toContain('ping2');
    expect(html).not.toContain('inline-secret');
    expect(html).not.toContain(jwt);
    expect(html).toContain('https://canvas.example.edu/next?page=2');
    expect(html).toContain('https://track.example/b?v=1');
    expect(html).toContain('https://cdn.example.edu/card.png?w=4');
  });
});
