import type { ReactNode } from 'react';
import { Button } from './Button';
import { Drawer } from './Drawer';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** One consequence of confirming: `lose` is what goes (red), `keep` what stays (blue), `note` the rest. */
export type Effect = { tone: 'lose' | 'keep' | 'note'; text: string; icon?: IconName };

const EFFECT_ICON: Record<Effect['tone'], IconName> = {
  lose: 'x-circle',
  keep: 'check-circle',
  note: 'info',
};

export type ConfirmProps = {
  open: boolean;
  /** The question, e.g. "Delete Fall interns?". */
  title: string;
  effects: Effect[];
  /** Label of the red button, e.g. "Delete list". */
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** Anything the confirm needs first, under the effects (e.g. the password again). */
  children?: ReactNode;
};

/**
 * The one destructive confirm: a side panel listing what happens, a ghost Cancel and the red
 * confirm, which is the only filled button in the view while it is open.
 */
export function Confirm({
  open,
  title,
  effects,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy,
  error,
  onConfirm,
  onCancel,
  children,
}: ConfirmProps) {
  return (
    <Drawer
      open={open}
      title={title}
      onClose={onCancel}
      foot={
        <>
          <Button label={cancelLabel} variant="ghost" onClick={onCancel} />
          <Button label={confirmLabel} variant="danger" disabled={busy} onClick={onConfirm} />
        </>
      }
    >
      <ul className="ti-effects">
        {effects.map((e) => (
          <li key={e.text} className={`ti-effect ti-effect--${e.tone}`}>
            <Icon name={e.icon ?? EFFECT_ICON[e.tone]} />
            <span>{e.text}</span>
          </li>
        ))}
      </ul>
      {children}
      {error && (
        <Text role="alert" weight="semibold" color="attention">
          {error}
        </Text>
      )}
    </Drawer>
  );
}
