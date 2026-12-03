import type { ElementType, HTMLAttributes } from 'react';

export type TextProps = HTMLAttributes<HTMLElement> & {
  /** `title` is 16 bold (panel and section headings), `body` 14, `caption` 13 (meta): nothing smaller. */
  variant?: 'display' | 'title' | 'body' | 'caption' | 'eyebrow';
  /** Display size step; ignored for other variants. `md` (30) is the one page title. */
  size?: 'xxl' | 'md' | 'sm' | 'xs';
  weight?: 'regular' | 'semibold';
  /** `act` is link blue; `attention` is the pale red for errors and critical notes. */
  color?: 'primary' | 'secondary' | 'muted' | 'act' | 'attention';
  /** Element to render. Defaults: h1 for display, p otherwise. */
  as?: ElementType;
  /** Passed through when rendering as a <label>. */
  htmlFor?: string;
};

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

/** The only way to render text. Maps the Signing Day type tokens onto CSS classes. */
export function Text({
  variant = 'body',
  size = 'md',
  weight = 'regular',
  color = 'primary',
  as,
  className,
  ...rest
}: TextProps) {
  const Tag = as ?? (variant === 'display' ? 'h1' : 'p');
  return (
    <Tag
      {...rest}
      className={cx(
        'ti-text',
        variant === 'display' ? `ti-text--display ti-text--display-${size}` : `ti-text--${variant}`,
        (variant === 'body' || variant === 'caption') && `ti-weight--${weight}`,
        `ti-color--${color}`,
        className,
      )}
    />
  );
}
