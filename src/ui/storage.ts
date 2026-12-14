// Local storage, or null where it is missing or blocked (a private window can
// throw on access). Callers treat null as "nothing kept".
export function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
