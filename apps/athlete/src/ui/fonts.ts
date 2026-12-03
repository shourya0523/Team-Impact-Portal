import { BigShoulders_900Black } from '@expo-google-fonts/big-shoulders/900Black';
import { Jersey25_400Regular } from '@expo-google-fonts/jersey-25/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { useFonts } from 'expo-font';
import { fontWeight } from '@team-impact/ui-tokens';

/**
 * Native font family names are per weight (Android ignores `fontWeight` on custom fonts), so the
 * token weights map to the names the Google Font packages register.
 */
export const nativeFont = {
  display: 'BigShoulders_900Black',
  numeral: 'Jersey25_400Regular',
  [fontWeight.regular]: 'PlusJakartaSans_500Medium',
  [fontWeight.medium]: 'PlusJakartaSans_600SemiBold',
  [fontWeight.semibold]: 'PlusJakartaSans_700Bold',
} as const;

/** Loads Big Shoulders 900, Jersey 25 and Plus Jakarta Sans 500/600/700. */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    BigShoulders_900Black,
    Jersey25_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });
  // A font failure should not brick the app; system fonts are an acceptable fallback.
  return loaded || error !== null;
}
