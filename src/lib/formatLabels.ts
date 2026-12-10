// Human-readable display formatters for database enums and operational statuses.
// Prevents raw snake_case values or developer identifiers from appearing in the UI.

export function formatOrderStatus(status: string): string {
  const map: Record<string, string> = {
    awaiting_payment: 'Awaiting Payment',
    partially_paid: 'Partially Paid',
    payment_review: 'Payment Under Review',
    paid: 'Paid',
    partially_fulfilled: 'Partially Fulfilled',
    fulfilled: 'Fulfilled',
    dispatched: 'Dispatched',
    delivered: 'Delivered',
    expired: 'Expired',
    cancelled: 'Cancelled',
    disputed: 'Disputed',
  };
  return map[status] ?? titleCaseFallback(status);
}

export function formatDeliveryMode(mode: string): string {
  const map: Record<string, string> = {
    hub_pickup: 'Verified Hub Pickup',
    lagos_bonded_delivery: 'Local Hub Bonded Delivery',
    lagos_dispatch: 'Local Hub Dispatch',
    interstate_buyer_risk: 'Interstate Cargo (Standard)',
    interstate_insured: 'Interstate Cargo (Insured)',
    interstate_cargo: 'Interstate Cargo',
  };
  return map[mode] ?? titleCaseFallback(mode);
}

export function formatKybStatus(status: string): string {
  const map: Record<string, string> = {
    unverified: 'Not Verified',
    pending: 'Under Review',
    verified: 'Verified',
    approved: 'Approved',
    rejected: 'Action Needed',
  };
  return map[status] ?? titleCaseFallback(status);
}

export function formatDocumentType(docType: string): string {
  const map: Record<string, string> = {
    cac_certificate: 'CAC Registration Certificate',
    tin_certificate: 'Tax Identification Certificate (TIN)',
    director_id: 'Director Government ID',
    utility_bill: 'Business Utility Bill',
  };
  return map[docType] ?? titleCaseFallback(docType);
}

export function formatAccountType(accountType: string | null | undefined): string {
  const map: Record<string, string> = {
    dealer: 'Wholesale Reseller',
    corporate: 'Corporate Buyer',
    individual: 'Individual Buyer',
  };
  return (accountType && map[accountType]) || 'Account';
}

export function formatThreadStatus(status: string): string {
  const map: Record<string, string> = {
    open: 'Open',
    awaiting_buyer: 'Awaiting Reply',
    resolved: 'Resolved',
  };
  return map[status] ?? titleCaseFallback(status);
}

export function formatShipmentStatus(status: string): string {
  const map: Record<string, string> = {
    picking: 'Picking',
    packed: 'Packed',
    ready_for_pickup: 'Ready for Pickup',
    dispatched: 'Dispatched',
    delivered: 'Delivered',
    delivery_exception: 'Delivery Exception',
  };
  return map[status] ?? titleCaseFallback(status);
}

export function formatRmaStatus(status: string): string {
  const map: Record<string, string> = {
    submitted: 'Submitted',
    qa_review: 'In Inspection',
    awaiting_return_unit: 'Awaiting Return',
    unit_inspected: 'Inspected',
    approved_swap: 'Replacement Approved',
    approved_credit: 'Store Credit Approved',
    rejected_with_reason: 'Declined',
    completed: 'Completed',
  };
  return map[status] ?? titleCaseFallback(status);
}

export function formatGovernanceMode(mode: string): string {
  if (mode === 'solo_owner_mode') return 'Owner Single Approval';
  if (mode === 'dual_control_mode') return 'Two-Person Approval';
  return titleCaseFallback(mode);
}

export function formatVatMode(mode: string): string {
  if (mode === 'standard_7_5') return '7.5% Standard VAT';
  if (mode === 'small_company_exempt') return '0% Small Business Exempt';
  return titleCaseFallback(mode);
}

export function formatTrackingMode(mode: string): string {
  if (mode === 'imei_serialized') return 'IMEI Tracked';
  if (mode === 'serial_only') return 'Serial Number Tracked';
  if (mode === 'quantity_only') return 'Quantity Tracked';
  return titleCaseFallback(mode);
}

export function formatNotificationCategory(cat: string): string {
  const map: Record<string, string> = {
    kyb: 'Verification',
    payment: 'Payment',
    shipment: 'Delivery',
    warranty: 'Warranty',
    order: 'Order',
    chat: 'Message',
    quote: 'Quote',
    stock_alert: 'Stock',
    governance: 'Account',
  };
  return map[cat] ?? titleCaseFallback(cat);
}

export function formatWaitlistStatus(status: string): string {
  const map: Record<string, string> = {
    open: 'Open Request',
    planned_in_po: 'Planned for Restock',
    notified: 'Buyer Notified',
    fulfilled: 'Fulfilled',
    closed: 'Closed',
  };
  return map[status] ?? titleCaseFallback(status);
}

export function formatPaymentStatus(status: string): string {
  const map: Record<string, string> = {
    pending_review: 'Pending Review',
    confirmed: 'Confirmed',
    rejected: 'Rejected',
  };
  return map[status] ?? titleCaseFallback(status);
}

function titleCaseFallback(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
