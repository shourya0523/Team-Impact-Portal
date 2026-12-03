import type { CSSProperties, HTMLAttributes } from 'react';

export type CardProps = HTMLAttributes<HTMLDivElement> & {
  /** `reading` is dark glass (tables, forms); `chrome` is light glass (controls, overlays). */
  variant?: 'reading' | 'chrome';
  /** No padding or gap: for tables and panels with their own bars. */
  flush?: boolean;
  /** Blue-to-red lit line along the top edge. */
  lit?: boolean;
  /** Position in a staggered entrance. */
  rise?: number;
};

/** A glass container (radius 10). */
export function Card({
  variant = 'reading',
  flush,
  lit,
  rise,
  className,
  style,
  children,
  ...rest
}: CardProps) {
  const cls = [
    'ti-card ti-glass',
    variant === 'reading' && 'ti-glass--dark',
    flush && 'ti-card--flush',
    rise !== undefined && 'ti-rise',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  const riseStyle = rise !== undefined ? ({ '--i': rise } as CSSProperties) : undefined;
  return (
    <div {...rest} className={cls} style={{ ...riseStyle, ...style }}>
      {lit && <div aria-hidden="true" className="ti-lit" />}
      {children}
    </div>
  );
}
