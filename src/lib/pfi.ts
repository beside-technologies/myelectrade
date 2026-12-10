import { formatNairaFromKobo } from './money.ts';
import type { CartTotalsSummary } from './pricing.ts';

export function buildWhatsAppCartMessage(opts: {
  summary: CartTotalsSummary;
  buyerName?: string;
  referenceLabel?: string;
}): string {
  const lines: string[] = [
    'MyElectrade Wholesale Cart Summary',
    opts.buyerName ? `Buyer: ${opts.buyerName}` : '',
    opts.referenceLabel ? `Ref: ${opts.referenceLabel}` : '',
    '',
    ...opts.summary.lines.map(
      (l, i) =>
        `${i + 1}. ${l.productTitle} (${l.variant.storage_label}, ${l.variant.color_label}, ${l.variant.sim_spec}, ${l.variant.grade}) x ${l.qty} @ ${formatNairaFromKobo(l.effectiveUnitPriceKobo)} = ${formatNairaFromKobo(l.lineTotalKobo)}`
    ),
    '',
    `Total Units: ${opts.summary.totalUnits}`,
    `Subtotal: ${formatNairaFromKobo(opts.summary.subtotalKobo)}`,
    `VAT (${opts.summary.vatRateBps === 750 ? '7.5%' : 'Exempt'}): ${formatNairaFromKobo(opts.summary.vatKobo)}`,
    `Estimated Total: ${formatNairaFromKobo(opts.summary.grandTotalKobo)}`,
    '',
    'Note: Pro-forma summary does not lock Lagos Hub inventory until formal order placement.',
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

  return lines.join('\n');
}

export function buildAdminWhatsAppBroadcast(opts: {
  dateLabel: string;
  baseUrl: string;
  rows: Array<{
    title: string;
    slug: string;
    storage: string;
    simSpec: string;
    grade: string;
    unitPriceKobo: number;
    availableQty: number;
  }>;
}): string {
  const header = [
    `MyElectrade Lagos Hub Daily Wholesale Price List (${opts.dateLabel})`,
    '40-Point QA Verified | Factory Unlocked Standard | Direct Corporate Bank Transfer',
    '',
  ];

  const body = opts.rows
    .filter((r) => r.availableQty > 0)
    .map(
      (r) =>
        `- ${r.title} | ${r.storage} | ${r.simSpec} | ${r.grade} | ${formatNairaFromKobo(r.unitPriceKobo)} | Qty: ${r.availableQty}\n  ${opts.baseUrl.replace(/\/$/, '')}/catalog/${r.slug}`
    );

  return [...header, ...body, '', 'Order directly on MyElectrade to hold stock for 60 minutes.'].join('\n');
}

export function openPrintableProFormaInvoice(opts: {
  pfiNumber: string;
  buyerName: string;
  buyerPhone?: string;
  validUntilIso: string;
  summary: CartTotalsSummary;
}): void {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'noopener,noreferrer,width=900,height=960');
  if (!win) return;

  const rowsHtml = opts.summary.lines
    .map(
      (l) => `
      <tr>
        <td style="padding:10px;border-bottom:1px solid #E2E8F0;">
          <div style="font-weight:600;color:#111318;">${escapeHtml(l.productTitle)}</div>
          <div style="font-size:12px;color:#475569;">${escapeHtml(l.variant.sku)} | ${escapeHtml(l.variant.storage_label)} | ${escapeHtml(l.variant.color_label)} | ${escapeHtml(l.variant.sim_spec)} | ${escapeHtml(l.variant.grade)}</div>
        </td>
        <td style="padding:10px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:'JetBrains Mono',monospace;">${l.qty}</td>
        <td style="padding:10px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:'JetBrains Mono',monospace;">${escapeHtml(formatNairaFromKobo(l.effectiveUnitPriceKobo))}</td>
        <td style="padding:10px;border-bottom:1px solid #E2E8F0;text-align:right;font-family:'JetBrains Mono',monospace;font-weight:600;">${escapeHtml(formatNairaFromKobo(l.lineTotalKobo))}</td>
      </tr>`
    )
    .join('');

  win.document.write(`<!doctype html>
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <title>Pro-Forma Invoice ${escapeHtml(opts.pfiNumber)} | MyElectrade</title>
      <style>
        body { font-family: Inter, Arial, sans-serif; color: #111318; margin: 32px; }
        .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111318; padding-bottom: 16px; margin-bottom: 24px; }
        .brand { font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
        .brand span { color: #059669; }
        .meta { font-family: monospace; font-size: 12px; text-align: right; color: #334155; }
        table { width: 100%; border-collapse: collapse; margin-top: 16px; }
        th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; padding: 10px; background: #F8FAFC; border-bottom: 1px solid #CBD5E1; }
        .totals { margin-top: 20px; margin-left: auto; width: 320px; font-size: 14px; }
        .totals div { display: flex; justify-content: space-between; padding: 6px 0; }
        .totals .grand { border-top: 2px solid #111318; font-weight: 700; font-size: 16px; padding-top: 10px; margin-top: 6px; }
        .notice { margin-top: 28px; padding: 12px 14px; background: #F8FAFC; border-left: 4px solid #059669; font-size: 12px; color: #334155; }
      </style>
    </head>
    <body>
      <div class="top">
        <div>
          <div class="brand">My<span>Electrade</span></div>
          <div style="font-size:12px;color:#475569;margin-top:4px;">Direct Wholesale Consumer Electronics Supply, Lagos Central Hub</div>
        </div>
        <div class="meta">
          <div style="font-weight:700;font-size:14px;color:#111318;">PRO-FORMA INVOICE (NON-LOCKING)</div>
          <div>Number: ${escapeHtml(opts.pfiNumber)}</div>
          <div>Valid Until: ${escapeHtml(new Date(opts.validUntilIso).toLocaleString('en-NG'))}</div>
        </div>
      </div>
      <div style="font-size:13px;margin-bottom:16px;">
        <strong>Prepared For:</strong> ${escapeHtml(opts.buyerName)}
        ${opts.buyerPhone ? `<span style="margin-left:16px;"><strong>Contact:</strong> ${escapeHtml(opts.buyerPhone)}</span>` : ''}
      </div>
      <table>
        <thead>
          <tr>
            <th>Item &amp; Verified Hardware Specification</th>
            <th style="text-align:right;">Qty</th>
            <th style="text-align:right;">Unit Price</th>
            <th style="text-align:right;">Line Total</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="totals">
        <div><span>Total Units</span><span style="font-family:monospace;">${opts.summary.totalUnits}</span></div>
        <div><span>Subtotal</span><span style="font-family:monospace;">${escapeHtml(formatNairaFromKobo(opts.summary.subtotalKobo))}</span></div>
        <div><span>VAT (${opts.summary.vatRateBps === 750 ? '7.5%' : 'Exempt'})</span><span style="font-family:monospace;">${escapeHtml(formatNairaFromKobo(opts.summary.vatKobo))}</span></div>
        <div class="grand"><span>Pro-Forma Total</span><span style="font-family:monospace;">${escapeHtml(formatNairaFromKobo(opts.summary.grandTotalKobo))}</span></div>
      </div>
      <div class="notice">
        <strong>Stock Allocation Notice:</strong> This Pro-Forma Invoice is valid for 6 hours and does not lock warehouse stock. Convert this quote to a formal order inside your MyElectrade dealer portal to trigger a 60-minute checkout hold and reveal verified corporate bank settlement details.
      </div>
      <script>window.onload = function () { window.print(); };</script>
    </body>
  </html>`);
  win.document.close();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
