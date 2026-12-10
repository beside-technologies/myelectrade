import { formatNairaFromKobo } from './money.ts';

function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openPrintWindow(title: string, bodyHtml: string): void {
  const win = window.open('', '_blank', 'width=900,height=780');
  if (!win) return;
  win.document.open();
  win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #111318;
      margin: 0;
      padding: 36px;
      background: #ffffff;
      font-size: 13px;
      line-height: 1.5;
    }
    .sheet { max-width: 820px; margin: 0 auto; }
    .accent-bar { height: 4px; background: #059669; border-radius: 2px; margin-bottom: 24px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #e2e8f0; padding-bottom: 18px; gap: 20px; }
    .brand { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; color: #111318; }
    .brand-sub { font-size: 11px; color: #475569; margin-top: 4px; }
    .doc-badge { display: inline-block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; padding: 3px 9px; border-radius: 4px; }
    .doc-title { font-size: 18px; font-weight: 700; margin: 6px 0 2px; text-align: right; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin: 20px 0; }
    .box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #f8fafc; }
    .box-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; border-bottom: 2px solid #111318; padding: 9px 8px; }
    td { padding: 10px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .num { text-align: right; }
    .totals { width: 320px; margin-left: auto; margin-top: 18px; }
    .totals tr td { border: none; padding: 5px 8px; }
    .totals .grand td { border-top: 2px solid #111318; font-weight: 800; font-size: 15px; padding-top: 9px; }
    .footer { margin-top: 32px; padding-top: 14px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    .print-actions { margin-bottom: 18px; text-align: right; }
    .print-btn { background: #111318; color: #fff; border: none; border-radius: 6px; padding: 8px 16px; font-size: 12px; font-weight: 600; cursor: pointer; }
    @media print {
      body { padding: 0; }
      .print-actions { display: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="print-actions">
      <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
    </div>
    <div class="accent-bar"></div>
    ${bodyHtml}
  </div>
</body>
</html>`);
  win.document.close();
}

export function openPrintableTaxInvoice(input: {
  invoiceNumber: string;
  orderNumber?: string;
  dateOfSupply: string;
  supplierLegalName: string;
  supplierCac?: string | null;
  supplierTin?: string | null;
  buyerLegalName: string;
  buyerAddress?: string | null;
  buyerTin?: string | null;
  subtotalKobo: number;
  vatRateBps: number;
  vatKobo: number;
  totalKobo: number;
  items?: Array<{ title: string; spec?: string; qty: number; unitPriceKobo: number; lineTotalKobo: number }>;
}): void {
  const rowsHtml =
    input.items && input.items.length > 0
      ? input.items
          .map(
            (it) => `<tr>
              <td><strong>${esc(it.title)}</strong>${it.spec ? `<div style="font-size:11px;color:#64748b">${esc(it.spec)}</div>` : ''}</td>
              <td class="num mono">${it.qty}</td>
              <td class="num mono">${esc(formatNairaFromKobo(it.unitPriceKobo))}</td>
              <td class="num mono"><strong>${esc(formatNairaFromKobo(it.lineTotalKobo))}</strong></td>
            </tr>`
          )
          .join('')
      : `<tr>
          <td><strong>Wholesale Consumer Electronics Supply${input.orderNumber ? ` (${esc(input.orderNumber)})` : ''}</strong></td>
          <td class="num mono">1</td>
          <td class="num mono">${esc(formatNairaFromKobo(input.subtotalKobo))}</td>
          <td class="num mono"><strong>${esc(formatNairaFromKobo(input.subtotalKobo))}</strong></td>
        </tr>`;

  openPrintWindow(
    `Tax Invoice ${input.invoiceNumber}`,
    `<div class="header">
      <div>
        <div class="brand">${esc(input.supplierLegalName || 'MyElectrade Nigeria Limited')}</div>
        <div class="brand-sub">Direct Wholesale Consumer Electronics Supply</div>
        <div class="brand-sub mono">
          ${input.supplierCac ? `CAC: ${esc(input.supplierCac)}` : ''}
          ${input.supplierCac && input.supplierTin ? ' · ' : ''}
          ${input.supplierTin ? `TIN: ${esc(input.supplierTin)}` : ''}
        </div>
      </div>
      <div>
        <div style="text-align:right"><span class="doc-badge">NRS Tax Invoice</span></div>
        <div class="doc-title mono">${esc(input.invoiceNumber)}</div>
        <div class="brand-sub" style="text-align:right">Date of Supply: ${esc(input.dateOfSupply)}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="box">
        <div class="box-label">Billed To</div>
        <div><strong>${esc(input.buyerLegalName)}</strong></div>
        ${input.buyerAddress ? `<div style="font-size:12px;color:#475569">${esc(input.buyerAddress)}</div>` : ''}
        ${input.buyerTin ? `<div class="mono" style="font-size:11px;color:#475569;margin-top:4px">Buyer TIN: ${esc(input.buyerTin)}</div>` : ''}
      </div>
      <div class="box">
        <div class="box-label">Tax &amp; Settlement Reference</div>
        <div>Order Ref: <strong class="mono">${esc(input.orderNumber || 'Settled Wholesale Order')}</strong></div>
        <div style="font-size:12px;color:#475569">VAT Rate: ${(input.vatRateBps / 100).toFixed(1)}% (Nigeria Tax Act 2025)</div>
        <div style="font-size:12px;color:#059669;font-weight:600;margin-top:4px">Status: Paid in Full</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th class="num">Qty</th>
          <th class="num">Unit Price</th>
          <th class="num">Line Total</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <table class="totals">
      <tr><td>Net Subtotal</td><td class="num mono">${esc(formatNairaFromKobo(input.subtotalKobo))}</td></tr>
      <tr><td>VAT (${(input.vatRateBps / 100).toFixed(1)}%)</td><td class="num mono">${esc(formatNairaFromKobo(input.vatKobo))}</td></tr>
      <tr class="grand"><td>Total Paid</td><td class="num mono">${esc(formatNairaFromKobo(input.totalKobo))}</td></tr>
    </table>

    <div class="footer">
      <span>Computer-generated sequential tax invoice under Nigeria Tax Act 2025.</span>
      <span class="mono">${esc(input.invoiceNumber)}</span>
    </div>`
  );
}

export function openPrintablePaymentReceipt(input: {
  orderNumber: string;
  buyerName: string;
  amountKobo: number;
  senderBank: string;
  senderName: string;
  transferRef: string;
  confirmedAt: string;
}): void {
  openPrintWindow(
    `Payment Receipt ${input.orderNumber}`,
    `<div class="header">
      <div>
        <div class="brand">MyElectrade</div>
        <div class="brand-sub">Official Corporate Bank Transfer Receipt</div>
      </div>
      <div>
        <div style="text-align:right"><span class="doc-badge">Confirmed Payment</span></div>
        <div class="doc-title mono">${esc(input.orderNumber)}</div>
        <div class="brand-sub" style="text-align:right">Confirmed: ${esc(new Date(input.confirmedAt).toLocaleString('en-NG'))}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="box">
        <div class="box-label">Received From</div>
        <div><strong>${esc(input.buyerName)}</strong></div>
        <div style="font-size:12px;color:#475569">Sender: ${esc(input.senderName)} (${esc(input.senderBank)})</div>
      </div>
      <div class="box">
        <div class="box-label">Bank Verification</div>
        <div class="mono" style="font-size:12px">Session / Ref: <strong>${esc(input.transferRef)}</strong></div>
        <div style="font-size:18px;font-weight:800;color:#059669;margin-top:6px" class="mono">${esc(formatNairaFromKobo(input.amountKobo))}</div>
      </div>
    </div>

    <div class="footer">
      <span>Verified against MyElectrade corporate settlement account.</span>
      <span class="mono">${esc(input.transferRef)}</span>
    </div>`
  );
}

export function openPrintableClientStatement(input: {
  clientName: string;
  clientEmail: string;
  organizationName?: string | null;
  orders: Array<{
    orderNumber: string;
    createdAt: string;
    status: string;
    totalKobo: number;
    paidKobo: number;
  }>;
}): void {
  const totalBilled = input.orders
    .filter((o) => !['cancelled', 'expired'].includes(o.status))
    .reduce((s, o) => s + o.totalKobo, 0);
  const totalPaid = input.orders.reduce((s, o) => s + o.paidKobo, 0);
  const balanceDue = Math.max(0, totalBilled - totalPaid);

  const rowsHtml =
    input.orders.length === 0
      ? `<tr><td colspan="5" style="text-align:center;color:#64748b">No order ledger entries recorded.</td></tr>`
      : input.orders
          .map((o) => {
            const bal = ['cancelled', 'expired'].includes(o.status)
              ? 0
              : Math.max(0, o.totalKobo - o.paidKobo);
            return `<tr>
              <td class="mono"><strong>${esc(o.orderNumber)}</strong></td>
              <td>${esc(new Date(o.createdAt).toLocaleDateString('en-NG'))}</td>
              <td>${esc(o.status.replace(/_/g, ' '))}</td>
              <td class="num mono">${esc(formatNairaFromKobo(o.totalKobo))}</td>
              <td class="num mono">${esc(formatNairaFromKobo(o.paidKobo))}</td>
              <td class="num mono"><strong>${esc(formatNairaFromKobo(bal))}</strong></td>
            </tr>`;
          })
          .join('');

  openPrintWindow(
    `Account Statement - ${input.organizationName || input.clientName}`,
    `<div class="header">
      <div>
        <div class="brand">MyElectrade</div>
        <div class="brand-sub">Wholesale Buyer Account Statement</div>
      </div>
      <div>
        <div style="text-align:right"><span class="doc-badge">Statement of Account</span></div>
        <div class="doc-title">${esc(input.organizationName || input.clientName)}</div>
        <div class="brand-sub" style="text-align:right">Generated: ${esc(new Date().toLocaleDateString('en-NG'))}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="box">
        <div class="box-label">Account Holder</div>
        <div><strong>${esc(input.clientName)}</strong></div>
        <div style="font-size:12px;color:#475569">${esc(input.clientEmail)}</div>
      </div>
      <div class="box">
        <div class="box-label">Ledger Summary</div>
        <div>Total Active Orders: <strong class="mono">${esc(formatNairaFromKobo(totalBilled))}</strong></div>
        <div>Total Paid: <strong class="mono" style="color:#059669">${esc(formatNairaFromKobo(totalPaid))}</strong></div>
        <div>Open Balance Due: <strong class="mono">${esc(formatNairaFromKobo(balanceDue))}</strong></div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Order #</th>
          <th>Date</th>
          <th>Status</th>
          <th class="num">Order Total</th>
          <th class="num">Paid</th>
          <th class="num">Balance</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="footer">
      <span>MyElectrade Direct Wholesale Electronics · Reconciliation Statement</span>
      <span>${esc(input.clientEmail)}</span>
    </div>`
  );
}
