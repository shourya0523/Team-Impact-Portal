import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationTheme } from 'expo-router';
import { useMemo } from 'react';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { RoleProvider } from '@/navigation/role';
import { ThemeProvider, useAppFonts, useTheme, useThemePreference } from '@/ui';

/**
 * Root layout. GestureHandlerRootView must stay at the very top: the athlete card's swipe (and any
 * future gesture) needs it. Screens wait for the brand fonts (Big Shoulders 900, Jersey 25, Plus
 * Jakarta Sans 500/600/700) and the saved theme choice, so nothing flashes in a fallback face or
 * the wrong theme.
 */
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function App() {
  const fontsReady = useAppFonts();
  const theme = useTheme();
  const { ready } = useThemePreference();
  // React Navigation paints its own container behind every screen: give it our ground in both
  // themes, so its default grey never shows through or flashes between screens.
  const navigation = useMemo(() => {
    const base = theme.name === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: theme.ground,
        card: theme.ground,
        text: theme.text.primary,
        border: theme.hairline,
        primary: theme.text.primary,
      },
    };
  }, [theme]);
  if (!fontsReady || !ready) return null;
  return (
    <RoleProvider>
      <NavigationTheme value={navigation}>
        <Stack
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.ground } }}
        />
      </NavigationTheme>
      <StatusBar style={theme.name === 'dark' ? 'light' : 'dark'} />
    </RoleProvider>
  );
}
