import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, useColorScheme, type ViewStyle } from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import {
  layout,
  resolveTheme,
  themes,
  type Theme,
  type ThemeName,
  type ThemePreference,
} from '@team-impact/ui-tokens';
import { loadThemePreference, saveThemePreference } from './themeStore';

type ThemeState = {
  theme: Theme;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  /** 0 to 1, moved by the scrolling screen; lit edges read it on the UI thread (no re-render). */
  light: SharedValue<number>;
  /** False until the saved choice is read, so the app never flashes the wrong theme. */
  ready: boolean;
};

const ThemeContext = createContext<ThemeState | null>(null);

/**
 * System / Light / Dark. The saved choice wins; `system` follows the device and dark is the
 * default. Colours come from the same `themes` objects the portal's tokens.css is generated from.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const light = useSharedValue(0.3);
  const [preference, setPref] = useState<ThemePreference>('system');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void loadThemePreference().then((saved) => {
      setPref(saved);
      setReady(true);
    });
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPref(next);
    saveThemePreference(next);
  }, []);

  const name = resolveTheme(preference, system === 'light' ? 'light' : 'dark');
  const value = useMemo(
    () => ({ theme: themes[name], preference, setPreference, light, ready }),
    [name, preference, setPreference, light, ready],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

const useThemeState = () => {
  const state = useContext(ThemeContext);
  if (!state) throw new Error('useTheme needs a ThemeProvider above it');
  return state;
};

/** The colours of the theme in use. Every colour in the app comes through here. */
export const useTheme = () => useThemeState().theme;

export const useThemePreference = () => {
  const { preference, setPreference, ready } = useThemeState();
  return { preference, setPreference, ready };
};

export const useScrollLight = () => useThemeState().light;

/**
 * A stylesheet that follows the theme: built once per theme and reused, so a theme switch costs
 * one `StyleSheet.create` per file and nothing on later renders.
 */
export function makeStyles<T extends StyleSheet.NamedStyles<T>>(factory: (theme: Theme) => T) {
  const cache: Partial<Record<ThemeName, T>> = {};
  return (): T => {
    const theme = useTheme();
    return (cache[theme.name] ??= StyleSheet.create(factory(theme)));
  };
}

/** Reading surface (cards, rows): dark glass, no blur, so long lists stay cheap. */
export const reading = (theme: Theme): ViewStyle => ({
  backgroundColor: theme.glass.dark.top,
  borderWidth: 1,
  borderColor: theme.glass.dark.border,
});

/** Controls: light glass, no blur. */
export const control = (theme: Theme): ViewStyle => ({
  backgroundColor: theme.glass.light.top,
  borderWidth: 1,
  borderColor: theme.glass.light.border,
});

/**
 * Chrome and overlays (tab bar, sheets): the one place blur is used, and only on web where the
 * compositor does it. Native gets a near-opaque wash instead of a live blur.
 */
export const chrome = (theme: Theme): ViewStyle => ({
  backgroundColor: theme.wash.strong,
  ...(Platform.OS === 'web'
    ? ({
        backdropFilter: `blur(${layout.blur}px) saturate(${layout.saturate})`,
      } as ViewStyle)
    : null),
});
