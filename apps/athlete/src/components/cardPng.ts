import type { CardFace } from '@team-impact/contracts';
import { getAssetByID } from '@react-native/assets-registry/registry';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  foilGradient,
  foilSpan,
  impact,
  impactFonts,
  impactText,
  prepareCard,
  teamImpactLogo,
  type CardSide,
  type ImpactTextVariant,
  type PreparedCard,
} from '@team-impact/ui-primitives/native';
import { exportCardData } from '@/components/cardExport';

/**
 * Web-only PNG export of either card face (TI-114), drawn straight onto a <canvas> to the same
 * spec as the flat card face (`AthleteCardFace` / `ImpactFaces`): the foil frame, the photo window
 * with its shade and the team's glow, the header and the glass name panel on the front; the dark
 * readable back. The foil is drawn still and there is no holo sheen, tilt or shine, so no motion
 * effect can end up in the image. Native apps capture the flat face itself (`cardShare.ts`).
 *
 * Callers pass a face from `POST /cards/me/export`, which never carries contact details and only
 * exists for athletes' published cards, so a child's or teen's profile can't end up in an export.
 */

const W = CARD_WIDTH;
const H = CARD_HEIGHT;
const c = impact.colors;
const LOGO_ASPECT = 1295 / 1499;
/** The face inside the foil frame. */
const F = impact.foil;
const IW = W - F * 2;
const IH = H - F * 2;

type Ctx = CanvasRenderingContext2D;
type Stops = readonly (readonly [number, string])[];

const family = (variant: ImpactTextVariant) => {
  const face = impactText[variant].face;
  if (face === 'numeral') return `${impactFonts.native.numeral}, ${impactFonts.web.numeral}`;
  if (face === 'display') return `${impactFonts.native.display}, ${impactFonts.web.display}`;
  const t = impactText[variant];
  const native =
    'weight' in t && t.weight === 500 ? impactFonts.native.ui500 : impactFonts.native.ui700;
  return `${native}, ${impactFonts.web.ui}`;
};

const font = (variant: ImpactTextVariant, size?: number) => {
  const t = impactText[variant];
  const weight = t.face === 'display' ? 900 : 'weight' in t ? t.weight : 400;
  return `${weight} ${size ?? t.fontSize}px ${family(variant)}`;
};

interface TextOptions {
  variant: ImpactTextVariant;
  color: string | CanvasGradient;
  maxWidth: number;
  align?: CanvasTextAlign;
  size?: number;
  lineHeight?: number;
  spacing?: number;
  shadow?: boolean;
}

/** Sets the font and returns the line as drawn (capitals, cut with "…" to `maxWidth`). */
const fit = (ctx: Ctx, value: string, o: TextOptions) => {
  const t = impactText[o.variant];
  ctx.font = font(o.variant, o.size);
  if ('letterSpacing' in ctx)
    ctx.letterSpacing = `${o.spacing ?? ('letterSpacing' in t ? t.letterSpacing : 0)}px`;
  let line = 'uppercase' in t && t.uppercase ? value.toUpperCase() : value;
  if (ctx.measureText(line).width > o.maxWidth) {
    const chars = [...line];
    while (chars.length > 1 && ctx.measureText(`${chars.join('').trimEnd()}…`).width > o.maxWidth) {
      chars.pop();
    }
    line = `${chars.join('').trimEnd()}…`;
  }
  return line;
};

/** One line whose line box starts at `top`; returns the width drawn. */
const text = (ctx: Ctx, value: string, x: number, top: number, o: TextOptions) => {
  const line = fit(ctx, value, o);
  const lh = o.lineHeight ?? impactText[o.variant].lineHeight;
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? 'left';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = o.shadow ? c.textShadow : 'transparent';
  ctx.shadowBlur = o.shadow ? 10 : 0;
  ctx.shadowOffsetY = o.shadow ? 1 : 0;
  ctx.fillText(line, x, top + lh / 2);
  ctx.shadowColor = 'transparent';
  return ctx.measureText(line).width;
};

