import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './Button';

export type RowMenuItem = {
  label: string;
  /** Full accessible name when the label alone is ambiguous in a table ("Archive Women's Soccer"). */
  name?: string;
  disabled?: boolean;
  onSelect: () => void;
};

/** Overflow menu for a table row: rows show at most two actions, the rest live here. */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const wrap = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLSpanElement>(null);
  // Where the open menu sits: fixed under its button and rendered on the body, so a table card
  // never clips, offsets or scrolls for it.
  const [at, setAt] = useState<CSSProperties | null>(null);
  const open = at !== null;
  const setOpen = (on: boolean) => {
    const r = on ? wrap.current?.getBoundingClientRect() : null;
    setAt(r ? { top: r.bottom, right: window.innerWidth - r.right } : null);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const close = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('scroll', close, true);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  return (
    <span ref={wrap} className="ti-rowmenu">
      <IconButton
        icon="more"
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {open &&
        createPortal(
          <span
            ref={menu}
            role="menu"
            className="ti-menu ti-menu--row ti-glass ti-glass--blur"
            style={at}
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                aria-label={item.name}
                disabled={item.disabled}
                className="ti-menu__item"
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            ))}
          </span>,
          document.body,
        )}
    </span>
  );
}
