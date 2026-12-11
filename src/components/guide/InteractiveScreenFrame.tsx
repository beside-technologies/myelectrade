import React from 'react';
import { ChevronLeft, ChevronRight, Laptop, Monitor, Smartphone, Tablet } from 'lucide-react';
import type { DeviceKind } from '../../lib/deviceDetect.ts';

export interface GuideHotspot {
  id: string;
  stepNumber: number;
  title: string;
  summary: string;
  mobileTip: string;
  tabletTip: string;
  desktopTip: string;
}

interface InteractiveScreenFrameProps {
  screenTitle: string;
  routeBadge: string;
  effectiveDevice: DeviceKind;
  detectedDevice: DeviceKind;
  deviceOverride: 'auto' | DeviceKind;
  onDeviceOverrideChange: (mode: 'auto' | DeviceKind) => void;
  hotspots: GuideHotspot[];
  activeHotspotId: string;
  onSelectHotspot: (id: string) => void;
  children: React.ReactNode;
}

export const HotspotBadge: React.FC<{
  stepNumber: number;
  active: boolean;
  label: string;
  onClick: () => void;
  className?: string;
}> = ({ stepNumber, active, label, onClick, className = '' }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={`Step ${stepNumber}: ${label}`}
    aria-pressed={active}
    className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-2 font-mono-tabular text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
      active
        ? 'scale-110 bg-accent text-white shadow-md shadow-emerald-600/35 ring-4 ring-accent/25'
        : 'border border-accent/60 bg-surface text-accent hover:bg-accent hover:text-white'
    } ${className}`}
  >
    {stepNumber}
  </button>
);

export const InteractiveScreenFrame: React.FC<InteractiveScreenFrameProps> = ({
  screenTitle,
  routeBadge,
  effectiveDevice,
  detectedDevice,
  deviceOverride,
  onDeviceOverrideChange,
  hotspots,
  activeHotspotId,
  onSelectHotspot,
  children,
}) => {
  const activeIdx = Math.max(
    0,
    hotspots.findIndex((h) => h.id === activeHotspotId)
  );
  const currentHotspot = hotspots[activeIdx] ?? hotspots[0];

  const deviceTip =
    effectiveDevice === 'mobile'
      ? currentHotspot?.mobileTip
      : effectiveDevice === 'tablet'
        ? currentHotspot?.tabletTip
        : currentHotspot?.desktopTip;

  const frameWidthClass =
    effectiveDevice === 'mobile'
      ? 'mx-auto max-w-[390px]'
      : effectiveDevice === 'tablet'
        ? 'mx-auto max-w-[740px]'
        : 'w-full';

  return (
    <div className="rounded-2xl border border-line bg-surface shadow-card">
      {/* Top Interactive Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-soft px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-tint px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-accent">
              Interactive Preview
            </span>
            <span className="truncate font-mono-tabular text-[11px] text-ink-muted">
              {routeBadge}
            </span>
          </div>
          <h3 className="mt-1 text-sm font-bold text-ink sm:text-base">{screenTitle}</h3>
        </div>

        {/* Device Mode Switcher */}
        <div
          className="inline-flex items-center rounded-lg border border-line bg-surface p-1 text-xs"
          role="group"
          aria-label="Preview device layout"
        >
          {(
            [
              { id: 'auto', label: `Auto (${detectedDevice === 'desktop' ? 'PC' : detectedDevice === 'tablet' ? 'Tablet' : 'Mobile'})`, Icon: Laptop },
              { id: 'desktop', label: 'PC', Icon: Monitor },
              { id: 'tablet', label: 'Tablet', Icon: Tablet },
              { id: 'mobile', label: 'Mobile', Icon: Smartphone },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = deviceOverride === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onDeviceOverrideChange(id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                  active
                    ? 'bg-brand text-brand-ink'
                    : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className={id === 'auto' ? 'hidden sm:inline' : ''}>{label}</span>
                {id === 'auto' && <span className="sm:hidden">Auto</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Responsive Split: Clickable Mockup Stage + Guided Hotspot Inspector */}
      <div className="grid gap-5 p-4 sm:p-5 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <div
            className={`${frameWidthClass} overflow-hidden rounded-xl border-2 border-line-strong bg-surface-soft transition-all duration-300`}
          >
            {/* Simulated Device Top Chrome */}
            <div className="flex items-center justify-between border-b border-line bg-[#111318] px-3.5 py-2 text-[11px] text-slate-300">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-white">MyElectrade</span>
                <span className="hidden text-slate-500 sm:inline">|</span>
                <span className="hidden font-mono-tabular text-slate-400 sm:inline">
                  {routeBadge}
                </span>
              </div>
              <span className="rounded bg-white/10 px-2 py-0.5 font-mono-tabular text-[10px] uppercase tracking-wider text-emerald-300">
                {effectiveDevice === 'desktop'
                  ? 'Desktop View'
                  : effectiveDevice === 'tablet'
                    ? 'Tablet View'
                    : 'Mobile View'}
              </span>
            </div>

            {/* Live Clickable Screen Content */}
            <div className="bg-bg p-3.5 sm:p-4">{children}</div>
          </div>
        </div>

        {/* Guided Step Inspector Panel */}
        <div className="flex flex-col justify-between rounded-xl border border-line bg-surface-soft p-4 xl:col-span-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                Guided Walkthrough
              </span>
              <span className="font-mono-tabular text-xs font-semibold text-ink-muted">
                {activeIdx + 1} / {hotspots.length}
              </span>
            </div>

            {/* Quick Step Number Pills */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {hotspots.map((h) => {
                const isCurrent = h.id === currentHotspot?.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onSelectHotspot(h.id)}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      isCurrent
                        ? 'bg-accent text-white'
                        : 'border border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    {h.stepNumber}. {h.title.split(' ').slice(0, 2).join(' ')}
                  </button>
                );
              })}
            </div>

            {currentHotspot && (
              <div className="mt-4 space-y-3 rounded-xl border border-line bg-surface p-4">
                <div className="flex items-start gap-2.5">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent font-mono-tabular text-xs font-bold text-white">
                    {currentHotspot.stepNumber}
                  </span>
                  <h4 className="text-sm font-bold text-ink">{currentHotspot.title}</h4>
                </div>
                <p className="text-xs leading-relaxed text-ink-muted">{currentHotspot.summary}</p>
                <div className="rounded-lg border border-accent/25 bg-tint p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                    On Your {effectiveDevice === 'desktop' ? 'PC' : effectiveDevice === 'tablet' ? 'Tablet' : 'Mobile Phone'}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink">{deviceTip}</p>
                </div>
              </div>
            )}
          </div>

          {/* Prev / Next Navigation */}
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
            <button
              type="button"
              disabled={activeIdx <= 0}
              onClick={() => {
                if (activeIdx > 0) onSelectHotspot(hotspots[activeIdx - 1].id);
              }}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={activeIdx >= hotspots.length - 1}
              onClick={() => {
                if (activeIdx < hotspots.length - 1) onSelectHotspot(hotspots[activeIdx + 1].id);
              }}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-ink transition-colors hover:bg-brand-hover disabled:opacity-40"
            >
              <span>Next Step</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
