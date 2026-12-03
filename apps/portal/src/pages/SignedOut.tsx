import type { ReactNode } from 'react';
import sideline from '../assets/signed-out-sideline.webp';
import { Card, Logo, Pill, Text, useTheme } from '../ui';

/**
 * The team photo behind every signed-out page (sign-in, sign-up, terms). The default ships in
 * `src/assets` (source and licence in its CREDITS.md); a build can point at another licensed
 * photograph with VITE_SIGNED_OUT_PHOTO_URL.
 */
const PHOTO: string = import.meta.env.VITE_SIGNED_OUT_PHOTO_URL || sideline;

/**
 * Signed-out shell: a glass form over a team photo with a navy wash. The
 * headline is the page's one display title; one word carries the red accent.
 */
export const SignedOut = ({
  headline,
  mark,
  pills,
  note,
  label,
  children,
}: {
  headline: string;
  mark: string;
  pills?: string[];
  /** Quiet line under the hero. */
  note: ReactNode;
  /** Accessible name of the form panel. */
  label: string;
  children: ReactNode;
}) => {
  const { theme } = useTheme();
  const at = headline.indexOf(mark);
  return (
    <div className="ti-signed-out">
      {/* Decorative: the navy wash over it keeps every line of text AA in both themes. */}
      <img className="ti-signed-out__photo" src={PHOTO} alt="" loading="lazy" decoding="async" />
      <div aria-hidden="true" className="ti-signed-out__wash" />
      <div className="ti-signed-out__hero">
        <div className="ti-row ti-row--nowrap">
          <Logo size="sm" variant={theme === 'dark' ? 'dark' : 'light'} />
          <div className="ti-cell-stack">
            <Text as="span" variant="display" size="sm">
              Team Impact
            </Text>
            <Text as="span" weight="semibold" color="act">
              Team IMPACT portal
            </Text>
          </div>
        </div>
        <div className="ti-stack ti-rise">
          <Text variant="display" size="xxl">
            {headline.slice(0, at)}
            <span className="ti-mark">{mark}</span>
            {headline.slice(at + mark.length)}
          </Text>
          {pills && (
            <div className="ti-row">
              {pills.map((p) => (
                <Pill key={p} label={p} tone="act" />
              ))}
            </div>
          )}
        </div>
        <Text variant="caption" color="secondary">
          {note}
        </Text>
      </div>
      <main className="ti-signed-out__side">
        <Card
          flush
          lit
          rise={2}
          variant="reading"
          aria-label={label}
          className="ti-signed-out__form ti-glass--blur"
        >
          {children}
        </Card>
      </main>
    </div>
  );
};
