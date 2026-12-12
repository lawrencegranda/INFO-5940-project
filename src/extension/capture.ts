// Content script. Injected into the active tab only after the student opens
// the popup or clicks Save (activeTab). It reads the page and the files the
// student picked; it never contacts the library and never reads cookies.
import { findEmbeds } from './discover.ts';
import { readEmbed } from './embed-fetch.ts';
import type { PageCapture } from './save-flow.ts';

declare global {
  // eslint-disable-next-line no-var
  var courseCopilotCapture: {
    collect(): PageCapture;
    fetchEmbed(address: string): ReturnType<typeof readEmbed>;
  } | undefined;
}

globalThis.courseCopilotCapture = {
  collect() {
    const address = location.href;
    return { address, html: document.documentElement.outerHTML, embeds: findEmbeds(document, address) };
  },
  fetchEmbed(address: string) {
    return readEmbed(address, location.origin);
  },
};
