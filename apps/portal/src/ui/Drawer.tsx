import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';
import { Text } from './Text';

export type DrawerProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * Modal side panel (glass, lit top edge). Esc, the scrim or the close button closes it. While it is
 * open its action is the view's one primary: the page's own primary steps down (see ui.css).
 * It slides in; under reduced motion it only fades.
 */
export function Drawer({ open, title, onClose, children }: DrawerProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    document.body.dataset.drawerOpen = 'true';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      delete document.body.dataset.drawerOpen;
      previous?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      <div className="ti-scrim" data-testid="sheet-scrim" onClick={onClose} />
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
      </div>
    </>
  );
}
