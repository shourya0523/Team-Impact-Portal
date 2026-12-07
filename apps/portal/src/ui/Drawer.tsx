import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';
import { Text } from './Text';

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/**
 * Open drawers, oldest first. A confirm can open over a drawer, and only the one on top answers
 * Esc and Tab: otherwise Esc would close both and the lower one's focus trap would pull focus
 * back. Only the top drawer's scrim closes it too, so a click on the outer scrim does nothing
 * while another drawer is open over it.
 */
const openDrawers: string[] = [];
const isTop = (me: string) => openDrawers[openDrawers.length - 1] === me;

export type DrawerProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Fixed action bar under the body (a confirm's Cancel and its one filled button). */
  foot?: ReactNode;
};

/**
 * Modal side panel (glass, lit top edge). Esc, the scrim or the close button closes it; Tab stays
 * inside it and focus returns to where it was. While it is
 * open its action is the view's one primary: the page's own primary steps down (see ui.css).
 * It slides in; under reduced motion it only fades.
 */
export function Drawer({ open, title, onClose, children, foot }: DrawerProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  // Callers usually pass an inline `onClose`, a new function every render. Reading it from a ref
  // keeps the effect below tied to `open` alone: re-running it on each keystroke would pull focus
  // out of the field being typed in.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    openDrawers.push(titleId);
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    document.body.dataset.drawerOpen = 'true';
    const onKey = (e: KeyboardEvent) => {
      if (!isTop(titleId)) return;
      if (e.key === 'Escape') return onCloseRef.current();
      if (e.key !== 'Tab' || !panel.current) return;
      // Focus trap: Tab wraps between the panel's first and last control.
      const stops = panel.current.querySelectorAll<HTMLElement>(FOCUSABLE);
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last) return e.preventDefault();
      const at = document.activeElement;
      const outside = !panel.current.contains(at) || at === panel.current;
      if (e.shiftKey ? at === first || outside : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // Only the drawer on top hands focus back: one closing under another must not pull focus
      // out of the drawer still open over it.
      const wasTop = isTop(titleId);
      openDrawers.splice(openDrawers.indexOf(titleId), 1);
      if (openDrawers.length === 0) delete document.body.dataset.drawerOpen;
      if (wasTop) previous?.focus();
    };
  }, [open, titleId]);

  if (!open) return null;
  return (
    <>
      <div
        className="ti-scrim"
        data-testid="sheet-scrim"
        onClick={() => {
          if (isTop(titleId)) onClose();
        }}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="ti-drawer ti-glass ti-glass--blur"
      >
        <div aria-hidden="true" className="ti-lit" />
        <div className="ti-drawer__head">
          <Text as="h2" id={titleId} variant="title">
            {title}
          </Text>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>
        <div className="ti-drawer__body">{children}</div>
        {foot && <div className="ti-drawer__foot">{foot}</div>}
      </div>
    </>
  );
}
