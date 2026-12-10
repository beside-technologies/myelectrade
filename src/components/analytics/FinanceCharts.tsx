import React from 'react';
import {
  formatCompactNaira,
  type AgingBucketSummary,
  type MonthlyChartPoint,
} from '../../lib/accounting.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';

export const MonthlyPerformanceChart: React.FC<{
  points: MonthlyChartPoint[];
}> = ({ points }) => {
  const maxVal = Math.max(
    1,
    ...points.flatMap((p) => [p.revenueKobo, p.cogsKobo + p.opexKobo, Math.max(0, p.netProfitKobo)])
  );
  const hasAnyData = points.some((p) => p.revenueKobo > 0 || p.cogsKobo > 0 || p.opexKobo > 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-ink">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#111318] dark:bg-slate-200" />
            <span>Net Revenue</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-ink-muted">
            <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" />
            <span>COGS + OPEX</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-accent">
            <span className="h-2.5 w-2.5 rounded-sm bg-accent" />
            <span>Net Profit</span>
          </span>
        </div>
        <span className="font-mono-tabular text-[11px] text-ink-muted">
          Peak: {formatCompactNaira(maxVal)}
        </span>
      </div>

      {!hasAnyData ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-line bg-surface-soft text-xs text-ink-muted">
          Monthly revenue, cost, and profit bars appear automatically as invoices and expenses post.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            viewBox="0 0 640 220"
            className="h-56 w-full min-w-[480px]"
            role="img"
            aria-label="Six-month revenue, cost, and net profit chart"
          >
            {/* Horizontal guide lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = 180 - ratio * 150;
              return (
                <g key={ratio}>
                  <line
                    x1="12"
                    y1={y}
                    x2="628"
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={ratio === 0 ? 0.22 : 0.08}
                    strokeWidth="1"
                  />
                </g>
              );
            })}

            {points.map((pt, idx) => {
              const slotW = 600 / Math.max(1, points.length);
              const baseX = 24 + idx * slotW;
              const barW = Math.min(22, Math.floor((slotW - 22) / 3));

              const revH = Math.max(pt.revenueKobo > 0 ? 4 : 0, (pt.revenueKobo / maxVal) * 148);
              const costTotal = pt.cogsKobo + pt.opexKobo;
              const costH = Math.max(costTotal > 0 ? 4 : 0, (costTotal / maxVal) * 148);
              const profitPos = Math.max(0, pt.netProfitKobo);
              const profitH = Math.max(profitPos > 0 ? 4 : 0, (profitPos / maxVal) * 148);

              const centerX = baseX + slotW / 2 - 12;

              return (
                <g key={pt.monthKey}>
                  {/* Revenue Bar */}
                  <rect
                    x={centerX - barW * 1.6}
                    y={180 - revH}
                    width={barW}
                    height={revH}
                    rx="3"
                    className="fill-[#111318] dark:fill-slate-200"
                  >
                    <title>{`${pt.label} Net Revenue: ${formatNairaFromKobo(pt.revenueKobo)}`}</title>
                  </rect>

                  {/* COGS + OPEX Bar */}
                  <rect
                    x={centerX - barW * 0.45}
                    y={180 - costH}
                    width={barW}
                    height={costH}
                    rx="3"
                    className="fill-slate-400"
                  >
                    <title>{`${pt.label} COGS + OPEX: ${formatNairaFromKobo(costTotal)}`}</title>
                  </rect>

                  {/* Net Profit Bar */}
                  <rect
                    x={centerX + barW * 0.7}
                    y={180 - profitH}
                    width={barW}
                    height={profitH}
                    rx="3"
                    fill={pt.netProfitKobo < 0 ? '#dc2626' : '#059669'}
                  >
                    <title>{`${pt.label} Net Profit: ${formatNairaFromKobo(pt.netProfitKobo)}`}</title>
                  </rect>

                  {/* Month Label */}
                  <text
                    x={centerX}
                    y="202"
                    textAnchor="middle"
                    className="fill-current text-[11px] opacity-65"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

export const HorizontalShareBars: React.FC<{
  items: Array<{
    key: string;
    label: string;
    sublabel?: string;
    valueKobo: number;
    valueLabel?: string;
  }>;
  emptyText: string;
}> = ({ items, emptyText }) => {
  if (items.length === 0) {
    return <p className="text-sm text-ink-muted">{emptyText}</p>;
  }
  const maxKobo = Math.max(1, ...items.map((i) => i.valueKobo));

  return (
    <div className="space-y-3.5">
      {items.map((item) => {
        const pct = Math.max(4, Math.round((item.valueKobo / maxKobo) * 100));
        return (
          <div key={item.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <div className="min-w-0 truncate">
                <span className="font-semibold text-ink">{item.label}</span>
                {item.sublabel && <span className="ml-2 text-ink-muted">{item.sublabel}</span>}
              </div>
              <span className="font-mono-tabular shrink-0 font-semibold text-ink">
                {item.valueLabel || formatNairaFromKobo(item.valueKobo)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-soft">
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const AgingBucketsChart: React.FC<{
  buckets: AgingBucketSummary[];
}> = ({ buckets }) => {
  const totalCost = Math.max(
    1,
    buckets.reduce((s, b) => s + b.costKobo, 0)
  );
  const totalUnits = buckets.reduce((s, b) => s + b.units, 0);

  if (totalUnits === 0) {
    return (
      <p className="text-sm text-ink-muted">
        No live serialized inventory in stock yet. Scan incoming devices to monitor stock aging.
      </p>
    );
  }

  return (
    <div className="space-y-3.5">
      {buckets.map((b) => {
        const sharePct = Math.round((b.costKobo / totalCost) * 100);
        return (
          <div key={b.label} className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-ink">{b.label}</span>
                <span className="font-mono-tabular text-ink-muted">({b.units} units)</span>
              </div>
              <div className="font-mono-tabular font-semibold text-ink">
                {formatNairaFromKobo(b.costKobo)}{' '}
                <span className="text-ink-muted">({sharePct}%)</span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-soft">
              <div
                className={`h-full rounded-full ${b.isAtRisk ? 'bg-amber-500' : 'bg-accent'}`}
                style={{ width: `${Math.max(b.units > 0 ? 3 : 0, sharePct)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
