import {
  useId,
  useState,
  type FormEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { Text } from './ui';

/**
 * Small helpers for the portal's write forms (staff tools, recruiter lists): one busy flag and
 * one error line per action, a labelled textarea, and a form laid out like the drawer content.
 */
/** Fired on `window` after any action saves, so chrome that counts things (the nav) can refresh. */
export const CHANGED = 'ti:changed';

export const useAction = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    return action()
      .then(() => {
        after?.();
        window.dispatchEvent(new Event(CHANGED));
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  return { busy, error, setError, run };
};

export const FormError = ({ children }: { children: ReactNode }) =>
  children ? (
    <Text role="alert" weight="semibold" color="attention">
      {children}
    </Text>
  ) : null;

export const Form = ({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) => (
  <form
    className="ti-stack"
    onSubmit={(e: FormEvent) => {
      e.preventDefault();
      onSubmit();
    }}
  >
    {children}
  </form>
);

/** A row of actions. `end` right-aligns it (the foot of a drawer form). */
export const Actions = ({ children, end }: { children: ReactNode; end?: boolean }) => (
  <div className={`ti-row${end ? ' ti-row--end' : ''}`}>{children}</div>
);

export const Textarea = ({
  label,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className' | 'style'> & {
  label: string;
}) => {
  const id = useId();
  return (
    <div className="ti-field">
      <label className="ti-label" htmlFor={id}>
        {label}
      </label>
      <textarea {...rest} id={id} rows={rest.rows ?? 4} className="ti-input" />
    </div>
  );
};

export const Checkbox = ({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
}) => (
  <label className="ti-check">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
);
