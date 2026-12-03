import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { PreparedCard } from '../athlete-card/model';
import {
  CARD_WIDTH,
  foilGradient,
  foilSpan,
  holoGradient,
  impact,
  impactFonts,
  impactText,
  type ImpactTextVariant,
} from '../athlete-card/spec';
import teamImpactLogo from '../../assets/team-impact-logo.png';

// Web twin of ../native/ImpactFaces.tsx: same spec, same layout. Keep the two in step.

const c = impact.colors;
const LOGO_ASPECT = 1295 / 1499;

const type = (variant: ImpactTextVariant, k: number): CSSProperties => {
  const t = impactText[variant];
  return {
    margin: 0,
    fontFamily:
      t.face === 'numeral'
        ? impactFonts.web.numeral
        : t.face === 'display'
          ? impactFonts.web.display
          : impactFonts.web.ui,
    fontWeight: t.face === 'display' ? 900 : 'weight' in t ? t.weight : 400,
    fontSize: t.fontSize * k,
    lineHeight: `${t.lineHeight * k}px`,
    letterSpacing: ('letterSpacing' in t ? t.letterSpacing : 0) * k,
    textTransform: 'uppercase' in t && t.uppercase ? 'uppercase' : 'none',
  };
};

const ellipsis: CSSProperties = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};
const absolute = (inset: number): CSSProperties => ({ position: 'absolute', inset });

/**
 * The foil frame: accent, white and the team's light round the card's edge, on a wide layer that
 * slides to and fro (transform only, Web Animations API). Still when `animate` is off.
 */
export function Foil({
  card,
  width,
  height,
  animate,
  children,
}: {
  card: PreparedCard;
  width: number;
  height: number;
  animate: boolean;
  children: ReactNode;
}) {
  const k = width / CARD_WIDTH;
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!animate) return;
    const run = layer.current?.animate?.(
      [{ transform: 'translateX(0)' }, { transform: `translateX(${-width * (foilSpan - 1)}px)` }],
      {
        duration: impact.foilPeriod / 2,
        iterations: Infinity,
        direction: 'alternate',
        easing: 'linear',
      },
    );
    return () => run?.cancel();
  }, [animate, width]);
  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        borderRadius: impact.radius * k,
        overflow: 'hidden',
      }}
    >
      <div
        ref={layer}
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: width * foilSpan,
          backgroundImage: foilGradient(c.accent, card.teamLight),
        }}
      />
      <div
        style={{
          ...absolute(impact.foil * k),
          borderRadius: (impact.radius - impact.foil) * k,
          overflow: 'hidden',
          backgroundColor: c.face,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Holo sheen: an iridescent band that sweeps across now and then. Not drawn when `animate` is off. */
export function Holo({
  width,
  height,
  animate,
}: {
  width: number;
  height: number;
  animate: boolean;
}) {
  const band = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!animate) return;
    const run = band.current?.animate?.(
      [
        {
          transform: `translateX(${-0.2 * width}px)`,
          offset: 0,
          easing: 'cubic-bezier(0.2, 0, 0, 1)',
        },
        { transform: `translateX(${-1.8 * width}px)`, offset: 0.55 },
        { transform: `translateX(${-1.8 * width}px)`, offset: 1 },
      ],
      { duration: impact.holoPeriod, iterations: Infinity },
    );
    return () => run?.cancel();
  }, [animate, width]);
  if (!animate) return null;
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        right: 0,
        height,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      <div
        ref={band}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: width * 3,
          height,
          mixBlendMode: 'screen',
          backgroundImage: holoGradient(),
        }}
      />
    </div>
  );
}

const Logo = ({ size }: { size: number }) => (
  <img
    src={teamImpactLogo}
    alt="Team IMPACT"
    style={{ display: 'block', height: size, width: size * LOGO_ASPECT, flexShrink: 0 }}
  />
);

