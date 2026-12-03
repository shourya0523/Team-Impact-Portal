import { File, Paths } from 'expo-file-system';
import { themePreferences, type ThemePreference } from '@team-impact/ui-tokens';

/** iOS and Android: the theme choice is one small file in the app's documents (no new dependency). */
const file = () => new File(Paths.document, 'theme-preference.txt');

const parse = (value: string | null): ThemePreference =>
  themePreferences.find((p) => p === value?.trim()) ?? 'system';

export const loadThemePreference = async (): Promise<ThemePreference> => {
  try {
    const f = file();
    return f.exists ? parse(await f.text()) : 'system';
  } catch {
    return 'system';
  }
};

export const saveThemePreference = (preference: ThemePreference) => {
  try {
    const f = file();
    f.create({ overwrite: true });
    f.write(preference);
  } catch {
    // The choice still applies for this run; it just won't be remembered.
  }
};
