// Content script. Injected into the active tab only after the student opens
// the popup or clicks Save (activeTab). It reads the page and the files the
// student picked; it never contacts the library and never reads cookies.
import { findEmbeds } from './discover.ts';
import { readEmbed, type ReadOptions } from './embed-fetch.ts';
import type { PageCapture } from './save-flow.ts';
import { scrubbedHtml } from './scrub.ts';

declare global {
  // eslint-disable-next-line no-var
  var courseCopilotCapture: {
    collect(): PageCapture;
    fetchEmbed(address: string, options?: ReadOptions): ReturnType<typeof readEmbed>;
  } | undefined;
}

globalThis.courseCopilotCapture = {
  collect() {
    const address = location.href;
    // Follow-up Step 6: the copy that is sent has no login tokens.
    return { address, html: scrubbedHtml(document), embeds: findEmbeds(document, address) };
  },
  fetchEmbed(address: string, options?: ReadOptions) {
    return readEmbed(address, location.origin, fetch, options);
  },
};