/** Front: photo window, header (logo, "Impact Card", season, jersey number) and the glass name panel. */
export function FrontFace({ card, width }: { card: PreparedCard; width: number }) {
  const k = width / CARD_WIDTH;
  const shadow = `0 ${1 * k}px ${10 * k}px ${c.textShadow}`;
  const w = impact.window;
  const p = impact.panel;
  return (
    <div style={absolute(0)}>
      <div
        style={{
          ...absolute(w.inset * k),
          borderRadius: w.radius * k,
          overflow: 'hidden',
          backgroundColor: c.face,
          ...(!card.photoUri && {
            backgroundImage: `linear-gradient(160deg, ${card.teamGlow} 0%, ${c.face} 78%)`,
          }),
        }}
      >
        {card.photoUri ? (
          <img
            src={card.photoUri}
            alt=""
            style={{ ...absolute(0), width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <div
            aria-hidden
            style={{
              ...absolute(0),
              bottom: '30%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <span style={{ ...type('initials', k), color: c.hairline }}>{card.initials}</span>
          </div>
        )}
        <div
          style={{
            ...absolute(0),
            backgroundImage: `linear-gradient(180deg, ${c.shadeTop} 0%, ${c.clear} 30%, ${c.shadeMid} 60%, ${c.shadeBottom} 100%)`,
          }}
        />
        <div
          style={{
            ...absolute(0),
            mixBlendMode: 'soft-light',
            backgroundImage: `radial-gradient(110% 80% at 0% 0%, ${card.teamGlow} 0%, ${c.clear} 55%), radial-gradient(110% 80% at 100% 100%, ${card.teamGlow} 0%, ${c.clear} 55%)`,
          }}
        />
        <div
          style={{
            ...absolute(0),
            borderRadius: w.radius * k,
            boxShadow: `inset 0 0 0 1px ${c.hairline}, inset 0 0 ${w.shade * k}px ${c.shadeInner}`,
          }}
        />
      </div>

      <div
        style={{
          position: 'absolute',
          left: impact.header.x * k,
          right: impact.header.numberRight * k,
          top: impact.header.top * k,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: impact.header.gap * k }}>
          <Logo size={impact.header.logo * k} />
          <div>
            <p style={{ ...type('headerTitle', k), color: c.white, textShadow: shadow }}>
              Impact Card
            </p>
            {card.seasonLine && (
              <p style={{ ...type('headerSeason', k), color: c.accent, textShadow: shadow }}>
                {card.seasonLine}
              </p>
            )}
          </div>
        </div>
        {card.jerseyDigits && (
          <span aria-hidden style={{ ...type('jersey', k), color: c.white, textShadow: shadow }}>
            {card.jerseyDigits}
          </span>
        )}
      </div>

      <div
        style={{
          position: 'absolute',
          left: p.inset * k,
          right: p.inset * k,
          bottom: p.inset * k,
          padding: `${p.padY * k}px ${p.padX * k}px`,
          borderRadius: p.radius * k,
          display: 'flex',
          flexDirection: 'column',
          gap: p.gap * k,
          backgroundImage: `linear-gradient(165deg, ${card.teamGlow} 0%, ${c.panelBase} 72%)`,
          boxShadow: `inset 0 1px 0 ${c.panelHighlight}, inset 0 0 0 1px ${c.panelEdge}`,
        }}
      >
        <div>
          <p style={{ ...type('firstName', k), ...ellipsis, color: c.soft }}>{card.firstName}</p>
          <p
            style={{
              ...type('jersey', k),
              fontSize: card.surname.fontSize * k,
              lineHeight: `${card.surname.fontSize * 0.82 * k}px`,
              letterSpacing: card.surname.fontSize * 0.04 * k,
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              ...(card.surname.squeeze && {
                display: 'inline-block',
                transform: `scaleX(${
                  impact.surname.room /
                  ([...card.lastName].length * impact.surname.charWidth * card.surname.fontSize)
                })`,
                transformOrigin: 'left',
              }),
              backgroundImage: `linear-gradient(180deg, ${c.white} 0%, ${c.white} 40%, ${card.teamLight} 100%)`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              color: c.white,
            }}
          >
            {card.lastName}
          </p>
        </div>
        {(card.position || card.teamLabel) && (
          <p style={{ ...type('posLine', k), ...ellipsis, color: c.white }}>
            {card.position && <span style={{ color: c.accent }}>{card.position}</span>}
            {card.position && card.teamLabel ? ' · ' : ''}
            {card.teamLabel}
          </p>
        )}
        {card.cells.length > 0 && (
          <p
            style={{
              ...type('cells', k),
              ...ellipsis,
              color: c.white,
              marginTop: 3 * k,
              paddingTop: p.rule * k,
              borderTop: `1px solid ${c.rule}`,
            }}
          >
            {card.cells.map((cell, i) => (
              <span key={cell.label}>
                {i > 0 && <span style={{ color: c.dot }}> · </span>}
                <span style={{ ...type('cellLabel', k), color: c.soft }}>{cell.label}</span>{' '}
                {cell.value}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

/** Back: solid dark face, white roles, accent labels, ghost jersey number. */
export function BackFace({ card, width }: { card: PreparedCard; width: number }) {
  const k = width / CARD_WIDTH;
  const b = impact.back;
  const chips = [...card.skills, ...card.interests];
  const rows = card.experience.slice(0, card.contact.length > 0 ? 2 : 3);
  const label: CSSProperties = { ...type('backLabel', k), color: c.accent, marginTop: 4 * k };
  const org: CSSProperties = { ...type('org', k), ...ellipsis, color: c.soft };
  return (
    <div
      style={{
        ...absolute(0),
        backgroundImage: `linear-gradient(160deg, ${c.backTop} 0%, ${c.face} 62%)`,
      }}
    >
      {card.jerseyDigits && (
        <span
          aria-hidden
          style={{
            ...type('ghost', k),
            position: 'absolute',
            right: impact.ghost.right * k,
            bottom: impact.ghost.bottom * k,
            color: c.ghost,
          }}
        >
          {card.jerseyDigits}
        </span>
      )}
      <div
        style={{
          position: 'relative',
          height: '100%',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          padding: `${b.padY * k}px ${b.padX * k}px`,
          gap: b.gap * k,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8 * k,
          }}
        >
          <p style={{ ...type('backName', k), ...ellipsis, color: c.white }}>{card.fullName}</p>
          <Logo size={b.logo * k} />
        </div>
        {rows.length > 0 && (
          <>
            <p style={label}>Experience</p>
            {rows.map((entry, i) => (
              <div
                key={`${i}-${entry.role}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2 * k,
                  padding: `${b.row * k}px 0`,
                  borderTop: `1px solid ${c.backRule}`,
                }}
              >
                <p style={{ ...type('role', k), ...ellipsis, color: c.white }}>{entry.role}</p>
                {(entry.organization || entry.period) && (
                  <p style={org}>
                    {[entry.organization, entry.period].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </>
        )}
        {chips.length > 0 && (
          <>
            <p style={label}>Skills</p>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: b.chipGap * k,
                height: b.chip * k,
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              {chips.map((chip, i) => (
                <span
                  key={`${i}-${chip}`}
                  style={{
                    ...type('chip', k),
                    boxSizing: 'border-box',
                    height: b.chip * k,
                    padding: `0 ${b.chipPadX * k}px`,
                    borderRadius: 4 * k,
                    border: `1px solid ${c.chipEdge}`,
                    backgroundColor: c.chip,
                    color: c.white,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {chip}
                </span>
              ))}
            </div>
          </>
        )}
        {card.about && (
          <>
            <p style={label}>{card.about.label}</p>
            <p
              style={{
                ...type('about', k),
                color: c.white,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {card.about.text}
            </p>
          </>
        )}
        {card.contact.length > 0 && (
          <>
            <p style={label}>Contact</p>
            {card.contact.map((line) => (
              <p key={line.label} style={org}>
                <span style={{ color: c.accent }}>{line.label} </span>
                {line.value}
              </p>
            ))}
          </>
        )}
        {card.footer && (
          <p
            style={{
              ...type('footer', k),
              ...ellipsis,
              color: c.soft,
              marginTop: 'auto',
              paddingTop: 8 * k,
              borderTop: `1px solid ${c.backRule}`,
            }}
          >
            {card.footer}
          </p>
        )}
      </div>
    </div>
  );
}
