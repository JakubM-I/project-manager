import { useSyncExternalStore } from 'react';

export type ThemeName = 'light' | 'dark';

const STORAGE_KEY = 'pm-theme';

function readStoredTheme(): ThemeName | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

/** The owner's saved choice, or `null` while the system preference decides. */
let chosen: ThemeName | null = readStoredTheme();

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function currentTheme(): ThemeName {
  return chosen ?? (darkQuery.matches ? 'dark' : 'light');
}

function applyTheme(theme: ThemeName): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

/**
 * The inline script in `index.html` applied the same rule before the first
 * paint; this call only keeps the class and the listeners in step afterwards.
 */
applyTheme(currentTheme());

darkQuery.addEventListener('change', () => {
  // A system switch matters only while the owner has not chosen a theme.
  if (chosen === null) {
    applyTheme(currentTheme());
    notify();
  }
});

/** Switches between light and dark and remembers the choice in this browser. */
export function toggleTheme(): void {
  const next: ThemeName = currentTheme() === 'dark' ? 'light' : 'dark';
  chosen = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // A blocked storage keeps the choice for this visit only.
  }
  applyTheme(next);
  notify();
}

/**
 * The active theme for every screen, so the login card follows the same choice
 * as the panel and the shell's toggle updates all of them.
 */
export function useTheme(): ThemeName {
  return useSyncExternalStore(subscribe, currentTheme, currentTheme);
}
