import { Stack } from 'expo-router';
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
  if (!fontsReady || !ready) return null;
  return (
    <RoleProvider>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.ground } }}
      />
      <StatusBar style={theme.name === 'dark' ? 'light' : 'dark'} />
    </RoleProvider>
  );
}
