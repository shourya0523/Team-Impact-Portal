import { useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { makeStyles, useTheme } from './theme';
import { Text, typeStyle } from './Text';

export type InputProps = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  label: string;
  /** Shown under the field on a pale-red tag. Never rely on colour alone. */
  error?: string;
};

/** States: default, focused (bright border), error (pale red), disabled. */
export function Input({ label, error, editable = true, ...rest }: InputProps) {
  const theme = useTheme();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text variant="small" weight="semibold" color="secondary">
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={theme.field.placeholder}
        editable={editable}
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
          focused && styles.focused,
          !!error && styles.error,
          !editable && { opacity: theme.disabledOpacity },
        ]}
      />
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
