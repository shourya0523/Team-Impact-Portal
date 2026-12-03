import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export type PillProps = {
  label: string;
  /** The dot carries the meaning: `act` (blue) is live or approved, `attention` (red) is critical. */
  tone?: 'neutral' | 'act' | 'attention';
  /** Pulses the dot. */
  live?: boolean;
};

/** The one status style: a glass tag with a dot. */
export function Pill({ label, tone = 'neutral', live }: PillProps) {
  return (
    <span className={`ti-pill ti-pill--${tone}${live ? ' ti-pill--live' : ''}`}>
      <span aria-hidden="true" className="ti-pill__dot" />
      {label}
    </span>
  );
}

/** A number that needs you: the red accent. Used in the nav and beside report totals. */
export function Count({ n, label }: { n: number; label?: string }) {
  return (
    <span className="ti-count" aria-label={label}>
      {n}
    </span>
  );
}

/** Rules and disclaimers live behind this pill, never as a paragraph in the layout. */
export function InfoPill({
  label,
  icon = 'info',
  children,
}: {
  label: string;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <details className="ti-info">
      <summary>
        <Icon name={icon} size={14} />
        {label}
        <Icon name="chevron-down" size={12} />
      </summary>
      <div className="ti-info__body">{children}</div>
    </details>
  );
}
