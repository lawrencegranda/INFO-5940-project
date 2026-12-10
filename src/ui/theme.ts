// Theme switch (screen rule 15). Auto follows the system setting; Light and
// Dark win over it. The choice is kept in local storage. The inline script in
// `index.html` applies a saved choice before the page draws, with the same
// key and values, so the page never flashes the other theme.

export type ThemeChoice = "auto" | "light" | "dark";

export const THEME_KEY = "cc-theme";

export const THEME_CHOICES: ReadonlyArray<{ id: ThemeChoice; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

export function themeLabel(choice: ThemeChoice): string {
  return THEME_CHOICES.find((entry) => entry.id === choice)?.label ?? "Auto";
}

// Storage can be missing or blocked; then the theme is Auto.
export function readTheme(storage: Pick<Storage, "getItem"> | null = safeStorage()): ThemeChoice {
  try {
    const saved = storage?.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "auto";
  } catch {
    return "auto";
  }
}

// Changes colours at once: transitions are switched off for two frames so
// nothing fades between the themes.
export function applyTheme(
  choice: ThemeChoice,
  root: HTMLElement = document.documentElement,
  storage: Pick<Storage, "setItem" | "removeItem"> | null = safeStorage(),
): void {
  root.classList.add("theme-switching");
  if (choice === "auto") delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === "auto") storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, choice);
  } catch {
    // The choice still applies for this visit.
  }
  const frame =
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame
      : (callback: () => void) => setTimeout(callback, 16);
  frame(() => frame(() => root.classList.remove("theme-switching")));
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
