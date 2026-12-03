import { themePreferences, type ThemePreference } from '@team-impact/ui-tokens';

const KEY = 'ti-theme';

/** Web: the theme choice lives in localStorage, like the portal's. */
export const loadThemePreference = async (): Promise<ThemePreference> => {
  try {
    const value = globalThis.localStorage?.getItem(KEY);
    return themePreferences.find((p) => p === value) ?? 'system';
  } catch {
    return 'system';
  }
};

export const saveThemePreference = (preference: ThemePreference) => {
  try {
    globalThis.localStorage?.setItem(KEY, preference);
  } catch {
    // Private mode: the choice still applies for this visit.
  }
};
