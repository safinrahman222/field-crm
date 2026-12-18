/**
 * Accessible button with variants. Tap target >=44px (WCAG 2.1 AA / Q5).
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  icon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-brand-100',
  secondary: 'bg-white text-brand-700 border border-brand-600 hover:bg-brand-50',
  danger: 'bg-danger text-white hover:bg-red-800',
  ghost: 'bg-transparent text-ink hover:bg-slate-100',
};

/** Reusable button used across all feature screens. */
export function Button({
  variant = 'primary', loading = false, icon, fullWidth = false, className = '', children, disabled, ...rest
}: ButtonProps) {
  return (
    <button
      type={rest.type ?? 'button'}
      aria-busy={loading}
      disabled={disabled || loading}
      className={`min-h-tap inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 font-semibold
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600
        disabled:cursor-not-allowed disabled:opacity-70 ${VARIANTS[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading ? <span className="animate-spin" aria-hidden="true">◌</span> : icon}
      {children}
    </button>
  );
}
