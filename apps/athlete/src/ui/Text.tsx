import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import {
  colors,
  fontFamily,
  fontWeight,
  typography,
  type Theme,
  type TypeStyle,
} from '@team-impact/ui-tokens';
import { nativeFont } from './fonts';
import { useTheme } from './theme';

export type TextColor =
  | 'ink'
  | 'secondary'
  | 'muted'
  /** White, for text on a filled colour (action red, a team colour, a photo). */
  | 'onFill'
  | 'onFillMuted'
  /** The red accent: an eyebrow, a count, an error. */
  | 'attention';

export const textColor = (theme: Theme, color: TextColor): string =>
  ({
    ink: theme.text.primary,
    secondary: theme.text.secondary,
    muted: theme.text.muted,
    onFill: colors.white,
    onFillMuted: colors.card.textMuted,
    attention: theme.attention.text,
  })[color];

type Weight = 'regular' | 'medium' | 'semibold';
type DisplaySize = keyof typeof typography.display;
type DecorSize = keyof typeof typography.decor;
type NumeralSize = keyof typeof typography.numeral;

/** Font family for a token weight, or the display face. */
export const fontFor = (weight: Weight | 'display') =>
  weight === 'display' ? nativeFont.display : nativeFont[fontWeight[weight]];

/** A type token as a React Native style (for TextInput and other non-Text hosts). */
export function typeStyle(t: TypeStyle, weight?: Weight): TextStyle {
  return {
    fontFamily:
      t.fontFamily === fontFamily.display
        ? nativeFont.display
        : t.fontFamily === fontFamily.numeral
          ? nativeFont.numeral
          : weight
            ? fontFor(weight)
            : nativeFont[t.fontWeight as 500 | 600 | 700],
    fontSize: t.fontSize,
    lineHeight: t.lineHeight,
    letterSpacing: t.letterSpacing * t.fontSize,
    textTransform: t.uppercase ? 'uppercase' : 'none',
  };
}

export type TextProps = RNTextProps & {
  /**
   * `display` is the title face; `lead` is post body (17), `body` names and copy (16), `small`
   * meta (14), `caption` the floor (13). `label` is chips and nav rows (15), `title` an
   * emphasised single line (18). `decor` is the oversized monogram behind content.
   */
  variant?:
    | 'display'
    | 'decor'
    | 'numeral'
    | 'title'
    | 'lead'
    | 'body'
    | 'label'
    | 'small'
    | 'caption'
    | 'eyebrow';
  /** Size step for `display` (xl–xs; a screen title is at most xl, 40), `decor` and `numeral`. */
  size?: DisplaySize | DecorSize | NumeralSize;
  /** UI weight; ignored for display, decor, numeral and eyebrow. Defaults to the variant's own. */
  weight?: Weight;
  color?: TextColor;
};

const pick = (
  variant: NonNullable<TextProps['variant']>,
  size: DisplaySize | DecorSize | NumeralSize,
) => {
  if (variant === 'display')
    return typography.display[size as DisplaySize] ?? typography.display.md;
  if (variant === 'decor') return typography.decor[size as DecorSize] ?? typography.decor.md;
  if (variant === 'numeral')
    return typography.numeral[size as NumeralSize] ?? typography.numeral.md;
  return typography[variant];
};

/** The only way to render text. Maps the Signing Day type tokens onto React Native styles. */
export function Text({
  variant = 'body',
  size = 'md',
  weight,
  color = 'ink',
  style,
  ...rest
}: TextProps) {
  const theme = useTheme();
  const t = pick(variant, size);
  const decor = variant === 'decor';
  return (
    <RNText
      accessibilityRole={variant === 'display' ? 'header' : undefined}
      aria-hidden={decor || undefined}
      accessibilityElementsHidden={decor || undefined}
      importantForAccessibility={decor ? 'no-hide-descendants' : undefined}
      {...rest}
      style={[
        typeStyle(t, variant === 'eyebrow' ? 'semibold' : weight),
        { color: textColor(theme, color) },
        style,
      ]}
    />
  );
}
