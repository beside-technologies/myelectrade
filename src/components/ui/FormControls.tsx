import React from 'react';
import { FileText, Upload } from 'lucide-react';

export const INPUT_CLASS =
  'h-10 w-full rounded-lg border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted/65 transition-colors hover:border-ink-muted/50 disabled:cursor-not-allowed disabled:bg-surface-soft disabled:opacity-60';

export const TEXTAREA_CLASS =
  'w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/65 transition-colors hover:border-ink-muted/50 disabled:cursor-not-allowed disabled:bg-surface-soft disabled:opacity-60';

export const SELECT_CLASS =
  'h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink transition-colors hover:border-ink-muted/50 disabled:cursor-not-allowed disabled:bg-surface-soft disabled:opacity-60';

export const LABEL_CLASS = 'mb-1.5 block text-xs font-medium text-ink-muted';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col justify-between gap-4 border-b border-line pb-5 sm:flex-row sm:items-end">
    <div className="min-w-0">
      <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
      {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-ink-muted">{subtitle}</p>}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
  </div>
);

export const SectionCard: React.FC<{
  title?: string;
  description?: string;
  badge?: React.ReactNode;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, description, badge, headerAction, children, className = '' }) => (
  <section
    className={`rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6 ${className}`}
  >
    {(title || description || badge || headerAction) && (
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {title && (
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-ink">{title}</h2>
              {badge}
            </div>
          )}
          {description && <p className="mt-1 text-sm text-ink-muted">{description}</p>}
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>
    )}
    {children}
  </section>
);

export const TabBar: React.FC<{
  tabs: Array<{ id: string; label: string; badge?: number | string }>;
  activeId: string;
  onChange: (id: string) => void;
}> = ({ tabs, activeId, onChange }) => (
  <div className="flex gap-1 overflow-x-auto border-b border-line pb-px" role="tablist">
    {tabs.map((tab) => {
      const active = tab.id === activeId;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(tab.id)}
          className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            active
              ? 'border-accent text-ink'
              : 'border-transparent text-ink-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          <span>{tab.label}</span>
          {tab.badge !== undefined && tab.badge !== 0 && (
            <span
              className={`font-mono-tabular rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                active ? 'bg-tint text-accent' : 'bg-surface-subtle text-ink-muted'
              }`}
            >
              {tab.badge}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const FeedbackBanner: React.FC<{
  tone?: 'success' | 'error' | 'info';
  children: React.ReactNode;
}> = ({ tone = 'success', children }) => {
  const styles =
    tone === 'error'
      ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200'
      : tone === 'info'
        ? 'border-line-strong bg-surface-soft text-ink'
        : 'border-accent/30 bg-tint text-accent';

  return (
    <div className={`rounded-lg border px-4 py-3 text-sm font-medium ${styles}`}>
      {children}
    </div>
  );
};

export const FileUploadField: React.FC<{
  id?: string;
  label?: string;
  hint?: string;
  accept: string;
  file: File | null;
  onChange: (file: File | null) => void;
  compact?: boolean;
}> = ({ id, label, hint, accept, file, onChange, compact = false }) => (
  <div>
    {label && <span className={LABEL_CLASS}>{label}</span>}
    <label
      htmlFor={id}
      className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-line-strong bg-surface-soft transition-colors hover:border-accent hover:bg-tint/40 ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-4'
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent">
          {file ? <FileText className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-ink">
            {file ? file.name : 'Choose a file to upload'}
          </div>
          <div className="text-xs text-ink-muted">
            {file
              ? `${(file.size / (1024 * 1024)).toFixed(2)} MB selected`
              : hint || 'PDF, JPG, PNG, or WebP'}
          </div>
        </div>
      </div>
      <span className="shrink-0 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink">
        {file ? 'Change' : 'Browse'}
      </span>
      <input
        id={id}
        type="file"
        accept={accept}
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
        className="sr-only"
      />
    </label>
  </div>
);
