// The few Chrome extension APIs this extension uses. `@types/chrome` is not a
// project dependency (package.json waits for the shared dependency merge), so
// only these calls are typed here.
declare namespace chrome {
  namespace runtime {
    type MessageSender = { tab?: { id?: number } };
    function sendMessage<T = unknown>(message: unknown): Promise<T>;
    const onMessage: {
      addListener(
        listener: (message: unknown, sender: MessageSender, sendResponse: (response: unknown) => void) => boolean | void,
      ): void;
    };
  }
  namespace extension {
    function isAllowedFileSchemeAccess(): Promise<boolean>;
  }
  namespace tabs {
    type Tab = { id?: number; url?: string; title?: string };
    function get(tabId: number): Promise<Tab>;
    function query(filter: { active: boolean; currentWindow: boolean }): Promise<Tab[]>;
  }
  namespace scripting {
    type InjectionTarget = { tabId: number; documentIds?: string[] };
    type InjectionResult<T> = { result?: T; documentId?: string };
    function executeScript(details: { target: InjectionTarget; files: string[] }): Promise<InjectionResult<unknown>[]>;
    function executeScript<A extends unknown[], T>(details: {
      target: InjectionTarget;
      func: (...args: A) => T | Promise<T>;
      args?: A;
    }): Promise<InjectionResult<Awaited<T>>[]>;
  }
}