/** Runs of differently coloured text on one line (e.g. "Midfielder · Tufts Women's Soccer"). */
const runs = (
  ctx: Ctx,
  parts: readonly { value: string; color: string; variant: ImpactTextVariant }[],
  x: number,
  top: number,
  maxWidth: number,
) => {
  let at = x;
  for (const part of parts) {
    const room = x + maxWidth - at;
    if (room <= 0) break;
    at += text(ctx, part.value, at, top, {
      variant: part.variant,
      color: part.color,
      maxWidth: room,
    });
  }
};

/** A CSS `linear-gradient(<deg>)` over a box, as a canvas gradient. */
const linear = (
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  deg: number,
  stops: Stops,
) => {
  const a = (deg * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const half = Math.abs((w / 2) * dx) + Math.abs((h / 2) * dy);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const g = ctx.createLinearGradient(
    cx - dx * half,
    cy - dy * half,
    cx + dx * half,
    cy + dy * half,
  );
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  return g;
};

/** A CSS `radial-gradient(<rx> <ry> at <cx> <cy>)` (an ellipse) filled over a box. */
const ellipse = (
  ctx: Ctx,
  box: { x: number; y: number; w: number; h: number },
  centre: { x: number; y: number },
  rx: number,
  ry: number,
  stops: Stops,
) => {
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.translate(centre.x, centre.y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
};

const rounded = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};

/** The foil frame (still) and the dark face inside it; leaves the context clipped to the face. */
const frame = (ctx: Ctx, card: PreparedCard) => {
  rounded(ctx, 0, 0, W, H, impact.radius);
  ctx.clip();
  // The same layer the live card slides, at rest: `foilSpan` cards wide from the left edge.
  const stops = [...foilStops(card)];
  ctx.fillStyle = linear(ctx, 0, 0, W * foilSpan, H, 115, stops);
  ctx.fillRect(0, 0, W, H);
  rounded(ctx, F, F, IW, IH, impact.radius - F);
  ctx.clip();
  ctx.fillStyle = c.face;
  ctx.fillRect(F, F, IW, IH);
};

/** The foil's colour stops, read back from the shared CSS gradient so the two can't drift. */
const foilStops = (card: PreparedCard): Stops => {
  const css = foilGradient(c.accent, card.teamLight);
  const body = css.slice(css.indexOf(',') + 1, css.lastIndexOf(')'));
  return body.split(/,(?![^(]*\))/).map((part) => {
    const m = part.trim().match(/^(.*)\s+([\d.]+)%$/);
    return [Number(m?.[2] ?? 0) / 100, (m?.[1] ?? part).trim()] as const;
  });
};

const drawImageCover = (
  ctx: Ctx,
  image: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) => {
  const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(
    image,
    (image.naturalWidth - sw) / 2,
    (image.naturalHeight - sh) / 2,
    sw,
    sh,
    x,
    y,
    w,
    h,
  );
};

const drawFront = (
  ctx: Ctx,
  card: PreparedCard,
  photo: HTMLImageElement | null,
  logo: HTMLImageElement | null,
) => {
  const w = impact.window;
  const box = { x: F + w.inset, y: F + w.inset, w: IW - w.inset * 2, h: IH - w.inset * 2 };

  // Photo window.
  ctx.save();
  rounded(ctx, box.x, box.y, box.w, box.h, w.radius);
  ctx.clip();
  if (photo) drawImageCover(ctx, photo, box.x, box.y, box.w, box.h);
  else {
    ctx.fillStyle = linear(ctx, box.x, box.y, box.w, box.h, 160, [
      [0, card.teamGlow],
      [0.78, c.face],
    ]);
    ctx.fillRect(box.x, box.y, box.w, box.h);
    text(
      ctx,
      card.initials,
      box.x + box.w / 2,
      box.y + (box.h * 0.7 - impactText.initials.lineHeight) / 2,
      {
        variant: 'initials',
        color: c.hairline,
        maxWidth: box.w,
        align: 'center',
      },
    );
  }
  ctx.fillStyle = linear(ctx, box.x, box.y, box.w, box.h, 180, [
    [0, c.shadeTop],
    [0.3, c.clear],
    [0.6, c.shadeMid],
    [1, c.shadeBottom],
  ]);
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.globalCompositeOperation = 'soft-light';
  const glow: Stops = [
    [0, card.teamGlow],
    [0.55, c.clear],
  ];
  ellipse(ctx, box, { x: box.x, y: box.y }, box.w * 1.1, box.h * 0.8, glow);
  ellipse(ctx, box, { x: box.x + box.w, y: box.y + box.h }, box.w * 1.1, box.h * 0.8, glow);
  ctx.globalCompositeOperation = 'source-over';
  // Inner shade and hairline.
  ctx.beginPath();
  ctx.rect(box.x - 100, box.y - 100, box.w + 200, box.h + 200);
  ctx.roundRect(box.x, box.y, box.w, box.h, w.radius);
  ctx.shadowColor = c.shadeInner;
  ctx.shadowBlur = w.shade;
  ctx.fillStyle = c.face;
  ctx.fill('evenodd');
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.strokeStyle = c.hairline;
  rounded(ctx, box.x, box.y, box.w, box.h, w.radius);
  ctx.stroke();
  ctx.restore();

  // Header: logo, "Impact Card" and the season, jersey number on the right.
  const hd = impact.header;
  const mid = F + hd.top + impactText.jersey.lineHeight / 2;
  const left = F + hd.x;
  if (logo) ctx.drawImage(logo, left, mid - hd.logo / 2, hd.logo * LOGO_ASPECT, hd.logo);
  const textLeft = left + hd.logo * LOGO_ASPECT + hd.gap;
  const block =
    impactText.headerTitle.lineHeight + (card.seasonLine ? impactText.headerSeason.lineHeight : 0);
  const numberRight = F + IW - hd.numberRight;
  text(ctx, 'Impact Card', textLeft, mid - block / 2, {
    variant: 'headerTitle',
    color: c.white,
    maxWidth: numberRight - textLeft,
    shadow: true,
  });
  if (card.seasonLine) {
    text(ctx, card.seasonLine, textLeft, mid - block / 2 + impactText.headerTitle.lineHeight, {
      variant: 'headerSeason',
      color: c.accent,
      maxWidth: numberRight - textLeft,
      shadow: true,
    });
  }
  if (card.jerseyDigits) {
    text(ctx, card.jerseyDigits, numberRight, F + hd.top, {
      variant: 'jersey',
      color: c.white,
      maxWidth: IW / 2,
      align: 'right',
      shadow: true,
    });
  }

  // Glass name panel, laid out from the bottom up.
  const p = impact.panel;
  const surnameLine = card.surname.fontSize * 0.82;
  const cellsBlock =
    card.cells.length > 0 ? p.gap + 3 + p.rule + 1 + impactText.cells.lineHeight : 0;
  const posBlock = card.position || card.teamLabel ? p.gap + impactText.posLine.lineHeight : 0;
  const ph = p.padY * 2 + impactText.firstName.lineHeight + surnameLine + posBlock + cellsBlock;
  const px = F + p.inset;
  const pw = IW - p.inset * 2;
  const py = F + IH - p.inset - ph;
  ctx.save();
  rounded(ctx, px, py, pw, ph, p.radius);
  ctx.fillStyle = linear(ctx, px, py, pw, ph, 165, [
    [0, card.teamGlow],
    [0.72, c.panelBase],
  ]);
  ctx.fill();
  ctx.clip();
  ctx.lineWidth = 2;
  ctx.strokeStyle = c.panelEdge;
  ctx.stroke();
  ctx.fillStyle = c.panelHighlight;
  ctx.fillRect(px, py, pw, 1);
  ctx.restore();

  const x = px + p.padX;
  const room = pw - p.padX * 2;
  let y = py + p.padY;
  text(ctx, card.firstName, x, y, { variant: 'firstName', color: c.soft, maxWidth: room });
  y += impactText.firstName.lineHeight;
  const size = card.surname.fontSize;
  ctx.save();
  const surname = fit(ctx, card.lastName, {
    variant: 'jersey',
    color: c.white,
    maxWidth: Infinity,
    size,
    spacing: size * 0.04,
  });
  const natural = ctx.measureText(surname.toUpperCase()).width;
  if (natural > room) {
    ctx.translate(x, 0);
    ctx.scale(room / natural, 1);
    ctx.translate(-x, 0);
  }
  ctx.fillStyle = linear(ctx, x, y, room, surnameLine, 180, [
    [0, c.white],
    [0.4, c.white],
    [1, card.teamLight],
  ]);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(surname.toUpperCase(), x, y + size * 0.8);
  ctx.restore();
  y += surnameLine;
  if (posBlock) {
    y += p.gap;
    const parts = [
      ...(card.position
        ? [{ value: card.position, color: c.accent, variant: 'posLine' as const }]
        : []),
      ...(card.position && card.teamLabel
        ? [{ value: ' · ', color: c.white, variant: 'posLine' as const }]
        : []),
      ...(card.teamLabel
        ? [{ value: card.teamLabel, color: c.white, variant: 'posLine' as const }]
        : []),
    ];
    runs(ctx, parts, x, y, room);
    y += impactText.posLine.lineHeight;
  }
  if (cellsBlock) {
    y += p.gap + 3;
    ctx.fillStyle = c.rule;
    ctx.fillRect(x, y, room, 1);
    y += 1 + p.rule;
    runs(
      ctx,
      card.cells.flatMap((cell, i) => [
        ...(i > 0 ? [{ value: ' · ', color: c.dot, variant: 'cells' as const }] : []),
        { value: `${cell.label} `, color: c.soft, variant: 'cellLabel' as const },
        { value: cell.value, color: c.white, variant: 'cells' as const },
      ]),
      x,
      y,
      room,
    );
  }
};

const drawBack = (ctx: Ctx, card: PreparedCard, logo: HTMLImageElement | null) => {
  const b = impact.back;
  ctx.fillStyle = linear(ctx, F, F, IW, IH, 160, [
    [0, c.backTop],
    [0.62, c.face],
  ]);
  ctx.fillRect(F, F, IW, IH);
  if (card.jerseyDigits) {
    const g = impactText.ghost;
    text(
      ctx,
      card.jerseyDigits,
      F + IW - impact.ghost.right,
      F + IH - impact.ghost.bottom - g.lineHeight,
      {
        variant: 'ghost',
        color: c.ghost,
        maxWidth: IW * 2,
        align: 'right',
      },
    );
  }
  const x = F + b.padX;
  const room = IW - b.padX * 2;
  let y = F + b.padY;
  const logoW = b.logo * LOGO_ASPECT;
  text(ctx, card.fullName, x, y, {
    variant: 'backName',
    color: c.white,
    maxWidth: room - logoW - 8,
  });
  if (logo)
    ctx.drawImage(
      logo,
      x + room - logoW,
      y + (impactText.backName.lineHeight - b.logo) / 2,
      logoW,
      b.logo,
    );
  y += impactText.backName.lineHeight;
  const label = (value: string) => {
    y += b.gap + 4;
    text(ctx, value, x, y, { variant: 'backLabel', color: c.accent, maxWidth: room });
    y += impactText.backLabel.lineHeight;
  };
  const rows = card.experience.slice(0, card.contact.length > 0 ? 2 : 3);
  if (rows.length > 0) {
    label('Experience');
    for (const entry of rows) {
      y += b.gap;
      ctx.fillStyle = c.backRule;
      ctx.fillRect(x, y, room, 1);
      y += 1 + b.row;
      text(ctx, entry.role, x, y, { variant: 'role', color: c.white, maxWidth: room });
      y += impactText.role.lineHeight;
      const org = [entry.organization, entry.period].filter(Boolean).join(' · ');
      if (org) {
        y += 2;
        text(ctx, org, x, y, { variant: 'org', color: c.soft, maxWidth: room });
        y += impactText.org.lineHeight;
      }
      y += b.row;
    }
  }
  const chips = [...card.skills, ...card.interests];
  if (chips.length > 0) {
    label('Skills');
    y += b.gap;
    let cx = x;
    for (const chip of chips) {
      const value = fit(ctx, chip, {
        variant: 'chip',
        color: c.white,
        maxWidth: room - b.chipPadX * 2,
      });
      const cw = ctx.measureText(value).width + b.chipPadX * 2 + 2;
      if (cx > x && cx + cw > x + room) break;
      rounded(ctx, cx + 0.5, y + 0.5, cw - 1, b.chip - 1, 4);
      ctx.fillStyle = c.chip;
      ctx.fill();
      ctx.strokeStyle = c.chipEdge;
      ctx.lineWidth = 1;
      ctx.stroke();
      text(ctx, value, cx + b.chipPadX + 1, y + (b.chip - impactText.chip.lineHeight) / 2, {
        variant: 'chip',
        color: c.white,
        maxWidth: room,
      });
      cx += cw + b.chipGap;
    }
    y += b.chip;
  }
  const footerTop = F + IH - b.padY - impactText.footer.lineHeight - 8 - 1;
  if (card.about) {
    label(card.about.label);
    y += b.gap;
    ctx.font = font('about');
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    const words = card.about.text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (current && ctx.measureText(next).width > room) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    const shown = lines.slice(0, 2);
    if (lines.length > 2) shown[1] = `${shown[1]} ${lines.slice(2).join(' ')}`;
    for (const line of shown) {
      if (y + impactText.about.lineHeight > footerTop) break;
      text(ctx, line, x, y, { variant: 'about', color: c.white, maxWidth: room });
      y += impactText.about.lineHeight;
    }
  }
  if (card.footer) {
    ctx.fillStyle = c.backRule;
    ctx.fillRect(x, footerTop, room, 1);
    text(ctx, card.footer, x, footerTop + 1 + 8, {
      variant: 'footer',
      color: c.soft,
      maxWidth: room,
    });
  }
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Couldn’t draw the card'));
    image.src = src;
  });

