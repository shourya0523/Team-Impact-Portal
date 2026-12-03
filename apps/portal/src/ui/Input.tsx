import { useId, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { Icon } from './Icon';

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'style'> & {
  label: string;
  /** Shown under the field on a pale-red tag. Never rely on colour alone. */
  error?: string;
};

/** States: default, focus (blue ring), error, disabled. */
export function Input({ label, error, id, ...rest }: InputProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const errorId = `${inputId}-error`;
  return (
    <div className="ti-field">
      <label className="ti-label" htmlFor={inputId}>
        {label}
      </label>
      <input
        {...rest}
        id={inputId}
        className="ti-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error ? (
        <span id={errorId} role="alert" className="ti-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'style'> & {
  label: string;
};

/** Labelled native select, styled like `Input` (same field, border and focus states). */
export function Select({ label, id, children, ...rest }: SelectProps) {
  const auto = useId();
  const selectId = id ?? auto;
  return (
    <div className="ti-field">
      <label className="ti-label" htmlFor={selectId}>
        {label}
      </label>
      <span className="ti-select">
        <select {...rest} id={selectId} className="ti-input">
          {children}
        </select>
        <Icon name="chevron-down" size={14} />
      </span>
    </div>
  );
}
