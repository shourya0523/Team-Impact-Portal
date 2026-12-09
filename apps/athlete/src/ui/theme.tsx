import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  StyleSheet,
  useColorScheme,
  type ImageStyle,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import {
  layout,
  resolveTeamColor,
  teamGlow,
  teamLight,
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
  /**
   * Where the stage light stands across the screen, 0 (left) to 1 (right). The scrolling screen
   * moves it; the ground light and lit edges read it on the UI thread (no re-render).
   */
  light: SharedValue<number>;
  /** The signed-in person's team colour once a screen has learned it (null: the action red). */
  team: string | null;
  setTeam: (color: string | null) => void;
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
  const light = useSharedValue(LIGHT_REST);
  const [preference, setPref] = useState<ThemePreference>('system');
  const [ready, setReady] = useState(false);
  const [team, setTeam] = useState<string | null>(null);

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
    () => ({ theme: themes[name], preference, setPreference, light, ready, team, setTeam }),
    [name, preference, setPreference, light, ready, team],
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

/** Where the light rests before anything scrolls: left of centre, as in the mock-ups. */
export const LIGHT_REST = 0.3;
/** How far the light swings either side of centre, and how many points of scroll make a radian. */
const LIGHT_SWING = 0.38;
const LIGHT_PERIOD = 170;
const LIGHT_PHASE = Math.asin((LIGHT_REST - 0.5) / LIGHT_SWING);

/** The light's position for a scroll offset: it drifts sideways and back as the screen moves. */
export const lightAt = (scrollY: number) => {
  'worklet';
  return 0.5 + LIGHT_SWING * Math.sin(scrollY / LIGHT_PERIOD + LIGHT_PHASE);
};

/**
 * The colour that lights the app: the team's own, lifted (dark) or deepened (light) until it shows
 * on the ground. Until a screen has told the theme which team this is, brand navy (never red).
 */
export const useTeamLight = () => {
  const { theme, team } = useThemeState();
  return useMemo(() => teamLight(team, theme.ground), [team, theme.ground]);
};

/**
 * Everything the stage needs: the team light (lit edges, rings), the team glow (the stadium light
 * across the top of the ground, the card's halo) and the accent (eyebrows, one title word).
 */
export const useStage = () => {
  const { theme, team } = useThemeState();
  return useMemo(
    () => ({
      light: teamLight(team, theme.ground),
      glow: teamGlow(team, theme.stage.teamGlow),
      accent: theme.stage.accent,
      accentGlow: theme.stage.accentGlow,
    }),
    [team, theme],
  );
};

/**
 * A screen that already holds its team's colour (roster, card, profile) hands it to the theme, so
 * lit edges and the ground light use it from then on. No request is made for it.
 */
export const useLightTeam = (color: string | null | undefined) => {
  const { setTeam } = useThemeState();
  useEffect(() => {
    if (color !== undefined) setTeam(color ? resolveTeamColor(color) : null);
  }, [color, setTeam]);
};

/**
 * A stylesheet that follows the theme: built once per theme and reused, so a theme switch costs
 * one `StyleSheet.create` per file and nothing on later renders.
 */
/**
 * A sheet of named styles. React Native 0.88 dropped `StyleSheet.NamedStyles` (its replacement is
 * internal), so this is the same shape from public types: it keeps `'row'` from widening to string.
 */
export type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

export function makeStyles<T extends NamedStyles<T>>(factory: (theme: Theme) => T) {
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

/** Glass panel (mock-up SURF): translucent white with a hairline and a lit top edge. No blur. */
export const panel = (theme: Theme): ViewStyle => ({
  backgroundColor: theme.stage.panel,
  borderWidth: 1,
  borderColor: theme.stage.panelEdge,
  boxShadow: [
    { offsetX: 0, offsetY: 1, blurRadius: 0, color: theme.stage.panelHighlight, inset: true },
  ],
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
export const chrome = (theme: Theme, kind: 'bar' | 'tab' = 'tab'): ViewStyle =>
  Platform.OS === 'web'
    ? ({
        backgroundColor: kind === 'bar' ? theme.stage.bar : theme.stage.tabBar,
        backdropFilter: `blur(${layout.blur}px) saturate(${layout.saturate})`,
      } as ViewStyle)
    : { backgroundColor: theme.wash.strong };

/**
 * A CSS gradient as a view background: `backgroundImage` on web, React Native's own gradient
 * support on native. Static paint, no extra view library.
 */
export const gradient = (css: string): ViewStyle =>
  Platform.OS === 'web'
    ? ({ backgroundImage: css } as ViewStyle)
    : { experimental_backgroundImage: css };