/**
 * The photo as a data URL, so the canvas stays exportable. A photo served without CORS can't be
 * read; the card then shows initials, as it does with no photo.
 */
const photoDataUrl = async (url: string | null) => {
  if (!url) return null;
  try {
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
};

/** The bundled logo's URL on the web (Metro registers images as asset ids). */
const logoUrl = () => {
  const source: unknown = teamImpactLogo;
  if (typeof source === 'string') return source;
  if (source && typeof source === 'object' && 'uri' in source && typeof source.uri === 'string') {
    return source.uri;
  }
  if (typeof source !== 'number') return null;
  const asset = getAssetByID(source);
  if (!asset) return null;
  const scale = asset.scales?.[0] && asset.scales[0] !== 1 ? `@${asset.scales[0]}x` : '';
  return `${asset.httpServerLocation}/${asset.name}${scale}.${asset.type}`;
};

/** Waits (briefly) for the card's faces so nothing is drawn in a fallback font. */
const fontsReady = async () => {
  try {
    await Promise.race([
      Promise.all([
        document.fonts?.load(font('jersey', 40)),
        document.fonts?.load(font('backName')),
        document.fonts?.load(font('posLine')),
      ]),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Fallback fonts are fine.
  }
};

/** Renders one face at `scale`× and resolves a PNG data URL. Web only. */
export const cardPng = async (face: CardFace, side: CardSide = 'front', scale = 3) => {
  const card = prepareCard(exportCardData(face));
  const photoUrl = side === 'front' ? await photoDataUrl(card.photoUri) : null;
  const logoSrc = logoUrl();
  const [photo, logo] = await Promise.all([
    photoUrl ? loadImage(photoUrl).catch(() => null) : Promise.resolve(null),
    logoSrc ? loadImage(logoSrc).catch(() => null) : Promise.resolve(null),
    fontsReady(),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas isn’t available here');
  ctx.scale(scale, scale);
  frame(ctx, card);
  if (side === 'front') drawFront(ctx, card, photo, logo);
  else drawBack(ctx, card, logo);
  return canvas.toDataURL('image/png');
};

/** Saves a data URL as a file through a temporary download link. Web only. */
export const download = (dataUrl: string, fileName: string) => {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
};
