// Cleans a captured page before it leaves the browser: keeps the main content
// when present, removes navigation, hidden dialogs/styles, <noscript> warnings,
// browser-extension overlays, and icon-only controls, then scrubs secrets.
import { scrubTree } from './scrub.ts';

const BASE_CSS = [
  'body{font-family:system-ui,-apple-system,sans-serif;line-height:1.5;max-width:56rem;margin:1.5rem auto;padding:0 1.25rem;color:#1a1a1a;background:#fff}',
  'table{border-collapse:collapse;width:100%;margin:1rem 0}',
  'th,td{border:1px solid #d4d4d8;padding:.45rem .65rem;text-align:left;vertical-align:top}',
  'th{background:#f4f4f5}',
  'img,svg{max-width:100%;height:auto}',
  'svg:not([width]):not([height]){max-width:1.5em;max-height:1.5em}',
  'button{font:inherit;color:inherit;background:none;border:0;padding:0;text-align:left}',
  '[hidden],dialog:not([open]){display:none!important}',
].join('');

function isInlineHidden(el: Element): boolean {
  const style = (el.getAttribute('style') ?? '').toLowerCase().replace(/\s+/g, '');
  let displayNone = false;
  let visibilityHidden = false;
  for (const decl of style.split(';')) {
    if (decl.startsWith('display:')) displayNone = decl.slice(8) === 'none';
    else if (decl.startsWith('visibility:')) visibilityHidden = decl.slice(11) === 'hidden';
  }
  return displayNone || visibilityHidden;
}

function isStaticHidden(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute('role')?.toLowerCase();
  if (el.hasAttribute('hidden')) return true;
  if (tag === 'dialog' || el.getAttribute('aria-modal') === 'true' || role === 'dialog') return true;
  if (role === 'navigation') return true;
  if (tag === 'nav' || tag === 'noscript' || tag === 'script' || tag === 'template') return true;
  return isInlineHidden(el);
}

function collectLiveHidden(
  liveRoot: Element | null,
  copyRoot: Element | null,
  getStyle: ((el: Element) => CSSStyleDeclaration) | null,
  out: Set<Element>,
): void {
  if (!liveRoot || !copyRoot || !getStyle) return;
  const liveKids = liveRoot.children;
  const copyKids = copyRoot.children;
  const count = Math.min(liveKids.length, copyKids.length);
  for (let i = 0; i < count; i++) {
    const liveChild = liveKids[i];
    const copyChild = copyKids[i];
    if (!liveChild || !copyChild) continue;
    const cs = getStyle(liveChild);
    if (cs.display === 'none' || cs.visibility === 'hidden') {
      out.add(copyChild);
      continue;
    }
    collectLiveHidden(liveChild, copyChild, getStyle, out);
  }
}

function pruneHiddenAndChrome(root: Element, liveHidden: Set<Element>): void {
  for (const child of [...root.children]) {
    if (liveHidden.has(child) || isStaticHidden(child)) {
      child.remove();
      continue;
    }
    pruneHiddenAndChrome(child, liveHidden);
  }
}

function cleanIconsAndEmptyButtons(root: Element): void {
  for (const svg of [...root.querySelectorAll('svg')]) {
    const inButton = Boolean(svg.closest('button, [role="button"]'));
    const hiddenIcon = svg.getAttribute('aria-hidden') === 'true';
    const iconClass = typeof svg.getAttribute('class') === 'string' && /\bicon\b/i.test(svg.getAttribute('class') ?? '');
    if (inButton || hiddenIcon || iconClass) {
      svg.remove();
    }
  }
  for (const btn of [...root.querySelectorAll('button')]) {
    if ((btn.textContent ?? '').trim() === '') {
      btn.remove();
    }
  }
}

function hasReadableContent(root: Element): boolean {
  const copy = root.cloneNode(true) as Element;
  for (const el of [...copy.querySelectorAll('form, input, select, textarea')]) {
    el.remove();
  }
  for (const btn of [...copy.querySelectorAll('button')]) {
    if (!btn.closest('th')) btn.remove();
  }
  return (copy.textContent ?? '').trim() !== '';
}

function pickMainContent(body: Element): Element | null {
  for (const candidate of [...body.querySelectorAll('main, [role="main"]')]) {
    if (hasReadableContent(candidate)) {
      return candidate;
    }
  }
  return null;
}

function collectOutsideEmbeds(body: Element, main: Element): Element[] {
  const kept: Element[] = [];
  for (const el of [...body.querySelectorAll('iframe[src], embed[src], object[data]')]) {
    if (!main.contains(el)) {
      el.setAttribute('width', '0');
      el.setAttribute('height', '0');
      el.setAttribute('style', 'width:0;height:0;border:0;position:absolute;overflow:hidden');
      kept.push(el);
    }
  }
  return kept;
}

// Returns a clean, secret-scrubbed HTML document ready for saving and viewing.
// The live document is never mutated.
export function cleanCapturedHtml(document: Document): string {
  const docEl = document.documentElement;
  const copy = docEl.cloneNode(true) as Element;
  const win = document.defaultView;
  const getStyle = win && typeof win.getComputedStyle === 'function' ? (el: Element) => win.getComputedStyle(el) : null;

  const liveHidden = new Set<Element>();
  const liveBody = document.body;
  const copyBody = [...copy.children].find((el) => el.tagName.toLowerCase() === 'body') ?? null;
  if (liveBody && copyBody) {
    collectLiveHidden(liveBody, copyBody, getStyle, liveHidden);
  }

  // Strip extension-injected siblings outside <head>/<body> (e.g. overlays on <html>).
  for (const child of [...copy.children]) {
    const tag = child.tagName.toLowerCase();
    if (tag !== 'head' && tag !== 'body') {
      child.remove();
    }
  }

  if (copyBody) {
    pruneHiddenAndChrome(copyBody, liveHidden);
    const main = pickMainContent(copyBody);
    if (main) {
      const outsideEmbeds = collectOutsideEmbeds(copyBody, main);
      copyBody.replaceChildren(main, ...outsideEmbeds);
    }
    cleanIconsAndEmptyButtons(copyBody);
  }

  const owner = copy.ownerDocument ?? document;
  const existingHead = [...copy.children].find((el) => el.tagName.toLowerCase() === 'head') ?? null;
  const titleText = existingHead?.querySelector('title')?.textContent?.trim() ?? '';

  const cleanHead = owner.createElement('head');
  const charsetMeta = owner.createElement('meta');
  charsetMeta.setAttribute('charset', 'utf-8');
  cleanHead.appendChild(charsetMeta);
  if (titleText) {
    const titleEl = owner.createElement('title');
    titleEl.textContent = titleText;
    cleanHead.appendChild(titleEl);
  }
  const styleEl = owner.createElement('style');
  styleEl.textContent = BASE_CSS;
  cleanHead.appendChild(styleEl);

  if (existingHead) {
    existingHead.replaceWith(cleanHead);
  } else {
    copy.insertBefore(cleanHead, copy.firstChild);
  }

  scrubTree(copy);
  return `<!doctype html>${copy.outerHTML}`;
}
