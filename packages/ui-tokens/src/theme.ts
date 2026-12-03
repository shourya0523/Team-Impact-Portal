import type { ThemeName } from './colors';

/** What the person chose. `system` follows the device setting. */
export const themePreferences = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof themePreferences)[number];

/** The user's choice wins; `system` follows the device, and dark is the default when it says nothing. */
export function resolveTheme(
  preference: ThemePreference | null | undefined,
  system: 'light' | 'dark' | null | undefined,
): ThemeName {
  if (preference === 'light' || preference === 'dark') return preference;
  return system === 'light' ? 'light' : 'dark';
}
