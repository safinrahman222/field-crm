/** Consistent page title/subtitle/actions header. */
import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  back?: () => void;
}

/** Standard header with optional back button and action slot. */
export function PageHeader({ title, subtitle, actions, back }: PageHeaderProps) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {back && (
          <button type="button" onClick={back} aria-label="Go back"
            className="min-h-tap min-w-tap rounded-xl border border-slate-300 bg-white text-lg text-ink">
            ←
          </button>
        )}
        <div>
          <h1 className="text-xl font-bold text-ink sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
