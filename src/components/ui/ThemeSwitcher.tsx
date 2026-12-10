import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.tsx';
import type { ThemePreference } from '../../lib/theme.ts';

const OPTIONS: Array<{ value: ThemePreference; label: string; Icon: React.FC<{ className?: string }> }> = [
  { value: 'auto', label: 'Device', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

export const ThemeSwitcher: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { preference, setPreference } = useTheme();

  return (
    <div
      role="group"
      aria-label="Color theme preference"
      className="inline-flex items-center rounded-brand border border-line bg-surface-soft p-0.5"
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setPreference(value)}
            aria-pressed={active}
            title={`Theme: ${label}`}
            className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-xs font-medium transition-colors ${
              active
                ? 'bg-surface text-ink shadow-sm ring-1 ring-line-strong'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {!compact && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
};
