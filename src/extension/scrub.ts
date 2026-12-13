// Follow-up plan Step 6: no login tokens in a saved page. Before a page's HTML
// leaves the browser, every address in `src`, `href`, `data`, `action` (and
// `srcset`, `poster`) loses its credential parameters, the way `cleanUrl`
// cleans a saved address; inline scripts are emptied, since the library never
// runs them and pages such as Canvas keep session tokens there; and any JWT
// left in an attribute is removed. The page's text, links and layout stay. The
// "original" a student opens is therefore the page with its secrets removed,
// not its exact bytes.
import { keptQuery } from './clean-url.ts';

const ADDRESS_ATTRIBUTES = ['src', 'href', 'data', 'action', 'poster', 'formaction', 'background'];
// A JSON Web Token: three base64url parts, the first starting with `{"`.
const JWT = /eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g;

// One address with its credential parameters removed. A relative address stays
// relative and a fragment stays, so in-page links keep working.
export function scrubAddress(value: string): string {
  const hashAt = value.indexOf('#');
  const beforeHash = hashAt === -1 ? value : value.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : value.slice(hashAt);
  const queryAt = beforeHash.indexOf('?');
  const scrubbed = queryAt === -1
    ? beforeHash
    : (() => {
        const kept = keptQuery(beforeHash.slice(queryAt + 1));
        return beforeHash.slice(0, queryAt) + (kept.length ? '?' + kept.join('&') : '');
      })();
  return (scrubbed + fragment.replace(JWT, '')).replace(JWT, '');
}

function scrubSrcset(value: string): string {
  return value.split(',').map((candidate) => {
    const [address, ...size] = candidate.trim().split(/\s+/);
    return [scrubAddress(address ?? ''), ...size].join(' ');
  }).join(', ');
}

// Cleans a document or element in place. Pass a copy: never the page the
// student sees.
export function scrubTree(root: Document | Element): void {
  for (const script of root.querySelectorAll('script')) script.textContent = '';
  const elements = 'tagName' in root ? [root, ...root.querySelectorAll('*')] : [...root.querySelectorAll('*')];
  for (const element of elements) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      let value = attribute.value;
      if (ADDRESS_ATTRIBUTES.includes(name)) value = scrubAddress(value);
      else if (name === 'srcset') value = scrubSrcset(value);
      else value = value.replace(JWT, '');
      if (value !== attribute.value) element.setAttribute(attribute.name, value);
    }
  }
}

// The page's HTML with its secrets removed. The page itself is not changed.
export function scrubbedHtml(document: Document): string {
  const copy = document.documentElement.cloneNode(true) as Element;
  scrubTree(copy);
  return copy.outerHTML;
}
