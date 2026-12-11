import React from 'react';
import { ChevronLeft, ChevronRight, Monitor, Smartphone, Tablet } from 'lucide-react';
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
    className={`inline-flex h-6 min-w-[24px] shrink-0 items-center justify-center rounded-full px-1.5 font-mono-tabular text-[11px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
      active
        ? 'bg-accent text-white ring-4 ring-accent/20'
        : 'border border-line-strong bg-surface text-ink-muted hover:border-accent hover:text-accent'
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
      ? 'mx-auto max-w-[380px]'
      : effectiveDevice === 'tablet'
        ? 'mx-auto max-w-[700px]'
        : 'w-full';

  const detectedShort =
    detectedDevice === 'desktop' ? 'PC' : detectedDevice === 'tablet' ? 'Tablet' : 'Mobile';

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      {/* Calm Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-soft/70 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-ink">{screenTitle}</div>
          <div className="font-mono-tabular text-xs text-ink-muted">{routeBadge}</div>
        </div>

        {/* Responsive Preview Switcher */}
        <div
          className="inline-flex items-center rounded-lg border border-line bg-surface p-0.5 text-xs"
          role="group"
          aria-label="Preview layout by device"
        >
          <button
            type="button"
            onClick={() => onDeviceOverrideChange('auto')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
              deviceOverride === 'auto'
                ? 'bg-surface-subtle text-ink'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Auto ({detectedShort})
          </button>
          {(
            [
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
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
                  active ? 'bg-surface-subtle text-ink' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Interactive Screen + Clean Step List */}
      <div className="grid divide-y divide-line xl:grid-cols-12 xl:divide-x xl:divide-y-0">
        {/* Interactive Screen Canvas */}
        <div className="bg-surface-soft/45 p-4 sm:p-6 xl:col-span-8">
          <div
            className={`${frameWidthClass} overflow-hidden rounded-xl border border-line-strong bg-bg shadow-sm transition-all duration-200`}
          >
            <div className="flex items-center justify-between border-b border-line bg-surface-soft px-3.5 py-2 text-[11px] text-ink-muted">
              <span className="truncate font-mono-tabular">{routeBadge}</span>
              <span className="shrink-0 font-medium">
                {effectiveDevice === 'desktop'
                  ? 'PC layout'
                  : effectiveDevice === 'tablet'
                    ? 'Tablet layout'
                    : 'Mobile layout'}
              </span>
            </div>
            <div className="p-4">{children}</div>
          </div>
        </div>

        {/* Step Explanations */}
        <div className="flex flex-col justify-between bg-surface p-4 sm:p-5 xl:col-span-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span className="font-medium text-ink">Click any step to inspect</span>
              <span className="font-mono-tabular">
                {activeIdx + 1} of {hotspots.length}
              </span>
            </div>

            <div className="space-y-1.5">
              {hotspots.map((h) => {
                const isCurrent = h.id === currentHotspot?.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onSelectHotspot(h.id)}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                      isCurrent
                        ? 'bg-tint text-ink'
                        : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono-tabular text-[11px] font-semibold ${
                        isCurrent ? 'bg-accent text-white' : 'border border-line-strong bg-surface text-ink-muted'
                      }`}
                    >
                      {h.stepNumber}
                    </span>
                    <span className={`font-medium ${isCurrent ? 'text-ink' : ''}`}>{h.title}</span>
                  </button>
                );
              })}
            </div>

            {currentHotspot && (
              <div className="space-y-3 border-t border-line pt-4">
                <p className="text-xs leading-relaxed text-ink">{currentHotspot.summary}</p>
                <div className="rounded-lg bg-surface-soft p-3 text-xs leading-relaxed text-ink-muted">
                  <span className="font-semibold text-ink">
                    {effectiveDevice === 'desktop'
                      ? 'PC tip: '
                      : effectiveDevice === 'tablet'
                        ? 'Tablet tip: '
                        : 'Mobile tip: '}
                  </span>
                  {deviceTip}
                </div>
              </div>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between gap-2 border-t border-line pt-4">
            <button
              type="button"
              disabled={activeIdx <= 0}
              onClick={() => {
                if (activeIdx > 0) onSelectHotspot(hotspots[activeIdx - 1].id);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-soft disabled:opacity-40"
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
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-medium text-brand-ink transition-colors hover:bg-brand-hover disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
