// Follow-up plan Step 6: no login tokens in a saved page. Before a page's HTML
// leaves the browser, every address in `src`, `href`, `data`, `action` (and
// `srcset`, `poster`) loses its credential parameters, the way `cleanUrl`
// cleans a saved address; inline scripts are emptied, since the library never
// runs them and pages such as Canvas keep session tokens there; and any JWT
// left in an attribute is removed. The page's text, links and layout stay. The
// "original" a student opens is therefore the page with its secrets removed,
// not its exact bytes.
import { cleanUrl, isSensitiveParameter, keptQuery } from './clean-url.ts';

const ADDRESS_ATTRIBUTES = ['src', 'href', 'data', 'action', 'poster', 'formaction', 'background'];
// A JSON Web Token: three base64url parts, the first starting with `{"`.
const JWT = /eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g;
const CSS_URL = /url\(\s*(['"]?)([^)'"\r\n]+)\1\s*\)/gi;
const META_REFRESH_URL = /^(\s*\d+\s*;\s*url\s*=\s*)(['"]?)([^'"\s]+)\2(.*)$/i;

function scrubCssUrls(css: string): string {
  return css
    .replace(CSS_URL, (_match, quote: string, inner: string) => {
      const cleaned = scrubAddress(inner);
      return `url(${quote}${cleaned}${quote})`;
    })
    .replace(JWT, '');
}

function scrubPing(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((address) => scrubAddress(address))
    .join(' ');
}

function scrubMetaRefresh(value: string): string {
  const match = META_REFRESH_URL.exec(value);
  if (!match) return value.replace(JWT, '');
  const [, prefix, quote, target, suffix] = match;
  return `${prefix}${quote}${scrubAddress(target)}${quote}${suffix.replace(JWT, '')}`;
}

function scrubFragment(fragment: string): string {
  if (!fragment) return '';
  const body = fragment.slice(1).replace(JWT, '');
  const qAt = body.indexOf('?');
  if (qAt !== -1) {
    const route = body.slice(0, qAt);
    const kept = keptQuery(body.slice(qAt + 1));
    return '#' + route + (kept.length ? '?' + kept.join('&') : '');
  }
  if (!body.includes('=')) return '#' + body;
  const kept = keptQuery(body);
  return kept.length ? '#' + kept.join('&') : '#';
}

// One address with its login details and credential parameters removed. A
// relative address stays relative and a fragment stays, so in-page links keep
// working.
export function scrubAddress(value: string): string {
  const trimmed = value.trim();
  const hashAt = trimmed.indexOf('#');
  const beforeHash = hashAt === -1 ? trimmed : trimmed.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : trimmed.slice(hashAt);
  let scrubbed: string;
  if (/^https?:\/\//i.test(beforeHash) || beforeHash.startsWith('//')) {
    const protocolRelative = beforeHash.startsWith('//');
    try {
      const cleaned = cleanUrl(protocolRelative ? `https:${beforeHash}` : beforeHash);
      scrubbed = protocolRelative ? cleaned.slice('https:'.length) : cleaned;
    } catch {
      const noCreds = beforeHash.replace(/^([a-z]+:\/\/|\/\/)[^/?#@]+@/i, '$1');
      const queryAt = noCreds.indexOf('?');
      scrubbed = queryAt === -1
        ? noCreds
        : (() => {
            const kept = keptQuery(noCreds.slice(queryAt + 1));
            return noCreds.slice(0, queryAt) + (kept.length ? '?' + kept.join('&') : '');
          })();
    }
  } else {
    const queryAt = beforeHash.indexOf('?');
    scrubbed = queryAt === -1
      ? beforeHash
      : (() => {
          const kept = keptQuery(beforeHash.slice(queryAt + 1));
          return beforeHash.slice(0, queryAt) + (kept.length ? '?' + kept.join('&') : '');
        })();
  }
  return (scrubbed + scrubFragment(fragment)).replace(JWT, '');
}

function scrubSrcset(value: string): string {
  return value.split(',').map((candidate) => {
    const [address, ...size] = candidate.trim().split(/\s+/);
    return [scrubAddress(address ?? ''), ...size].join(' ');
  }).join(', ');
}

function isCredentialControl(element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && tag !== 'button' && tag !== 'meta') return false;
  const type = (element.getAttribute('type') ?? '').toLowerCase();
  if (tag === 'input' && (type === 'password' || type === 'hidden')) return true;
  const name = element.getAttribute('name') ?? '';
  const id = element.getAttribute('id') ?? '';
  return isSensitiveParameter(name) || isSensitiveParameter(id);
}

// Cleans a document or element in place. Pass a copy: never the page the
// student sees.
export function scrubTree(root: Document | Element | DocumentFragment): void {
  for (const script of root.querySelectorAll('script')) script.textContent = '';
  for (const style of root.querySelectorAll('style')) {
    if (style.textContent) style.textContent = scrubCssUrls(style.textContent);
  }
  const elements = 'tagName' in root ? [root, ...root.querySelectorAll('*')] : [...root.querySelectorAll('*')];
  for (const element of elements) {
    const tag = element.tagName.toLowerCase();
    const credentialControl = isCredentialControl(element);
    const httpEquiv = tag === 'meta' ? (element.getAttribute('http-equiv') ?? '').trim().toLowerCase() : '';
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const localName = name.includes(':') ? name.slice(name.lastIndexOf(':') + 1) : name;
      let value = attribute.value;
      if (tag === 'meta' && localName === 'charset') value = 'utf-8';
      else if (tag === 'meta' && localName === 'content' && httpEquiv === 'content-type') {
        value = value.replace(/charset\s*=\s*[^;\s"']+/i, 'charset=utf-8').replace(JWT, '');
      }
      else if (tag === 'meta' && localName === 'content' && httpEquiv === 'refresh') value = scrubMetaRefresh(value);
      else if (credentialControl && (localName === 'value' || localName === 'content')) value = '';
      else if (localName === 'srcdoc') {
        if (typeof DOMParser === 'undefined') {
          value = '';
        } else {
          const doc = new DOMParser().parseFromString(value, 'text/html');
          scrubTree(doc.documentElement);
          value = doc.documentElement.outerHTML;
        }
      }
      else if (ADDRESS_ATTRIBUTES.includes(localName)) value = scrubAddress(value);
      else if (localName === 'ping') value = scrubPing(value);
      else if (localName === 'srcset') value = scrubSrcset(value);
      else if (localName === 'style') value = scrubCssUrls(value);
      else if (isSensitiveParameter(localName)) value = '';
      else value = value.replace(JWT, '');
      if (value !== attribute.value) element.setAttribute(attribute.name, value);
    }
    if (credentialControl && tag === 'textarea') {
      element.textContent = '';
    }
    if (credentialControl && tag === 'select') {
      for (const option of element.querySelectorAll('option')) {
        option.setAttribute('value', '');
        option.removeAttribute('selected');
        option.textContent = '';
      }
    }
    if (tag === 'template') {
      const content = (element as { content?: DocumentFragment }).content;
      if (content) {
        scrubTree(content);
        const owner = element.ownerDocument;
        if (owner) {
          const holder = owner.createElement('div');
          for (const node of [...content.childNodes]) {
            holder.appendChild(node.cloneNode(true));
          }
          if (element.innerHTML !== holder.innerHTML) {
            element.innerHTML = holder.innerHTML;
          }
        }
      }
    }
  }
}

// The page's HTML with its secrets removed. The page itself is not changed.
export function scrubbedHtml(document: Document): string {
  const copy = document.documentElement.cloneNode(true) as Element;
  scrubTree(copy);
  return copy.outerHTML;
}
