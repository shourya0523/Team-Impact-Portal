import { useSyncExternalStore } from 'react';
import {
  resolveTheme,
  themePreferences,
  type ThemeName,
  type ThemePreference,
} from '@team-impact/ui-tokens';

/**
 * Theme choice for the portal. Stored in localStorage under `ti-theme`; `system` (the default)
 * stores nothing and follows prefers-color-scheme through tokens.css. An explicit choice sets
 * `data-theme` on <html>; index.html applies it before first paint so there is no flash.
 */
export const THEME_KEY = 'ti-theme';
const LIGHT = '(prefers-color-scheme: light)';
const listeners = new Set<() => void>();

const storage = () => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export function readThemePreference(): ThemePreference {
  const stored = storage()?.getItem(THEME_KEY);
  return themePreferences.includes(stored as ThemePreference)
    ? (stored as ThemePreference)
    : 'system';
}

export function applyTheme(preference: ThemePreference) {
  const store = storage();
  if (preference === 'system') {
    store?.removeItem(THEME_KEY);
    delete document.documentElement.dataset.theme;
  } else {
    store?.setItem(THEME_KEY, preference);
    document.documentElement.dataset.theme = preference;
  }
  listeners.forEach((notify) => notify());
}

const media = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(LIGHT)
    : null;

const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  const mq = media();
  mq?.addEventListener('change', onChange);
  return () => {
    listeners.delete(onChange);
    mq?.removeEventListener('change', onChange);
  };
};

const snapshot = () => `${readThemePreference()}:${media()?.matches ? 'light' : 'dark'}`;

/** The stored choice, the theme it resolves to, and a setter. */
export function useTheme(): {
  preference: ThemePreference;
  theme: ThemeName;
  setPreference: (p: ThemePreference) => void;
} {
  const [preference, system] = useSyncExternalStore(subscribe, snapshot, () => 'system:dark').split(
    ':',
  ) as [ThemePreference, 'light' | 'dark'];
  return { preference, theme: resolveTheme(preference, system), setPreference: applyTheme };
}
