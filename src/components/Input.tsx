/** Labelled form controls with inline validation messages and ARIA wiring. */
import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes, type ReactNode } from 'react';

interface FieldWrapProps {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

function FieldWrap({ label, error, hint, children }: FieldWrapProps) {
  return (
    <label className="block w-full">
      <span className="mb-1 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-xs font-medium text-danger">{error}</span>}
    </label>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

/** Text input with label + validation error. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, className = '', ...rest }, ref,
) {
  return (
    <FieldWrap label={label} error={error} hint={hint}>
      <input
        ref={ref}
        aria-invalid={Boolean(error)}
        className={`min-h-tap w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-ink
          focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 ${className}`}
        {...rest}
      />
    </FieldWrap>
  );
});

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string;
  options: { value: string; label: string }[];
}

/** Select dropdown with labelled options. */
export function Select({ label, error, options, className = '', ...rest }: SelectProps) {
  return (
    <FieldWrap label={label} error={error}>
      <select
        aria-invalid={Boolean(error)}
        className={`min-h-tap w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-ink
          focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 ${className}`}
        {...rest}
      >
        <option value="">— Select —</option>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </FieldWrap>
  );
}

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  error?: string;
}

/** Multi-line text area for notes and remarks. */
export function Textarea({ label, error, className = '', ...rest }: TextareaProps) {
  return (
    <FieldWrap label={label} error={error}>
      <textarea
        aria-invalid={Boolean(error)}
        className={`w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-ink
          focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 ${className}`}
        rows={3}
        {...rest}
      />
    </FieldWrap>
  );
}
