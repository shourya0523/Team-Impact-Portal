import type { ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  label: string;
  /**
   * `primary` (blue) is the one main action of a view; `danger` (red) only confirms a destructive
   * action; `secondary` is glass; `ghost` is text-only.
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  /** sm = 32 (rows and toolbars), md = 40, lg = 44 (signed-out forms). */
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  /** Fill the row. */
  block?: boolean;
};

/** States: default, hover, pressed (scale), focus-visible, disabled. Filled kinds carry a slow sheen. */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  type = 'button',
  icon,
  block,
  ...rest
}: ButtonProps) {
  const filled = variant === 'primary' || variant === 'danger';
  return (
    <button
      {...rest}
      type={type}
      className={`ti-button ti-button--${variant} ti-button--${size}${block ? ' ti-button--block' : ''}`}
    >
      {icon && <Icon name={icon} />}
      {label}
      {filled && <span aria-hidden="true" className="ti-button__sheen" />}
    </button>
  );
}

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: IconName;
  /** Accessible name; also the tooltip. */
  label: string;
};

export function IconButton({ icon, label, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button {...rest} type={type} aria-label={label} title={label} className="ti-icon-button">
      <Icon name={icon} />
    </button>
  );
}
