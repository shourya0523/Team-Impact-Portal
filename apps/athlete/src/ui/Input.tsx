import { useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { Icon, type IconName } from './Icon';
import { makeStyles, useTheme } from './theme';
import { Text, typeStyle } from './Text';

export type InputProps = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  label: string;
  /** Shown under the field on a pale-red tag. Never rely on colour alone. */
  error?: string;
  /** A quiet glyph at the trailing edge that says what goes in (photo, date, place). */
  icon?: IconName;
};

/** Lines a multiline field shows before it scrolls, unless `numberOfLines` says otherwise. */
const LINES = 3;
const ICON = 20;

/**
 * States: default, focused (bright border), error (pale red), disabled. `multiline` grows the box
 * to `numberOfLines` lines of body text.
 */
export function Input({ label, error, icon, editable = true, ...rest }: InputProps) {
  const theme = useTheme();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const lines = rest.multiline ? (rest.numberOfLines ?? LINES) : 0;
  return (
    <View style={styles.wrap}>
      <Text variant="small" weight="semibold" color="secondary">
        {label}
      </Text>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={theme.field.placeholder}
          editable={editable}
          textAlignVertical={rest.multiline ? 'top' : undefined}
          {...rest}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            styles.field,
            lines > 0 && {
              ...styles.multiline,
              minHeight: Math.max(
                layout.buttonHeight.md,
                typography.body.lineHeight * lines + spacing.snug * 2,
              ),
            },
            icon && styles.withIcon,
            focused && styles.focused,
            !!error && styles.error,
            !editable && { opacity: theme.disabledOpacity },
          ]}
        />
        {icon && (
          <View pointerEvents="none" style={styles.icon}>
            <Icon name={icon} size={ICON} color={theme.text.muted} />
          </View>
        )}
      </View>
      {error ? (
        <View style={styles.errorTag} accessibilityLiveRegion="polite">
          <Text variant="caption" weight="semibold" color="attention">
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: { gap: spacing.xs },
  field: {
    ...typeStyle(typography.body),
    lineHeight: undefined,
    minHeight: layout.buttonHeight.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.field.border,
    backgroundColor: t.field.bg,
    color: t.text.primary,
  },
  multiline: {
    lineHeight: typography.body.lineHeight,
    paddingTop: spacing.snug,
    paddingBottom: spacing.snug,
  },
  withIcon: { paddingRight: spacing.md + ICON + spacing.sm },
  icon: {
    position: 'absolute',
    right: spacing.snug + spacing['2xs'],
    top: 0,
    height: layout.buttonHeight.md,
    justifyContent: 'center',
  },
  focused: {
    outlineColor: t.text.primary,
    outlineWidth: 2,
    outlineOffset: 1,
    borderColor: t.text.primary,
  },
  error: { borderColor: t.attention.text },
  errorTag: {
    alignSelf: 'flex-start',
    backgroundColor: t.attention.tint,
    borderWidth: 1,
    borderColor: t.attention.tintBorder,
    borderRadius: radius.tag,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
}));
